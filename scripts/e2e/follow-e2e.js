// How the history reads the outcome of swaps signed in OneKey: GRAM bought whole, in part or
// not at all (the coins come with the gas left over, so only the balance tells), messages
// that never got to the network, reasons in the language chosen, and what is left of the
// second of two swaps. Toncenter and TronGrid are stubbed; the accounts are made up.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38815;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, step = 200) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const full = url === '/br.html' ? path.join(__dirname, 'br.html') : url.startsWith('/modules/') ? path.join(process.env.FRONTEND || path.join(ROOT, 'frontend'), url) : null;
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const TON = 30000000000007;
const USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const ACCOUNT = '0:' + '0123456789abcdef'.repeat(4);
const HASH = (c) => c.repeat(32);
const G = 1e9;
/** What each message did: GRAM on the account before and after (1.5 sent along), and whether a leg failed. */
const TRACES = { [HASH('a1')]: [50, 149.8, false], [HASH('a2')]: [50, 96.3, true], [HASH('a3')]: [50, 49.7, false], [HASH('a4')]: [50, 149.8, true] };

const STUB = `(function(){ var real=window.fetch.bind(window), traces=${JSON.stringify(TRACES)}, me='${ACCOUNT}'; window.__usdt='500000000';
  var json=function(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(u.indexOf('/api/v3/traces')>=0){ var h=[].map.call(atob(new URL(u).searchParams.get('msg_hash')),function(c){return c.charCodeAt(0).toString(16).padStart(2,'0');}).join(''), t=traces[h];
      return json({traces:t?[{trace_info:{trace_state:'complete'},transactions:{x:{account:me,lt:'1',account_state_before:{balance:String(t[0]*${G})},account_state_after:{balance:String(Math.round(t[1]*${G}))},description:{aborted:false,compute_ph:{success:true},action:{success:true}},out_msgs:[{}]}},actions:t[2]?[{type:'jetton_swap',success:false}]:[]}]:[]}); }
    if(u.indexOf('/api/v3/jetton/wallets')>=0) return json({jetton_wallets:[{address:'0:'+'1'.repeat(64),owner:me,jetton:'${USDT}',balance:window.__usdt}]});
    if(u.indexOf('/wallet/gettransactioninfobyid')>=0) return json({});
    if(u.indexOf('api.relay.link/intents')>=0) return json({status:'unknown'});
    return real(i,o); }; return true; })()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'follow-' + Date.now(), backgroundThrottling: false } });
  const c = (js) => w.webContents.executeJavaScript(js);
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'));
    await c(STUB);
    const ago = (min) => Date.now() - min * 60_000;
    const record = (id, over = {}) => ({ id, createdAt: ago(3), updatedAt: ago(3), provider: 'dedust', providerName: 'DeDust', via: 'DeDust', from: { chainId: TON, chainName: 'TON', symbol: 'USDT', address: USDT, decimals: 6, amount: '150000000' }, to: { chainId: TON, chainName: 'TON', symbol: 'GRAM', address: 'ton', decimals: 9, expected: String(100 * G), min: String(99.5 * G) }, user: ACCOUNT, receiver: ACCOUNT, txs: [{ step: 'swap', hash: HASH('00') }], status: 'pending', statusRef: { kind: 'ton', account: ACCOUNT, toWallet: null, min: String(99.5 * G), attached: String(1.5 * G), until: ago(-3) }, ...over });
    const gram = (id, hash, ref) => record(id, { txs: [{ step: 'swap', hash: HASH(hash) }], ...(ref ? { statusRef: { ...record('x').statusRef, ...ref } } : {}) });
    const list = [
      gram('whole', 'a1'), gram('part', 'a2'), gram('none', 'a3'), gram('whole-with-a-failed-leg', 'a4'),
      gram('never', 'b1', { until: ago(40) }), gram('waiting', 'b2', { until: ago(2) }),
      record('tron', { provider: 'sunswap', txs: [{ step: 'swap', hash: HASH('b3') }], statusRef: { kind: 'tron', expires: ago(40) } }),
      record('tron-new', { provider: 'sunswap', txs: [{ step: 'swap', hash: HASH('b4') }], statusRef: { kind: 'tron', expires: ago(1) } }),
      record('relay', { provider: 'relay', createdAt: ago(60), txs: [{ step: 'swap', hash: HASH('b5') }], statusRef: { kind: 'relay', requestId: '0x' + HASH('b5') } }),
    ];
    const store = (records) => c(`if(window.__br) window.__br.unmount(); document.getElementById('br').innerHTML=''; localStorage.setItem('coinman.exchangeHistory', ${JSON.stringify(JSON.stringify(records))}); window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:{lang:'ru',amount:''}}}); true`);
    const of = (id) => c(`(function(){ var r=JSON.parse(localStorage.getItem('coinman.exchangeHistory')).find(x=>x.id==='${id}'); return r.status+' '+(r.detail||''); })()`);
    await store(list);
    await until(async () => !(await Promise.all(['whole', 'part', 'none', 'whole-with-a-failed-leg', 'never', 'tron', 'relay'].map(of))).some((s) => /^pending/.test(s)), 60000);
    check('100 GRAM bought: done', (await of('whole')) === 'done ', await of('whole'));
    check('46 of 100 GRAM bought: done in part, not "failed"', /^done .*часть маршрута/.test(await of('part')), await of('part'));
    check('the USDT came back, only gas is gone: failed, not "done"', /^failed .*обмен не прошёл/.test(await of('none')), await of('none'));
    check('a leg failed but all the GRAM came: done', (await of('whole-with-a-failed-leg')) === 'done ', await of('whole-with-a-failed-leg'));
    check('a message that never got to TON ends; a recent one is waited for', /^failed .*время/.test(await of('never')) && /^pending/.test(await of('waiting')), `${await of('never')} | ${await of('waiting')}`);
    check('the same on Tron', /^failed .*время/.test(await of('tron')) && /^pending/.test(await of('tron-new')), `${await of('tron')} | ${await of('tron-new')}`);
    check("Relay's deposit that was never made ends too", /^failed/.test(await of('relay')), await of('relay'));
    await c(`[...document.querySelectorAll('.br-results__head button')].find(b=>b.innerText==='История').click(); true`);
    const shown = await until(() => c(`(function(){ var t=[...document.querySelectorAll('.br-modal')].map(x=>x.innerText).join(' '); return /DeDust/.test(t) && t; })()`));
    check('the reasons are in Russian', !!shown && /кошелёк её не отправил/.test(shown) && !/did not send it/.test(shown), shown && shown.slice(0, 200));

    // The second of two swaps: 300 USDT came; the account holds 500 of its own besides.
    const first = (next = {}) => record('first', { createdAt: ago(30), updatedAt: ago(20), provider: 'tenet', from: { chainId: 1, chainName: 'Ethereum', symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, amount: '300000000' }, to: { chainId: TON, chainName: 'TON', symbol: 'USDT', address: USDT, decimals: 6, expected: '300000000', min: '300000000' }, statusRef: { kind: 'layerzero' }, status: 'done', next: { token: 'ton', symbol: 'GRAM', ...next } });
    const second = (amount, status) => record('second' + amount, { createdAt: ago(10), from: { ...record('x').from, amount: String(amount * 1e6) }, status, statusRef: { kind: 'ton', account: ACCOUNT, toWallet: null, min: '1' }, txs: [{ step: 'swap', hash: HASH('b2') }] });
    const bar = () => c(`[...document.querySelectorAll('.br-next')].map(x=>x.innerText.replace(/\\s+/g,' ')).join('|')`);
    await store([first()]);
    const all = await until(async () => /300/.test(await bar()) && bar());
    await store([second(100, 'done'), first()]);
    const rest = await until(async () => /200/.test(await bar()) && bar());
    check('the second step offers what is left of this swap, not other USDT', !!all && !!rest && !/300/.test(rest), `${all} → ${rest}`);
    await store([second(300, 'done'), first()]);
    const closed = await until(() => c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory')).find(x=>x.id==='first').next.closed===true`));
    check('…and is put away once it is made', !!closed && !(await bar()), await bar());
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
