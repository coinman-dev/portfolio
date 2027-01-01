// Deposits by hand, in what can cost coins or lose sight of them: the time a NEAR address
// stays open for Bitcoin, "I sent it" after the timer, a window a stray click must not
// close, Zcash's network fee, Electrum's "Pay to" text, Chainflip's fees in the right
// decimals, and how the history follows deposits from Starknet and ones too small to refund.
// Quotes are live (THORChain or Maya, Chainflip, NEAR's dry ones); NEAR's deposit address is
// made up here, so none is opened, and nothing is sent.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38813;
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

const ETH = { chainId: 1, token: '0x0000000000000000000000000000000000000000' };
const BTC = { chainId: 20000000000001, token: 'bitcoin' };
const ALL = ['socket', 'relay', 'across', 'tenet', 'kyberswap', 'velora', 'sushi', 'cow', 'debridge', 'near', 'maya', 'thorchain', 'chainflip', 'sunswap', 'haystack', 'mayan', 'jupiter', 'cetus', 'layerswap', 'rhino', 'avnu', 'fibrous', 'ekubo', 'stonfi', 'swapcoffee', 'dedust', 'lifi'];
const DOGE = { chainId: 30000000000003, token: 'doge' };
const DOGE_ADDRESS = 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'; // public
const BTC_ADDRESS = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'; // the first block's, public
const RECEIVER = '0x1111111254EEB25477B68fb85Ed929f73A960582'; // a public contract

