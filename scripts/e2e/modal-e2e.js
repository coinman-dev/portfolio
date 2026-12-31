// Every window of the app (frontend/index.html as it is, its scripts left out) at the
// smallest and at usual window sizes: the title and the buttons must stay between the
// menu and tab bars on top and the status bar below, and what does not fit must scroll.
const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PORT = 38793;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const rust = fs.readFileSync(path.join(ROOT, 'src-tauri/src/lib.rs'), 'utf8');
const MIN = ['WIDTH', 'HEIGHT'].map((d) => Number(new RegExp(`DEFAULT_WINDOW_${d}: f64 = ([\\d.]+)`).exec(rust)[1]));
const SIZES = [MIN, [1280, 720], [1490, 1080]];
const TOP = 52; // menu bar + tab bar
const BOTTOM = 26; // status bar

http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const full = path.join(ROOT, 'frontend', url === '/' ? 'index.html' : url);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  if (url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(full, 'utf8').replace(/<script[\s\S]*?<\/script>/g, ''));
    return;
  }
  res.writeHead(200, { 'Content-Type': full.endsWith('.css') ? 'text/css' : full.endsWith('.png') ? 'image/png' : 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

app.whenReady().then(async () => {
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  const w = new BrowserWindow({ show: false, width: 1490, height: 1080, useContentSize: true });
  await w.loadURL(`http://127.0.0.1:${PORT}/`);
  const c = (js) => w.webContents.executeJavaScript(js);
  // The wallet window as full as a user's: two EVM wallets, eleven OneKey networks, Dash Core.
  await c(`(function(){ var row=function(n){ return '<div class="wallet-row"><span class="wallet-row-dot"></span><span class="wallet-row-main"><span class="wallet-row-name">'+n+'</span><span class="wallet-row-address">0x0000000000000000000000000000000000000000</span></span><button class="wallet-row-connect">Connect</button></div>'; };
    document.getElementById('wallet-modal-list').innerHTML=row('A')+row('B'); document.getElementById('wallet-modal-onekey').innerHTML=Array.from({length:11},function(_,i){return row('Network '+i)}).join(''); document.getElementById('wallet-modal-dash').innerHTML='<div class="wallet-list-empty">Dash Core does not answer: start Dash-Qt and wait until it is synchronised.</div>'+row('wallet.dash');
    document.querySelectorAll('.hidden').forEach(function(e){ if(e.closest('.modal')&&/error/.test(e.id)) return; }); return true; })()`);
  const ids = await c(`[...document.querySelectorAll('.modal[id]')].map(m=>m.id)`);
  check('the windows were found', ids.length >= 18, ids.length);
  for (const [width, height] of SIZES) {
    w.setContentSize(width, height);
    await new Promise((r) => setTimeout(r, 250));
    const bad = [];
    for (const id of ids) {
      const m = await c(`(function(){ var m=document.getElementById(${JSON.stringify(id)}); m.classList.add('open'); var r=function(s){ var e=m.querySelector(s); return e?e.getBoundingClientRect():null; }; var h=r('.modal-header'), f=r('.modal-footer'), b=m.querySelector('.modal-body');
        var out={ top:h.top, bottom:f?f.bottom:r('.modal-content').bottom, left:r('.modal-content').left, right:r('.modal-content').right, W:innerWidth, H:innerHeight, scrolls:b.scrollHeight>b.clientHeight+1, reach:true };
        if(out.scrolls){ b.scrollTop=1e6; out.reach=Math.abs(b.scrollTop+b.clientHeight-b.scrollHeight)<2 && b.lastElementChild.getBoundingClientRect().bottom<=(f?f.top:innerHeight)+1; b.scrollTop=0; } m.classList.remove('open'); return out; })()`);
      if (m.top < TOP - 0.5 || m.bottom > m.H - BOTTOM + 0.5 || m.left < -0.5 || m.right > m.W + 0.5 || !m.reach) bad.push(`${id} (top ${Math.round(m.top)}, bottom ${Math.round(m.bottom)} of ${m.H}, x ${Math.round(m.left)}…${Math.round(m.right)} of ${m.W}${m.reach ? '' : ', end not reachable'})`);
    }
    check(`${width}×${height}: every window fits between the bars`, !bad.length, bad.join('; '));
    await c(`document.getElementById('modal-wallet-connect').classList.add('open'); true`);
    await new Promise((r) => setTimeout(r, 700));
    fs.writeFileSync(path.join(__dirname, 'shots', `modal-wallets-${width}x${height}.png`), (await w.webContents.capturePage()).toPNG());
    await c(`document.getElementById('modal-wallet-connect').classList.remove('open'); true`);
  }
  console.log('=== RESULTS ===\n' + results.join('\n'));
  app.exit(0);
});
