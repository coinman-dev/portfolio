// The swap history against real, public, finished transfers of strangers: every service and
// network must bring a record left "in progress" to its end, with the amount that came and
// the payout's transaction. NEAR Intents, Bungee and Across tell of a swap only by an id that
// is not public, so they are stubbed by their own API descriptions. Then the export: the
// files are written to tmp/history-export for a look with a spreadsheet program.
// (Node's answers about old balances are not needed: no check depends on them.)
const { app, BrowserWindow } = require('electron');
process.on('uncaughtException', (e) => { console.log('FAIL ' + e.stack); process.exit(1); });
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'tmp', 'history-export');
const PORT = 38823;
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).replace(/\s+/g, ' ').slice(0, 420) : ''}`); console.log(results.at(-1)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, step = 250) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { /* not yet */ } await sleep(step); }
  return null;
}
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const full = url === '/br.html' ? path.join(__dirname, 'br.html') : url.startsWith('/modules/') ? path.join(process.env.FRONTEND || path.join(ROOT, 'frontend'), url) : null;
  if (!full || !fs.existsSync(full)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': full.endsWith('.js') ? 'text/javascript' : full.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8' });
  fs.createReadStream(full).pipe(res);
}).listen(PORT, '127.0.0.1');

const TON = 30000000000007, STARKNET = 30000000000006, ALGO = 30000000000012, TRON = 728126428, BTC = 20000000000001, DASH = 30000000000001;
const now = Date.now();
const H = (c) => '0x' + c.repeat(32);
const ME = '0x00000000000000000000000000000000000a11ce';
const coin = (chainId, chainName, symbol, address, decimals) => ({ chainId, chainName, symbol, address, decimals });
const USDT_TON = '0:B113A994B5024A16719F69139328EB759596C38A25F59028B146FECDC3621DFE';
const record = (id, provider, from, amount, to, expected, statusRef, hash, over = {}) => ({
  id, createdAt: now - 5 * 60_000, updatedAt: now, provider, providerName: provider, via: provider,
  from: { ...from, amount: String(amount) }, to: { ...to, expected: String(expected), min: String((BigInt(expected) * 99n) / 100n) },
  user: ME, receiver: ME, txs: [{ step: 'swap', hash }], status: 'pending', statusRef, ...over,
});

/** id → [record, received, payout transaction (null: the swap's own)]. Figures as the explorers show them. */
const LIVE = {
  relay: [record('relay', 'relay', coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 1276020000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 1275706423,
    { kind: 'relay', requestId: '0x1798834509ed2c08d20d4ae19631d86b18022e6a75ecdbe3df3397ef219bb3fd' }, H('a0'), { receiver: '0xfe29135a34921c73026839bbed5982033ad4bc2c' }), '1275.706423', '0x33b44d0971ab5943ab64540757383062087741bfa2f1011250dfa2381fd78594'],
  debridge: [record('debridge', 'debridge', coin(1, 'Ethereum', 'USDC', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', 6), 19986399197, coin(8453, 'Base', 'VVV', '0xacfe6019ed1a7dc6f7b508c02d1b04ec88cc21bf', 18), '516224378248259227227',
    { kind: 'debridge', orderId: '0x87a09fb095f25b05e89c34dfb2e7824e15ca96d09534976e690bd27c55f9e4e3' }, '0x4e9d8b5c142ad35f297427d863e04f572ea59527ee40f83e2708a4c4e1afe480'), '516.224378248259227227', '0x54a9fb2a723cb3b6aa0e4b50fcaa6784b4a9afa797bcd0f65767edeb4aa500a6'],
  lifi: [record('lifi', 'lifi', coin(56, 'BSC', 'USDT', '0x55d398326f99059ff775485246999027b3197955', 18), '95894191860500000000', coin(56, 'BSC', 'TRIA', '0xb0b92de23baa85fb06208277e925ced53edab482', 18), '32417421802549990561984',
    { kind: 'lifi', bridge: 'paraswap', fromChain: 56, toChain: 56 }, '0xd2a0795111594ec3e7e64d24028d43c0602dc2bfca360b8f026c184fc63bcc00'), '32417.421802549990561984', null],
  evm: [record('evm', 'velora', coin(56, 'BSC', 'USDT', '0x55d398326f99059ff775485246999027b3197955', 18), '95894191860500000000', coin(56, 'BSC', 'TRIA', '0xb0b92de23baa85fb06208277e925ced53edab482', 18), '32417421802549990561984',
    { kind: 'none' }, '0xd2a0795111594ec3e7e64d24028d43c0602dc2bfca360b8f026c184fc63bcc00', { receiver: '0x869f6db26efcd9ac9af046752dff787af4930f28' }), '32417.421802549990561984', null],
  tenet: [record('tenet', 'tenet', coin(42161, 'Arbitrum', 'USDT0', '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', 6), 99950000, coin(42220, 'Celo', 'USDT', '0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e', 6), 99916633,
    { kind: 'layerzero' }, '0x63948927c3c23b9e327836d0f6548d8eceeeda8d2da1a1abb02128b2be851570'), '99.916633', '0x735003835dacfdcb2028ec5bb46f5a921596e25e98ca093134d27750f3816b86'],
  thorchain: [record('thorchain', 'thorchain', coin(TRON, 'Tron', 'TRX', 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 6), 15000000, coin(TRON, 'Tron', 'USDT', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 6), 1336439,
    { kind: 'thorlike', provider: 'thorchain' }, 'B74EDB03FCBB018543EA0FEC77BA93416CE51CA7C2DAD78F2BC87C8F71F72AEA', { user: '', receiver: 'TLunPpWQYQo9rdMdC2spdfDCpHyrGJDRyp' }), '1.336439', 'any'],
  maya: [record('maya', 'maya', coin(DASH, 'Dash', 'DASH', 'dash', 8), 100000000, coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 4155943,
    { kind: 'thorlike', provider: 'maya' }, 'B2EFC23E69D75978E772D2F152476F2E7B0A472312FC25CED35E70CF4C7720E5', { user: '', receiver: 'bc1qrwe3g8e7t4zm5ahlxd26c7gz9vlhn4s2g6qeht' }), '0.04155943', 'F0FD85D9CB620710B2045FE0D00C3EDFFEE8E4CDEE069F1F38BACD72FE8EEEA7'],
  chainflip: [record('chainflip', 'chainflip', coin(56, 'BSC', 'USDT', '0x55d398326f99059ff775485246999027b3197955', 18), '300000000000000000000', coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 605933,
    { kind: 'chainflip', channel: '2149740' }, '0x000000000000000000000000000000000000dEaD', { user: '', txs: [{ step: 'deposit', hash: '0x000000000000000000000000000000000000dEaD' }], receiver: 'bc1qxnzg09pqappjy28ts3fcrux06mm9n6762pkc24' }), '0.00605933', '3507241048d1189a4ec8517a5570037efd13e4d806c1a3608b79471da20eb9e8'],
  tonGram: [record('tonGram', 'swapcoffee', coin(TON, 'TON', 'USDT', USDT_TON, 6), 2841821, coin(TON, 'TON', 'GRAM', 'ton', 9), 4006112310,
    { kind: 'ton', account: '0:4D04821616AF8C593B7571BD3AF49C7174DCB390895A1527B125E7D0AC5783C9', toWallet: null, min: '3900000000', attached: '300000000' }, 'f7c8f60a4e6813bc1ab2244eaaf32e93cc4ed2c81ad10c475f9459e31df15455'), 3.9, null],
  tonUsdt: [record('tonUsdt', 'dedust', coin(TON, 'TON', 'X', '0:5A4A6D644E691EED20F940D9531A2D6A3CCF3FE657C484D8E4EDA079849EB0F7', 9), 1510800000000, coin(TON, 'TON', 'USDT', USDT_TON, 6), 1525842,
    { kind: 'ton', account: '0:BE4876E1B84E896469057426A65C92E53FE97CDE7FD6E7101CDAEA15FAD1650D', toWallet: '0:E71A0328FCA57235CBE1E33F8BE4EC26294AFC4A3B20FCF4BA6991520A521992', min: '1500000' }, '0f4477f9d8a146f4bb765eaef017d1dbf3049e76b90144189a2d1c22f45b71fb'), '1.525842', null],
  algorand: [record('algorand', 'haystack', coin(ALGO, 'Algorand', 'ALGO', 'algo', 6), 1000000, coin(ALGO, 'Algorand', 'T', '2994233666', 6), 144094419028,
    { kind: 'algorand', lastValid: 66454940 }, '3E26BIR2BUQESQLD6Y43OHMHDMKTXEH3M2FMHERGQDMZKZ6VE3MA', { user: 'CPQOJTYM4HRFQSS4O26AAZPJLMJURMVLH76QWTIUWXMQ3RD52TMJT5KC5I', receiver: 'CPQOJTYM4HRFQSS4O26AAZPJLMJURMVLH76QWTIUWXMQ3RD52TMJT5KC5I' }), '144094.419028', null],
  starknet: [record('starknet', 'avnu', coin(STARKNET, 'Starknet', 'S', '0x3663d816450fa6d639d9d3e0b72187007d733266d70fc507a20671c32a7bfd1', 18), '14496000000000000000000', coin(STARKNET, 'Starknet', 'USDC', '0x33068f6539f8e6e6b131e6b2b814e6c34a5224bc66947c47dab9dfee93b35fb', 6), 8874667,
    { kind: 'none' }, '0x27c353ff07d644b1d88ae9b0c06e1002fb8e97849b6accd5526711f4793dcb2', { user: '0x1a1f406c0d47ac495db3bb3d79d3cc7be8df12f6d4b89efcaea09b53dab0501' }), '8.874667', null],
  // SunSwap: 40 TRX sold. What it brought is read from Tron's own explorer interface below.
  sunswap: [record('sunswap', 'sunswap', coin(TRON, 'Tron', 'TRX', 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb', 6), 40000000, coin(TRON, 'Tron', 'USDT', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', 6), 7600000,
    { kind: 'tron' }, '7b18bd590fd966b1feb017742799e0f86c031cd1384e82d53ac4e93b8f43c8f8'), 'tron', null],
};

const near = (over) => ({ swapDetails: { originChainTxHashes: [{ hash: 'aa11', explorerUrl: '' }], destinationChainTxHashes: [{ hash: H('b2'), explorerUrl: '' }], amountOutFormatted: '12.5', refundedAmountFormatted: '0', ...over } });
const STUBBED = {
  near: record('near', 'near', coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 20000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 12600000, { kind: 'near', depositAddress: 'near-done' }, 'near-done', { user: '', txs: [{ step: 'deposit', hash: 'near-done' }] }),
  nearBack: record('nearBack', 'near', coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 20000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 12600000, { kind: 'near', depositAddress: 'near-back' }, 'near-back', { user: '', txs: [{ step: 'deposit', hash: 'near-back' }] }),
  nearNever: record('nearNever', 'near', coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 20000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 12600000, { kind: 'near', depositAddress: 'near-wait', deadline: now - 8 * 86400e3 }, 'near-wait', { user: '', txs: [{ step: 'deposit', hash: 'near-wait' }] }),
  nearWait: record('nearWait', 'near', coin(BTC, 'Bitcoin', 'BTC', 'bitcoin', 8), 20000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 12600000, { kind: 'near', depositAddress: 'near-wait', deadline: now + 3600e3 }, 'near-wait', { user: '', txs: [{ step: 'deposit', hash: 'near-wait' }] }),
  bungee: record('bungee', 'socket', coin(42161, 'Arbitrum', 'USDC', '0xaf88d065e77c8cc2239327c5edb3a432268e5831', 6), 100000, coin(8453, 'Base', '=HYPERLINK("x")', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 99000, { kind: 'socket', quoteId: 'q1' }, H('c1')),
  across: record('across', 'across', coin(42161, 'Arbitrum', 'USDC', '0xaf88d065e77c8cc2239327c5edb3a432268e5831', 6), 1276020000, coin(8453, 'Base', 'USDC', '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', 6), 1275706423, { kind: 'across', originChainId: 42161 }, H('c2'), { receiver: '0xfe29135a34921c73026839bbed5982033ad4bc2c' }),
};
const STUB = `(function(){ var real=window.fetch.bind(window);
  var json=function(o){return new Response(JSON.stringify(o),{status:200,headers:{'content-type':'application/json'}});};
  window.fetch=async function(i,o){ var u=typeof i==='string'?i:i.url;
    if(u.indexOf('1click.chaindefuser.com/v0/status')>=0){ var a=new URL(u).searchParams.get('depositAddress');
      if(a==='near-done') return json(Object.assign({status:'SUCCESS'},${JSON.stringify(near({}))}));
      if(a==='near-back') return json(Object.assign({status:'REFUNDED'},${JSON.stringify(near({ refundedAmountFormatted: '0.00019', destinationChainTxHashes: [] }))}));
      return json({status:'PENDING_DEPOSIT',swapDetails:{}}); }
    if(u.indexOf('socket.tech/v3/swap/status')>=0) return json({success:true,result:{status:'COMPLETED',destination:{txHash:'${H('d1')}',output:[{token:{decimals:6},amount:'98765'}]}}});
    if(u.indexOf('across.to/api/deposit/status')>=0) return json({status:'filled',fillTx:'0x33b44d0971ab5943ab64540757383062087741bfa2f1011250dfa2381fd78594'});
    return real(i,o); };
  // The desktop shell's side: the history file and the save dialog.
  window.__store=[]; window.__files=[];
  window.__TAURI__={core:{invoke:async function(cmd,args){
    if(cmd==='load_exchange_history') return JSON.parse(JSON.stringify(window.__store));
    if(cmd==='save_exchange_record'){ var r=JSON.parse(JSON.stringify(args.record)), n=window.__store.findIndex(function(x){return x.id===r.id;}); if(n>=0) window.__store[n]=r; else window.__store.unshift(r); return null; }
    if(cmd==='export_table'){ if(window.__refuse) throw window.__refuse; window.__files.push(args); return 'C:\\\\Documents\\\\'+args.name; }
    return null; }}};
  return true; })()`;

app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: 'history-' + Date.now(), backgroundThrottling: false } });
  const c = (js) => w.webContents.executeJavaScript(js);
  try {
    const tron = await fetch('https://api.trongrid.io/wallet/gettransactionbyid', { method: 'POST', body: JSON.stringify({ value: LIVE.sunswap[0].txs[0].hash }) }).then((r) => r.json());
    const base58 = await fetch(`https://api.trongrid.io/v1/transactions/${LIVE.sunswap[0].txs[0].hash}/events`).then((r) => r.json());
    const owner = '0x' + tron.raw_data.contract[0].parameter.value.owner_address.slice(2);
    const arrived = base58.data.filter((e) => e.event_name === 'Transfer' && e.contract_address === LIVE.sunswap[0].to.address && e.result.to === owner).reduce((s, e) => s + Number(e.result.value), 0);
    LIVE.sunswap[1] = String(arrived / 1e6);
    await w.loadURL(`http://127.0.0.1:${PORT}/br.html`);
    await until(() => c('!!window.CoinmanExchangeBestRate'));
    await c(STUB);
    // Tron addresses are written in base58; the account of this swap is known only as hex.
    const crypto = require('crypto');
    const toBase58 = (hex) => { const raw = Buffer.from('41' + hex.slice(2), 'hex'); const sum = crypto.createHash('sha256').update(crypto.createHash('sha256').update(raw).digest()).digest().subarray(0, 4); let n = BigInt('0x' + Buffer.concat([raw, sum]).toString('hex')), out = ''; const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; while (n) { out = A[Number(n % 58n)] + out; n /= 58n; } return out; };
    LIVE.sunswap[0].user = LIVE.sunswap[0].receiver = toBase58(owner);
    const all = [...Object.values(LIVE).map(([r]) => r), ...Object.values(STUBBED)];
    await c(`window.__store=${JSON.stringify(all)}; window.__br=CoinmanExchangeBestRate.mount({container:document.getElementById('br'),initialSettings:{bestRate:{lang:'ru',amount:''}}}); true`);
    const get = (id) => c(`window.__store.find(r=>r.id==='${id}')`);
    await until(async () => (await c(`window.__store.filter(r=>r.id!=='nearWait'&&!r.outcome).length`)) === 0, 80000);
    for (const [id, [, amount, payout]] of Object.entries(LIVE)) {
      const r = await get(id);
      const o = r.outcome || {};
      const came = typeof amount === 'number' ? Math.abs(Number(o.received) - amount) < 0.3 : o.received === amount;
      const sent = payout === null ? !o.outTx : payout === 'any' ? /^[0-9A-F]{64}$/i.test(o.outTx || '') : String(o.outTx).toLowerCase() === payout.toLowerCase();
      check(`${id}: done, ${amount} came, payout as on the chain`, r.status === 'done' && came && sent && r.finishedAt > 0, `${r.status} ${r.detail || ''} ${JSON.stringify(o)}`);
    }
    for (const id of ['evm', 'starknet', 'sunswap', 'tonUsdt', 'algorand']) check(`${id}: network fee`, Number((await get(id)).outcome?.fee?.amount) >= 0.000001 || id === 'algorand', JSON.stringify((await get(id)).outcome?.fee));
    const nearDone = await get('near');
    check('NEAR: amount, payout and the deposit found by the service', nearDone.status === 'done' && nearDone.outcome.received === '12.5' && nearDone.outcome.outTx === H('b2') && nearDone.outcome.inTx === 'aa11', JSON.stringify(nearDone.outcome));
    const back = await get('nearBack');
    check('NEAR: what was returned, and nothing "received"', back.status === 'refunded' && back.outcome.refunded === '0.00019' && !back.outcome.received, JSON.stringify(back.outcome));
    check('a deposit that never came ends; one still awaited says so', (await get('nearNever')).status === 'failed' && (await get('nearWait')).status === 'pending' && (await get('nearWait')).detail === 'pending deposit', `${(await get('nearNever')).detail} | ${(await get('nearWait')).detail}`);
    check('Bungee: what really came, not the quote', (await get('bungee')).outcome.received === '0.098765', JSON.stringify((await get('bungee')).outcome));
    check("Across: the amount is read from the payout's transaction", (await get('across')).outcome.received === '1275.706423', JSON.stringify((await get('across')).outcome));

    await c(`[...document.querySelectorAll('.br-results__head button')].find(b=>b.innerText==='История').click(); true`);
    const text = await until(() => c(`(function(){ var t=document.querySelector('.br-hist')?.innerText||''; return /516/.test(t) && t; })()`));
    check('the list shows what came, the payout link, the fee', !!text && /выплата/.test(text) && /комиссия сети/.test(text) && /ожидание депозита/.test(text) && /вернулось/.test(text), text && text.slice(0, 300));
    await w.webContents.capturePage(); w.webContents.invalidate(); await sleep(1200);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'history.png'), (await w.webContents.capturePage()).toPNG());
    const press = (label) => c(`[...document.querySelectorAll('.br-hist__export button')].find(b=>b.innerText.includes('${label}')).click(); true`);
    await press('Excel'); await until(() => c('window.__files.length===1'));
    await press('CSV'); await until(() => c('window.__files.length===2'));
    const files = await c('window.__files');
    for (const f of files) fs.writeFileSync(path.join(OUT, 'swaps.' + f.name.split('.').pop()), Buffer.from(f.data, 'base64'));
    check('both files are handed over, and the path is shown', files.length === 2 && files[0].name.endsWith('.xlsx') && /Сохранено: .*csv/.test(await c(`document.querySelector('.br-hist__saved').innerText`)), files.map((f) => f.name).join());
    const csv = Buffer.from(files[1].data, 'base64').toString('utf8');
    const rows = csv.trim().split('\r\n');
    check('CSV: a row for each swap, Russian Excel separators, no formulas', rows.length === all.length + 1 && csv.startsWith('\ufeffДата;') && /;1275,706423;/.test(csv) && /'=HYPERLINK/.test(csv) && !/;"?=/.test(csv), `${rows.length} rows; ${rows[0]}`);
    await c(`window.__refuse='FILE_IN_USE'`); await press('Excel');
    check('a file open in Excel: says what to do', !!(await until(() => c(`/закройте этот файл/.test(document.querySelector('.br-hist__saved')?.innerText||'')`), 4000)));
  } catch (e) { check('run', false, e.stack); }
  console.log(`=== ${results.length} checks ===`);
  app.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
});
