import { BrChain, BrToken, NoRoute, Provider, QuoteRequest } from '../types';
import { amountUSD, getJson, isNativeToken, sameAddress, sameChain, toUnits } from './common';
import { tr } from '../i18n';
import { formatAmount } from '../format';

/**
 * Chainflip: a network of its own that holds native coins in its vaults and
 * swaps them through USDC pools. A swap starts with a one-time deposit address
 * ("deposit channel") that a broker opens; the user sends the coins to it from
 * any wallet.
 *
 * Quotes and the state of a swap come from Chainflip's own service and need no
 * key. Opening a channel needs a broker: chainflip-broker.io, 0.05% on top of
 * the network's 0.10%.
 */
const CHAINFLIP_API = 'https://chainflip-swap.chainflip.io/v2';
const BROKER_API = 'https://chainflip-broker.io';
/**
 * CoinMan's own broker key, used unless the user gives one in the settings. It is
 * not a secret: the broker calls it an account id that is "safe to share", and it
 * can neither move coins nor change the account (that is the admin key, which is
 * never here).
 */
const COINMAN_KEY = '753d6cec554d468d8bc9cf8f5480fe50';
/** What the hosted broker takes; the quote includes it. */
const BROKER_BPS = 5;
/** A longer wait than this moves the price too far from the quote; the channel itself is open for about a day. */
const SEND_WITHIN_MS = 60 * 60_000;
/** Coins that come after the channel closed are lost: stop well before. */
const CLOSING_MARGIN_MS = 3 * 60 * 60_000;
/** How long Chainflip's service may take to show a new channel (usually about 20 s). */
const CONFIRM_TIMEOUT_MS = 120_000;
const CONFIRM_POLL_MS = 4_000;
/** How long the swap keeps trying before the deposit is refunded, in 6-second blocks. */
const BLOCKS_PER_MINUTE = 10;

interface CfChain {
  /** Chainflip's name for the network. */
  name: string;
  /** The broker's suffix for it: `btc.btc`, `usdc.eth`. */
  code: string;
  /** The coin of the network, and its tokens by contract. */
  native: string;
  tokens: Record<string, string>;
}

/** LI.FI chain id → what Chainflip swaps there (the broker's /assets, 1 January 2027). */
const CHAINS: Record<number, CfChain> = {
  1: {
    name: 'Ethereum',
    code: 'eth',
    native: 'ETH',
    tokens: {
      '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC',
      '0xdac17f958d2ee523a2206206994597c13d831ec7': 'USDT',
      '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': 'WBTC',
      '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': 'CBBTC',
      '0x826180541412d574cf1336d22c0c0a287822678a': 'FLIP',
    },
  },
  42161: {
    name: 'Arbitrum',
    code: 'arb',
    native: 'ETH',
    tokens: {
      '0xaf88d065e77c8cc2239327c5edb3a432268e5831': 'USDC',
      '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9': 'USDT',
    },
  },
  56: {
    name: 'Bsc',
    code: 'bsc',
    native: 'BNB',
    tokens: { '0x55d398326f99059ff775485246999027b3197955': 'USDT' },
  },
  20000000000001: { name: 'Bitcoin', code: 'btc', native: 'BTC', tokens: {} },
  1151111081099710: {
    name: 'Solana',
    code: 'sol',
    native: 'SOL',
    tokens: {
      EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
      Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
    },
  },
  728126428: {
    name: 'Tron',
    code: 'tron',
    native: 'TRX',
    tokens: { TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: 'USDT' },
  },
};

interface CfAsset {
  chain: string;
  asset: string;
  /** The broker's id of the asset. */
  id: string;
}

