// Swaps within Algorand (Haystack Router) signed in OneKey: the real CoinMan page with a
// stand-in OneKey, which records what it is asked to sign. Quotes, balances and the
// network's simulation of the whole group are live, on public wallets; what would be sent
// is caught and read. Then the router's answers are tampered with.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38805;
const results = [];
/** Printed at once: a run that hangs still says how far it came. */
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
// The page as published on 1 January 2027: it signs TON and Tron, not Algorand.
const previous = execFileSync('git', ['show', 'f577587:pages/onekey/onekey.js'], { cwd: ROOT, maxBuffer: 1 << 24 });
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

const ALGO = 30000000000012;
const USDC = '31566704';
const ROUTER = '3IMNKFHT7BIUBIV57Y4VYQJM4BLXXWPKWY3CUN4QOIQ33CYJAVWKUDQF3Q'; // the account of application 3757715482
const NODE = 'https://mainnet-api.4160.nodely.dev';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const keyOf = (a) => { let bits = ''; for (const c of a) bits += B32.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from(bits.match(/.{8}/g).slice(0, 32).map((b) => parseInt(b, 2))).toString('hex'); };
/** Two public wallets with their own key: one holds ALGO and USDC, the other ALGO and no USDC. */
async function wallets() {
  const json = (u) => fetch(u, { signal: AbortSignal.timeout(15000) }).then((r) => r.json());
  const fine = (a) => a && a.amount - a['min-balance'] > 200e6 && !a['auth-addr'];
  const holders = (await json('https://mainnet-idx.4160.nodely.dev/v2/assets/31566704/balances?currency-greater-than=500000000&limit=60')).balances || [];
  const both = ['ALMNVN6OKIYVRVJCJM4J2QP4BZM7GSUEBQYPIM7NUTTUKCS663SG6MDC2U', ...holders.map((h) => h.address)];
  const out = {};
  for (const address of both.slice(0, 25)) {
    const a = await json(`${NODE}/v2/accounts/${address}`).catch(() => null);
    const held = (a?.assets || []).find((x) => x['asset-id'] === 31566704);
    if (fine(a) && held && held.amount > 200e6) { out.both = address; break; }
  }
  const rich = (await json('https://mainnet-idx.4160.nodely.dev/v2/accounts?currency-greater-than=5000000000&limit=60')).accounts || [];
  out.without = rich.find((a) => fine(a) && a.address !== out.both && !(a.assets || []).some((x) => x['asset-id'] === 31566704) && (a['total-assets-opted-in'] || 0) < 20 && !/^A{50}/.test(a.address))?.address;
  return out;
}

