// TON (coin renamed Gram, GRAM) in Best Rate, against the live services: routes within
// TON (STON.fi, swap.coffee, DeDust) and to other networks (STON.fi, Relay), site links
// with the pair, the jetton list, the address check, and Relay's key and throttling
// (stubbed). Pairs run in parallel windows, about a minute in all. The address is a
// made-up account, nobody's.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38787;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 400) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const full = url === '/br.html' ? path.join(__dirname, 'br.html') : url.startsWith('/modules/') ? path.join(ROOT, 'frontend', url) : null;
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const ME = 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7';
const J_USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const J_NOT = 'EQAvlWFDxGF2lXm67y4yzC17wYKD9A0guwPkMs1gOsM__NOT';
const E_USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const TON = 30000000000007;
const coin = (chainId, token) => ({ chainId, token });

const errors = [];
async function open(settings, prepare = 'true') {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'ton-' + Math.random(), backgroundThrottling: false } });
  w.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m|Failed to load|CORS|coingecko/i.test(m)) errors.push(m.slice(0, 200)); });
  await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
  const c = (js) => w.webContents.executeJavaScript(js);
  await c(`window.__urls=[]; window.AppBridge={invoke:function(cmd,a){if(cmd==='open_url')window.__urls.push(a.url);return Promise.resolve(null);}}; ${prepare}`);
  await until(() => c('!!window.CoinmanExchangeBestRate'));
  await c(`CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:${JSON.stringify({ lang: 'en', addresses: { TON: ME }, ...settings })}}, onSettingsChange:function(s){window.__saved=s;}}); true`);
  return { w, c };
}
/** Waits for every service, unfolds the lists, returns the cards and the reasons. */
async function read(c) {
  await until(() => c(`/Updated/.test((document.querySelector('.br-results__head')||{}).innerText||'')`), 50000);
  for (let i = 0; i < 3; i++) await c(`[...document.querySelectorAll('.br-results button')].filter(b=>/^(Show|All|More)|\\bmore\\b/i.test(b.innerText)).forEach(b=>b.click()); document.querySelectorAll('.br-results details').forEach(d=>d.open=true); true`);
  return c(`({ cards:[...document.querySelectorAll('.br-route')].map(r=>r.innerText.replace(/\\s*\\n\\s*/g,' | ')), fails:[...document.querySelectorAll('.br-more .br-muted')].map(x=>x.textContent) })`);
}
const link = (c, name, site) => c(`(function(){var r=[...document.querySelectorAll('.br-route')].find(x=>x.innerText.indexOf(${JSON.stringify(name)})>=0&&[...x.querySelectorAll('button')].some(b=>b.innerText.indexOf(${JSON.stringify(site)})>=0)); if(!r) return ''; [...r.querySelectorAll('button')].find(b=>b.innerText.indexOf(${JSON.stringify(site)})>=0).click(); return window.__urls[window.__urls.length-1]||'';})()`);
const row = (r, name) => [...r.cards, ...r.fails].find((x) => x.includes(name)) || '';

