import { sha512_256 } from '@noble/hashes/sha2';
import { NoRoute, QuoteRequest } from '../types';
import { HaystackTxn, ROUTER_APP, assetId, haystackQuote, haystackTransactions } from '../providers/haystack';
import { algorandBytes, algorandText } from '../catalog';
import { base64ToBytes, bytesToBase64 } from '../../approvals/codec';
import { tr } from '../i18n';
import type { StatusRef } from './plan';

/**
 * Swaps within Algorand by Haystack Router, signed in OneKey through the CoinMan
 * page. The router gives a group of up to 16 transactions that the network takes
 * all together or not at all: the account signs only its payment to the router
 * (and, for a new token, adding it); the rest comes signed by the router. Every
 * part that moves the account's coins is read here, and the whole group is
 * simulated by the network, before OneKey is asked.
 */

/** Public nodes without a key. */
const NODES = ['https://mainnet-api.4160.nodely.dev', 'https://mainnet-api.algonode.cloud'];
const INDEXER = 'https://mainnet-idx.4160.nodely.dev';
const TIMEOUT_MS = 15_000;
/** The most the group may cost in network fees, in microAlgo. */
const FEE_LIMIT = 1_000_000;
/** What an added token locks on the account, in microAlgo. */
const OPT_IN_LOCK = 100_000n;
const MAINNET = 'mainnet-v1.0';

async function node(path: string, signal: AbortSignal, init: RequestInit = {}): Promise<Response> {
  let last: unknown;
  for (const base of NODES) {
    try {
      const res = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
      if (res.status !== 429 && res.status < 500) return res;
      last = res.status;
    } catch (err) {
      if (signal.aborted) throw err;
      last = '—';
    }
  }
  throw new Error(tr('the Algorand node does not answer now ({status})', { status: String(last) }));
}

interface Account {
  /** microAlgo that can be spent: all but what the network keeps locked. */
  spendable: bigint;
  assets: Map<number, bigint>;
  /** The key that signs, when the account was given to another one. */
  rekeyed: boolean;
}

async function readAccount(account: string, signal: AbortSignal): Promise<Account> {
  const res = await node(`/v2/accounts/${account}`, signal);
  if (!res.ok) throw new Error(tr('the Algorand node does not answer now ({status})', { status: res.status }));
  const body = await res.json();
  const spendable = BigInt(body.amount ?? 0) - BigInt(body['min-balance'] ?? 0);
  return {
    spendable: spendable > 0n ? spendable : 0n,
    assets: new Map((body.assets ?? []).map((a: any) => [Number(a['asset-id']), BigInt(a.amount ?? 0)])),
    rekeyed: !!body['auth-addr'] && body['auth-addr'] !== account,
  };
}

/** ALGO that can be spent, or a token's balance. */
export async function readAlgorandBalance(token: string, account: string, signal: AbortSignal): Promise<bigint> {
  const state = await readAccount(account, signal);
  const id = assetId(token);
  return id === 0 ? state.spendable : (state.assets.get(id) ?? 0n);
}

/* ---------- MessagePack, as Algorand writes transactions ---------- */

type Packed = number | bigint | boolean | string | Uint8Array | Packed[] | { [key: string]: Packed };

/** Reads one value; whole numbers above 2^53 come as bigint. */
function unpack(b: Uint8Array): Packed {
  let i = 0;
  const big = (n: number) => {
    let v = 0n;
    for (let k = 0; k < n; k++) v = (v << 8n) | BigInt(b[i++]);
    return v;
  };
  const size = (n: number) => Number(big(n));
  const bytes = (n: number) => {
    if (i + n > b.length) throw new Error('cut short');
    i += n;
    return b.slice(i - n, i);
  };
  const text = (n: number) => new TextDecoder().decode(bytes(n));
  const list = (n: number) => Array.from({ length: n }, () => value());
  const map = (n: number) => {
    const out: { [key: string]: Packed } = {};
    for (let k = 0; k < n; k++) out[String(value())] = value();
    return out;
  };
  const value = (): Packed => {
    const c = b[i++];
    if (c === undefined) throw new Error('cut short');
    if (c < 0x80) return c;
    if (c < 0x90) return map(c & 15);
    if (c < 0xa0) return list(c & 15);
    if (c < 0xc0) return text(c & 31);
    if (c === 0xc2 || c === 0xc3) return c === 0xc3;
    if (c >= 0xc4 && c <= 0xc6) return bytes(size(1 << (c - 0xc4)));
    if (c >= 0xcc && c <= 0xcf) {
      const v = big(1 << (c - 0xcc));
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
    }
    if (c >= 0xd9 && c <= 0xdb) return text(size(1 << (c - 0xd9)));
    if (c === 0xdc || c === 0xdd) return list(size(c === 0xdc ? 2 : 4));
    if (c === 0xde || c === 0xdf) return map(size(c === 0xde ? 2 : 4));
    throw new Error(`unknown type ${c}`);
  };
  const out = value();
  if (i !== b.length) throw new Error('more than one value');
  return out;
}

