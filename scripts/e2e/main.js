// Can a public https page inside a OneKey-like webview session fetch http://127.0.0.1?
const { app, BrowserWindow, session } = require('electron');
const http = require('http');

const PORT = 38999;
const hits = [];
http.createServer((req, res) => {
  hits.push(`${req.method} ${req.url} origin=${req.headers.origin || '-'} pna=${req.headers['access-control-request-private-network'] || req.headers['access-control-request-local-network'] || '-'}`);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': req.headers.origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Allow-Local-Network': 'true',
  });
  res.end(req.method === 'OPTIONS' ? '' : '{"pong":true}');
}).listen(PORT, '127.0.0.1');

const ALLOWED = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write']);
const asked = [];

app.whenReady().then(async () => {
  console.log('electron', process.versions.electron, 'chrome', process.versions.chrome);
  const ses = session.fromPartition('persist:onekey-test');
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    asked.push('request:' + permission);
    cb(ALLOWED.has(permission));
  });
  ses.setPermissionCheckHandler((wc, permission) => {
    asked.push('check:' + permission);
    if (permission === 'media') return true;
    return ALLOWED.has(permission);
  });
  const win = new BrowserWindow({ show: false, webPreferences: { partition: 'persist:onekey-test', contextIsolation: true, sandbox: true } });
  const target = process.argv.find((a) => a.startsWith('https://')) || 'https://example.com/';
  await win.loadURL(target);
  const tests = {
    get: `fetch('http://127.0.0.1:${PORT}/get', {cache:'no-store'}).then(r=>r.text())`,
    post: `fetch('http://127.0.0.1:${PORT}/post', {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'}).then(r=>r.text())`,
    localhostName: `fetch('http://localhost:${PORT}/name').then(r=>r.text())`,
  };
  for (const [name, code] of Object.entries(tests)) {
    try {
      const out = await win.webContents.executeJavaScript(`${code}.then(t=>'OK '+t, e=>'FAIL '+e)`);
      console.log(name.padEnd(14), out);
    } catch (e) {
      console.log(name.padEnd(14), 'THROW', e.message);
    }
  }
  console.log('page origin   ', await win.webContents.executeJavaScript('location.origin'));
  console.log('server saw    ', JSON.stringify(hits));
  console.log('permissions   ', JSON.stringify(asked));
  app.quit();
});
