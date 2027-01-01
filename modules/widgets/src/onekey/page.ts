import type SignClient from '@walletconnect/sign-client';
import type { SessionTypes, SignClientTypes } from '@walletconnect/types';
import {
  ALGORAND_SIGN_METHOD,
  COINMAN_ACCOUNT,
  COINMAN_CHAIN,
  COINMAN_METHODS,
  COINMAN_NAMESPACE,
  ONEKEY_NETWORKS,
  isOneKeyNetwork,
  type NetworkAccount,
  type NetworksReply,
  type OneKeyNetwork,
  STARKNET_EVENTS,
  STARKNET_MAINNET,
  STARKNET_MAINNET_HEX,
  STARKNET_METHODS,
  TON_SEND_METHOD,
  TRON_SIGN_METHOD,
  normalizeStarknetAddress,
  pairingCode,
  starknetAccountId,
  starknetFromAccount,
  type InvokeParams,
  type SendTonParams,
  type SignAlgorandParams,
  type SignTronParams,
  type SignedTron,
  type SignTypedDataParams,
} from './protocol';
import { NETWORK_ADAPTERS, algorandSign, tonSend, tronHex, tronSign } from './networks';

/**
 * The page's side of the OneKey link (protocol.ts): the wallet end of the
 * WalletConnect session. It signs nothing itself; every request goes to
 * OneKey's Starknet provider, and OneKey shows its own confirmation.
 * The client, the provider and the screen come from outside, so the same
 * code runs on the page (onekeyPage/main.ts) and in tests.
 */

/** OneKey's Starknet provider (Starknet Wallet API: `request({ type, params })`). */
export interface StarknetProvider {
  request(call: { type: string; params?: unknown }): Promise<any>;
  on?(event: string, listener: (...args: any[]) => void): unknown;
}

export interface ConnectionAsk {
  name: string;
  url: string;
  code: string;
}

export interface PageScreen {
  /** The user decides on the page whether this pairing is theirs. */
  confirm(ask: ConnectionAsk): Promise<boolean>;
  log(text: string, bad?: boolean): void;
  /** Something changed: sessions, account or OneKey's state. */
  changed(): void;
}

/** Where the page keeps the addresses OneKey gave it for the other networks. */
export interface NetworkMemory {
  load(): Partial<Record<OneKeyNetwork, string>>;
  save(accounts: Partial<Record<OneKeyNetwork, string>>): void;
  /** Connection → what CoinMan last confirmed of it (its accounts and methods). */
  confirmed(): Record<string, string>;
  setConfirmed(list: Record<string, string>): void;
}

export interface RelayWalletOptions {
  client: SignClient;
  starknet: () => StarknetProvider | null;
  /** OneKey's provider hub (`window.$onekey`) for the other networks. */
  oneKey?: () => any;
  memory?: NetworkMemory;
  screen: PageScreen;
}

/** The CoinMan namespace as the page approves it. */
const coinmanNamespace = (): SessionTypes.Namespaces[string] => ({ ...COINMAN_NAMESPACE, accounts: [COINMAN_ACCOUNT] });

const USER_REJECTED = { code: 5000, message: 'User rejected.' };
const UNSUPPORTED_CHAINS = { code: 5100, message: 'Only Starknet mainnet is offered here.' };
/** Renew a session once less than this is left of its 7 days. */
const RENEW_BEFORE_MS = 6 * 24 * 3600_000;

function errorText(err: unknown): string {
  if (!err) return 'OneKey refused the request';
  if (typeof err === 'string') return err;
  const e = err as any;
  const text = e.message || e.data?.message || '';
  if (text) return String(text).slice(0, 300);
  try {
    return JSON.stringify(err).slice(0, 300);
  } catch {
    return String(err).slice(0, 300);
  }
}

function errorCode(err: unknown): number {
  const code = Number((err as any)?.code);
  return Number.isInteger(code) && code !== 0 ? code : 5000;
}

function short(address: string): string {
  return address.length > 14 ? `${address.slice(0, 8)}…${address.slice(-4)}` : address;
}

function starknetOf(session: SessionTypes.Struct): string {
  for (const account of session.namespaces?.starknet?.accounts ?? []) {
    const address = starknetFromAccount(account);
    if (address) return address;
  }
  return '';
}

function asksForStarknet(params: SignClientTypes.EventArguments['session_proposal']['params']): boolean {
  const all = { ...(params.optionalNamespaces ?? {}), ...(params.requiredNamespaces ?? {}) };
  const other = Object.keys(params.requiredNamespaces ?? {}).filter((ns) => ns !== 'starknet');
  const chains = all.starknet?.chains ?? [];
  return other.length === 0 && chains.includes(STARKNET_MAINNET);
}

