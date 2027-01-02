import { BrChain, BrToken, NoRoute, QuoteRequest, RouteQuote } from '../types';
import { fetchToken, fetchTokens } from '../catalog';
import { tr } from '../i18n';
import { nearProvider } from './near';

/**
 * A private way without trusting one service with the whole of it: any coin to ZEC on the
 * user's own shielded address, a pause, then ZEC to the wanted coin on a fresh address.
 * In between only the user holds the coins, and the chain shows nothing of them. Both
 * swaps are ordinary NEAR Intents ones: the only service here that pays to a shielded
 * address. They are asked for without the user's API key, which would tie them together.
 */
export const ZEC_CHAIN_ID = 20000000000005;
export const ZEC_DECIMALS = 8;

export interface ZcashWay {
  zec: BrToken;
  zecChain: BrChain;
  /** ZEC after the first swap. */
  zecAmount: bigint;
  first: RouteQuote;
  second: RouteQuote;
}

export async function zcashToken(): Promise<BrToken> {
  const list = await fetchTokens(ZEC_CHAIN_ID).catch(() => []);
  const token = list.find((t) => t.symbol === 'ZEC') ?? (await fetchToken(ZEC_CHAIN_ID, 'zcash'));
  if (!token) throw new NoRoute(tr('no route'));
  return token;
}

/** Both swaps start and end outside Zcash; a swap from or to ZEC itself is a single one. */
export const zcashFits = (req: QuoteRequest) => !!req.privateSwap && req.fromChain.id !== ZEC_CHAIN_ID && req.toChain.id !== ZEC_CHAIN_ID;

const plain = { privateSwap: false, nearApiKey: undefined } as const;

/** The first swap: ZEC to `shielded` (a stand-in while it is not known). */
export const firstLeg = (req: QuoteRequest, chain: BrChain, zec: BrToken, shielded?: string): QuoteRequest => ({
  ...req,
  ...plain,
  toChain: chain,
  toToken: zec,
  toAddress: shielded,
});

/** The second swap: `amount` of ZEC for the wanted coin. */
export const secondLeg = (
  target: Pick<QuoteRequest, 'toChain' | 'toToken' | 'slippageBps'>,
  chain: BrChain,
  zec: BrToken,
  amount: bigint,
  toAddress?: string
): QuoteRequest => ({
  toChain: target.toChain,
  toToken: target.toToken,
  slippageBps: target.slippageBps,
  ...plain,
  fromChain: chain,
  fromToken: zec,
  amount,
  fromAddress: undefined,
  toAddress,
  fromNativePriceUSD: zec.priceUSD,
});

export async function zcashQuote(req: QuoteRequest, chain: BrChain | undefined, signal: AbortSignal): Promise<ZcashWay> {
  if (!chain) throw new NoRoute(tr('no route'));
  const zec = await zcashToken();
  const [first] = await nearProvider.quote(firstLeg(req, chain, zec), signal);
  const [second] = await nearProvider.quote(secondLeg(req, chain, zec, first.toAmount), signal);
  return { zec, zecChain: chain, zecAmount: first.toAmount, first, second };
}
