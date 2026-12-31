// Full check with the real CoinMan build: its window is driven over WebView2's DevTools port,
// the CoinMan page runs here with a stand-in for OneKey's Starknet provider.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

const EXE = path.resolve(__dirname, 'app/coinman-portfolio.exe');
const PAGE_DIR = path.resolve(__dirname, '../../pages/onekey');
const PORT = 38778;
const CDP = 9333;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0].split('#')[0];
  const full = path.join(PAGE_DIR, url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

let child = null;
function startApp() {
  child = spawn(EXE, ['--debug'], {
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}` },
    stdio: 'ignore', detached: false,
  });
}
function stopApp() {
  try { execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' }); } catch (e) { /* gone */ }
}

async function connectCdp() {
  const target = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
    return list.find((t) => t.type === 'page' && /tauri\.localhost/.test(t.url));
  }, 40000);
  if (!target) throw new Error('CoinMan window not reachable over DevTools');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
  const evaluate = (expression) => new Promise((resolve, reject) => {
    const n = ++id;
    waiting.set(n, (d) => d.result && d.result.exceptionDetails ? reject(new Error(JSON.stringify(d.result.exceptionDetails).slice(0, 300))) : resolve(d.result && d.result.result && d.result.result.value));
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  const shot = (name) => new Promise((resolve) => {
    const n = ++id;
    waiting.set(n, (d) => { fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), Buffer.from(d.result.data, 'base64')); resolve(); });
    ws.send(JSON.stringify({ id: n, method: 'Page.captureScreenshot', params: { format: 'png' } }));
  });
  return { evaluate, shot, close: () => ws.close() };
}

app.whenReady().then(async () => {
  const page = new BrowserWindow({ show: false, webPreferences: {
    partition: 'persist:onekey-app-e2e', contextIsolation: false, sandbox: false,
    preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const pjs = (js) => page.webContents.executeJavaScript(js);
  try {
    startApp();
    let cm = await connectCdp();
    await until(() => cm.evaluate(`!!window.AppOneKey && document.readyState === 'complete'`), 30000);
    check('menu has the OneKey item', await cm.evaluate(`!!document.getElementById('menu-exchange-onekey')`));
    await sleep(1500); await cm.evaluate(`closeModal('modal-create-portfolio')`);
    await cm.evaluate(`AppOneKey.open()`);
    const idle = await until(() => cm.evaluate(`(document.getElementById('onekey-body').innerText.includes('CONNECT')) && document.getElementById('onekey-body').innerText`), 60000);
    check('window offers CONNECT', !!idle);
    await cm.shot('1-idle');
    await cm.evaluate(`AppOneKey.connect()`);
    const pairing = await until(() => cm.evaluate(`(function(){var i=document.querySelector('#onekey-body input'); var c=document.querySelector('#onekey-body .onekey-code'); return i && c ? {link:i.value, code:c.textContent} : null;})()`), 30000);
    check('window shows the link and the code', !!pairing && /^https:\/\/coinman-dev\.github\.io\/portfolio\/onekey\/#wc=/.test(pairing.link), pairing && pairing.code);
    await sleep(500); await cm.shot('2-pairing');
    await page.loadURL(process.env.LIVE ? pairing.link : pairing.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey/`));
    const code = await until(() => pjs(`(!document.getElementById('ask').hidden) && document.getElementById('ask-code').textContent`));
    check('page shows the same code', code === pairing.code, `${code}`);
    await pjs(`document.getElementById('ask-yes').click()`);
    const connected = await until(() => cm.evaluate(`(function(){var t=document.getElementById('onekey-body').innerText; return /answers/.test(t) && t;})()`), 40000);
    check('CoinMan window: connected, the page answers', !!connected, connected && connected.replace(/\s+/g, ' ').slice(0, 160));
    await sleep(500); await cm.shot('3-connected');
    check('menu mark ✓', (await cm.evaluate(`document.getElementById('menu-onekey-status').innerText`)) === '✓');
    await cm.evaluate(`AppOneKey.close()`);
    await sleep(1500); // let data/wallets.json be written
    cm.close();
    stopApp();
    await sleep(2000);
    const store = JSON.parse(fs.readFileSync(path.resolve(path.dirname(EXE), 'data/wallets.json'), 'utf8'));
    check('session saved in data/wallets.json', Object.keys(store).some((k) => k.startsWith('wc:onekey:')) && !!store['coinman.onekey'], store['coinman.onekey']);
    // Restart CoinMan: the mark comes from the saved account, the session from data/wallets.json.
    startApp();
    cm = await connectCdp();
    await until(() => cm.evaluate(`!!window.AppOneKey && document.readyState === 'complete'`), 30000);
    const mark = await until(() => cm.evaluate(`document.getElementById('menu-onekey-status').innerText`), 20000);
    check('after a restart the menu shows the saved account (before the bundle loads)', mark === '◉' || mark === '✓', mark);
    await cm.evaluate(`AppOneKey.open()`);
    const again = await until(() => cm.evaluate(`(function(){var t=document.getElementById('onekey-body').innerText; return /answers/.test(t) && t;})()`), 60000);
    check('after a restart: connected again without a new link, the page answers', !!again);
    await cm.evaluate(`AppOneKey.forget()`);
    const ended = await until(async () => /CoinMan ended the connection/.test(await pjs(`document.querySelector('main').innerText`)), 30000);
    check('DISCONNECT reaches the page', !!ended);
    check('menu mark cleared', (await cm.evaluate(`document.getElementById('menu-onekey-status').innerText`)) === '');
    cm.close();
  } catch (e) {
    check('no exception', false, e.stack);
  }
  stopApp();
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