const cases = {
  async within() {
    const { w, c } = await open({ from: coin(TON, 'ton'), to: coin(TON, J_USDT), amount: '500' });
    const r = await read(c);
    for (const n of ['STON.fi', 'swap.coffee', 'DeDust']) check(`GRAM → USDT within TON: ${n} quotes`, r.cards.some((x) => x.includes(`· ${n} via`)), r.cards.find((x) => x.includes(`· ${n} via`))?.slice(0, 130) || row(r, n));
    const usd = r.cards.map((x) => Number((/Net \$([\d.,]+)/.exec(x) || [])[1]?.replace(/,/g, ''))).filter(Boolean);
    check('the three agree within 1%', usd.length >= 3 && Math.max(...usd) / Math.min(...usd) < 1.01, usd.join(', '));
    const s = new URL(await link(c, 'STON.fi via', 'app.ston.fi') || 'http://none');
    check('STON.fi link has the pair and the amount', s.searchParams.get('in') === 'ton:GRAM' && s.searchParams.get('out') === 'ton:' + J_USDT && s.searchParams.get('in_amount') === '"500"', s.href);
    const k = new URL(await link(c, 'swap.coffee via', 'swap.coffee') || 'http://none');
    check('swap.coffee link has the pair and the amount', k.searchParams.get('ft') === 'GRAM' && k.searchParams.get('st') === J_USDT && k.searchParams.get('fa') === '500', k.href);
    const d = await link(c, 'DeDust via', 'dedust.io');
    check('DeDust link has the pair and the amount', d === `https://dedust.io/swap/GRAM/${J_USDT}?amount=500000000000`, d);
    fs.writeFileSync(path.join(__dirname, 'shots', 'ton-within.png'), (await w.webContents.capturePage()).toPNG());
  },
  async jetton() {
    const { c } = await open({ from: coin(TON, J_USDT), to: coin(TON, J_NOT), amount: '100' });
    const r = await read(c);
    check('USDT → NOT: at least two services quote a listed jetton', r.cards.filter((x) => /· (STON\.fi|swap\.coffee|DeDust) via/.test(x)).length >= 2, r.cards.map((x) => x.slice(0, 80)).join(' ## ') || r.fails.join(' ; ').slice(0, 300));
    await c(`document.querySelectorAll('.br-pick')[1].click(); true`);
    const list = await until(() => c(`(function(){var l=[...document.querySelectorAll('.br-select__token')].map(x=>x.innerText.replace(/\\s*\\n\\s*/g,' '));return l.length>10&&l;})()`), 15000);
    check('the TON list has the coin first, USDT and the jettons', !!list && /^GRAM\b/.test(list[0]) && list.some((x) => /^USDT/.test(x)) && list.some((x) => /^DOGS/.test(x)) && list.length > 25, list && `${list.length}: ${list.slice(0, 6).join(', ')}`);
    const search = (text) => c(`(function(){var i=document.querySelectorAll('.br-select input')[1];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(text)});i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await search('gram');
    check('searching "gram" finds TON\'s coin', !!(await until(() => c(`/Toncoin/.test((document.querySelector('.br-select__token')||{}).innerText||'')`), 5000)));
  },
  async out() {
    const { c } = await open({ from: coin(TON, 'ton'), to: coin(1, E_USDC), amount: '500' });
    const r = await read(c);
    const s = r.cards.find((x) => x.includes('· STON.fi via')) || '';
    check('TON → USDC (Ethereum): STON.fi quotes', !!s, s.slice(0, 260) || row(r, 'STON.fi'));
    check('its 0.1% fee is shown', /Service fee 0\.10?%/.test(s.replace(/ \| /g, ' ')), s.slice(-160));
    check('TON → USDC: Relay quotes or says why not', r.cards.some((x) => x.includes('· Relay via')) || /Relay limits quotes by the built-in key|switched this network off/.test(row(r, 'Relay')) || /Relay via/.test(row(r, 'Relay')), row(r, 'Relay').slice(0, 160));
  },
  async into() {
    const { c } = await open({ from: coin(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'), to: coin(TON, 'ton'), amount: '500' });
    const r = await read(c);
    check('USDC (Base) → TON: STON.fi quotes', r.cards.some((x) => x.includes('· STON.fi via')), row(r, 'STON.fi').slice(0, 160));
    const s = new URL(await link(c, 'STON.fi via', 'app.ston.fi') || 'http://none');
    check('STON.fi cross-chain link names both networks', s.searchParams.get('in') === 'base:0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' && s.searchParams.get('out') === 'ton:GRAM', s.href);
    const type = (v) => c(`(function(){var i=[...document.querySelectorAll('.br-address')].find(x=>/TON address/.test(x.innerText)).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(v)});i.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await type('UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJKA');
    check('a TON address with a wrong checksum is flagged', !!(await until(() => c(`/Not a valid TON address/.test(document.getElementById('br').innerText)`), 5000)));
  },
  async usdt() {
    const { c } = await open({ from: coin(1, '0xdAC17F958D2ee523a2206206994597C13D831ec7'), to: coin(TON, J_USDT), amount: '500' });
    const r = await read(c);
    for (const n of ['STON.fi', 'Rhino.fi']) check(`USDT (Ethereum) → USDT (TON): ${n} quotes`, r.cards.some((x) => x.includes(`· ${n} via`)), row(r, n).slice(0, 140));
  },
  // Relay's key and throttling, with its answers stubbed: no quota is spent.
  async relay() {
    const stub = `(function(){var real=window.fetch.bind(window);window.__keys=[];window.fetch=function(i,o){var u=typeof i==='string'?i:i.url;if(u.indexOf('api.relay.link/quote')<0)return real(i,o);var k=(o.headers||{})['x-api-key']||null;window.__keys.push(k);var b=k==='good'?{details:{currencyOut:{amount:'349000000',amountUsd:'349'},currencyIn:{amountUsd:'350'}},fees:{}}:k?{message:'Invalid API key'}:{message:'limit',errorCode:'RATE_LIMITED'};return Promise.resolve(new Response(JSON.stringify(b),{status:k==='good'?200:k?401:429,headers:{'content-type':'application/json'}}));};return true;})()`;
    const base = { from: coin(TON, 'ton'), to: coin(1, E_USDC), amount: '500', disabled: ['near', 'stonfi', 'layerswap', 'rhino'] };
    const [none, bad, good] = await Promise.all([{}, { relayApiKey: 'bad' }, { relayApiKey: 'good' }].map(async (k) => { const o = await open({ ...base, ...k }, stub); return { ...o, r: await read(o.c) }; }));
    check('Relay with the built-in key, throttled: says to wait or add a key', /Relay limits quotes by the built-in key/.test(row(none.r, 'Relay')), row(none.r, 'Relay'));
    check('Relay with a wrong key: says the key was not accepted', /did not accept the API key/.test(row(bad.r, 'Relay')), row(bad.r, 'Relay'));
    check('Relay with a key: sent, and the quote shown', (await good.c('window.__keys[0]')) === 'good' && good.r.cards.some((x) => x.includes('· Relay via')), row(good.r, 'Relay').slice(0, 100));
    await none.c(`document.querySelector('.br-icon-btn, [aria-label="Settings"]').click(); true`);
    const typed = await until(() => none.c(`(function(){var l=[...document.querySelectorAll('.br-settings__key')].find(x=>/Relay API key/.test(x.innerText));if(!l)return false;var i=l.querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'good');i.dispatchEvent(new Event('input',{bubbles:true}));return i.type;})()`), 5000);
    const kept = await until(() => none.c(`JSON.stringify(window.__saved||{}).indexOf('"relayApiKey":"good"')>=0`), 5000);
    check('the key field hides the key, saves it and asks Relay again with it', typed === 'password' && !!kept && !!(await until(() => none.c(`window.__keys.indexOf('good')>=0`), 15000)), `${typed} ${kept}`);
  },
};

app.whenReady().then(async () => {
  await Promise.all(Object.entries(cases).map(async ([name, run], i) => {
    await sleep(i * 700);
    try { await run(); } catch (e) { check(`${name}: no exception`, false, e.stack); }
  }));
  check('no script errors', errors.length === 0, errors.join(' | '));
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
