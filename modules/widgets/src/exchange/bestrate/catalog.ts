import { sha512_256 } from '@noble/hashes/sha2';
import { BrChain, BrToken, ChainType } from './types';

/**
 * Chains and tokens come from LI.FI's public lists: free to read, they cover
 * every family (EVM, Solana, Bitcoin, Sui, Tron) and carry USD prices.
 */
const LIFI_API = 'https://li.quest/v1';
const CACHE_MS = 10 * 60_000;

/**
 * UTXO coins that are not on LI.FI but that Maya Protocol, THORChain or NEAR
 * Intents swap. Their ids are our own, from a range LI.FI leaves unused (its
 * UTXO chains are 20000000000001…); prices come from CoinGecko.
 */
interface ExtraCoin {
  chain: BrChain;
  name: string;
  coingeckoId: string;
  decimals: number;
}

const extraCoin = (
  id: number,
  key: string,
  name: string,
  symbol: string,
  logo: string,
  explorer: string,
  coingeckoId: string,
  type: ChainType = 'UTXO',
  decimals = 8
): ExtraCoin => ({
  chain: { id, key, name, type, logo, nativeSymbol: symbol, nativeAddress: key, explorer },
  name,
  coingeckoId,
  decimals,
});

export const DASH_CHAIN_ID = 30000000000001;
export const LTC_CHAIN_ID = 30000000000002;
export const DOGE_CHAIN_ID = 30000000000003;
export const BCH_CHAIN_ID = 30000000000004;
export const XRP_CHAIN_ID = 30000000000005;
export const CARDANO_CHAIN_ID = 30000000000008;
export const COSMOS_CHAIN_ID = 30000000000011;

const CG_IMAGES = 'https://assets.coingecko.com/coins/images';
const EXTRA_COINS: ExtraCoin[] = [
  extraCoin(DASH_CHAIN_ID, 'dash', 'Dash', 'DASH', `${CG_IMAGES}/19/standard/dash-logo.png`, 'https://insight.dash.org/insight', 'dash'),
  extraCoin(LTC_CHAIN_ID, 'ltc', 'Litecoin', 'LTC', `${CG_IMAGES}/2/standard/litecoin.png`, 'https://litecoinspace.org', 'litecoin'),
  extraCoin(DOGE_CHAIN_ID, 'doge', 'Dogecoin', 'DOGE', `${CG_IMAGES}/5/standard/dogecoin.png`, 'https://dogechain.info', 'dogecoin'),
  extraCoin(BCH_CHAIN_ID, 'bch', 'Bitcoin Cash', 'BCH', `${CG_IMAGES}/780/standard/bitcoin-cash-circle.png`, 'https://bch.loping.net', 'bitcoin-cash'),
  // XRP has 6 decimals (drops) and its own address family.
  extraCoin(XRP_CHAIN_ID, 'xrp', 'XRP Ledger', 'XRP', `${CG_IMAGES}/44/standard/xrp-symbol-white-128.png`, 'https://xrpscan.com', 'ripple', 'XRPL', 6),
  extraCoin(CARDANO_CHAIN_ID, 'ada', 'Cardano', 'ADA', `${CG_IMAGES}/975/standard/cardano.png`, 'https://cardanoscan.io', 'cardano', 'CARDANO', 6),
  extraCoin(COSMOS_CHAIN_ID, 'atom', 'Cosmos Hub', 'ATOM', `${CG_IMAGES}/1481/standard/cosmos_hub.png`, 'https://www.mintscan.io/cosmos', 'cosmos', 'COSMOS', 6),
];
const extraOf = (chainId: number) => EXTRA_COINS.find((coin) => coin.chain.id === chainId);
/** Dash, Litecoin, Dogecoin, Bitcoin Cash, XRP, Cardano, Cosmos: networks LI.FI does not list. */
export const extraChain = (chainId: number): BrChain | undefined => extraOf(chainId)?.chain;

/**
 * Starknet, also missing from LI.FI. Its fee coin STRK is a token contract like
 * any other, so it stands in as the "native" coin (as NEAR Intents lists it).
 * Tokens and prices come from Layerswap's network list.
 */
export const STARKNET_CHAIN_ID = 30000000000006;
const STRK_ADDRESS = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
export const STARKNET_CHAIN: BrChain = {
  id: STARKNET_CHAIN_ID,
  key: 'starknet',
  name: 'Starknet',
  type: 'STARKNET',
  logo: 'https://cdn.layerswap.io/layerswap/networks/starknet_mainnet.png',
  nativeSymbol: 'STRK',
  nativeAddress: STRK_ADDRESS,
  explorer: 'https://voyager.online',
};