function assetOf(chain: BrChain, token: BrToken): CfAsset {
  const cf = CHAINS[chain.id];
  if (!cf) throw new NoRoute(tr('{chain} is not supported', { chain: chain.name }));
  const key = chain.type === 'EVM' ? token.address.toLowerCase() : token.address;
  const asset = isNativeToken(chain, token) ? cf.native : cf.tokens[key];
  if (!asset) throw new NoRoute(tr('{symbol} on {chain} is not supported', { symbol: token.symbol, chain: chain.name }));
  return { chain: cf.name, asset, id: `${asset.toLowerCase()}.${cf.code}` };
}

interface Dca {
  chunks: number;
  interval: number;
}

interface CfQuote {
  egress: bigint;
  /** What goes out at the worst accepted price. */
  minEgress: bigint;
  /** Output per unit of input, fees included. */
  price: number;
  slippagePct: number;
  livePricePct?: number;
  retryMinutes: number;
  durationSec?: number;
  lowLiquidity: boolean;
  feePct: number | null;
  fees: Array<{ type: string; asset: string; amount: bigint }>;
  dca?: Dca;
}

/** The quote's fees in USDC: everything passes through it, so the share is exact. */
function feeShare(q: any, from: CfAsset, to: CfAsset): number | null {
  const sum = (type: string) =>
    (q.includedFees ?? [])
      .filter((f: any) => f.type === type && f.asset === 'USDC')
      .reduce((total: number, f: any) => total + Number(f.amount), 0);
  const own = sum('NETWORK') + sum('BROKER');
  const through =
    from.asset === 'USDC'
      ? Number(q.depositAmount) - sum('INGRESS')
      : to.asset === 'USDC'
        ? Number(q.egressAmount) + sum('EGRESS') + own
        : Number(q.intermediateAmount) + own;
  return through > 0 && own > 0 ? Math.round((own / through) * 1e5) / 1e3 : null;
}

