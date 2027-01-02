import { getTransactionReceipt } from '@wagmi/core';
import { wagmiConfig } from '../../wallet/wallet';
import { diag } from '../../diag';
import { ProviderId, QuoteRequest } from './types';
import { ExecPlan, StatusRef } from './execute/plan';
import { RunProgress, RunStep } from './execute/run';
import { Delivery, checkDelivery, pause } from './execute/status';
import { readableReason, starknetTxState } from './execute/starknet';
import { tonNeverSent } from './execute/ton';
import { STARKNET_CHAIN_ID, TON_CHAIN_ID } from './catalog';
import { amountUSD } from './providers/common';
import { SwapOutcome, explorerOf, readOutcome } from './outcome';
import { tr } from './i18n';

/**
 * Swaps sent from Best Rate, stored in data/exchange-history.json (newest
 * first, capped on the Rust side). A record appears with the first real
 * transaction — cancelling in the wallet before that leaves no trace.
 */

export type SwapStatus = 'sending' | 'pending' | 'done' | 'refunded' | 'failed' | 'cancelled';

export interface SwapRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  provider: ProviderId;
  providerName: string;
  via: string;
  from: { chainId: number; chainName: string; symbol: string; address: string; decimals: number; amount: string; usd?: number };
  to: {
    chainId: number;
    chainName: string;
    symbol: string;
    address: string;
    decimals: number;
    expected: string;
    min: string;
    /** Receiving chain explorer, for links to the payout. */
    explorer?: string;
    /** What the quote was worth then (`from.usd`: what was given). */
    usd?: number;
  };
  user: string;
  receiver: string;
  txs: { step: RunStep | 'deposit'; hash: string }[];
  /** Source chain explorer, for transaction links. */
  explorer?: string;
  statusRef: StatusRef;
  status: SwapStatus;
  detail?: string;
  /** When the swap was seen to end. */
  finishedAt?: number;
  /** What it really came to; missing until read. */
  outcome?: SwapOutcome;
  /** The first of two swaps: what to do with the USDT once they are on TON. */
  next?: NextSwap;
  /** The second of two swaps: the id of the first one's record. */
  stepOf?: string;
}

/** The second swap still to be made, offered in Best Rate until it is done or put away. */
export interface NextSwap {
  /** Through the user's own shielded Zcash address; otherwise through USDT on TON. */
  kind?: 'zcash';
  token: string;
  symbol: string;
  /** The suggested part, when swapping all at once moves the price. */
  part?: string;
  /** Where the wanted coin is, when that is not TON. */
  chainId?: number;
  chainName?: string;
  /** The address the coins of the first swap came from (its refund address). */
  sentFrom?: string;
  closed?: boolean;
}

const LOCAL_KEY = 'coinman.exchangeHistory';

export function tauriInvoke(): ((cmd: string, args?: unknown) => Promise<any>) | null {
  const invoke = (window as any).__TAURI__?.core?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

export async function loadHistory(): Promise<SwapRecord[]> {
  const invoke = tauriInvoke();
  if (invoke) {
    try {
      const list = await invoke('load_exchange_history');
      return Array.isArray(list) ? list : [];
    } catch (err) {
      diag('warn', 'BESTRATE', `history could not be read: ${err}`);
      return [];
    }
  }
  // Outside the desktop shell (tests, plain browser) the webview's own storage stands in.
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]');
  } catch {
    return [];
  }
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** Called after every saved change, so an open history list can reload. */
export function onHistoryChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Saves go out one at a time, in order, so a later status never lands first.
let queue: Promise<void> = Promise.resolve();

/** Ended for good; a cancelled one may still be sent from a wallet window left open. */
const isFinal = (status: SwapStatus) => status === 'done' || status === 'refunded' || status === 'failed';

