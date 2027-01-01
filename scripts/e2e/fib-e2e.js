// Best Rate → Fibrous swap (and the Ekubo quote) on Starknet signed through the OneKey link, with a stand-in
// OneKey whose account is a random public Starknet account (not the user's).
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');
const { publicStarknetAccount } = require('./starknet-account');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38782;
const STRK = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const USDC = '0x033068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb';
const SN = 30000000000006;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const rpc = async (method, params) => (await (await fetch('https://starknet-rpc.publicnode.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;

http.createServer((req, res) => {
  const url = req.url.split('?')[0].split('#')[0];
  let full = null;
  if (url === '/br.html') full = path.join(__dirname, 'br.html');
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1400, height: 1100, webPreferences: { partition: 'br-e2e-' + Date.now() } });
  const page = new BrowserWindow({ show: false, webPreferences: { partition: 'br-e2e-page-' + Date.now(), contextIsolation: false, sandbox: false, preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const p = (js) => page.webContents.executeJavaScript(js);
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  try {
    const account = await publicStarknetAccount(rpc);
    check('found a public test account', !!account, account);

    await cm.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanOneKey && !!window.CoinmanExchangeBestRate'), 30000);
    const st = await c('CoinmanOneKey.connect()');
    await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey/`));
    await until(() => p(`!document.getElementById('ask').hidden`));
    await p(`window.__mock.account = '${account}'`);
    await p(`document.getElementById('ask-yes').click()`);
    const connected = await until(async () => { const s = await c('CoinmanOneKey.getStatus()'); return s.state === 'connected' && s.starknet; }, 40000);
    check('OneKey link connected with the test account', connected === account, connected);

    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: ${SN}, token: '${STRK}' }, to: { chainId: ${SN}, token: '${USDC}' }, amount: '0.5' } }, onSettingsChange: (s) => { window.__saved = s; } }); true`);
    const btn = await until(() => c(`(function(){ var b=document.querySelector('.br-wallet'); return b && /Starknet/.test(b.innerText) && b.title; })()`), 30000);
    check('wallet button shows the OneKey Starknet account', btn === 'Starknet: ' + account, btn);
    check('no Starknet address field while OneKey is used', (await c(`document.querySelectorAll('.br-address').length`)) === 0);
    const bal = await until(() => c(`(function(){ var t=document.querySelector('.br-side__row'); return t && /Balance/.test(t.innerText) && t.innerText; })()`), 30000);
    check('balance shown for the account', !!bal, bal && bal.replace(/\s+/g, ' '));
    check('Max offered for STRK (keeps 1 STRK)', await c(`!!document.querySelector('.br-max')`));
    const swapBtn = await until(() => c(`(function(){ var s=[...document.querySelectorAll('.br-section')].find(x=>/Swap here/.test(x.querySelector('.br-section__head')?.innerText||'')); if(!s) return null; var b=[...s.querySelectorAll('.br-route')].find(r=>/· Fibrous/.test(r.innerText)); if(!b) return null; var btn=[...b.querySelectorAll('button')].find(x=>x.innerText.trim()==='Swap'); return btn ? {disabled: btn.disabled, title: btn.title} : null; })()`), 60000, 500);
    check('Fibrous route is in "Swap here" with an enabled Swap', !!swapBtn && !swapBtn.disabled, JSON.stringify(swapBtn));
    const fibFee = await c(`(function(){ var b=[...document.querySelectorAll('.br-route')].find(r=>/· Fibrous/.test(r.innerText)); var m=b && b.innerText.match(/Service fee\\s*([\\d.]+%)/); return m ? m[1] : null; })()`);
    check('Fibrous route shows its 0.15% router fee', fibFee === '0.15%', fibFee);
    const ekubo = await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-route')].find(r=>/· Ekubo/.test(r.innerText)); if(!b) return null; var m=b.innerText.match(/Service fee\\s*([\\d.]+%)/); var a=[...b.querySelectorAll('a,button')].map(x=>x.innerText.trim()).join(','); return (m ? m[1] : '?') + ' | ' + a; })()`), 30000, 500);
    check('Ekubo route quoted with no service fee, opens its site', !!ekubo && /^0%/.test(ekubo) && /ekubo/i.test(ekubo), ekubo);
    await shot('fib-1-form');
    await c(`(function(){ var s=[...document.querySelectorAll('.br-section')].find(x=>/Swap here/.test(x.querySelector('.br-section__head')?.innerText||'')); var b=[...s.querySelectorAll('.br-route')].find(r=>/· Fibrous/.test(r.innerText)); [...b.querySelectorAll('button')].find(x=>x.innerText.trim()==='Swap').click(); })()`);
    const review = await until(() => c(`(function(){ var m=document.querySelector('.br-exec'); return m && /Swap in OneKey/.test(m.innerText) && !/Building/.test(m.innerText) && m.innerText; })()`), 60000, 500);
    check('panel reviewed the swap', !!review);
    check('simulation from the account shows the amount received', /Simulated from your account: you receive [\d.,]+ USDC/.test(review || ''), (review || '').match(/Simulat[^\n]*/)?.[0]);
    check("contract shown as Fibrous' router", /Fibrous' router/.test(review || ''));
    await shot('fib-2-review');
    const ack = await c(`(function(){ var b=document.querySelector('.br-exec input[type=checkbox]'); if(!b) return false; b.click(); return true; })()`);
    if (ack) check('small amount: the loss checkbox had to be ticked first', true);
    await sleep(300);
    // Another account chosen in OneKey after the swap was checked: it must not sign this one.
    const press = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-exec button')].find(x=>x.innerText.trim()==='${label}'); if(!b||b.disabled) return false; b.click(); return true; })()`);
    const OTHER = '0x0' + '123456789abcdef'.repeat(4) + '123';
    await p(`window.__switchAccount('${OTHER}'); true`);
    await until(async () => (await c('CoinmanOneKey.getStatus().starknet')) === OTHER, 30000);
    await press('Swap in OneKey');
    const other = await until(() => c(`(function(){ var m=document.querySelector('.br-exec'); return m && /another account now/.test(m.innerText) && m.innerText; })()`), 15000);
    check('OneKey switched to another account: not asked to sign', !!other && (await p(`window.__mock.calls.filter(x=>x.type==='wallet_addInvokeTransaction').length`)) === 0);
    await p(`window.__switchAccount('${account}'); true`);
    await until(async () => (await c('CoinmanOneKey.getStatus().starknet')) === account, 30000);
    await press('Try again');
    await until(() => c(`[...document.querySelectorAll('.br-exec button')].some(x=>x.innerText.trim()==='Swap in OneKey')`), 60000);
    if (ack) check('after a new quote the loss is agreed to anew', await c(`(function(){ var b=document.querySelector('.br-exec input[type=checkbox]'); var off=!!b && !b.checked && [...document.querySelectorAll('.br-exec button')].find(x=>x.innerText.trim()==='Swap in OneKey').disabled; if(b && !b.checked) b.click(); return off; })()`));
    await sleep(300);
    await press('Swap in OneKey');
    const pending = await until(() => c(`(function(){ var m=document.querySelector('.br-exec'); return m && /Waiting for Starknet/.test(m.innerText); })()`), 60000);
    check('OneKey got the request; the panel waits for the block', !!pending);
    const calls = await p(`JSON.stringify(window.__mock.calls.filter(x=>x.type==='wallet_addInvokeTransaction').map(x=>x.params))`);
    const sent = JSON.parse(calls)[0];
    check('OneKey was asked for approve + swap on the Fibrous router', !!sent && sent.calls.length === 2 && sent.calls[0].entry_point === 'approve' && sent.calls[1].entry_point === 'swap' && /f6f4cf62e3c010e0ac2451cc7807b5eec19a40b0faacd00cca3914280fdf5a$/.test(sent.calls[1].contract_address), sent && sent.calls.map((x) => x.entry_point).join('+'));
    check('CoinMan brought OneKey forward', (await c('window.__opened')) >= 1);
    const hist = await c(`localStorage.getItem('coinman.exchangeHistory')`);
    const rec = JSON.parse(hist || '[]')[0];
    check('history has the swap as pending with its hash', !!rec && rec.status === 'pending' && rec.txs[0].hash === '0xfeed' && rec.provider === 'fibrous', rec && `${rec.status} ${rec.txs[0].hash}`);
    await shot('br-3-pending');
    await c('CoinmanOneKey.disconnect()');
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
