// USDT between networks through Tether's own pools (Tenet, formerly USDT0), against the
// live contracts: the route from Ethereum to TON in "Swap here", its costs, the pool's
// limit, the memo warning, and a real delivered transfer picked up from the history.
// The wallet is a public address saved to view only: nothing can be signed.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38789;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 400) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const HOLDER = '0xF977814e90dA44bFA03b6295A0616a897441aceC'; // a public exchange wallet
const ME_TON = 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7'; // made up, nobody's
const [ETH, ARB, TRON, TON] = [
  { chainId: 1, token: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
  { chainId: 42161, token: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' },
  { chainId: 728126428, token: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' },
  { chainId: 30000000000007, token: 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs' },
];
const STORE = { 'coinman.wallets': JSON.stringify([{ id: 'w1', name: 'OneKey', address: HOLDER, chainId: 1 }]), 'coinman.activeWallet': 'w1' };
const HTML = fs.readFileSync(path.join(__dirname, 'br.html'), 'utf8').replace('<script src="/modules/', `<script>window.__COINMAN_WALLET_STORE__=${JSON.stringify(STORE)};</script><script src="/modules/`);
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/br.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
  const full = url.startsWith('/modules/') ? path.join(ROOT, 'frontend', url) : null;
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : 'text/css' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

async function open(settings, prepare = 'true') {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'tenet-' + Math.random(), backgroundThrottling: false } });
  await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
  const c = (js) => w.webContents.executeJavaScript(js);
  await until(() => c('!!window.CoinmanExchangeBestRate'));
  await c(prepare);
  // The other services are off: this test is about one.
  const disabled = ['socket', 'relay', 'across', 'kyberswap', 'velora', 'sushi', 'cow', 'debridge', 'near', 'maya', 'thorchain', 'mayan', 'jupiter', 'cetus', 'layerswap', 'avnu', 'fibrous', 'ekubo', 'swapcoffee', 'dedust', 'lifi'];
  await c(`CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', disabled, addresses: { TON: ME_TON }, ...settings })}}}); true`);
  await until(() => c(`/Updated/.test((document.querySelector('.br-results__head')||{}).innerText||'')`), 40000);
  await c(`document.querySelectorAll('.br-results details').forEach(d=>d.open=true); [...document.querySelectorAll('.br-route')].forEach(r=>{var b=[...r.querySelectorAll('button')].find(x=>x.innerText.trim()==='Details'); if(b) b.click();}); true`);
  await sleep(300);
  const seen = await c(`({ card: ([...document.querySelectorAll('.br-section')].filter(s=>/Swap here/.test((s.querySelector('.br-section__head')||{}).innerText||'')).flatMap(s=>[...s.querySelectorAll('.br-route')]).find(r=>/Tenet/.test(r.innerText))||{}).innerText||'', all: [...document.querySelectorAll('.br-route')].map(r=>r.innerText), fails: [...document.querySelectorAll('.br-more .br-muted')].map(x=>x.textContent), form: document.querySelector('.br-form').innerText, swap: [...document.querySelectorAll('.br-route')].filter(r=>/Tenet/.test(r.innerText)).flatMap(r=>[...r.querySelectorAll('button')]).filter(b=>b.innerText.trim()==='Swap').map(b=>b.disabled+' '+b.title)[0]||'' })`);
  return { w, c, ...seen };
}
const amount = (text) => Number((/([\d,.]+)\s+USDT/.exec(text) || [])[1]?.replace(/,/g, ''));

const cases = {
  async main() {
    const s = await open({ from: ETH, to: TON, amount: '500' });
    check('USDT Ethereum → TON: Tenet is under "Swap here"', !!s.card, s.card || s.fails.join(' ; '));
    check('500 USDT pays out 499.85: 0.03%', Math.abs(amount(s.card) - 499.85) < 0.001 && /Service fee 0\.03%/.test(s.card.replace(/\n/g, ' ')), amount(s.card));
    check('the delivery fee is named and paid on top', /LayerZero delivery, 0\.0000\d\d ETH: \$0\.(0[1-9]|[1-9])\d* \(paid on top\)/.test(s.card) && /Extra \$0\.\d*[1-9]/.test(s.card.replace(/\n/g, ' ')), s.card.match(/LayerZero[^\n]*/)?.[0]);
    check('the minimum is the whole payout', /Minimum received: 499\.85 USDT/.test(s.card));
    check('a view-only wallet cannot sign, and says so', /^true .*view only/.test(s.swap), s.swap);
    check('the TON field warns about exchange addresses', /Not for exchange deposits: on TON/.test(s.form));
    check('sites stay as a choice (STON.fi or Rhino.fi)', s.all.some((x) => /STON\.fi|Rhino\.fi/.test(x)), s.all.map((x) => x.slice(0, 40)).join(' # '));
    await sleep(900);
    fs.writeFileSync(path.join(__dirname, 'shots', 'tenet.png'), (await s.w.webContents.capturePage()).toPNG());
  },
  async limit() {
    const s = await open({ from: ETH, to: TON, amount: '900000000' });
    check('more than the pool holds: the limit is named', s.fails.some((x) => /Tenet.*(at most [\d,]+ USDT to TON|pool on TON is empty)/.test(x)), s.fails.find((x) => /Tenet/.test(x)));
  },
  async others() {
    const [a, t, o] = await Promise.all([open({ from: ARB, to: TON, amount: '500' }), open({ from: ETH, to: TRON, amount: '500' }), open({ from: ETH, to: { chainId: 30000000000007, token: 'ton' }, amount: '500' })]);
    const says = (s) => s.fails.find((x) => /Tenet/.test(x)) || '';
    check('Arbitrum → TON is quoted or says the pool is empty', !!a.card || /empty|at most/.test(says(a)), a.card || says(a));
    check('Ethereum → Tron is quoted or says the pool is empty', !!t.card || /empty|at most/.test(says(t)), t.card || says(t));
    const cost = Number((/LayerZero delivery, [\d.]+ ETH: \$([\d.]+)/.exec(t.card) || [])[1]);
    check('Tron: its dear delivery shows in the costs', !t.card || cost > 1, t.card.match(/LayerZero[^\n]*/)?.[0]);
    check('GRAM is not USDT: refused plainly', /moves USDT only/.test(says(o)), says(o));
  },
  // A real transfer by someone else, delivered on 31 December 2026.
  async history() {
    const tx = '0xfd2b18403ea3e311fd3cb44a3b0238dc85f45b18fa0c1ae4fa42c947297716a0';
    const side = (chainId, chainName) => ({ chainId, chainName, symbol: 'USDT', address: 'x', decimals: 6 });
    const record = { id: 'r1', createdAt: Date.now(), updatedAt: Date.now(), provider: 'tenet', providerName: 'Tenet (USDT0)', via: 'x', from: { ...side(1, 'Ethereum'), amount: '143840000' }, to: { ...side(30000000000007, 'TON'), expected: '143796848', min: '143796848' }, user: HOLDER, receiver: ME_TON, txs: [{ step: 'swap', hash: tx }], explorer: 'https://etherscan.io', statusRef: { kind: 'layerzero' }, status: 'pending' };
    const s = await open({ from: ETH, to: TON, amount: '500', lang: 'ru' }, `localStorage.setItem('coinman.exchangeHistory', ${JSON.stringify(JSON.stringify([record]))}); window.__urls=[]; window.AppBridge={invoke:function(c,a){if(c==='open_url')window.__urls.push(a.url);return Promise.resolve(null);}}; true`);
    check('a pending transfer is followed to "done"', !!(await until(() => s.c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory'))[0].status==='done'`), 20000)));
    await s.c(`[...document.querySelectorAll('.br-results__head button')].find(b=>/История/.test(b.innerText)).click(); true`);
    await until(() => s.c(`(function(){var b=[...document.querySelectorAll('.br-hist__links button')].pop(); if(!b) return false; b.click(); return true;})()`), 5000);
    check('its tracker is LayerZero Scan', (await s.c('window.__urls.pop()')) === `https://layerzeroscan.com/tx/${tx}`);
    check('RU: the pool and the warning are translated', /пулы USDT от Tether/.test(s.all.join(' ')) && /Не для депозита на биржу: в TON/.test(s.form));
  },
};

app.whenReady().then(async () => {
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  await Promise.all(Object.entries(cases).map(async ([name, run], i) => {
    await sleep(i * 400);
    try { await run(); } catch (e) { check(`${name}: no exception`, false, e.stack); }
  }));
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
