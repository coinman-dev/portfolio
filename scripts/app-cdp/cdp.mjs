// Drive the app's WebView2 over the Chrome DevTools Protocol.
// node cdp.mjs eval "<js>"   |   node cdp.mjs shot <name>
import { writeFileSync } from 'node:fs';

const [, , action, arg] = process.argv;
const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
const page = targets.find((t) => t.type === 'page' && /index\.html|tauri\.localhost/.test(t.url)) ?? targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target: ' + JSON.stringify(targets.map((t) => t.url)));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener('open', ok));
let id = 0;
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const my = ++id;
    const onMsg = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== my) return;
      ws.removeEventListener('message', onMsg);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id: my, method, params }));
  });

if (action === 'eval') {
  const res = await send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true });
  console.log(res.exceptionDetails ? 'EXCEPTION ' + JSON.stringify(res.exceptionDetails).slice(0, 500) : JSON.stringify(res.result.value, null, 1));
} else if (action === 'shot') {
  const res = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`D:/Development/portfolio/tmp/${arg}.png`, Buffer.from(res.data, 'base64'));
  console.log('saved', arg);
} else if (action === 'targets') {
  console.log(targets.map((t) => `${t.type} ${t.url}`).join('\n'));
}
ws.close();
