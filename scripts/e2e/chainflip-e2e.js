// Chainflip in Best Rate: real quotes, the broker's real answer to a wrong key, then (the broker and Chainflip's swap service stubbed) the
// deposit address shown only after Chainflip confirms it, every tampered answer
// refused, the follow-up to the payout and the refund.
// With CF_LIVE=1 one real deposit address is opened with the built-in key too;
// nothing is sent to it.
// Addresses are public ones, never a real user's.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38799;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const TRON = 'TWd4WrZ9wn84f5x1hZhL4DHvk738ns5jwb';
const DEPOSIT = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const OTHER = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const FROM_BTC = "{ chainId: 20000000000001, token: 'bitcoin' }";
const TO_TRON = "{ chainId: 728126428, token: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' }";

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
  let full = null;
  if (url === '/br.html') full = path.join(__dirname, 'br.html');
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

// Stands in for the broker's /swap and Chainflip's /v2/swaps; quotes stay real.
// __tamper changes what Chainflip answers, __state its state.
const STUB = `(function(){
  if (window.__stubbed) return true; window.__stubbed = true;
  window.__calls = []; window.__polls = 0; window.__tamper = null; window.__state = null; window.__stubOn = false;
  var real = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input.url;
    var json = function (o, status) { return Promise.resolve(new Response(JSON.stringify(o), { status: status || 200, headers: { 'content-type': 'application/json' } })); };
    if (window.__stubOn && url.indexOf('https://chainflip-broker.io/swap?') === 0) {
      var q = Object.fromEntries(new URL(url).searchParams);
      window.__asked = q; window.__polls = 0;
      window.__calls.push({ q: q, key: ((init && init.headers) || {})['x-api-key'] || null });
      return json({ id: 1, address: '${DEPOSIT}', issuedBlock: 1000, network: 'Bitcoin', channelId: 7, destinationAddress: q.destinationAddress });
    }
    if (window.__stubOn && url.indexOf('/v2/swaps/') >= 0) {
      window.__statusUrl = url;
      // As in life, the first look comes too early.
      if (window.__polls++ === 0) return json({ message: 'resource not found' }, 404);
      var a = window.__asked;
      var info = { state: 'WAITING', srcAsset: 'BTC', srcChain: 'Bitcoin', destAsset: 'USDT', destChain: 'Tron', destAddress: a.destinationAddress,
        brokers: [{ account: 'x', commissionBps: 5 }], fees: [],
        depositChannel: { id: '1000-Bitcoin-7', depositAddress: '${DEPOSIT}', estimatedExpiryTime: Date.now() + 86400000, isExpired: false },
        fillOrKillParams: { refundAddress: a.refundAddress, minPrice: a.minimumPrice, retryDurationBlocks: 300 } };
      if (a.numberOfChunks) info.dcaParams = { numberOfChunks: Number(a.numberOfChunks), chunkIntervalBlocks: Number(a.chunkIntervalBlocks) };
      if (window.__tamper) window.__tamper(info);
      if (window.__state) window.__state(info);
      return json(info);
    }
    return real(input, init);
  };
  return true;
})()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1200, webPreferences: { partition: 'chainflip-e2e-' + Date.now() } });
  const c = (js) => w.webContents.executeJavaScript(js);
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await w.webContents.capturePage()).toPNG());
  const mount = (settings) =>
    c(`if (window.__br && window.__br.unmount) window.__br.unmount(); document.getElementById('br').innerHTML='';
       window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: ${settings} } }); true`);
  const settings = (extra = '', amount = '0.1', lang = 'en') =>
    `{ lang: '${lang}', ${extra} from: ${FROM_BTC}, to: ${TO_TRON}, amount: '${amount}', addresses: { btc: '${BTC}', UTXO: '${BTC}', TVM: '${TRON}' } }`;
  const card = () => until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/Chainflip/.test(x.innerText)); return r ? r.innerText.replace(/\\n/g,' | ') : null; })()`), 60000, 500);
  const openPanel = async () => {
    await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/Chainflip/.test(x.innerText)); [...r.querySelectorAll('button')].find(b=>/^(Deposit|Депозит|Пополнить)/.test(b.innerText.trim()) || b.classList.contains('br-btn--primary')).click(); return true; })()`);
    return until(() => c(`(document.querySelector('.br-deposit')||{}).innerText || null`), 5000);
  };
  const press = (re) => c(`(function(){ var b=[...document.querySelectorAll('.br-deposit button')].find(b=>${re}.test(b.innerText)); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const panel = () => c(`(document.querySelector('.br-deposit')||{}).innerText || ''`);
  const closePanel = () => press('/^(Close|Закрыть)/');
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__urls = []; window.AppBridge = { invoke: function (cmd, a) { if (cmd === 'open_url') window.__urls.push(a.url); return Promise.resolve(null); } }; ${STUB}`);

    // 1. No key: a real quote, the deposit button off with the reason, the hint with the link.
    await mount(settings());
    const first = await card();
    check('no key: a real Chainflip quote for BTC → USDT (Tron)', !!first && /USDT/.test(first), (first || (await c(`document.querySelector('.br-results').innerText`))).slice(0, 220));
    const on = await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/Chainflip/.test(x.innerText)); var b=r.querySelector('.br-btn--primary'); return !!b && !b.disabled; })()`);
    check('no key in the settings: deposit is on', on);
    const fee = await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/Chainflip/.test(x.innerText)); [...r.querySelectorAll('button')].find(b=>/Details/.test(b.innerText)).click(); return true; })()`).then(() => card());
    const pct = /Service fee[^0-9]*([\d.]+)%/i.exec(fee) || /([\d.]+)%/.exec(fee);
    check('service fee is 0.15%, network and broker lines shown', !!pct && Math.abs(Number(pct[1]) - 0.15) < 0.005 && /Chainflip network fee/.test(fee) && /Broker fee/.test(fee), fee.slice(0, 500));

    // 2. A wrong key: the broker itself answers.
    await mount(settings("chainflipKey: 'coinman-e2e-wrong-key',"));
    await card();
    const opened = await openPanel();
    check('panel: refund address filled in, two price limits', /Refund address on Bitcoin/.test(opened || '') && (await c(`document.querySelectorAll('.br-deposit__slip button').length`)) === 2, (await c(`(document.querySelector('.br-deposit__slip')||{}).innerText`)) + ' ' + (await c(`document.querySelector('.br-deposit input').value`)));
    await shot('chainflip-1-panel');
    await press('/Get the deposit address/');
    const refused = await until(async () => { const p = await panel(); return /did not accept the API key/.test(p) ? p : null; }, 30000);
    check('wrong key: the broker refuses it, the panel says so', !!refused);
    await closePanel();

    // 3. Stubbed broker: what is asked, and the address shown only once confirmed.
    await c(`window.__stubOn = true; true`);
    await mount(settings("chainflipKey: 'stub-key',"));
    await card();
    await openPanel();
    await press('/Get the deposit address/');
    const during = await until(async () => { const p = await panel(); return /Checking the address with the Chainflip network/.test(p) ? p : null; }, 20000, 100);
    check('while Chainflip has not confirmed it, the address is not shown', !!during && !during.includes(DEPOSIT));
    const shown = await until(async () => { const p = await panel(); return p.includes(DEPOSIT) ? p : null; }, 20000);
    check('confirmed: address, exact amount, countdown, "checked" line', !!shown && /Send exactly\s*0\.1 BTC/.test(shown) && /Send within/.test(shown) && /Checked with the Chainflip network/.test(shown) && /The address closes on/.test(shown), (shown || (await panel())).replace(/\n/g, ' | ').slice(0, 300));
    await shot('chainflip-2-address');
    const asked = JSON.parse(await c(`JSON.stringify(window.__calls[0])`));
    check('broker asked for: BTC → USDT Tron, the receiver, the refund address, the key from the settings in a header, no extra commission',
      asked.q.sourceAsset === 'btc.btc' && asked.q.destinationAsset === 'usdt.tron' && asked.q.destinationAddress === TRON && asked.q.refundAddress === BTC && asked.q.commissionBps === '0' && asked.key === 'stub-key' && !asked.q.apiKey, JSON.stringify(asked.q));
    const min = Number(asked.q.minimumPrice), price = await c(`fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd').then(r=>r.json()).then(j=>j.bitcoin.usd).catch(()=>0)`);
    check('minimum price is a few percent under the market', !price || (min < price && min > price * 0.95), `${min} vs ${price}`);

    // 4. Followed to the payout; then a refund.
    await c(`window.__state = function (i) { i.state = 'COMPLETED'; i.swapEgress = { amount: '1' }; }; true`);
    await press('/I sent it/');
    check('follow: COMPLETED → "Done"', !!(await until(async () => /Done — the funds have arrived/.test(await panel()), 20000)));
    check('state asked by the channel id, without a key', (await c(`window.__statusUrl`)).endsWith('/v2/swaps/1000-Bitcoin-7'));
    await closePanel();
    await c(`window.__state = null; true`);
    await openPanel();
    await press('/Get the deposit address/');
    await until(async () => (await panel()).includes(DEPOSIT), 20000);
    await c(`window.__state = function (i) { i.state = 'COMPLETED'; i.refundEgress = { amount: '1' }; }; true`);
    await press('/I sent it/');
    check('follow: only a refund → "refunded"', !!(await until(async () => /Chainflip refunded the deposit/.test(await panel()), 20000)));
    await closePanel();
    await c(`window.__state = null; true`);

    // 5. Anything that differs on Chainflip: refused, the address stays hidden.
    const tampered = {
      'another deposit address': `i.depositChannel.depositAddress = '${OTHER}'`,
      'another receiver': `i.destAddress = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'`,
      'another refund address': `i.fillOrKillParams.refundAddress = '${OTHER}'`,
      'another coin to receive': `i.destAsset = 'TRX'`,
      'a lower minimum price': `i.fillOrKillParams.minPrice = String(Number(i.fillOrKillParams.minPrice) * 0.9)`,
      'a higher commission': `i.brokers.push({ account: 'y', commissionBps: 100 })`,
      'no refund terms': `delete i.fillOrKillParams`,
      'a closed address': `i.depositChannel.isExpired = true`,
    };
    for (const [name, js] of Object.entries(tampered)) {
      await c(`window.__tamper = function (i) { ${js}; }; true`);
      await openPanel();
      await press('/Get the deposit address/');
      const text = await until(async () => { const p = await panel(); return /does not match the request/.test(p) || p.includes(DEPOSIT) ? p : null; }, 20000);
      check(`tampered: ${name} → refused, address hidden`, !!text && /does not match the request/.test(text) && !text.includes(DEPOSIT), (/\(([^)]*)\)\. Do not send/.exec(text || '') || [])[1]);
      await closePanel();
    }
    await c(`window.__tamper = null; window.__stubOn = false; true`);

    // 6. A large amount is also offered in parts; a tiny one names the minimum.
    await mount(settings("chainflipKey: 'stub-key',", '10'));
    const parts = await until(() => c(`(function(){ var b=[...document.querySelectorAll('.br-section__more')].find(x=>/more/.test(x.innerText)); if (b) b.click(); return [...document.querySelectorAll('.br-route')].some(x=>/Chainflip pools, in \\d+ parts/.test(x.innerText)); })()`), 45000, 1000);
    check('10 BTC: also a route in parts', !!parts);
    await mount(settings('', '0.0001'));
    const low = await until(() => c(`[...document.querySelectorAll('.br-more .br-muted')].map(x=>x.textContent).find(x=>/^Chainflip/.test(x)) || null`), 45000, 1000);
    check('0.0001 BTC: the minimum is named', /below Chainflip's minimum/.test(low || ''), low);

    // 7. Russian, no key in the settings: the built-in one goes to the broker.
    await c(`window.__stubOn = true; window.__calls = []; true`);
    await mount(settings('', '0.1', 'ru'));
    await card();
    await openPanel();
    const ru = await panel();
    check('Russian panel', /Вернуть монеты, если цена упадёт/.test(ru) && /советует Chainflip/.test(ru) && !/Return the coins/.test(ru), ru.replace(/\n/g, ' | ').slice(0, 200));
    await press('/Получить адрес депозита/');
    const builtIn = await until(() => c(`window.__calls[0] && window.__calls[0].key`), 20000);
    check('no key in the settings: the built-in key is sent', /^[0-9a-f]{32}$/.test(builtIn || ''));
    await until(async () => (await panel()).includes(DEPOSIT), 20000);
    await closePanel();
    await c(`window.__stubOn = false; true`);
    if (process.env.CF_LIVE) {
      await openPanel();
      const t0 = Date.now();
      await press('/Получить адрес депозита/');
      const live = await until(async () => { const p = await panel(); return /Сверено с сетью Chainflip|Ничего/.test(p) ? p : null; }, 130000, 1000);
      check('built-in key, for real: the broker opened an address and Chainflip confirmed it', /Сверено с сетью Chainflip/.test(live || ''), `${Math.round((Date.now() - t0) / 1000)} s | ${(live || (await panel())).replace(/\n/g, ' | ').slice(0, 420)}`);
      await shot('chainflip-3-real');
    }
  } catch (e) {
    check('run', false, e.stack);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
