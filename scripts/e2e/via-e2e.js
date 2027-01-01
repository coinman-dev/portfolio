// OneKey Connect networks: the user's old page upgraded in place, the wallet chooser,
// every network's address from a stand-in OneKey, and Best Rate using them.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38784;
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
  if (url === '/chooser.html') full = path.join(__dirname, 'chooser.html');
  else if (url.startsWith('/frontend/')) full = path.join(ROOT, url);
  else if (url.startsWith('/modules/')) full = path.join(ROOT, 'frontend', url);
  else if (url.startsWith('/onekey-old')) full = path.join(__dirname, 'old-page', url.replace(/^\/onekey-old\/?/, '') || 'index.html');
  else if (url.startsWith('/onekey')) full = path.join(ROOT, 'pages/onekey', url.replace(/^\/onekey\/?/, '') || 'index.html');
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  const type = full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : full.endsWith('.json') ? 'application/json' : full.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

app.whenReady().then(async () => {
  const cm = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'via-cm-' + Date.now() } });
  const c = (js) => cm.webContents.executeJavaScript(js);
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await cm.webContents.capturePage()).toPNG());
  try {
    await cm.loadURL(`http://127.0.0.1:${PORT}/chooser.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
    await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: { lang: 'ru', from: { chainId: 30000000000006, token: '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d' }, to: { chainId: 30000000000006, token: '0x053c91253bc9682c04929ca02ed00b3e423f6710d2ee7e0d5ebb06f3ecf368a8' }, amount: '1300000' } } }); true`);
    const cards = await until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')]; return r.length >= 3 && !/Опрашиваю|Asking/.test(document.querySelector('.br-results__head').innerText) && r.length; })()`), 90000, 1000);
    await sleep(1000);
    const info = JSON.parse(await c(`JSON.stringify([...document.querySelectorAll('.br-route')].map(r=>{ var v=r.querySelector('.br-route__via'); var a=r.querySelector('.br-route__actions').getBoundingClientRect(); var card=r.getBoundingClientRect(); var btns=[...r.querySelectorAll('.br-route__actions button')].map(b=>b.getBoundingClientRect().top); return { text: v.innerText, title: v.title, cut: v.scrollWidth > v.clientWidth, ellipsis: getComputedStyle(v).textOverflow, oneRow: btns.every(t=>Math.abs(t-btns[0])<2), inside: a.right <= card.right + 1, details: !!r.querySelector('.br-route__facts .br-link') && /Подробнее/.test(r.querySelector('.br-route__facts').innerText), site: /↗|→/.test(r.querySelector('.br-route__actions').innerText) }; }))`));
    console.log(JSON.stringify(info, null, 1));
    const long = info.find((x) => x.cut);
    check('a long pool list is cut with an ellipsis, the whole of it on hover', !!long && long.ellipsis === 'ellipsis' && long.title.length > 40, long && long.title);
    check('every card: site button in the actions, Details in the bottom row (as before)', info.every((x) => x.site && x.details));
    check('buttons stay on one row inside the card', info.every((x) => x.oneRow && x.inside));
    // The red number beside Net: how much less than what is given, on every card, the best one too.
    const money = (text) => Number(text.replace(/[^\d.]/g, ''));
    const loss = JSON.parse(await c(`JSON.stringify({ input: [...document.querySelectorAll('.br-muted')].map(e=>e.innerText.trim()).find(x=>/^\\$[\\d,.]+$/.test(x)), cards: [...document.querySelectorAll('.br-route')].map(r=>({ net: r.querySelector('.br-route__facts strong').innerText, lost: (r.querySelector('.br-lost')||{}).innerText || '', title: r.querySelector('.br-route__facts span').title, badges: r.querySelector('.br-route__badges').innerText.replace(/\\n/g,' '), lines: new Set([...r.querySelectorAll('.br-route__facts > *')].map(e=>Math.round(e.getBoundingClientRect().top/12))).size })) })`));
    console.log(JSON.stringify(loss, null, 1));
    const input = money(loss.input || '');
    check('every card that pays out less says how much less, the recommended one too', input > 0 && loss.cards.every((x) => { const d = input - money(x.net); return d > 0.01 ? Math.abs(money(x.lost) - d) < 0.02 : true; }) && /Рекомендуется/.test(loss.cards[0].badges) && !!loss.cards[0].lost, `${loss.input} → ${loss.cards.map((x) => x.net + ' ' + x.lost).join('; ')}`);
    check('the label names the percent, only over 3%', loss.cards.every((x) => { const pct = ((input - money(x.net)) / input) * 100; const m = /Потери ([\d.]+)%/.exec(x.badges); return pct > 3.01 ? !!m && Math.abs(Number(m[1]) - pct) < 0.02 : pct < 2.99 ? !m : true; }), loss.cards.map((x) => x.badges).join('; '));
    check('the tooltip: percent, and the distance to the best route on the others', /меньше, чем вы отдаёте/.test(loss.cards[0].title) && !/лучшего маршрута/.test(loss.cards[0].title) && /лучшего маршрута/.test(loss.cards[1].title), loss.cards[1].title.replace(/\n/g, ' | '));
    await shot('via-1');
  } catch (e) { check('no exception', false, e.stack); }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
