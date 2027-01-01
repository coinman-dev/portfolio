// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38783;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const TEST_STARKNET = '0x0' + '1234abcd'.repeat(7) + '1234567';

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  let full = null;
  if (url === '/saved-chooser.html') full = path.join(__dirname, 'saved-chooser.html');
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey-old')) full = path.join(__dirname, 'old-page', url.replace(/^\/onekey-old\/?/, '') || 'index.html');
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : full.endsWith('.json') ? 'application/json' : full.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const LTC = 'LWHyvr3h1cBi3yTd5SY93qfJDKTjDV83LN';
const DOGE = 'D8T7ksYXFWxjYPvTsRTk3KWhoSAH3r8ydL';
const DASH = 'XTestDashAddress111111111111111111';
app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'saved-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const errors = [];
  cm.webContents.on('console-message', (e) => { const m = e.message || ''; if ((e.level === 'error' || e.level === 3) && !/favicon|ERR_|walletconnect|Reown|appkit|w3m/i.test(m)) errors.push(m.slice(0, 200)); });
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  const typeInto = (sel, value) => c(`(function(){ var i=${sel}; var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const button = () => c(`(document.querySelector('.br-wallet')||{}).innerText || ''`).then((s) => s.replace(/\s+/g, ' ').trim());
  const field = (name) => `[...document.querySelectorAll('.br-address')].find(x=>/${name} address/.test(x.innerText))`;
  const openMenu = async () => { if (!(await c(`!!document.querySelector('.br-wallet-pop')`))) await c(`document.querySelector('.br-wallet').click()`); return until(() => c(`!!document.querySelector('.br-wallet-pop')`), 3000); };
  const savedRows = () => c(`JSON.stringify([...document.querySelectorAll('.br-saved-row .br-wallet-row')].map(r=>({ text: r.innerText.replace(/\\s+/g,' ').trim(), on: r.classList.contains('is-on'), pair: r.classList.contains('is-pair') })))`).then(JSON.parse);
  const lastStore = () => c(`(function(){ for (var i=window.__saves.length-1;i>=0;i--) if ('coinman.saved-addresses' in window.__saves[i]) return window.__saves[i]['coinman.saved-addresses']; return undefined; })()`);
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/saved-chooser.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate && !!window.CoinmanDash'), 30000);
    // 1. ETH → LTC: the Litecoin field points to My addresses.
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'en', from: { chainId: 1, token: '0x0000000000000000000000000000000000000000' }, to: { chainId: 30000000000002, token: 'ltc' }, amount: '0.05' } } }); true`);
    const hint = await until(() => c(`(function(){ var f=${field('Litecoin')}; return f && f.innerText.replace(/\\s+/g,' '); })()`), 30000);
    check('Litecoin field points to My addresses', !!hint && /keep your Litecoin addresses under the wallet button/.test(hint), hint);
    // 2. A typed address can be saved from the field.
    await typeInto(`${field('Litecoin')}.querySelector('input')`, LTC);
    const saveLink = await until(() => c(`(function(){ var f=${field('Litecoin')}; var b=f && [...f.querySelectorAll('button')].find(x=>/Save to My addresses/.test(x.innerText)); if (b) { b.click(); return true; } return false; })()`), 5000);
    check('"Save to My addresses" offered for a valid typed address', !!saveLink);
    const gone = await until(() => c(`!(${field('Litecoin')})`), 5000);
    check('the Litecoin field gives way to the saved address', !!gone);
    const btn1 = await until(async () => { const b = await button(); return /Litecoin/.test(b) && b; }, 5000);
    check('wallet button shows the saved Litecoin address', !!btn1 && /Litecoin LWHy/.test(btn1), btn1);
    await sleep(200);
    const stored1 = await lastStore();
    check('saved to data/wallets.json (wallet store)', !!stored1 && stored1.includes(LTC) && JSON.parse(stored1).use.ltc === LTC, stored1);
    // 3. The menu lists it, in use and marked as the pair's network.
    await openMenu();
    const rows1 = await savedRows();
    check('My addresses lists it in use, marked for this pair', rows1.length === 1 && rows1[0].on && rows1[0].pair && /^Litecoin LTC/.test(rows1[0].text), JSON.stringify(rows1));
    await sleep(600); await shot('saved-1-menu');
    // 4. Click stops using it: the field comes back with the typed address.
    await c(`document.querySelector('.br-saved-row .br-wallet-row').click()`);
    const back = await until(() => c(`(function(){ var f=${field('Litecoin')}; return f && f.querySelector('input').value; })()`), 5000);
    check('click stops using it; the field returns', back === LTC, back);
    // 5. Add form: wrong address refused, right one saved with its name.
    await openMenu();
    await c(`[...document.querySelectorAll('.br-wallet-pop button')].find(b=>/Add an address/.test(b.innerText)).click()`);
    await until(() => c(`!!document.querySelector('.br-saved-form')`), 3000);
    await c(`(function(){ var s=document.querySelector('.br-saved-form__net'); var set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(s,'doge'); s.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
    await typeInto(`document.querySelectorAll('.br-saved-form__input')[0]`, 'XnotDoge');
    await c(`document.querySelector('.br-saved-form button[type=submit]').click()`);
    const err = await until(() => c(`(document.querySelector('.br-saved-form__error')||{}).innerText`), 3000);
    check('a wrong Dogecoin address is refused', err === 'Not a valid Dogecoin address.', err);
    await typeInto(`document.querySelectorAll('.br-saved-form__input')[0]`, DOGE);
    await typeInto(`document.querySelectorAll('.br-saved-form__input')[1]`, 'Cold');
    await c(`document.querySelector('.br-saved-form button[type=submit]').click()`);
    const rows2 = await until(async () => { const r = await savedRows(); return r.length === 2 && r; }, 3000);
    check('Dogecoin address saved with its name, in use', !!rows2 && rows2.some((r) => /^Dogecoin Cold D8T7/.test(r.text) && r.on && !r.pair), JSON.stringify(rows2));
    // 6. Remove.
    await c(`[...document.querySelectorAll('.br-saved-row')].find(r=>/Dogecoin/.test(r.innerText)).querySelector('.br-saved-row__remove').click()`);
    const rows3 = await until(async () => { const r = await savedRows(); return r.length === 1 && r; }, 3000);
    check('× removes the address', !!rows3 && /Litecoin/.test(rows3[0].text), JSON.stringify(rows3));
    // 7. Dash is not offered here (Dash Core has its own section).
    await c(`[...document.querySelectorAll('.br-wallet-pop button')].find(b=>/Add an address/.test(b.innerText)).click()`);
    await until(() => c(`!!document.querySelector('.br-saved-form')`), 3000);
    const nets = await c(`[...document.querySelectorAll('.br-saved-form__net option')].map(o=>o.value).join(',')`);
    check('networks offered: Litecoin, Dogecoin, Bitcoin Cash, XRP (no Dash)', nets === 'ltc,doge,bch,XRPL', nets);
    await c(`[...document.querySelectorAll('.br-saved-form button')].find(b=>/Cancel/.test(b.innerText)).click()`);
    await c(`document.querySelector('.br-saved-row .br-wallet-row').click()`);
    await sleep(300);
    const stored2 = await lastStore();
    check('store has Litecoin in use again', !!stored2 && JSON.parse(stored2).use.ltc === LTC, stored2);
    // 8. Restart: the list comes back from the store.
    await cm.loadURL(`http://127.0.0.1:${PORT}/saved-chooser.html?store=` + encodeURIComponent(JSON.stringify({ 'coinman.saved-addresses': stored2 })));
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'ru', from: { chainId: 30000000000006, token: '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d' }, to: { chainId: 30000000000002, token: 'ltc' }, amount: '100000' } } }); true`);
    const btn2 = await until(async () => { const b = await button(); return /Litecoin/.test(b) && b; }, 30000);
    check('after a restart STRK → LTC uses the saved Litecoin address', !!btn2 && /Litecoin LWHy/.test(btn2), btn2);
    const layout = await c(`(function(){ var h=document.querySelector('.br-form__head').getBoundingClientRect(); var w=document.querySelector('.br-wallet').getBoundingClientRect(); var l=document.querySelector('.br-lang').getBoundingClientRect(); var f=document.querySelector('.br-form').getBoundingClientRect(); return JSON.stringify({ below: w.top >= h.bottom, langInside: l.right <= f.right, wide: Math.round(w.width) }); })()`);
    const L = JSON.parse(layout);
    check('wallet button sits on its own line under the title; RU/EN fully visible', L.below && L.langInside && L.wide > 300, layout);
    await openMenu();
    const title = await c(`[...document.querySelectorAll('.br-wallet-pop__title')].map(x=>x.innerText.replace(/\\s+/g,' ')).join(' | ')`);
    check('Russian: section is called "Мои адреса"', /Мои адреса Litecoin, Dogecoin, Bitcoin Cash, XRP$/.test(title), title);
    await sleep(600); await shot('saved-3-ru');
    await c(`document.querySelector('.br-wallet').click()`); await sleep(400); await shot('saved-4-head');
    const own = errors.filter((m) => !/coingecko/i.test(m));
    check('no script errors (CoinGecko rate limits aside)', own.length === 0, own.join(' | '));
  } catch (e) {
    check('no exception', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
