import { NoRoute, QuoteRequest } from '../types';
import { tonAccount } from '../catalog';
import { tonFriendly } from '../../../onekey/networks';
import type { TonMessage } from '../../../onekey/protocol';
import { baseUnits, getJson, humanAmount, isNativeToken, sameAddress } from '../providers/common';
import { relayQuote } from '../providers/relay';
import { coffeeRoute, coffeeTransactions, dedustQuote, dedustTransactions } from '../providers/tondex';
import { tr } from '../i18n';
import { addressSlice, cellHash, parseBoc, reader } from './boc';
import type { StatusRef } from './plan';
import type { RankedRoute } from '../search';

/**
 * Swaps from TON signed in OneKey (its TON Connect provider, through the
 * CoinMan page): within TON by swap.coffee or DeDust, to other networks by
 * Relay. The service builds the messages; they are read here, dry-run from
 * the account by Toncenter, and only then go to OneKey.
 */

const TONCENTER = 'https://toncenter.com/api';
/** Toncenter answers one request a second without a key. */
const SPACING_MS = 1_100;
/** A request that hangs is asked again; the services get one longer try. */
const NODE_TIMEOUT_MS = 10_000;
const BUILD_TIMEOUT_MS = 20_000;
/** Relay's depository on TON (its /chains, protocol.v2): the only address its deposits may go to. */
export const RELAY_TON_DEPOSITORY = '0:ab746b034ea036b7ac5147837a57827bd3917bc3f5506d47479e87ec87ef2554';
/** Jetton standard: a transfer order to one's own jetton wallet, and its arrival at another. */
const OP_TRANSFER = 0x0f8a7ea5n;
const OP_ARRIVAL = 0x178d4519n;
/** Coins a swap may attach on top of the amount for the contracts' gas; most of it comes back. A route in four parts takes up to about 2. */
const GAS_LIMIT = 3_000_000_000n;
/** OneKey takes up to four messages in a transaction. */
const MAX_MESSAGES = 4;

let lane: Promise<unknown> = Promise.resolve();

/** Toncenter requests go one at a time, spaced to its limit. */
function toncenter(path: string, body: unknown, signal: AbortSignal): Promise<any> {
  const run = async () => {
    signal.throwIfAborted();
    for (let attempt = 1; ; attempt++) {
      try {
        return await getJson(`${TONCENTER}${path}`, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(NODE_TIMEOUT_MS)]),
          ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
        });
      } catch (err: any) {
        if (signal.aborted) throw err;
        const passing = err?.name === 'TimeoutError' || /too many requests|failed to fetch|^5\d\d/i.test(String(err?.message));
        if (!passing) throw err;
        if (attempt >= 3) throw new Error(tr('the TON node does not answer now'));
        await new Promise((resolve) => setTimeout(resolve, SPACING_MS * attempt));
      }
    }
  };
  const result = lane.then(run, run);
  lane = result.catch(() => undefined).then(() => new Promise((resolve) => setTimeout(resolve, SPACING_MS)));
  return result;
}

const same = (a: unknown, b: unknown) => {
  const account = tonAccount(String(a ?? ''));
  return !!account && account === tonAccount(String(b ?? ''));
};
const big = (value: unknown): bigint => {
  try {
    return BigInt(String(value ?? '0'));
  } catch {
    return 0n;
  }
};

/** The coins on the account; `active` is false until its first outgoing transaction. */
export async function readTonCoins(account: string, signal: AbortSignal): Promise<{ balance: bigint; active: boolean }> {
  const body = await toncenter(`/v3/walletStates?address=${encodeURIComponent(account)}`, null, signal);
  const wallet = (body?.wallets ?? []).find((w: any) => same(w?.address, account));
  return { balance: big(wallet?.balance), active: wallet?.status === 'active' };
}

interface JettonWallet {
  address: string;
  owner: string;
  jetton: string;
  balance: bigint;
}

async function jettonWallets(query: string, signal: AbortSignal): Promise<JettonWallet[]> {
  const body = await toncenter(`/v3/jetton/wallets?${query}`, null, signal);
  return ((body?.jetton_wallets ?? []) as any[]).map((w) => ({
    address: String(w?.address ?? ''),
    owner: String(w?.owner ?? ''),
    jetton: String(w?.jetton ?? ''),
    balance: big(w?.balance),
  }));
}