async function store(record: SwapRecord): Promise<void> {
  const ended = isFinal(record.status);
  const stamped: SwapRecord = { ...record, updatedAt: Date.now(), finishedAt: ended ? record.finishedAt ?? Date.now() : undefined };
  const invoke = tauriInvoke();
  try {
    if (invoke) {
      await invoke('save_exchange_record', { record: stamped });
    } else {
      const list = await loadHistory();
      const at = list.findIndex((r) => r.id === stamped.id);
      if (at >= 0) list[at] = stamped;
      else list.unshift(stamped);
      localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
    }
    listeners.forEach((listener) => listener());
  } catch (err) {
    diag('error', 'BESTRATE', `history record ${stamped.id} not saved: ${err}`);
  }
  if (ended && !stamped.outcome) fillIn(stamped.id);
}

/**
 * Changes a record as it stands now: a copy read earlier would undo what was written
 * since. An outcome already seen is not taken back by a window that still waits for it.
 * A record not in the history yet is added, unless only an `existing` one is meant.
 */
export function updateRecord(record: SwapRecord, change: Partial<SwapRecord>, existing = false): Promise<void> {
  queue = queue.then(async () => {
    const found = (await loadHistory()).find((r) => r.id === record.id);
    if (!found && existing) return;
    const current = found ?? record;
    const next = { ...current, ...change };
    if (isFinal(current.status) && !isFinal(next.status)) Object.assign(next, { status: current.status, detail: current.detail });
    // Ended otherwise than it seemed: what was read of it no longer holds.
    if (next.status !== current.status) next.outcome = undefined;
    await store(next);
  });
  return queue;
}

/** Waits between looks: the services' own records may be behind the swap itself. */
const OUTCOME_WAITS = [0, 15_000, 60_000, 300_000];
/** A swap that ended this long ago is known in full, or never will be. */
const SETTLED_MS = 60 * 60_000;
const filling = new Set<string>();
// One at a time: the free services behind it count requests.
let fillQueue: Promise<void> = Promise.resolve();

/** Reads what a finished swap came to and writes it down. */
function fillIn(id: string, attempt = 0): void {
  if (attempt === 0) {
    if (filling.has(id)) return;
    filling.add(id);
  }
  const again = () => (attempt + 1 < OUTCOME_WAITS.length ? fillIn(id, attempt + 1) : void filling.delete(id));
  window.setTimeout(() => {
    fillQueue = fillQueue.then(async () => {
      const record = (await loadHistory()).find((r) => r.id === id);
      if (!record || !isFinal(record.status) || record.outcome) {
        filling.delete(id);
        return;
      }
      try {
        const outcome = await readOutcome(record);
        const whole = record.status === 'done' ? !!outcome.received : record.status === 'failed' || !!outcome.refunded;
        const ended = record.finishedAt ?? record.updatedAt;
        if (!whole && attempt + 1 < OUTCOME_WAITS.length && Date.now() - ended < SETTLED_MS) {
          again();
          return;
        }
        const explorer = record.to.explorer ?? (await explorerOf(record.to.chainId));
        filling.delete(id);
        await updateRecord(record, { outcome, finishedAt: ended, to: { ...record.to, explorer } }, true);
      } catch (err) {
        diag('warn', 'BESTRATE', `history ${id}: the outcome was not read: ${err}`);
        again();
      }
    });
  }, OUTCOME_WAITS[attempt]);
}

/** Follows one swap from the first transaction to its outcome, writing each step down. */
export class SwapRecorder {
  private record: SwapRecord | null = null;

  constructor(
    private readonly plan: ExecPlan,
    private readonly req: QuoteRequest,
    private readonly next?: NextSwap
  ) {}

  get started(): boolean {
    return this.record !== null;
  }

  onProgress(progress: RunProgress): void {
    if (!progress.hash) return;
    if (!this.record) this.record = this.create();
    const txs = this.record.txs.filter((tx) => tx.step !== progress.step);
    this.record = { ...this.record, txs: [...txs, { step: progress.step, hash: progress.hash }] };
    if (progress.step === 'swap') this.record.status = 'pending';
    const { status } = this.record;
    void updateRecord(this.record, { txs: this.record.txs, status, detail: undefined });
  }

  finish(status: SwapStatus, detail?: string): void {
    if (!this.record) return;
    this.record = { ...this.record, status, detail };
    void updateRecord(this.record, { status, detail });
  }

