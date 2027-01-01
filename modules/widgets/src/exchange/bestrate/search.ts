import { NoRoute, Provider, ProviderId, QuoteRequest, RouteQuote } from './types';
import { amountUSD, toUnits } from './providers/common';
import { tr } from './i18n';
import { lifiProvider, jumperUrl } from './providers/lifi';
import { socketProvider } from './providers/socket';
import { relayProvider } from './providers/relay';
import { kyberswapProvider } from './providers/kyberswap';
import { cowProvider } from './providers/cow';
import { debridgeProvider } from './providers/debridge';
import { nearProvider } from './providers/near';
import { mayaProvider, thorchainProvider } from './providers/thorlike';
import { acrossProvider } from './providers/across';
import { veloraProvider } from './providers/velora';
import { sushiProvider } from './providers/sushi';
import { jupiterProvider } from './providers/jupiter';
import { cetusProvider } from './providers/cetus';
import { mayanProvider } from './providers/mayan';
import { layerswapProvider } from './providers/layerswap';
import { rhinoProvider } from './providers/rhino';
import { avnuProvider } from './providers/avnu';
import { fibrousProvider } from './providers/fibrous';
import { ekuboProvider } from './providers/ekubo';
import { stonfiProvider } from './providers/stonfi';
import { dedustProvider, swapCoffeeProvider } from './providers/tondex';
import { tenetProvider } from './providers/tenet';
import { chainflipProvider } from './providers/chainflip';
import { sunswapProvider } from './providers/sunswap';
import { haystackProvider } from './providers/haystack';

export const PROVIDERS: Provider[] = [
  socketProvider,
  relayProvider,
  acrossProvider,
  tenetProvider,
  sunswapProvider,
  haystackProvider,
  kyberswapProvider,
  veloraProvider,
  sushiProvider,
  cowProvider,
  debridgeProvider,
  nearProvider,
  mayaProvider,
  thorchainProvider,
  chainflipProvider,
  mayanProvider,
  jupiterProvider,
  cetusProvider,
  layerswapProvider,
  rhinoProvider,
  avnuProvider,
  fibrousProvider,
  ekuboProvider,
  stonfiProvider,
  swapCoffeeProvider,
  dedustProvider,
  lifiProvider,
];

/** What each service charges for itself, as published — shown in settings. */
export const PROVIDER_FEES: Record<ProviderId, string> = {
  socket: '0% with an API key; the public API adds its own',
  relay: '0% same-token bridging, 0.01% stables, up to 0.15% others',
  kyberswap: '0%, same chain only',
  cow: '0.003% stable pairs, 0.02% others, same chain only',
  debridge: '0.04% + a fixed fee in the native coin',
  near: '0.25% without a key; 0.01% stables / 0.20% others with one',
  maya: 'none; pool and outbound fees are in the price',
  thorchain: 'none; pool and outbound fees are in the price',
  chainflip: '0.10% of the network + 0.05% of the broker; BTC, SOL, TRX, USDT on Tron and others, by a deposit address',
  sunswap: 'none (pool fees are in the price); within Tron only — swap here through OneKey',
  haystack: '0.10%, read from each quote; within Algorand only — swap here through OneKey',
  across: "none; the relayer's capital fee is about 0.01%",
  tenet: '0.03% and the delivery fee; USDT from Ethereum and Arbitrum to TON, Tron, Celo and each other',
  velora: 'none, same chain only',
  sushi: 'none, same chain only',
  jupiter: 'none (Metis), within Solana only — site',
  cetus: 'none, within Sui only — site',
  mayan: '0–0.1% by route, read from each quote — site',
  lifi: '0.25% (jumper.xyz: none)',
  jumper: 'none — site only',
  layerswap: 'about 0.06%, read from each quote; Starknet and TON routes — site',
  rhino: '0.07% + network costs, read from each quote; Starknet and TON routes — site',
  avnu: '0.1%, read from each quote; within Starknet only — swap here through OneKey',
  fibrous: "0.15% router fee, read from Fibrous' router and taken off its quotes; within Starknet only — swap here through OneKey",
  ekubo: 'none (pool fees are in the price); within Starknet only — site',
  stonfi: 'none within TON; 0.1% between TON and other networks — site',
  swapcoffee: 'none (pool fees are in the price); within TON only — swap here through OneKey',
  dedust: 'none (pool fees are in the price); within TON only — swap here through OneKey',
};