/** What the account holds of a token, for the form. */
export async function readTonBalance(native: boolean, token: string, account: string, signal: AbortSignal): Promise<bigint> {
  if (native) return (await readTonCoins(account, signal)).balance;
  const list = await jettonWallets(
    `owner_address=${encodeURIComponent(account)}&jetton_address=${encodeURIComponent(token)}&limit=1`,
    signal
  );
  return list.find((w) => same(w.owner, account) && same(w.jetton, token))?.balance ?? 0n;
}

/** The account's wallet for a jetton, asked from the jetton itself: it may not exist yet. */
async function jettonWalletOf(jetton: string, account: string, signal: AbortSignal): Promise<string> {
  const body = await toncenter(
    '/v3/runGetMethod',
    { address: jetton, method: 'get_wallet_address', stack: [{ type: 'slice', value: addressSlice(tonAccount(account)!) }] },
    signal
  );
  const cell = body?.stack?.[0]?.value;
  const address = body?.exit_code === 0 && typeof cell === 'string' ? reader(parseBoc(cell)).address() : null;
  if (!address) throw new Error(tr('The token did not say which wallet it pays to.'));
  return address;
}

export interface TonSimulation {
  /** False when Toncenter could not run it. */
  supported: boolean;
  ok: boolean;
  /** What arrives (for GRAM: less the gas). */
  received?: bigint;
  /** Coins the whole swap costs on top of the amount. */
  fee?: bigint;
  error?: string;
}

export interface TonSwapPlan {
  via: string;
  account: string;
  messages: TonMessage[];
  /** Where the messages go, as shown to the user. */
  contracts: string[];
  contractNote: string;
  amount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  receiver: string;
  crossChain: boolean;
  /** The account's wallet for the bought jetton; null when GRAM is bought or it is paid on another network. */
  toWallet: string | null;
  simulation: TonSimulation;
  /** The service's first route failed its dry run; this is one through the pair's own pools. */
  rerouted: boolean;
  status: StatusRef;
  builtAt: number;
}

type Built = Pick<TonSwapPlan, 'via' | 'messages' | 'toAmount' | 'toAmountMin'> & { requestId?: string };

const least = (amount: bigint, req: QuoteRequest) => (amount * BigInt(10_000 - req.slippageBps)) / 10_000n;
const message = (address: unknown, amount: unknown, payload: unknown): TonMessage => {
  const raw = tonAccount(String(address ?? ''));
  if (!raw || !/^\d+$/.test(String(amount ?? ''))) throw new Error(tr('The service returned a transaction that cannot be read.'));
  return { address: tonFriendly(raw, true), amount: String(amount), ...(payload ? { payload: String(payload) } : {}) };
};

async function buildCoffee(req: QuoteRequest, account: string, signal: AbortSignal, direct: boolean): Promise<Built> {
  const { body, via } = await coffeeRoute(req, signal, direct);
  const list = await coffeeTransactions(body, account, req.slippageBps, signal);
  const toAmount = baseUnits(Number(body.output_amount) || 0, req.toToken.decimals);
  return { via, messages: list.map((t: any) => message(t?.address, t?.value, t?.cell)), toAmount, toAmountMin: least(toAmount, req) };
}

async function buildDedust(req: QuoteRequest, account: string, signal: AbortSignal, direct: boolean): Promise<Built> {
  const { body, via, toAmount } = await dedustQuote(req, signal, direct);
  const list = await dedustTransactions(body, account, signal);
  return { via, messages: list.map((t: any) => message(t?.address, t?.amount, t?.payload)), toAmount, toAmountMin: least(toAmount, req) };
}

async function buildRelay(req: QuoteRequest, account: string, signal: AbortSignal): Promise<Built> {
  if (!isNativeToken(req.fromChain, req.fromToken)) throw new NoRoute(tr('Relay takes only GRAM from TON'));
  const { details, steps, requestId } = await relayQuote(req, account, req.toAddress!, signal);
  if (!details.recipient || !sameAddress(req.toChain, details.recipient, req.toAddress!)) {
    throw new Error(tr('Relay quoted a different receiver'));
  }
  const sent = steps.flatMap((s) => s.data?.messages ?? []);
  if (steps.length !== 1 || steps[0].kind !== 'transaction' || sent.length !== 1 || !/^0x[0-9a-f]{64}$/i.test(requestId)) {
    throw new Error(tr('The service returned a transaction that cannot be read.'));
  }
  // The deposit goes to Relay's own contract and nowhere else, and is exactly the amount.
  if (!same(sent[0].to, RELAY_TON_DEPOSITORY)) throw new Error(tr('Relay asks to deposit to an address that is not its TON contract.'));
  if (big(sent[0].value) !== req.amount) throw new Error(tr('The transaction is for another amount.'));
  if (!sent[0].body) throw new Error(tr('The service returned a transaction that cannot be read.'));
  const toAmount = big(details.currencyOut.amount);
  return {
    via: 'Relay',
    messages: [message(sent[0].to, sent[0].value, sent[0].body)],
    toAmount,
    toAmountMin: details.currencyOut.minimumAmount ? big(details.currencyOut.minimumAmount) : least(toAmount, req),
    requestId,
  };
}

