import { FeeLine, NoRoute, Provider, QuoteRequest } from '../types';
import { getJson, isNativeToken, receiverOf, senderOf, refuseRare } from './common';
import { TON_CHAIN_ID } from '../catalog';
import { tr } from '../i18n';

const RELAY_API = 'https://api.relay.link';

/** LI.FI id → Relay id where the two differ. */
const CHAIN_IDS: Record<number, number> = {
  1151111081099710: 792703809, // Solana
  20000000000001: 8253038, // Bitcoin
  [TON_CHAIN_ID]: 224235520,
};

/** Relay's own way of writing a native coin, where it differs from LI.FI's. */
const NATIVE: Record<number, string> = {
  20000000000001: 'bc1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqmql8k8',
  // TON's coin (now called Gram) as the zero account.
  [TON_CHAIN_ID]: 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c',
};

const chainId = (id: number) => CHAIN_IDS[id] ?? id;

function currencyOf(req: QuoteRequest, side: 'from' | 'to'): string {
  const chain = side === 'from' ? req.fromChain : req.toChain;
  const token = side === 'from' ? req.fromToken : req.toToken;
  return isNativeToken(chain, token) ? (NATIVE[chain.id] ?? token.address) : token.address;
}

let chainNames: Promise<Map<number, string>> | null = null;

/** Relay's site takes the destination chain's name in the path. */
function relayChainNames(): Promise<Map<number, string>> {
  const pending =
    chainNames ??
    fetch(`${RELAY_API}/chains`)
      .then((res) => res.json())
      .then((body) => new Map<number, string>((body.chains ?? []).map((c: any) => [c.id, c.name])))
      .catch(() => {
        chainNames = null;
        return new Map<number, string>();
      });
  chainNames = pending;
  return pending;
}

/**
 * CoinMan's own key, used unless the user gives one in the settings. All users
 * share its limit (50 quotes a minute), and it is public with this source: the
 * Relay App it belongs to must never have a fee sponsorship wallet linked.
 */
const COINMAN_KEY = 'b37acee0-0ebe-494f-b8e7-d19ba0f9f298';
/** The old, keyless quote is switched off on this day; until then it stands in when CoinMan's key is refused. */
const KEYLESS_UNTIL = Date.UTC(2027, 1, 23);

/** One thing to do in the wallet, as `/quote/v3` lists it. */
export interface RelayStep {
  id: string;
  kind: string;
  /** The transaction: EVM fields, or TON messages. */
  data: any;
}

/** What is used of a quote, the same for both versions of the API. */
export interface RelayQuote {
  requestId: string;
  steps: RelayStep[];
  details: any;
  /** In USD, as costs. */
  fees: { platform: number; execution: number };
  /** null when Relay does not say. */
  gasUSD: number | null;
}

const cost = (value: unknown) => Math.max(0, -(Number(value) || 0));

/** `/quote/v3`: flat steps, costs as negative dollars. */
function readV3(body: any): RelayQuote {
  const gas = body.originGas?.amountUsd;
  return {
    requestId: String(body.requestId ?? ''),
    steps: (body.steps ?? []).map((s: any) => ({ id: String(s.id), kind: String(s.kind), data: s.data })),
    details: body.details,
    fees: { platform: cost(body.fees?.platform?.usd), execution: cost(body.fees?.execution?.usd) },
    gasUSD: gas == null ? null : Number(gas) || 0,
  };
}

/** The old `/quote`: every step holds a list of items; `approval` is now `approve`. */
function readOld(body: any): RelayQuote {
  const steps = (body.steps ?? []) as any[];
  const usd = (key: string) => Number(body.fees?.[key]?.amountUsd) || 0;
  return {
    requestId: String(body.requestId ?? steps.find((s) => s.requestId)?.requestId ?? ''),
    steps: steps.flatMap((s) =>
      (s.items ?? []).map((item: any) => ({ id: s.id === 'approval' ? 'approve' : String(s.id), kind: String(s.kind), data: item.data }))
    ),
    details: body.details,
    fees: { platform: usd('relayerService'), execution: Math.max(0, usd('relayer') - usd('relayerService')) },
    gasUSD: body.fees?.gas ? usd('gas') : null,
  };
}

const isBusy = (err: any) => /too many requests/i.test(String(err?.message));
const isKeyRefused = (err: any) => /unauthori[sz]ed|api key/i.test(String(err?.message));

/** A refusal in words that say what to do. */
function refusal(err: any, ownKey: boolean): unknown {
  if (isBusy(err) && !ownKey) {
    return new NoRoute('Relay limits quotes by the built-in key, shared by all users: wait a minute, or add your own free key in Best Rate settings (gear)');
  }
  if (isKeyRefused(err)) {
    return new NoRoute(
      ownKey
        ? 'Relay did not accept the API key: check it in Best Rate settings (gear)'
        : 'the built-in Relay key no longer works: add your own free key in Best Rate settings (gear)'
    );
  }
  if (/chain disabled/i.test(String(err?.message))) return new NoRoute('Relay has switched this network off for now');
  return err;
}

