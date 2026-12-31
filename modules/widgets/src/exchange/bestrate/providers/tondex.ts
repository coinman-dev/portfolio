import { BrToken, NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { TON_CHAIN } from '../catalog';
import { baseUnits, getJson, humanAmount, isNativeToken, sameChain, sourceCoinUSD, toUnits } from './common';

/**
 * swap.coffee and DeDust: two more aggregators of TON's DEXs, both with a
 * public quote and no key. Neither takes a fee of its own: their quotes match
 * the pools' reserves less the pool fee (checked 2026-12-31).
 */
const COFFEE_API = 'https://backend.swap.coffee';
const DEDUST_API = 'https://api-mainnet.dedust.io/v1/router';
const SPLITS = 4;

const NAMES: Record<string, string> = {
  stonfi: 'STON.fi',
  stonfi_v1: 'STON.fi',
  stonfi_v2: 'STON.fi V2',
  dedust: 'DeDust',
  dedust_v2: 'DeDust V2',
  dedust_v3: 'DeDust V3',
  moon_v2: 'MOON',
  tonco: 'TONCO',
  tonco_v2: 'TONCO',
  coffee: 'Coffee',
};
const dexNames = (slugs: unknown[]) =>
  [...new Set(slugs.map((s) => String(s ?? '')).filter(Boolean).map((s) => NAMES[s] ?? s))].join(' + ');

const onlyWithinTon = (req: QuoteRequest) => {
  if (req.fromChain.type !== 'TON' || !sameChain(req)) throw new NoRoute(tr('swaps within TON only'));
};
/** Both write TON's coin as "native". */
const minter = (token: BrToken) => (isNativeToken(TON_CHAIN, token) ? 'native' : token.address);
/** Both name TON's coin by its ticker in links. */
const inLink = (token: BrToken) => (isNativeToken(TON_CHAIN, token) ? 'GRAM' : token.address);
const least = (amount: bigint, req: QuoteRequest) => (amount * BigInt(10_000 - req.slippageBps)) / 10_000n;
const gasUSD = (coins: number, req: QuoteRequest) => (coins > 0 && sourceCoinUSD(req) > 0 ? coins * sourceCoinUSD(req) : null);

const post = (url: string, body: unknown, signal: AbortSignal) =>
  getJson(url, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** swap.coffee's best route now (`direct`: only through pools of this very pair); `body.paths` is what its transactions are built from. */
export async function coffeeRoute(req: QuoteRequest, signal: AbortSignal, direct = false) {
  onlyWithinTon(req);
  const asset = (token: BrToken) => ({ blockchain: 'ton', address: minter(token) });
  const body = await post(
    `${COFFEE_API}/v1/route`,
    {
      input_token: asset(req.fromToken),
      output_token: asset(req.toToken),
      input_amount: Number(humanAmount(req.amount, req.fromToken.decimals)),
      max_splits: SPLITS,
      ...(direct ? { max_length: 2 } : {}),
    },
    signal
  );
  const toAmount = baseUnits(Number(body?.output_amount) || 0, req.toToken.decimals);
  if (toAmount <= 0n) throw new NoRoute(tr('no route'));
  // A path goes on in `next` after each hop.
  const hops: any[] = [];
  const walk = (paths: unknown) => {
    if (Array.isArray(paths)) for (const p of paths) hops.push(p), walk(p?.next);
  };
  walk(body.paths);
  return { body, hops, toAmount, via: dexNames(hops.map((p) => p?.dex)) || 'swap.coffee' };
}

/** The messages to sign for a route: `[{ address, value, cell }]`. */
export async function coffeeTransactions(route: any, account: string, slippageBps: number, signal: AbortSignal): Promise<any[]> {
  const body = await post(
    `${COFFEE_API}/v2/route/transactions`,
    { sender_address: account, slippage: slippageBps / 10_000, paths: route.paths },
    signal
  );
  return Array.isArray(body?.transactions) ? body.transactions : [];
}

export const swapCoffeeProvider: Provider = {
  id: 'swapcoffee',
  name: 'swap.coffee',
  async quote(req, signal) {
    const { hops, toAmount, via } = await coffeeRoute(req, signal);
    const amount = humanAmount(req.amount, req.fromToken.decimals);
    const site = new URLSearchParams({ ft: inLink(req.fromToken), st: inLink(req.toToken), fa: amount });
    return [
      {
        id: 'swapcoffee:quote',
        provider: 'swapcoffee',
        providerName: 'swap.coffee',
        via,
        toAmount,
        toAmountMin: least(toAmount, req),
        toUSD: 0,
        gasUSD: gasUSD(hops.reduce((sum, p) => sum + (Number(p?.average_gas) || 0), 0), req),
        extraUSD: 0,
        serviceFeePct: 0,
        fees: [],
        durationSec: 30,
        reliability: 2,
        site: { name: 'swap.coffee', url: `https://swap.coffee/dex?${site}` },
      },
    ];
  },
};

/** DeDust's best route now (`direct` as above); `body.swap_data` is what its transactions are built from. */
export async function dedustQuote(req: QuoteRequest, signal: AbortSignal, direct = false) {
  onlyWithinTon(req);
  const body = await post(
    `${DEDUST_API}/quote`,
    {
      in_minter: minter(req.fromToken),
      out_minter: minter(req.toToken),
      amount: req.amount.toString(),
      swap_mode: 'exact_in',
      slippage_bps: req.slippageBps,
      max_splits: SPLITS,
      // Counted in pools here, in tokens at swap.coffee.
      max_length: direct ? 1 : 3,
    },
    signal
  );
  let toAmount = 0n;
  try {
    toAmount = BigInt(String(body?.out_amount ?? '0'));
  } catch {
    /* not a number: no route */
  }
  if (toAmount <= 0n || body?.swap_is_possible === false) throw new NoRoute(tr('no route'));
  const steps = ((body?.swap_data?.routes ?? []) as any[]).flat();
  return { body, steps, toAmount, via: dexNames(steps.map((s) => s?.protocol_slug)) || 'DeDust' };
}

/** The messages to sign for a route: `[{ address, amount, payload }]`. */
export async function dedustTransactions(quote: any, account: string, signal: AbortSignal): Promise<any[]> {
  const body = await post(`${DEDUST_API}/swap`, { sender_address: account, swap_data: quote.swap_data }, signal);
  return Array.isArray(body?.transactions) ? body.transactions : [];
}

export const dedustProvider: Provider = {
  id: 'dedust',
  name: 'DeDust',
  async quote(req, signal) {
    const { steps, toAmount, via } = await dedustQuote(req, signal);
    const gas = steps.reduce((sum, s) => sum + (Number(s?.network_fee) || 0), 0);
    return [
      {
        id: 'dedust:quote',
        provider: 'dedust',
        providerName: 'DeDust',
        via,
        toAmount,
        toAmountMin: least(toAmount, req),
        toUSD: 0,
        gasUSD: gasUSD(toUnits(BigInt(Math.round(gas)), 9), req),
        extraUSD: 0,
        serviceFeePct: 0,
        fees: [],
        durationSec: 30,
        reliability: 2,
        site: { name: 'dedust.io', url: `https://dedust.io/swap/${inLink(req.fromToken)}/${inLink(req.toToken)}?amount=${req.amount}` },
      },
    ];
  },
};
