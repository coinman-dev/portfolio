import { BrChain, NoRoute, Provider, QuoteRequest } from '../types';
import { getJson, humanAmount, isNativeToken, receiverOf, sameAddress, senderOf, standInOf } from './common';
import { tr } from '../i18n';
import {
  APTOS_CHAIN_ID, BCH_CHAIN_ID, CARDANO_CHAIN_ID, DASH_CHAIN_ID, DOGE_CHAIN_ID, LTC_CHAIN_ID, STARKNET_CHAIN_ID,
  STELLAR_CHAIN_ID, TON_CHAIN_ID, XRP_CHAIN_ID, isStable,
} from '../catalog';

/**
 * NEAR Intents' 1Click API: solvers compete to fill; funds go to a one-time
 * deposit address. Without an API key 1Click adds up to 0.25%; with a free
 * partner key it is 0.20%, or 0.01% on stablecoin pairs.
 */
const ONE_CLICK = 'https://1click.chaindefuser.com/v0';

/** LI.FI chain id → 1Click blockchain code. */
const BLOCKCHAINS: Record<number, string> = {
  1: 'eth',
  42161: 'arb',
  8453: 'base',
  56: 'bsc',
  137: 'pol',
  10: 'op',
  43114: 'avax',
  100: 'gnosis',
  80094: 'bera',
  143: 'monad',
  196: 'xlayer',
  9745: 'plasma',
  2741: 'abs',
  534352: 'scroll',
  4663: 'hood',
  728126428: 'tron',
  1151111081099710: 'sol',
  20000000000001: 'btc',
  20000000000005: 'zec',
  [DASH_CHAIN_ID]: 'dash',
  [LTC_CHAIN_ID]: 'ltc',
  [DOGE_CHAIN_ID]: 'doge',
  [BCH_CHAIN_ID]: 'bch',
  [XRP_CHAIN_ID]: 'xrp',
  9270000000000000: 'sui',
  [STARKNET_CHAIN_ID]: 'starknet',
  [TON_CHAIN_ID]: 'ton',
  [CARDANO_CHAIN_ID]: 'cardano',
  [APTOS_CHAIN_ID]: 'aptos',
  [STELLAR_CHAIN_ID]: 'stellar',
};

/**
 * 1Click blockchain code → the network name near.com uses in its links
 * (near.com/swap?from=SYMBOL:network&to=…). near-intents.org moved there and
 * closes on 30 June 2026.
 */
const NEAR_COM_NETWORKS: Record<string, string> = {
  eth: 'eth',
  arb: 'arbitrum',
  base: 'base',
  bsc: 'bsc',
  pol: 'polygon',
  op: 'optimism',
  avax: 'avalanche',
  gnosis: 'gnosis',
  bera: 'berachain',
  monad: 'monad',
  xlayer: 'layerx',
  plasma: 'plasma',
  scroll: 'scroll',
  hood: 'hood',
  tron: 'tron',
  sol: 'solana',
  btc: 'bitcoin',
  zec: 'zcash',
  dash: 'dash',
  ltc: 'litecoin',
  doge: 'dogecoin',
  bch: 'bitcoincash',
  xrp: 'xrpledger',
  sui: 'sui',
  starknet: 'starknet',
  ton: 'ton',
  cardano: 'cardano',
  aptos: 'aptos',
  stellar: 'stellar',
};

/** near.com's symbol for a 1Click token: the few that differ are renamed. */
function nearComSymbol(token: { symbol: string; blockchain: string }): string {
  const symbol = token.symbol.replace(/_?\(DEPRECATED\)$/, '');
  if (symbol === 'WETH' && ['eth', 'arb', 'gnosis'].includes(token.blockchain)) return 'wETH';
  if (symbol === 'USDT0' && token.blockchain === 'arb') return 'USDT';
  return symbol;
}

/**
 * near.com's swap page with the pair chosen (the plain page when a side has
 * no link name). It is behind a sign-in that drops the query of a direct
 * /swap link, so the link goes through /login?redirect=…: near.com goes on
 * to that page with its query after the sign-in, and at once when signed in.
 */