  private create(): SwapRecord {
    const { plan } = this;
    return {
      ...newRecord(plan, this.req, plan.amount, plan.toAmount, plan.toAmountMin),
      user: plan.user,
      receiver: plan.receiver,
      statusRef: plan.status,
      status: 'sending',
      ...(this.next ? { next: this.next } : {}),
    };
  }
}

/** The part of a record that all kinds of swaps share. */
function newRecord(
  service: { provider: ProviderId; providerName: string; via: string },
  req: QuoteRequest,
  amount: bigint,
  expected: bigint,
  min: bigint
): SwapRecord {
  const side = (chain: QuoteRequest['fromChain'], token: QuoteRequest['fromToken'], given: bigint) => {
    const usd = amountUSD(given, token);
    return {
      chainId: chain.id,
      chainName: chain.name,
      symbol: token.symbol,
      address: token.address,
      decimals: token.decimals,
      ...(usd > 0 ? { usd: Math.round(usd * 100) / 100 } : {}),
    };
  };
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    provider: service.provider,
    providerName: service.providerName,
    via: service.via,
    from: { ...side(req.fromChain, req.fromToken, amount), amount: amount.toString() },
    to: {
      ...side(req.toChain, req.toToken, expected),
      expected: expected.toString(),
      min: min.toString(),
      explorer: req.toChain.explorer,
    },
    user: '',
    receiver: '',
    txs: [],
    explorer: req.fromChain.explorer,
    statusRef: { kind: 'none' },
    status: 'pending',
  };
}

/**
 * A deposit sent by hand from a UTXO wallet (Maya / THORChain): written down
 * once the user gives its transaction id, then followed like any transfer.
 */
export function recordDeposit(input: {
  provider: ProviderId;
  providerName: string;
  via: string;
  req: QuoteRequest;
  expected: bigint;
  min: bigint;
  hash: string;
  statusRef: StatusRef;
  /** 'deposit': `hash` is the deposit address (sent by hand, no transaction ID given). */
  step?: 'swap' | 'deposit';
  next?: NextSwap;
  stepOf?: string;
}): SwapRecord {
  const record: SwapRecord = {
    // Sent from the user's own wallet, outside the app: no sender to show.
    ...newRecord(input, input.req, input.req.amount, input.expected, input.min),
    receiver: input.req.toAddress ?? '',
    txs: [{ step: input.step ?? 'swap', hash: input.hash }],
    statusRef: input.statusRef,
    ...(input.next ? { next: input.next } : {}),
    ...(input.stepOf ? { stepOf: input.stepOf } : {}),
  };
  void updateRecord(record, {});
  return record;
}

/**
 * A swap signed through OneKey on Starknet, TON, Tron or Algorand: written down once
 * OneKey returns the transaction, then updated with its outcome.
 */
export function recordOneKeySwap(input: {
  provider: ProviderId;
  providerName: string;
  via: string;
  req: QuoteRequest;
  account: string;
  amount: bigint;
  expected: bigint;
  min: bigint;
  hash: string;
  /** Another network's receiver; the account itself when left out. */
  receiver?: string;
  statusRef?: StatusRef;
}): SwapRecord {
  const record: SwapRecord = {
    ...newRecord(input, input.req, input.amount, input.expected, input.min),
    user: input.account,
    receiver: input.receiver ?? input.account,
    txs: [{ step: 'swap', hash: input.hash }],
    statusRef: input.statusRef ?? { kind: 'none' },
  };
  void updateRecord(record, {});
  return record;
}

const resuming = new Set<string>();
/** A swap left "sending" without its main transaction this long ago never went out. */
const ABANDONED_MS = 15 * 60_000;

/**
 * Picks up swaps whose outcome was not seen yet — the window or the app was
 * closed while a transfer was on its way — and follows them to the end.
 */
export async function resumePending(signal: AbortSignal): Promise<void> {
  const records = await loadHistory();
  for (const record of records) {
    // Ended, but what it came to was not read yet (or the version of then did not).
    if (isFinal(record.status) && !record.outcome) fillIn(record.id);
    if (resuming.has(record.id)) continue;
    const swap = record.txs.find((tx) => tx.step === 'swap' || tx.step === 'deposit');
    if (record.status === 'sending' && !swap) {
      if (Date.now() - record.createdAt > ABANDONED_MS) {
        void updateRecord(record, { status: 'cancelled', detail: 'the swap itself was never sent' });
      }
      continue;
    }
    if (!swap || (record.status !== 'pending' && record.status !== 'sending')) continue;
    resuming.add(record.id);
    void follow(record, swap.hash, signal).finally(() => resuming.delete(record.id));
  }
}