async function chainflipQuotes(req: QuoteRequest, signal: AbortSignal, slippagePct?: number): Promise<CfQuote[]> {
  const [from, to] = [assetOf(req.fromChain, req.fromToken), assetOf(req.toChain, req.toToken)];
  // Within one EVM network the exchanges there cost a fraction of the two transfers.
  if (sameChain(req) && req.fromChain.type === 'EVM') throw new NoRoute('only between networks');
  const params = new URLSearchParams({
    srcChain: from.chain,
    srcAsset: from.asset,
    destChain: to.chain,
    destAsset: to.asset,
    amount: req.amount.toString(),
    brokerCommissionBps: String(BROKER_BPS),
    // Large amounts also get a quote in many small parts.
    dcaEnabled: 'true',
  });
  const body = await getJson(`${CHAINFLIP_API}/quote?${params}`, { signal }).catch((err) => {
    const min = /below minimum[^(]*\((\d+)\)/i.exec(String(err?.message));
    if (!min) throw err;
    throw new NoRoute(
      tr("The amount is below {provider}'s minimum for this swap ({amount} {symbol})", {
        provider: 'Chainflip',
        amount: formatAmount(BigInt(min[1]), req.fromToken.decimals),
        symbol: req.fromToken.symbol,
      })
    );
  });
  return (Array.isArray(body) ? body : []).map((q: any) => {
    const slip = slippagePct ?? (Number(q.recommendedSlippageTolerancePercent) || 1);
    const egress = BigInt(q.egressAmount);
    const egressFee = (q.includedFees ?? [])
      .filter((f: any) => f.type === 'EGRESS' && f.asset === to.asset)
      .reduce((total: bigint, f: any) => total + BigInt(f.amount), 0n);
    const minEgress = egress - ((egress + egressFee) * BigInt(Math.round(slip * 100))) / 10_000n;
    const live = Number(q.recommendedLivePriceSlippageTolerancePercent);
    return {
      egress,
      minEgress: minEgress > 0n ? minEgress : 0n,
      price: Number(q.estimatedPrice),
      slippagePct: slip,
      livePricePct: live > 0 ? live : undefined,
      retryMinutes: Number(q.recommendedRetryDurationMinutes) || 30,
      durationSec: Number(q.estimatedDurationSeconds) || undefined,
      lowLiquidity: !!q.lowLiquidityWarning,
      feePct: feeShare(q, from, to),
      fees: (q.includedFees ?? []).map((f: any) => ({ type: String(f.type), asset: String(f.asset), amount: BigInt(f.amount) })),
      dca:
        q.type === 'DCA' && q.dcaParams
          ? { chunks: Number(q.dcaParams.numberOfChunks), interval: Number(q.dcaParams.chunkIntervalBlocks) }
          : undefined,
    };
  });
}

const FEE_LABELS: Record<string, string> = {
  INGRESS: 'Receiving the deposit',
  NETWORK: 'Chainflip network fee',
  BROKER: 'Broker fee (chainflip-broker.io)',
  EGRESS: 'Sending the payout',
};

export const chainflipProvider: Provider = {
  id: 'chainflip',
  name: 'Chainflip',
  async quote(req, signal) {
    const quotes = await chainflipQuotes(req, signal);
    const feeUSD = (fee: CfQuote['fees'][number]): number => {
      // In the coins themselves (USDT of BNB Chain has 18 decimals); the others in USDC.
      if (fee.type === 'INGRESS') return amountUSD(fee.amount, req.fromToken);
      if (fee.type === 'EGRESS') return amountUSD(fee.amount, req.toToken);
      return fee.asset === 'USDC' || fee.asset === 'USDT' ? toUnits(fee.amount, 6) : 0;
    };
    return quotes.map((q) => ({
      id: `chainflip:${q.dca ? 'parts' : 'whole'}`,
      provider: 'chainflip' as const,
      providerName: 'Chainflip',
      via: q.dca ? tr('Chainflip pools, in {count} parts', { count: q.dca.chunks }) : tr('Chainflip pools'),
      toAmount: q.egress,
      toAmountMin: q.minEgress,
      toUSD: amountUSD(q.egress, req.toToken),
      // A plain transfer to the deposit address, paid in the user's own wallet.
      gasUSD: null,
      extraUSD: 0,
      serviceFeePct: q.feePct ?? 0.15,
      serviceFeeNote: '0.10% of the network and 0.05% of the broker, already taken off',
      fees: q.fees
        .filter((f) => FEE_LABELS[f.type] && f.amount > 0n)
        .map((f) => ({ label: FEE_LABELS[f.type], usd: feeUSD(f), included: true })),
      durationSec: q.durationSec,
      reliability: 2 as const,
      capacityWarning: q.lowLiquidity ? tr('Chainflip warns of little liquidity for this pair right now') : undefined,
      site: { name: 'swap.chainflip.io', url: 'https://swap.chainflip.io/' },
      chainflip: { dca: q.dca, slippagePct: q.slippagePct },
    }));
  },
};

/** A deposit channel, confirmed by Chainflip: send the coins to `address` before `deadline`. */
export interface ChainflipDeposit {
  address: string;
  amountIn: bigint;
  amountOut: bigint;
  minAmountOut: bigint;
  /** ms since epoch. */
  deadline: number;
  timeEstimate?: number;
  /** `block-Network-number`: the channel's id on Chainflip. */
  channel: string;
  /** When the address closes (ms since epoch): coins confirmed later are lost. */
  closes?: number;
}

async function openChannel(key: string, params: URLSearchParams, signal: AbortSignal): Promise<any> {
  const res = await fetch(`${BROKER_API}/swap?${params}`, { signal, headers: { 'x-api-key': key } });
  const text = await res.text();
  let body: any = {};
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: the status below says enough.
  }
  if (res.status === 401) throw new NoRoute('the Chainflip broker did not accept the API key: put your own free key from chainflip-broker.io in Best Rate settings (gear)');
  if (res.status === 429) throw new NoRoute('too many requests right now — try Refresh in a minute');
  if (!res.ok) throw new NoRoute(String(body.detail ?? body.title ?? `chainflip-broker.io: ${res.status}`).slice(0, 200));
  return body;
}

