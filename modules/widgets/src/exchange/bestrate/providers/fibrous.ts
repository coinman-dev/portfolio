import { BrChain, NoRoute, Provider, QuoteRequest } from '../types';
import { TrVars, tr } from '../i18n';
import { getJson, humanAmount, sameAddress, sameChain } from './common';
import { selector, starknetRpc, StarknetCall, StarknetSwapPlan } from '../execute/starknet';

/**
 * Fibrous, a swap aggregator on Starknet (Ekubo, Nostra, JediSwap, Haiko…).
 * No key. Its router takes a fee on-chain that the quote does not show
 * (0.15% when added; a mainnet dry run received 0.13% less than quoted), so
 * the fee is read from the router itself and taken off every quote here.
 * Signed here through OneKey like AVNU, or on app.fibrous.finance.
 */
const FIBROUS_API = 'https://api.fibrous.finance/starknet';
/** Fibrous' router on Starknet mainnet: the only contract its swaps may go to. */
export const FIBROUS_ROUTER = '0x00f6f4cf62e3c010e0ac2451cc7807b5eec19a40b0faacd00cca3914280fdf5a';
/** getRouterFee is in millionths. */
const FEE_SCALE = 1_000_000n;

const felt = (value: unknown) => {
  try {
    return BigInt(String(value ?? '0'));
  } catch {
    return -1n;
  }
};
const hexFelt = (value: unknown) => `0x${felt(value).toString(16)}`;

let feeCache: { at: number; fee: Promise<bigint> } | null = null;

/** The router's fee in millionths, as the contract has it now (kept 10 minutes). */
function routerFee(signal?: AbortSignal): Promise<bigint> {
  if (feeCache && Date.now() - feeCache.at < 10 * 60_000) return feeCache.fee;
  const fee = starknetRpc<string[]>(
    'starknet_call',
    { request: { contract_address: FIBROUS_ROUTER, entry_point_selector: selector('getRouterFee'), calldata: [] }, block_id: 'latest' },
    signal
  ).then((result) => {
    const value = felt(result?.[0]);
    // A fee above 1% is not what this integration was checked against.
    if (value < 0n || value > 10_000n) throw new NoRoute(tr('Fibrous router fee is {pct}% — not used', { pct: Number(value) / 10_000 }));
    return value;
  });
  feeCache = { at: Date.now(), fee };
  fee.catch(() => {
    if (feeCache?.fee === fee) feeCache = null;
  });
  return fee;
}

const afterFee = (amount: bigint, fee: bigint) => (amount * (FEE_SCALE - fee)) / FEE_SCALE;

function poolsOf(route: any): string {
  const names = new Set<string>();
  for (const part of Array.isArray(route?.route) ? route.route : []) {
    for (const hop of part?.swaps ?? []) for (const swap of Array.isArray(hop) ? hop : [hop]) if (String(swap?.poolName ?? "").trim()) names.add(String(swap.poolName).trim());
  }
  return [...names].join(', ');
}

function params(req: QuoteRequest, extra: Record<string, string> = {}) {
  return new URLSearchParams({
    amount: req.amount.toString(),
    tokenInAddress: req.fromToken.address,
    tokenOutAddress: req.toToken.address,
    ...extra,
  });
}