/**
 * Reads the messages: what leaves the wallet must be the amount and gas, and
 * a jetton order may only spend the token being sold.
 */
async function checkMessages(built: Built, req: QuoteRequest, account: string, coins: bigint, signal: AbortSignal): Promise<void> {
  const { messages } = built;
  if (!messages.length || messages.length > MAX_MESSAGES) throw new Error(tr('The service returned a transaction that cannot be read.'));
  const native = isNativeToken(req.fromChain, req.fromToken);
  const attached = attachedTo(messages);
  const gas = attached - (native ? req.amount : 0n);
  if (native && gas < 0n) throw new Error(tr('The transaction is for another amount.'));
  if (gas > GAS_LIMIT) {
    throw new Error(tr('The route attaches {amount} GRAM for gas, more than is usual. Try another service or a smaller amount.', { amount: humanAmount(gas, 9) }));
  }
  if (coins < attached + 50_000_000n) {
    throw new Error(
      tr('Not enough GRAM: the swap attaches {needed} for the contracts (most of the gas comes back), the wallet holds {held}.', {
        needed: humanAmount(attached, 9),
        held: humanAmount(coins, 9),
      })
    );
  }
  // Which of the addresses are the account's own jetton wallets?
  const targets = [...new Set(messages.map((m) => m.address))];
  const wallets = await jettonWallets(targets.map((a) => `address=${encodeURIComponent(a)}`).join('&'), signal);
  let ordered = 0n;
  for (const m of messages) {
    const own = wallets.find((w) => same(w.address, m.address) && same(w.owner, account));
    if (native) {
      // Selling GRAM never needs an order to one's own token wallet: that would spend a token.
      if (own || same(m.address, account)) throw new Error(tr('The transaction would spend a token that is not being sold.'));
      continue;
    }
    if (!own || !same(own.jetton, req.fromToken.address)) throw new Error(tr('The transaction would spend a token that is not being sold.'));
    const order = m.payload ? reader(parseBoc(m.payload)) : null;
    if (order?.uint(32) !== OP_TRANSFER) throw new Error(tr('The service returned a transaction that cannot be read.'));
    order.uint(64);
    ordered += order.coins();
  }
  // The services count in floating point and in parts: a few last digits of a long amount may differ.
  const slack = req.amount / 1_000_000_000_000n + 4n;
  if (!native && (ordered > req.amount + slack || ordered < req.amount - slack)) throw new Error(tr('The transaction is for another amount.'));
}

const attachedTo = (messages: TonMessage[]) => messages.reduce((sum, m) => sum + BigInt(m.amount), 0n);

/** At most 15 digits that matter, rounded down: all that a service counting in floating point can take exactly. */
function short15(amount: bigint): bigint {
  const extra = amount.toString().length - 15;
  return extra > 0 ? (amount / 10n ** BigInt(extra)) * 10n ** BigInt(extra) : amount;
}

interface Outcome {
  /** The account's own transaction went through and sent everything. */
  sent: boolean;
  received: bigint;
  /** Coins gone from the account, gas included (negative when more came back). */
  spent: bigint;
  /** A swap in the chain of transactions that did not go through. */
  failedSwap: boolean;
}

/** What a chain of transactions did to the account; the same reading for a dry run and a real one. */
function outcomeOf(body: any, account: string, toWallet: string | null): Outcome {
  const all = Object.values<any>(body?.transactions ?? {});
  const mine = all.filter((t) => same(t?.account, account)).sort((a, b) => (big(a.lt) < big(b.lt) ? -1 : 1));
  const first = mine[0];
  const spent = first ? big(first.account_state_before?.balance) - big(mine[mine.length - 1].account_state_after?.balance) : 0n;
  let received = 0n;
  if (toWallet) {
    for (const t of all) {
      if (!same(t?.account, toWallet) || t.description?.aborted) continue;
      try {
        const body = reader(parseBoc(String(t.in_msg?.message_content?.body ?? '')));
        if (body.uint(32) !== OP_ARRIVAL) continue;
        body.uint(64);
        received += body.coins();
      } catch {
        // Another kind of message to the token wallet.
      }
    }
  }
  return {
    sent:
      !!first &&
      !first.description?.aborted &&
      first.description?.compute_ph?.success === true &&
      first.description?.action?.success === true &&
      (first.out_msgs ?? []).length > 0,
    received,
    spent,
    failedSwap: ((body?.actions ?? []) as any[]).some((a) => a?.type === 'jetton_swap' && a.success === false),
  };
}

