// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38781;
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
  if (url === '/dash-chooser.html') full = path.join(__dirname, 'dash-chooser.html');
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
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'dash-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const errors = [];
  cm.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m/i.test(m)) errors.push(m.slice(0, 200)); });
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/dash-chooser.html`);
    await until(() => c('!!window.CoinmanDash && !!window.AppExchange && !!window.AppDashCore'), 30000);
    check('Dash Core counts as set up', !!(await until(() => c('CoinmanDash.getStatus().configured'), 10000)));
    // 1. The Wallets window: a Dash Core section with the open wallet's addresses.
    await c('AppExchange.handleWalletClick()');
    const rows = await until(() => c(`(function(){ var r=[...document.querySelectorAll('#wallet-modal-dash .wallet-row')]; return r.length >= 3 && r.map(x=>x.innerText.replace(/\\s+/g,' ')); })()`), 15000);
    if (!rows) console.log('DEBUG', await c(`JSON.stringify({ html: (document.getElementById('wallet-modal-dash')||{}).innerHTML, st: CoinmanDash.getStatus(), open: document.getElementById('modal-wallet-connect').className })`), errors.join(' | '));
    check('Wallets window lists the Dash Core addresses', !!rows && rows.length === 4, rows && rows.join(' | '));
    check('the address with the most DASH comes first, with its label and balance', !!rows && /^Savings Main Xdash1.* 12\.75 DASH/.test(rows[0]), rows && rows[0]);
    const calls = await c('window.__mockDash.calls');
    check('reads receiving addresses with Dash Core\'s arguments (minconf 0, addlocked, include_empty)', calls.some((x) => x === 'listreceivedbyaddress [0,true,true] @Main'), calls.join(', '));
    await sleep(800); await shot('dash-1-wallets');
    // 2. Click picks the address for DASH.
    await c(`[...document.querySelectorAll('#wallet-modal-dash .wallet-row')][0].click()`);
    const pick = await until(() => c('CoinmanDash.getStatus().pick'), 3000);
    check('click picks the address', !!pick && pick.address === 'Xdash1111111111111111111111111111a' && pick.wallet === 'Main', JSON.stringify(pick));
    check('picked row shows "Used in the app"', !!(await until(() => c(`(function(){ var r=document.querySelector('#wallet-modal-dash .wallet-row.selected'); return r && /Used in the app/.test(r.innerText); })()`), 3000)));
    await c('AppExchange.closeWalletModal()');
    // 3. Best Rate ETH → DASH: the Dash address comes from Dash Core, no field.
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: 1, token: '0x0000000000000000000000000000000000000000' }, to: { chainId: 30000000000001, token: 'dash' }, amount: '1' } } }); true`);
    const btn = await until(() => c(`(function(){ var b=document.querySelector('.br-wallet'); return b && /Dash/.test(b.innerText) && b.title; })()`), 40000);
    check('Best Rate wallet button shows the Dash Core address', btn === 'Dash: Xdash1111111111111111111111111111a', btn);
    check('no Dash address field while a Dash Core address is picked', (await c(`document.querySelectorAll('.br-address').length`)) === 0);
    // 4. The menu has the Dash Core section, the pick marked.
    await c(`document.querySelector('.br-wallet').click()`);
    const menu = await until(() => c(`(function(){ var m=document.querySelector('.br-wallet-pop'); if(!m) return null; var on=[...m.querySelectorAll('.br-wallet-row.is-on')].map(r=>r.innerText.replace(/\\s+/g,' ')); return /Dash Core/.test(m.innerText) && on.length && on; })()`), 10000);
    check('menu lists Dash Core with the picked address marked', !!menu && menu.some((r) => /Savings/.test(r) && /12\.75 DASH/.test(r)), menu && menu.join(' | '));
    await sleep(800); await shot('dash-2-menu');
    // 5. Unpick from the menu: the Dash field returns with a hint.
    await c(`[...document.querySelectorAll('.br-wallet-row.is-on')].find(r=>/Savings/.test(r.innerText)).click()`);
    const field = await until(() => c(`(function(){ var f=[...document.querySelectorAll('.br-address')].find(x=>/Dash address/.test(x.innerText)); return f && f.innerText.replace(/\\s+/g,' '); })()`), 5000);
    check('unpicking brings the Dash field back with a hint', !!field && /pick an address of your Dash Core wallet/.test(field), field);
    check('pick cleared', (await c('CoinmanDash.getStatus().pick')) === null);
    check('no script errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
