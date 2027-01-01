// Relay: `/quote/v3` with the user's key or the built-in one, and the old `/quote` when the
// built-in key is refused, all read into the same swap; what is sent to each; refusals in
// words; the status by its new address; the day the old quote is switched off. Relay's quotes are stubbed (in the two shapes its
// guide gives), the dry run on Ethereum is live, from a public wallet through a stand-in
// WalletConnect wallet; nothing is sent. Then one live quote with the built-in key.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38807;
const results = [];
/** Printed at once: a run that hangs still says how far it came. */
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`); console.log(results.at(-1)); };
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
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const HOLDER = '0xF977814e90dA44bFA03b6295A0616a897441aceC'; // a public exchange wallet
const DEPOSITORY = '0x4cd00e387622c35bddb9b4c962c136462338bc31';
const ETH = '0x0000000000000000000000000000000000000000';
const B_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const DONE = '0xfd2b18403ea3e311fd3cb44a3b0238dc85f45b18fa0c1ae4fa42c947297716a0'; // someone's finished transaction
const KEY = 'coinman-e2e-key';
const OTHERS = ['socket', 'across', 'tenet', 'kyberswap', 'velora', 'sushi', 'cow', 'debridge', 'near', 'maya', 'thorchain', 'chainflip', 'sunswap', 'haystack', 'mayan', 'jupiter', 'cetus', 'layerswap', 'rhino', 'avnu', 'fibrous', 'ekubo', 'stonfi', 'swapcoffee', 'dedust', 'lifi'];

// Relay's answers in both shapes. v3 refuses a field it does not know, as the real one does.
const STUB = `(function(){ var real=window.fetch.bind(window); window.__asked=[]; window.__stub=true; window.__to='${DEPOSITORY}'; window.__who=null; window.__status='success';
  var json=function(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json'}});};
  var known=['user','recipient','originChainId','destinationChainId','originCurrency','destinationCurrency','amount','tradeType','slippageTolerance'];
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(!window.__stub||u.indexOf('https://api.relay.link/')!==0||u.indexOf('/chains')>0) return real(i,o);
    if(u.indexOf('/intents/status')>=0){ window.__asked.push({u:u}); return json({status:window.__status,refundFailReason:window.__noRefund||null}); }
    var key=(o.headers||{})['x-api-key']||null, q=JSON.parse(o.body), v3=/\\/quote\\/v3$/.test(u); window.__asked.push({u:u,key:key,q:q});
    if(window.__fail&&!(window.__failV3&&!v3)) return json(window.__fail.b,window.__fail.s);
    if(v3&&key!=='${KEY}'&&!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(key||'')) return json({message:'Unauthorized: Check API Key or API session',errorCode:'UNAUTHORIZED_QUOTE'},401);
    var odd=Object.keys(q).filter(function(k){return known.indexOf(k)<0;}); if(v3&&odd.length) return json({message:'body/'+odd[0]+' is not allowed',errorCode:'INVALID_REQUEST_PARAMS'},400);
    var id='0x'+'cd'.repeat(32), tx={from:q.user,to:window.__to,data:'0x__NATIVE__'+q.user.slice(2).toLowerCase().padStart(64,'0')+'cd'.repeat(32),value:q.amount,chainId:q.originChainId};
    var usd=Number(q.amount)/1e18*(window.__eth||1600), out=Math.round((usd-0.5)*1e6);
    var details={sender:q.user.toLowerCase(),recipient:(window.__who||q.recipient).toLowerCase(),currencyIn:{amount:q.amount,amountUsd:String(usd)},currencyOut:{amount:String(out),minimumAmount:String(Math.round(out*0.995)),amountUsd:String(out/1e6)},timeEstimate:4};
    if(v3) return json({requestId:id,steps:[{id:'deposit',action:'x',description:'x',kind:'transaction',status:'incomplete',data:tx,check:{endpoint:'/intents/status/v3?requestId='+id,method:'GET'}}],fees:{execution:{usd:'-0.1'},swap:{usd:'0'},platform:{usd:'-0.4'},app:{usd:'0'},sponsored:{usd:'0'},currency:{}},originGas:{amountUsd:'0.25'},details:details});
    return json({steps:[{id:'deposit',kind:'transaction',requestId:id,items:[{status:'incomplete',data:tx,check:{endpoint:'/intents/status?requestId='+id,method:'GET'}}]}],fees:{gas:{amountUsd:'0.25'},relayer:{amountUsd:'0.5'},relayerGas:{amountUsd:'0.1'},relayerService:{amountUsd:'0.4'}},details:details}); };
  return fetch('https://coins.llama.fi/prices/current/coingecko:ethereum').then(function(r){return r.json();}).then(function(j){ window.__eth=j.coins['coingecko:ethereum'].price; return true; }); })()`.replace('__NATIVE__', '49290c1c'); // depositNative(address,bytes32)

const window_ = (name) => new BrowserWindow({ show: false, width: 1300, height: 1200, webPreferences: { partition: `relay-${name}-${Date.now()}`, backgroundThrottling: false } });

app.whenReady().then(async () => {
  try {
    fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
    const cm = window_('cm'); const wallet = window_('wallet');
    const c = (js) => cm.webContents.executeJavaScript(js); const v = (js) => wallet.webContents.executeJavaScript(js);
    await Promise.all([cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`), wallet.loadURL(`http://127.0.0.1:${PORT}/wallet.html`)]);
    await until(() => c('!!window.CoinmanWallet && !!window.CoinmanExchangeBestRate'));
    await c(STUB);
    await c(`window.__add=CoinmanWallet.addWallet().then(s=>s.address,e=>'ERR '+e.message); true`);
    const uri = await until(() => c(`(function(){ var out=''; (function walk(root){ root.querySelectorAll('*').forEach(function(el){ if(out) return; if(typeof el.uri==='string'&&el.uri.indexOf('wc:')===0) out=el.uri; if(el.shadowRoot) walk(el.shadowRoot); }); })(document); return out; })()`), 40000);
    await v(`startWallet(${JSON.stringify(uri)}, '${HOLDER}')`);
    check('the EVM wallet is connected', String(await c('window.__add')).toLowerCase() === HOLDER.toLowerCase());
    const mount = (more = {}, pair = { from: { chainId: 1, token: ETH }, to: { chainId: 8453, token: B_USDC }, amount: '0.5' }) => c(`if(window.__br&&window.__br.unmount)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__asked=[]; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', disabled: OTHERS, ...pair, ...more })}}}); true`);
    const card = () => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/· Relay via/.test(x.innerText)); return r?r.innerText.replace(/\\s+/g,' '):''; })()`);
    const reason = () => c(`[...document.querySelectorAll('.br-more .br-muted')].map(x=>x.textContent).find(x=>/^Relay: /.test(x))||''`);
    const settled = () => until(async () => (await card()) || (/Updated/.test(await c(`(document.querySelector('.br-results__head')||{}).innerText||''`)) && (await reason())), 40000);
    const panel = () => c(`(document.querySelector('.br-exec')||{}).innerText||''`);
    const open = async () => { await until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/· Relay via/.test(x.innerText)); var b=r&&[...r.querySelectorAll('button')].find(x=>x.innerText.trim()==='Swap'); if(!b||b.disabled) return false; b.click(); return true; })()`), 30000); return until(async () => { const t = await panel(); return !/Building the transaction/.test(t) && /Confirm|Swap now|Try again|Swap in|Sign|Cancel/.test(t) && /(imulat|refus|locked|different|another|went wrong|not )/i.test(t) && t; }, 45000); };
    const close = () => c(`(function(){ var b=[...document.querySelectorAll('.br-exec button')].find(x=>/^(Cancel|Close|×)$/.test(x.innerText.trim())&&!x.disabled); if(b) b.click(); return !!b; })()`);

    const busy = `window.__fail={s:429,b:{message:'limit',errorCode:'RATE_LIMITED'}}`;
    for (const [name, more, url, key] of [['own key: /quote/v3', { relayApiKey: KEY }, 'https://api.relay.link/quote/v3', KEY], ['built-in key busy: the old /quote', {}, 'https://api.relay.link/quote', null]]) {
      await c(`${key ? 'window.__fail=null' : busy + '; window.__failV3=true'}; true`);
      await mount(more);
      const text = await settled();
      const asked = await c(`window.__asked[${key ? 0 : 1}]`);
      check(`${name}, and the key where it belongs`, asked.u === url && asked.key === key && Object.keys(asked.q).length === 9, JSON.stringify(asked));
      check(`${name}: amount, Relay's own fee and gas read right`, /USDC/.test(text) && /Service fee 0\.0[45]\d*%/.test(text) && /Gas \$0\.25/.test(text) && /Time 4 s/.test(text), text);
      const t = (await open()) || (await panel());
      check(`${name}: the swap is built and dry-run on Ethereum`, /0\.5 ETH/.test(t) && t.toLowerCase().includes(DEPOSITORY.slice(0, 6)) && !/failed|refused|Blocked/i.test(t), t.slice(0, 700));
      if (key) {
        await sleep(900); fs.writeFileSync(path.join(__dirname, 'shots', 'relay-v3.png'), (await cm.webContents.capturePage()).toPNG());
        await v(`wallet.asked=[]; wallet.hashes=['${DONE}']; true`);
        await c(`document.querySelectorAll('.br-exec input[type=checkbox]').forEach(i=>{ if(!i.checked) i.click(); }); setTimeout(function(){ document.querySelector('.br-exec .br-btn--primary').click(); }, 300); true`);
        const sent = await until(() => v(`wallet.asked.find(a=>a.method==='eth_sendTransaction')`), 30000);
        check('the wallet gets the very deposit: contract, amount, network', !!sent && sent.chainId === 'eip155:1' && sent.params[0].to.toLowerCase() === DEPOSITORY && BigInt(sent.params[0].value) === 500000000000000000n, JSON.stringify(sent).slice(0, 300));
        const st = await until(() => c(`(window.__asked.find(a=>/intents/.test(a.u))||{}).u`), 40000);
        check('the transfer is followed by /intents/status/v3, without a key', st === `https://api.relay.link/intents/status/v3?requestId=0x${'cd'.repeat(32)}`, st);
      }
      await close();
    }
    await c(`window.__fail=null; window.__failV3=false; true`);
    await mount(); await settled();
    const first = await c('window.__asked');
    check('no key in the settings: the built-in one goes to /quote/v3, once', first.length === 1 && first[0].u.endsWith('/quote/v3') && /^[0-9a-f-]{36}$/.test(first[0].key || ''), first.map((a) => a.u).join(' '));
    // Another receiver in the answer: nothing to sign.
    await c(`window.__who='0x1111111111111111111111111111111111111111'; true`);
    await mount({ relayApiKey: KEY }); await settled();
    const other = (await open()) || (await panel());
    check('another receiver in the answer: refused', /different receiver/.test(other), other.slice(-200));
    await close();
    await c(`window.__who=null; window.__to='0x1111111111111111111111111111111111111111'; true`);
    await mount({ relayApiKey: KEY }); await settled();
    const stranger = (await open()) || (await panel());
    check('an unknown contract in the answer: refused', !/Simulated|you receive/i.test(stranger) && /(not|unknown|refus|block)/i.test(stranger), stranger.slice(-240));
    await close();
    await c(`window.__to='${DEPOSITORY}'; true`);

    // Refusals in words.
    await mount({ relayApiKey: 'wrong' }); await settled();
    check('a wrong key', /did not accept the API key/.test(await reason()), await reason());
    await c(`window.__fail={s:400,b:{message:'Chain Disabled',errorCode:'CHAIN_DISABLED'}}; true`);
    await mount({ relayApiKey: KEY }); await settled();
    check('a network switched off by Relay', /has switched this network off for now/.test(await reason()), await reason());
    await c(`${busy}; true`);
    await mount(); await settled();
    check('the built-in key and the old quote both throttled', /limits quotes by the built-in key/.test(await reason()) && (await c('window.__asked.length')) === 2, await reason());
    await mount({ relayApiKey: KEY }); await settled();
    check('own key throttled: nothing else is tried', /too many requests/.test(await reason()) && (await c('window.__asked.length')) === 1, await reason());
    await c(`window.__fail={s:401,b:{message:'Unauthorized: Check API Key or API session',errorCode:'UNAUTHORIZED_QUOTE'}}; window.__now=Date.now; Date.now=function(){ return Date.UTC(2027,1,23,1); }; true`);
    await mount(); await settled();
    check('from 23 February 2027 the old quote is not asked; a dead built-in key is named', /built-in Relay key no longer works/.test(await reason()) && (await c('window.__asked.length')) === 1, await reason());
    await c(`window.__fail=null; true`);
    await c(`Date.now=window.__now; true`);

    // A failed fill is not the end, unless Relay says that no refund will come.
    const record = (id) => ({ id, createdAt: Date.now(), updatedAt: Date.now(), provider: 'relay', providerName: 'Relay', via: 'Relay', from: { chainId: 1, chainName: 'Ethereum', symbol: 'ETH', address: ETH, decimals: 18, amount: '1' }, to: { chainId: 8453, chainName: 'Base', symbol: 'USDC', address: B_USDC, decimals: 6, expected: '1', min: '1' }, user: HOLDER, receiver: HOLDER, txs: [{ step: 'swap', hash: DONE }], explorer: 'https://etherscan.io', statusRef: { kind: 'relay', requestId: '0x' + 'cd'.repeat(32) }, status: 'pending' });
    const follow = async (status, noRefund) => {
      await c(`window.__status='${status}'; window.__noRefund=${JSON.stringify(noRefund)}; localStorage.setItem('coinman.exchangeHistory', ${JSON.stringify(JSON.stringify([record('r-' + status + noRefund)]))}); true`);
      await mount({ relayApiKey: KEY });
      await until(() => c(`window.__asked.some(a=>/intents/.test(a.u))`), 15000);
      await sleep(1200);
      return c(`(function(){ var r=JSON.parse(localStorage.getItem('coinman.exchangeHistory'))[0]; return r.status+' '+(r.detail||''); })()`);
    };
    const [failing, lost, back] = [await follow('failure', null), await follow('failure', 'AMOUNT_TOO_LOW_TO_REFUND'), await follow('refund', null)];
    check('status: failure waits for the refund; without one it is failed; refund is refunded', /^pending/.test(failing) && lost === 'failed AMOUNT_TOO_LOW_TO_REFUND' && /^refunded/.test(back), [failing, lost, back].join(' | '));

    // Live, with the built-in key, between two networks Relay keeps on today.
    await c(`window.__stub=false; true`);
    await mount({}, { from: { chainId: 43114, token: ETH }, to: { chainId: 59144, token: ETH }, amount: '20' });
    const live = await settled();
    check('live, with the built-in key: a quote, or the reason', /· Relay via.*Service fee/.test(live) || /switched this network off|limits quotes/.test(live), live);
  } catch (e) {
    check('run', false, e.stack);
  }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
