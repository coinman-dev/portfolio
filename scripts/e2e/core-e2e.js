// The comparison itself: fees counted in the coin of the network chosen now, no "no route"
// before the answers are in, a search nobody can answer ends, a receiver typed for one
// network is not kept for another, and the order of routes to a token without a price.
// deBridge and Relay are stubbed, and so are LI.FI's token lists (real addresses).
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38809;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, step = 150) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const full = url === '/br.html' ? path.join(__dirname, 'br.html') : url.startsWith('/modules/') ? path.join(process.env.FRONTEND || path.join(ROOT, 'frontend'), url) : null; // FRONTEND: bundles of another version
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const ZERO = '0x0000000000000000000000000000000000000000';
const USDC = { 1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 137: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 8453: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 42161: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' };
const UNPRICED = '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed';
const COIN = { 1: ['ETH', 1600], 137: ['POL', 0.1], 8453: ['ETH', 1600], 42161: ['ETH', 1600] };
const ALL = ['socket', 'relay', 'across', 'tenet', 'kyberswap', 'velora', 'sushi', 'cow', 'debridge', 'near', 'maya', 'thorchain', 'chainflip', 'sunswap', 'haystack', 'mayan', 'jupiter', 'cetus', 'layerswap', 'rhino', 'avnu', 'fibrous', 'ekubo', 'stonfi', 'swapcoffee', 'dedust', 'lifi'];
const only = (...ids) => ALL.filter((id) => !ids.includes(id));

/** deBridge's fixed fee is half a coin everywhere: $800 in ETH, $0.05 in POL. */
const STUB = `(function(){ var real=window.fetch.bind(window), coin=${JSON.stringify(COIN)}, usdc=${JSON.stringify(USDC)};
  var json=function(o){return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
  var wait=function(ms){return new Promise(function(r){setTimeout(r,ms);});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url, m;
    if((m=/li\\.quest\\/v1\\/tokens\\?chains=(\\d+)/.exec(u))&&coin[m[1]]){ await wait(window.__slowTokens||0); var id=Number(m[1]), t={}; t[id]=[{chainId:id,address:'${ZERO}',symbol:coin[id][0],name:coin[id][0],decimals:18,priceUSD:String(coin[id][1]),verificationStatus:'verified'},{chainId:id,address:usdc[id],symbol:'USDC',name:'USD Coin',decimals:6,priceUSD:'1',verificationStatus:'verified',coinKey:'USDC'}]; if(id===8453) t[id].push({chainId:id,address:'${UNPRICED}',symbol:'NOPRICE',name:'No price',decimals:18,priceUSD:'0',verificationStatus:'verified'}); return json({tokens:t}); }
    if(u.indexOf('dln.debridge.finance')>=0){ await wait(300); var p=new URL(u).searchParams, out=window.__out||p.get('srcChainTokenInAmount'); return json({estimation:{srcChainTokenIn:{approximateUsdValue:1000},dstChainTokenOut:{amount:out,recommendedAmount:out,recommendedApproximateUsdValue:window.__out?undefined:999},costsDetails:[]},fixFee:window.__out?'0':'500000000000000000',order:{approximateFulfillmentDelay:5},orderId:'0x1'}); }
    if(u.indexOf('api.relay.link/quote')>=0){ var q=JSON.parse(o.body); return json({requestId:'0x1',steps:[{id:'deposit',kind:'transaction',items:[],data:{}}],fees:{platform:{usd:'-0.1'}},originGas:{amountUsd:'0.2'},details:{currencyIn:{amount:q.amount,amountUsd:'1000'},currencyOut:{amount:window.__relayOut||q.amount,minimumAmount:window.__relayOut||q.amount,amountUsd:'990'},timeEstimate:4}}); }
    return real(i,o); }; return true; })()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'core-' + Date.now(), backgroundThrottling: false } });
  const c = (js) => w.webContents.executeJavaScript(js);
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'));
    await c(STUB);
    const mount = (settings) => c(`if(window.__br) window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', from: { chainId: 1, token: USDC[1] }, to: { chainId: 8453, token: USDC[8453] }, amount: '1000', ...settings })}}}); true`);
    const cards = () => c(`[...document.querySelectorAll('.br-route')].map(r=>r.innerText.replace(/\\s+/g,' '))`);
    const head = () => c(`document.querySelector('.br-results').innerText.replace(/\\s+/g,' ')`);
    const settled = () => until(async () => /Updated/.test(await head()) && !/Asking/.test(await head()));
    /** Picks a network and a coin in the window of one side. */
    const pick = async (side, chain, symbol) => {
      await c(`document.querySelectorAll('.br-pick')[${side}].click(); true`);
      await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-select__chain')].find(x=>x.querySelector('span:not(.br-logo):not(.br-tag)').innerText===${JSON.stringify(chain)}); if(!b) return false; b.click(); return true; })()`));
      await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-select__token')].find(x=>x.querySelector('.br-select__token-symbol').innerText.trim()===${JSON.stringify(symbol)}); if(!b) return false; b.click(); return true; })()`));
    };

    // 1. The fee in the network's coin, at its own price: from the first search, and after another network is chosen.
    await c('window.__slowTokens=600; true');
    await mount({ disabled: only('debridge') });
    await settled();
    const eth = (await cards())[0] || '';
    check('first search: half an ETH of fixed fee is $800', /Extra \$800\.00/.test(eth), eth || (await head()));
    await pick(0, 'Polygon', 'USDC');
    await until(async () => /Extra \$0\.05/.test((await cards())[0] || ''), 8000);
    const pol = (await cards())[0] || '';
    check('another network: the same half coin is $0.05 of POL, not an ETH price', /Extra \$0\.05/.test(pol), pol || (await head()));

    // 2. While a search is being prepared nothing says that there is no route.
    await c(`(function(){ var i=document.querySelector('.br-amount'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'2000'); i.dispatchEvent(new Event('input',{bubbles:true})); window.__said=[]; window.__watch=setInterval(function(){ window.__said.push(document.querySelector('.br-results').innerText); },25); return true; })()`);
    await until(async () => (await cards()).length && /Updated/.test(await head()) && (await c('window.__said.length')) > 30);
    const said = await c(`clearInterval(window.__watch); window.__said.filter(t=>/No service|No route yet/.test(t)).length+' of '+window.__said.length`);
    check('a new amount: never "no route" before the answers', /^0 of/.test(said), said);

    // 3. A search that no enabled service can answer comes to an end.
    await mount({ disabled: ['near'], privateSwap: true });
    const over = await until(async () => /No service has a route/.test(await head()) && !/Asking/.test(await head()), 8000);
    check('private swap with NEAR switched off: says so and can be refreshed', !!over && (await c(`![...document.querySelectorAll('.br-results__head button')].find(b=>b.innerText==='Refresh').disabled`)), await head());

    // 4. A receiver is for the network it was typed for.
    await mount({ disabled: only('debridge') });
    await until(() => c(`!!document.querySelector('.br-receiver-toggle input')`));
    await c(`document.querySelector('.br-receiver-toggle input').click(); true`);
    const typed = '0x1111111111111111111111111111111111111111';
    await until(() => c(`(function(){ var i=document.querySelector('.br-side .br-address input'); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${typed}'); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`));
    const receiver = () => c(`(document.querySelector('.br-side .br-address input')||{}).value`);
    await pick(1, 'Arbitrum', 'USDC'); await sleep(300);
    const kept = await receiver();
    await pick(1, 'Solana', 'USDC'); await sleep(300);
    await pick(1, 'Base', 'USDC'); await sleep(300);
    check('a receiver stays between EVM networks and goes with another kind', kept === typed && (await receiver()) === '', `${kept} → "${await receiver()}"`);

    // 5. No price for the coin received: the larger amount is first, whoever names dollars.
    await c(`window.__out='1905000000000000000000'; window.__relayOut='1900000000000000000000'; true`);
    await mount({ disabled: only('debridge', 'relay'), to: { chainId: 8453, token: UNPRICED } });
    await settled();
    const list = await cards();
    check('a token without a price: most received is the larger amount', list.length === 2 && /Most received/.test(list.find((x) => /1,905 NOPRICE/.test(x)) || '') && !/Most received/.test(list.find((x) => /1,900 NOPRICE/.test(x)) || ''), list.join(' | ') || (await head()));
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