const channelUrl = (channel: string) => `${CHAINFLIP_API}/swaps/${encodeURIComponent(channel)}`;
export const chainflipScanUrl = (channel: string) => `https://scan.chainflip.io/channels/${channel}`;

/**
 * The broker's answer is not taken on trust: in June 2026 a broker showed the
 * address of someone else's channel and the coins went to that person. So the
 * channel is read back from Chainflip's own service, and every field that
 * decides where the coins go must be the one asked for.
 */
function checkChannel(
  info: any,
  asked: { address: string; req: QuoteRequest; refundTo: string; from: CfAsset; to: CfAsset; minPrice: number; dca?: Dca }
): void {
  const { req, from, to } = asked;
  const refuse = (what: string) => {
    throw new NoRoute(tr('By Chainflip the deposit address does not match the request ({what}). Do not send anything to it.', { what: tr(what) }));
  };
  const channel = info.depositChannel ?? {};
  if (!sameAddress(req.fromChain, String(channel.depositAddress ?? ''), asked.address)) refuse('deposit address');
  if (info.srcChain !== from.chain || info.srcAsset !== from.asset) refuse('coin to send');
  if (info.destChain !== to.chain || info.destAsset !== to.asset) refuse('coin to receive');
  if (!sameAddress(req.toChain, String(info.destAddress ?? ''), req.toAddress ?? '')) refuse('receiver');
  const limits = info.fillOrKillParams ?? channel.fillOrKillParams ?? {};
  if (!sameAddress(req.fromChain, String(limits.refundAddress ?? ''), asked.refundTo)) refuse('refund address');
  if (!(Number(limits.minPrice) >= asked.minPrice * (1 - 1e-6))) refuse('minimum price');
  const commission = (info.brokers ?? []).reduce((total: number, b: any) => total + (Number(b.commissionBps) || 0), 0);
  if (commission > BROKER_BPS) refuse('broker fee');
  if (info.ccmParams) refuse('kind of payout');
  const dca = info.dcaParams ?? channel.dcaParams;
  if (asked.dca ? Number(dca?.numberOfChunks) !== asked.dca.chunks : Number(dca?.numberOfChunks ?? 1) > 1) refuse('number of parts');
  if (channel.isExpired) refuse('closing time');
}

/** Waits until Chainflip's own service knows the channel. */
async function readChannel(channel: string, signal: AbortSignal): Promise<any> {
  const until = Date.now() + CONFIRM_TIMEOUT_MS;
  for (;;) {
    const res = await fetch(channelUrl(channel), { signal }).catch((err) => {
      if (signal.aborted) throw err;
      return null;
    });
    if (res?.ok) {
      const info = await res.json().catch(() => null);
      if (info?.depositChannel?.depositAddress) return info;
    }
    if (Date.now() > until) {
      throw new NoRoute('Chainflip has not confirmed the deposit address. Nothing was sent: try again in a few minutes.');
    }
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_POLL_MS));
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  }
}

export interface ChainflipOptions {
  /** The user's own broker key; CoinMan's without one. */
  key?: string;
  /** Checked by the caller: a wrong one loses the coins if the swap fails. */
  refundTo: string;
  /** The largest accepted drop of the price, %: below it the coins go back. */
  slippagePct: number;
  /** In parts, as the chosen route was quoted. */
  inParts: boolean;
  /** Called when the address is there and is being checked with Chainflip. */
  onChecking?: () => void;
}

