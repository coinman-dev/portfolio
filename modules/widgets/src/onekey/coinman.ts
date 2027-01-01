import type SignClient from '@walletconnect/sign-client';
import type { SessionTypes } from '@walletconnect/types';
import {
  COINMAN_CHAIN,
  COINMAN_NAMESPACE,
  isOneKeyNetwork,
  type NetworkAccount,
  type NetworksReply,
  type OneKeyNetwork,
  STARKNET_MAINNET,
  STARKNET_NAMESPACE,
  TON_SEND_METHOD,
  TRON_SIGN_METHOD,
  ALGORAND_SIGN_METHOD,
  pageLink,
  pairingCode,
  pairingTopic,
  starknetFromAccount,
  type InvokeParams,
  type SendTonParams,
  type SignAlgorandParams,
  type SignTronParams,
  type SignedTron,
  type TonMessage,
  type SignTypedDataParams,
  type StarknetCall,
} from './protocol';

/**
 * CoinMan's side of the OneKey link: the dApp end of a WalletConnect session
 * whose wallet end is the CoinMan page in OneKey's browser (protocol.ts).
 * The client and the storage come from outside, so the same code runs in the
 * app (wallet/onekey.ts) and in tests.
 */

export type OneKeyState = 'starting' | 'idle' | 'pairing' | 'connected';

export interface OneKeyStatus {
  state: OneKeyState;
  /** The connected Starknet account (normalized), or the last known one. */
  starknet: string | null;
  /** Did the page answer the last check? null: not checked yet. */
  online: boolean | null;
  /** While pairing: the link for OneKey, the check code, when the link expires (ms). */
  link: string | null;
  code: string | null;
  linkExpiresAt: number | null;
  /** When the session ends unless renewed (ms). */
  sessionExpiresAt: number | null;
  error: string | null;
  /** Addresses OneKey gave for the other networks (Solana, Tron…), also the last known ones. */
  accounts: Partial<Record<OneKeyNetwork, string>>;
  /** Networks OneKey offers the page; null until the page answered. */
  available: OneKeyNetwork[] | null;
  /** The session carries the CoinMan namespace (the page is new enough for other networks). */
  networksReady: boolean;
  /** The page can pass TON transactions to OneKey. */
  tonReady: boolean;
  /** …and a Tron one. */
  tronReady: boolean;
  /** …and an Algorand group. */
  algorandReady: boolean;
  /** Per network: use the OneKey address in the app (default) or not. */
  use: Partial<Record<AccountNetwork, boolean>>;
}

/** Starknet plus the other networks: what the app can pick a OneKey address for. */
export type AccountNetwork = 'starknet' | OneKeyNetwork;

/** What is kept between runs (data/wallets.json) — public addresses and choices only. */
export interface OneKeySummary {
  starknet: string;
  accounts?: Partial<Record<OneKeyNetwork, string>>;
  use?: Partial<Record<AccountNetwork, boolean>>;
}

export interface OneKeyLinkOptions {
  client: () => Promise<SignClient>;
  /** False when nothing was saved: restoring then skips the relay connection. */
  hasSaved?: () => boolean;
  /** Remembers the accounts (the menu mark is shown from it before this code loads). */
  saveSummary?: (summary: OneKeySummary | null) => void;
  loadSummary?: () => OneKeySummary | null;
  log?: (level: 'info' | 'warn' | 'error', message: string) => void;
}

/** A pairing link lives as long as WalletConnect keeps the proposal. */
const LINK_LIFETIME_MS = 5 * 60_000;
/** Renew a session once less than this is left of its 7 days. */
const RENEW_BEFORE_MS = 6 * 24 * 3600_000;
const PING_TIMEOUT_MS = 15_000;
/** The user answers in OneKey, possibly on the hardware device. */
const REQUEST_EXPIRY_S = 300;

function short(address: string): string {
  return address.length > 14 ? `${address.slice(0, 8)}…${address.slice(-4)}` : address;
}

