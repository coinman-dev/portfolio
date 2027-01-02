// Best Rate "Private swap": only NEAR Confidential is asked, the key hint without a
// key, the real 1Click answer to a fake key, then (1Click answers stubbed) the quote
// body, the private route card, the deposit panel, the status poll and the
// same-address warning. Addresses are public stand-ins, never a real user's.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38791;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 300) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const SOL_ADDR = 'So11111111111111111111111111111111111111112';
const TON_ADDR = 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7';
const FROM_SOL = "{ chainId: 1151111081099710, token: '11111111111111111111111111111111' }";
const TO_TON = "{ chainId: 30000000000007, token: 'ton' }";
const TO_USDC_SOL = "{ chainId: 1151111081099710, token: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' }";
const DEPOSIT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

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

// Stubs 1Click's quote/status/submit in the page; the token list stays real.
const STUB = `(function(){
  if (window.__stubbed) return true; window.__stubbed = true;
  window.__calls = [];
  var real = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input.url;
    if (!window.__stub1click || url.indexOf('1click.chaindefuser.com/v0/') < 0 || url.indexOf('/v0/tokens') >= 0) return real(input, init);
    var headers = (init && init.headers) || {};
    var body = init && init.body ? JSON.parse(init.body) : null;
    window.__calls.push({ url: url, key: headers['x-api-key'] || null, body: body });
    var json = function (o) { return Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } })); };
    if (url.indexOf('/v0/quote') >= 0) {
      var q = { amountIn: body.amount, amountOut: '1234500000', minAmountOut: '1228000000', amountOutUsd: '6.1', timeEstimate: 40 };
      if (!body.dry) { q.depositAddress = '${DEPOSIT}'; q.deadline = new Date(Date.now() + 600000).toISOString(); }
      return json({ correlationId: 'stub-' + window.__calls.length, quote: q });
    }
    if (url.indexOf('/v0/status') >= 0) return json({ status: 'SUCCESS' });
    if (url.indexOf('/v0/deposit/submit') >= 0) return json({ status: 'KNOWN_DEPOSIT_TX' });
    return real(input, init);
  };
  return true;
})()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1100, webPreferences: { partition: 'private-e2e-' + Date.now() } });
  const c = (js) => w.webContents.executeJavaScript(js);
  const mount = (settings) =>
    c(`if (window.__br && window.__br.unmount) window.__br.unmount(); document.getElementById('br').innerHTML='';
       window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: ${settings} } }); true`);
  const failures = () => c(`[...document.querySelectorAll('.br-more .br-muted')].map(x => x.textContent).join('\\n')`);
  const searchDone = () => until(() => c(`(function(){ var h=document.querySelector('.br-results__head'); return h && !/Searching|Asking|Ищу/.test(h.innerText) && document.querySelectorAll('.br-more .br-muted').length > 3; })()`), 90000, 1000);
  try {
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__urls = []; window.AppBridge = { invoke: function (cmd, a) { if (cmd === 'open_url') window.__urls.push(a.url); return Promise.resolve(null); } }; ${STUB}`);
    const addresses = `{ SVM: '${SOL_ADDR}', TON: '${TON_ADDR}' }`;

    // 1. No key: NEAR says a key is needed, every other service "no private swaps", no cards.
    await mount(`{ lang: 'en', privateSwap: true, from: ${FROM_SOL}, to: ${TO_TON}, amount: '2', addresses: ${addresses} }`);
    await searchDone();
    const box = await c(`(function(){ var l=[...document.querySelectorAll('.br-private label')][0]; return l ? { checked: l.querySelector('input').checked, text: l.innerText } : null; })()`);
    check('checkbox "Private swap" is on', box && box.checked && /Private swap/.test(box.text), JSON.stringify(box));
    const hint = await c(`(document.querySelector('.br-private .br-warn')||{}).innerText || ''`);
    check('no key: hint points to partners.near-intents.org and the settings', /partners\.near-intents\.org/.test(hint) && /settings/.test(hint), hint);
    const explain = await c(`(document.querySelectorAll('.br-private__notes .br-muted')[1]||{}).innerText || ''`);
    check('explains what stays public', /stay public/.test(explain), explain.slice(0, 80));
    let fails = await failures();
    check('no key: NEAR reason asks for the key', /NEAR Intents: private swaps need a NEAR Intents API key/.test(fails), JSON.stringify(fails).slice(0, 400) + ' HEAD ' + (await c(`(document.querySelector('.br-results')||{}).innerText`)).slice(0, 400));
    const others = fails.split('\n').filter((x) => /no private swaps/.test(x)).length;
    check('no key: other services listed as "no private swaps"', others >= 10, `${others} lines`);
    const cards = await c(`document.querySelectorAll('.br-route').length`);
    check('no key: no route cards', cards === 0, `${cards}`);
    await c(`[...document.querySelectorAll('.br-private .br-link')].find(b => /partners/.test(b.innerText)).click(); true`);
    const opened = await c(`window.__urls[window.__urls.length-1] || ''`);
    check('hint link opens partners.near-intents.org', opened === 'https://partners.near-intents.org/', opened);

    // 2. A fake key: the real 1Click answers it (no stub), the reason is shown.
    await mount(`{ lang: 'en', privateSwap: true, nearApiKey: 'coinman-e2e-fake-key', from: ${FROM_SOL}, to: ${TO_TON}, amount: '2', addresses: ${addresses} }`);
    await searchDone();
    fails = await failures();
    const nearLine = fails.split('\n').find((x) => /^NEAR/.test(x)) || '';
    check('fake key: 1Click refuses it, the app says the key was not accepted', /did not accept the API key/.test(nearLine), nearLine);
    const hintGone = await c(`!document.querySelector('.br-private .br-warn')`);
    check('with a key the key hint is hidden', hintGone);

    // 3. Stubbed 1Click: the confidential quote, the private card, the deposit panel.
    await c(`window.__stub1click = true; window.__calls = []; true`);
    await mount(`{ lang: 'en', privateSwap: true, nearApiKey: 'coinman-e2e-fake-key', from: ${FROM_SOL}, to: ${TO_TON}, amount: '2', addresses: ${addresses} }`);
    const card = await until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/NEAR Confidential/.test(x.innerText)); return r ? r.innerText : null; })()`), 60000, 500);
    check('stub: "NEAR Confidential" card shown', !!card, (card || '').slice(0, 120).replace(/\n/g, ' | '));
    check('stub: card has the "Private" badge', /Private/.test(card || ''));
    const quoteCall = await c(`JSON.stringify(window.__calls.find(x => /\\/quote/.test(x.url)) || null)`);
    const q = JSON.parse(quoteCall);
    check('quote asks confidentiality "advanced" with the key', q && q.body.confidentiality === 'advanced' && q.key === 'coinman-e2e-fake-key' && q.body.dry === true, quoteCall.slice(0, 200));
    const section = await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/NEAR Confidential/.test(x.innerText)); var s=r && r.closest('section, .br-section, details, div.br-routes'); var t=r; while (t && !/Send from your own wallet/.test(t.innerText.slice(0, 200))) t=t.parentElement; return !!t; })()`);
    check('stub: the card is under "Send from your own wallet"', section);
    const hint2 = await c(`document.body.innerText.includes('send to the deposit address shown, from any wallet')`);
    check('stub: section hint speaks of a deposit address', hint2);
    await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/NEAR Confidential/.test(x.innerText)); [...r.querySelectorAll('button')].find(b=>/^Deposit/.test(b.innerText.trim())).click(); return true; })()`);
    const panel = await until(() => c(`(function(){ var p=document.querySelector('.br-deposit'); return p ? p.innerText : null; })()`), 5000);
    check('deposit panel opens with the private note', /Private swap: the swap runs inside NEAR Intents/.test(panel || ''), (panel || '').slice(0, 100));
    const refund = await c(`document.querySelector('.br-deposit input').value`);
    check('refund address prefilled with the sending address', refund === SOL_ADDR, refund);
    await c(`[...document.querySelectorAll('.br-deposit button')].find(b=>/Get the deposit address/.test(b.innerText)).click(); true`);
    const shown = await until(() => c(`(function(){ var p=document.querySelector('.br-deposit'); return p && p.innerText.includes('${DEPOSIT}') ? p.innerText : null; })()`), 10000);
    check('deposit address, exact amount and countdown shown', !!shown && /Send exactly\s*2 SOL/.test(shown) && /Send within/.test(shown), (shown || '').replace(/\n/g, ' | ').slice(0, 260));
    const real = JSON.parse(await c(`JSON.stringify(window.__calls.filter(x => /\\/quote/.test(x.url)).pop())`));
    check('real quote: dry false, refund to sender, payout to the TON address, confidential', real.body.dry === false && real.body.refundTo === SOL_ADDR && real.body.recipient === TON_ADDR && real.body.confidentiality === 'advanced', JSON.stringify(real.body).slice(0, 200));
    await c(`(function(){ var i=[...document.querySelectorAll('.br-deposit input')].pop(); var set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'5stubTxid1111111111111111111111111111111111111111111111111111111111111111111111111111'); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
    await c(`[...document.querySelectorAll('.br-deposit button')].find(b=>/I sent it/.test(b.innerText)).click(); true`);
    const done = await until(() => c(`(function(){ var p=document.querySelector('.br-deposit'); return p && /Done — the funds have arrived/.test(p.innerText); })()`), 20000);
    check('follow: status SUCCESS → "Done"', !!done);
    const submit = await c(`JSON.stringify(window.__calls.find(x => /deposit\\/submit/.test(x.url)) || null)`);
    check('txid submitted with the key', /"key":"coinman-e2e-fake-key"/.test(submit) && /5stubTxid/.test(submit) && submit.includes(DEPOSIT), submit.slice(0, 160));
    const status = await c(`JSON.stringify(window.__calls.find(x => /\\/status/.test(x.url)) || null)`);
    check('status polled with the key and the deposit address', /"key":"coinman-e2e-fake-key"/.test(status) && status.includes('depositAddress=' + DEPOSIT), status.slice(0, 160));
    await c(`[...document.querySelectorAll('.br-deposit button')].find(b=>/^Close/.test(b.innerText.trim())).click(); true`);
    w.webContents.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'shots', 'private-card.png'), img.toPNG()));

    // 4. Same family, payout to the sending address: the panel blocks it.
    await mount(`{ lang: 'en', privateSwap: true, nearApiKey: 'coinman-e2e-fake-key', from: ${FROM_SOL}, to: ${TO_USDC_SOL}, amount: '2', addresses: ${addresses} }`);
    const card2 = await until(() => c(`!![...document.querySelectorAll('.br-route')].find(x=>/NEAR Confidential/.test(x.innerText))`), 60000, 500);
    if (card2) {
      await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>/NEAR Confidential/.test(x.innerText)); [...r.querySelectorAll('button')].find(b=>/^Deposit/.test(b.innerText.trim())).click(); return true; })()`);
      await sleep(500);
      const blocked = await c(`(function(){ var p=document.querySelector('.br-deposit'); var b=[...p.querySelectorAll('button')].find(b=>/Get the deposit address/.test(b.innerText)); return { warn: /a private swap hides nothing then/.test(p.innerText), disabled: b.disabled }; })()`);
      check('payout to the sending address: warned and blocked', blocked.warn && blocked.disabled, JSON.stringify(blocked));
      await c(`[...document.querySelectorAll('.br-deposit button')].find(b=>/^Close/.test(b.innerText.trim())).click(); true`);
    } else check('SOL → USDC (Solana) private card shown', false, (await c(`[...document.querySelectorAll('.br-side')].map(x=>x.innerText).join(' || ')`)).slice(0, 600));

    // 5. Russian.
    await mount(`{ lang: 'ru', privateSwap: true, from: ${FROM_SOL}, to: ${TO_TON}, amount: '2', addresses: ${addresses} }`);
    const ru = await until(() => c(`(function(){ var p=document.querySelector('.br-private'); return p ? p.innerText : null; })()`), 10000);
    check('RU: checkbox and key hint translated', /Приватный обмен/.test(ru || '') && /API-ключ NEAR Intents/.test(ru || ''), (ru || '').replace(/\n/g, ' | ').slice(0, 200));

    // 6. Off: every service is asked again.
    await c(`window.__stub1click = false; true`);
    await mount(`{ lang: 'en', privateSwap: false, from: ${FROM_SOL}, to: ${TO_TON}, amount: '2', addresses: ${addresses} }`);
    await searchDone();
    fails = await failures();
    check('off: no "no private swaps" reasons', !/no private swaps/.test(fails));
  } catch (e) { check('no exception', false, e.stack); }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
