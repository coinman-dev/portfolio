// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38786;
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
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'nearcom-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const pairs = [
    { name: 'ETH → TON', from: "{ chainId: 1, token: '0x0000000000000000000000000000000000000000' }", to: "{ chainId: 30000000000007, token: 'ton' }", amount: '0.3', want: ['ETH', 'GRAM'] },
    { name: 'USDT (Arbitrum) → SOL', from: "{ chainId: 42161, token: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' }", to: "{ chainId: 1151111081099710, token: '11111111111111111111111111111111' }", amount: '500', want: ['USDT', 'SOL'] },
  ];
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__opened = []; window.AppBridge = { invoke: function (cmd, a) { if (cmd === 'open_url') window.__opened.push(a.url); } }; true`);
    const urls = [];
    for (const p of pairs) {
      await c(`if (window.__br && window.__br.unmount) window.__br.unmount(); document.getElementById('br').innerHTML=''; true`);
      await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: ${p.from}, to: ${p.to}, amount: '${p.amount}', addresses: { TON: 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7', SVM: 'So11111111111111111111111111111111111111112' } } } }); true`);
      const clicked = await until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/NEAR Intents/.test(x.innerText)); if(!r) return false; var b=[...r.querySelectorAll('button')].find(x=>/near\.com/.test(x.innerText)); if(!b) return 'no-button:' + r.innerText.slice(0,200); b.click(); return true; })()`), 90000, 1000);
      const url = await until(() => c(`window.__opened[window.__opened.length-1]`), 3000);
      await c(`window.__opened = []; true`);
      check(`${p.name}: NEAR Intents card opens near.com with the pair`, clicked === true && /^https:\/\/near\.com\/login\?redirect=%2Fswap%3Ffrom%3D/.test(url || ''), `${clicked} ${url}`);
      urls.push({ p, url });
    }
    // near.com itself (signed out): the sign-in page keeps the swap link with its pair.
    for (const { p, url } of urls) {
      if (!url) continue;
      const w = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'nearcom-site-' + Date.now() } });
      await w.loadURL(url).catch(() => undefined);
      await until(async () => /Sign in/i.test(await w.webContents.executeJavaScript(`document.body ? document.body.innerText : ''`)), 40000, 1000);
      await sleep(4000);
      const loc = await w.webContents.executeJavaScript(`location.href`);
      const redirect = new URL(loc).searchParams.get('redirect') || '';
      const q = new URL('https://x' + redirect).searchParams;
      check(`near.com sign-in keeps ${p.want.join(' → ')} for after the sign-in`, /^\/swap\?/.test(redirect) && q.get('from').startsWith(p.want[0] + ':') && q.get('to').startsWith(p.want[1] + ':'), loc);
      w.destroy();
    }
  } catch (e) { check('no exception', false, e.stack); }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