/** A fresh quote, then a deposit channel for it, returned only after Chainflip confirmed it. */
export async function chainflipDeposit(req: QuoteRequest, opts: ChainflipOptions, signal: AbortSignal): Promise<ChainflipDeposit> {
  if (!req.toAddress) throw new NoRoute('enter the receiver address');
  const [from, to] = [assetOf(req.fromChain, req.fromToken), assetOf(req.toChain, req.toToken)];
  const quotes = await chainflipQuotes(req, signal, opts.slippagePct);
  const quote = quotes.find((q) => !!q.dca === opts.inParts) ?? quotes[0];
  if (!quote || !(quote.price > 0)) throw new NoRoute('no quote');
  const limit = quote.price * (1 - opts.slippagePct / 100);
  // A plain decimal, without an exponent: 48811.73922100, 0.001212345678901234.
  const minimumPrice = limit.toFixed(limit >= 1 ? 8 : 18);
  const minPrice = Number(minimumPrice);
  const params = new URLSearchParams({
    sourceAsset: from.id,
    destinationAsset: to.id,
    destinationAddress: req.toAddress,
    minimumPrice,
    refundAddress: opts.refundTo,
    retryDurationInBlocks: String(quote.retryMinutes * BLOCKS_PER_MINUTE),
    // The user's own commission at the broker, if one is set, is not added.
    commissionBps: '0',
  });
  if (quote.livePricePct) params.set('livePriceSlippageTolerancePercent', String(quote.livePricePct));
  if (quote.dca) {
    params.set('numberOfChunks', String(quote.dca.chunks));
    params.set('chunkIntervalBlocks', String(quote.dca.interval));
  }
  const opened = await openChannel(opts.key || COINMAN_KEY, params, signal);
  if (!opened.address || !opened.issuedBlock || opened.channelId == null) throw new NoRoute('no deposit address in the answer');
  opts.onChecking?.();
  const channel = `${opened.issuedBlock}-${from.chain}-${opened.channelId}`;
  const info = await readChannel(channel, signal);
  checkChannel(info, { address: opened.address, req, refundTo: opts.refundTo, from, to, minPrice, dca: quote.dca });
  const closes = Number(info.depositChannel.estimatedExpiryTime) || 0;
  const deadline = Math.min(Date.now() + SEND_WITHIN_MS, closes ? closes - CLOSING_MARGIN_MS : Infinity);
  if (deadline < Date.now()) throw new NoRoute('the deposit address closes too soon: ask for a new one');
  return {
    address: opened.address,
    amountIn: req.amount,
    amountOut: quote.egress,
    minAmountOut: quote.minEgress,
    deadline,
    timeEstimate: quote.durationSec,
    channel,
    closes: closes || undefined,
  };
}

export type ChainflipState = { state: 'pending' | 'done' | 'refunded' | 'failed'; detail?: string };

const STATE_TEXT: Record<string, string> = {
  WAITING: 'waiting for the deposit',
  RECEIVING: 'the deposit is being confirmed',
  SWAPPING: 'swapping',
  SENDING: 'sending the payout',
  SENT: 'the payout is on its way',
};

/** All that Chainflip tells about a channel's swap. */
export const chainflipSwap = (channel: string, signal: AbortSignal) => getJson(channelUrl(channel), { signal });

/** Where a swap stands, from Chainflip's own service; no key needed. */
export async function chainflipStatus(channel: string, signal: AbortSignal): Promise<ChainflipState> {
  const info = await chainflipSwap(channel, signal);
  const state = String(info.state ?? '');
  const refunded = !!info.refundEgress;
  if (state === 'COMPLETED') {
    if (!refunded) return { state: 'done' };
    return info.swapEgress ? { state: 'done', detail: tr('a part was returned to the refund address') } : { state: 'refunded' };
  }
  if (state === 'FAILED') {
    const failure = info.deposit?.failure ?? info.swapEgress?.failure ?? info.refundEgress?.failure;
    return { state: 'failed', detail: failure?.reason?.message ?? failure?.reason?.name ?? failure?.mode };
  }
  if (state === 'WAITING' && info.depositChannel?.isExpired) {
    return { state: 'failed', detail: tr('the deposit address has closed and no deposit came') };
  }
  return { state: 'pending', detail: STATE_TEXT[state] ? tr(STATE_TEXT[state]) : state.toLowerCase() };
}
