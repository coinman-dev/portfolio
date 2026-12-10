import { NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { getJson, humanAmount, sameChain } from './common';

/**
 * AVNU, the main swap aggregator on Starknet (Ekubo, JediSwap, Nostra and
 * others). No key; its fee (in basis points) comes with each quote and is
 * already out of the amount received. Signed on app.avnu.fi.
 */
const AVNU_API = 'https://starknet.api.avnu.fi/swap/v2';
const hex = (value: unknown) => {
  try {
    return BigInt(String(value ?? '0'));
  } catch {
    return 0n;
  }
};

export const avnuProvider: Provider = {
  id: 'avnu',
  name: 'AVNU',
  async quote(req: QuoteRequest, signal) {
    if (req.fromChain.type !== 'STARKNET' || !sameChain(req)) throw new NoRoute(tr('swaps within Starknet only'));
    const params = new URLSearchParams({
      sellTokenAddress: req.fromToken.address,
      buyTokenAddress: req.toToken.address,
      sellAmount: `0x${req.amount.toString(16)}`,
      size: '1',
    });
    const body = await getJson(`${AVNU_API}/quotes?${params}`, { signal });
    const quote = Array.isArray(body) ? body[0] : undefined;
    if (!quote?.buyAmount) throw new NoRoute(tr('no route'));
    const toAmount = hex(quote.buyAmount);
    if (toAmount <= 0n) throw new NoRoute(tr('no route'));
    const dexes = [...new Set((quote.routes ?? []).map((r: any) => String(r.name)).filter(Boolean))];
    const site = new URLSearchParams({
      tokenFrom: req.fromToken.address,
      tokenTo: req.toToken.address,
      amount: humanAmount(req.amount, req.fromToken.decimals),
    });
    return [
      {
        id: `avnu:${quote.quoteId ?? 'quote'}`,
        provider: 'avnu',
        providerName: 'AVNU',
        via: dexes.join(', ') || 'AVNU',
        toAmount,
        toAmountMin: (toAmount * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: Number(quote.buyAmountInUsd) || 0,
        gasUSD: Number.isFinite(Number(quote.gasFeesInUsd)) ? Number(quote.gasFeesInUsd) : null,
        extraUSD: 0,
        serviceFeePct: Number(hex(quote.avnuFeesBps)) / 100,
        fees: [],
        reliability: 2,
        site: { name: 'app.avnu.fi', url: `https://app.avnu.fi/?${site}` },
      },
    ];
  },
};
