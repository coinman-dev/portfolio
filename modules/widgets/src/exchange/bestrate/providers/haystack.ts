import { NoRoute, Provider, QuoteRequest } from '../types';
import { ALGORAND_CHAIN_ID } from '../catalog';
import { amountUSD, getJson, sameChain, sourceCoinUSD, toUnits } from './common';
import { tr } from '../i18n';

/**
 * Haystack Router (TxnLab, once Deflex): finds the best way through the exchanges
 * of the Algorand network. Its free key, published for small integrations, allows
 * 30 requests a minute from one address. It keeps at least 0.10%, already out of
 * the quote.
 */
const API = 'https://hayrouter.txnlab.dev/api';
const FREE_KEY = 'hay_pk_4zhj33wahuxfplteyif5xpcgnm';
/** The router's application; payments go to the account that belongs to it. */
export const ROUTER_APP = 3757715482;
/** The router asks a node for the pools' state. */
const NODE = { algodUri: 'https://mainnet-api.4160.nodely.dev/', algodToken: '', algodPort: '443' };

/** ALGO is asset 0; a token's address here is its asset number. */
export const assetId = (address: string): number => (/^\d+$/.test(address) ? Number(address) : 0);

export interface HaystackQuote {
  amountOut: bigint;
  /** Of the output, %. */
  feePct: number;
  /** Network fees, in microAlgo. */
  networkFee: number;
  via: string;
  payload: unknown;
}

/** One transaction of the group; `signed` when the router signs it itself. */
export interface HaystackTxn {
  /** base64, unsigned. */
  data: string;
  signed: Uint8Array | null;
}

const NAMES: Record<string, string> = { tinyman: 'Tinyman', pact: 'Pact', humble: 'Humble', folks: 'Folks', xalgo: 'xALGO', talgo: 'tALGO' };

export async function haystackQuote(
  req: QuoteRequest,
  signal: AbortSignal,
  owner?: { account: string; addsToken: boolean }
): Promise<HaystackQuote> {
  const params = new URLSearchParams({
    ...NODE,
    // Asked for none; the router keeps its own minimum, read from the answer.
    feeBps: '0',
    fromASAID: String(assetId(req.fromToken.address)),
    toASAID: String(assetId(req.toToken.address)),
    amount: req.amount.toString(),
    type: 'fixed-input',
    // Algofi closed in 2023; the router asks 0.01 ALGO on top of the amount for each of
    // its pools, and a payment of anything but the exact amount is refused here.
    disabledProtocols: 'algofi',
    maxGroupSize: '16',
    maxDepth: '4',
    ...(owner ? { address: owner.account, optIn: String(owner.addsToken), slippage: String(req.slippageBps / 100) } : {}),
  });
  const body = await getJson(`${API}/fetchQuote?${params}`, { signal, headers: { 'x-api-key': FREE_KEY } });
  if (!/^\d+$/.test(String(body.quote)) || Number(body.quote) <= 0 || !body.txnPayload) throw new NoRoute('no route');
  const needsApps = (body.requiredAppOptIns ?? []).length > 0;
  if (needsApps) throw new NoRoute(tr('this route needs the account to join an application first'));
  const own = Number(body.protocolFees?.deflex ?? 0);
  const names = [...new Set(Object.keys(body.flattenedRoute ?? {}).map((key) => NAMES[key.split('-')[0]] ?? key))];
  return {
    amountOut: BigInt(body.quote),
    feePct: Math.round((own / (Number(body.quote) + own)) * 1e5) / 1e3,
    networkFee: Number(body.networkFee ?? 0),
    via: names.join(' + ') || 'Haystack',
    payload: body.txnPayload,
  };
}

/** The quote as a group of transactions for `account`. */
export async function haystackTransactions(quote: HaystackQuote, account: string, slippageBps: number, signal: AbortSignal): Promise<HaystackTxn[]> {
  const body = await getJson(`${API}/fetchExecuteSwapTxns`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', 'x-api-key': FREE_KEY },
    body: JSON.stringify({ address: account, txnPayloadJSON: quote.payload, slippage: slippageBps / 100 }),
  });
  const txns: any[] = Array.isArray(body.txns) ? body.txns : [];
  if (!txns.length || txns.length > 16 || !txns.every((t) => typeof t?.data === 'string')) throw new NoRoute('incomplete quote');
  return txns.map((t) => ({
    data: t.data,
    signed: t.logicSigBlob ? Uint8Array.from(Object.values(t.logicSigBlob) as number[]) : null,
  }));
}

export const haystackProvider: Provider = {
  id: 'haystack',
  name: 'Haystack',
  async quote(req, signal) {
    if (req.fromChain.id !== ALGORAND_CHAIN_ID || !sameChain(req)) throw new NoRoute(tr('swaps within Algorand only'));
    const quote = await haystackQuote(req, signal);
    const algo = sourceCoinUSD(req);
    return [
      {
        id: 'haystack:route',
        provider: 'haystack',
        providerName: 'Haystack',
        via: quote.via,
        toAmount: quote.amountOut,
        toAmountMin: (quote.amountOut * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: amountUSD(quote.amountOut, req.toToken),
        gasUSD: algo > 0 ? toUnits(BigInt(quote.networkFee), 6) * algo : null,
        extraUSD: 0,
        serviceFeePct: quote.feePct,
        serviceFeeNote: 'of the router, already taken off; the pool fees are in the price too',
        fees: [],
        durationSec: 5,
        reliability: 2,
        site: { name: 'hay.app', url: 'https://hay.app/' },
      },
    ];
  },
};
