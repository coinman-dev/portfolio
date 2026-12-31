const { app, BrowserWindow } = require('electron');
// A failure goes to the console, not to a dialog on the user's screen.
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
http.createServer((req, res) => { const u = req.url.split('?')[0]; const f = u === '/m' ? path.join(__dirname, 'modal-test.html') : path.join(ROOT, u); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : 'text/html' }); fs.createReadStream(f).pipe(res); }).listen(38787, '127.0.0.1');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 700 });
  await w.loadURL('http://127.0.0.1:38787/m');
  await new Promise((r) => setTimeout(r, 1000));
  const r = await w.webContents.executeJavaScript(`(function(){ var b=document.getElementById('b'); var f=document.getElementById('dis').getBoundingClientRect(); var h=document.querySelector('.modal-header').getBoundingClientRect(); return JSON.stringify({ scrolls: b.scrollHeight > b.clientHeight && getComputedStyle(b).overflowY === 'auto', footerVisible: f.bottom <= innerHeight, headerVisible: h.top >= 51, footerAboveStatus: f.bottom <= innerHeight - 26 }); })()`);
  console.log('RESULT', r);
  fs.writeFileSync(path.join(__dirname, 'shots', 'modal.png'), (await w.webContents.capturePage()).toPNG());
  app.exit(0);
});
