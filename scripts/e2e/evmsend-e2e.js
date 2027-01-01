// What happens to an EVM swap after it is signed: a node that stops answering is not a
// failed swap, one cancelled in the wallet is not done, a speed-up is followed by its new
// hash, a reverted one is failed, and a window closed on the way leaves it to the history.
// Also deBridge orders (live quotes: the sender can cancel, and is refunded; a quote that
// got old during the approval is renewed) and Relay's present contracts with an allowance
// given before. A public wallet through a stand-in WalletConnect wallet; nothing is sent:
// the answers of the nodes about "sent" transactions are made up here.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38811;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 480) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, step = 200) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let full = null;
  if (url === '/wallet.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body><script src="/wallet-side.js"></script></body></html>'); return; }
  if (['/chooser.html', '/wallet-side.js'].includes(url)) full = path.join(__dirname, url);
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const HOLDER = '0x5a52E96BAcdaBb82fd05763E25335261B270Efcb'; // a public exchange wallet
const RECEIVER = '0x1111111254EEB25477B68fb85Ed929f73A960582'; // a public contract
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
const B_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const DLN = '0xef4fb24ad0916217251f553c0596f8edc630eb66';
const PROXY = '0x5567954cd026cebfe486062cb75848e0f1c12e58'; // Relay's ApprovalProxy v3.2
const H = (c) => '0x' + c.repeat(32);
const ALL = ['socket', 'relay', 'across', 'tenet', 'kyberswap', 'velora', 'sushi', 'cow', 'debridge', 'near', 'maya', 'thorchain', 'chainflip', 'sunswap', 'haystack', 'mayan', 'jupiter', 'cetus', 'layerswap', 'rhino', 'avnu', 'fibrous', 'ekubo', 'stonfi', 'swapcoffee', 'dedust', 'lifi'];

/**
 * The nodes: `__mode[hash]` says what they know of a transaction: 'ok', 'reverted', 'silent'
 * (HTTP 429), 'none' (not in a block), 'cancelled' or 'repriced' (another one took its place).
 */
