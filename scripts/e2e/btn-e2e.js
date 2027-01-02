// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38785;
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
  if (url === '/saved-chooser.html') full = path.join(__dirname, 'saved-chooser.html');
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
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'btn-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  const geom = () => c(`(function(){ var b=document.querySelector('.br-wallet'); var r=b.getBoundingClientRect(); var n=b.querySelector('.br-wallet__net'); var a=b.querySelector('.br-wallet__addr'); var k=b.querySelector('.br-wallet__caret'); return JSON.stringify({ text: b.innerText.replace(/\\s+/g,' ').trim(), netLeft: n ? Math.round(n.getBoundingClientRect().left - r.left) : null, addrGapToCaret: a ? Math.round(k.getBoundingClientRect().left - a.getBoundingClientRect().right) : null }); })()`).then(JSON.parse);
  const store = { 'coinman.wallets': JSON.stringify([{ id: 'w1', addedAt: 1, name: 'OneKey', address: '0x000000000000000000000000000000000000dEaD', chainId: 1 }, { id: 'w2', addedAt: 2, name: 'OneKey Desktop', address: '0x1111111254EEB25477B68fb85Ed929f73A960582', chainId: 1 }]), 'coinman.activeWallet': 'w1',
    'coinman.saved-addresses': JSON.stringify({ addresses: [{ key: 'ltc', address: 'LWHyvr3h1cBi3yTd5SY93qfJDKTjDV83LN', label: '' }], use: { ltc: 'LWHyvr3h1cBi3yTd5SY93qfJDKTjDV83LN' } }) };
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/saved-chooser.html?store=` + encodeURIComponent(JSON.stringify(store)));
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'ru', from: { chainId: 1, token: '0x0000000000000000000000000000000000000000' }, to: { chainId: 1, token: '0xdAC17F958D2ee523a2206206994597C13D831ec7' }, amount: '1' } } }); true`);
    const g1 = await until(async () => { const g = await geom(); return /Ethereum/.test(g.text) && g; }, 30000) || await geom();
    check('EVM wallet: network name on the left', !!g1 && /^Ethereum (только просмотр )?0x/.test(g1.text) && g1.netLeft < 30, JSON.stringify(g1));
    check('EVM wallet: address pushed to the right, next to the caret', !!g1 && g1.addrGapToCaret >= 0 && g1.addrGapToCaret <= 12, JSON.stringify(g1));
    await sleep(1500); await shot('btn-1-evm');
    // The list: "view only" is whole, under the name, and nothing sticks out of the row.
    await c(`document.querySelector('.br-wallet').click(); true`);
    const rows = JSON.parse(await until(() => c(`(function(){ var l=[...document.querySelectorAll('.br-wallet-row')].filter(r=>r.querySelector('.br-wallet-row__note')); return l.length>1&&JSON.stringify(l.map(function(r){ var n=r.querySelector('.br-wallet-row__note'), b=n.getBoundingClientRect(), a=r.querySelector('.br-wallet-row__addr').getBoundingClientRect(), o=r.getBoundingClientRect(); return { text:n.innerText, whole:n.scrollWidth<=n.clientWidth&&b.right<=a.left&&b.bottom<=o.bottom, fits:r.scrollWidth<=r.clientWidth }; })); })()`)) || '[]');
    check('the wallet list: "view only" is seen whole', rows.length === 2 && rows.every((r) => r.text === 'только просмотр' && r.whole && r.fits), JSON.stringify(rows));
    await sleep(500); await shot('btn-3-list');
    await c(`document.querySelector('.br-wallet').click(); true`);
    await c(`window.__br.unmount ? window.__br.unmount() : (document.getElementById('br').innerHTML=''); true`);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'ru', from: { chainId: 30000000000002, token: 'ltc' }, to: { chainId: 1, token: '0x0000000000000000000000000000000000000000' }, amount: '1' } } }); true`);
    const g2 = await until(async () => { const g = await geom(); return /Litecoin/.test(g.text) && g; }, 30000);
    check('Litecoin: name left, address right', !!g2 && /^Litecoin LWHyv/.test(g2.text) && g2.netLeft < 30 && g2.addrGapToCaret >= 0 && g2.addrGapToCaret <= 12, JSON.stringify(g2));
    await sleep(1500); await shot('btn-2-ltc');
  } catch (e) { check('no exception', false, e.stack); }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