/** Starknet addresses are field elements: written with or without leading zeros. */
export const starknetAddress = (address: string) =>
  `0x${address.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;

/**
 * TON, missing from LI.FI as well. The network is still TON; its coin was
 * renamed from Toncoin (TON) to Gram (GRAM) on 15 June 2026. Relay, NEAR Intents
 * and Layerswap quote it; prices come from DefiLlama.
 */
export const TON_CHAIN_ID = 30000000000007;
export const TON_CHAIN: BrChain = {
  id: TON_CHAIN_ID,
  key: 'ton',
  name: 'TON',
  type: 'TON',
  logo: `${CG_IMAGES}/17980/standard/ton_symbol.png`,
  nativeSymbol: 'GRAM',
  nativeAddress: 'ton',
  explorer: 'https://tonviewer.com',
};

/**
 * Aptos and Stellar: a coin and two or three well-known tokens each, swapped by
 * NEAR Intents. (LI.FI added Stellar in September 2026, but only through NEAR
 * Intents or with two fees of 0.25%, so it is not asked.)
 */
export const APTOS_CHAIN_ID = 30000000000009;
export const APTOS_CHAIN: BrChain = {
  id: APTOS_CHAIN_ID,
  key: 'aptos',
  name: 'Aptos',
  type: 'APTOS',
  logo: `${CG_IMAGES}/26455/standard/aptos_round.png`,
  nativeSymbol: 'APT',
  nativeAddress: 'apt',
  explorer: 'https://explorer.aptoslabs.com',
};
export const STELLAR_CHAIN_ID = 30000000000010;
export const STELLAR_CHAIN: BrChain = {
  id: STELLAR_CHAIN_ID,
  key: 'stellar',
  name: 'Stellar',
  type: 'STELLAR',
  logo: `${CG_IMAGES}/100/standard/fmpFRHHQ_400x400.jpg`,
  nativeSymbol: 'XLM',
  nativeAddress: 'xlm',
  explorer: 'https://stellar.expert/explorer/public',
};

/** Algorand: swapped within itself only, by Haystack Router; no service here takes ALGO to other networks. */
export const ALGORAND_CHAIN_ID = 30000000000012;
export const ALGORAND_CHAIN: BrChain = {
  id: ALGORAND_CHAIN_ID,
  key: 'algo',
  name: 'Algorand',
  type: 'ALGORAND',
  logo: `${CG_IMAGES}/4380/standard/download.png`,
  nativeSymbol: 'ALGO',
  nativeAddress: 'algo',
  explorer: 'https://allo.info',
};

/** CRC-16/XMODEM, in the addresses of TON and Stellar. */
function crc16(bytes: number[]): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/**
 * A TON address as its account, `0:<hex>`: the same account is written
 * EQ… (bounceable), UQ… (non-bounceable) or raw. Null when it is not a
 * valid address (the user-friendly forms carry a checksum, which catches typos).
 */
export function tonAccount(address: string): string | null {
  const value = String(address ?? '').trim();
  const raw = /^(-?\d+):([0-9a-fA-F]{64})$/.exec(value);
  if (raw) return `${Number(raw[1])}:${raw[2].toLowerCase()}`;
  if (!/^[A-Za-z0-9_\-+/]{48}$/.test(value)) return null;
  let bin: string;
  try {
    bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  if (bin.length !== 36) return null;
  const bytes = Array.from(bin, (c) => c.charCodeAt(0));
  if (crc16(bytes.slice(0, 34)) !== (bytes[34] << 8) + bytes[35]) return null;
  const workchain = bytes[1] === 0xff ? -1 : bytes[1];
  return `${workchain}:${bytes.slice(2, 34).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** A Stellar account (G…): base32 of a version byte, the key and a checksum, which catches typos. */
export function isStellarAccount(address: string): boolean {
  const value = address.trim();
  if (!/^G[A-Z2-7]{55}$/.test(value)) return false;
  const bytes: number[] = [];
  let bits = 0;
  let count = 0;
  for (const c of value) {
    bits = ((bits << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c)) & 0xfff;
    count += 5;
    if (count >= 8) {
      count -= 8;
      bytes.push((bits >> count) & 0xff);
    }
  }
  return crc16(bytes.slice(0, 33)) === bytes[33] + (bytes[34] << 8);
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 32 bytes in base32; an address ends with four bytes of their hash, a transaction id does not. */
export function algorandText(key: Uint8Array, address = true): string {
  const bytes = address ? [...key, ...sha512_256(key).slice(-4)] : [...key];
  let out = '';
  let bits = 0;
  let count = 0;
  for (const b of bytes) {
    bits = ((bits << 8) | b) & 0xffff;
    count += 8;
    while (count >= 5) {
      count -= 5;
      out += BASE32[(bits >> count) & 31];
    }
  }
  return count ? out + BASE32[(bits << (5 - count)) & 31] : out;
}

/** The key of an Algorand address, or null when it is not one: the checksum catches typos. */
export function algorandBytes(address: string): Uint8Array | null {
  const value = address.trim();
  if (!/^[A-Z2-7]{58}$/.test(value)) return null;
  const bytes: number[] = [];
  let bits = 0;
  let count = 0;
  for (const c of value) {
    bits = ((bits << 5) | BASE32.indexOf(c)) & 0xfff;
    count += 5;
    if (count >= 8) {
      count -= 8;
      bytes.push((bits >> count) & 0xff);
    }
  }
  const key = Uint8Array.from(bytes.slice(0, 32));
  return algorandText(key) === value ? key : null;
}

/** A bech32 address (Cardano, Cosmos, Bitcoin…) with its checksum right; `residue` tells bech32m from it. */
export function isBech32(address: string, prefix: string, residue = 1): boolean {
  const value = address.trim();
  if (!value.startsWith(`${prefix}1`)) return false;
  const data = [...value.slice(prefix.length + 1)].map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
  if (data.length < 8 || data.includes(-1)) return false;
  const codes = [...prefix].map((c) => c.charCodeAt(0));
  let check = 1;
  for (const v of [...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31), ...data]) {
    const top = check >>> 25;
    check = ((check & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => {
      if ((top >> i) & 1) check ^= g;
    });
  }
  return check === residue;
}

/** Networks with their own short token list, kept here. */
const OWN_CHAINS: BrChain[] = [STARKNET_CHAIN, TON_CHAIN, APTOS_CHAIN, STELLAR_CHAIN, ALGORAND_CHAIN];

export const isExtraChain = (chainId: number) => Boolean(extraOf(chainId)) || OWN_CHAINS.some((c) => c.id === chainId);

/** Shown first, in this order; the rest follow by name. */
const POPULAR = [1, 42161, 8453, 56, 10, 137, 43114, 728126428, 1151111081099710, 20000000000001, DASH_CHAIN_ID, LTC_CHAIN_ID, STARKNET_CHAIN_ID, TON_CHAIN_ID, CARDANO_CHAIN_ID, STELLAR_CHAIN_ID, APTOS_CHAIN_ID, COSMOS_CHAIN_ID, ALGORAND_CHAIN_ID];

let chainsCache: { at: number; promise: Promise<BrChain[]> } | null = null;
/** The last list LI.FI returned (or the one saved by a previous run): used while LI.FI is down. */
let lastGoodChains: BrChain[] | null = null;
let servedFallback = false;

/** Seeds the fallback with the list saved by a previous run, if nothing newer is known. */
export function seedChains(saved: unknown): void {
  if (lastGoodChains || !Array.isArray(saved)) return;
  const valid = saved.filter(
    (c: any) => c && typeof c.id === 'number' && typeof c.key === 'string' && typeof c.name === 'string' && typeof c.nativeAddress === 'string'
  );
  // The list may be from an older version: the networks kept here come from here.
  if (valid.length) lastGoodChains = withOwnChains((valid as BrChain[]).filter((c) => !isExtraChain(c.id)));
}

/** LI.FI's networks and the ones it lacks, in the order shown. */
function withOwnChains(listed: BrChain[]): BrChain[] {
  const chains = [...listed];
  for (const own of [...EXTRA_COINS.map((coin) => coin.chain), ...OWN_CHAINS]) if (!chains.some((c) => c.id === own.id)) chains.push(own);
  const rank = (id: number) => {
    const i = POPULAR.indexOf(id);
    return i === -1 ? POPULAR.length : i;
  };
  return chains.sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
}

const CHAIN_ATTEMPT_TIMEOUT_MS = 15_000;
const CHAIN_RETRY_DELAYS_MS = [2_000, 5_000];
/** LI.FI answers these when it is overloaded or slow; worth asking again. */
const isTransientStatus = (status: number) => status === 408 || status === 425 || status === 429 || status >= 500;

async function fetchChainsBody(): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= CHAIN_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, CHAIN_RETRY_DELAYS_MS[attempt - 1]));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHAIN_ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(`${LIFI_API}/chains?chainTypes=EVM,SVM,UTXO,MVM,TVM`, { signal: controller.signal });
      if (res.ok) return await res.json();
      lastError = new Error(`chains: ${res.status}`);
      if (!isTransientStatus(res.status)) break;
    } catch (err: any) {
      // Network failure or our own timeout: both are worth a retry.
      lastError = err?.name === 'AbortError' ? new Error('chains: timeout') : err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

export function fetchChains(): Promise<BrChain[]> {
  if (chainsCache && Date.now() - chainsCache.at < CACHE_MS) return chainsCache.promise;
  const promise = fetchChainsBody()
    .then((body) => {
      const chains: BrChain[] = (body.chains ?? [])
        .filter((c: any) => c.mainnet !== false)
        .map((c: any) => ({
          id: c.id,
          key: c.key,
          name: c.name,
          type: c.chainType as ChainType,
          logo: c.logoURI,
          nativeSymbol: c.nativeToken?.symbol ?? c.coin,
          nativeAddress: c.nativeToken?.address ?? '0x0000000000000000000000000000000000000000',
          explorer: String(c.metamask?.blockExplorerUrls?.[0] ?? '').replace(/\/+$/, '') || undefined,
        }));
      const sorted = withOwnChains(chains);
      lastGoodChains = sorted;
      servedFallback = false;
      return sorted;
    })
    .catch((err) => {
      // Forget the failure so the next call asks LI.FI again.
      if (chainsCache?.promise === promise) chainsCache = null;
      if (lastGoodChains) {
        servedFallback = true;
        return lastGoodChains;
      }
      throw err;
    });
  chainsCache = { at: Date.now(), promise };
  return promise;
}

/** True when the last fetchChains() answer was the saved fallback, not LI.FI's fresh list. */
export const chainsAreFallback = () => servedFallback;

const tokensCache = new Map<number, { at: number; promise: Promise<BrToken[]> }>();

function toToken(t: any): BrToken {
  return {
    chainId: t.chainId,
    address: t.address,
    symbol: t.symbol,
    name: t.name ?? t.symbol,
    decimals: t.decimals,
    logo: t.logoURI,
    priceUSD: Number(t.priceUSD) || 0,
    status: t.verificationStatus === 'verified' ? 'verified' : t.verificationStatus === 'flagged' ? 'flagged' : 'unverified',
    coinKey: t.coinKey,
  };
}

/**
 * A chain's own coin has no contract to fake, so LI.FI's verification (made
 * for lookalike tokens) does not apply to it — e.g. ZEC comes back unverified.
 */
function withNativeTrust(token: BrToken, chain?: BrChain): BrToken {
  if (!chain || token.address.toLowerCase() !== chain.nativeAddress.toLowerCase()) return token;
  return { ...token, status: 'verified' };
}

/** Listed first, in this order, when present and verified. */
const MAJOR_COINS = ['USDT', 'USDC', 'DAI', 'USDS', 'WETH', 'WBTC', 'CBBTC', 'USDE', 'WBNB', 'WPOL', 'WAVAX'];

function tokenRank(token: BrToken, chain?: BrChain): number {
  if (chain && token.address.toLowerCase() === chain.nativeAddress.toLowerCase()) return 0;
  if (token.status !== 'verified') return token.status === 'flagged' ? 4000 : 3000;
  const major = MAJOR_COINS.indexOf((token.coinKey ?? '').toUpperCase());
  return major === -1 ? 2000 : 1 + major;
}

/** Native coin, then majors, then other verified tokens; lookalikes last. */
export function sortTokens(tokens: BrToken[], chain?: BrChain): BrToken[] {
  return [...tokens].sort((a, b) => tokenRank(a, chain) - tokenRank(b, chain) || a.symbol.localeCompare(b.symbol));
}

/**
 * A second opinion for tokens LI.FI leaves unverified: CoinGecko's token list
 * for the chain. A token counts as checked when CoinGecko lists that very
 * contract under the same symbol — a fake "USDT" has a different address, so
 * it stays unverified. Flagged tokens are left as they are.
 */
const COINGECKO_API = 'https://api.coingecko.com/api/v3';
const COINGECKO_LISTS = 'https://tokens.coingecko.com';
const COINGECKO_TIMEOUT_MS = 6_000;
/** Non-EVM chains CoinGecko's platform list gives no chain id for. */
const COINGECKO_PLATFORMS: Record<number, string> = {
  728126428: 'tron',
  1151111081099710: 'solana',
  9270000000000000: 'sui',
};

let platforms: Promise<Map<number, string>> | null = null;

function coingeckoPlatform(chainId: number): Promise<string | undefined> {
  if (COINGECKO_PLATFORMS[chainId]) return Promise.resolve(COINGECKO_PLATFORMS[chainId]);
  platforms ??= fetch(`${COINGECKO_API}/asset_platforms`, { signal: AbortSignal.timeout(COINGECKO_TIMEOUT_MS) })
    .then((res) => res.json())
    .then((list: any[]) => new Map(list.filter((p) => p.chain_identifier).map((p) => [Number(p.chain_identifier), String(p.id)])))
    .catch((err) => {
      platforms = null;
      throw err;
    });
  return platforms.then((map) => map.get(chainId));
}

/** EVM addresses compare in any case; base58 ones (Tron, Solana) as written. */
const listKey = (chain: BrChain | undefined, address: string, symbol: string) =>
  `${chain?.type === 'EVM' ? address.toLowerCase() : address}|${symbol.toUpperCase()}`;

const coingeckoLists = new Map<number, Promise<Set<string>>>();

function coingeckoListed(chain: BrChain): Promise<Set<string>> {
  let hit = coingeckoLists.get(chain.id);
  if (!hit) {
    hit = coingeckoPlatform(chain.id)
      .then((platform) => {
        if (!platform) return new Set<string>();
        return fetch(`${COINGECKO_LISTS}/${platform}/all.json`, { signal: AbortSignal.timeout(COINGECKO_TIMEOUT_MS) })
          .then((res) => (res.ok ? res.json() : { tokens: [] }))
          .then((body) => new Set<string>((body.tokens ?? []).map((t: any) => listKey(chain, String(t.address), String(t.symbol)))));
      })
      .catch(() => {
        // Try again next time; until then nothing gets upgraded.
        coingeckoLists.delete(chain.id);
        return new Set<string>();
      });
    coingeckoLists.set(chain.id, hit);
  }
  return hit;
}

async function confirmByCoinGecko(tokens: BrToken[], chain?: BrChain): Promise<BrToken[]> {
  if (!chain || !tokens.some((t) => t.status === 'unverified')) return tokens;
  const listed = await coingeckoListed(chain);
  if (!listed.size) return tokens;
  return tokens.map((t) =>
    t.status === 'unverified' && listed.has(listKey(chain, t.address, t.symbol)) ? { ...t, status: 'verified' } : t
  );
}

/** USD price from CoinGecko, else (it limits requests) from DefiLlama; DASH falls back to Maya's pool price. */
async function extraPrice(coin: ExtraCoin): Promise<number> {
  try {
    const res = await fetch(`${COINGECKO_API}/simple/price?ids=${coin.coingeckoId}&vs_currencies=usd`, { signal: AbortSignal.timeout(COINGECKO_TIMEOUT_MS) });
    const price = Number((await res.json())?.[coin.coingeckoId]?.usd);
    if (price > 0) return price;
  } catch {
    /* fall through */
  }
  try {
    const id = `coingecko:${coin.coingeckoId}`;
    const res = await fetch(`https://coins.llama.fi/prices/current/${id}`, { signal: AbortSignal.timeout(10_000) });
    const price = Number((await res.json())?.coins?.[id]?.price);
    if (price > 0) return price;
  } catch {
    /* fall through */
  }
  if (coin.chain.id !== DASH_CHAIN_ID) return 0;
  const res = await fetch('https://midgard.mayachain.info/v2/pool/DASH.DASH', { signal: AbortSignal.timeout(10_000) });
  return Number((await res.json())?.assetPriceUSD) || 0;
}

async function extraTokens(coin: ExtraCoin): Promise<BrToken[]> {
  return [
    {
      chainId: coin.chain.id,
      address: coin.chain.nativeAddress,
      symbol: coin.chain.nativeSymbol,
      name: coin.name,
      decimals: coin.decimals,
      logo: coin.chain.logo,
      priceUSD: await extraPrice(coin).catch(() => 0),
      status: 'verified',
      coinKey: coin.chain.nativeSymbol,
    },
  ];
}

/** The tokens Layerswap bridges on Starknet, with its USD prices. */
const STARKNET_TOKENS: Array<[symbol: string, name: string, address: string, decimals: number]> = [
  ['STRK', 'Starknet', STRK_ADDRESS, 18],
  ['ETH', 'Ether', '0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7', 18],
  ['USDC', 'USD Coin', '0x033068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb', 6],
  ['USDC.e', 'Bridged USDC', '0x053c91253bc9682c04929ca02ed00b3e423f6710d2ee7e0d5ebb06f3ecf368a8', 6],
  ['USDT', 'Tether USD', '0x068f5c6a61780768455de69077e07e89787839bf8166decfbf92b645209c0fb8', 6],
  ['WBTC', 'Wrapped BTC', '0x03fe2b97c1fd336e750087d68b9b867997fd64a2661ff3ca5a7c771641e8e7ac', 8],
  ['DAI', 'Dai', '0x05574eb6b8789a91466f902c380d978e472db68170ff82a5b650b95a58ddf4ad', 18],
];

/**
 * DefiLlama's market prices for Starknet tokens. Layerswap's own prices can
 * lag the market by more than 1%, which made fair quotes look "too good to be true".
 */
async function starknetPrices(addresses: string[]): Promise<Map<string, number>> {
  const prices = new Map<string, number>();
  try {
    const ids = addresses.map((a) => `starknet:${a}`).join(',');
    const res = await fetch(`https://coins.llama.fi/prices/current/${ids}`, { signal: AbortSignal.timeout(10_000) });
    const coins = (await res.json())?.coins ?? {};
    for (const [id, coin] of Object.entries<any>(coins)) {
      const price = Number(coin?.price);
      if (price > 0) prices.set(starknetAddress(id.slice('starknet:'.length)), price);
    }
  } catch (err) {
    console.warn('[BestRate] DefiLlama Starknet prices unavailable:', err);
  }
  return prices;
}

async function starknetTokens(): Promise<BrToken[]> {
  // Prices (and any token Layerswap adds) from its network list; the list
  // above still serves when Layerswap does not answer, unpriced.
  const listed = new Map<string, any>();
  try {
    const res = await fetch('https://api.layerswap.io/api/v2/networks', { signal: AbortSignal.timeout(15_000) });
    const network = ((await res.json())?.data ?? []).find((n: any) => n.name === 'STARKNET_MAINNET');
    for (const t of network?.tokens ?? []) if (t.contract) listed.set(starknetAddress(t.contract), t);
  } catch (err) {
    console.warn('[BestRate] Starknet token prices unavailable:', err);
  }
  const known = new Set(STARKNET_TOKENS.map(([, , address]) => address));
  const extra = [...listed.entries()]
    .filter(([address]) => !known.has(address))
    .map(([address, t]) => [String(t.symbol), String(t.display_asset ?? t.symbol), address, Number(t.decimals)] as const);
  const llama = await starknetPrices([...STARKNET_TOKENS, ...extra].map(([, , address]) => address));
  const tokens = [...STARKNET_TOKENS, ...extra].map(([symbol, name, address, decimals]): BrToken => {
    const t = listed.get(address);
    return {
      chainId: STARKNET_CHAIN_ID,
      address,
      symbol,
      name,
      decimals,
      logo: t?.logo,
      priceUSD: llama.get(address) || Number(t?.price_in_usd) || 0,
      status: 'verified',
      coinKey: symbol.toUpperCase(),
    };
  });
  return sortTokens(tokens, STARKNET_CHAIN);
}

type ListedToken = [symbol: string, name: string, address: string, decimals: number, coingeckoId: string, logo: string];

/** The TON coins the services here bridge (USDT is the jetton NEAR Intents, Rhino.fi and Layerswap list); other jettons come from STON.fi. */
const TON_TOKENS: ListedToken[] = [
  ['GRAM', 'Gram (formerly Toncoin, TON)', 'ton', 9, 'the-open-network', `${CG_IMAGES}/17980/standard/ton_symbol.png`],
  ['USDT', 'Tether USD', 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', 6, 'tether', `${CG_IMAGES}/325/standard/Tether.png`],
];

/** Tether's and Circle's own tokens; the addresses NEAR Intents swaps. */
const APTOS_TOKENS: ListedToken[] = [
  ['APT', 'Aptos', 'apt', 8, 'aptos', `${CG_IMAGES}/26455/standard/aptos_round.png`],
  ['USDT', 'Tether USD', '0x357b0b74bc833e95a115ad22604854d6b0fca151cecd94111770e5d6ffc9dc2b', 6, 'tether', `${CG_IMAGES}/325/standard/Tether.png`],
  ['USDC', 'USD Coin', '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b', 6, 'usd-coin', `${CG_IMAGES}/6319/standard/usdc.png`],
];

/** A Stellar token is a code and its issuer; the address here is the issuer. */
const STELLAR_TOKENS: ListedToken[] = [
  ['XLM', 'Stellar Lumens', 'xlm', 7, 'stellar', `${CG_IMAGES}/100/standard/fmpFRHHQ_400x400.jpg`],
  ['USDC', 'USD Coin', 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN', 7, 'usd-coin', `${CG_IMAGES}/6319/standard/usdc.png`],
];

/** A token of Algorand is a number; these are Circle's and Tether's own, and Algomint's BTC and ETH. */
const ALGORAND_TOKENS: ListedToken[] = [
  ['ALGO', 'Algorand', 'algo', 6, 'algorand', `${CG_IMAGES}/4380/standard/download.png`],
  ['USDC', 'USD Coin', '31566704', 6, 'usd-coin', `${CG_IMAGES}/6319/standard/usdc.png`],
  ['USDT', 'Tether USD', '312769', 6, 'tether', `${CG_IMAGES}/325/standard/Tether.png`],
  ['goBTC', 'goBTC (Algomint)', '386192725', 8, 'bitcoin', `${CG_IMAGES}/1/standard/bitcoin.png`],
  ['goETH', 'goETH (Algomint)', '386195940', 8, 'ethereum', `${CG_IMAGES}/279/standard/ethereum.png`],
];

const STONFI_API = 'https://api.ston.fi/v1';

/**
 * A jetton from STON.fi's list. "default_symbol" is STON.fi's own mark that
 * the token really is what its ticker says; others are shown as unverified.
 */
function stonfiToken(asset: any): BrToken | null {
  const meta = asset?.meta ?? asset ?? {};
  const address = String(asset?.contract_address ?? '');
  const decimals = Number(meta.decimals);
  if (asset?.kind !== 'Jetton' || !tonAccount(address) || !meta.symbol || !Number.isInteger(decimals)) return null;
  const tags: string[] = Array.isArray(asset.tags) ? asset.tags : [];
  const bad = asset.blacklisted === true || asset.deprecated === true || tags.some((tag) => /blacklist|scam|deprecated/.test(tag));
  return {
    chainId: TON_CHAIN_ID,
    address,
    symbol: String(meta.symbol),
    name: String(meta.display_name ?? meta.symbol),
    decimals,
    logo: meta.image_url || undefined,
    priceUSD: Number(asset.dex_price_usd) || 0,
    status: bad ? 'flagged' : tags.includes('default_symbol') ? 'verified' : 'unverified',
    coinKey: String(meta.symbol).toUpperCase(),
  };
}

/** Jettons with enough liquidity on STON.fi to swap; none when it does not answer (the two main coins stay). */
async function stonfiJettons(): Promise<BrToken[]> {
  try {
    const res = await fetch(`${STONFI_API}/assets/query`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ condition: 'asset:liquidity:very_high | asset:liquidity:high | asset:liquidity:medium' }),
      signal: AbortSignal.timeout(10_000),
    });
    const known = new Set(TON_TOKENS.map(([, , address]) => tonAccount(address)));
    return (((await res.json())?.asset_list ?? []) as any[])
      .map(stonfiToken)
      .filter((token): token is BrToken => !!token && !known.has(tonAccount(token.address)));
  } catch (err) {
    console.warn('[BestRate] TON token list unavailable:', err);
    return [];
  }
}