async function simulate(
  built: Built,
  req: QuoteRequest,
  account: string,
  toWallet: string | null,
  signal: AbortSignal
): Promise<TonSimulation> {
  let body: any;
  try {
    body = await toncenter(
      '/emulate/v1/emulateTonConnect',
      { from: account, valid_until: Math.floor(Date.now() / 1000) + 300, messages: built.messages, with_actions: true },
      signal
    );
    if (body?.error || !body?.transactions || body.is_incomplete) throw new Error(String(body?.error ?? 'incomplete'));
  } catch (err: any) {
    if (signal.aborted) throw err;
    return { supported: false, ok: false, error: String(err?.message ?? err) };
  }
  const native = isNativeToken(req.fromChain, req.fromToken);
  const out = outcomeOf(body, account, toWallet);
  const attached = attachedTo(built.messages);
  const bad = (error: string, received?: bigint): TonSimulation => ({ supported: true, ok: false, received, error });
  if (!out.sent) return bad(tr('the wallet cannot send it — not enough GRAM for the amount and gas'));
  if (req.fromChain.id !== req.toChain.id) {
    // Only the deposit is on TON; Relay pays out on the other network.
    return { supported: true, ok: true, fee: out.spent - req.amount };
  }
  if (out.failedSwap) return bad(tr('part of the route would not go through'));
  if (toWallet) {
    if (out.received < built.toAmountMin) return bad(tr('less than the minimum would arrive'), out.received);
    return { supported: true, ok: true, received: out.received, fee: native ? out.spent - req.amount : out.spent };
  }
  // GRAM is bought: it arrives together with the unspent gas, so only the balance tells.
  const gained = -out.spent;
  if (gained < built.toAmountMin - attached) return bad(tr('less than the minimum would arrive'), gained);
  return { supported: true, ok: true, received: gained };
}

/** Builds the swap with the service, checks what it asks to sign and dry-runs it. */
export async function buildTonSwap(route: RankedRoute, asked: QuoteRequest, account: string, signal: AbortSignal): Promise<TonSwapPlan> {
  const crossChain = asked.fromChain.id !== asked.toChain.id;
  const req = crossChain ? asked : { ...asked, amount: short15(asked.amount) };
  if (crossChain && !req.toAddress) throw new Error(tr('enter the {chain} receiver address', { chain: req.toChain.name }));
  const native = isNativeToken(req.fromChain, req.fromToken);
  const coins = await readTonCoins(account, signal);
  if (!coins.active) {
    throw new Error(tr('This TON account has not sent anything yet. Send any small amount from it in OneKey first, then swap here.'));
  }
  if (!native) {
    const held = await readTonBalance(false, req.fromToken.address, account, signal);
    if (held < req.amount) {
      throw new Error(
        tr('Not enough {symbol}: the wallet holds {held}, the swap needs {needed}.', {
          symbol: req.fromToken.symbol,
          held: humanAmount(held, req.fromToken.decimals),
          needed: humanAmount(req.amount, req.fromToken.decimals),
        })
      );
    }
  }
  const toWallet =
    crossChain || isNativeToken(req.toChain, req.toToken) ? null : await jettonWalletOf(req.toToken.address, account, signal);
  const build = route.provider === 'relay' ? buildRelay : route.provider === 'dedust' ? buildDedust : buildCoffee;
  const attempt = async (direct: boolean) => {
    const built = await build(req, account, AbortSignal.any([signal, AbortSignal.timeout(BUILD_TIMEOUT_MS)]), direct).catch((err) => {
      throw err?.name === 'TimeoutError' ? new Error(tr('{service} does not answer now', { service: route.providerName })) : err;
    });
    await checkMessages(built, req, account, coins.balance, signal);
    return { built, simulation: await simulate(built, req, account, toWallet, signal) };
  };
  let refused: unknown = null;
  let plan = await attempt(false).catch((err) => {
    if (signal.aborted || crossChain) throw err;
    refused = err;
    return null;
  });
  let rerouted = false;
  if (!crossChain && (!plan || (plan.simulation.supported && !plan.simulation.ok))) {
    // A leg through some in-between token often promises more and fails, or takes
    // too much gas; the pair's own pools are the plain way. Without them the first answer stands.
    const second = await attempt(true).catch((err) => {
      if (signal.aborted) throw err;
      return null;
    });
    if (second?.simulation.ok) {
      plan = second;
      rerouted = true;
    }
  }
  if (!plan) throw refused;
  const { built, simulation } = plan;
  return {
    via: built.via,
    account,
    messages: built.messages,
    contracts: [...new Set(built.messages.map((m) => m.address))],
    contractNote: crossChain
      ? tr("Relay's own contract on TON; the amount is exact")
      : native
        ? tr('chosen by {service}; the dry run below shows what comes back', { service: route.providerName })
        : tr('your own {symbol} wallet; it sends exactly the amount', { symbol: req.fromToken.symbol }),
    amount: req.amount,
    toAmount: built.toAmount,
    toAmountMin: built.toAmountMin,
    receiver: crossChain ? req.toAddress! : account,
    crossChain,
    toWallet,
    simulation,
    rerouted,
    status: built.requestId
      ? { kind: 'relay', requestId: built.requestId }
      : { kind: 'ton', account, toWallet, min: built.toAmountMin.toString(), attached: attachedTo(built.messages).toString() },
    builtAt: Date.now(),
  };
}