// In CoinMan's window: what would be sent is kept; the router's group can be changed
// (`__edit` gets the account's own transaction as bytes), and the simulation's answer too.
// A router's answer is asked for once and used again: its free key allows 30 requests a minute.
const STUB = `(function(){ var real=window.fetch.bind(window); window.__sent=[]; window.__edit=null; window.__quote=null; window.__sim=null; window.__drop=false; var kept={};
  var json=function(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json'}});};
  window.__find=function(b,text,from){ var n=[].map.call(text,function(c){return c.charCodeAt(0);}); for(var i=from||0;i<b.length-n.length;i++){ if(n.every(function(x,k){return b[i+k]===x;})) return i; } return -1; };
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(/\\/v2\\/transactions$/.test(u)&&o&&o.method==='POST'){ window.__sent.push([].map.call(new Uint8Array(o.body),function(x){return x.toString(16).padStart(2,'0');}).join('')); if(window.__lost){ window.__lost--; return json({message:'timeout'},504); } if(window.__twice) return json({message:'TransactionPool.Remember: transaction already in ledger: X'},400); return window.__refuse?json({message:'TransactionPool.Remember: overspend'},400):json({txId:'x'}); }
    if(u.indexOf('/v2/transactions/pending/')>=0){ window.__asked=u; return json(window.__pending||{'confirmed-round':1}); }
    if(window.__sim&&u.indexOf('/v2/transactions/simulate')>=0) return json(window.__sim);
    var r; if(u.indexOf('hayrouter.txnlab.dev')>=0){ var key=u+((o&&o.body)||''); if(!kept[key]){ var a=await real(i,o); if(!a.ok) return a; kept[key]=await a.text(); } r=new Response(kept[key],{status:200,headers:{'content-type':'application/json'}}); } else r=await real(i,o);
    if(window.__quote&&u.indexOf('/fetchQuote')>=0){ var q=await r.json(); window.__quote(q); return json(q); }
    if((window.__edit||window.__drop)&&u.indexOf('/fetchExecuteSwapTxns')>=0){ var b=await r.json(); var k=b.txns.findIndex(function(t){return !t.logicSigBlob;}); if(window.__drop){ b.txns[b.txns.length-1].logicSigBlob=null; } else { var raw=[].map.call(atob(b.txns[k].data),function(c){return c.charCodeAt(0);}); raw=window.__edit(raw)||raw; b.txns[k].data=btoa(String.fromCharCode.apply(null,raw)); } return json(b); }
    return r; }; return true; })()`;

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1150, webPreferences: { partition: 'als-cm-' + Date.now(), backgroundThrottling: false } });
  const page = new BrowserWindow({ show: false, webPreferences: { partition: 'als-page-' + Date.now(), contextIsolation: false, sandbox: false, backgroundThrottling: false, preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const p = (js) => page.webContents.executeJavaScript(js);
  const mount = (from, to, amount, lang = 'en') => c(`if(window.__br&&window.__br.unmount)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:{lang:'${lang}',from:{chainId:${ALGO},token:'${from}'},to:{chainId:${ALGO},token:'${to}'},amount:'${amount}'}}}); true`);
  const swapButton = (click) => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/Haystack (via|через)/.test(x.innerText)&&x.querySelector('.br-btn--primary')); if(!r) return null; var b=r.querySelector('.br-btn--primary'); ${click ? 'b.click();' : ''} return { disabled: b.disabled, title: b.title, text: r.innerText }; })()`);
  const panel = () => c(`(document.querySelector('.br-algo')||{}).innerText||''`);
  const button = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-algo button')].find(x=>x.innerText.trim()==='${label}'); if(!b||b.disabled) return false; b.click(); return true; })()`);
  const has = (label) => c(`[...document.querySelectorAll('.br-algo button')].some(x=>x.innerText.trim()==='${label}'&&!x.disabled)`);
  const openPanel = async (ok = 'Swap in OneKey', again = 'Try again') => {
    const b = await until(async () => { const x = await swapButton(); return x && !x.disabled && x; }, 45000);
    if (!b) return `not enabled: ${JSON.stringify(await swapButton())} ${await c(`(document.querySelector('.br-results').textContent.match(/Haystack: .{0,80}/)||[])[0]`)}`;
    await swapButton(true);
    await until(async () => (await has(ok)) || (await has(again)), 60000);
    return panel();
  };
  const shot = async (name) => { await cm.webContents.capturePage(); await sleep(900); fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG()); };
  const signed = () => p(`window.__mock.algoSigned || []`);
  const use = async (account) => { await p(`window.__mock.algo='${account}'; true`); await c(`CoinmanOneKey.connectNetwork('algorand')`); };
  const own = (list) => list.filter((t) => !t.signers).map((t) => Buffer.from(t.txn, 'base64'));
  try {
    fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
    const [w] = await Promise.all([wallets(), cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`)]);
    check('public wallets found', w.both && w.without, JSON.stringify(w));
    await until(() => c('!!window.CoinmanOneKey && !!window.AppOneKey'));
    await c(STUB);
    const st = await c('CoinmanOneKey.connect()');
    await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey-prev/`));
    await until(() => p(`!document.getElementById('ask').hidden`));
    await p(`window.__mock.algo='${w.both}'; document.getElementById('ask-yes').click()`);
    await until(() => c(`CoinmanOneKey.getStatus().networksReady`), 40000);
    await c(`CoinmanOneKey.connectNetwork('algorand')`);
    await mount('algo', USDC, '1000');
    const old = await until(() => swapButton(), 45000);
    check('page not updated yet: Swap is off and says to reload the tab', old?.disabled && /reload the CoinMan tab/.test(old.title), JSON.stringify(old));
    check('the card: 0.10% service fee, network fee in cents', /Service fee 0\.10%/.test((old?.text || '').replace(/\s+/g, ' ')) && !/Loses \d|Too good/.test(old?.text || ''), (old?.text || '').replace(/\n/g, ' | '));
    await page.loadURL(`http://127.0.0.1:${PORT}/onekey/`);
    await p(`window.__mock.algo='${w.both}'; window.__mock.connected=true; true`);
    check('the new page adds Algorand signing to the existing connection', !!(await until(() => c(`CoinmanOneKey.getStatus().algorandReady`), 40000)));
    check('the balance is read from Algorand', !!(await until(() => c(`/Balance [\\d,.]+ ALGO/.test(document.querySelector('.br-form').innerText)`), 20000)), await c(`(document.querySelector('.br-form').innerText.match(/Balance.*/)||[])[0]`));

    if (!process.env.NEW_TOKEN_ONLY) {
    // 1. ALGO → USDC.
    let t = await openPanel();
    await shot('algosign-review');
    const sim = /Simulated from your account: you receive ([\d.,]+) USDC/.exec(t);
    check('ALGO → USDC: the network\'s simulation shows what arrives', !!sim && Number(sim[1].replace(/,/g, '')) > 20, t.slice(t.indexOf('Contract')));
    await p(`window.__mock.rejectNext=true`);
    await button('Swap in OneKey');
    check('declined in OneKey: nothing sent, said so', !!(await until(async () => /Cancelled in OneKey\. Nothing was sent/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0);
    await until(() => has('Try again')); await button('Try again');
    await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
    check('confirmed: followed to "Done"', !!(await until(async () => /Done — the swap went through/.test(await panel()), 30000)), (await panel()).slice(-150));
    let list = (await signed()).pop();
    let mine = own(list);
    const hex = mine[0].toString('hex');
    check('OneKey signs one transaction: 1000 ALGO from this account to the router', mine.length === 1 && hex.includes('a3616d74ce3b9aca00') && hex.includes('a3726376c420' + keyOf(ROUTER)) && hex.includes('a3736e64c420' + keyOf(w.both)) && hex.endsWith('a474797065a3706179'), `${list.length} in the group, ${mine.length} to sign`);
    const sent = (await c('window.__sent')).pop();
    check('sent: the whole group, in order, with the signature on the very transaction shown', sent.includes('a3736967c440' + '07'.repeat(64) + 'a374786e' + hex) && sent.split('a3677270c420').length - 1 === list.length);
    const rec = await c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory'))[0]`);
    check('history: completed, with the transaction\'s id', rec.status === 'done' && /^[A-Z2-7]{52}$/.test(rec.txs[0].hash) && (await c('window.__asked')).includes(rec.txs[0].hash) && rec.statusRef.lastValid > 68000000, JSON.stringify([rec.txs, rec.statusRef]));
    await button('Close');

    // 2. USDC → ALGO.
    await mount(USDC, 'algo', '50');
    t = await openPanel();
    check('USDC → ALGO: simulated', /you receive [\d.,]+ ALGO/.test(t) && (await has('Swap in OneKey')), t.slice(t.indexOf('Contract')));
    await button('Swap in OneKey');
    await until(async () => /Done — the swap went through/.test(await panel()), 30000);
    mine = own((await signed()).pop());
    check('USDC → ALGO: one transfer of exactly 50 USDC to the router', mine.length === 1 && mine[0].toString('hex').includes('a461616d74ce02faf080') && mine[0].toString('hex').includes('a461726376c420' + keyOf(ROUTER)));
    await button('Close');

    // 3. Tampered groups: every one refused before OneKey.
    const before = (await signed()).length;
    const other = JSON.stringify([...Buffer.from(keyOf(w.without || ROUTER), 'hex')]);
    const tampered = async (name, set, want) => {
      await c(`${set}; true`);
      await mount('algo', USDC, '1000');
      const x = await openPanel();
      check(name, want.test(x) && !(await has('Swap in OneKey')), x.slice(-190));
      await button('Cancel');
      await c(`window.__edit=null; window.__quote=null; window.__sim=null; window.__drop=false; true`);
    };
    const asks = /asks for something else than the swap/;
    await tampered('another receiver of the payment', `window.__edit=function(b){ var i=window.__find(b,'rcv')+5; ${other}.forEach(function(x,k){ b[i+k]=x; }); }`, asks);
    await tampered('a larger payment', `window.__edit=function(b){ var i=window.__find(b,'amt')+4; b[i]=0x77; }`, asks);
    await tampered('a hidden handover of the account (rekey)', `window.__edit=function(b){ var i=window.__find(b,'snd')-1; b[0]+=1; return b.slice(0,i).concat([0xa5,0x72,0x65,0x6b,0x65,0x79,0xc4,0x20],${other},b.slice(i)); }`, /something else than the swap \(rekey\)/);
    await tampered('a hidden emptying of the account (close)', `window.__edit=function(b){ var i=window.__find(b,'fee')-1; b[0]+=1; return b.slice(0,i).concat([0xa5,0x63,0x6c,0x6f,0x73,0x65,0xc4,0x20],${other},b.slice(i)); }`, /something else than the swap \(close\)/);
    await tampered('an extra transaction left to sign', `window.__drop=true`, asks);
    await tampered('a promise above the group\'s own minimum', `window.__quote=function(q){ q.quote=String(Math.round(Number(q.quote)*1.05)); }`, /something else than the swap \((minimum|payment)\)/);
    await tampered('a group that fails in the simulation', `window.__sim={'txn-groups':[{'failure-message':'logic eval error: assert failed'}]}`, /Simulation failed — nothing will be sent: logic eval error/);
    await tampered('less than the minimum in the simulation', `window.__sim={'txn-groups':[{'txn-results':[]}]}`, /less than the minimum would arrive/);
    check('none of them reached OneKey', (await signed()).length === before);

    // 4. What OneKey and the network may answer.
    await c(`window.__sent=[]; true`);
    await mount('algo', USDC, '1000');
    await openPanel();
    await p(`window.__mock.algoOther=true; true`);
    await button('Swap in OneKey');
    check('another transaction signed: not sent', !!(await until(async () => /signed another transaction than asked/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0);
    await p(`window.__mock.algoOther=false; window.__mock.algo='${ROUTER}'; true`);
    await button('Try again'); await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
    check('OneKey on another Algorand account: not signed', !!(await until(async () => /another Algorand account/.test(await panel()), 20000)) && (await c('window.__sent.length')) === 0);
    await p(`window.__mock.algo='${w.both}'; true`);
    await c(`window.__refuse=true; true`);
    await button('Try again'); await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
    check('the network refuses: said so', !!(await until(async () => /did not take the transaction: .*overspend/.test(await panel()), 20000)), (await panel()).slice(-150));
    await c(`window.__refuse=false; window.__sent=[]; window.__lost=1; window.__twice=true; true`);
    await button('Try again'); await until(() => has('Swap in OneKey'), 60000); await button('Swap in OneKey');
    check('the first node took it but its answer was lost: followed, not a failure', !!(await until(async () => /Done — the swap went through/.test(await panel()), 30000)) && (await c('window.__sent.length')) === 2, (await panel()).slice(-150));
    await c(`window.__twice=false; window.__lost=0; true`);
    await button('Close');

    }
    // 5. A token new to the account is added in the same signature.
    if (w.without) {
      await use(w.without);
      await mount('algo', USDC, '100', 'ru');
      t = await openPanel('Обменять в OneKey', 'Повторить');
      await shot('algosign-new-token');
      check('a new token: said (in Russian), and simulated with the adding', /USDC для этого счёта новый/.test(t) && /вы получите [\d.,]+ USDC/.test(t), t.slice(-500));
      await button('Обменять в OneKey');
      await until(async () => /Готово|Done/.test(await panel()), 30000);
      mine = own((await signed()).pop()).map((b) => b.toString('hex'));
      check('a new token: two transactions to sign, adding USDC to oneself and the payment', mine.length === 2 && mine.some((h) => !h.includes('a461616d74') && h.includes('a461726376c420' + keyOf(w.without)) && h.includes('a478616964ce01e1ab70')) && mine.some((h) => h.includes('a3726376c420' + keyOf(ROUTER))), mine.map((h) => h.length / 2).join(','));
      await button('Закрыть');
    }
  } catch (e) {
    check('run', false, e.stack);
  }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