/** A list kept here, with DefiLlama's prices. */
async function listedTokens(chain: BrChain, list: ListedToken[]): Promise<BrToken[]> {
  const prices = new Map<string, number>();
  try {
    const ids = list.map(([, , , , id]) => `coingecko:${id}`).join(',');
    const res = await fetch(`https://coins.llama.fi/prices/current/${ids}`, { signal: AbortSignal.timeout(10_000) });
    for (const [id, coin] of Object.entries<any>((await res.json())?.coins ?? {})) {
      if (Number(coin?.price) > 0) prices.set(id.slice('coingecko:'.length), Number(coin.price));
    }
  } catch (err) {
    console.warn(`[BestRate] ${chain.name} prices unavailable:`, err);
  }
  return list.map(([symbol, name, address, decimals, id, logo]) => ({
    chainId: chain.id,
    address,
    symbol,
    name,
    decimals,
    logo,
    priceUSD: prices.get(id) ?? 0,
    status: 'verified' as const,
    coinKey: symbol,
  }));
}

async function tonTokens(): Promise<BrToken[]> {
  const [main, jettons] = await Promise.all([listedTokens(TON_CHAIN, TON_TOKENS), stonfiJettons()]);
  return sortTokens([...main, ...jettons], TON_CHAIN);
}