/** The most any service may take for itself, % of the input. */
export const FEE_CAP_PCT = 0.25;
/** NEAR's 0.0001% protocol pip rides on top of a 0.25% tier; not worth excluding over. */
const CAP_EPSILON = 0.001;
/** Within this much of the best result, the more reliable service wins. */
export const CLOSE_PCT = 0.1;
const PROVIDER_TIMEOUT_MS = 15_000;

export interface Failure {
  provider: ProviderId;
  name: string;
  reason: string;
}

export interface SearchResult {
  routes: RouteQuote[];
  failures: Failure[];
}

function failureReason(err: any): string {
  if (err?.name === 'TimeoutError') return 'timed out';
  if (err instanceof NoRoute) return err.message;
  return `error: ${err?.message ?? err}`;
}

/** The services a search asks: a private swap only those that offer one. */
export const askedProviders = (req: QuoteRequest, enabled: (id: ProviderId) => boolean) =>
  PROVIDERS.filter((p) => enabled(p.id) && (!req.privateSwap || p.private));

/**
 * Asks every enabled service at once. `onProgress` fires as each one answers,
 * so a slow service holds up nothing but its own row.
 */
export async function searchRoutes(
  req: QuoteRequest,
  enabled: (id: ProviderId) => boolean,
  signal: AbortSignal,
  onProgress?: (partial: SearchResult, pending: number) => void
): Promise<SearchResult> {
  const routes: RouteQuote[] = [];
  const failures: Failure[] = [];
  // The services a private swap does not ask are listed as such.
  const providers = askedProviders(req, enabled);
  if (req.privateSwap) {
    for (const p of PROVIDERS) if (enabled(p.id) && !p.private) failures.push({ provider: p.id, name: p.name, reason: 'no private swaps' });
  }
  let pending = providers.length;
  if (!pending) onProgress?.({ routes, failures: [...failures] }, 0);
  await Promise.all(
    providers.map(async (provider) => {
      const timeout = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
      try {
        const found = await provider.quote(req, AbortSignal.any([signal, timeout]));
        if (found.length) routes.push(...found);
        else failures.push({ provider: provider.id, name: provider.name, reason: 'no route' });
      } catch (err) {
        if (signal.aborted) return;
        failures.push({ provider: provider.id, name: provider.name, reason: failureReason(err) });
      } finally {
        pending -= 1;
        if (!signal.aborted) onProgress?.({ routes: [...routes], failures: [...failures] }, pending);
      }
    })
  );
  return { routes, failures };
}

/** Reasons that speak of the size: the same service may do a smaller swap. */
const isAboutSize = (reason: string) =>
  /liquidit|no quote|no route|too (large|big|high)|greater than|exceed|at most|over its current limit|price impact/i.test(reason) ||
  [tr('no route'), tr('the amount is over its current limit')].includes(reason);
/** Shares of the amount asked for, one after another, until something answers. */
const SMALLER = [2n, 4n, 10n];

/** Three significant digits: 12,487.31 → 12,400. */
function roundDown(amount: bigint): bigint {
  const digits = amount.toString().length;
  const unit = digits > 3 ? 10n ** BigInt(digits - 3) : 1n;
  return (amount / unit) * unit;
}

/**
 * When nothing takes the whole amount: the largest share of it (a half, a
 * quarter, a tenth) that some service does swap. Only services that refused
 * over the size are asked again; `busy` names one that limits requests now.
 */
export interface Smaller {
  found: { amount: bigint; route: RankedRoute } | null;
  busy: string | null;
}

export async function largestRoute(
  req: QuoteRequest,
  failures: Failure[],
  capPct: number,
  signal: AbortSignal
): Promise<Smaller> {
  let busy: string | null = null;
  const again = PROVIDERS.filter((p) => failures.some((f) => f.provider === p.id && isAboutSize(f.reason)));
  if (!again.length) return { found: null, busy };
  for (const share of SMALLER) {
    const smaller = { ...req, amount: roundDown(req.amount / share) };
    if (smaller.amount <= 0n || signal.aborted) break;
    const found = await Promise.allSettled(
      again.map((p) => p.quote(smaller, AbortSignal.any([signal, AbortSignal.timeout(PROVIDER_TIMEOUT_MS)])))
    );
    found.forEach((r, i) => {
      if (r.status === 'rejected' && /too many requests|limits quotes/i.test(String(r.reason?.message))) busy = again[i].name;
    });
    const { ranked } = rankRoutes(found.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), smaller, capPct);
    const route = ranked.find((r) => !r.suspicious && !r.heavyLoss && !r.estimateOnly);
    if (route) return { found: { amount: smaller.amount, route }, busy: null };
  }
  return { found: null, busy };
}