const STUB = `(function(){ var real=window.fetch.bind(window); window.__mode={}; window.__allow='0x0'; window.__liveSim=false; window.__order='Fulfilled'; window.__created=[]; window.__silent=0;
  var json=function(o,s){return new Response(JSON.stringify(o),{status:s||200,headers:{'content-type':'application/json'}});};
  var other='${H('ee')}', me='${HOLDER.toLowerCase()}', zero='0x'+'0'.repeat(64);
  var tx=function(hash,over){ return Object.assign({hash:hash,from:me,to:'${DLN}',nonce:'0x7',value:'0x0',input:'0x1234',gas:'0x5208',gasPrice:'0x1',maxFeePerGas:'0x1',maxPriorityFeePerGas:'0x1',type:'0x2',chainId:'0xa4b1',blockHash:null,blockNumber:null,transactionIndex:null,v:'0x0',r:'0x1',s:'0x1',accessList:[]},over||{}); };
  var receipt=function(hash,ok){ return {transactionHash:hash,status:ok?'0x1':'0x0',blockNumber:'0x10',blockHash:zero,transactionIndex:'0x0',from:me,to:'${DLN}',contractAddress:null,logs:[],logsBloom:'0x',gasUsed:'0x1',cumulativeGasUsed:'0x1',effectiveGasPrice:'0x1',type:'0x2'}; };
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(u.indexOf('/order/create-tx')>=0) window.__created.push(u);
    if(/dln\\/order\\/0x[0-9a-f]+\\/status/i.test(u)) return window.__order?json({status:window.__order}):json({errorMessage:'Order not found'},400);
    if(u.indexOf('api.relay.link/intents')>=0) return json({status:'pending'});
    if(u.indexOf('api.relay.link/quote')>=0){ var q=JSON.parse(o.body); return json({requestId:zero,steps:[{id:'swap',kind:'transaction',data:{from:q.user,to:'${PROXY}',data:'0x1234',value:'0',chainId:q.originChainId}}],fees:{platform:{usd:'0'}},originGas:{amountUsd:'0.01'},details:{recipient:q.recipient,currencyIn:{amount:q.amount,amountUsd:'50'},currencyOut:{amount:q.amount,minimumAmount:q.amount,amountUsd:'50'},timeEstimate:4}}); }
    if(!o||o.method!=='POST'||typeof o.body!=='string'||o.body.indexOf('"jsonrpc"')<0) return real(i,o);
    var r=JSON.parse(o.body), p=r.params||[], give=function(x){ return json({jsonrpc:'2.0',id:r.id,result:x}); };
    if(r.method==='eth_call'&&p[0]&&/^0xdd62ed3e/.test(p[0].data||'')) return give('0x'+BigInt(window.__allow).toString(16).padStart(64,'0'));
    // wagmi reads through Multicall3: one (success, bytes) pair in the answer.
    if(r.method==='eth_call'&&p[0]&&/^0xca11bde0/i.test(p[0].to||'')&&/dd62ed3e/.test(p[0].data||'')) return give('0x'+['20','1','20','1','40','20',BigInt(window.__allow).toString(16)].map(function(x){return x.padStart(64,'0');}).join(''));
    if(r.method==='eth_call'&&p[0]&&['${DLN}','${PROXY}'].indexOf(String(p[0].to).toLowerCase())>=0) return give('0x');
    if(r.method==='eth_simulateV1'&&!window.__liveSim) return give([{number:'0x10',calls:p[0].blockStateCalls[0].calls.map(function(){return {status:'0x1',returnData:'0x',gasUsed:'0x5208',logs:[]};})}]);
    var hash=typeof p[0]==='string'?p[0].toLowerCase():'', mode=window.__mode[hash];
    if(r.method==='eth_getTransactionReceipt'||r.method==='eth_getTransactionByHash'){ var rec=r.method==='eth_getTransactionReceipt';
      if(hash===other) return give(rec?receipt(other,true):tx(other));
      if(!mode) return real(i,o);
      if(mode==='silent'){ window.__silent++; return json({error:'rate limited'},429); }
      if(!rec) return give(tx(hash));
      return give(mode==='ok'?receipt(hash,true):mode==='reverted'?receipt(hash,false):null); }
    if(r.method==='eth_getBlockByNumber'&&p[1]===true){ var m=Object.values(window.__mode).pop(); return give({number:'0x10',hash:zero,parentHash:zero,timestamp:'0x1',nonce:'0x0',gasLimit:'0x1',gasUsed:'0x1',baseFeePerGas:'0x1',difficulty:'0x0',size:'0x1',totalDifficulty:'0x0',transactions:m==='repriced'?[tx(other,{blockNumber:'0x10',blockHash:zero,maxFeePerGas:'0x9'})]:m==='cancelled'?[tx(other,{blockNumber:'0x10',blockHash:zero,to:me,input:'0x'})]:[]}); }
    return real(i,o); }; return true; })()`;

const window_ = (name) => new BrowserWindow({ show: false, width: 1300, height: 1200, webPreferences: { partition: `evmsend-${name}-${Date.now()}`, backgroundThrottling: false } });

