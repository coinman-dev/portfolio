// Stands in for OneKey's injected Starknet provider (window.$onekey.starknet).
window.__mock = {
  account: '0x01234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234abcd1234567',
  chain: '0x534e5f4d41494e',
  connected: false,
  calls: [],
  listeners: {},
};
window.$onekey = {
  starknet: {
    async request(call) {
      const m = window.__mock;
      m.calls.push(JSON.parse(JSON.stringify(call)));
      switch (call.type) {
        case 'wallet_requestAccounts':
          if (call.params && call.params.silent_mode && !m.connected) return [];
          m.connected = true;
          return [m.account];
        case 'wallet_requestChainId':
          return m.chain;
        case 'wallet_addInvokeTransaction':
          if (m.rejectNext) { m.rejectNext = false; throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }
          return { transaction_hash: '0xfeed' };
        case 'wallet_signTypedData':
          return ['0x1', '0x2'];
        default:
          throw Object.assign(new Error('unsupported ' + call.type), { code: 4200 });
      }
    },
    on(event, fn) { (window.__mock.listeners[event] ||= []).push(fn); },
  },
};
window.__switchAccount = (a) => {
  window.__mock.account = a;
  (window.__mock.listeners.accountsChanged || []).forEach((f) => f([a]));
};

// The other networks OneKey's browser serves (test addresses, nobody's real ones).
window.__mock.net = [];
const netCall = (name, value) => { window.__mock.net.push(name); return value; };
const H64 = (c) => c.repeat(64);
Object.assign(window.$onekey, {
  solana: {
    publicKey: null,
    async connect(opts) {
      if (opts && opts.onlyIfTrusted && !this.publicKey) throw new Error('not trusted');
      this.publicKey = { toString: () => 'GnxN3xD1sD7jC8ZmXhJjc5QXvJdq7jqk6mXqZQb5n9Wz' };
      // A silent read of an address already given opens no window, so it is not an ask.
      if (opts && opts.onlyIfTrusted) { (window.__mock.silent ||= []).push('solana'); return { publicKey: this.publicKey }; }
      return netCall('solana', { publicKey: this.publicKey });
    },
  },
  tron: {
    tronWeb: null,
    // Like OneKey: the signed transaction comes back with the signature in it. Nothing is sent anywhere.
    async request({ method, params }) {
      const m = window.__mock;
      const address = m.tron || 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE';
      if (method === 'tron_requestAccounts') { this.tronWeb = { defaultAddress: { base58: address } }; return netCall('tron', { code: 200 }); }
      if (method === 'tron_accounts') return this.tronWeb || m.tron ? [address] : [];
      if (method === 'tron_signTransaction') {
        (m.tronSigned ||= []).push(JSON.parse(JSON.stringify(params)));
        if (m.rejectNext) { m.rejectNext = false; throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }
        return { ...params, ...(m.tronOther ? { txID: 'f'.repeat(64) } : {}), signature: ['ab'.repeat(64) + '1b'] };
      }
      throw new Error('unsupported');
    },
  },
  btc: {
    async requestAccounts() { return netCall('bitcoin', ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq']); },
    async getAccounts() { return ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq']; },
  },
  sui: {
    ok: false,
    async requestPermissions() { this.ok = true; netCall('sui'); return true; },
    async hasPermissions() { return this.ok; },
    async getAccounts() { return this.ok ? [{ address: '0x' + H64('a') }] : []; },
  },
  tonconnect: {
    async connect(v, req) {
      if (!req || !/tonconnect-manifest\.json$/.test(req.manifestUrl)) throw new Error('no manifest');
      return netCall('ton', { event: 'connect', payload: { items: [{ name: 'ton_addr', address: window.__mock.ton || '0:' + H64('b'), network: '-239' }] } });
    },
    async restoreConnection() { return { event: 'connect', payload: { items: [{ name: 'ton_addr', address: window.__mock.ton || '0:' + H64('b') }] } }; },
    // Like OneKey: params are JSON strings, the answer is the signed message. Nothing is sent anywhere.
    async send(message) {
      const m = window.__mock;
      const request = JSON.parse(message.params[0]);
      (m.tonSent ||= []).push({ method: message.method, request });
      if (m.rejectNext) { m.rejectNext = false; return { id: message.id, error: { code: 300, message: 'User declined the transaction' } }; }
      return { id: message.id, result: request.messages[0].payload };
    },
  },
  aptos: { async connect() { return netCall('aptos', { address: '0x' + H64('c'), publicKey: '0x00' }); } },
  cardano: {
    async enable() {
      netCall('cardano');
      return { getUsedAddresses: async () => ['01' + '11'.repeat(56)], getChangeAddress: async () => '01' + '11'.repeat(56) };
    },
  },
  cosmos: {
    async enable() { netCall('cosmos'); },
    async getKey() { return { bech32Address: 'cosmos1qypqxpq9qcrsszg2pvxq6rs0zqg3yyc5lzv7xu' }; },
  },
  stellar: { async getAddress() { return netCall('stellar', { address: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7' }); } },
  // Like OneKey 6.8.0: the legacy connect() fails, request({method:'connect'}) gives the list.
  algorand: {
    async connect() { throw new Error('Method not supported.'); },
    async request({ method, params }) {
      const m = window.__mock;
      const A = m.algo || 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
      if (method === 'connect') return netCall('algorand', [A]);
      if (method === 'accounts') return m.algo || m.net.includes('algorand') ? [A] : [];
      // ARC-1: null for a transaction with `signers`, else the signed one. Nothing is sent anywhere.
      if (method === 'algo_signTxn') {
        const list = params[0];
        (m.algoSigned ||= []).push(JSON.parse(JSON.stringify(list)));
        if (m.rejectNext) { m.rejectNext = false; throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); }
        return list.map((t) => {
          if (Array.isArray(t.signers)) return null;
          const raw = [...atob(t.txn)].map((c) => c.charCodeAt(0));
          if (m.algoOther) raw[raw.length - 1] ^= 1;
          return btoa(String.fromCharCode(0x82, 0xa3, 0x73, 0x69, 0x67, 0xc4, 64, ...Array(64).fill(7), 0xa3, 0x74, 0x78, 0x6e, ...raw));
        });
      }
      throw new Error('Method not supported.');
    },
  },
});
