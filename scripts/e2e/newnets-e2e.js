// Cardano, Aptos, Stellar (NEAR Intents) and Cosmos (THORChain) in Best Rate, on the
// live services: quotes both ways, real one-time deposit addresses (nothing is sent
// to them), Stellar's memo and the receiving account's checks, address typos.
// Addresses are public or made-up ones, never a real user's.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38801;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 30000, step = 400) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
const ADA = 'addr1vyqjx3t83x4ummcpydzk0zdtehhszg69v7y6hn00qy352eclvzwut';
const APT = '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const XLM = 'GA22W76BFOIKO4GFJVTVLDBIHUFNJFXHEOKXZMNTULGRYYTE6IJ6FNDG'; // a public account with USDC added, for quotes
const XLM_EXCHANGE = 'GAHK7EEG2WWHVKDNT4CEQFZGKF2LGDSW2IVM4S5DP42RBW3K6BTODB4A'; // an exchange's
const XLM_UNUSED = 'GAASGRLHRGV433YBENCWPCNLZXXQCI2FM6E2XTPPAERUKZ4JVPG66OUL'; // no such account
const XLM_NO_USDC = 'GDZZZUOUVWC5YEEHT7HETYTBAGA4F3Y63IAPICZ6J73UKIVPK47Y4C5W'; // holds AQUA, not USDC
const ATOM = 'cosmos1qy352euf40x77qfrg4ncn27dauqjx3t8fxgrh7';
const BTC = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const SOL = '5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1';
const addresses = { CARDANO: ADA, APTOS: APT, STELLAR: XLM, COSMOS: ATOM, btc: BTC, UTXO: BTC, SVM: SOL };
const T = {
  ada: [30000000000008, 'ada'], apt: [30000000000009, 'apt'], xlm: [30000000000010, 'xlm'], atom: [30000000000011, 'atom'],
  aptUsdc: [30000000000009, '0xbae207659db88bea0cbead6da0ed00aac12edcdda169e591cd41c94180b46f3b'],
  xlmUsdc: [30000000000010, 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'],
  btc: [20000000000001, 'bitcoin'], sol: [1151111081099710, '11111111111111111111111111111111'],
  solUsdc: [1151111081099710, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'],
};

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

/** Best Rate in a window of its own. */
async function open(from, to, amount, extra = {}, lang = 'en') {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1200, webPreferences: { partition: 'newnets-' + Math.random() } });
  const c = (js) => w.webContents.executeJavaScript(js);
  await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
  await until(() => c('!!window.CoinmanExchangeBestRate'), 30000);
  const settings = { lang, from: { chainId: from[0], token: from[1] }, to: { chainId: to[0], token: to[1] }, amount: String(amount), addresses: { ...addresses, ...extra } };
  await c(`window.__br = CoinmanExchangeBestRate.mount({ container: document.getElementById('br'), initialSettings: { bestRate: ${JSON.stringify(settings)} } }); true`);
  const card = (name) => until(() => c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>x.innerText.includes('${name}') && !/Jumper via|LI.FI via/.test(x.innerText)); return r ? r.innerText.replace(/\\n/g,' | ') : null; })()`), 60000, 700);
  const panel = () => c(`(document.querySelector('.br-deposit')||{}).innerText || ''`);
  const press = (re) => c(`(function(){ var b=[...document.querySelectorAll('.br-deposit button')].find(b=>${re}.test(b.innerText)); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const deposit = async (name) => {
    await c(`(function(){ var r=[...document.querySelectorAll('.br-route')].find(x=>x.innerText.includes('${name}') && x.querySelector('.br-btn--primary')); r.querySelector('.br-btn--primary').click(); return true; })()`);
    return until(panel, 5000);
  };
  const type = (selector, value) => c(`(function(){ var i=document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)}); i.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
  const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'shots', name + '.png'), (await w.webContents.capturePage()).toPNG());
  const failures = () => c(`[...document.querySelectorAll('.br-more .br-muted')].map(x => x.textContent).filter(x => /^(NEAR|THOR)/.test(x)).join(' ## ')`);
  return { c, card, panel, press, deposit, type, shot, failures };
}

/** A quote, then a real deposit address from NEAR Intents. */
async function nearDeposit(name, from, to, amount, refund, address, memo) {
  const p = await open(from, to, amount);
  const card = await p.card('NEAR Intents');
  check(`${name}: NEAR Intents quotes`, !!card, (card || (await p.failures())).slice(0, 170));
  if (!card) return;
  const loss = /Loses over|Too good/.exec(card);
  check(`${name}: the price is near the market`, !loss, loss && card.slice(0, 200));
  await p.deposit('NEAR Intents');
  await p.type('.br-deposit input', refund);
  await sleep(200);
  await p.press('/Get the deposit address/');
  const text = await until(async () => { const t = await p.panel(); return /To the one-time deposit address/.test(t) || (await p.c(`!!document.querySelector('.br-deposit .is-bad')`)) ? t : null; }, 40000);
  const flat = (text || '').replace(/\n/g, ' | ');
  check(`${name}: a real deposit address${memo ? ' with a text memo' : ''}`, address.test(text || '') && /With the memo/.test(text || '') === !!memo && (!memo || /With the memo \(type: text\)\s*\d+/.test(text)), flat.slice(0, 420));
  await p.shot('newnets-' + name.split(' ')[0].toLowerCase());
}

const tasks = {
  ada: () => nearDeposit('ADA → USDC (Solana)', T.ada, T.solUsdc, 1000, ADA, /addr1[0-9a-z]{53,98}/),
  apt: () => nearDeposit('APT → BTC', T.apt, T.btc, 1000, APT, /0x[0-9a-f]{64}/),
  xlm: () => nearDeposit('XLM → SOL', T.xlm, T.sol, 2000, XLM, /G[A-Z2-7]{55}/, true),
  back: async () => {
    for (const [name, to] of [['ADA', T.ada], ['APT', T.apt], ['USDC (Aptos)', T.aptUsdc], ['XLM', T.xlm], ['USDC (Stellar)', T.xlmUsdc]]) {
      const p = await open(T.sol, to, 5);
      const card = await p.card('NEAR Intents');
      check(`SOL → ${name}: quoted`, !!card && !/Loses over|Too good/.test(card), (card || (await p.failures())).slice(0, 150));
    }
  },
  atom: async () => {
    const p = await open(T.atom, T.btc, 1000);
    const card = await p.card('THORChain');
    check('ATOM → BTC: THORChain quotes', !!card && !/Loses over|Too good/.test(card), (card || (await p.failures())).slice(0, 200));
    await p.deposit('THORChain');
    const text = await until(async () => { const t = await p.panel(); return /cosmos1/.test(t) ? t : null; }, 40000);
    check('ATOM: the vault, the memo with the receiver, where to put it', /cosmos1[0-9a-z]{38}/.test(text || '') && (text || '').includes(BTC) && /memo field of your Cosmos wallet/.test(text) && !/OP_RETURN|hex /.test(text), (text || '').replace(/\n/g, ' | ').slice(0, 420));
    await p.shot('newnets-atom');
    const back = await open(T.btc, T.atom, 0.05);
    const b = await back.card('THORChain');
    check('BTC → ATOM: THORChain quotes', !!b && !/Loses over|Too good/.test(b), (b || (await back.failures())).slice(0, 170));
  },
  stellarReceiver: async () => {
    const run = async (name, receiver, want) => {
      const p = await open(T.sol, T.xlmUsdc, 5, { STELLAR: receiver });
      const card = await p.card('NEAR Intents');
      check(`USDC to ${name}: still quoted`, !!card, card ? '' : (await p.failures()).slice(0, 300));
      if (!card) return;
      await p.deposit('NEAR Intents');
      await p.type('.br-deposit input', SOL);
      await sleep(200);
      await p.press('/Get the deposit address/');
      const text = await until(async () => { const t = await p.panel(); return want.test(t) || /one-time deposit address/.test(t) ? t : null; }, 30000);
      check(`USDC to ${name}: refused before any deposit`, want.test(text || '') && !/one-time deposit address/.test(text || ''), (want.exec(text || '') || [''])[0]);
    };
    await Promise.all([
      run('an account that does not exist', XLM_UNUSED, /not active yet/),
      run('an account without USDC', XLM_NO_USDC, /has not added USDC/),
      run("an exchange's account", XLM_EXCHANGE, /Cant withdraw to exchange/),
    ]);
  },
  typos: async () => {
    // One character changed in each: the checksum must catch it.
    for (const [key, to, good] of [['CARDANO', T.ada, ADA], ['STELLAR', T.xlm, XLM], ['COSMOS', T.atom, ATOM]]) {
      const swap = good.slice(0, -3) + (good.at(-3) === 'q' || good.at(-3) === 'Q' ? 'p' : 'q')[key === 'STELLAR' ? 'toUpperCase' : 'toString']() + good.slice(-2);
      const p = await open(T.btc, to, 0.1, { [key]: swap });
      const invalid = await until(() => p.c(`!!document.querySelector('.br-address .is-invalid') || null`), 30000);
      await p.type('.br-address input', good);
      const ok = await until(() => p.c(`!document.querySelector('.br-address .is-invalid') || null`), 5000);
      check(`${key}: a typo is caught, the right address is taken`, !!invalid && !!ok, swap);
    }
  },
};

app.whenReady().then(async () => {
  const only = process.env.ONLY && process.env.ONLY.split(',');
  await Promise.all(Object.entries(tasks).filter(([n]) => !only || only.includes(n)).map(([name, run]) => run().catch((e) => check(name, false, e.stack))));
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