const join = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const ascii = (text: string) => new TextEncoder().encode(text);
const packText = (text: string) => join([Uint8Array.of(0xa0 | text.length), ascii(text)]);
const packListHead = (n: number) => (n < 16 ? Uint8Array.of(0x90 | n) : Uint8Array.of(0xdc, n >> 8, n & 255));
const equal = (a: unknown, b: Uint8Array) => a instanceof Uint8Array && a.length === b.length && a.every((x, i) => x === b[i]);
const endsWith = (whole: Uint8Array, tail: Uint8Array) => whole.length >= tail.length && equal(whole.slice(whole.length - tail.length), tail);

/** A transaction's id: the hash of "TX" and its bytes, in base32. */
const transactionId = (raw: Uint8Array) => algorandText(sha512_256(join([ascii('TX'), raw])), false);

/* ---------- the plan ---------- */

export interface AlgorandPlan {
  account: string;
  amount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  via: string;
  /** All transactions of the group, in order; `signed` are the router's own. */
  group: Array<{ raw: Uint8Array; signed: Uint8Array | null }>;
  /** The token is new to the account and is added in the same group. */
  addsToken: boolean;
  /** Network fees of the whole group, in microAlgo. */
  fee: bigint;
  simulation: { ok: boolean; error?: string; received?: bigint };
  builtAt: number;
  id: string;
  status: StatusRef;
}

const refuse = (what: string): never => {
  throw new NoRoute(tr('The router asks for something else than the swap ({what}). Nothing is signed.', { what }));
};

/** What may be in a transaction of the account: nothing that hands over the account or empties it. */
const OWN_FIELDS = new Set(['aamt', 'amt', 'arcv', 'fee', 'fv', 'gen', 'gh', 'grp', 'lv', 'lx', 'note', 'rcv', 'snd', 'type', 'xaid']);

/**
 * The account's part of the group: one payment of exactly the amount to the
 * router's account and, when asked for, adding the token. Returns the fee.
 */
function checkGroup(list: HaystackTxn[], req: QuoteRequest, account: string, minOut: bigint, adds: boolean) {
  const me = algorandBytes(account)!;
  const router = sha512_256(join([ascii('appID'), Uint8Array.from({ length: 8 }, (_, i) => Number((BigInt(ROUTER_APP) >> BigInt(8 * (7 - i))) & 255n))]));
  const [from, to] = [assetId(req.fromToken.address), assetId(req.toToken.address)];
  let paid = 0;
  let added = 0;
  let fee = 0;
  let lastValid = Infinity;
  let min = -1n;
  let groupId: Uint8Array | null = null;
  const group = list.map((item) => {
    const raw = base64ToBytes(item.data);
    const txn = unpack(raw) as Record<string, any>;
    if (!(txn.grp instanceof Uint8Array) || txn.grp.length !== 32 || (groupId && !equal(txn.grp, groupId))) refuse('group');
    groupId = txn.grp;
    lastValid = Math.min(lastValid, Number(txn.lv));
    const own = equal(txn.snd, me);
    if (!own) {
      if (!item.signed) refuse('signature');
      // The router's last call carries the least amount it may pay out.
      const args: unknown = txn.apaa;
      if (txn.type === 'appl' && Number(txn.apid) === ROUTER_APP && Array.isArray(args) && args.length >= 7 && args[4] instanceof Uint8Array && args[4].length >= 11) {
        min = args[4].slice(3, 11).reduce((v: bigint, x: number) => (v << 8n) | BigInt(x), 0n);
      }
      if (!endsWith(item.signed!, raw)) refuse('signature');
      return { raw, signed: item.signed };
    }
    const strange = Object.keys(txn).find((key) => !OWN_FIELDS.has(key));
    if (strange) refuse(strange);
    if (txn.gen !== MAINNET) refuse('network');
    fee += Number(txn.fee ?? 0);
    if (txn.type === 'axfer' && adds && Number(txn.xaid) === to && !txn.aamt && equal(txn.arcv, me)) {
      added += 1;
    } else {
      const right =
        from === 0
          ? txn.type === 'pay' && BigInt(txn.amt ?? 0) === req.amount && equal(txn.rcv, router)
          : txn.type === 'axfer' && Number(txn.xaid) === from && BigInt(txn.aamt ?? 0) === req.amount && equal(txn.arcv, router);
      if (!right) refuse('payment');
      paid += 1;
    }
    return { raw, signed: null };
  });
  if (paid !== 1 || added !== (adds ? 1 : 0)) refuse('payment');
  if (fee > FEE_LIMIT) refuse('fee');
  if (min < minOut) refuse('minimum');
  return { group, fee: BigInt(fee), lastValid };
}