function message(err: unknown): string {
  const text = (err as any)?.message ?? (typeof err === 'string' ? err : '');
  return String(text || 'Unknown error').slice(0, 300);
}

function starknetOf(session: SessionTypes.Struct | undefined): string {
  const accounts = session?.namespaces?.starknet?.accounts ?? [];
  for (const account of accounts) {
    const address = starknetFromAccount(account);
    if (address) return address;
  }
  return '';
}

export function createOneKeyLink(options: OneKeyLinkOptions) {
  const log = options.log ?? (() => {});
  const listeners = new Set<(status: OneKeyStatus) => void>();
  const saved = (() => {
    try {
      return options.loadSummary?.() ?? null;
    } catch {
      return null;
    }
  })();
  let status: OneKeyStatus = {
    state: 'starting',
    starknet: saved?.starknet || null,
    online: null,
    link: null,
    code: null,
    linkExpiresAt: null,
    sessionExpiresAt: null,
    error: null,
    accounts: { ...(saved?.accounts ?? {}) },
    available: null,
    networksReady: false,
    tonReady: false,
    tronReady: false,
    algorandReady: false,
    use: { ...(saved?.use ?? {}) },
  };
  let networksAsked: Promise<void> | null = null;

  function save(): void {
    options.saveSummary?.(
      status.starknet ? { starknet: status.starknet, accounts: status.accounts, use: status.use } : null
    );
  }
  let topic: string | null = null;
  let pairingRun = 0;
  let clientPromise: Promise<SignClient> | null = null;
  let pinging: Promise<boolean> | null = null;

  function set(patch: Partial<OneKeyStatus>): void {
    const next = { ...status, ...patch };
    if (JSON.stringify(next) === JSON.stringify(status)) return;
    status = next;
    listeners.forEach((listener) => listener(status));
  }

  function adopt(session: SessionTypes.Struct): void {
    const address = starknetOf(session);
    topic = session.topic;
    if (address !== status.starknet) {
      log('info', address ? `Starknet account ${short(address)}` : 'no Starknet account in the session');
    }
    const networksReady = !!session.namespaces?.coinman;
    set({
      state: 'connected',
      starknet: address || null,
      link: null,
      code: null,
      linkExpiresAt: null,
      sessionExpiresAt: session.expiry * 1000,
      error: null,
      networksReady,
      tonReady: !!session.namespaces?.coinman?.methods?.includes(TON_SEND_METHOD),
      tronReady: !!session.namespaces?.coinman?.methods?.includes(TRON_SIGN_METHOD),
      algorandReady: !!session.namespaces?.coinman?.methods?.includes(ALGORAND_SIGN_METHOD),
    });
    save();
    if (networksReady && status.available === null) void refreshNetworks();
  }

  function dropped(reason: string): void {
    topic = null;
    options.saveSummary?.(null);
    set({
      state: 'idle',
      starknet: null,
      online: null,
      sessionExpiresAt: null,
      error: reason,
      accounts: {},
      available: null,
      networksReady: false,
      tonReady: false,
      tronReady: false,
      algorandReady: false,
      use: {},
    });
  }

  function current(client: SignClient): SessionTypes.Struct | undefined {
    if (!topic) return undefined;
    try {
      return client.session.get(topic);
    } catch {
      return undefined;
    }
  }

  function listen(client: SignClient): void {
    client.on('session_delete', ({ topic: gone }) => {
      if (gone !== topic) return;
      log('info', 'the page in OneKey ended the connection');
      dropped('OneKey or the CoinMan page in it ended the connection.');
    });
    client.on('session_expire', ({ topic: gone }) => {
      if (gone !== topic) return;
      log('info', 'the OneKey connection expired');
      dropped('The connection expired: the CoinMan page was not opened in OneKey for a week. Connect again.');
    });
    client.on('session_update', ({ topic: changed }) => {
      if (changed !== topic) return;
      const session = current(client);
      if (session) adopt(session);
    });
    client.on('session_event', ({ topic: from, params }) => {
      if (from !== topic) return;
      if (params?.event?.name === 'accountsChanged') {
        // The page follows with session_update; this only marks it online.
        set({ online: true });
      }
    });
    client.on('session_extend', ({ topic: renewed }) => {
      if (renewed !== topic) return;
      const session = current(client);
      if (session) set({ sessionExpiresAt: session.expiry * 1000 });
    });
  }

  function client(): Promise<SignClient> {
    clientPromise ??= options.client().then(
      (c) => {
        listen(c);
        return c;
      },
      (err) => {
        clientPromise = null;
        throw err;
      },
    );
    return clientPromise;
  }

  /** Picks up the session saved at an earlier run, without asking anything. */
  async function restore(): Promise<OneKeyStatus> {
    if (options.hasSaved && !options.hasSaved() && !clientPromise) {
      if (status.state === 'starting') set({ state: 'idle', starknet: null, accounts: {}, use: {} });
      return status;
    }
    try {
      const c = await client();
      const sessions = c.session
        .getAll()
        .filter((s) => s.acknowledged && starknetOf(s))
        .sort((a, b) => b.expiry - a.expiry);
      const [session, ...stale] = sessions;
      for (const old of stale) {
        void c.disconnect({ topic: old.topic, reason: { code: 6000, message: 'Replaced by a newer connection' } }).catch(() => {});
      }
      if (!session) {
        if (status.state === 'starting') set({ state: 'idle', starknet: null, accounts: {}, use: {} });
        options.saveSummary?.(null);
        return status;
      }
      adopt(session);
      if (session.expiry * 1000 - Date.now() < RENEW_BEFORE_MS) {
        await c.extend({ topic: session.topic }).then(
          ({ acknowledged }) => acknowledged(),
          () => undefined,
        ).catch(() => undefined);
      }
      void ping();
    } catch (err) {
      log('warn', `OneKey connection could not be restored: ${message(err)}`);
      set({ state: status.starknet ? status.state : 'idle', error: message(err) });
    }
    return status;
  }

  /**
   * Starts a pairing and returns the link to open in OneKey. The session
   * comes later, when the user approves on the page and in OneKey.
   */
  async function connect(): Promise<OneKeyStatus> {
    if (status.state === 'pairing' && status.linkExpiresAt && status.linkExpiresAt > Date.now() + 30_000) {
      return status;
    }
    const c = await client();
    const run = ++pairingRun;
    const { uri, approval } = await c.connect({
      optionalNamespaces: { starknet: STARKNET_NAMESPACE, coinman: COINMAN_NAMESPACE },
    });
    if (!uri) throw new Error('WalletConnect gave no pairing link');
    const code = pairingCode(pairingTopic(uri));
    log('info', `pairing link for OneKey made, code ${code}`);
    set({
      state: 'pairing',
      link: pageLink(uri),
      code,
      linkExpiresAt: Date.now() + LINK_LIFETIME_MS,
      error: null,
    });
    approval().then(
      async (session) => {
        if (run !== pairingRun) {
          // Cancelled meanwhile: do not keep a connection nobody waits for.
          await c.disconnect({ topic: session.topic, reason: { code: 6000, message: 'Cancelled in CoinMan' } }).catch(() => {});
          return;
        }
        if (!starknetOf(session)) {
          await c.disconnect({ topic: session.topic, reason: { code: 5100, message: 'No Starknet account' } }).catch(() => {});
          set({ state: 'idle', link: null, code: null, linkExpiresAt: null, error: 'The page connected without a Starknet account.' });
          return;
        }
        const previous = topic;
        adopt(session);
        set({ online: true });
        log('info', 'OneKey connected');
        if (previous && previous !== session.topic) {
          await c.disconnect({ topic: previous, reason: { code: 6000, message: 'Replaced by a newer connection' } }).catch(() => {});
        }
      },
      (err) => {
        if (run !== pairingRun) return;
        const text = message(err);
        log('warn', `OneKey pairing ended: ${text}`);
        const expired = /expire/i.test(text);
        set({
          state: topic ? 'connected' : 'idle',
          link: null,
          code: null,
          linkExpiresAt: null,
          error: expired ? 'The link expired before it was opened in OneKey. Make a new one.' : `Not connected: ${text}`,
        });
      },
    );
    return status;
  }

  function cancelPairing(): void {
    if (status.state !== 'pairing') return;
    pairingRun += 1;
    set({ state: topic ? 'connected' : 'idle', link: null, code: null, linkExpiresAt: null, error: null });
  }

  /** Asks the page whether it is there (its tab open in OneKey). */
  function ping(): Promise<boolean> {
    if (pinging) return pinging;
    pinging = (async () => {
      const c = await client();
      if (!topic || !current(c)) return false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          c.ping({ topic }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), PING_TIMEOUT_MS);
          }),
        ]);
        set({ online: true });
        return true;
      } catch {
        set({ online: false });
        return false;
      } finally {
        if (timer) clearTimeout(timer);
      }
    })().finally(() => {
      pinging = null;
    });
    return pinging;
  }

  async function request<T>(method: string, params: unknown, chainId: string = STARKNET_MAINNET): Promise<T> {
    const c = await client();
    const session = current(c);
    if (!topic || !session) throw new Error('OneKey is not connected (Exchange → Connect wallet → OneKey).');
    if (chainId === COINMAN_CHAIN && !session.namespaces?.coinman) {
      throw new Error('The CoinMan page in OneKey is an older version: reload it in OneKey (or open the link again).');
    }
    const result = await c.request<T>({
      topic,
      chainId,
      request: { method, params },
      expiry: REQUEST_EXPIRY_S,
    });
    set({ online: true });
    return result;
  }

  /** Asks OneKey to send the calls from `account`, the one they were built and checked for; the page refuses another. */
  async function invoke(account: string, calls: StarknetCall[]): Promise<string> {
    if (!status.starknet) throw new Error('OneKey is not connected.');
    if (status.starknet !== account) throw new Error('OneKey is on another account now. Open the swap again.');
    const params: InvokeParams = { accountAddress: account, executionRequest: { calls } };
    const result = await request<{ transaction_hash?: string }>('starknet_requestAddInvokeTransaction', params);
    if (!result?.transaction_hash) throw new Error('OneKey returned no transaction hash.');
    return result.transaction_hash;
  }

  async function signTypedData(typedData: Record<string, unknown>): Promise<string[]> {
    if (!status.starknet) throw new Error('OneKey is not connected.');
    const params: SignTypedDataParams = { accountAddress: status.starknet, typedData };
    const result = await request<{ signature?: string[] }>('starknet_signTypedData', params);
    if (!Array.isArray(result?.signature)) throw new Error('OneKey returned no signature.');
    return result.signature;
  }

  /** Asks OneKey to sign and send a TON transaction from `account`; returns the signed message. */
  async function sendTon(account: string, messages: TonMessage[]): Promise<string> {
    if (!status.tonReady) {
      throw new Error('The CoinMan page in OneKey is an older version: reload it in OneKey (or open the link again).');
    }
    const params: SendTonParams = { account, messages, validUntil: Math.floor(Date.now() / 1000) + REQUEST_EXPIRY_S };
    const result = await request<{ boc?: string }>(TON_SEND_METHOD, params, COINMAN_CHAIN);
    if (!result?.boc) throw new Error('OneKey returned no signed transaction.');
    return result.boc;
  }

  /** Asks OneKey to sign a Tron transaction from `account`; sending it is up to the caller. */
  async function signTron(account: string, transaction: SignTronParams['transaction']): Promise<SignedTron> {
    if (!status.tronReady) {
      throw new Error('The CoinMan page in OneKey is an older version: reload it in OneKey (or open the link again).');
    }
    const params: SignTronParams = { account, transaction };
    const result = await request<SignedTron>(TRON_SIGN_METHOD, params, COINMAN_CHAIN);
    if (!result?.signature) throw new Error('OneKey returned no signature.');
    return result;
  }

  /** Asks OneKey to sign the `account`'s transactions of an Algorand group; sending it is up to the caller. */
  async function signAlgorand(account: string, transactions: SignAlgorandParams['transactions']): Promise<Array<string | null>> {
    if (!status.algorandReady) {
      throw new Error('The CoinMan page in OneKey is an older version: reload it in OneKey (or open the link again).');
    }
    const params: SignAlgorandParams = { account, transactions };
    const result = await request<Array<string | null>>(ALGORAND_SIGN_METHOD, params, COINMAN_CHAIN);
    if (!Array.isArray(result) || result.length !== transactions.length) throw new Error('OneKey returned no signature.');
    return result;
  }

  /** Asks the page which networks OneKey offers and the addresses it already gave. */
  function refreshNetworks(): Promise<void> {
    networksAsked ??= (async () => {
      try {
        const reply = await request<NetworksReply>('coinman_networks', {}, COINMAN_CHAIN);
        const accounts: Partial<Record<OneKeyNetwork, string>> = {};
        for (const item of reply?.accounts ?? []) {
          if (isOneKeyNetwork(item?.network) && item.address) accounts[item.network] = String(item.address);
        }
        const available = (reply?.available ?? []).filter(isOneKeyNetwork);
        set({ accounts: { ...status.accounts, ...accounts }, available });
        save();
      } catch (err) {
        log('warn', `OneKey networks not read: ${message(err)}`);
      }
    })().finally(() => {
      networksAsked = null;
    });
    return networksAsked;
  }

  /** Asks OneKey (its connect window, through the page) for one network's address. */
  async function connectNetwork(network: OneKeyNetwork): Promise<string> {
    const reply = await request<NetworkAccount>('coinman_connectNetwork', { network }, COINMAN_CHAIN);
    if (!reply?.address || reply.network !== network) throw new Error('OneKey gave no address.');
    log('info', `${network} address ${short(reply.address)} from OneKey`);
    set({ accounts: { ...status.accounts, [network]: reply.address }, use: { ...status.use, [network]: true } });
    save();
    return reply.address;
  }

  /** Whether the app uses the OneKey address for this network (it does unless switched off). */
  function setUse(network: AccountNetwork, on: boolean): void {
    set({ use: { ...status.use, [network]: on } });
    save();
  }

  async function disconnect(): Promise<void> {
    pairingRun += 1;
    const c = await client();
    const gone = topic;
    topic = null;
    for (const session of c.session.getAll()) {
      if (session.topic === gone || starknetOf(session)) {
        await c.disconnect({ topic: session.topic, reason: { code: 6000, message: 'Disconnected in CoinMan' } }).catch(() => {});
      }
    }
    log('info', 'OneKey disconnected in CoinMan');
    options.saveSummary?.(null);
    set({
      state: 'idle',
      starknet: null,
      online: null,
      link: null,
      code: null,
      linkExpiresAt: null,
      sessionExpiresAt: null,
      error: null,
      accounts: {},
      available: null,
      networksReady: false,
      tonReady: false,
      tronReady: false,
      algorandReady: false,
      use: {},
    });
  }

  function subscribe(listener: (status: OneKeyStatus) => void): () => void {
    listeners.add(listener);
    listener(status);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    restore,
    connect,
    cancelPairing,
    ping,
    request,
    invoke,
    sendTon,
    signTron,
    signAlgorand,
    refreshNetworks,
    connectNetwork,
    setUse,
    signTypedData,
    disconnect,
    subscribe,
    getStatus: (): OneKeyStatus => status,
  };
}

export type OneKeyLink = ReturnType<typeof createOneKeyLink>;
