/**
 * Exchange → Connect wallet → OneKey: what CoinMan and the CoinMan page in
 * OneKey's browser agree on.
 *
 * OneKey's WalletConnect carries EVM networks only, and its own browser is
 * the one place where it serves Starknet (then Solana, Tron…) to other
 * programs. So a small public page, opened once in that browser, plays the
 * wallet for WalletConnect: CoinMan pairs with it through the WalletConnect
 * relay as with any wallet, and the page hands every request to OneKey
 * (`window.$onekey.*`), which asks the user. Both ends are CoinMan's, so the
 * method names below are ours (shaped like Argent's WalletConnect ones).
 */

/** Where the page is published (pages/onekey in the repository). */
export const ONEKEY_PAGE_URL = 'https://coinman-dev.github.io/portfolio/onekey/';

export const STARKNET_MAINNET = 'starknet:SN_MAIN';
/** Chain id OneKey's Starknet provider reports for mainnet ("SN_MAIN" in hex). */
export const STARKNET_MAINNET_HEX = '0x534e5f4d41494e';

export const STARKNET_METHODS = ['starknet_requestAddInvokeTransaction', 'starknet_signTypedData'];
export const STARKNET_EVENTS = ['accountsChanged', 'chainChanged'];

export const STARKNET_NAMESPACE = {
  chains: [STARKNET_MAINNET],
  methods: STARKNET_METHODS,
  events: STARKNET_EVENTS,
};

/** One call of an invoke transaction, as CoinMan sends it. */
export interface StarknetCall {
  contractAddress: string;
  entrypoint: string;
  calldata: string[];
}

/** `starknet_requestAddInvokeTransaction` params. */
export interface InvokeParams {
  accountAddress: string;
  executionRequest: { calls: StarknetCall[] };
}

/** `starknet_signTypedData` params. */
export interface SignTypedDataParams {
  accountAddress: string;
  typedData: Record<string, unknown>;
}

/** The link CoinMan gives the user: the page, with the pairing after `#`. */
export function pageLink(uri: string): string {
  return `${ONEKEY_PAGE_URL}#wc=${encodeURIComponent(uri)}`;
}

/** The WalletConnect URI from the page's address, if it carries one. */
export function uriFromHash(hash: string): string | null {
  const match = /(?:^#|&)wc=([^&]+)/.exec(hash);
  if (!match) return null;
  try {
    const uri = decodeURIComponent(match[1]);
    return uri.startsWith('wc:') ? uri : null;
  } catch {
    return null;
  }
}

/**
 * A short code both sides show while pairing, taken from the pairing topic
 * they share: a page opened from someone else's link shows another one.
 */
export function pairingCode(topic: string | undefined | null): string {
  const hex = (topic ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length >= 6 ? `${hex.slice(0, 3)}-${hex.slice(3, 6)}` : '';
}

/** The pairing topic of a `wc:<topic>@2?...` URI. */
export function pairingTopic(uri: string): string {
  return /^wc:([0-9a-f]+)@/i.exec(uri)?.[1] ?? '';
}

/** `0x45A…` and `0x045a…` are the same Starknet address. */
export function normalizeStarknetAddress(address: string): string {
  const hex = String(address ?? '').trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{1,64}$/.test(hex)) return '';
  return `0x${hex.padStart(64, '0')}`;
}

/** `starknet:SN_MAIN:0x…` → `0x…` (normalized), or '' when not Starknet mainnet. */
export function starknetFromAccount(account: string): string {
  const parts = String(account ?? '').split(':');
  if (parts.length !== 3 || `${parts[0]}:${parts[1]}` !== STARKNET_MAINNET) return '';
  return normalizeStarknetAddress(parts[2]);
}

export function starknetAccountId(address: string): string {
  return `${STARKNET_MAINNET}:${normalizeStarknetAddress(address)}`;
}
