import { NoRoute, ProviderId, QuoteRequest, RouteQuote } from '../types';
import { TON_CHAIN, TON_CHAIN_ID, fetchToken, fetchTokens, isNative } from '../catalog';
import { tr } from '../i18n';
import { sameAddress } from './common';
import { TENET_MESH, tenetProvider } from './tenet';
import { coffeeRoute, dedustQuote } from './tondex';

/**
 * Two swaps in a row where no service does it in one: USDT from Ethereum or
 * Arbitrum to USDT on TON through Tether's pools (Tenet), then the wanted coin
 * inside TON. Bridges hold little GRAM (Relay about $15,000 on 31 December
 * 2026), while the USDT pools and TON's exchanges take several times that.
 * Each step is its own transaction, checked and signed like any other route.
 */

/** Parts to suggest when the whole amount moves the price. */
const PARTS = 5;
/** Parts are worth mentioning from this gain on. */
const PARTS_GAIN = 1.003;

/** Whether the pair can go through USDT on TON; false for everything else. */
export function twoStepFits(req: QuoteRequest): boolean {
  const from = TENET_MESH[req.fromChain.id];
  return (
    !!from?.contract &&
    req.toChain.id === TON_CHAIN_ID &&
    !req.privateSwap &&
    sameAddress(req.fromChain, req.fromToken.address, from.token) &&
    !sameAddress(TON_CHAIN, req.toToken.address, TENET_MESH[TON_CHAIN_ID].token)
  );
}

interface Inside {
  provider: ProviderId;
  name: string;
  via: string;
  toAmount: bigint;
}

/** The pair's own pools first: routes through in-between tokens often promise what they do not deliver. */
async function inside(req: QuoteRequest, enabled: (id: ProviderId) => boolean, signal: AbortSignal): Promise<Inside> {
  const ask = async (quote: (direct: boolean) => Promise<{ via: string; toAmount: bigint }>, provider: ProviderId, name: string) => {
    const found = await quote(true).catch((err) => {
      if (signal.aborted || !(err instanceof NoRoute)) throw err;
      return quote(false);
    });
    return { provider, name, via: found.via, toAmount: found.toAmount };
  };
  const asked = [
    ...(enabled('swapcoffee') ? [ask((direct) => coffeeRoute(req, signal, direct), 'swapcoffee', 'swap.coffee')] : []),
    ...(enabled('dedust') ? [ask((direct) => dedustQuote(req, signal, direct), 'dedust', 'DeDust')] : []),
  ];
  const found = (await Promise.allSettled(asked)).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!found.length) throw new NoRoute(tr('no route'));
  return found.reduce((best, r) => (r.toAmount > best.toAmount ? r : best));
}

/** The request for the second step: `amount` of USDT on TON for the wanted coin, from and to the same account. */
export async function secondRequest(req: QuoteRequest, amount: bigint): Promise<QuoteRequest> {
  const [middle, list] = await Promise.all([
    fetchToken(TON_CHAIN_ID, TENET_MESH[TON_CHAIN_ID].token),
    fetchTokens(TON_CHAIN_ID).catch(() => []),
  ]);
  if (!middle) throw new NoRoute(tr('no route'));
  return {
    ...req,
    fromChain: TON_CHAIN,
    fromToken: middle,
    amount,
    fromAddress: req.toAddress,
    fromNativePriceUSD: list.find((t) => isNative(TON_CHAIN, t))?.priceUSD ?? 0,
  };
}

export async function twoStepQuote(req: QuoteRequest, enabled: (id: ProviderId) => boolean, signal: AbortSignal): Promise<RouteQuote> {
  if (!twoStepFits(req) || !enabled('tenet')) throw new NoRoute(tr('no route'));
  const second = await secondRequest(req, req.amount);
  const [first] = await tenetProvider.quote({ ...req, toToken: second.fromToken }, signal);
  const middleAmount = first.toAmount;
  const swap = await inside({ ...second, amount: middleAmount }, enabled, signal);
  // The same in parts, for amounts that move the price: DeDust alone is enough for the estimate.
  const part = middleAmount / BigInt(PARTS);
  const partOut = enabled('dedust')
    ? await dedustQuote({ ...second, amount: part }, signal, true).then((q) => q.toAmount * BigInt(PARTS), () => 0n)
    : 0n;
  return {
    ...first,
    id: 'twostep:quote',
    providerName: `Tenet + ${swap.name}`,
    via: swap.via,
    toAmount: swap.toAmount,
    toAmountMin: undefined,
    durationSec: (first.durationSec ?? 240) + 60,
    twoStep: {
      middle: second.fromToken,
      middleAmount,
      first,
      secondProvider: swap.provider,
      secondName: swap.name,
      parts: Number(partOut) > Number(swap.toAmount) * PARTS_GAIN ? { count: PARTS, amount: part, toAmount: partOut } : undefined,
    },
  };
}
