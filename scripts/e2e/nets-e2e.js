// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38780;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const TEST_STARKNET = '0x0' + '1234abcd'.repeat(7) + '1234567';

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  let full = null;
  if (url === '/chooser.html') full = path.join(__dirname, 'chooser.html');
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey-old')) full = path.join(__dirname, 'old-page', url.replace(/^\/onekey-old\/?/, '') || 'index.html');
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : full.endsWith('.json') ? 'application/json' : full.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'nets-cm-' + Date.now() } });
  const page = new BrowserWindow({ show: false, webPreferences: { partition: 'nets-page-' + Date.now(), contextIsolation: false, sandbox: false, preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const p = (js) => page.webContents.executeJavaScript(js);
  const errors = [];
  cm.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m/i.test(m)) errors.push(m.slice(0, 200)); });
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`);
    await until(() => c('!!window.CoinmanOneKey && !!window.AppExchange && !!window.AppOneKey'), 30000);
    // 1. Paired with the OLD page (the user's state today).
    const st = await c('CoinmanOneKey.connect()');
    await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey-old/`));
    await until(() => p(`!document.getElementById('ask').hidden`));
    await p(`window.__mock.account = '${TEST_STARKNET}'`);
    await p(`document.getElementById('ask-yes').click()`);
    const s1 = await until(async () => { const s = await c('CoinmanOneKey.getStatus()'); return s.state === 'connected' && s; }, 40000);
    check('old page: connected, no networks namespace yet', !!s1 && s1.networksReady === false);
    // 2. OneKey reopens the tab with the NEW page: it upgrades the session.
    await page.loadURL(`http://127.0.0.1:${PORT}/onekey/`);
    const s2 = await until(async () => { const s = await c('CoinmanOneKey.getStatus()'); return s.networksReady && s.available && s; }, 40000);
    check('new page upgraded the old session; CoinMan sees the networks', !!s2, s2 && s2.available.join(','));
    check('Starknet account kept after the upgrade', !!s2 && s2.starknet === TEST_STARKNET);
    // 3. The chooser.
    await c(`AppExchange.handleWalletClick()`);
    const rows = await until(() => c(`document.getElementById('modal-wallet-connect').classList.contains('open') && document.querySelectorAll('#wallet-modal-onekey .wallet-row').length`), 20000);
    check('chooser opens with OneKey Connect: Starknet + 10 networks', rows === 11, String(rows));
    await c(`document.querySelector('#wallet-modal-onekey .wallet-row-connect[data-network="solana"]').click()`);
    const sol = await until(async () => (await c('CoinmanOneKey.getStatus()')).accounts.solana, 30000);
    check('Connect on the Solana row asks OneKey and fills the address', sol === 'GnxN3xD1sD7jC8ZmXhJjc5QXvJdq7jqk6mXqZQb5n9Wz', sol);
    const solRow = await until(() => c(`(function(){ var r=document.querySelector('#wallet-modal-onekey .wallet-row[data-network="solana"]'); return r && r.className + ' | ' + r.innerText.replace(/\\s+/g,' '); })()`), 10000);
    check('Solana row shows the address and is used', /selected/.test(solRow || '') && /Used in the app/.test(solRow || ''), solRow);
    for (const n of ['tron', 'bitcoin', 'sui', 'ton', 'aptos', 'cardano', 'cosmos', 'stellar', 'algorand']) {
      await c(`CoinmanOneKey.connectNetwork('${n}')`).catch((e) => check(`connect ${n}`, false, String(e)));
    }
    const all = await c('CoinmanOneKey.getStatus().accounts');
    check('all 10 networks have addresses', Object.keys(all).length === 10, Object.keys(all).join(','));
    check('TON address in the user-facing form (UQ…)', /^UQ[A-Za-z0-9_-]{46}$/.test(all.ton || ''), all.ton);
    check('Cardano address converted to addr1…', /^addr1[0-9a-z]{50,}$/.test(all.cardano || ''), all.cardano);
    check('OneKey was asked once per network', (await p('window.__mock.net.length')) === 10, await p('window.__mock.net.join(",")'));
    await sleep(500);
    await shot('nets-1-chooser');
    // 4. Choosing: a click on a row switches the address off and on.
    await c(`document.querySelector('#wallet-modal-onekey .wallet-row[data-network="solana"]').click()`);
    const off = await until(async () => (await c('CoinmanOneKey.getStatus().use.solana')) === false, 5000);
    check('click on the Solana row stops using it', !!off);
    await c(`document.querySelector('#wallet-modal-onekey .wallet-row[data-network="solana"]').click()`);
    check('second click uses it again', (await until(async () => (await c('CoinmanOneKey.getStatus().use.solana')) === true, 5000)) === true);
    // 5. Best Rate: Solana USDC → Starknet USDC uses both OneKey addresses.
    await c(`AppExchange.closeWalletModal()`);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: 1151111081099710, token: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }, to: { chainId: 30000000000006, token: '0x033068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb' }, amount: '10' } } }); true`);
    // No address fields: both networks use their OneKey address; the wallet button shows the sending one.
    const btn = await until(() => c(`(function(){ var b=document.querySelector('.br-wallet'); return b && /Solana/.test(b.innerText) && b.innerText.replace(/\s+/g,' '); })()`), 40000);
    check('wallet button shows the OneKey Solana address', !!btn && btn.includes(all.solana.slice(0, 6)), btn);
    check('no address fields while OneKey addresses are used', (await c(`document.querySelectorAll('.br-address').length`)) === 0);
    const recv = (await until(() => c(`(document.querySelector('.br-receiver-line')||{}).innerText || ''`), 30000)) || '';
    check('receive side names the OneKey Starknet address', /to your OneKey Starknet address/.test(recv) && recv.includes(TEST_STARKNET.slice(0, 6)), recv);
    // Open the menu: Wallet Connect + OneKey networks, the pair's networks marked.
    await c(`document.querySelector('.br-wallet').click()`);
    const menu = await until(() => c(`(function(){ var m=document.querySelector('.br-wallet-pop'); return m && { text: m.innerText.replace(/\\s+/g,' '), rows: m.querySelectorAll('.br-wallet-row').length, pair: [...m.querySelectorAll('.br-wallet-row.is-pair')].map(r=>r.innerText.split(String.fromCharCode(10))[0]) }; })()`), 5000);
    check('menu lists Wallet Connect and 11 OneKey networks', !!menu && /Wallet Connect/.test(menu.text) && /OneKey Connect/.test(menu.text) && menu.rows === 11, menu && `${menu.rows} rows`);
    check('menu marks the pair networks (Starknet, Solana)', !!menu && menu.pair.length === 2, menu && menu.pair.join(','));
    await sleep(1500); await shot('nets-2-menu');
    // Click Solana in the menu: stop using it → the Solana field comes back, button moves on.
    await c(`[...document.querySelectorAll('.br-wallet-row')].find(r=>/^Solana/.test(r.innerText)).click()`);
    const back = await until(async () => (await c('CoinmanOneKey.getStatus().use.solana')) === false && c(`[...document.querySelectorAll('.br-address')].map(x=>x.innerText.split(String.fromCharCode(10))[0]).join(',')`), 5000);
    check('menu click stops using the Solana address; its field returns', !!back && /Solana/.test(back), back);
    const hint = await c(`[...document.querySelectorAll('.br-address')].find(x=>x.innerText.startsWith('Solana')).innerText`);
    check('the field offers the OneKey address back', /Use the OneKey address/.test(hint), hint.replace(/\s+/g, ' '));
    await c(`[...document.querySelectorAll('.br-wallet-row')].find(r=>/^Solana/.test(r.innerText)).click()`);
    check('second click uses it again; field hidden', !!(await until(async () => (await c('CoinmanOneKey.getStatus().use.solana')) === true && (await c(`document.querySelectorAll('.br-address').length`)) === 0, 5000)));
    await c(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    check('Escape closes the menu', !!(await until(() => c(`!document.querySelector('.br-wallet-pop')`), 3000)));
    await shot('nets-3-bestrate');
    // 6. The OneKey window lists the networks.
    await c(`AppOneKey.open()`);
    const okBody = await until(() => c(`(function(){ var t=document.getElementById('onekey-body').innerText; return /Solana/.test(t) && /Algorand/.test(t) && t; })()`), 20000);
    check('OneKey window lists the network addresses', !!okBody);
    // 7. The page shows them.
    check('page lists the networks it gave', /Solana .*Algorand/.test(await p(`document.getElementById('networks-text').textContent`)));
    check('no script errors in the app page', errors.length === 0, errors.join(' | '));
    await c('CoinmanOneKey.disconnect()');
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
