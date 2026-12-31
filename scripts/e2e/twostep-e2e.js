// A large USDT (Ethereum) → GRAM swap that no service does in one go: the two-step route
// and the smaller amount offered instead, then the whole first step with a stand-in EVM
// wallet (WalletConnect) and a stand-in OneKey, up to the form of the second step.
// Quotes, dry runs and balances are live; the wallets are public addresses and nothing is
// sent: the "sent" hashes are of other people's finished transactions.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');
const { publicWallets } = require('./ton-wallets');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38790;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  let full = null;
  if (url === '/wallet.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body><script src="/wallet-side.js"></script></body></html>'); return; }
  if (['/chooser.html', '/br.html', '/wallet-side.js'].includes(url)) full = path.join(__dirname, url);
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : full.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const HOLDER = '0xF977814e90dA44bFA03b6295A0616a897441aceC'; // a public exchange wallet
const POOL = '0x1f748c76de468e9d11bd340fa9d5cbadf315dfb0';
const E_USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const J_USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const ME_TON = 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7'; // made up, nobody's
const DELIVERED = '0xfd2b18403ea3e311fd3cb44a3b0238dc85f45b18fa0c1ae4fa42c947297716a0';
const TON = 30000000000007;
const window_ = (name, more = {}) => new BrowserWindow({ show: false, width: 1300, height: 1300, webPreferences: { partition: `two-${name}-${Date.now()}`, backgroundThrottling: false, ...more } });
const settings = (amount, more = {}) => JSON.stringify({ lang: 'en', from: { chainId: 1, token: E_USDT }, to: { chainId: TON, token: 'ton' }, amount, ...more });

async function look(amount) {
  const w = window_('look' + amount);
  await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
  const c = (js) => w.webContents.executeJavaScript(js);
  await until(() => c('!!window.CoinmanExchangeBestRate'));
  await c(`CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${settings(amount, { addresses: { TON: ME_TON } })}}}); true`);
  await until(() => c(`/Updated/.test((document.querySelector('.br-results__head')||{}).innerText||'')`), 40000);
  await until(() => c(`!/Looking for the largest/.test(document.querySelector('.br-results').innerText)`), 30000);
  await until(() => c(`!!document.querySelector('.br-two') || /In two steps:/.test(document.querySelector('.br-results').textContent)`), 25000);
  await c(`document.querySelectorAll('.br-results details').forEach(d=>d.open=true); true`);
  return { w, c, text: await c(`document.querySelector('.br-results').innerText`), card: await c(`(document.querySelector('.br-two')||{}).innerText||''`), next: await c(`(document.querySelector('.br-next')||{}).innerText||''`) };
}