/** The hash of the message OneKey signed and sent: TON explorers and Toncenter find the swap by it. */
export const signedHash = (boc: string): string => cellHash(parseBoc(boc));

export type TonTxState = { state: 'pending' } | { state: 'done'; detail?: string } | { state: 'failed'; detail: string };

/** The chain of transactions a signed message started; undefined while the network has none. */
async function traceOf(hash: string, signal: AbortSignal): Promise<any> {
  const bytes = hash.match(/../g)?.map((h) => parseInt(h, 16)) ?? [];
  const id = encodeURIComponent(btoa(String.fromCharCode(...bytes)));
  const body = await toncenter(`/v3/traces?msg_hash=${id}&include_actions=true`, null, signal);
  if (!Array.isArray(body?.traces)) throw new Error(tr('the TON node does not answer now'));
  return body.traces[0];
}

/** Room for a wrong clock and an index that is behind. */
const LATE_MS = 15 * 60_000;
/** A message the wallet takes no later than `until` (ms) and that is not on the network long after that. */
export const tonNeverSent = async (hash: string, until: number, signal: AbortSignal): Promise<boolean> =>
  Date.now() > until + LATE_MS && !(await traceOf(hash, signal));

/** One look at a sent swap: settled once the whole chain of transactions is in. */
export async function tonTxState(hash: string, ref: Extract<StatusRef, { kind: 'ton' }>, signal: AbortSignal): Promise<TonTxState> {
  const trace = await traceOf(hash, signal);
  if (!trace && ref.until && Date.now() > ref.until + LATE_MS) return { state: 'failed', detail: tr('the time for this transaction has passed') };
  if (!trace || trace.is_incomplete || trace.trace_info?.trace_state === 'pending') return { state: 'pending' };
  const out = outcomeOf(trace, ref.account, ref.toWallet);
  if (!out.sent) return { state: 'failed', detail: tr('the wallet did not send it') };
  // GRAM bought arrives together with the gas left over: the balance tells, as in the dry run.
  // (`attached` is missing in records of older versions.)
  const byBalance = !ref.toWallet && ref.attached != null;
  const got = byBalance ? -out.spent : out.received;
  const whole = byBalance ? got >= big(ref.min) - big(ref.attached) : ref.toWallet ? got >= big(ref.min) : !out.failedSwap;
  if (whole) return { state: 'done' };
  if (got > 0n) return { state: 'done', detail: tr('only part of the route went through; the rest comes back to the wallet') };
  return { state: 'failed', detail: tr('the swap did not go through; TON contracts send the coins back, less the gas') };
}

/**
 * What a swap in TON came to. GRAM bought arrives with the gas left over, so it is
 * counted by the balance: what the swap paid less all its gas (and the fee is then not
 * known apart).
 */
export async function tonSwapResult(
  hash: string,
  ref: Extract<StatusRef, { kind: 'ton' }>,
  sold: bigint | null,
  signal: AbortSignal
): Promise<{ received: bigint; fee?: bigint }> {
  const trace = await traceOf(hash, signal);
  if (!trace) throw new Error('not on the network yet');
  const out = outcomeOf(trace, ref.account, ref.toWallet);
  if (!ref.toWallet) return { received: -out.spent };
  // `sold`: GRAM given for the token; what went beyond it is gas.
  return { received: out.received, fee: out.spent - (sold ?? 0n) };
}
