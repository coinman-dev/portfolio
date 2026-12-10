import { BrChain, NoRoute, Provider, QuoteRequest } from '../types';
import { TrVars, tr } from '../i18n';
import { getJson, humanAmount, sameAddress, sameChain } from './common';
import type { StarknetCall } from '../execute/starknet';

/**
 * AVNU, the main swap aggregator on Starknet (Ekubo, JediSwap, Nostra and
 * others). No key; its fee (in basis points) comes with each quote and is
 * already out of the amount received. Signed here through OneKey (Exchange →
 * Connect wallet → OneKey) or on app.avnu.fi.
 */
const AVNU_API = 'https://starknet.api.avnu.fi/swap/v2';
/** AVNU's exchange contract on Starknet mainnet, the one its swaps go through. */
export const AVNU_EXCHANGE = '0x04270219d365d6b017231b52e92b3fb5d7c8378b05e9abc97724537a80e93b0f';
const SN_MAIN = '0x534e5f4d41494e';
const hex = (value: unknown) => {
  try {
    return BigInt(String(value ?? '0'));
  } catch {
    return 0n;
  }
};

export const avnuProvider: Provider = {
  id: 'avnu',
  name: 'AVNU',
  async quote(req: QuoteRequest, signal) {
    if (req.fromChain.type !== 'STARKNET' || !sameChain(req)) throw new NoRoute(tr('swaps within Starknet only'));
    const params = new URLSearchParams({
      sellTokenAddress: req.fromToken.address,
      buyTokenAddress: req.toToken.address,
      sellAmount: `0x${req.amount.toString(16)}`,
      size: '1',
    });
    const body = await getJson(`${AVNU_API}/quotes?${params}`, { signal });
    const quote = Array.isArray(body) ? body[0] : undefined;
    if (!quote?.buyAmount) throw new NoRoute(tr('no route'));
    const toAmount = hex(quote.buyAmount);
    if (toAmount <= 0n) throw new NoRoute(tr('no route'));
    const dexes = [...new Set((quote.routes ?? []).map((r: any) => String(r.name)).filter(Boolean))];
    const site = new URLSearchParams({
      tokenFrom: req.fromToken.address,
      tokenTo: req.toToken.address,
      amount: humanAmount(req.amount, req.fromToken.decimals),
    });
    return [
      {
        id: `avnu:${quote.quoteId ?? 'quote'}`,
        provider: 'avnu',
        providerName: 'AVNU',
        via: dexes.join(', ') || 'AVNU',
        toAmount,
        toAmountMin: (toAmount * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: Number(quote.buyAmountInUsd) || 0,
        gasUSD: Number.isFinite(Number(quote.gasFeesInUsd)) ? Number(quote.gasFeesInUsd) : null,
        extraUSD: 0,
        serviceFeePct: Number(hex(quote.avnuFeesBps)) / 100,
        fees: [],
        reliability: 2,
        site: { name: 'app.avnu.fi', url: `https://app.avnu.fi/?${site}` },
      },
    ];
  },
};

/** One AVNU swap turned into the exact calls to sign, checked field by field. */
export interface AvnuSwapPlan {
  account: string;
  calls: StarknetCall[];
  amount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  via: string;
  /** The calls approve exactly `amount` to AVNU's exchange first (one transaction with the swap). */
  approves: boolean;
  builtAt: number;
}

function refuse(reason: string, vars?: TrVars): never {
  throw new NoRoute(tr(reason, vars));
}

/** A u256 written as two felts (low, high). */
const u256 = (calldata: string[], at: number) => hex(calldata[at]) + (hex(calldata[at + 1]) << 128n);

/**
 * Checks AVNU's calls against what was asked: an optional approval of exactly
 * the amount to AVNU's exchange contract, then one `multi_route_swap` there
 * selling exactly this token and amount, buying the asked token for this
 * account, with a minimum inside the slippage and no integrator fee.
 */
export function checkAvnuCalls(
  chain: BrChain,
  calls: StarknetCall[],
  want: { account: string; sellToken: string; buyToken: string; amount: bigint; expected: bigint; slippageBps: number }
): { toAmountMin: bigint; approves: boolean } {
  const same = (a: unknown, b: string) => typeof a === 'string' && sameAddress(chain, a, b);
  if (calls.length < 1 || calls.length > 2) refuse('AVNU returned {count} calls; expected an approval and a swap', { count: calls.length });
  const swap = calls[calls.length - 1];
  const approve = calls.length === 2 ? calls[0] : null;
  if (approve) {
    if (approve.entrypoint !== 'approve' || !same(approve.contractAddress, want.sellToken)) refuse('AVNU added an unexpected call');
    if (!same(approve.calldata[0], AVNU_EXCHANGE)) refuse("The approval is not to AVNU's exchange contract");
    if (approve.calldata.length !== 3 || u256(approve.calldata, 1) !== want.amount) refuse('The approval is not exactly the amount');
  }
  if (!same(swap.contractAddress, AVNU_EXCHANGE)) refuse("The swap does not go to AVNU's exchange contract");
  if (swap.entrypoint !== 'multi_route_swap') refuse('Unexpected AVNU entry point {name}', { name: swap.entrypoint });
  const d = swap.calldata;
  if (d.length < 12) refuse('AVNU swap data is too short');
  if (!same(d[0], want.sellToken) || u256(d, 1) !== want.amount) refuse('The swap sells another token or amount');
  if (!same(d[3], want.buyToken)) refuse('The swap buys another token');
  if (u256(d, 4) !== want.expected) refuse('The swap expects another amount than quoted');
  const min = u256(d, 6);
  // AVNU rounds the minimum down; one base unit of slack for it.
  const floor = (want.expected * BigInt(10_000 - want.slippageBps)) / 10_000n;
  if (min > want.expected || min + 1n < floor) refuse('The minimum received is outside your slippage');
  if (!same(d[8], want.account)) refuse('The swap pays out to another account');
  if (hex(d[9]) !== 0n) refuse('The swap carries an integrator fee');
  return { toAmountMin: min, approves: !!approve };
}

/** A fresh quote for `account`, built into calls and checked (see `checkAvnuCalls`). */
export async function buildAvnuSwap(req: QuoteRequest, account: string, signal: AbortSignal): Promise<AvnuSwapPlan> {
  const params = new URLSearchParams({
    sellTokenAddress: req.fromToken.address,
    buyTokenAddress: req.toToken.address,
    sellAmount: `0x${req.amount.toString(16)}`,
    takerAddress: account,
    size: '1',
  });
  const quotes = await getJson(`${AVNU_API}/quotes?${params}`, { signal });
  const quote = Array.isArray(quotes) ? quotes[0] : undefined;
  if (!quote?.quoteId || !quote.buyAmount) refuse('AVNU has no route for this amount right now');
  const expected = hex(quote.buyAmount);
  const built = await getJson(`${AVNU_API}/build`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      quoteId: quote.quoteId,
      takerAddress: account,
      slippage: req.slippageBps / 10_000,
      includeApprove: true,
    }),
  });
  if (hex(built?.chainId) !== hex(SN_MAIN)) refuse('AVNU built the swap for another network');
  const calls: StarknetCall[] = (built?.calls ?? []).map((call: any) => ({
    contractAddress: String(call.contractAddress),
    entrypoint: String(call.entrypoint),
    calldata: (call.calldata ?? []).map((value: unknown) => String(value)),
  }));
  const { toAmountMin, approves } = checkAvnuCalls(req.fromChain, calls, {
    account,
    sellToken: req.fromToken.address,
    buyToken: req.toToken.address,
    amount: req.amount,
    expected,
    slippageBps: req.slippageBps,
  });
  const dexes = [...new Set((quote.routes ?? []).map((r: any) => String(r.name)).filter(Boolean))];
  return {
    account,
    calls,
    amount: req.amount,
    toAmount: expected,
    toAmountMin,
    via: dexes.join(', ') || 'AVNU',
    approves,
    builtAt: Date.now(),
  };
}