async function sizes() {
  const [big, huge, small] = await Promise.all([look('50000'), sleep(15000).then(() => look('900000')), sleep(16000).then(() => look('500'))]);
  const gram = Number((/≈ ([\d,]+(\.\d+)?) GRAM/.exec(big.card) || [])[1]?.replace(/,/g, ''));
  check('50,000 USDT → GRAM: offered in two steps', gram > 30000, big.card || big.text);
  check('both steps, the total loss and the parts are shown', /49,985 USDT arrive/.test(big.card) && /inside TON with (swap\.coffee|DeDust)/.test(big.card) && /Total loss\s+\d+\.\d\d%/.test(big.card) && /In 5 parts of 9,997 USDT/.test(big.card), big.card.slice(-420));
  check('the list says no service does it in one go', /No service does this swap in one go/.test(big.text), big.text.slice(0, 300));
  const busy = /Relay may take a smaller amount, but it limits requests now/.test(big.text) || /Relay: Relay limits quotes/.test(big.text);
  check('a smaller amount with a route is offered (or Relay is said to be busy)', /A smaller amount has a route/.test(big.next) || busy, big.next || big.text.slice(0, 260));
  if (/A smaller amount/.test(big.next)) {
    const set = (/Set ([\d,]+)/.exec(big.next) || [])[1];
    await big.c(`[...document.querySelectorAll('.br-next button')].find(b=>/^Set /.test(b.innerText)).click(); true`);
    check('its button puts the amount in the form', !!(await until(() => big.c(`[...document.querySelectorAll('.br-form input')].some(i=>i.value==='${(set || '').replace(/,/g, '')}')`), 5000)), set);
  }
  check('without wallets the button says what is missing', /connect OneKey first/.test(big.card), big.card.slice(-120));
  check('900,000 USDT: over the pool, and the limit is named', !huge.card && /In two steps: (at most [\d,]+ USDT to TON|its pool on TON is empty)/.test(huge.text), (/In two steps:[^\n]*/.exec(huge.text) || [huge.text.slice(-300)])[0]);
  check('500 USDT: single routes stay first', /Swap here|On the service's site/.test(small.text) && small.text.indexOf('In two steps') !== 0, small.text.slice(0, 160));
}

async function flow() {
  const found = await publicWallets();
  check('test wallet found', !!found.coins, JSON.stringify(found));
  const cm = window_('cm'); const page = window_('page', { contextIsolation: false, sandbox: false, preload: path.join(__dirname, 'mock-onekey-preload.js') }); const wallet = window_('wallet');
  const c = (js) => cm.webContents.executeJavaScript(js); const p = (js) => page.webContents.executeJavaScript(js); const v = (js) => wallet.webContents.executeJavaScript(js);
  await Promise.all([cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`), wallet.loadURL(`http://127.0.0.1:${PORT}/wallet.html`)]);
  await until(() => c('!!window.CoinmanOneKey && !!window.CoinmanWallet && !!window.AppOneKey'));
  // The approval is not on chain, so what depends on it is answered here; the dry run in review stays live.
  await c(`(function(){ var real=window.fetch.bind(window); window.__approved=false; window.fetch=async function(i,o){ var body=o&&typeof o.body==='string'?o.body:''; if(window.__arrived&&/toncenter.*jetton\\/wallets\\?owner_address/.test(String(i))){ var r0=await real(i,o); var j=await r0.json(); (j.jetton_wallets||[]).forEach(function(w){ w.balance='49985000000'; }); return new Response(JSON.stringify(j),{status:200,headers:{'content-type':'application/json'}}); } if(window.__approved&&/dd62ed3e|c7c7f5b3/.test(body)&&/eth_(call|estimateGas)/.test(body)){ var q=JSON.parse(body); var one=function(x){ return {jsonrpc:'2.0',id:x.id,result:x.method==='eth_estimateGas'?'0x50000':'0x'+'f'.repeat(64)}; }; return new Response(JSON.stringify(Array.isArray(q)?q.map(one):one(q)),{status:200,headers:{'content-type':'application/json'}}); } return real(i,o); }; return true; })()`);
  // The EVM wallet.
  await c(`window.__add=CoinmanWallet.addWallet().then(s=>s.address,e=>'ERR '+e.message); true`);
  const uri = await until(() => c(`(function(){ var out=''; (function walk(root){ root.querySelectorAll('*').forEach(function(el){ if(out) return; if(typeof el.uri==='string'&&el.uri.indexOf('wc:')===0) out=el.uri; if(el.shadowRoot) walk(el.shadowRoot); }); })(document); return out; })()`), 40000);
  check('WalletConnect link for the EVM wallet', !!uri, (uri || '').slice(0, 20));
  await v(`startWallet(${JSON.stringify(uri)}, '${HOLDER}')`);
  check('the EVM wallet is connected', String(await c('window.__add')).toLowerCase() === HOLDER.toLowerCase(), await c('window.__add'));
  // OneKey, first with an account that has nothing.
  const st = await c('CoinmanOneKey.connect()');
  await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey/`));
  await until(() => p(`!document.getElementById('ask').hidden`));
  await p(`window.__mock.ton='0:'+'0123456789abcdef'.repeat(4); document.getElementById('ask-yes').click()`);
  await until(() => c(`CoinmanOneKey.getStatus().tonReady`), 40000);
  await c(`CoinmanOneKey.connectNetwork('ton')`);
  const mount = (amount) => c(`if(window.__br&&window.__br.unmount)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${settings(amount)}}}); true`);
  const start = () => until(() => c(`(function(){ var b=document.querySelector('.br-two button'); if(!b||b.disabled) return false; b.click(); return true; })()`), 45000);
  await mount('50000');
  check('with both wallets the two steps can start', !!(await start()), await c(`(document.querySelector('.br-two')||{}).innerText||''`));
  const poor = await until(() => c(`(function(){ var t=(document.querySelector('.br-two-panel')||{}).innerText||''; return /needs about 1 GRAM|has not sent anything/.test(t)&&t; })()`), 20000);
  check('a TON account without gas: said before the first step, which stays closed', !!poor && (await c(`[...document.querySelectorAll('.br-two-panel button')].find(b=>/Start with step 1/.test(b.innerText)).disabled`)), (poor || '').slice(-330));
  await c(`[...document.querySelectorAll('.br-two-panel button')].find(b=>/Cancel/.test(b.innerText)).click(); true`);
  // The same with an account that can.
  await p(`window.__mock.ton='${found.coins}'; true`);
  await c(`CoinmanOneKey.connectNetwork('ton')`);
  await sleep(800);
  await start();
  check('an account with gas: step 1 opens', !!(await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-two-panel button')].find(b=>/Start with step 1/.test(b.innerText)); return b&&!b.disabled; })()`), 20000)), await c(`(document.querySelector('.br-two-panel')||{}).innerText||''`));
  await sleep(900);
  fs.writeFileSync(path.join(__dirname, 'shots', 'twostep-plan.png'), (await cm.webContents.capturePage()).toPNG());
  await c(`[...document.querySelectorAll('.br-two-panel button')].find(b=>/Start with step 1/.test(b.innerText)).click(); true`);
  const panel = () => c(`(document.querySelector('.br-exec')||{}).innerText||''`);
  const review = await until(async () => { const t = await panel(); return /Approve and swap|Try again/.test(t) && t; }, 45000);
  check('step 1: built, dry-run on Ethereum, two transactions', /Step 1 of 2/.test(review || '') && /Approve and swap \(2 transactions\)/.test(review || '') && !/Simulation failed/.test(review || ''), review || (await panel()));
  // A declined approval sends nothing on.
  await v(`wallet.reject=true`);
  const press = () => c(`document.querySelectorAll('.br-exec input[type=checkbox]').forEach(i=>{ if(!i.checked) i.click(); }); setTimeout(function(){ [...document.querySelectorAll('.br-exec button')].find(b=>/Approve and swap/.test(b.innerText)).click(); }, 300); true`);
  await press();
  check('declined in the wallet: stops there', !!(await until(async () => /Cancelled in the wallet/.test(await panel()), 30000)), (await panel()).slice(-200));
  await v(`wallet.reject=false; wallet.asked=[]; wallet.hashes=['${DELIVERED}','${DELIVERED}']; true`);
  await c(`[...document.querySelectorAll('.br-exec button')].find(b=>/Try again/.test(b.innerText)).click(); true`);
  await until(async () => /Approve and swap/.test(await panel()), 45000);
  await press();
  await until(() => v(`wallet.asked.filter(x=>x.method==='eth_sendTransaction').length>=1`), 30000);
  await c(`window.__approved=true`);
  await until(() => v(`wallet.asked.filter(x=>x.method==='eth_sendTransaction').length>=2`), 60000);
  const [approve, send] = (await v(`wallet.asked.filter(x=>x.method==='eth_sendTransaction').map(x=>x.params[0])`)) || [];
  const word = (n, d) => (d || '').slice(10 + n * 64, 10 + (n + 1) * 64);
  check('the wallet is asked to approve exactly 50,000 USDT to the pool', approve?.to?.toLowerCase() === E_USDT.toLowerCase() && word(0, approve.data).endsWith(POOL.slice(2)) && BigInt('0x' + word(1, approve.data)) === 50000000000n, JSON.stringify(approve));
  const data = send?.data || '';
  check('then to send them to the OneKey account on TON (endpoint 30343), no less than 49,985', send?.to?.toLowerCase() === POOL && data.includes(found.coins.slice(2).toLowerCase()) && data.includes((30343).toString(16).padStart(64, '0')) && data.includes((49985000000).toString(16).padStart(64, '0')) && BigInt(send.value) < 10n ** 15n, JSON.stringify(send).slice(0, 160));
  // The transfer is someone else's: the USDT that "arrived" are put on the account here.
  await c(`window.__arrived=true`);
  check('step 1 is followed to the end', !!(await until(async () => /second step is offered above the routes/.test(await panel()), 60000)), (await panel()).slice(-240));
  await c(`[...document.querySelectorAll('.br-exec button')].find(b=>b.innerText.trim()==='Close').click(); true`);
  const bar = await until(() => c(`(function(){ var t=(document.querySelector('.br-next')||{}).innerText||''; return /Step 2 of 2/.test(t)&&t; })()`), 30000);
  check('the second step is offered with what is on the account', /swap USDT into GRAM/.test(bar || '') && /All: [\d,.]+ USDT/.test(bar || ''), bar);
  await sleep(900);
  fs.writeFileSync(path.join(__dirname, 'shots', 'twostep-next.png'), (await cm.webContents.capturePage()).toPNG());
  const all = Number((/All: ([\d,.]+) USDT/.exec(bar || '') || [])[1]?.replace(/,/g, ''));
  await c(`[...document.querySelectorAll('.br-next button')].find(b=>/^All/.test(b.innerText)).click(); true`);
  const form = await until(() => c(`(function(){ var f=document.querySelector('.br-form'); var a=f.querySelector('.br-side input').value; return /USDT\\s+on TON/.test(f.innerText)&&/GRAM\\s+on TON/.test(f.innerText)&&a; })()`), 15000);
  check('its button fills the form: USDT → GRAM inside TON', !!form && Math.abs(Number(form) - all) <= Math.max(0.01, all * 0.001), `${form} of ${all}`);
  const swap = await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-route')].filter(r=>/swap\\.coffee|DeDust/.test(r.innerText)).flatMap(r=>[...r.querySelectorAll('button')]).find(b=>b.innerText.trim()==='Swap'); return b && { off: b.disabled, why: b.title }; })()`), 30000);
  check('the second step can be signed in OneKey', !!swap && !swap.off, JSON.stringify(swap));
  await c(`[...document.querySelectorAll('.br-next button')].pop().click(); true`);
  check('put away: the reminder goes, for good', !!(await until(() => c(`!document.querySelector('.br-next')`), 5000)) && (await c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory')).find(r=>r.status==='done').next.closed`)) === true);
}

app.whenReady().then(async () => {
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  await Promise.all([['sizes', sizes], ['flow', flow]].map(async ([name, run]) => {
    try { await run(); } catch (e) { check(`${name}: no exception`, false, e.stack); }
  }));
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
