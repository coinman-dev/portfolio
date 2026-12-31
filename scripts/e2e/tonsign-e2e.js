// Swaps from TON signed in OneKey: the real CoinMan page with a stand-in OneKey, which
// records what it is asked to sign and sends nothing. Balances, quotes and dry runs are
// live, on a public wallet picked from the latest DEX swaps. Then what the services
// return is tampered with: every change must be refused before OneKey is asked.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const { execFileSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38788;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 700) : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
// The page as published with v0.9.6: it has the networks, not TON signing.
const previous = execFileSync('git', ['show', 'v0.9.6-beta:pages/onekey/onekey.js'], { cwd: ROOT, maxBuffer: 1 << 24 });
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

const USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const E_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const RECEIVER = '0x1111111111111111111111111111111111111111';
const DEPOSITORY = 'EQCrdGsDTqA2t6xRR4N6V4J705F7w_VQbUdHnofsh-8lVIPs';
const STRANGER = 'EQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN76E-';
const TON = 30000000000007;
const tc = async (p) => { for (let i = 0; i < 4; i++) { const r = await fetch('https://toncenter.com/api/v3' + p); if (r.ok) return r.json(); await sleep(1500); } throw new Error('toncenter ' + p); };

/** Public wallets from the latest swaps: one with coins, one that also holds USDT. */
async function publicWallets() {
  const actions = (await tc('/actions?action_type=jetton_swap&limit=300&sort=desc')).actions;
  await sleep(1200);
  const owners = [...new Set(actions.map((a) => a.details?.sender).filter(Boolean))].slice(0, 60);
  const states = (await tc('/walletStates?' + owners.map((o) => 'address=' + encodeURIComponent(o)).join('&'))).wallets.filter((w) => w.status === 'active' && /^wallet v[45]/.test(w.wallet_type || '') && w.seqno < 1000);
  await sleep(1200);
  const jettons = (await tc('/jetton/wallets?limit=200&jetton_address=' + USDT + '&' + states.map((w) => 'owner_address=' + encodeURIComponent(w.address)).join('&'))).jetton_wallets;
  await sleep(1200);
  // The fullest ones and not bots (few transactions so far): their owners go on trading while this runs.
  const holds = (w) => jettons.some((j) => j.owner === w.address);
  const coins = states.filter((w) => Number(w.balance) > 14e9).sort((a, b) => holds(b) - holds(a) || Number(b.balance) - Number(a.balance))[0];
  const usdt = jettons.filter((j) => Number(j.balance) > 6e6 && Number(states.find((w) => w.address === j.owner)?.balance) > 2.5e9).sort((a, b) => Number(b.balance) - Number(a.balance))[0];
  return { coins: coins?.address, coinsUsdtWallet: jettons.find((j) => j.owner === coins?.address)?.address, usdt: usdt?.owner };
}