function nearComUrl(from: any, to: any): string {
  const side = (t: any) => (NEAR_COM_NETWORKS[t.blockchain] ? `${nearComSymbol(t)}:${NEAR_COM_NETWORKS[t.blockchain]}` : null);
  const [a, b] = [side(from), side(to)];
  const swap = a && b ? `/swap?${new URLSearchParams({ from: a, to: b })}` : '/swap';
  return `https://near.com/login?${new URLSearchParams({ redirect: swap })}`;
}

/**
 * 1Click refuses the usual EVM stand-in (0x…dEaD, a burn address) as
 * recipient or refund address; quotes without a wallet use this one instead.
 */
const EVM_BURN = '0x000000000000000000000000000000000000dead';
const EVM_STAND_IN = '0x1111111111111111111111111111111111111111';
const usable = (address: string) => (address.toLowerCase() === EVM_BURN ? EVM_STAND_IN : address);

/** An address as 1Click takes it: Aptos ones with all 64 digits. */
const written = (chain: BrChain, address: string) =>
  chain.type === 'APTOS' ? `0x${address.trim().toLowerCase().replace(/^0x/, '').padStart(64, '0')}` : address;

const HORIZON = 'https://horizon.stellar.org';

/**
 * A Stellar account gets coins only once it is active, and a token only once its
 * owner has added it (a trustline). 1Click does not check: it fails or refunds.
 */
async function checkStellarReceiver(req: QuoteRequest, address: string, signal: AbortSignal): Promise<void> {
  const res = await fetch(`${HORIZON}/accounts/${address}`, { signal });
  if (res.status === 404) throw new NoRoute('the receiving Stellar account is not active yet: send at least 1 XLM to it first');
  if (!res.ok) throw new NoRoute(tr('cannot check the receiving Stellar account right now ({status}): try again', { status: res.status }));
  if (isNativeToken(req.toChain, req.toToken)) return;
  const { balances = [] } = await res.json();
  const added = balances.some((b: any) => b.asset_code === req.toToken.symbol && b.asset_issuer === req.toToken.address);
  if (!added) {
    throw new NoRoute(
      tr('the receiving Stellar account has not added {symbol}: add this token in its wallet first', { symbol: req.toToken.symbol })
    );
  }
}

let tokens: Promise<any[]> | null = null;
const TOKENS_TIMEOUT_MS = 12_000;

function oneClickTokens(): Promise<any[]> {
  tokens ??= fetch(`${ONE_CLICK}/tokens`, { signal: AbortSignal.timeout(TOKENS_TIMEOUT_MS) })
    .then(async (res) => {
      const list = res.ok ? await res.json() : null;
      // Kept until the app closes: an error page must not be.
      if (!Array.isArray(list)) throw new Error(`NEAR Intents tokens: ${res.status}`);
      // Some are listed twice, the one to be switched off first.
      const old = (t: any) => /deprecated/i.test(String(t.symbol));
      return [...list.filter((t) => !old(t)), ...list.filter(old)];
    })
    .catch((err) => {
      tokens = null;
      throw err;
    });
  return tokens;
}

async function assetOf(req: QuoteRequest, side: 'from' | 'to'): Promise<any> {
  const chain = side === 'from' ? req.fromChain : req.toChain;
  const token = side === 'from' ? req.fromToken : req.toToken;
  const code = BLOCKCHAINS[chain.id];
  if (!code) throw new NoRoute(tr('{chain} is not supported', { chain: chain.name }));
  const list = await oneClickTokens();
  const native = isNativeToken(chain, token);
  // Starknet addresses are written with and without leading zeros, TON ones in several forms.
  const same = (a: string, b: string) =>
    chain.type === 'STARKNET' || chain.type === 'TON' ? sameAddress(chain, a, b) : a.toLowerCase() === b.toLowerCase();
  const match = list.find((t) =>
    t.blockchain === code &&
    (native
      ? // 1Click lists TON's coin under its new name, Gram.
        !t.contractAddress && (t.symbol === chain.nativeSymbol || chain.type === 'TON')
      : !!t.contractAddress && same(t.contractAddress, token.address))
  );
  if (!match) throw new NoRoute(tr('{symbol} on {chain} is not supported', { symbol: token.symbol, chain: chain.name }));
  return match;
}