/** The networks above with a list of their own. */
const OWN_TOKENS: Record<number, () => Promise<BrToken[]>> = {
  [STARKNET_CHAIN_ID]: starknetTokens,
  [TON_CHAIN_ID]: tonTokens,
  [APTOS_CHAIN_ID]: () => listedTokens(APTOS_CHAIN, APTOS_TOKENS),
  [STELLAR_CHAIN_ID]: () => listedTokens(STELLAR_CHAIN, STELLAR_TOKENS),
  [ALGORAND_CHAIN_ID]: () => listedTokens(ALGORAND_CHAIN, ALGORAND_TOKENS),
};

/** Ethereum's list is several megabytes. */
const TOKENS_TIMEOUT_MS = 60_000;
const UNPRICED_MS = 30_000;

export function fetchTokens(chainId: number): Promise<BrToken[]> {
  const hit = tokensCache.get(chainId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.promise;
  const extra = extraOf(chainId);
  const own = OWN_TOKENS[chainId];
  const promise = own ? own() : extra ? extraTokens(extra) : Promise.all([
    fetch(`${LIFI_API}/tokens?chains=${chainId}`, { signal: AbortSignal.timeout(TOKENS_TIMEOUT_MS) }).then((res) => {
      if (!res.ok) throw new Error(`tokens: ${res.status}`);
      return res.json();
    }),
    fetchChains().catch(() => [] as BrChain[]),
  ]).then(async ([body, chains]) => {
    const chain = chains.find((c) => c.id === chainId);
    const tokens = ((body.tokens?.[chainId] ?? []) as any[]).map((t) => withNativeTrust(toToken(t), chain));
    return sortTokens(await confirmByCoinGecko(tokens, chain), chain);
  });
  const entry = { at: Date.now(), promise };
  tokensCache.set(chainId, entry);
  promise.then(
    // The price sources limit requests: a coin left without a price is asked for again soon.
    (list) => {
      if (isExtraChain(chainId) && !list[0]?.priceUSD) entry.at = Date.now() - CACHE_MS + UNPRICED_MS;
    },
    () => {
      if (tokensCache.get(chainId) === entry) tokensCache.delete(chainId);
    }
  );
  return promise;
}

/** One token by address — for pasted addresses and fresh prices. */
export async function fetchToken(chainId: number, address: string): Promise<BrToken | null> {
  if (chainId === STARKNET_CHAIN_ID) {
    if (!/^0x[0-9a-fA-F]{1,64}$/.test(address.trim())) return null;
    const wanted = starknetAddress(address);
    return (await fetchTokens(chainId)).find((t) => t.address === wanted) ?? null;
  }
  if (chainId === TON_CHAIN_ID) {
    const wanted = tonAccount(address);
    if (!wanted) return null;
    const listed = (await fetchTokens(chainId)).find((t) => tonAccount(t.address) === wanted);
    if (listed) return listed;
    const res = await fetch(`${STONFI_API}/assets/${encodeURIComponent(address.trim())}`);
    return res.ok ? stonfiToken((await res.json())?.asset) : null;
  }
  if (isExtraChain(chainId)) {
    return (await fetchTokens(chainId)).find((t) => t.address.toLowerCase() === address.trim().toLowerCase()) ?? null;
  }
  const res = await fetch(`${LIFI_API}/token?chain=${chainId}&token=${encodeURIComponent(address)}`);
  if (!res.ok) return null;
  const chain = (await fetchChains().catch(() => [] as BrChain[])).find((c) => c.id === chainId);
  const [token] = await confirmByCoinGecko([withNativeTrust(toToken(await res.json()), chain)], chain);
  return token;
}

export const isNative = (chain: BrChain, token: BrToken) =>
  token.address.toLowerCase() === chain.nativeAddress.toLowerCase();

/** USD price of a network's own coin, for fees charged in it; 0 when unknown. */
export const nativePriceOf = (chain: BrChain): Promise<number> =>
  fetchTokens(chain.id).then(
    (list) => list.find((token) => isNative(chain, token))?.priceUSD ?? 0,
    () => 0
  );

const STABLES = new Set([
  'USDC', 'USDT', 'DAI', 'USDS', 'USDE', 'FRAX', 'LUSD', 'BOLD', 'PYUSD', 'USDC.E', 'USDT0',
  'GHO', 'CRVUSD', 'USD1', 'FDUSD', 'TUSD', 'USDBC', 'SUSD', 'DOLA', 'USDB',
]);

export const isStable = (token: BrToken) => STABLES.has(token.symbol.toUpperCase());