export const fibrousProvider: Provider = {
  id: 'fibrous',
  name: 'Fibrous',
  async quote(req: QuoteRequest, signal) {
    if (req.fromChain.type !== 'STARKNET' || !sameChain(req)) throw new NoRoute(tr('swaps within Starknet only'));
    const [route, fee] = await Promise.all([getJson(`${FIBROUS_API}/route?${params(req)}`, { signal }), routerFee(signal)]);
    if (!route?.success || !route.outputAmount) throw new NoRoute(tr('no route'));
    const quoted = felt(route.outputAmount);
    if (quoted <= 0n) throw new NoRoute(tr('no route'));
    const toAmount = afterFee(quoted, fee);
    const site = new URLSearchParams({
      tokenIn: req.fromToken.address,
      tokenOut: req.toToken.address,
      amount: humanAmount(req.amount, req.fromToken.decimals),
    });
    return [
      {
        id: `fibrous:${route.routeId ?? 'quote'}`,
        provider: 'fibrous',
        providerName: 'Fibrous',
        via: poolsOf(route) || 'Fibrous',
        toAmount,
        toAmountMin: (toAmount * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: 0,
        // Fibrous reports 0; the typical Starknet gas of the other routes stands in.
        gasUSD: null,
        extraUSD: 0,
        serviceFeePct: Number(fee) / 10_000,
        fees: [{ label: tr('Fibrous router fee (taken on-chain)'), usd: 0, included: true }],
        reliability: 2,
        site: { name: 'app.fibrous.finance', url: `https://app.fibrous.finance/?${site}` },
      },
    ];
  },
};

function refuse(reason: string, vars?: TrVars): never {
  throw new NoRoute(tr(reason, vars));
}

const u256 = (calldata: string[], at: number) => felt(calldata[at]) + (felt(calldata[at + 1]) << 128n);

/**
 * Checks Fibrous' calls: an approval of exactly the amount to its router,
 * then the router's `swap` selling exactly this token and amount, buying the
 * asked token for this account, with a minimum inside the slippage (after
 * the router fee). The router pays `destination` at least `min_received` or
 * reverts, which the dry run before signing shows.
 */
export function checkFibrousCalls(
  chain: BrChain,
  calls: StarknetCall[],
  want: { account: string; sellToken: string; buyToken: string; amount: bigint; expected: bigint; slippageBps: number }
): { toAmountMin: bigint } {
  const same = (a: unknown, b: string) => typeof a === 'string' && sameAddress(chain, a, b);
  if (calls.length !== 2) refuse('Fibrous returned {count} calls; expected an approval and a swap', { count: calls.length });
  const [approve, swap] = calls;
  if (approve.entrypoint !== 'approve' || !same(approve.contractAddress, want.sellToken)) refuse('Fibrous added an unexpected call');
  if (!same(approve.calldata[0], FIBROUS_ROUTER)) refuse("The approval is not to Fibrous' router");
  if (approve.calldata.length !== 3 || u256(approve.calldata, 1) !== want.amount) refuse('The approval is not exactly the amount');
  if (!same(swap.contractAddress, FIBROUS_ROUTER) || swap.entrypoint !== 'swap') refuse("The swap does not go to Fibrous' router");
  const d = swap.calldata;
  if (d.length < 8) refuse('Fibrous swap data is too short');
  if (!same(d[0], want.sellToken) || u256(d, 2) !== want.amount) refuse('The swap sells another token or amount');
  if (!same(d[1], want.buyToken)) refuse('The swap buys another token');
  const min = u256(d, 4);
  // Fibrous takes the slippage and its fee off the quote; one basis point of slack for the rounding.
  const floor = (want.expected * BigInt(10_000 - want.slippageBps)) / 10_000n;
  if (min > want.expected || min + want.expected / 10_000n + 1n < floor) refuse('The minimum received is outside your slippage');
  if (!same(d[6], want.account)) refuse('The swap pays out to another account');
  return { toAmountMin: min };
}

/** A fresh route for `account`, built into calls and checked (see `checkFibrousCalls`). */
export async function buildFibrousSwap(req: QuoteRequest, account: string, signal: AbortSignal): Promise<StarknetSwapPlan> {
  const fee = await routerFee(signal);
  // Fibrous' slippage is in percent of its (pre-fee) quote: the fee goes on top,
  // so the minimum still leaves the user's slippage after the fee is taken.
  const slippagePct = req.slippageBps / 100 + Number(fee) / 10_000;
  const body = await getJson(
    `${FIBROUS_API}/calldata?${params(req, { slippage: String(slippagePct), destination: account })}`,
    { signal }
  );
  const quoted = felt(body?.route?.outputAmount);
  if (!Array.isArray(body?.calldata) || quoted <= 0n) refuse('Fibrous has no route for this amount right now');
  const expected = afterFee(quoted, fee);
  const calls: StarknetCall[] = [
    { contractAddress: req.fromToken.address, entrypoint: 'approve', calldata: [FIBROUS_ROUTER, hexFelt(req.amount & ((1n << 128n) - 1n)), hexFelt(req.amount >> 128n)] },
    { contractAddress: FIBROUS_ROUTER, entrypoint: 'swap', calldata: body.calldata.map(hexFelt) },
  ];
  if (calls[1].calldata.includes('0x-1')) refuse('Fibrous swap data is not readable');
  const { toAmountMin } = checkFibrousCalls(req.fromChain, calls, {
    account,
    sellToken: req.fromToken.address,
    buyToken: req.toToken.address,
    amount: req.amount,
    expected,
    slippageBps: req.slippageBps,
  });
  return {
    account,
    calls,
    amount: req.amount,
    toAmount: expected,
    toAmountMin,
    via: poolsOf(body.route) || 'Fibrous',
    approves: true,
    builtAt: Date.now(),
    contract: FIBROUS_ROUTER,
    contractNote: tr("✓ Fibrous' router; every call checked"),
  };
}
