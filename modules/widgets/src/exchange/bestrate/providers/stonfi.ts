import { BrChain, BrToken, NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { TON_CHAIN_ID } from '../catalog';
import { humanAmount, isNativeToken, sameChain, sourceCoinUSD, toUnits, touchesTon } from './common';

/**
 * Omniston, STON.fi's aggregator: within TON it splits the swap over STON.fi,
 * DeDust, TONCO and others; between TON and the EVM chains or Tron resolvers
 * fill it, both sides settled by hash-time-locked contracts. Quotes come over
 * a public WebSocket, no key. Used here for TON routes, swapped on app.ston.fi.
 */
const OMNISTON_WS = 'wss://omni-ws.ston.fi';
const QUOTE_METHOD = 'stonfi.omni.v1beta8.QuoteRpc.Quote';
/** Better quotes follow the first one within about a second. */
const SETTLE_MS = 1_200;

/** LI.FI chain id → Omniston's chain key (also used in app.ston.fi links). */
const CHAINS: Record<number, string> = {
  [TON_CHAIN_ID]: 'ton',
  1: 'ethereum',
  42161: 'arbitrum',
  8453: 'base',
  56: 'bnb',
  137: 'polygon',
  43114: 'avalanche',
  143: 'monad',
  196: 'xlayer',
  9745: 'plasma',
  999: 'hyperevm',
  4663: 'robinhood',
  728126428: 'tron',
};
const TOKEN_KIND: Partial<Record<BrChain['type'], string>> = { TON: 'jetton', EVM: 'erc20', TVM: 'trc20' };

interface OmniQuote {
  output_units: string;
  protocol_fee_units?: string;
  integrator_fee_units?: string;
  resolver_name?: string;
  estimated_settlement_duration?: string;
  estimated_gas_consumption?: string;
  swap?: {
    routes?: { steps?: { chunks?: { protocol?: string }[] }[] }[];
    min_output_amount?: string;
  };
  order?: unknown;
}

function assetId(chain: BrChain, token: BrToken) {
  const key = CHAINS[chain.id];
  const kind = TOKEN_KIND[chain.type];
  if (!key || !kind) throw new NoRoute(tr('{chain} is not supported', { chain: chain.name }));
  return { [key]: isNativeToken(chain, token) ? { native: {} } : { [kind]: token.address } };
}

/** The best quote of the stream: each next one replaces the one before it. */
function askOmniston(params: unknown, signal: AbortSignal): Promise<OmniQuote> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const ws = new WebSocket(OMNISTON_WS);
    let best: OmniQuote | null = null;
    let timer: number | undefined;
    const finish = (err?: unknown) => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      ws.onmessage = ws.onerror = ws.onclose = null;
      ws.close();
      if (best) resolve(best);
      else reject(err ?? new NoRoute(tr('no route')));
    };
    const onAbort = () => finish(signal.reason);
    signal.addEventListener('abort', onAbort);
    ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: QUOTE_METHOD, params }));
    ws.onerror = ws.onclose = () => finish(new Error('Omniston is not reachable'));
    ws.onmessage = (event) => {
      let body: any;
      try {
        body = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (body?.error) return finish(new NoRoute(String(body.error.message ?? 'no quote').slice(0, 120)));
      const result = body?.params?.result;
      const update = result?.event ?? result;
      if (update?.quote_updated?.output_units) {
        best = update.quote_updated;
        timer ??= window.setTimeout(() => finish(), SETTLE_MS);
      } else if (update?.no_quote) {
        // The last quote ran out, or there never was one.
        best = null;
        finish();
      }
    };
  });
}

/** "StonFiV2" → "STON.fi V2" */
const DEX_NAMES: Record<string, string> = {
  StonFiV1: 'STON.fi',
  StonFiV2: 'STON.fi V2',
  DeDust: 'DeDust',
  TonCo: 'TONCO',
  TonCoV2: 'TONCO',
};

export const stonfiProvider: Provider = {
  id: 'stonfi',
  name: 'STON.fi',
  async quote(req: QuoteRequest, signal) {
    if (!touchesTon(req)) throw new NoRoute(tr('used for TON routes only'));
    const quote = await askOmniston(
      {
        input_asset: assetId(req.fromChain, req.fromToken),
        output_asset: assetId(req.toChain, req.toToken),
        input_units: req.amount.toString(),
        settlement_params: [{ swap: { max_price_slippage_pips: req.slippageBps * 100 } }, { order: {} }],
      },
      signal
    );
    const toAmount = BigInt(quote.output_units);
    if (toAmount <= 0n) throw new NoRoute(tr('no route'));
    const feeUnits = BigInt(quote.protocol_fee_units || '0') + BigInt(quote.integrator_fee_units || '0');
    const dexes = [
      ...new Set(
        (quote.swap?.routes ?? []).flatMap((r) => (r.steps ?? []).flatMap((s) => (s.chunks ?? []).map((c) => String(c.protocol ?? ''))))
      ),
    ]
      .filter(Boolean)
      .map((name) => DEX_NAMES[name] ?? name);
    // Only TON-side gas is quoted (in nanotons); an order from another chain says 0.
    const gas = req.fromChain.type === 'TON' ? Number(quote.estimated_gas_consumption) || 0 : 0;
    const link = (chain: BrChain, token: BrToken) =>
      `${CHAINS[chain.id]}:${isNativeToken(chain, token) ? (chain.type === 'TON' ? 'GRAM' : token.symbol) : token.address}`;
    const site = new URLSearchParams({
      in: link(req.fromChain, req.fromToken),
      out: link(req.toChain, req.toToken),
      in_amount: JSON.stringify(humanAmount(req.amount, req.fromToken.decimals)),
    });
    return [
      {
        id: 'stonfi:quote',
        provider: 'stonfi',
        providerName: 'STON.fi',
        via: dexes.length ? dexes.join(' + ') : sameChain(req) ? 'Omniston' : tr('Omniston, filled by a resolver'),
        toAmount,
        // A resolver's order pays the quoted amount or gives the deposit back.
        toAmountMin: quote.swap?.min_output_amount ? BigInt(quote.swap.min_output_amount) : quote.order ? toAmount : undefined,
        toUSD: 0,
        gasUSD: gas > 0 && sourceCoinUSD(req) > 0 ? toUnits(BigInt(gas), 9) * sourceCoinUSD(req) : null,
        extraUSD: 0,
        serviceFeePct: (Number(feeUnits) / Number(toAmount + feeUnits)) * 100,
        fees: feeUnits
          ? [{ label: tr('Omniston fee'), usd: toUnits(feeUnits, req.toToken.decimals) * req.toToken.priceUSD, included: true }]
          : [],
        durationSec: Number(quote.estimated_settlement_duration) || undefined,
        reliability: 2,
        site: { name: 'app.ston.fi', url: `https://app.ston.fi/swap?${site}` },
      },
    ];
  },
};