// Tampering and stubs in CoinMan's window. The dry run stays live; the finished
// transaction is not on the network, so its trace is answered with the dry run's.
const STUB = `(function(){ var log=console.error.bind(console); console.error=function(){ log([].map.call(arguments,function(x){ return x instanceof Error ? x.stack : typeof x==='object' ? JSON.stringify(x) : String(x); }).join(' ')); };
  var real=window.fetch.bind(window); window.__sim=null; window.__asked=[]; window.__tamper=null; window.__relayTo='${DEPOSITORY}';
  var json=function(o){return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(u.indexOf('/v3/traces?msg_hash=')>=0){ window.__asked.push(decodeURIComponent(/msg_hash=([^&]+)/.exec(u)[1])); return json({traces:[Object.assign({},window.__sim,{is_incomplete:false,trace_info:{trace_state:'complete'}})]}); }
    if(u.indexOf('api.relay.link/intents/status')>=0) return json({status:'success'});
    if(u.indexOf('api.relay.link/quote')>=0){ var q=JSON.parse(o.body); if(q.originChainId===224235520) return json({details:{recipient:q.recipient,currencyIn:{amountUsd:'7'},currencyOut:{amount:'6950000',minimumAmount:'6900000',amountUsd:'6.95'}},fees:{},steps:[{id:'deposit',kind:'transaction',requestId:'0x'+'ab'.repeat(32),items:[{data:{messages:[{to:window.__relayTo,value:q.amount,body:'te6cckEBAQEASAAAjAAAAAAweDc0MTBhOTY3NTEwMDc3OGNkOTYzMzFjOWRkYTBjNDM0OTliZDVlNDU4MzhjZWI5NzQ4ZTQ3ZDliN2JiNTQwNTBZpYpt'}]}}]}]}); }
    var r=await real(i,o);
    if(u.indexOf('emulateTonConnect')>=0&&r.ok){ window.__sim=await r.clone().json(); if(window.__failFirst){ window.__failFirst=false; var f=await r.json(); (f.actions||[]).forEach(function(a){ if(a.type==='jetton_swap') a.success=false; }); return json(f); } }
    if(u.indexOf('swap.coffee/v1/route')>=0&&JSON.parse(o.body).max_length===2) window.__direct=(window.__direct||0)+1;
    if(u.indexOf('/v2/route/transactions')>=0&&window.__tamper){ var b=await r.json(); var t=b.transactions[0]; var k=window.__tamper; if(k==='more') t.value=String(BigInt(t.value)+5000000000n); else if(k==='stranger'){ t.address='${STRANGER}'; delete t.cell; } else t.address=k; return json(b); }
    return r; }; return true; })()`;

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'ts-cm-' + Date.now(), backgroundThrottling: false } });
  const page = new BrowserWindow({ show: false, webPreferences: { partition: 'ts-page-' + Date.now(), contextIsolation: false, sandbox: false, backgroundThrottling: false, preload: path.join(__dirname, 'mock-onekey-preload.js') } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const p = (js) => page.webContents.executeJavaScript(js);
  const errors = [];
  cm.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m|Failed to load|CORS|"level":50/i.test(m)) errors.push(m.slice(0, 500)); });
  const mount = (from, to, amount, more = '') => c(`if(window.__br&&window.__br.unmount)window.__br.unmount(); document.getElementById('br').innerHTML=''; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:{lang:'en',from:{chainId:${from[0]},token:'${from[1]}'},to:{chainId:${to[0]},token:'${to[1]}'},amount:'${amount}'${more}}}}); true`);
  /** The Swap button of a service's card in "Swap here". */
  const swapButton = (name, click) => c(`(function(){ var s=[...document.querySelectorAll('.br-section')].find(x=>/Swap here/.test((x.querySelector('.br-section__head')||{}).innerText||'')); if(!s) return null; var r=[...s.querySelectorAll('.br-route')].find(x=>x.innerText.indexOf('· ${name} via')>=0); if(!r) return null; var b=[...r.querySelectorAll('button')].find(x=>x.innerText.trim()==='Swap'); if(!b) return null; ${click ? 'b.click();' : ''} return { disabled: b.disabled, title: b.title || r.innerText }; })()`);
  const panel = () => c(`(document.querySelector('.br-ton')||{}).innerText||''`);
  const press = async (label, ms = 45000) => { if (!(await until(() => has(label), ms))) throw new Error(`no "${label}" button: ` + (await panel()).slice(-300)); return button(label); };
  const button = (label) => c(`(function(){ var b=[...document.querySelectorAll('.br-ton button')].find(x=>x.innerText.trim()==='${label}'); if(!b) return false; b.click(); return true; })()`);
  const has = (label) => c(`[...document.querySelectorAll('.br-ton button')].some(x=>x.innerText.trim()==='${label}')`);
  const openPanel = async (name) => {
    const b = await until(async () => { const x = await swapButton(name); return x && !x.disabled && x; }, 45000);
    if (!b) return `not enabled: ${JSON.stringify(await swapButton(name))}`;
    await swapButton(name, true);
    return (await until(async () => { const t = await panel(); return /Swap in OneKey|Try again/.test(t) && !/Building the transaction/.test(t) && t; }, 60000)) || (await panel());
  };
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  try {
    fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
    const [found] = await Promise.all([publicWallets(), cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`)]);
    check('test wallets found', found.coins && found.usdt, JSON.stringify(found));
    await until(() => c('!!window.CoinmanOneKey && !!window.AppOneKey'));
    await c(STUB);
    // 1. The page as it is published today: TON routes are there, signing asks to reload the tab.
    const st = await c('CoinmanOneKey.connect()');
    await page.loadURL(st.link.replace('https://coinman-dev.github.io/portfolio/onekey/', `http://127.0.0.1:${PORT}/onekey-prev/`));
    await until(() => p(`!document.getElementById('ask').hidden`));
    await p(`window.__mock.ton='${found.coins}'; document.getElementById('ask-yes').click()`);
    await until(() => c(`CoinmanOneKey.getStatus().networksReady`), 40000);
    await c(`CoinmanOneKey.connectNetwork('ton')`);
    await mount([TON, 'ton'], [TON, USDT], '10');
    const old = await until(() => swapButton('swap.coffee'), 45000);
    check('page not updated yet: Swap is off and says to reload the tab', old?.disabled && /reload the CoinMan tab/.test(await c(`document.getElementById('br').innerText + [...document.querySelectorAll('.br-route button')].map(b=>b.title).join(' ')`)), JSON.stringify(old));
    // 2. The new page takes over the same connection.
    await page.loadURL(`http://127.0.0.1:${PORT}/onekey/`);
    await p(`window.__mock.ton='${found.coins}'; window.__mock.connected=true; true`);
    check('the new page adds TON signing to the existing connection', !!(await until(() => c(`CoinmanOneKey.getStatus().tonReady`), 40000)));
    // 3. GRAM → USDT by swap.coffee.
    let t = await openPanel('swap.coffee');
    await sleep(1200); // a hidden window paints late
    await shot('tonsign-review');
    check('swap.coffee: dry run from the account shows what arrives', /Simulated from your account: you receive [\d.]+ USDT/.test(t) && /Gas about/.test(t), t.slice(t.indexOf('Simulated')));
    check('the coin is named GRAM, the network TON', /10 GRAM/.test(t) && /on TON/.test(t));
    await p(`window.__mock.rejectNext=true`);
    await button('Swap in OneKey');
    check('declined in OneKey: nothing sent, said so', !!(await until(async () => /Cancelled in OneKey\. Nothing was sent/.test(await panel()), 20000)), await panel());
    check('a declined swap leaves no history', (await c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory')||'[]').length`)) === 0);
    await press('Try again');
    await press('Swap in OneKey');
    const done = await until(async () => { const x = await panel(); return /Done — the swap went through/.test(x) && x; }, 30000);
    check('confirmed: followed to "Done"', !!done, done || (await panel()));
    const sent = await p(`window.__mock.tonSent[window.__mock.tonSent.length-1]`);
    const total = sent.request.messages.reduce((n, m) => n + Number(m.amount), 0);
    check('OneKey got TON Connect\'s request: this account, mainnet, the amount plus gas', sent.method === 'sendTransaction' && sent.request.network === '-239' && /^UQ/.test(sent.request.from) && sent.request.messages.every((m) => /^EQ/.test(m.address) && m.payload) && total >= 10e9 && total <= 11.5e9 && sent.request.valid_until * 1000 > Date.now(), JSON.stringify(sent).slice(0, 240));
    const rec = await c(`JSON.parse(localStorage.getItem('coinman.exchangeHistory'))[0]`);
    const asked = await c(`window.__asked[0]`);
    check('history: completed, followed by the signed message\'s hash', rec.status === 'done' && rec.from.symbol === 'GRAM' && rec.statusRef.kind === 'ton' && Buffer.from(asked, 'base64').toString('hex') === rec.txs[0].hash, JSON.stringify(rec.txs));
    await button('Close');
    // A route whose dry run fails is built again through the pair's own pools.
    await c(`window.__failFirst=true; window.__direct=0; true`);
    const re = await openPanel('swap.coffee');
    check('a route that fails its dry run is replaced by a direct one, and says so', /would not go through in the dry run; this one/.test(re) && /you receive [\d.]+ USDT/.test(re) && (await c('window.__direct')) === 1, re.slice(re.indexOf('Route')));
    await button('Cancel');
    t = await openPanel('DeDust');
    check('DeDust: dry run from the account shows what arrives', /you receive [\d.]+ USDT/.test(t) && (await has('Swap in OneKey')), t.slice(t.indexOf('Route')));
    await button('Cancel');
    // 4. Tampered answers.
    const asks = () => p(`window.__mock.tonSent.length`);
    const before = await asks();
    const tampered = async (name, how, want) => {
      await c(`window.__tamper=${JSON.stringify(how)}; true`);
      const x = await openPanel('swap.coffee');
      check(name, want.test(x) && !(await has('Swap in OneKey')), x.slice(-240));
      await button('Cancel');
      await c(`window.__tamper=null; true`);
    };
    await tampered('5 GRAM more than asked: refused', 'more', /is for another amount/);
    await tampered('the coins sent to a stranger: the dry run stops it', 'stranger', /nothing will be sent: less than the minimum would arrive/);
    if (found.coinsUsdtWallet) await tampered('an order to the account\'s own USDT wallet: refused', found.coinsUsdtWallet, /spend a token that is not being sold/);
    else check('an order to the account\'s own USDT wallet: refused', false, 'no test wallet with USDT this time');
    // 5. OneKey switched to another account after the check.
    await openPanel('swap.coffee');
    await p(`window.__mock.ton='0:'+'7'.repeat(64); true`);
    await button('Swap in OneKey');
    check('another account chosen in OneKey: refused by the page', !!(await until(async () => /another TON account/.test(await panel()), 20000)), (await panel()).slice(-200));
    check('OneKey was not asked for any of these', (await asks()) === before);
    await button('Cancel');
    await p(`window.__mock.ton='${found.coins}'; true`);
    // 6. GRAM → USDC on Ethereum by Relay.
    await mount([TON, 'ton'], [1, E_USDC], '10');
    await until(() => c(`!!document.querySelector('.br-receiver-toggle input')`));
    await c(`document.querySelector('.br-receiver-toggle input').click(); true`);
    await until(() => c(`(function(){var i=document.querySelector('.br-side .br-address input'); if(!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'${RECEIVER}'); i.dispatchEvent(new Event('input',{bubbles:true})); return true;})()`));
    t = await openPanel('Relay');
    check('Relay: the deposit is dry-run, the receiver shown', /the deposit goes through/.test(t) && t.includes(RECEIVER), t.slice(-260));
    await button('Swap in OneKey');
    check('Relay: sent and followed to the payout', !!(await until(async () => /Done — the swap went through/.test(await panel()), 30000)), (await panel()).slice(-200));
    const relaySent = await p(`window.__mock.tonSent[window.__mock.tonSent.length-1].request.messages`);
    check('Relay: exactly the amount to its contract', relaySent.length === 1 && relaySent[0].address === DEPOSITORY && relaySent[0].amount === '10000000000', JSON.stringify(relaySent).slice(0, 200));
    await button('Close');
    await c(`window.__relayTo='${STRANGER}'; true`);
    t = await openPanel('Relay');
    check('Relay with another deposit address: refused', /not its TON contract/.test(t) && !(await has('Swap in OneKey')), t.slice(-200));
    await button('Cancel');
    // 7. USDT → GRAM: an order to the account's own USDT wallet for exactly the amount.
    await p(`window.__mock.ton='${found.usdt}'; true`);
    await c(`CoinmanOneKey.connectNetwork('ton')`);
    await mount([TON, USDT], [TON, 'ton'], '5');
    t = await openPanel('swap.coffee');
    check('USDT → GRAM: dry run shows GRAM arriving', /you receive [\d.]+ GRAM/.test(t) && /it sends exactly the amount/.test(t), t.slice(t.indexOf('Contract')));
    await button('Cancel');
    check('no script errors', errors.length === 0, errors.join(' | '));
  } catch (e) { check('no exception', false, e.stack); }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
