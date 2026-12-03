/**
 * Token prices in USD from yearn.fi's `/api/prices/spot` (a public proxy to
 * prices.yearn.dev, CORS `*`). yearn.fi switched to it when yDaemon — the old
 * source of `tvl.price` — was shut down (ydaemon.yearn.fi no longer resolves).
 * Coins are `chain:address` keys, at most 50 per request; a coin without a
 * known price comes back without one.
 */

import { YEARN_API, YEARN_API_TIMEOUT_MS } from './constants';

const CHAIN_NAMES: Record<number, string> = {
  1: 'ethereum',
  10: 'optimism',
  100: 'gnosis',
  137: 'polygon',
  146: 'sonic',
  250: 'fantom',
  8453: 'base',
  42161: 'arbitrum',
  80094: 'berachain',
  747474: 'katana',
};
const CHAIN_IDS: Record<string, number> = Object.fromEntries(
  Object.entries(CHAIN_NAMES).map(([id, name]) => [name, Number(id)])
);

const BATCH_SIZE = 50;
const PARALLEL = 4;
const CACHE_MS = 120_000;
const ZERO = '0x0000000000000000000000000000000000000000';

export interface PriceToken {
  chainId: number;
  address?: string | null;
}

/** `${chainId}:${lowercase address}` */
export const priceKey = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Known prices; 0 marks a coin the service has no price for. */
const cache = new Map<string, { at: number; price: number }>();

async function fetchBatch(keys: string[]): Promise<void> {
  const coins = keys.map((key) => {
    const [chainId, address] = key.split(':');
    return `${CHAIN_NAMES[Number(chainId)]}:${address}`;
  });
  const url = `${YEARN_API}/prices/spot?coins=${encodeURIComponent(JSON.stringify(coins))}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(YEARN_API_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`prices/spot: ${res.status} ${res.statusText}`);
  const body = await res.json();
  const at = Date.now();
  for (const key of keys) cache.set(key, { at, price: 0 });
  for (const [coin, entry] of Object.entries<any>(body?.coins ?? {})) {
    const [chain, address] = coin.split(':');
    const chainId = CHAIN_IDS[chain?.toLowerCase()];
    const point = Array.isArray(entry?.prices)
      ? entry.prices.find((p: any) => Number.isFinite(p?.price) && p.price > 0)
      : undefined;
    if (chainId && address && point) cache.set(priceKey(chainId, address), { at, price: point.price });
  }
}

/**
 * Prices of `tokens`, keyed by `priceKey`; tokens without a price are left
 * out. Asks in the given order, so the tokens that matter most go first.
 * A batch that fails is skipped; the others still count.
 */
export async function fetchSpotPrices(tokens: PriceToken[]): Promise<Record<string, number>> {
  const now = Date.now();
  const keys = [
    ...new Set(
      tokens
        .filter((t) => CHAIN_NAMES[t.chainId] && t.address && t.address.toLowerCase() !== ZERO)
        .map((t) => priceKey(t.chainId, t.address as string))
    ),
  ];
  const missing = keys.filter((key) => {
    const hit = cache.get(key);
    return !hit || now - hit.at > CACHE_MS;
  });

  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += BATCH_SIZE) batches.push(missing.slice(i, i + BATCH_SIZE));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++];
      await fetchBatch(batch).catch((err) => console.warn('[spotPrices]', err));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, batches.length) }, worker));

  const out: Record<string, number> = {};
  for (const key of keys) {
    const price = cache.get(key)?.price ?? 0;
    if (price > 0) out[key] = price;
  }
  return out;
}
