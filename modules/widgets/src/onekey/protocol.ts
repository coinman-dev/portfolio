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

/*
 * The other networks OneKey's browser serves (Solana, Tron, Bitcoin…). They go
 * through one CoinMan namespace of their own: CoinMan asks the page for a
 * network's address, the page asks OneKey (its connect window, once per
 * network) and answers. Sessions made before it are given the namespace by
 * the page (`client.update`).
 */
export const COINMAN_CHAIN = 'coinman:onekey';
/** The namespace needs an account; the page stands for itself. */
export const COINMAN_ACCOUNT = `${COINMAN_CHAIN}:page`;
/** Signs and sends a TON transaction; pages published before 2027 do not have it. */
export const TON_SEND_METHOD = 'coinman_sendTon';
/** Signs a Tron transaction; CoinMan sends it. */
export const TRON_SIGN_METHOD = 'coinman_signTron';
/** Signs the account's transactions in an Algorand group; CoinMan sends it. */
export const ALGORAND_SIGN_METHOD = 'coinman_signAlgorand';
export const COINMAN_METHODS = ['coinman_networks', 'coinman_connectNetwork', TON_SEND_METHOD, TRON_SIGN_METHOD, ALGORAND_SIGN_METHOD];
export const COINMAN_EVENTS = ['coinman_accountChanged'];
export const COINMAN_NAMESPACE = {
  chains: [COINMAN_CHAIN],
  methods: COINMAN_METHODS,
  events: COINMAN_EVENTS,
};

export type OneKeyNetwork =
  | 'solana'
  | 'tron'
  | 'bitcoin'
  | 'sui'
  | 'ton'
  | 'aptos'
  | 'cardano'
  | 'cosmos'
  | 'stellar'
  | 'algorand';

/** In the order they are listed. Lightning has no address, so it is not here. */
export const ONEKEY_NETWORKS: Array<{ id: OneKeyNetwork; name: string; symbol: string }> = [
  { id: 'solana', name: 'Solana', symbol: 'SOL' },
  { id: 'tron', name: 'Tron', symbol: 'TRX' },
  { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC' },
  { id: 'sui', name: 'Sui', symbol: 'SUI' },
  { id: 'ton', name: 'TON', symbol: 'GRAM' },
  { id: 'aptos', name: 'Aptos', symbol: 'APT' },
  { id: 'cardano', name: 'Cardano', symbol: 'ADA' },
  { id: 'cosmos', name: 'Cosmos Hub', symbol: 'ATOM' },
  { id: 'stellar', name: 'Stellar', symbol: 'XLM' },
  { id: 'algorand', name: 'Algorand', symbol: 'ALGO' },
];

export const isOneKeyNetwork = (value: unknown): value is OneKeyNetwork =>
  ONEKEY_NETWORKS.some((n) => n.id === value);

/** One network's account as the page reports it. */
export interface NetworkAccount {
  network: OneKeyNetwork;
  address: string;
}

/** One message of a TON transaction: a user-friendly address, nanocoins, the payload cell (base64). */
export interface TonMessage {
  address: string;
  amount: string;
  payload?: string;
}

/** `coinman_sendTon` params; the answer is `{ boc }`, the signed message. */
export interface SendTonParams {
  account: string;
  messages: TonMessage[];
  /** Unix seconds: after it the network drops the transaction. */
  validUntil: number;
}

/** `coinman_signTron` params: a transaction as TronWeb has it (hex addresses, `raw_data_hex`, `txID`). */
export interface SignTronParams {
  account: string;
  transaction: { txID: string; raw_data: any; raw_data_hex: string; visible?: boolean };
}

/** The answer: the signature, and what was signed if OneKey says so. */
export interface SignedTron {
  signature: string;
  txID?: string;
  rawDataHex?: string;
}

/** `coinman_signAlgorand` params: a whole group in order, base64; `sign` marks the account's own. */
export interface SignAlgorandParams {
  account: string;
  transactions: Array<{ txn: string; sign: boolean }>;
}

/** `coinman_networks` answer: what OneKey offers here and the accounts already given. */
export interface NetworksReply {
  available: OneKeyNetwork[];
  accounts: NetworkAccount[];
}