app.whenReady().then(async () => {
  try {
    const cm = window_('cm'); const wallet = window_('wallet');
    const c = (js) => cm.webContents.executeJavaScript(js); const v = (js) => wallet.webContents.executeJavaScript(js);
    await Promise.all([cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`), wallet.loadURL(`http://127.0.0.1:${PORT}/wallet.html`)]);
    await until(() => c('!!window.CoinmanWallet && !!window.CoinmanExchangeBestRate'));
    await c(STUB);
    await c(`window.__add=CoinmanWallet.addWallet().then(s=>s.address,e=>'ERR '+e.message); true`);
    const uri = await until(() => c(`(function(){ var out=''; (function walk(root){ root.querySelectorAll('*').forEach(function(el){ if(out) return; if(typeof el.uri==='string'&&el.uri.indexOf('wc:')===0) out=el.uri; if(el.shadowRoot) walk(el.shadowRoot); }); })(document); return out; })()`), 40000);
    await v(`startWallet(${JSON.stringify(uri)}, '${HOLDER}')`);
    check('the EVM wallet is connected', String(await c('window.__add')).toLowerCase() === HOLDER.toLowerCase());

    const mount = (service) => c(`if(window.__br)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', disabled: ALL.filter((x) => x !== service), from: { chainId: 42161, token: USDC }, to: { chainId: 8453, token: B_USDC }, amount: '50' })}}}); true`);
    const panel = () => c(`(document.querySelector('.br-exec')||{}).innerText||''`);
    const buttons = () => c(`[...document.querySelectorAll('.br-exec button')].map(b=>b.innerText.trim()+(b.disabled?' (off)':'')).join(', ')`);
    const click = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-exec button')].find(x=>${label}.test(x.innerText.trim())); if(!b||b.disabled) return false; b.click(); return true; })()`);
    const open = async () => {
      await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-route button')].find(x=>x.innerText.trim()==='Swap'); if(!b||b.disabled) return false; b.click(); return true; })()`), 30000);
      return until(async () => /Simulat|Full simulation|Try again/.test(await panel() + await buttons()) && !/Building/.test(await panel()) && panel(), 45000);
    };
    const agree = async () => { await c(`document.querySelectorAll('.br-exec input[type=checkbox]').forEach(i=>{ if(!i.checked) i.click(); }); true`); await sleep(150); };
    const records = () => c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory')||'[]')`);
    /** Opens the window and signs the swap alone (the allowance is there); the nodes know of it what `mode` says. */
    const send = async (hash, mode) => {
      await c(`window.__allow='0xffffffffffff'; window.__mode={'${hash}':'${mode}'}; true`);
      await v(`wallet.asked=[]; wallet.hashes=['${hash}']; true`);
      await mount('debridge'); await open(); await agree(); await click('/^Swap$/');
      return until(() => v(`wallet.asked.some(a=>a.method==='eth_sendTransaction')`), 30000);
    };
    const shut = () => click('/^(Cancel|Close|×)$/');

    // 1. A live deBridge order for somebody else's address, dry-run on Arbitrum.
    await c('window.__liveSim=true; true');
    await mount('debridge');
    await until(() => c(`!!document.querySelector('.br-receiver-toggle input')`));
    await c(`document.querySelector('.br-receiver-toggle input').click(); true`);
    await until(() => c(`(function(){ var i=document.querySelector('.br-side .br-address input'); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${RECEIVER}'); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`));
    await sleep(1500);
    let t = await open();
    const made = new URL((await c('window.__created')).pop()).searchParams;
    check('deBridge: paid to the receiver, cancelled by and refunded to the sender', made.get('dstChainTokenOutRecipient') === RECEIVER && made.get('dstChainOrderAuthorityAddress') === HOLDER && made.get('srcAllowedCancelBeneficiary') === HOLDER, made.toString());
    check('…and the live order passes the check and the dry run', /Simulated from your wallet/.test(t) && t.includes(RECEIVER), t);
    check('the fee on top counts as a loss: 50 USDC ask for an agreement', /You receive [3-9]\.\d+% less/.test(t), (/You receive .*less/.exec(t) || [t])[0]);
    await shut();

    // 2. The approval takes 40 seconds: a new quote, agreed to anew. Then the nodes fall silent after the swap is sent.
    await c(`window.__liveSim=false; window.__allow='0x0'; window.__mode={'${H('a1')}':'ok','${H('a2')}':'silent'}; true`);
    await v(`wallet.asked=[]; wallet.hashes=['${H('a1')}','${H('a2')}']; true`);
    await mount('debridge'); await open(); await agree();
    const before = (await c('window.__created')).length;
    await c(`window.__now=Date.now; true`);
    await click('/^Approve and swap/');
    await until(() => v(`wallet.asked.length>=1`));
    await c(`Date.now=function(){ return window.__now.call(Date)+40000; }; window.__allow='0xffffffffffff'; true`);
    t = await until(async () => /so the quote was renewed/.test(await panel()) && panel(), 40000);
    check('a quote 40 s old after the approval is asked for again, and nothing was sent', !!t && (await c('window.__created')).length > before && (await v(`wallet.asked.filter(a=>a.method==='eth_sendTransaction').length`)) === 1, t || (await panel()));
    check('…with the agreement to the loss given anew', /Swap \(off\)/.test(await buttons()), await buttons());
    await c(`Date.now=window.__now; true`);
    await agree(); await click('/^Swap$/');
    await until(() => c('window.__silent>6'), 30000);
    t = await panel();
    check('nodes do not answer after the swap is sent: still waiting, no "Try again"', /waiting for the block/.test(t) && !/Try again/.test(await buttons()), `${await buttons()} | ${t.slice(-200)}`);
    check('…the record stays in progress', (await records())[0].status === 'pending', JSON.stringify((await records())[0].status));
    await c(`window.__mode['${H('a2')}']='ok'; true`);
    t = await until(async () => /the funds have arrived/.test(await panel()) && panel(), 30000);
    check('…and is done once they do', !!t && (await until(async () => (await records())[0].status === 'done')), t || (await panel()));
    await shut();

    // 3. Cancelled in the wallet.
    await send(H('b1'), 'cancelled');
    t = await until(async () => /cancelled or replaced in the wallet/.test(await panel()) && panel(), 30000);
    check('cancelled in the wallet: not "done"', !!t && !/arrived/.test(t) && (await until(async () => (await records())[0].status === 'cancelled')), t || (await panel()));
    await shut();

    // 4. Sped up in the wallet: followed by the hash that got into a block.
    await send(H('c1'), 'repriced');
    t = await until(async () => /the funds have arrived/.test(await panel()) && panel(), 30000);
    const fast = (await records())[0];
    check('sped up in the wallet: done, by its new hash', !!t && fast.txs.at(-1).hash === H('ee') && fast.txs.length === 1, JSON.stringify(fast.txs) + (t ? '' : await panel()));
    await shut();

    // 5. Reverted in the block.
    await send(H('d1'), 'reverted');
    t = await until(async () => /reverted/.test(await panel()) && panel(), 30000);
    check('reverted: failed, may be tried again', !!t && /Try again/.test(await buttons()) && (await until(async () => (await records())[0].status === 'failed')), t || (await panel()));
    await shut();

    // 6. Closed while on its way; it reverts later, which deBridge never hears of.
    await c('window.__order=null; true');
    await send(H('f1'), 'none');
    await until(async () => /waiting for the block/.test(await panel()));
    const closed = await shut();
    check('a sent swap may be left: the window closes', closed && !(await panel()) && (await records())[0].status === 'pending', await buttons());
    await c(`window.__br.unmount(); window.__mode={'${H('f1')}':'reverted'}; true`);
    await mount('debridge');
    check('…and it ends as failed when it reverts', !!(await until(async () => (await records())[0].status === 'failed', 20000)), JSON.stringify((await records())[0]).slice(-200));

    // …also when the app was closed: a record from before, followed by the history alone.
    const old = { ...(await records())[0], id: 'old', status: 'pending', detail: undefined };
    await c(`window.__br.unmount(); localStorage.setItem('coinman.exchangeHistory', ${JSON.stringify(JSON.stringify([old]))}); true`);
    await mount('debridge');
    const after = await until(async () => { const r = (await records()).find((x) => x.id === 'old'); return r?.status === 'failed' && r; }, 20000);
    check('…and so does the history after a restart', !!after && after.detail === 'the swap transaction reverted', JSON.stringify((await records()).find((x) => x.id === 'old')).slice(-120));

    // 7. Relay with an allowance given before names no approval.
    await c(`window.__allow='0xffffffffffff'; true`);
    await mount('relay');
    t = await open();
    check("Relay's present contract, with the allowance already there: accepted", /on Relay's published list/.test(t) && /Simulated from your wallet/.test(t), t || (await c(`document.querySelector('.br-results').innerText`)));
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