export function nearFeePct(req: QuoteRequest): number {
  const protocol = 0.0001;
  if (!req.nearApiKey) return 0.25 + protocol;
  return (isStable(req.fromToken) && isStable(req.toToken) ? 0.01 : 0.2) + protocol;
}

/**
 * Confidential Intents: the swap runs on NEAR's private shard, so the chain
 * does not link the deposit to the payout. 1Click asks for a partner key.
 */
export const NEAR_CONFIDENTIALITY = 'advanced';

/**
 * How long a deposit address stays open, and how long before that the coins
 * should be sent: a deposit confirmed after it closes may be lost. Bitcoin and
 * its kin can take hours over a block at a low fee (1Click advises an hour or more).
 */
const SEND_WITHIN_MS = 30 * 60_000;
const openFor = (chain: BrChain) => (chain.type === 'UTXO' ? 6 * 60 * 60_000 : 60 * 60_000);

interface OneClickOptions {
  /** false: a real quote with a deposit address that is good until its deadline. */
  dry: boolean;
  /** Where the deposit goes back if the swap fails (a real address for a real quote). */
  refundTo: string;
  recipient: string;
}

async function oneClickQuote(req: QuoteRequest, opts: OneClickOptions, signal: AbortSignal) {
  const [origin, destination] = await Promise.all([assetOf(req, 'from'), assetOf(req, 'to')]);
  if (req.privateSwap && !req.nearApiKey) {
    throw new NoRoute('private swaps need a NEAR Intents API key: Best Rate settings (gear)');
  }
  const body = await getJson(`${ONE_CLICK}/quote`, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      ...(req.nearApiKey ? { 'x-api-key': req.nearApiKey } : {}),
    },
    body: JSON.stringify({
      dry: opts.dry,
      swapType: 'EXACT_INPUT',
      slippageTolerance: req.slippageBps,
      originAsset: origin.assetId,
      depositType: 'ORIGIN_CHAIN',
      // On Stellar every deposit goes to one account and is told apart by its memo.
      ...(origin.blockchain === 'stellar' ? { depositMode: 'MEMO' } : {}),
      destinationAsset: destination.assetId,
      amount: req.amount.toString(),
      refundTo: written(req.fromChain, opts.refundTo),
      refundType: 'ORIGIN_CHAIN',
      recipient: written(req.toChain, opts.recipient),
      recipientType: 'DESTINATION_CHAIN',
      deadline: new Date(Date.now() + openFor(req.fromChain)).toISOString(),
      ...(req.privateSwap ? { confidentiality: NEAR_CONFIDENTIALITY } : {}),
    }),
  }).catch((err) => {
    // 1Click answers a wrong key with "Invalid token" (it means the key, not a coin).
    if (req.nearApiKey && /invalid token|unauthori[sz]ed|authentication/i.test(String(err?.message))) {
      throw new NoRoute('NEAR Intents did not accept the API key: check it in Best Rate settings (gear)');
    }
    // It names the least amount in base units: 8300 for 0.000083 BTC.
    const least = /try at least (\d+)/i.exec(String(err?.message));
    if (least) {
      throw new NoRoute(
        tr('the amount is below the minimum of {min} {symbol}', {
          min: humanAmount(BigInt(least[1]), req.fromToken.decimals),
          symbol: req.fromToken.symbol,
        })
      );
    }
    throw err;
  });
  const quote = body.quote;
  if (!quote?.amountOut) throw new NoRoute(body.message ?? 'no quote');
  return { body, quote, origin, destination };
}

