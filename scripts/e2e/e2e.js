const { app, BrowserWindow, session } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PAGE_DIR = path.resolve(__dirname, '../../pages/onekey');
const PORT = 38777;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(step); }
  return null;
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0].split('#')[0];
  let full;
  if (url === '/coinman.html' || url === '/coinman-side.js') full = path.join(__dirname, url.slice(1));
  else full = path.join(PAGE_DIR, url.replace(/^\/onekey\/?/, '') || 'index.html');
  const file = full;
  if (!fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

app.whenReady().then(async () => {
  const seen = [];
  if (process.env.FAKE_ORIGIN) {
    session.fromPartition('persist:onekey-e2e').webRequest.onBeforeSendHeaders(
      { urls: ['wss://*.walletconnect.org/*', 'wss://*.walletconnect.com/*', 'https://*.walletconnect.org/*', 'https://*.walletconnect.com/*'] },
      (d, cb) => { seen.push(d.url.split('?')[0]); cb({ requestHeaders: { ...d.requestHeaders, Origin: process.env.FAKE_ORIGIN } }); });
  }
  const cm = new BrowserWindow({ show: false, webPreferences: { partition: 'coinman-e2e' } });
  cm.webContents.on('console-message', (e) => console.log(e.message || e));
  await cm.loadURL(`http://127.0.0.1:${PORT}/coinman.html`);
  const L = (js) => cm.webContents.executeJavaScript(js);
  const link = {
    restore: () => L('link.restore()'),
    connect: () => L('link.connect()'),
    getStatus: () => L('link.getStatus()'),
    ping: () => L('link.ping()'),
    invoke: (calls) => L(`link.invoke(${JSON.stringify(calls)})`),
    signTypedData: (td) => L(`link.signTypedData(${JSON.stringify(td)})`),
    disconnect: () => L('link.disconnect()'),
  };
  const win = new BrowserWindow({ show: false, webPreferences: {
    partition: 'persist:onekey-e2e', contextIsolation: false, sandbox: false, nodeIntegration: false,
    preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const page = (js) => win.webContents.executeJavaScript(js);
  const pageText = async () => page(`document.querySelector('main').innerText`);
  try {
    await link.restore();
    let st = await link.connect();
    check('pairing link made', st.state === 'pairing' && /^https:\/\/coinman-dev\.github\.io\/portfolio\/onekey\/#wc=/.test(st.link), st.code);
    const local = process.env.LIVE ? st.link : st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey/`);
    await win.loadURL(local);
    const code = await until(() => page(`(!document.getElementById('ask').hidden) && document.getElementById('ask-code').textContent`));
    check('page asks to connect with the same code', code === st.code, `${code} vs ${st.code}`);
    check('page removed the link from its address', !(await page('location.hash')));
    await page(`document.getElementById('ask-yes').click()`);
    st = await until(async () => { const s = await link.getStatus(); return s.state === 'connected' ? s : null; }, 40000);
    check('CoinMan connected with the Starknet account', st && st.starknet === '0x01234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234567', st && st.starknet);
    check('ping', await link.ping());
    const hash = await link.invoke([{ contractAddress: '0x4718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d', entrypoint: 'transfer', calldata: ['0x123', '0x10', '0x0'] }]);
    check('invoke through OneKey', hash === '0xfeed', hash);
    const invokeCall = (await page('window.__mock.calls')).find((c) => c.type === 'wallet_addInvokeTransaction');
    check('invoke mapped to OneKey format', invokeCall && invokeCall.params.calls[0].entry_point === 'transfer' && invokeCall.params.calls[0].contract_address.startsWith('0x4718'), JSON.stringify(invokeCall && invokeCall.params));
    await page('window.__mock.rejectNext = true');
    let rejected = '';
    try { await link.invoke([{ contractAddress: '0x1', entrypoint: 'x', calldata: [] }]); } catch (e) { rejected = e.message; }
    check('a rejection in OneKey reaches CoinMan', /rejected/i.test(rejected), rejected);
    const sig = await link.signTypedData({ domain: { name: 't', chainId: 'SN_MAIN' }, types: {}, message: {}, primaryType: 'x' });
    check('signTypedData', JSON.stringify(sig) === '["0x1","0x2"]', JSON.stringify(sig));
    await page(`window.__switchAccount('0xabc')`);
    const changed = await until(async () => (await link.getStatus()).starknet === '0x' + 'abc'.padStart(64, '0'), 30000);
    check('account switch in OneKey reaches CoinMan', !!changed, (await link.getStatus()).starknet);
    // OneKey restarted: the page loads again without the link and picks up its saved session.
    await win.loadURL(process.env.LIVE ? 'https://coinman-dev.github.io/portfolio/onekey/' : `http://127.0.0.1:${PORT}/onekey/`);
    await until(async () => /connected/.test(await pageText()), 20000);
    check('page restores its session after a reload', /CoinMan\s+connected/.test(await pageText()));
    check('ping after the reload', await link.ping());
    await link.disconnect();
    const ended = await until(async () => /CoinMan ended the connection/.test(await pageText()), 20000);
    check('disconnect reaches the page', !!ended);
    console.log('--- page text ---\n' + (await pageText()));
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('relay requests with the substituted Origin: ' + JSON.stringify([...new Set(seen)]));
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
