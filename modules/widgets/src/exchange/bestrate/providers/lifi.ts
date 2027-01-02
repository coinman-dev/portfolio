import { FeeLine, Provider, QuoteRequest, RouteQuote } from '../types';
import { isExtraChain } from '../catalog';
import { getJson, humanAmount, reliabilityOf, refuseRare, refuseShielded } from './common';

/** LI.FI's own cut on every integration but Jumper. */
const LIFI_FEE_NAME = 'LIFI Fixed Fee';

/** Builds the jumper.xyz URL for a pair (and optional human amount), or null for custom non-LI.FI chains. */
export function jumperPairUrl(input: {
  fromChainId: number;
  fromToken: string;
  toChainId: number;
  toToken: string;
  fromAmount?: string;
}): string | null {
  if (isExtraChain(input.fromChainId) || isExtraChain(input.toChainId)) return null;
  if (
    input.fromChainId === input.toChainId &&
    input.fromToken.toLowerCase() === input.toToken.toLowerCase()
  ) {
    return null;
  }
  const params = new URLSearchParams();
  if (input.fromAmount) params.set('fromAmount', input.fromAmount);
  params.set('fromChain', String(input.fromChainId));
  params.set('fromToken', input.fromToken);
  params.set('toChain', String(input.toChainId));
  params.set('toToken', input.toToken);
  return `https://jumper.xyz/?${params}`;
}

export function jumperUrl(req: QuoteRequest): string {
  return (
    jumperPairUrl({
      fromChainId: req.fromChain.id,
      fromToken: req.fromToken.address,
      toChainId: req.toChain.id,
      toToken: req.toToken.address,
      fromAmount: humanAmount(req.amount, req.fromToken.decimals),
    }) ?? 'https://jumper.xyz/'
  );
}

export function lifiRoutesBody(req: QuoteRequest) {
  return {
    fromChainId: req.fromChain.id,
    toChainId: req.toChain.id,
    fromTokenAddress: req.fromToken.address,
    toTokenAddress: req.toToken.address,
    fromAmount: req.amount.toString(),
    ...(req.fromAddress ? { fromAddress: req.fromAddress } : {}),
    ...(req.toAddress ? { toAddress: req.toAddress } : {}),
    options: {
      integrator: 'CoinMan',
      slippage: req.slippageBps / 10_000,
      order: 'CHEAPEST',
      allowSwitchChain: false,
    },
  };
}

export function lifiToolNames(route: any): string[] {
  const names = (route.steps ?? []).flatMap((step: any) =>
    (step.includedSteps?.length ? step.includedSteps : [step]).map((s: any) => s.toolDetails?.name ?? s.tool)
  );
  // The fee collection shows up as its own "tool".
  return [...new Set<string>(names.filter((n: string) => n && !/fee/i.test(n)))];
}

export const lifiProvider: Provider = {
  id: 'lifi',
  name: 'LI.FI',
  async quote(req, signal) {
    refuseShielded(req);
    refuseRare(req);
    const body = await getJson('https://li.quest/v1/advanced/routes', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-lifi-integrator': 'CoinMan' },
      body: JSON.stringify(lifiRoutesBody(req)),
    });

    // Opens the app's Jumper Exchange tab (see openSite).
    const site = { name: 'Jumper', url: jumperUrl(req), inApp: true };
    const routes: RouteQuote[] = [];
    for (const route of body.routes ?? []) {
      const costs = (route.steps ?? []).flatMap((step: any) => step.estimate?.feeCosts ?? []);
      const fees: FeeLine[] = costs.map((c: any) => ({
        label: c.name,
        usd: Number(c.amountUSD) || 0,
        included: c.included !== false,
      }));
      const lifiFee = costs.filter((c: any) => c.name === LIFI_FEE_NAME);
      const tools = lifiToolNames(route);
      routes.push({
        id: `lifi:${route.id}`,
        provider: 'lifi',
        providerName: 'LI.FI',
        via: tools.join(' → ') || 'LI.FI',
        toAmount: BigInt(route.toAmount),
        toAmountMin: route.toAmountMin ? BigInt(route.toAmountMin) : undefined,
        toUSD: Number(route.toAmountUSD) || 0,
        gasUSD: route.gasCostUSD != null ? Number(route.gasCostUSD) : null,
        extraUSD: fees.filter((f) => !f.included).reduce((sum, f) => sum + f.usd, 0),
        serviceFeePct: lifiFee.reduce((sum: number, c: any) => sum + Number(c.percentage ?? 0) * 100, 0),
        fees,
        durationSec: (route.steps ?? []).reduce((sum: number, s: any) => sum + (s.estimate?.executionDuration ?? 0), 0),
        reliability: reliabilityOf(tools),
        site,
      });
    }

    // The same best route on jumper.xyz, where LI.FI takes no cut of its own.
    const best = routes[0];
    const cut = best?.fees.find((f) => f.label === LIFI_FEE_NAME);
    if (best && cut && best.serviceFeePct) {
      const keptPpm = BigInt(Math.round((1 - best.serviceFeePct / 100) * 1_000_000));
      routes.push({
        ...best,
        id: 'jumper:estimate',
        provider: 'jumper',
        providerName: 'Jumper',
        toAmount: (best.toAmount * 1_000_000n) / keptPpm,
        toAmountMin: undefined,
        toUSD: best.toUSD + cut.usd,
        serviceFeePct: 0,
        fees: best.fees.filter((f) => f.label !== LIFI_FEE_NAME),
        estimateOnly: true,
        note: 'Estimate: the LI.FI route without its 0.25% fee. Available only on jumper.xyz (closed source, flagged by some antivirus).',
      });
    }
    return routes;
  },
};
