import { walletStore } from './store';
import { fromDuffs, refreshDashCore, rpc, toDuffs } from '../exchange/bestrate/execute/dashcore';
import { diag } from '../diag';

/**
 * Exchange → Wallets → Dash Core: the addresses of the wallets open in
 * Dash-Qt, and the one the app uses for DASH (Best Rate's Dash address and
 * the first choice when a deposit is sent from Dash Core). Only the choice
 * is kept (data/wallets.json); the list is read from the node when asked.
 */

const PICK_KEY = 'coinman.dash';
/** Ordinary (P2PKH) addresses: the only kind a swap refund is credited to. */
const P2PKH = /^X[1-9A-HJ-NP-Za-km-z]{33}$/;

export interface DashAddress {
  wallet: string;
  address: string;
  label: string;
  /** Confirmed coins, in duffs. */
  balance: bigint;
}

export interface DashPick {
  wallet: string;
  address: string;
}

export interface DashState {
  /** A Dash Core folder is chosen (Exchange → Connect wallet → Dash Core). */
  configured: boolean;
  /** The node answered, is synchronised and has a wallet open. */
  connected: boolean;
  pick: DashPick | null;
  addresses: DashAddress[] | null;
  loading: boolean;
  error: string | null;
}

function loadPick(): DashPick | null {
  try {
    const value = JSON.parse(walletStore.get(PICK_KEY) ?? 'null');
    return value && typeof value.address === 'string' && P2PKH.test(value.address)
      ? { wallet: String(value.wallet ?? ''), address: value.address }
      : null;
  } catch {
    return null;
  }
}

const shell = () => (window as any).AppDashCore?.getStatus?.() ?? { connected: false, dir: '' };

let state: DashState = {
  configured: false,
  connected: false,
  pick: null,
  addresses: null,
  loading: false,
  error: null,
};
let pickLoaded = false;
const listeners = new Set<(s: DashState) => void>();

function current(): DashState {
  if (!pickLoaded) {
    pickLoaded = true;
    state = { ...state, pick: loadPick() };
  }
  const s = shell();
  return { ...state, configured: !!s.dir, connected: !!s.connected };
}

function emit(patch: Partial<DashState>) {
  state = { ...current(), ...patch };
  const snapshot = current();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (err) {
      console.error('[CoinmanDash] listener failed:', err);
    }
  });
}

/** Reads the addresses of every open wallet that holds keys: receiving ones and those with coins. */
async function readAddresses(): Promise<DashAddress[]> {
  const { status, report } = await refreshDashCore();
  if (!status.dir) throw new Error('Dash Core is not connected: Exchange → Connect wallet → Dash Core.');
  const wallets: any[] = (report?.wallets ?? []).filter((w: any) => w.privateKeysEnabled !== false);
  if (!status.connected || !wallets.length) {
    throw new Error(
      report?.node && !wallets.length
        ? 'No wallet is open in Dash-Qt — open one (File → Open Wallet).'
        : 'Dash Core does not answer: start Dash-Qt and wait until it is synchronised.'
    );
  }
  const out: DashAddress[] = [];
  for (const w of wallets) {
    const byAddress = new Map<string, DashAddress>();
    const add = (address: unknown, label: unknown) => {
      if (typeof address !== 'string' || !P2PKH.test(address)) return null;
      let entry = byAddress.get(address);
      if (!entry) {
        entry = { wallet: w.name, address, label: typeof label === 'string' ? label : '', balance: 0n };
        byAddress.set(address, entry);
      } else if (!entry.label && typeof label === 'string') entry.label = label;
      return entry;
    };
    // Dash Core: minconf, addlocked, include_empty.
    const received: any[] = await rpc('listreceivedbyaddress', [0, true, true], w.name).catch(() => []);
    for (const r of received) add(r.address, r.label);
    const unspent: any[] = await rpc('listunspent', [1, 9999999], w.name);
    for (const u of unspent) {
      if (!u.spendable) continue;
      const entry = add(u.address, u.label);
      if (entry) entry.balance += toDuffs(u.amount);
    }
    out.push(...byAddress.values());
  }
  return out.sort((a, b) => (b.balance > a.balance ? 1 : b.balance < a.balance ? -1 : a.address.localeCompare(b.address)));
}

let loading: Promise<DashAddress[]> | null = null;

export const dashWallets = {
  getStatus: current,
  subscribe(fn: (s: DashState) => void): () => void {
    listeners.add(fn);
    fn(current());
    return () => listeners.delete(fn);
  },
  /** Reads the address list from the node again. */
  refresh(): Promise<DashAddress[]> {
    if (loading) return loading;
    emit({ loading: true, error: null });
    loading = readAddresses()
      .then((addresses) => {
        emit({ addresses, loading: false, error: null });
        return addresses;
      })
      .catch((err) => {
        const error = String(err?.message ?? err);
        diag('warn', 'DASHCORE', `addresses: ${error}`);
        emit({ loading: false, error });
        throw err;
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  },
  /** Uses this address for DASH in the app; null stops using Dash Core's. */
  setPick(pick: DashPick | null) {
    if (pick && !P2PKH.test(pick.address)) return;
    if (pick) walletStore.set(PICK_KEY, JSON.stringify(pick));
    else walletStore.remove(PICK_KEY);
    emit({ pick });
  },
  formatBalance: (duffs: bigint) => fromDuffs(duffs),
};

// The shell announces Dash Core changes (folder chosen, node up or down).
window.addEventListener('coinman-dashcore', () => emit({}));

/** For the Exchange window (exchange.js): balances as text, no BigInt. */
export const CoinmanDash = {
  getStatus: () => toPlain(current()),
  subscribe: (fn: (s: ReturnType<typeof toPlain>) => void) => dashWallets.subscribe((s) => fn(toPlain(s))),
  refresh: () => dashWallets.refresh().then(() => toPlain(current()).addresses),
  setPick: (pick: DashPick | null) => dashWallets.setPick(pick),
};

function toPlain(s: DashState) {
  return {
    ...s,
    addresses: s.addresses?.map((a) => ({ ...a, balance: fromDuffs(a.balance) })) ?? null,
  };
}