export function startRelayWallet({ client, starknet, oneKey = () => null, memory, screen }: RelayWalletOptions) {
  let oneKeyAccount = '';
  let oneKeyChain = '';
  const networkAccounts: Partial<Record<OneKeyNetwork, string>> = { ...(memory?.load() ?? {}) };

  function availableNetworks(): OneKeyNetwork[] {
    const root = oneKey();
    return ONEKEY_NETWORKS.map((n) => n.id).filter((id) => {
      try {
        return NETWORK_ADAPTERS[id].available(root);
      } catch {
        return false;
      }
    });
  }

  function remember(network: OneKeyNetwork, address: string): void {
    if (networkAccounts[network] === address) return;
    if (address) networkAccounts[network] = address;
    else delete networkAccounts[network];
    memory?.save(networkAccounts);
    screen.changed();
  }

  /** Addresses OneKey already gave, re-read without its window where the network allows it. */
  async function networksReply(): Promise<NetworksReply> {
    const root = oneKey();
    const available = availableNetworks();
    await Promise.all(
      available.map(async (id) => {
        const silent = NETWORK_ADAPTERS[id].silent;
        if (!silent || !networkAccounts[id]) return;
        try {
          const address = await silent(root);
          if (address) remember(id, address);
        } catch {
          // Keep the remembered address: OneKey may just be locked.
        }
      })
    );
    const accounts: NetworkAccount[] = available
      .filter((id) => networkAccounts[id])
      .map((id) => ({ network: id, address: networkAccounts[id]! }));
    return { available, accounts };
  }

  async function connectNetwork(network: OneKeyNetwork): Promise<NetworkAccount> {
    const root = oneKey();
    const adapter = NETWORK_ADAPTERS[network];
    const name = ONEKEY_NETWORKS.find((n) => n.id === network)?.name ?? network;
    if (!adapter.available(root)) throw Object.assign(new Error(`OneKey does not offer ${name} here.`), { code: 5100 });
    const address = await adapter.connect(root);
    if (!address) throw Object.assign(new Error(`OneKey gave no ${name} address.`), { code: 4100 });
    remember(network, address);
    screen.log(`${name}: ${short(address)}`);
    return { network, address };
  }

  /** A TON transaction for OneKey to show, sign and send, from the account CoinMan checked it for. */
  async function sendTon(params: SendTonParams): Promise<{ boc: string }> {
    const messages = params?.messages;
    const valid =
      Array.isArray(messages) &&
      messages.length > 0 &&
      messages.length <= 4 &&
      messages.every((m) => /^[EU]Q[A-Za-z0-9_-]{46}$/.test(String(m?.address)) && /^\d+$/.test(String(m?.amount))) &&
      Number.isInteger(params.validUntil);
    if (!valid) throw Object.assign(new Error('Not a valid TON transaction'), { code: -32602 });
    const root = oneKey();
    if (!NETWORK_ADAPTERS.ton.available(root)) throw Object.assign(new Error('OneKey does not offer TON here.'), { code: 5100 });
    const now = await NETWORK_ADAPTERS.ton.silent!(root).catch(() => '');
    if (!now) throw Object.assign(new Error('OneKey no longer gives this page the TON account. Get the TON address again.'), { code: 4100 });
    if (now !== params.account) {
      remember('ton', now);
      throw Object.assign(new Error(`OneKey is on another TON account (${short(now)}), not ${short(params.account)}.`), { code: 4100 });
    }
    const boc = await tonSend(root, { from: now, validUntil: params.validUntil, messages });
    screen.log('TON transaction sent');
    return { boc };
  }

  /** One contract call on Tron for OneKey to show and sign, from the account CoinMan checked it for. */
  async function signTron(params: SignTronParams): Promise<SignedTron> {
    const transaction = params?.transaction;
    const contracts = transaction?.raw_data?.contract;
    const valid =
      /^[0-9a-f]{64}$/.test(String(transaction?.txID)) &&
      /^[0-9a-f]+$/.test(String(transaction?.raw_data_hex)) &&
      Array.isArray(contracts) &&
      contracts.length === 1 &&
      contracts[0]?.type === 'TriggerSmartContract' &&
      contracts[0].parameter?.value?.owner_address === tronHex(String(params.account));
    if (!valid) throw Object.assign(new Error('Not a valid Tron transaction'), { code: -32602 });
    const root = oneKey();
    if (!NETWORK_ADAPTERS.tron.available(root)) throw Object.assign(new Error('OneKey does not offer Tron here.'), { code: 5100 });
    const now = await NETWORK_ADAPTERS.tron.silent!(root).catch(() => '');
    if (!now) throw Object.assign(new Error('OneKey no longer gives this page the Tron account. Get the Tron address again.'), { code: 4100 });
    if (now !== params.account) {
      remember('tron', now);
      throw Object.assign(new Error(`OneKey is on another Tron account (${short(now)}), not ${short(params.account)}.`), { code: 4100 });
    }
    const signed = await tronSign(root, transaction);
    screen.log('Tron transaction signed');
    return signed;
  }

  /** An Algorand group for OneKey to show and sign the account's part of. */
  async function signAlgorand(params: SignAlgorandParams): Promise<Array<string | null>> {
    const list = params?.transactions;
    const valid =
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= 16 &&
      list.every((t) => /^[A-Za-z0-9+/]+=*$/.test(String(t?.txn)) && typeof t.sign === 'boolean') &&
      list.some((t) => t.sign);
    if (!valid) throw Object.assign(new Error('Not a valid Algorand transaction'), { code: -32602 });
    const root = oneKey();
    if (!NETWORK_ADAPTERS.algorand.available(root)) throw Object.assign(new Error('OneKey does not offer Algorand here.'), { code: 5100 });
    const now = await NETWORK_ADAPTERS.algorand.silent!(root).catch(() => '');
    if (!now) throw Object.assign(new Error('OneKey no longer gives this page the Algorand account. Get the Algorand address again.'), { code: 4100 });
    if (now !== params.account) {
      remember('algorand', now);
      throw Object.assign(new Error(`OneKey is on another Algorand account (${short(now)}), not ${short(params.account)}.`), { code: 4100 });
    }
    const signed = await algorandSign(root, list);
    screen.log('Algorand transaction signed');
    return signed;
  }

  // WalletConnect writes an update down here before CoinMan has it, and the relay keeps
  // it for a day only: one that was never confirmed is sent again on the next visit.
  const stateOf = (namespaces: SessionTypes.Namespaces) =>
    JSON.stringify([namespaces.starknet?.accounts ?? [], [...(namespaces.coinman?.methods ?? [])].sort()]);
  const isConfirmed = (session: SessionTypes.Struct) => !memory || memory.confirmed()[session.topic] === stateOf(session.namespaces);

  function setConfirmed(topic: string, namespaces: SessionTypes.Namespaces): void {
    if (!memory) return;
    const known = new Set(client.session.getAll().map((s) => s.topic));
    const list = Object.fromEntries(Object.entries(memory.confirmed()).filter(([t]) => known.has(t)));
    memory.setConfirmed({ ...list, [topic]: stateOf(namespaces) });
  }

  async function update(topic: string, namespaces: SessionTypes.Namespaces): Promise<void> {
    const { acknowledged } = await client.update({ topic, namespaces });
    await acknowledged();
    setConfirmed(topic, namespaces);
  }

  /** Sessions made before a namespace or method was added get it. */
  async function addCoinmanNamespace(): Promise<void> {
    for (const session of sessions()) {
      const has = session.namespaces?.coinman?.methods ?? [];
      if (COINMAN_METHODS.every((method) => has.includes(method)) && isConfirmed(session)) continue;
      try {
        await update(session.topic, { ...session.namespaces, coinman: coinmanNamespace() });
        screen.log('CoinMan connection updated');
      } catch {
        // CoinMan is not running: the next visit does it.
      }
    }
  }

  function provider(): StarknetProvider {
    const p = starknet();
    if (!p) throw new Error('OneKey does not offer Starknet here. Open this page in the browser inside the OneKey app.');
    return p;
  }

  /** The account OneKey gives this page now; `ask` lets OneKey show its connect window. */
  async function oneKeyStarknet(ask: boolean): Promise<string> {
    const p = provider();
    const accounts = await p.request({
      type: 'wallet_requestAccounts',
      params: ask ? {} : { silent_mode: true },
    });
    const address = normalizeStarknetAddress(Array.isArray(accounts) ? accounts[0] : '');
    let chain = '';
    if (address) {
      chain = String(await p.request({ type: 'wallet_requestChainId' }).catch(() => '')).toLowerCase();
    }
    oneKeyAccount = address;
    oneKeyChain = chain;
    screen.changed();
    return address;
  }

  function onMainnet(): boolean {
    return !oneKeyChain || oneKeyChain === STARKNET_MAINNET_HEX;
  }

  function sessions(): SessionTypes.Struct[] {
    return client.session.getAll().filter((s) => starknetOf(s));
  }

  /** Tells CoinMan about another account chosen in OneKey. */
  async function follow(address: string): Promise<void> {
    for (const session of sessions()) {
      if (!address || (starknetOf(session) === address && isConfirmed(session))) continue;
      const changed = starknetOf(session) !== address;
      const namespaces: SessionTypes.Namespaces = {
        ...session.namespaces,
        starknet: { ...session.namespaces.starknet, accounts: [starknetAccountId(address)] },
      };
      try {
        await update(session.topic, namespaces);
        if (!changed) continue;
        await client.emit({
          topic: session.topic,
          chainId: STARKNET_MAINNET,
          event: { name: 'accountsChanged', data: [address] },
        });
        screen.log(`Told CoinMan about the account ${short(address)}`);
      } catch (err) {
        if (changed) screen.log(`Could not tell CoinMan about the new account: ${errorText(err)}`, true);
      }
    }
    screen.changed();
  }

  async function renew(): Promise<void> {
    for (const session of sessions()) {
      if (session.expiry * 1000 - Date.now() > RENEW_BEFORE_MS) continue;
      try {
        const { acknowledged } = await client.extend({ topic: session.topic });
        await acknowledged();
      } catch {
        // CoinMan is not running: the next visit renews it.
      }
    }
    screen.changed();
  }

  async function onProposal({ id, params }: SignClientTypes.EventArguments['session_proposal']): Promise<void> {
    const name = params.proposer?.metadata?.name || 'Unknown app';
    if (!asksForStarknet(params)) {
      screen.log(`${name} asked for networks this page does not offer`, true);
      await client.reject({ id, reason: UNSUPPORTED_CHAINS }).catch(() => {});
      return;
    }
    const ask: ConnectionAsk = {
      name,
      url: params.proposer?.metadata?.url || '',
      code: pairingCode(params.pairingTopic),
    };
    if (!(await screen.confirm(ask))) {
      screen.log(`Connection to ${name} rejected`);
      await client.reject({ id, reason: USER_REJECTED }).catch(() => {});
      return;
    }
    try {
      const address = await oneKeyStarknet(true);
      if (!address) throw new Error('OneKey gave no Starknet account.');
      if (!onMainnet()) throw new Error('OneKey is on a Starknet test network. Switch the account to Starknet mainnet.');
      const namespaces: SessionTypes.Namespaces = {
        starknet: {
          chains: [STARKNET_MAINNET],
          accounts: [starknetAccountId(address)],
          methods: STARKNET_METHODS,
          events: STARKNET_EVENTS,
        },
        coinman: coinmanNamespace(),
      };
      const { topic, acknowledged } = await client.approve({ id, namespaces });
      await acknowledged();
      setConfirmed(topic, namespaces);
      screen.log(`Connected to ${name} with ${short(address)}`);
    } catch (err) {
      screen.log(`Not connected: ${errorText(err)}`, true);
      await client.reject({ id, reason: { code: errorCode(err), message: errorText(err) } }).catch(() => {});
    }
    screen.changed();
  }

  async function answer(topic: string, id: number, result: unknown): Promise<void> {
    await client.respond({ topic, response: { id, jsonrpc: '2.0', result } });
  }

  async function fail(topic: string, id: number, code: number, text: string): Promise<void> {
    await client.respond({ topic, response: { id, jsonrpc: '2.0', error: { code, message: text } } });
  }

  async function onRequest({ id, topic, params }: SignClientTypes.EventArguments['session_request']): Promise<void> {
    const { method } = params.request;
    const args = params.request.params as any;
    let session: SessionTypes.Struct;
    try {
      session = client.session.get(topic);
    } catch {
      return;
    }
    const account = starknetOf(session);
    screen.log(`CoinMan asks: ${method}`);
    if (params.chainId === COINMAN_CHAIN) {
      try {
        let result: unknown;
        if (method === 'coinman_networks') {
          result = await networksReply();
        } else if (method === 'coinman_connectNetwork') {
          if (!isOneKeyNetwork(args?.network)) throw Object.assign(new Error('Unknown network'), { code: -32602 });
          result = await connectNetwork(args.network);
        } else if (method === TON_SEND_METHOD) {
          result = await sendTon(args as SendTonParams);
        } else if (method === TRON_SIGN_METHOD) {
          result = await signTron(args as SignTronParams);
        } else if (method === ALGORAND_SIGN_METHOD) {
          result = await signAlgorand(args as SignAlgorandParams);
        } else {
          throw Object.assign(new Error(`${method} is not offered here`), { code: 4200 });
        }
        await answer(topic, id, result);
      } catch (err) {
        screen.log(`${method}: ${errorText(err)}`, true);
        await fail(topic, id, errorCode(err), errorText(err)).catch(() => {});
      }
      return;
    }
    try {
      if (params.chainId !== STARKNET_MAINNET) throw Object.assign(new Error('Only Starknet mainnet'), { code: 5100 });
      const now = await oneKeyStarknet(false);
      if (!now) throw Object.assign(new Error('OneKey no longer connects this page. Press Connect on the page.'), { code: 4100 });
      if (now !== account) {
        throw Object.assign(new Error(`OneKey is on another Starknet account (${short(now)}), not ${short(account)}.`), { code: 4100 });
      }
      if (!onMainnet()) throw Object.assign(new Error('OneKey is on a Starknet test network.'), { code: 4901 });
      let result: unknown;
      switch (method) {
        case 'starknet_requestAddInvokeTransaction': {
          const p = args as InvokeParams;
          const calls = p?.executionRequest?.calls;
          if (!Array.isArray(calls) || !calls.length) throw Object.assign(new Error('No calls given'), { code: -32602 });
          if (p.accountAddress && normalizeStarknetAddress(p.accountAddress) !== account) {
            throw Object.assign(new Error('The request is for another account'), { code: 4100 });
          }
          const sent = await provider().request({
            type: 'wallet_addInvokeTransaction',
            params: {
              calls: calls.map((c) => ({
                contract_address: c.contractAddress,
                entry_point: c.entrypoint,
                calldata: c.calldata ?? [],
              })),
            },
          });
          result = { transaction_hash: sent?.transaction_hash };
          screen.log(`Sent: ${String(sent?.transaction_hash ?? '').slice(0, 14)}…`);
          break;
        }
        case 'starknet_signTypedData': {
          const p = args as SignTypedDataParams;
          if (!p?.typedData || typeof p.typedData !== 'object') throw Object.assign(new Error('No typed data given'), { code: -32602 });
          const signature = await provider().request({ type: 'wallet_signTypedData', params: p.typedData });
          result = { signature: Array.isArray(signature) ? signature.map(String) : [] };
          screen.log('Signed');
          break;
        }
        default:
          throw Object.assign(new Error(`${method} is not offered here`), { code: 4200 });
      }
      await answer(topic, id, result);
    } catch (err) {
      screen.log(`${method}: ${errorText(err)}`, true);
      await fail(topic, id, errorCode(err), errorText(err)).catch(() => {});
    }
  }

  client.on('session_proposal', (event) => void onProposal(event));
  client.on('session_request', (event) => void onRequest(event));
  client.on('session_delete', () => {
    screen.log('CoinMan ended the connection');
    screen.changed();
  });
  client.on('session_expire', () => screen.changed());

  const p = starknet();
  p?.on?.('accountsChanged', (accounts: unknown) => {
    const address = normalizeStarknetAddress(Array.isArray(accounts) ? String(accounts[0] ?? '') : '');
    oneKeyAccount = address;
    screen.changed();
    if (address) void follow(address);
  });

  /** On every visit: the account OneKey gives now, and sessions renewed. */
  async function refresh(): Promise<void> {
    try {
      const address = await oneKeyStarknet(false);
      if (address) await follow(address);
    } catch (err) {
      screen.log(errorText(err), true);
    }
    await addCoinmanNamespace();
    await renew();
  }

  async function pair(uri: string): Promise<void> {
    try {
      await client.pair({ uri });
      screen.log('Waiting for CoinMan…');
    } catch (err) {
      screen.log(`This link cannot be used: ${errorText(err)}. Make a new one in CoinMan.`, true);
    }
  }

  async function disconnect(topic: string): Promise<void> {
    await client.disconnect({ topic, reason: { code: 6000, message: 'Disconnected on the OneKey page' } }).catch(() => {});
    screen.log('Disconnected');
    screen.changed();
  }

  /** Re-asks OneKey for the account (its connect window), e.g. after the permission was removed there. */
  async function reconnectOneKey(): Promise<void> {
    try {
      const address = await oneKeyStarknet(true);
      if (address) await follow(address);
    } catch (err) {
      screen.log(errorText(err), true);
    }
  }

  return {
    refresh,
    pair,
    disconnect,
    reconnectOneKey,
    sessions: () =>
      sessions().map((s) => ({
        topic: s.topic,
        name: s.peer?.metadata?.name || 'CoinMan',
        account: starknetOf(s),
        expiresAt: s.expiry * 1000,
      })),
    oneKey: () => ({ available: !!starknet(), account: oneKeyAccount, mainnet: onMainnet() }),
    networks: () => ({ available: availableNetworks(), accounts: { ...networkAccounts } }),
  };
}
