import { walletStore } from '../../wallet/store';
import { BCH_CHAIN_ID, DOGE_CHAIN_ID, extraChain, LTC_CHAIN_ID, XRP_CHAIN_ID } from './catalog';
import { addressKey, isAddressFor } from './format';
import type { BrChain } from './types';

/**
 * Best Rate → wallet button → My addresses: the user's own addresses on the
 * networks no wallet link gives one for (OneKey's app link has no Litecoin,
 * Dogecoin, Bitcoin Cash or XRP). Kept in data/wallets.json; one address per
 * network is the one in use, and it replaces the address field.
 */

const KEY = 'coinman.saved-addresses';

export interface SavedNetwork {
  /** addressKey() of the chain. */
  key: string;
  chainId: number;
  name: string;
  symbol: string;
}

export const SAVED_NETWORKS: SavedNetwork[] = [
  { key: 'ltc', chainId: LTC_CHAIN_ID, name: 'Litecoin', symbol: 'LTC' },
  { key: 'doge', chainId: DOGE_CHAIN_ID, name: 'Dogecoin', symbol: 'DOGE' },
  { key: 'bch', chainId: BCH_CHAIN_ID, name: 'Bitcoin Cash', symbol: 'BCH' },
  { key: 'XRPL', chainId: XRP_CHAIN_ID, name: 'XRP Ledger', symbol: 'XRP' },
];

export const savedNetworkOf = (key: string) => SAVED_NETWORKS.find((n) => n.key === key);

export interface SavedAddress {
  key: string;
  address: string;
  label: string;
}

export interface SavedState {
  addresses: SavedAddress[];
  /** Network key → the address in use. */
  use: Record<string, string>;
}

const validFor = (key: string, address: string) => {
  const network = savedNetworkOf(key);
  const chain = network && extraChain(network.chainId);
  return !!chain && isAddressFor(chain, address);
};

function load(): SavedState {
  try {
    const raw = JSON.parse(walletStore.get(KEY) ?? 'null');
    const addresses: SavedAddress[] = (Array.isArray(raw?.addresses) ? raw.addresses : [])
      .filter((a: any) => typeof a?.key === 'string' && typeof a?.address === 'string' && validFor(a.key, a.address))
      .map((a: any) => ({ key: a.key, address: a.address.trim(), label: typeof a.label === 'string' ? a.label : '' }));
    const use: Record<string, string> = {};
    for (const [key, address] of Object.entries(raw?.use ?? {})) {
      if (addresses.some((a) => a.key === key && a.address === address)) use[key] = address as string;
    }
    return { addresses, use };
  } catch {
    return { addresses: [], use: {} };
  }
}

let state: SavedState | null = null;
const listeners = new Set<(s: SavedState) => void>();
const current = () => (state ??= load());

function save(next: SavedState) {
  state = next;
  if (next.addresses.length) walletStore.set(KEY, JSON.stringify(next));
  else walletStore.remove(KEY);
  listeners.forEach((fn) => {
    try {
      fn(next);
    } catch (err) {
      console.error('[CoinmanSaved] listener failed:', err);
    }
  });
}

export const savedAddresses = {
  getStatus: current,
  subscribe(fn: (s: SavedState) => void): () => void {
    listeners.add(fn);
    fn(current());
    return () => listeners.delete(fn);
  },
  /**
   * Saves an address and puts it in use for its network. Returns an error
   * (English, for t()) when the address does not fit the network.
   */
  add(key: string, address: string, label = ''): string | null {
    const value = address.trim();
    const network = savedNetworkOf(key);
    if (!network) return 'Pick a network.';
    if (!validFor(key, value)) return 'Not a valid {name} address.';
    const s = current();
    const others = s.addresses.filter((a) => !(a.key === key && a.address === value));
    const old = s.addresses.find((a) => a.key === key && a.address === value);
    save({
      addresses: [...others, { key, address: value, label: label.trim() || old?.label || '' }],
      use: { ...s.use, [key]: value },
    });
    return null;
  },
  remove(key: string, address: string) {
    const s = current();
    const use = { ...s.use };
    if (use[key] === address) delete use[key];
    save({ addresses: s.addresses.filter((a) => !(a.key === key && a.address === address)), use });
  },
  /** Puts this address in use for its network; null stops using a saved one there. */
  setUse(key: string, address: string | null) {
    const s = current();
    const use = { ...s.use };
    if (address && s.addresses.some((a) => a.key === key && a.address === address)) use[key] = address;
    else delete use[key];
    save({ ...s, use });
  },
};

/** The saved address in use for this chain, if any. */
export const savedAddressOf = (s: SavedState, chain: BrChain): string | undefined => s.use[addressKey(chain)];

/** Whether addresses of this chain can be kept under My addresses. */
export const canSave = (chain: BrChain) => !!savedNetworkOf(addressKey(chain)) && !!extraChain(chain.id);
