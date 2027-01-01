// Swaps within Tron (SunSwap) signed in OneKey: the real CoinMan page with a stand-in
// OneKey, which records what it is asked to sign. Quotes, balances, permissions and dry
// runs are live, on public wallets; the network takes nothing: what would be sent is
// caught and read. Then the answers are tampered with.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38803;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
// The page as published on 31 December 2026: it signs TON, not Tron.
const previous = execFileSync('git', ['show', '46b6b65:pages/onekey/onekey.js'], { cwd: ROOT, maxBuffer: 1 << 24 });
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  let full = null;
  if (url === '/onekey-prev/onekey.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(previous); return; }
  if (url === '/chooser.html') full = path.join(__dirname, 'chooser.html');
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey(-prev)?\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : full.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const TRON = 728126428;
const TRX = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const RICH = 'TWd4WrZ9wn84f5x1hZhL4DHvk738ns5jwb'; // a public exchange wallet, for its TRX
const OTHER = 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE';
const HEX = { usdt: '41a614f803b6fd780986a42c78ec9c7f77e6ded13c', router: '', permit2: '' };

/* ---------- Tron addresses, read by the test on its own ---------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const toHex = (a) => { let n = 0n; for (const c of a) n = n * 58n + BigInt(B58.indexOf(c)); return n.toString(16).padStart(50, '0').slice(0, 42); };
const toBase58 = (h) => { const b = Buffer.from(h, 'hex'); const full = Buffer.concat([b, sha(sha(b)).subarray(0, 4)]); let n = BigInt('0x' + full.toString('hex')); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } return s; };
HEX.router = toHex('TQqgNg13s2DjvXhW1ky4v6TsR8wZGvb7Y4');
HEX.permit2 = toHex('TTJxU3P8rHycAyFY4kVtGNfmnMH4ezcuM9');
const grid = async (p, body) => {
  for (let i = 0; i < 6; i++) {
    const r = await fetch('https://api.trongrid.io' + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (r.ok) return r.json();
    await sleep(1200 * (i + 1));
  }
  throw new Error('TronGrid does not answer');
};
/** A wallet that sells USDT through the router with permissions that stand. */
async function seller() {
  const word = (h) => h.slice(-40).padStart(64, '0');
  const read = async (owner, to, data) => String((await grid('/wallet/triggerconstantcontract', { owner_address: owner, contract_address: to, data })).constant_result?.[0] ?? '');
  const list = await grid('/v1/accounts/TQqgNg13s2DjvXhW1ky4v6TsR8wZGvb7Y4/transactions?only_to=true&limit=100&only_confirmed=true');
  const owners = [toHex('TK2nJVdoyfBL2Htee1NLsiAU2QnuZzCBAQ'), ...(list.data || []).map((t) => t.raw_data.contract[0].parameter.value).filter((v) => String(v.data || '').startsWith('3593564c') && !v.call_value).map((v) => v.owner_address)];
  for (const owner of [...new Set(owners)].slice(0, 14)) {
    const [token, inner, held] = [await read(owner, HEX.usdt, 'dd62ed3e' + word(owner) + word(HEX.permit2)), await read(owner, HEX.permit2, '927da105' + word(owner) + word(HEX.usdt) + word(HEX.router)), await read(owner, HEX.usdt, '70a08231' + word(owner))];
    const min = 20000000n;
    if (BigInt('0x' + (token.slice(0, 64) || '0')) >= min && BigInt('0x' + (inner.slice(0, 64) || '0')) >= min && BigInt('0x' + (inner.slice(64, 128) || '0')) > BigInt(Math.floor(Date.now() / 1000) + 3600) && BigInt('0x' + (held || '0')) >= min) return toBase58(owner);
  }
  return null;
}

// In CoinMan's window: what would be sent is kept, its receipt is a success; permissions
// can be hidden until two transactions are "sent"; quotes can be changed.
const STUB = `(function(){ var real=window.fetch.bind(window); window.__sent=[]; window.__hide=false; window.__quote=null; window.__trx=null; window.__quotes=0;
  var json=function(o){return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(u.indexOf('/wallet/broadcasthex')>=0){ window.__sent.push(JSON.parse(o.body).transaction); if(window.__lost){ window.__lost--; return new Response('bad gateway',{status:502}); } return json(window.__sent.length>1&&window.__sent[window.__sent.length-2]===window.__sent[window.__sent.length-1]?{code:'DUP_TRANSACTION_ERROR'}:{result:true}); }
    if(window.__energy&&u.indexOf('/wallet/getaccountresource')>=0) return json(window.__energy<0?{}:{EnergyLimit:window.__energy,EnergyUsed:0,freeNetLimit:600,freeNetUsed:0,NetLimit:5000,NetUsed:0});
    if(u.indexOf('/wallet/gettransactioninfobyid')>=0) return json({id:JSON.parse(o.body).value,receipt:{result:window.__receipt||'SUCCESS'}});
    if(window.__hide&&window.__sent.length<window.__hide&&u.indexOf('/wallet/triggerconstantcontract')>=0){ var d=JSON.parse(o.body).data; if(d.indexOf('dd62ed3e')===0) return json({result:{result:true},constant_result:['0'.repeat(64)],transaction:{ret:[{}]}}); if(d.indexOf('927da105')===0) return json({result:{result:true},constant_result:['0'.repeat(192)],transaction:{ret:[{}]}}); }
    var r=await real(i,o);
    if(window.__trx!==null&&u.indexOf('/wallet/getaccount')>=0&&u.indexOf('resource')<0){ var a=await r.json(); a.balance=window.__trx; return json(a); }
    if(u.indexOf('open.sun.io')>=0){ window.__quotes++; if(window.__quote){ var b=await r.json(); b.data.forEach(window.__quote); return json(b); } }
    return r; }; return true; })()`;

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1150, webPreferences: { partition: 'trs-cm-' + Date.now(), backgroundThrottling: false } });
  const page = new BrowserWindow({ show: false, webPreferences: { partition: 'trs-page-' + Date.now(), contextIsolation: false, sandbox: false, backgroundThrottling: false, preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const p = (js) => page.webContents.executeJavaScript(js);
  const mount = (from, to, amount, lang = 'en') => c(`if(window.__br&&window.__br.unmount)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:{lang:'${lang}',from:{chainId:${TRON},token:'${from}'},to:{chainId:${TRON},token:'${to}'},amount:'${amount}'}}}); true`);
  const swapButton = (click) => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/SunSwap (via|через)/.test(x.innerText)&&x.querySelector('.br-btn--primary')); if(!r) return null; var b=r.querySelector('.br-btn--primary'); ${click ? 'b.click();' : ''} return { disabled: b.disabled, title: b.title, text: r.innerText }; })()`);
  const panel = () => c(`(document.querySelector('.br-tron')||{}).innerText||''`);
  const button = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-tron button')].find(x=>x.innerText.trim()==='${label}'); if(!b||b.disabled) return false; b.click(); return true; })()`);
  const has = (label) => c(`[...document.querySelectorAll('.br-tron button')].some(x=>x.innerText.trim()==='${label}'&&!x.disabled)`);
  const openPanel = async () => {
    const b = await until(async () => { const x = await swapButton(); return x && !x.disabled && x; }, 45000);
    if (!b) return `not enabled: ${JSON.stringify(await swapButton())}`;
    await swapButton(true);
    await until(async () => (await has('Swap in OneKey')) || (await has('Try again')), 60000);
    return panel();
  };
  // A hidden window paints late: the first picture only wakes it.
  const shot = async (name) => { await cm.webContents.capturePage(); await sleep(900); fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG()); };
  const signed = () => p(`window.__mock.tronSigned || []`);
  const use = async (account) => { await p(`window.__mock.tron='${account}'; true`); await c(`CoinmanOneKey.connectNetwork('tron')`); };
  /** What a caught transaction is: its parts, by the test's own reading. */
  const read = (hex) => {
    const b = Buffer.from(hex, 'hex'); let i = 0;
    const varint = () => { let n = 0n, s = 0n; for (;;) { const x = b[i++]; n |= BigInt(x & 127) << s; if (!(x & 128)) return n; s += 7n; } };
    const part = () => { const tag = Number(varint()); const n = Number(varint()); const v = b.subarray(i, i + n); i += n; return { field: tag >> 3, v }; };
    const raw = part(), sig = part();
    return { id: sha(raw.v).toString('hex'), raw: raw.v.toString('hex'), signature: sig.v.toString('hex'), rest: b.length - i };
  };
  try {
    fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
    const [wallet] = await Promise.all([seller(), cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`)]);
    check('a public wallet with standing permissions found', !!wallet, wallet);
    await until(() => c('!!window.CoinmanOneKey && !!window.AppOneKey'));
    await c(STUB);
    // 1. The page as it is published today: the route is there, signing asks to reload the tab.
    const st = await c('CoinmanOneKey.connect()');
    await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey-prev/`));
    await until(() => p(`!document.getElementById('ask').hidden`));
    await p(`window.__mock.tron='${RICH}'; document.getElementById('ask-yes').click()`);
    await until(() => c(`CoinmanOneKey.getStatus().networksReady`), 40000);
    await c(`CoinmanOneKey.connectNetwork('tron')`);
    await mount(TRX, USDT, '10000');
    const old = await until(() => swapButton(), 45000);
    check('the card: no service fee, the network fee in cents', /0%\*/.test(old?.text || '') && /Gas \$0\.\d\d/.test(old?.text || ''), (/Gas[^\n]*/.exec(old?.text || '') || [])[0]);
    check('page not updated yet: Swap is off and says to reload the tab', old?.disabled && /reload the CoinMan tab/.test(old.title), JSON.stringify(old));
    // 2. The new page takes over the same connection.
    await page.loadURL(`http://127.0.0.1:${PORT}/onekey/`);
    await p(`window.__mock.tron='${RICH}'; window.__mock.connected=true; true`);
    check('the new page adds Tron signing to the existing connection', !!(await until(() => c(`CoinmanOneKey.getStatus().tronReady`), 40000)));
    check('"Max" and the balance are read from Tron', !!(await until(() => c(`/Max|Balance/.test(document.querySelector('.br-form').innerText)`), 20000)), await c(`(document.querySelector('.br-form').innerText.match(/.*(Max|Balance).*/)||[])[0]`));

    // 3. TRX → USDT: one signature.
    let t = await openPanel();
    await shot('tronsign-trx');
    const sim = /Simulated from your account: you receive ([\d.,]+) USDT/.exec(t);
    check('TRX → USDT: dry run on the live network shows what arrives', !!sim && Number(sim[1].replace(/,/g, '')) > 1000, t.slice(t.indexOf('Network fee')));
    await p(`window.__mock.rejectNext=true`);
    await button('Swap in OneKey');
    check('declined in OneKey: nothing sent, said so', !!(await until(async () => /Cancelled in OneKey\. The swap was not sent/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0, await panel().then((x) => x.slice(-120)));
    await until(() => has('Try again')); await button('Try again');
    await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
    check('confirmed: followed to "Done"', !!(await until(async () => /Done — the swap went through/.test(await panel()), 30000)), (await panel()).slice(-160));
    let tx = (await signed()).pop();
    let sent = read((await c('window.__sent')).pop());
    const v = tx.raw_data.contract[0].parameter.value;
    check('OneKey got one call of the router with the TRX in it, from this account', v.contract_address === HEX.router && v.call_value === 10000e6 && v.owner_address === toHex(RICH) && v.data.startsWith('3593564c') && tx.raw_data.contract.length === 1, JSON.stringify({ ...v, data: v.data.slice(0, 20) }));
    check('sent are exactly the bytes shown to OneKey, with its signature', sent.raw === tx.raw_data_hex && sent.id === tx.txID && sent.signature === 'ab'.repeat(64) + '1b' && sent.rest === 0, sent.id);
    check('the transaction lives minutes, not a day', tx.raw_data.expiration > Date.now() + 60000 && tx.raw_data.expiration < Date.now() + 420000);
    const rec = await c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory'))[0]`);
    check('history: completed, with the transaction', rec.status === 'done' && rec.txs[0].hash === tx.txID && rec.statusRef.kind === 'tron', JSON.stringify(rec.txs));
    await button('Close');
    await c(`window.__sent=[]; window.__lost=1; true`);
    await mount(TRX, USDT, '10000'); await openPanel(); await button('Swap in OneKey');
    check('the network took it but the answer was lost: followed, not a failure', !!(await until(async () => /Done — the swap went through/.test(await panel()), 30000)) && (await c('window.__sent.length')) === 2, (await panel()).slice(-160));
    await c(`window.__lost=0; window.__sent=[]; true`);
    await button('Close');

    // 4. Another receiver: the router pays only the signer, so the swap is off.
    await c(`document.querySelector('.br-receiver-toggle input').click(); true`);
    await until(() => c(`(function(){ var i=document.querySelector('.br-side .br-address input'); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${OTHER}'); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`));
    const other = await until(async () => { const x = await swapButton(); return x && x.disabled && /paid to the same account/.test(x.title) && x; }, 20000);
    check('another receiver: Swap is off and says why', !!other, other?.title);

    // 5. Tampered quotes: nothing to sign.
    const before = (await signed()).length;
    const tampered = async (name, js, want) => {
      await c(`window.__quote=${js}; true`);
      await mount(TRX, USDT, '10000');
      const first = await until(async () => (await swapButton()) || (/SunSwap: /.test(await c(`document.querySelector('.br-results').textContent`)) && 'none'), 45000);
      const x = first === 'none' ? await c(`(document.querySelector('.br-results').textContent.match(/SunSwap: [^:]{0,40}/)||[])[0]`) : await openPanel();
      check(name, want.test(x) && !(await has('Swap in OneKey')), String(x).slice(-200));
      await button('Cancel');
      await c(`window.__quote=null; true`);
    };
    await tampered('a quote twice too good: the dry run refuses it', `function(r){ r.amountOutRaw=String(BigInt(r.amountOutRaw)*2n); }`, /Simulation failed — nothing will be sent: less than the minimum/);
    await tampered('a route to another token is not taken', `function(r){ r.tokens[r.tokens.length-1]='${OTHER}'; }`, /no route/);
    await tampered('a route for another amount is not taken', `function(r){ r.amountInRaw='1'; }`, /no route/);
    check('none of them reached OneKey', (await signed()).length === before);

    // 6. USDT → TRX: two permissions for exactly the amount, then the swap.
    if (wallet) {
      await use(wallet);
      await c(`window.__sent=[]; window.__hide=2; true`);
      await mount(USDT, TRX, '10');
      t = await openPanel();
      await shot('tronsign-usdt');
      check('USDT: three signatures announced, the dry run comes after the permissions', /3 signatures in OneKey/.test(t) && /Allow Permit2 to take exactly 10 USDT/.test(t) && /SunSwap router to take exactly 10 USDT/.test(t) && /simulated after the permissions/.test(t), t.slice(t.indexOf('Network fee'), t.indexOf('Network fee') + 420));
      const n = (await signed()).length;
      await button('Swap in OneKey');
      check('USDT: followed through all three to "Done"', !!(await until(async () => /Done — the swap went through/.test(await panel()), 60000)), (await panel()).slice(-220));
      const three = (await signed()).slice(n).map((x) => x.raw_data.contract[0].parameter.value);
      const amount = (10000000).toString(16).padStart(64, '0');
      check('1st: USDT approve(Permit2, 10 USDT)', three[0]?.contract_address === HEX.usdt && three[0].data === '095ea7b3' + HEX.permit2.slice(2).padStart(64, '0') + amount, three[0]?.data);
      check('2nd: Permit2 approve(USDT, router, 10 USDT, half an hour)', three[1]?.contract_address === HEX.permit2 && three[1].data.startsWith('87517c45' + HEX.usdt.slice(2).padStart(64, '0') + HEX.router.slice(2).padStart(64, '0') + amount) && Math.abs(parseInt(three[1].data.slice(-64), 16) - Date.now() / 1000 - 1800) < 120, three[1]?.data);
      check('3rd: the router, without TRX', three.length === 3 && three[2].contract_address === HEX.router && !three[2].call_value);
      await button('Close');

      // The price falls while the permissions are being given: back to the user.
      await c(`window.__sent=[]; window.__hide=2; window.__quotes=0; window.__quote=function(r){ if(window.__sent.length>=2) r.amountOutRaw=String(BigInt(r.amountOutRaw)*97n/100n); }; true`);
      await mount(USDT, TRX, '10');
      await openPanel();
      await button('Swap in OneKey');
      const moved = await until(async () => { const x = await panel(); return /the price has moved/.test(x) && x; }, 60000);
      check('a worse price after the permissions: asked again, the swap is not sent', !!moved && (await c('window.__sent.length')) === 2 && /Swap in OneKey/.test(moved), (moved || (await panel())).slice(-260));
      await button('Cancel');
      await c(`window.__quote=null; window.__hide=false; true`);

      // Not enough TRX for the fee.
      await c(`window.__trx=100000; window.__energy=-1; true`);
      await mount(USDT, TRX, '10');
      const poor = await openPanel();
      check('too little TRX for the fee: said, nothing to sign', /Not enough TRX for the network fee/.test(poor) && !(await has('Swap in OneKey')), poor.slice(-200));
      await button('Cancel');
      await c(`window.__energy=500000; true`);
      await mount(USDT, TRX, '10');
      const staked = await openPanel();
      check('…but with energy and bandwidth of its own the same account may swap', !/Not enough TRX/.test(staked) && (await has('Swap in OneKey')), staked.slice(-200));
      await button('Cancel');
      await c(`window.__trx=null; window.__energy=0; true`);

      // OneKey signs something else; OneKey is on another account; the network refuses it.
      await c(`window.__sent=[]; true`);
      await mount(USDT, TRX, '10');
      await openPanel();
      await p(`window.__mock.tronOther=true; true`);
      await button('Swap in OneKey');
      check('another transaction signed: not sent', !!(await until(async () => /signed another transaction than asked/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0, (await panel()).slice(-130));
      await p(`window.__mock.tronOther=false; window.__mock.tron='${OTHER}'; true`);
      await button('Try again');
      await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
      check('OneKey on another Tron account: not signed', !!(await until(async () => /another Tron account/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0, (await panel()).slice(-150));
      await button('Cancel');
      await p(`window.__mock.tron='${wallet}'; true`);
      await c(`window.__receipt='OUT_OF_ENERGY'; true`);
      await mount(USDT, TRX, '10', 'ru');
      await until(async () => { const x = await swapButton(); return x && !x.disabled; }, 45000);
      await swapButton(true);
      await until(() => has('Обменять в OneKey'), 60000);
      const ru = await panel();
      check('Russian window', /Симуляция с вашего счёта: вы получите/.test(ru) && /Комиссия сети/.test(ru) && /роутер SUN\.io/.test(ru), ru.slice(-300));
      await button('Обменять в OneKey');
      check('a failed transaction is told as failed', !!(await until(async () => /Обмен не удался \(OUT_OF_ENERGY\)/.test(await panel()), 30000)), (await panel()).slice(-130));
    }
  } catch (e) {
    check('run', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
