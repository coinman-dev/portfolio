import { NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { getJson, humanAmount, sameChain } from './common';

/**
 * Ekubo, the largest AMM on Starknet, asked directly: its quoter splits the
 * amount over Ekubo's own pools. No key and no fee of its own (pool fees are
 * in the price). AVNU and Fibrous route through Ekubo too; this quote shows
 * what Ekubo alone gives. Swapped on app.ekubo.org.
 */
const EKUBO_QUOTER = 'https://prod-api-quoter.ekubo.org';
/** Starknet mainnet's chain id, SN_MAIN, as a number. */
const SN_MAIN = BigInt('0x534e5f4d41494e').toString();

export const ekuboProvider: Provider = {
  id: 'ekubo',
  name: 'Ekubo',
  async quote(req: QuoteRequest, signal) {
    if (req.fromChain.type !== 'STARKNET' || !sameChain(req)) throw new NoRoute(tr('swaps within Starknet only'));
    const body = await getJson(
      `${EKUBO_QUOTER}/${SN_MAIN}/${req.amount}/${req.fromToken.address}/${req.toToken.address}`,
      { signal }
    );
    let toAmount = 0n;
    try {
      toAmount = BigInt(String(body?.total_calculated ?? '0'));
    } catch {
      /* not a number: no route */
    }
    if (toAmount <= 0n) throw new NoRoute(tr('no route'));
    const hops = Math.max(1, ...((body?.splits ?? []) as any[]).map((s) => (Array.isArray(s?.route) ? s.route.length : 1)));
    const splits = Array.isArray(body?.splits) ? body.splits.length : 1;
    const site = new URLSearchParams({
      inputCurrency: req.fromToken.symbol,
      outputCurrency: req.toToken.symbol,
      amount: humanAmount(req.amount, req.fromToken.decimals),
    });
    return [
      {
        id: `ekubo:${body?.block_number ?? 'quote'}`,
        provider: 'ekubo',
        providerName: 'Ekubo',
        via: splits > 1 || hops > 1 ? tr('Ekubo pools ({splits} splits, up to {hops} hops)', { splits, hops }) : 'Ekubo',
        toAmount,
        toAmountMin: (toAmount * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: 0,
        gasUSD: null,
        extraUSD: 0,
        serviceFeePct: 0,
        fees: [],
        reliability: 2,
        site: { name: 'app.ekubo.org', url: `https://app.ekubo.org/?${site}` },
      },
    ];
  },
};