const STUB = `(function(){ var real=window.fetch.bind(window), later=window.setTimeout.bind(window); window.__near=[]; window.__asked=[];
  // The history's six-second looks go by at once.
  window.setTimeout=function(f,ms){ return later(f,ms===6000?15:ms); };
  var json=function(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url; window.__asked.push(u);
    if(/1click.*\\/v0\\/tokens/.test(u)&&window.__tokensDown){ window.__tokensDown=false; return json({message:'busy'},503); }
    if(/1click.*\\/v0\\/quote/.test(u)){ var q=JSON.parse(o.body); window.__near.push(q); if(!q.dry) return json({quote:{depositAddress:'1BoatSLRHtKNngkdXEeobR76b53LETtpyT',amountIn:q.amount,amountOut:'1500000000000000000',minAmountOut:'1490000000000000000',deadline:q.deadline,timeEstimate:600}}); }
    if(/1click.*\\/v0\\/status/.test(u)) return json({status:window.__nearStatus||'PENDING_DEPOSIT'});
    if(/\\/tx\\/status\\//.test(u)) return json({stages:{inbound_observed:{completed:true},inbound_finalised:{completed:true},swap_status:{pending:false}}});
    return real(i,o); }; return true; })()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1300, webPreferences: { partition: 'deposit-' + Date.now(), backgroundThrottling: false } });
  const c = (js) => w.webContents.executeJavaScript(js);
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'));
    await c(STUB);
    const mount = (from, to, amount, ...services) => c(`if(window.__br) window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', disabled: ALL.filter((id) => !services.includes(id)), from, to, amount })}}}); true`);
    const cards = () => c(`[...document.querySelectorAll('.br-route')].map(r=>r.innerText.replace(/\\s+/g,' '))`);
    const text = () => c(`document.querySelector('.br-results').textContent.replace(/\\s+/g,' ')`);
    const settled = () => until(async () => /Updated/.test(await text()) && !/Asking/.test(await text()), 40000);
    const panel = () => c(`(document.querySelector('.br-deposit')||{}).innerText||''`);
    const type = (selector, value) => until(() => c(`(function(){ var i=document.querySelector(${JSON.stringify(selector)}); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`));
    const receiver = async () => { await until(() => c(`(function(){ var b=document.querySelector('.br-receiver-toggle input'); if(!b) return false; if(!b.checked) b.click(); return true; })()`)); await type('.br-side .br-address input', RECEIVER); await sleep(1000); await settled(); };
    const press = (label) => c(`(function(){ var b=[...document.querySelectorAll('button')].find(x=>${label}.test(x.innerText.trim())&&!x.disabled); if(!b) return false; b.click(); return true; })()`);

    // 1. NEAR: a list that failed once is asked for again; Bitcoin gets hours to confirm.
    await c('window.__tokensDown=true; true');
    await mount(BTC, ETH, '0.05', 'near'); await settled();
    const down = await text();
    await press('/^Refresh$/'); await sleep(500); await settled();
    check("NEAR's coin list failed once: said so, and the next search has a quote", /NEAR Intents: .*503/.test(down) && /NEAR Intents via/.test((await cards())[0] || ''), (await cards())[0] || (await text()));
    await receiver();
    await until(() => press('/^Deposit$/'));
    await type('.br-deposit input', BTC_ADDRESS);
    await until(() => press('/^Get the deposit address$/'));
    let t = await until(async () => /Send exactly/.test(await panel()) && panel());
    const real = (await c('window.__near')).find((q) => !q.dry);
    const hours = (Date.parse(real.deadline) - Date.now()) / 3600e3;
    check('NEAR from Bitcoin: open for six hours, to be sent within half an hour', hours > 5.9 && hours <= 6 && /Send within (30|29) min/.test(t) && /The address closes on/.test(t), `${hours.toFixed(2)} h; ${(/Send within.*?lost/s.exec(t) || [t])[0]}`);
    await c(`document.querySelector('.br-modal').dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); true`); await sleep(300);
    check('a click beside the window does not take the address away', /Send exactly/.test(await panel()));
    await c(`window.__now=Date.now; Date.now=function(){ return window.__now.call(Date)+31*60000; }; true`);
    t = await until(async () => /Quote expired/.test(await panel()) && panel());
    check('after the timer the deposit can still be followed', !!t && /I sent it/.test(t) && /New quote/.test(t), t && t.slice(-200));
    await c(`Date.now=window.__now; true`);
    await press('/^I sent it/');
    check('…and is in the history', !!(await until(() => c(`(JSON.parse(localStorage.getItem('coinman.exchangeHistory')||'[]')[0]||{}).provider==='near'`))));
    await press('/^×$/');
    await c(`window.__nearStatus='SUCCESS'; true`);
    const end = () => c(`(JSON.parse(localStorage.getItem('coinman.exchangeHistory')||'[]')[0]||{}).status`);
    check('with its window closed the deposit is still followed to the end', !!(await until(async () => (await end()) === 'done', 10000)), await end());
    await c(`window.__nearStatus=''; true`);
    await mount(BTC, ETH, '0.000001', 'near'); await settled();
    check("NEAR's minimum is in bitcoins", /below the minimum of 0\.0000\d+ BTC/.test(await text()), (/NEAR Intents: [^:]*/.exec(await text()) || [])[0]);
    await c('window.__near=[]; true');
    await mount({ chainId: 137, token: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359' }, { chainId: 8453, token: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, '100', 'near'); await settled();
    const asset = (await c('window.__near'))[0]?.originAsset;
    const listed = (await (await fetch('https://1click.chaindefuser.com/v0/tokens')).json()).find((x) => x.assetId === asset);
    check('of two entries for one coin the current one is used', !!listed && !/deprecated/i.test(listed.symbol), `${asset} ${listed?.symbol}`);

    // 2. Zcash: the "rate" of THORChain and Maya is the whole fee.
    await mount({ chainId: 20000000000005, token: 'zcash' }, BTC, '5', 'thorchain', 'maya'); await settled();
    const zec = (await cards()).filter((x) => /Service fee/.test(x));
    check('Zcash: the network fee is cents, not hundreds of dollars', zec.length > 0 && zec.every((x) => Number(/Gas ~?\$([\d.,]+)/.exec(x)[1].replace(/,/g, '')) < 3), zec.map((x) => /(Maya|THOR)\S*/.exec(x)[0] + ' ' + /Gas \S+/.exec(x)[0]).join('; ') || (await text()));

    // 3. Electrum (4.5 and later) takes a script only as script(…).
    await mount(BTC, DOGE, '0.05', 'thorchain', 'maya'); await settled();
    await type('.br-addresses input', DOGE_ADDRESS); await sleep(1000); await settled();
    await until(() => press('/^Deposit$/'));
    t = await until(async () => (await c(`(document.querySelector('.br-deposit')||{}).textContent||''`)).match(/script\(OP_RETURN [0-9a-f]+\), 0/i), 40000);
    check('Electrum: "script(OP_RETURN …), 0", with the note on units', !!t && /mBTC at first/.test(await c(`document.querySelector('.br-deposit').textContent`)), t ? t[0].slice(0, 60) : (await panel()) || (await text()));
    await press('/^×$/');

    // 4. Chainflip: USDT of BNB Chain has 18 decimals.
    await mount(BTC, { chainId: 56, token: '0x55d398326f99059fF775485246999027B3197955' }, '0.1', 'chainflip'); await settled();
    await c(`[...document.querySelectorAll('.br-route button')].filter(b=>b.innerText==='Details').forEach(b=>b.click()); true`); await sleep(200);
    const payout = (await cards()).map((x) => /Sending the payout: \$([\d.,]+)/.exec(x)?.[1]).filter(Boolean);
    check('Chainflip to USDT on BNB Chain: the payout fee in dollars', payout.length ? payout.every((x) => Number(x.replace(/,/g, '')) < 50) : /Chainflip: /.test(await text()), payout.join('; ') || (/Chainflip: [^:]*/.exec(await text()) || [])[0]);

    // 5. The history: STRK sent to NEAR is NEAR's business; a deposit nobody can refund ends.
    const record = (id, over) => ({ id, createdAt: Date.now(), updatedAt: Date.now(), provider: 'near', providerName: 'NEAR Intents', via: '', from: { chainId: 30000000000006, chainName: 'Starknet', symbol: 'STRK', address: '0x1', decimals: 18, amount: '1' }, to: { chainId: 1, chainName: 'Ethereum', symbol: 'ETH', address: ETH.token, decimals: 18, expected: '1', min: '1' }, user: '', receiver: RECEIVER, txs: [{ step: 'deposit', hash: '0x' + '12'.repeat(32) }], status: 'pending', ...over });
    const list = [record('strk', { statusRef: { kind: 'near', depositAddress: '0x' + '12'.repeat(32) } }), record('small', { provider: 'thorchain', from: { chainId: 30000000000002, chainName: 'Litecoin', symbol: 'LTC', address: 'ltc', decimals: 8, amount: '1' }, txs: [{ step: 'swap', hash: 'ab'.repeat(32) }], statusRef: { kind: 'thorlike', provider: 'thorchain' } })];
    await c(`window.__nearStatus='REFUNDED'; localStorage.setItem('coinman.exchangeHistory', ${JSON.stringify(JSON.stringify(list))}); true`);
    await mount(BTC, ETH, '0.05', 'near');
    const status = (id) => c(`(function(){ var r=JSON.parse(localStorage.getItem('coinman.exchangeHistory')).find(x=>x.id==='${id}'); return r.status+' '+(r.detail||''); })()`);
    check('STRK sent to a NEAR address: refunded when NEAR says so', /^refunded/.test((await until(async () => /^(refunded|done|failed)/.test(await status('strk')) && status('strk'), 8000)) || ''), await status('strk'));
    check('a deposit too small to refund: failed, with the reason', /^failed.*did not cover/.test((await until(async () => /^failed/.test(await status('small')) && status('small'), 20000)) || ''), await status('small'));
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
