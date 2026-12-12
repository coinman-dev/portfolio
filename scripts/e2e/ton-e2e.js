// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38782;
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
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'ton-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const errors = [];
  cm.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m/i.test(m)) errors.push(m.slice(0, 200)); });
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  const routes = () => c(`JSON.stringify([...document.querySelectorAll('.br-route')].map(r=>r.innerText.replace(/[\\n\\r]+/g,' | ')))`).then(JSON.parse);
  const failures = () => c(`(function(){ var d=[...document.querySelectorAll('details, .br-failures')].map(x=>x.innerText).join(' ## '); return d; })()`);
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    // 1. Ethereum ETH → TON, with a typed TON address (the zero account: nobody's).
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: 1, token: '0x0000000000000000000000000000000000000000' }, to: { chainId: 30000000000007, token: 'ton' }, amount: '0.3', addresses: { TON: 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7' } } } }); true`);
    const picked = await until(() => c(`(function(){ var t=document.querySelectorAll('.br-pick')[1]; return t && /TON/.test(t.innerText) && t.innerText.replace(/\\s+/g,' '); })()`), 40000);
    check('TON is a network in Best Rate (receive TON on TON)', !!picked, picked);
    const field = await c(`(function(){ var f=[...document.querySelectorAll('.br-address')].find(x=>/TON address/.test(x.innerText)); return f && f.querySelector('input').value; })()`);
    check('TON address field takes the typed address', field === 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7', field);
    const r1 = await until(async () => { const r = await routes(); return r.some((x) => /NEAR Intents/.test(x)) && (await c(`!/Asking/.test(document.querySelector('.br-results__head')?.innerText||'')`)) && r; }, 90000, 1000);
    check('ETH → TON quoted by NEAR Intents', !!r1, r1 && r1.map((x) => x.split(' | ').slice(0, 4).join(' ')).join(' ### '));
    await sleep(800); await shot('ton-1-eth-to-ton');
    await c(`document.querySelectorAll('details').forEach(d=>d.open=true); true`); await sleep(500);
    const f1 = await failures();
    check('Relay quotes ETH → TON (as a route or over the fee limit)', (r1 || []).some((x) => /Relay/.test(x)) || /Relay via Relay: [\d.]+ TON/.test(f1), (f1.match(/Relay[^#]{0,60}/) || [''])[0]);
    console.log('FAILS1', f1.replace(/\s+/g,' ').slice(0,3000));
    check('services without TON say "not supported"', !/Invalid|chain id|unknown chain/i.test(f1 || ''), (f1 || '').replace(/\s+/g, ' ').slice(0, 600));
    // 2. Bad checksum is refused as an address.
    await c(`(function(){ var i=[...document.querySelectorAll('.br-address')].find(x=>/TON address/.test(x.innerText)).querySelector('input'); var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i, 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJKA'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    check('a TON address with a wrong checksum is flagged', !!(await until(() => c(`/Not a valid TON address/.test(document.querySelector('.br-form').innerText)`), 5000)));
    // 3. TON → USDT on Ethereum.
    await c(`window.__br.unmount ? window.__br.unmount() : (document.getElementById('br').innerHTML=''); true`);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: 30000000000007, token: 'ton' }, to: { chainId: 1, token: '0xdAC17F958D2ee523a2206206994597C13D831ec7' }, amount: '100', addresses: { TON: 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7' } } } }); true`);
    const r2 = await until(async () => { const r = await routes(); return r.filter((x) => /Relay|NEAR|Layerswap/.test(x)).length >= 2 && (await c(`!/Asking/.test(document.querySelector('.br-results__head')?.innerText||'')`)) && r; }, 90000, 1000);
    check('TON → USDT (Ethereum) quoted by at least two services', !!r2, r2 && r2.map((x) => x.split(' | ').slice(0, 4).join(' ')).join(' ### '));
    await c(`document.querySelectorAll('details').forEach(d=>d.open=true); true`); await sleep(500);
    console.log('FAILS2', (await failures()).replace(/\s+/g,' ').slice(0,3000));
    const usd = await c(`(document.querySelector('.br-form')||{}).innerText || ''`);
    check('TON is priced (input shown in USD)', /\$\d/.test(usd), (usd.match(/\$[\d,.]+/) || [''])[0]);
    await sleep(800); await shot('ton-2-ton-to-usdt');
    check('no script errors', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