const REVERTED = 'the swap transaction reverted';
/** Followed by a transaction of the user's own EVM wallet. */
const FROM_EVM: StatusRef['kind'][] = ['relay', 'debridge', 'socket', 'lifi', 'thorlike', 'across', 'layerzero'];

const DAY_MS = 24 * 60 * 60_000;
/** A deposit its network has not seen in this time has another transaction id, or was never sent. */
const UNSEEN_MS = 7 * DAY_MS;

/** One look at a swap of any kind. Throws when nobody answers. */
async function look(record: SwapRecord, hash: string, signal: AbortSignal): Promise<Delivery> {
  const { statusRef: ref, from } = record;
  // (STRK sent to a NEAR deposit address is followed like any other deposit.)
  if (from.chainId === STARKNET_CHAIN_ID && ref.kind === 'none') {
    const result = await starknetTxState(hash, signal);
    return { state: result.state, detail: result.state === 'failed' ? readableReason(result.reason) : undefined };
  }
  const receipt = () => getTransactionReceipt(wagmiConfig, { hash: hash as `0x${string}`, chainId: from.chainId as any });
  if (ref.kind === 'none') {
    // Same-chain swap: its receipt is the whole story.
    const found = await receipt().catch((err) => {
      if (/NotFound/i.test(String(err?.name)) || /could not be found/i.test(String(err?.message))) return null;
      throw err;
    });
    if (found) return found.status === 'success' ? { state: 'done' } : { state: 'failed', detail: REVERTED };
    return Date.now() - record.createdAt > DAY_MS
      ? { state: 'pending', detail: tr('the network does not show this transaction: it may have been replaced in the wallet — check the explorer') }
      : { state: 'pending' };
  }
  // A bridge never hears of a deposit that reverted and would be asked about it for ever.
  if (FROM_EVM.includes(ref.kind) && wagmiConfig.chains.some((c) => c.id === from.chainId)) {
    const sent = await receipt().catch(() => null);
    if (sent?.status === 'reverted') return { state: 'failed', detail: REVERTED };
  }
  // Relay never hears of a deposit from TON that did not get there.
  if (from.chainId === TON_CHAIN_ID && ref.kind === 'relay' && (await tonNeverSent(hash, record.createdAt + 6 * 60_000, signal).catch(() => false))) {
    return { state: 'failed', detail: 'the wallet did not send it' };
  }
  const delivery = await checkDelivery(ref, hash, signal);
  if (delivery.unseen && Date.now() - record.createdAt > UNSEEN_MS) {
    return { state: 'failed', detail: tr('the network never saw this transaction: check its ID') };
  }
  return delivery;
}

/** Often at first, then ever more seldom: a transfer on its way for hours is not asked about every few seconds. */
const pauseFor = (ageMs: number) => (ageMs < 10 * 60_000 ? 6_000 : ageMs < 2 * 60 * 60_000 ? 20_000 : 120_000);

async function follow(record: SwapRecord, hash: string, signal: AbortSignal): Promise<void> {
  let shown = record.detail;
  while (!signal.aborted) {
    try {
      const result = await look(record, hash, signal);
      if (signal.aborted) return;
      if (result.state !== 'pending') {
        await updateRecord(record, { status: result.state, detail: result.detail }, true);
        diag('info', 'BESTRATE', `history ${record.id}: ${record.providerName} ${result.state}`);
        return;
      }
      // Where it stands now, for the list.
      if (result.detail && result.detail !== shown) {
        shown = result.detail;
        await updateRecord(record, { status: 'pending', detail: shown }, true);
      }
    } catch {
      // Not mined yet or the service is unreachable — the next look will tell.
    }
    await pause(pauseFor(Date.now() - record.createdAt), signal);
  }
}