export const nearProvider: Provider = {
  id: 'near',
  name: 'NEAR Intents',
  private: true,
  async quote(req, signal) {
    const { body, quote, origin, destination } = await oneClickQuote(
      req,
      {
        dry: true,
        refundTo: usable(senderOf(req)),
        // Whether the user's own Stellar account can take the token is checked before the deposit.
        recipient: req.toChain.type === 'STELLAR' ? standInOf(req.toChain)! : usable(receiverOf(req)),
      },
      signal
    );
    const feePct = nearFeePct(req);
    return [
      {
        id: `near:${body.correlationId ?? 'quote'}`,
        provider: 'near',
        providerName: req.privateSwap ? 'NEAR Confidential' : 'NEAR Intents',
        via: req.privateSwap ? tr('NEAR Intents solvers, confidential') : tr('NEAR Intents solvers'),
        toAmount: BigInt(quote.amountOut),
        toAmountMin: quote.minAmountOut ? BigInt(quote.minAmountOut) : undefined,
        toUSD: Number(quote.amountOutUsd) || 0,
        // A plain transfer to the deposit address; 1Click does not price it.
        gasUSD: null,
        extraUSD: 0,
        serviceFeePct: feePct,
        serviceFeeNote: req.nearApiKey ? undefined : 'without an API key; lower with a free partner key',
        fees: [],
        durationSec: quote.timeEstimate,
        reliability: 2,
        private: !!req.privateSwap,
        site: { name: 'near.com', url: nearComUrl(origin, destination) },
      },
    ];
  },
};

/** A real 1Click deposit: send exactly `amountIn` of the input to `address` (with `memo`) before `deadline`. */
export interface NearDeposit {
  address: string;
  memo?: string;
  amountIn: bigint;
  amountOut: bigint;
  minAmountOut: bigint;
  /** ms since epoch: send before this… */
  deadline: number;
  /** …so that it is confirmed before this, when the address stops taking deposits. */
  closes: number;
  timeEstimate?: number;
  correlationId?: string;
}

/**
 * Asks 1Click for a deposit address for this request, refunds to `refundTo`.
 * Every address is checked by the caller first: a wrong one loses the coins.
 */
export async function nearDeposit(req: QuoteRequest, refundTo: string, signal: AbortSignal): Promise<NearDeposit> {
  if (!req.toAddress) throw new NoRoute('enter the receiver address');
  if (req.toChain.type === 'STELLAR') await checkStellarReceiver(req, req.toAddress, signal);
  const { body, quote } = await oneClickQuote(req, { dry: false, refundTo, recipient: req.toAddress }, signal);
  if (!quote.depositAddress) throw new NoRoute(body.message ?? 'no deposit address in the answer');
  if (req.fromChain.type === 'STELLAR' && !quote.depositMemo) throw new NoRoute('no memo in the answer: a Stellar deposit without it would be lost');
  const closes = Date.parse(quote.deadline ?? '') || Date.now() + openFor(req.fromChain);
  return {
    address: quote.depositAddress,
    memo: quote.depositMemo || undefined,
    amountIn: BigInt(quote.amountIn ?? req.amount),
    amountOut: BigInt(quote.amountOut),
    minAmountOut: BigInt(quote.minAmountOut ?? quote.amountOut),
    // At least half of the time is left for the confirmation, also when 1Click gives less than asked.
    deadline: Date.now() + Math.min(SEND_WITHIN_MS, (closes - Date.now()) / 2),
    closes,
    timeEstimate: quote.timeEstimate,
    correlationId: body.correlationId,
  };
}

/**
 * The key from the settings, for status checks of swaps made earlier (a
 * confidential swap's status is shown only to the key that made it). Kept in
 * memory, never written to the history.
 */
let currentKey: string | undefined;
export function setNearApiKey(key: string | undefined): void {
  currentKey = key?.trim() || undefined;
}
const keyHeader = (keyless?: boolean): Record<string, string> => (currentKey && !keyless ? { 'x-api-key': currentKey } : {});

/** Tells 1Click the deposit went out: optional, speeds the swap up. */
export async function nearSubmitDeposit(depositAddress: string, txHash: string, memo?: string, keyless?: boolean): Promise<void> {
  await fetch(`${ONE_CLICK}/deposit/submit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...keyHeader(keyless) },
    body: JSON.stringify({ txHash, depositAddress, ...(memo ? { memo } : {}) }),
  }).catch(() => undefined);
}

/** 1Click's status of a deposit address; `keyless`: asked without the user's key, which would tell whose it is. */
export async function nearStatus(depositAddress: string, memo: string | undefined, signal: AbortSignal, keyless?: boolean) {
  const query = new URLSearchParams({ depositAddress, ...(memo ? { depositMemo: memo } : {}) });
  const body = await getJson(`${ONE_CLICK}/status?${query}`, { signal, headers: keyHeader(keyless) });
  return { status: String(body.status ?? ''), details: body.swapDetails };
}
