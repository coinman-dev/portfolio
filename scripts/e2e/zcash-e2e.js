// The private way through Zcash: the price of both swaps (live, dry), which addresses are
// taken as shielded, the two deposits with what 1Click is told, the record in between and
// the second step. Real deposit addresses are never asked for: those quotes and the status
// are stubbed. The addresses are Zcash's published test vectors and made-up ones.
const { app, BrowserWindow } = require('electron');
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38827;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 25000, step = 200) {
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

const U1 = 'u1pg2aaph7jp8rpf6yhsza25722sg5fcn3vaca6ze27hqjw7jvvhhuxkpcg0ge9xh6drsgdkda8qjq5chpehkcpxf87rnjryjqwymdheptpvnljqqrjqzjwkc2ma6hcq666kgwfytxwac8eyex6ndgr6ezte66706e3vaqrd25dzvzkc69kw0jgywtd0cmq52q5lkw6uh7hyvzjse8ksx';
const U2 = 'u19mzuf4l37ny393m59v4mxx4t3uyxkh7qpqjdfvlfk9f504cv9w4fpl7cql0kqvssz8jay8mgl8lnrtvg6yzh9pranjj963acc3h2z2qt7007du0lsmdf862dyy40c3wmt0kq35k5z836tfljgzsqtdsccchayfjpygqzkx24l77ga3ngfgskqddyepz8we7ny4ggmt7q48cgvgu57mz';
/** A valid unified address with no shielded receiver of today's pools. */
const U_OPEN = 'u1l8xunezsvhq8fgzfl7404m450nwnd76zshscn6nfys7vyz2ywyh4cc5daaq0c7q2su5lqfh23sp7fkf3kt27ve5948mzpfdvckzaect2jtte308mkwlycj2u0eac077wu70vqcetkxf';
const BTC_OLD = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const BTC_NEW = '1111111111111111111114oLvT2';
const T1 = 't1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs';
const BTC = "{ chainId: 20000000000001, token: 'bitcoin' }";

const STUB = `(function(){ var real=window.fetch.bind(window); window.__quotes=[]; window.__polls=[]; window.__status='PENDING_DEPOSIT';
  var json=function(o){return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url, h=(o&&o.headers)||{};
    if(/1click.*\\/v0\\/quote/.test(u)){ var q=JSON.parse(o.body); window.__quotes.push({key:h['x-api-key']||null,body:q});
      if(!q.dry) return json({quote:{depositAddress:/zec/i.test(q.originAsset)?'${T1}':'${BTC_NEW}',amountIn:q.amount,amountOut:/zec/i.test(q.originAsset)?'3800000':'206000000',minAmountOut:'1',deadline:q.deadline,timeEstimate:300}});
      delete h['x-api-key']; }
    if(/1click.*\\/v0\\/(status|deposit)/.test(u)){ window.__polls.push(h['x-api-key']||null); return json({status:window.__status,swapDetails:{amountOutFormatted:window.__out,destinationChainTxHashes:[{hash:'ab'.repeat(32)}],originChainTxHashes:[{hash:'cd'.repeat(32)}]}}); }
    return real(i,o); }; return true; })()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'zcash-' + Date.now(), backgroundThrottling: false } });
  const c = (js) => w.webContents.executeJavaScript(js);
  const mount = (settings) => c(`if(window.__br) window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${settings}},onSettingsChange:function(s){window.__saved=Object.assign(window.__saved||{},s.bestRate||{})}}); true`);
  const modal = () => c(`(document.querySelector('.br-modal')||{}).innerText||''`);
  const press = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-modal button, .br-zcash button, .br-next button')].find(b=>${label}.test(b.innerText)&&!b.disabled); if(!b) return false; b.click(); return true; })()`);
  const type = (n, text) => c(`(function(){ var i=document.querySelectorAll('.br-modal .br-input')[${n}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(text)}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
  const tick = () => c(`[...document.querySelectorAll('.br-modal .br-check input')].forEach(i=>i.checked||i.click()); true`);
  const list = () => c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory')||'[]')`);
  const bar = () => c(`(document.querySelector('.br-next--zcash')||{}).innerText||''`);
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'));
    await c(STUB);

    // 1. Bitcoin to Bitcoin: only privately is that a swap at all.
    await mount(`{ lang: 'en', privateSwap: true, nearApiKey: 'e2e-key', from: ${BTC}, to: ${BTC}, amount: '0.04' }`);
    const card = await until(() => c(`(document.querySelector('.br-zcash')||{}).innerText`), 50000);
    const loss = Number((/Total loss\s*([\d.]+)%/.exec(card || '') || [])[1]);
    check('the card shows the loss of both swaps, a few percent at most', loss > 0.3 && loss < 5, card);
    const dry = await c('window.__quotes');
    const legs = dry.filter((q) => !q.body.confidentiality);
    check("both swaps are asked for without the user's key, the confidential one with it", legs.length >= 2 && legs.every((q) => q.key === null && q.body.dry) && dry.some((q) => q.body.confidentiality && q.key === 'e2e-key'), JSON.stringify(dry.map((q) => [q.key, q.body.confidentiality || '', q.body.dry])));

    // 2. Which address is taken for the ZEC.
    await press('/Two steps/');
    await until(async () => /shielded Zcash address/.test(await modal()));
    const refused = async (text, reason) => { await type(0, text); await tick(); await sleep(150); return reason.test(await modal()) && !(await press('/Start with step 1/')); };
    check('an open t1 address is refused, and why', await refused(T1, /open \(transparent\) address/));
    check('a u1 address without a shielded part is refused', await refused(U_OPEN, /no shielded part/));
    check('a typo is caught', await refused(U1.slice(0, 50) + (U1[50] === 'q' ? 'p' : 'q') + U1.slice(51), /typo/));
    await type(0, U1); await sleep(200);
    check('with the right one the first step starts, and it is kept for next time', (await press('/Start with step 1/')) && !!(await until(() => c(`window.__saved&&window.__saved.zcashShielded==='${U1}'`))));

    // 3. The first deposit.
    await until(async () => /Step 1 of 2/.test(await modal()) && /Refund address/.test(await modal()));
    await type(0, BTC_OLD); await sleep(150);
    await press('/Get the deposit address/');
    await until(async () => /Send exactly/.test(await modal()));
    const first = (await c('window.__quotes')).filter((q) => !q.body.dry)[0];
    check('1Click is told to pay the shielded address, and given no key', first.body.recipient === U1 && first.body.refundTo === BTC_OLD && first.key === null && !first.body.confidentiality, JSON.stringify(first));
    await press('/^I sent it/');
    const r1 = await until(async () => (await list())[0]);
    check('the record keeps what comes next', r1.next.kind === 'zcash' && r1.next.chainId === 20000000000001 && r1.next.sentFrom === BTC_OLD && r1.statusRef.keyless === true, JSON.stringify(r1.next));
    await c(`document.querySelector('.br-modal .br-icon-btn').click(); true`);
    check('on its way: the bar says so, with no second step yet', /step 1 of 2 is under way/.test((await until(bar)) || '') && !(await press('/^Step 2$/')), await bar());

    // 4. The ZEC have come: 2.07, a little more than quoted.
    await c(`window.__out='2.07'; window.__status='SUCCESS'; true`);
    const due = await until(async () => /Step 2 of 2: 2\.07/.test(await bar()) && bar(), 25000);
    check('arrived: the bar offers step 2 with what really came, and advises to wait', !!due && /Better wait a day/.test(due), due || (await bar()));
    check("its status is asked without the user's key", (await c('window.__polls')).every((k) => k === null));
    await press('/^Step 2$/');
    await until(async () => /How much ZEC/.test(await modal()));
    const most = await c(`document.querySelectorAll('.br-modal .br-input')[0].value`);
    check('a little is kept for the network fee', most === '2.0697', most);
    await type(0, '1.5');
    await type(1, BTC_OLD); await type(2, U2); await sleep(200);
    check('the address the coins came from is refused', /came from this very address/.test(await modal()) && !(await press('/^Continue$/')));
    await type(1, BTC_NEW); await type(2, U1); await sleep(200);
    check('the same refund address is warned about', /NEAR Intents will see the link/.test(await modal()));
    await type(2, U2);
    await until(async () => /You receive/.test(await modal()), 20000);
    check('so soon after step 1 it asks to agree first', /I understand that this makes the link easy/.test(await modal()) && !(await press('/^Continue$/')), (await modal()).slice(-300));
    await tick(); await sleep(200);
    check('then it goes on', await press('/^Continue$/'), await modal());

    // 5. The second deposit: a part of the ZEC.
    await until(async () => /Get the deposit address/.test(await modal()));
    check('says to send from the shielded balance', /from the shielded balance/.test(await modal()));
    await c(`window.__status='PENDING_DEPOSIT'; true`);
    await press('/Get the deposit address/');
    await until(async () => /Send exactly/.test(await modal()));
    const second = (await c('window.__quotes')).filter((q) => !q.body.dry)[1];
    check('1Click is told the fresh address, the other refund address and no key', second.body.recipient === BTC_NEW && second.body.refundTo === U2 && second.key === null && second.body.amount === '150000000', JSON.stringify(second));
    await press('/^I sent it/');
    await until(async () => (await list()).length === 2);
    check('the second record knows the first', (await list())[0].stepOf === r1.id);
    await c(`document.querySelector('.br-modal .br-icon-btn').click(); true`);
    const rest = await until(async () => /0\.57 ZEC/.test(await bar()) && bar());
    check('the rest waits for its turn', !!rest, rest || (await bar()));

    // 6. A plain swap into ZEC takes a shielded address too; the others say why not.
    await c(`localStorage.clear(); window.__quotes=[]; true`);
    await mount(`{ lang: 'en', from: ${BTC}, to: { chainId: 20000000000005, token: 'zcash' }, amount: '0.04', addresses: { zec: '${U1}' } }`);
    const text = await until(async () => { const x = await c(`document.querySelector('.br-results').innerText+' '+[...document.querySelectorAll('.br-more .br-muted')].map(x=>x.textContent).join(' ')`); return /NEAR Intents/.test(x) && /(Maya|THORChain)[^:]*: does not pay to shielded/.test(x) && x; }, 50000);
    check('BTC → ZEC straight to u1: NEAR quotes it, Maya and THORChain refuse', !!text && (await c('window.__quotes')).some((q) => q.body.recipient === U1), text && text.slice(0, 200));

    await mount(`{ lang: 'ru', privateSwap: true, from: ${BTC}, to: ${BTC}, amount: '0.04' }`);
    await until(() => c(`(document.querySelector('.br-zcash')||{}).innerText`), 50000);
    await press('/Два шага/'); await sleep(300);
    check('the Russian window', /Ваш скрытый адрес Zcash/.test(await modal()) && !/[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/.test(await modal()), (await modal()).slice(0, 200));
    fs.mkdirSync(path.join(ROOT, 'tmp', 'zec'), { recursive: true });
    await w.webContents.capturePage(); w.webContents.invalidate(); await sleep(1000);
    fs.writeFileSync(path.join(ROOT, 'tmp', 'zec', 'first.png'), (await w.webContents.capturePage()).toPNG());
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