/** The whole group run by a node from the chain's present state; nothing is sent. */
async function simulate(plan: Pick<AlgorandPlan, 'group' | 'account'>, to: number, signal: AbortSignal): Promise<{ error?: string; received: bigint }> {
  const items = plan.group.map(({ raw, signed }) => signed ?? join([Uint8Array.of(0x81), packText('txn'), raw]));
  const body = join([
    Uint8Array.of(0x82),
    packText('allow-empty-signatures'),
    Uint8Array.of(0xc3),
    packText('txn-groups'),
    Uint8Array.of(0x91, 0x81),
    packText('txns'),
    packListHead(items.length),
    ...items,
  ]);
  const res = await node('/v2/transactions/simulate?format=json', signal, {
    method: 'POST',
    headers: { 'content-type': 'application/msgpack' },
    body: body as BodyInit,
  });
  const answer = await res.json();
  if (!res.ok) return { error: String(answer?.message ?? res.status).slice(0, 200), received: 0n };
  const group = answer['txn-groups']?.[0];
  if (group?.['failure-message']) return { error: String(group['failure-message']).slice(0, 200), received: 0n };
  let received = 0n;
  const walk = (result: any): void => {
    for (const inner of result?.['inner-txns'] ?? []) {
      const t = inner.txn?.txn ?? {};
      if (to === 0 ? t.type === 'pay' && t.rcv === plan.account : t.type === 'axfer' && Number(t.xaid) === to && t.arcv === plan.account) {
        received += BigInt((to === 0 ? t.amt : t.aamt) ?? 0);
      }
      walk(inner);
    }
  };
  for (const result of group?.['txn-results'] ?? []) walk(result['txn-result']);
  return { received };
}

