import SignClient from '@walletconnect/sign-client';
import { PROJECT_ID } from '../wallet/project';
import { uriFromHash } from '../onekey/protocol';
import { startRelayWallet, type ConnectionAsk, type NetworkMemory, type StarknetProvider } from '../onekey/page';
import { ONEKEY_NETWORKS } from '../onekey/protocol';

/** Addresses OneKey gave this page for the other networks (public addresses only). */
const NETWORKS_KEY = 'coinman.page.networks';
const CONFIRMED_KEY = 'coinman.page.confirmed';
const memory: NetworkMemory = {
  load() {
    try {
      return JSON.parse(localStorage.getItem(NETWORKS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  },
  save(accounts) {
    localStorage.setItem(NETWORKS_KEY, JSON.stringify(accounts));
  },
  confirmed() {
    try {
      return JSON.parse(localStorage.getItem(CONFIRMED_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  },
  setConfirmed(list) {
    localStorage.setItem(CONFIRMED_KEY, JSON.stringify(list));
  },
};

/**
 * The CoinMan page for OneKey (pages/onekey/index.html). Opened in the
 * browser inside the OneKey app, it is the wallet CoinMan pairs with over
 * WalletConnect, and passes CoinMan's requests to OneKey (onekey/page.ts).
 * Built with `npm run build:onekey-page`.
 */

const $ = (id: string) => document.getElementById(id) as HTMLElement;

function starknet(): StarknetProvider | null {
  const w = window as any;
  return w.$onekey?.starknet ?? w.starknet_onekey ?? null;
}

function short(address: string): string {
  return address.length > 14 ? `${address.slice(0, 10)}…${address.slice(-6)}` : address;
}

function show(id: string, state: '' | 'ok' | 'bad' | 'wait', text: string): void {
  $(`${id}-dot`).className = `dot${state ? ` is-${state}` : ''}`;
  $(`${id}-text`).textContent = text;
}

function log(text: string, bad = false): void {
  const list = $('log');
  const item = document.createElement('li');
  item.textContent = `${new Date().toLocaleTimeString()} — ${text}`;
  if (bad) item.className = 'is-bad';
  list.insertBefore(item, list.firstChild);
  while (list.children.length > 20) list.lastChild?.remove();
}

/** Shows CoinMan's request to connect; resolves with the user's choice. */
function confirm(ask: ConnectionAsk): Promise<boolean> {
  return new Promise((resolve) => {
    $('ask-name').textContent = ask.name;
    $('ask-url').textContent = ask.url;
    $('ask-code').textContent = ask.code || '—';
    $('ask').hidden = false;
    const done = (ok: boolean) => {
      $('ask').hidden = true;
      $('ask-yes').onclick = null;
      $('ask-no').onclick = null;
      resolve(ok);
    };
    $('ask-yes').onclick = () => done(true);
    $('ask-no').onclick = () => done(false);
  });
}

/** OneKey injects its providers before the page's scripts; give it a moment anyway. */
async function waitForOneKey(): Promise<boolean> {
  for (let i = 0; i < 20 && !starknet(); i++) {
    await new Promise((r) => setTimeout(r, 150));
  }
  return !!starknet();
}

async function main(): Promise<void> {
  const uri = uriFromHash(location.hash);
  if (!(await waitForOneKey())) {
    show('onekey', 'bad', 'Not found. Open this page in the Browser tab inside the OneKey app (6.8 or newer).');
    show('coinman', '', '—');
    // The link stays in the address bar, ready to be copied into OneKey.
    return;
  }
  if (uri) history.replaceState(null, '', location.pathname + location.search);
  show('onekey', 'ok', 'found');
  show('coinman', 'wait', 'connecting to the relay…');

  const client = await SignClient.init({
    projectId: PROJECT_ID,
    metadata: {
      name: 'CoinMan page in OneKey',
      description: 'Passes CoinMan requests to the OneKey wallet',
      url: location.origin,
      icons: [],
    },
  });

  let wallet: ReturnType<typeof startRelayWallet>;

  function render(): void {
    const one = wallet.oneKey();
    if (!one.account) {
      show('starknet', '', 'not connected to this page');
    } else if (!one.mainnet) {
      show('starknet', 'bad', `${short(one.account)} — on a test network, switch to Starknet mainnet`);
    } else {
      show('starknet', 'ok', short(one.account));
    }
    $('reconnect').hidden = !!one.account;

    const nets = wallet.networks();
    const given = ONEKEY_NETWORKS.filter((n) => nets.accounts[n.id]);
    $('networks-text').textContent = given.length
      ? given.map((n) => `${n.name} ${short(nets.accounts[n.id]!)}`).join(' · ')
      : nets.available.length
        ? 'none yet — connect them in CoinMan (Exchange → Wallet Connect)'
        : '—';

    const sessions = wallet.sessions();
    const list = $('sessions');
    list.textContent = '';
    for (const s of sessions) {
      const item = document.createElement('li');
      const days = Math.max(0, Math.round((s.expiresAt - Date.now()) / 86_400_000));
      const text = document.createElement('span');
      text.textContent = `${s.name} · ${short(s.account)} · renews itself, ${days} d left`;
      const off = document.createElement('button');
      off.textContent = 'Disconnect';
      off.onclick = () => void wallet.disconnect(s.topic).then(render);
      item.append(text, off);
      list.append(item);
    }
    if (sessions.length) {
      show('coinman', 'ok', sessions.length === 1 ? 'connected' : `${sessions.length} connections`);
    } else {
      show('coinman', '', 'not connected — in CoinMan: Exchange → Connect wallet → OneKey');
    }
  }

  wallet = startRelayWallet({
    client,
    starknet,
    oneKey: () => (window as any).$onekey ?? null,
    memory,
    screen: { confirm, log, changed: () => render() },
  });
  $('reconnect').onclick = () => void wallet.reconnectOneKey();
  render();
  await wallet.refresh();
  if (uri) await wallet.pair(uri);
  render();
  // The page may stay open for days: keep the connections renewed.
  setInterval(() => void wallet.refresh(), 6 * 3600_000);
}

main().catch((err) => {
  log(`The page could not start: ${err?.message ?? err}`, true);
  show('coinman', 'bad', 'could not start');
});