export type Badge = 'recommended' | 'best' | 'zero-fee';

export interface RankedRoute extends RouteQuote {
  netUSD: number;
  /** Gas stood in from other routes on the same chain. */
  gasGuessed: boolean;
  overCap: boolean;
  /** Pays out clearly more than was put in — such quotes rarely execute. */
  suspicious: boolean;
  /** Loses more than 3% of the input. */
  heavyLoss: boolean;
  badges: Badge[];
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function rankRoutes(routes: RouteQuote[], req: QuoteRequest, capPct = FEE_CAP_PCT) {
  const inputUSD = amountUSD(req.amount, req.fromToken);
  const typicalGas = median(routes.map((r) => r.gasUSD).filter((g): g is number => g != null && g > 0));
  // One price for every route, so services quoting their own prices do not tilt
  // the order. Without one of ours it is the middle one of theirs (some give none).
  const units = (route: RouteQuote) => toUnits(route.toAmount, req.toToken.decimals);
  const price =
    req.toToken.priceUSD > 0
      ? req.toToken.priceUSD
      : median(routes.map((r) => r.toUSD / units(r)).filter((p) => Number.isFinite(p) && p > 0));

  const all: RankedRoute[] = routes.map((route) => {
    const toUSD = units(route) * price;
    const gasGuessed = route.gasUSD == null;
    const gas = route.gasUSD ?? typicalGas;
    const netUSD = toUSD - gas - route.extraUSD;
    return {
      ...route,
      toUSD,
      gasUSD: gas,
      netUSD,
      gasGuessed,
      overCap: route.serviceFeePct != null && route.serviceFeePct > capPct + CAP_EPSILON,
      suspicious: inputUSD > 0 && toUSD > inputUSD * 1.01,
      // Without a price of the coin received there is nothing to compare.
      heavyLoss: inputUSD > 0 && toUSD > 0 && netUSD < inputUSD * 0.97,
      badges: route.serviceFeePct === 0 && !route.estimateOnly ? ['zero-fee'] : [],
    };
  });
  // With no price at all only the amounts can be compared.
  const worth = (route: RankedRoute) => (price > 0 ? route.netUSD : units(route));
  all.sort((a, b) => worth(b) - worth(a));

  const eligible = all.filter((r) => !r.overCap && !r.suspicious && !r.estimateOnly);
  const best = eligible[0];
  if (best) {
    best.badges.unshift('best');
    const floor = worth(best) - Math.abs(worth(best)) * (CLOSE_PCT / 100);
    const close = eligible.filter((r) => worth(r) >= floor);
    const recommended = close.reduce((pick, r) => (r.reliability > pick.reliability ? r : pick), close[0]);
    recommended.badges.unshift('recommended');
  }

  return {
    inputUSD,
    ranked: all.filter((r) => !r.overCap),
    overCap: all.filter((r) => r.overCap),
  };
}

export interface OtherSite {
  name: string;
  url: string;
  note: string;
}

/** DefiLlama's chain names for LlamaSwap links. */
const LLAMA_CHAINS: Record<number, string> = {
  1: 'ethereum',
  10: 'optimism',
  56: 'bsc',
  100: 'gnosis',
  137: 'polygon',
  146: 'sonic',
  324: 'zksync',
  8453: 'base',
  42161: 'arbitrum',
  43114: 'avax',
  59144: 'linea',
  81457: 'blast',
  534352: 'scroll',
};

/** LlamaSwap compares the big aggregators within one EVM chain and adds no fee. */
function llamaSwap(req: QuoteRequest): OtherSite[] {
  const chain = LLAMA_CHAINS[req.fromChain.id];
  if (!chain || req.fromChain.id !== req.toChain.id) return [];
  const params = new URLSearchParams({ chain, from: req.fromToken.address, to: req.toToken.address });
  return [{ name: 'LlamaSwap', url: `https://swap.defillama.com/?${params}`, note: 'meta-aggregator, no fee of its own' }];
}

/** Sites worth a look that the comparison cannot quote directly. */
export function otherSites(req: QuoteRequest): OtherSite[] {
  return [
    { name: 'Rango', url: 'https://app.rango.exchange/', note: 'no fee on its own site' },
    { name: 'Jumper', url: jumperUrl(req), note: 'LI.FI without the 0.25% fee' },
    ...llamaSwap(req),
  ];
}