/**
 * A quote from `user` to `recipient` by `/quote/v3`, with the user's own key or
 * CoinMan's. When CoinMan's is busy or refused, the old `/quote` without a key is
 * asked instead while Relay still answers it: that one is limited per computer.
 */
export async function relayQuote(req: QuoteRequest, user: string, recipient: string, signal: AbortSignal): Promise<RelayQuote> {
  // v3 refuses a field it does not know: nothing may be added here lightly.
  const body = JSON.stringify({
    user,
    recipient,
    originChainId: chainId(req.fromChain.id),
    destinationChainId: chainId(req.toChain.id),
    originCurrency: currencyOf(req, 'from'),
    destinationCurrency: currencyOf(req, 'to'),
    amount: req.amount.toString(),
    tradeType: 'EXACT_INPUT',
    slippageTolerance: String(req.slippageBps),
  });
  const ask = (path: string, key?: string) =>
    getJson(`${RELAY_API}${path}`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) },
      body,
    });
  const own = req.relayApiKey;
  let quote: RelayQuote;
  try {
    quote = await ask('/quote/v3', own || COINMAN_KEY).then(readV3, async (err) => {
      if (own || !(isBusy(err) || isKeyRefused(err)) || Date.now() >= KEYLESS_UNTIL) throw err;
      return readOld(await ask('/quote'));
    });
  } catch (err) {
    throw refusal(err, !!own);
  }
  if (!quote.details?.currencyOut?.amount) throw new NoRoute('no route');
  return quote;
}

/** Where a transfer stands; needs no key. */
export async function relayStatus(requestId: string, signal: AbortSignal): Promise<{ state: 'pending' | 'done' | 'refunded' | 'failed'; detail?: string }> {
  const body = await getJson(`${RELAY_API}/intents/status/v3?requestId=${encodeURIComponent(requestId)}`, { signal });
  const status = String(body.status ?? '').toLowerCase();
  const reason = [body.refundFailReason, body.failReason, body.details].find((r) => r && r !== 'N/A');
  if (status === 'success') return { state: 'done' };
  if (status === 'refund') return { state: 'refunded', detail: reason };
  // A failure is tried again or refunded, unless Relay says that no refund will come.
  if (status === 'failure' && body.refundFailReason && body.refundFailReason !== 'N/A') return { state: 'failed', detail: reason };
  return { state: 'pending', detail: status === 'failure' ? tr('failed; Relay tries again or refunds') : status };
}

/**
 * A finished transfer in full: what was paid out and the transactions of both sides.
 * Relay tells this only to a key; the built-in one is enough.
 */
export async function relayRequest(requestId: string, signal: AbortSignal): Promise<any> {
  const body = await getJson(`${RELAY_API}/requests/v3?id=${encodeURIComponent(requestId)}`, { signal, headers: { 'x-api-key': COINMAN_KEY } });
  return body.requests?.[0] ?? null;
}

export const relayProvider: Provider = {
  id: 'relay',
  name: 'Relay',
  async quote(req, signal) {
    // Relay knows TON, not Starknet.
    refuseRare(req, ['TON']);
    const { details, fees, gasUSD, requestId } = await relayQuote(req, senderOf(req), receiverOf(req), signal);
    const inUSD = Number(details.currencyIn?.amountUsd) || 0;
    const lines: FeeLine[] = [
      { label: 'Relayer (bridge cost)', usd: fees.execution, included: true },
      { label: 'Relay fee', usd: fees.platform, included: true },
    ].filter((line) => line.usd > 0);

    const name = (await relayChainNames()).get(chainId(req.toChain.id));
    const siteParams = new URLSearchParams({
      fromChainId: String(chainId(req.fromChain.id)),
      fromCurrency: currencyOf(req, 'from'),
      toCurrency: currencyOf(req, 'to'),
    });
    return [
      {
        id: `relay:${requestId || 'quote'}`,
        provider: 'relay',
        providerName: 'Relay',
        via: 'Relay',
        toAmount: BigInt(details.currencyOut.amount),
        toAmountMin: details.currencyOut.minimumAmount ? BigInt(details.currencyOut.minimumAmount) : undefined,
        toUSD: Number(details.currencyOut.amountUsd) || 0,
        gasUSD,
        extraUSD: 0,
        serviceFeePct: inUSD > 0 ? (fees.platform / inUSD) * 100 : null,
        fees: lines,
        durationSec: details.timeEstimate,
        reliability: 3,
        site: {
          name: 'relay.link',
          url: name ? `https://relay.link/bridge/${name}?${siteParams}` : 'https://relay.link/',
        },
      },
    ];
  },
};
