// Public TON wallets for the tests, read from Toncenter. Never the user's own.
const USDT = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tc = async (p) => { for (let i = 0; i < 4; i++) { const r = await fetch('https://toncenter.com/api/v3' + p); if (r.ok) return r.json(); await sleep(1500); } throw new Error('toncenter ' + p); };

/**
 * Public wallets that hold USDT and coins and have been quiet for a while: those
 * of active traders empty themselves while the test runs.
 */
async function publicWallets() {
  const quiet = [];
  for (let page = 0; page < 5 && !(quiet.some((w) => w.coins > 14e9) && quiet.some((w) => w.usdt > 6e6 && w.coins > 2.5e9)); page++) {
    const holders = (await tc(`/jetton/wallets?limit=250&offset=${page * 250 + Math.floor(Math.random() * 20) * 1250}&exclude_zero_balance=true&jetton_address=${USDT}`)).jetton_wallets;
    await sleep(1200);
    const states = (await tc('/walletStates?' + holders.map((j) => 'address=' + encodeURIComponent(j.owner)).join('&'))).wallets;
    await sleep(1200);
    for (const w of states) {
      const j = holders.find((x) => x.owner === w.address);
      if (w.status === 'active' && /^wallet v[45]/.test(w.wallet_type || '') && Number(w.balance) > 2.5e9) quiet.push({ address: w.address, coins: Number(w.balance), usdt: Number(j.balance), jetton: j.address, lt: BigInt(w.last_transaction_lt || 0) });
    }
  }
  // The longest quiet first.
  quiet.sort((a, b) => (a.lt < b.lt ? -1 : 1));
  const coins = quiet.find((w) => w.coins > 14e9);
  const usdt = quiet.find((w) => w.usdt > 6e6);
  return { coins: coins?.address, coinsUsdtWallet: coins?.jetton, usdt: usdt?.address, looked: quiet.length };
}

module.exports = { publicWallets };