/** A fresh quote made into a group, read and simulated. */
export async function buildAlgorandSwap(req: QuoteRequest, account: string, signal: AbortSignal): Promise<AlgorandPlan> {
  if (req.toAddress !== account) throw new Error(tr('a swap within {chain} is paid to the same account', { chain: req.toChain.name }));
  const [from, to] = [assetId(req.fromToken.address), assetId(req.toToken.address)];
  const state = await readAccount(account, signal);
  if (state.rekeyed) throw new Error(tr('this Algorand account is signed by another key: OneKey cannot sign for it here'));
  const addsToken = to !== 0 && !state.assets.has(to);
  const quote = await haystackQuote(req, signal, { account, addsToken });
  const toAmountMin = (quote.amountOut * BigInt(10_000 - req.slippageBps)) / 10_000n;
  const list = await haystackTransactions(quote, account, req.slippageBps, signal);
  const { group, fee, lastValid } = checkGroup(list, req, account, toAmountMin, addsToken);

  const needed = (from === 0 ? req.amount : 0n) + fee + (addsToken ? OPT_IN_LOCK : 0n);
  if (from !== 0 && (state.assets.get(from) ?? 0n) < req.amount) {
    throw new Error(tr('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol }));
  }
  if (state.spendable < needed) throw new Error(tr('not enough {symbol} in the wallet', { symbol: 'ALGO' }));

  const run = await simulate({ group, account }, to, signal);
  const simulation = run.error
    ? { ok: false, error: run.error }
    : run.received < toAmountMin
      ? { ok: false, error: tr('less than the minimum would arrive') }
      : { ok: true, received: run.received };
  const id = transactionId(group.find((item) => !item.signed)!.raw);
  return {
    account,
    amount: req.amount,
    toAmount: quote.amountOut,
    toAmountMin,
    via: quote.via,
    group,
    addsToken,
    fee,
    simulation,
    builtAt: Date.now(),
    id,
    status: { kind: 'algorand', lastValid },
  };
}

/** What OneKey is given: the whole group, with its own transactions marked. */
export const groupToSign = (plan: AlgorandPlan) => plan.group.map(({ raw, signed }) => ({ txn: bytesToBase64(raw), sign: !signed }));

/** Puts OneKey's signatures to the very transactions checked, and sends the group. */
export async function sendAlgorandGroup(plan: AlgorandPlan, answers: Array<string | null>): Promise<string> {
  const whole = plan.group.map(({ raw, signed }, i) => {
    if (signed) return signed;
    const mine = answers[i] ? base64ToBytes(answers[i]!) : null;
    const parts = mine && (unpack(mine) as Record<string, unknown>);
    if (!mine || !parts || !(parts.sig instanceof Uint8Array) || parts.sig.length !== 64) {
      throw new Error(tr('OneKey returned no signature. Nothing was sent.'));
    }
    // In a signed transaction the transaction itself comes last, byte for byte.
    if (!endsWith(mine, raw)) throw new Error(tr('OneKey signed another transaction than asked. Nothing was sent.'));
    return mine;
  });
  // When an answer is lost the network may have taken the group all the same: then it
  // is not called a failure, and its id tells until the last round it is good for.
  let lost = false;
  let refusal = '';
  for (const base of NODES) {
    try {
      const res = await fetch(`${base}/v2/transactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-binary' },
        body: join(whole) as BodyInit,
        // Signed already: closing the window does not take it back.
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) return plan.id;
      const reason = String((await res.json().catch(() => null))?.message ?? res.status).slice(0, 200);
      if (/already in (the )?(ledger|pool)/i.test(reason)) return plan.id;
      if (res.status >= 500) lost = true;
      else refusal = tr('the Algorand network did not take the transaction: {reason}', { reason });
      if (refusal && !lost && res.status !== 429) break;
    } catch {
      lost = true;
    }
  }
  if (lost) return plan.id;
  throw new Error(refusal);
}

/** Whether the group is in a block: its transactions are there all together or not at all. */
export async function algorandTxState(
  id: string,
  lastValid: number,
  signal: AbortSignal
): Promise<{ state: 'pending' | 'done' | 'failed'; detail?: string }> {
  const res = await node(`/v2/transactions/pending/${id}?format=json`, signal);
  if (res.ok) {
    const body = await res.json();
    if (Number(body['confirmed-round']) > 0) return { state: 'done' };
    if (body['pool-error']) return { state: 'failed', detail: String(body['pool-error']).slice(0, 200) };
  }
  // Nodes forget old transactions; the indexer keeps them.
  const old = await fetch(`${INDEXER}/v2/transactions/${id}`, { signal });
  if (old.ok && Number((await old.json())?.transaction?.['confirmed-round']) > 0) return { state: 'done' };
  const status = await node('/v2/status', signal);
  const round = status.ok ? Number((await status.json())['last-round']) : 0;
  if (old.status === 404 && round > lastValid + 10) return { state: 'failed', detail: tr('the time for this transaction has passed') };
  return { state: 'pending' };
}

/** What a swap's group paid the account (`asset` 0 is ALGO), and the network fees the account paid. */
export async function algorandSwapResult(id: string, account: string, asset: number, signal: AbortSignal): Promise<{ received: bigint; fee: bigint }> {
  const ask = async (path: string) => {
    const res = await fetch(`${INDEXER}${path}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
    if (!res.ok) throw new Error(`indexer ${res.status}`);
    return res.json();
  };
  const own = (await ask(`/v2/transactions/${id}`)).transaction;
  const list: any[] = (await ask(`/v2/accounts/${account}/transactions?round=${own['confirmed-round']}`)).transactions ?? [];
  const group = own.group ? list.filter((t) => t.group === own.group) : [own];
  const paid = (t: any): bigint => {
    const pay = t['payment-transaction'];
    const move = t['asset-transfer-transaction'];
    let sum = 0n;
    if (asset === 0 && pay?.receiver === account && t.sender !== account) sum += BigInt(pay.amount ?? 0);
    if (asset !== 0 && move?.receiver === account && t.sender !== account && Number(move['asset-id']) === asset) sum += BigInt(move.amount ?? 0);
    return (t['inner-txns'] ?? []).reduce((all: bigint, inner: any) => all + paid(inner), sum);
  };
  return {
    received: group.reduce((sum, t) => sum + paid(t), 0n),
    fee: group.filter((t) => t.sender === account).reduce((sum, t) => sum + BigInt(t.fee ?? 0), 0n),
  };
}
