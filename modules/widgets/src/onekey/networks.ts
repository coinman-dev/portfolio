import type { OneKeyNetwork, SignAlgorandParams, SignedTron, SignTronParams, TonMessage } from './protocol';

/**
 * The page's adapters for OneKey's other providers (`window.$onekey.*`): how
 * each network gives its address. `connect` may open OneKey's connect window;
 * `silent` only reads an address OneKey already gave this page.
 */

export interface NetworkAdapter {
  available(root: any): boolean;
  connect(root: any): Promise<string>;
  silent?(root: any): Promise<string>;
}

const first = (list: unknown) => (Array.isArray(list) && list.length ? String(list[0] ?? '') : '');

/* ---------- address formats ---------- */

const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}

/** Bech32 (not m) with no length limit, as Cardano writes addresses. */
export function bech32(prefix: string, bytes: Uint8Array): string {
  const words: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);
  const expand = [...prefix].map((c) => c.charCodeAt(0) >> 5).concat([0], [...prefix].map((c) => c.charCodeAt(0) & 31));
  const mod = polymod([...expand, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >> (5 * (5 - i))) & 31);
  return `${prefix}1${[...words, ...checksum].map((w) => BECH32[w]).join('')}`;
}

const fromHex = (hex: string) => Uint8Array.from((hex.match(/../g) ?? []).map((h) => parseInt(h, 16)));

/** A CIP-30 address (hex bytes) as `addr1…`; one already in bech32 is kept. */
export function cardanoAddress(value: string): string {
  const text = String(value ?? '').trim();
  if (/^addr1[0-9a-z]+$/.test(text)) return text;
  if (!/^[0-9a-fA-F]+$/.test(text) || text.length < 58) return '';
  const bytes = fromHex(text);
  // Header: high nibble = kind (stake addresses 14/15), low nibble = network (1 = mainnet).
  if ((bytes[0] & 0x0f) !== 1) return '';
  return bech32((bytes[0] >> 4) >= 14 ? 'stake' : 'addr', bytes);
}

function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/**
 * TON's raw `0:<hex>` in the user-facing form: non-bounceable (`UQ…`) as wallets
 * show accounts, or bounceable (`EQ…`) for contracts, which send coins back on an error.
 */
export function tonFriendly(raw: string, bounceable = false): string {
  const match = /^(-?\d+):([0-9a-fA-F]{64})$/.exec(String(raw ?? '').trim());
  if (!match) return String(raw ?? '');
  const body = new Uint8Array(36);
  body[0] = bounceable ? 0x11 : 0x51;
  body[1] = Number(match[1]) & 0xff;
  body.set(fromHex(match[2]), 2);
  const crc = crc16(body.subarray(0, 34));
  body[34] = crc >> 8;
  body[35] = crc & 0xff;
  return btoa(String.fromCharCode(...body)).replace(/\+/g, '-').replace(/\//g, '_');
}

/* ---------- adapters ---------- */

const COSMOS_HUB = 'cosmoshub-4';

function tonManifest(): string {
  return new URL('tonconnect-manifest.json', location.href).href;
}

function tonAddress(event: any): string {
  if (event?.event === 'connect_error') throw new Error(event?.payload?.message || 'TON connection refused');
  const item = (event?.payload?.items ?? []).find((i: any) => i?.name === 'ton_addr');
  return item?.address ? tonFriendly(item.address) : '';
}

/**
 * Asks OneKey to sign and send a TON transaction (TON Connect's
 * sendTransaction); returns the signed message, base64. `from` makes OneKey
 * refuse it when another account is chosen there by then.
 */
export async function tonSend(root: any, request: { from: string; validUntil: number; messages: TonMessage[] }): Promise<string> {
  const reply = await root.tonconnect.send({
    method: 'sendTransaction',
    params: [
      JSON.stringify({
        valid_until: request.validUntil,
        network: '-239',
        from: request.from,
        messages: request.messages.map(({ address, amount, payload }) => ({ address, amount, ...(payload ? { payload } : {}) })),
      }),
    ],
    id: String(Date.now()),
  });
  // 300 is TON Connect's "the user declined".
  if (reply?.error) {
    const declined = reply.error.code === 300;
    throw Object.assign(new Error(declined ? 'User rejected the request.' : reply.error.message || 'OneKey refused the transaction'), {
      code: declined ? 4001 : 5000,
    });
  }
  if (typeof reply?.result !== 'string' || !reply.result) throw new Error('OneKey returned no signed transaction.');
  return reply.result;
}

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** A Tron address (T…) as the `41…` hex that transactions carry; its checksum is OneKey's business. */
export function tronHex(address: string): string {
  let value = 0n;
  for (const c of address) {
    const digit = BASE58.indexOf(c);
    if (digit < 0) return '';
    value = value * 58n + BigInt(digit);
  }
  return value.toString(16).padStart(50, '0').slice(0, -8);
}

/** Asks OneKey to sign a Tron transaction; nothing is sent from here. */
export async function tronSign(root: any, transaction: SignTronParams['transaction']): Promise<SignedTron> {
  const reply = await root.tron.request({ method: 'tron_signTransaction', params: transaction });
  const signed = typeof reply === 'string' ? JSON.parse(reply) : reply;
  const signature = Array.isArray(signed?.signature) ? signed.signature[0] : signed?.signature;
  if (typeof signature !== 'string' || !signature) throw new Error('OneKey returned no signature.');
  return { signature, txID: signed.txID, rawDataHex: signed.raw_data_hex };
}

/**
 * Asks OneKey to sign the account's transactions of an Algorand group (ARC-1: an
 * empty `signers` marks one that is only shown). Nothing is sent from here.
 */
export async function algorandSign(root: any, transactions: SignAlgorandParams['transactions']): Promise<Array<string | null>> {
  const reply = await root.algorand.request({
    method: 'algo_signTxn',
    params: [transactions.map(({ txn, sign }) => (sign ? { txn } : { txn, signers: [] }))],
  });
  if (!Array.isArray(reply) || reply.length !== transactions.length) throw new Error('OneKey returned no signature.');
  return reply.map((item) => (typeof item === 'string' && item ? item : null));
}

export const NETWORK_ADAPTERS: Record<OneKeyNetwork, NetworkAdapter> = {
  solana: {
    available: (r) => !!r?.solana,
    async connect(r) {
      const res = await r.solana.connect();
      return String(res?.publicKey ?? r.solana.publicKey ?? '');
    },
    async silent(r) {
      const res = await r.solana.connect({ onlyIfTrusted: true });
      return String(res?.publicKey ?? '');
    },
  },
  tron: {
    available: (r) => !!r?.tron,
    async connect(r) {
      await r.tron.request({ method: 'tron_requestAccounts' });
      return String(r.tron.tronWeb?.defaultAddress?.base58 || first(await r.tron.request({ method: 'tron_accounts' })));
    },
    async silent(r) {
      return first(await r.tron.request({ method: 'tron_accounts' }));
    },
  },
  bitcoin: {
    available: (r) => !!r?.btc,
    connect: async (r) => first(await r.btc.requestAccounts()),
    silent: async (r) => first(await r.btc.getAccounts()),
  },
  sui: {
    available: (r) => !!r?.sui,
    async connect(r) {
      await r.sui.requestPermissions();
      return String((await r.sui.getAccounts())?.[0]?.address ?? '');
    },
    async silent(r) {
      if (!(await r.sui.hasPermissions())) return '';
      return String((await r.sui.getAccounts())?.[0]?.address ?? '');
    },
  },
  ton: {
    available: (r) => !!r?.tonconnect,
    connect: async (r) => tonAddress(await r.tonconnect.connect(2, { manifestUrl: tonManifest(), items: [{ name: 'ton_addr' }] })),
    silent: async (r) => tonAddress(await r.tonconnect.restoreConnection()),
  },
  aptos: {
    available: (r) => !!r?.aptos,
    connect: async (r) => String((await r.aptos.connect())?.address ?? ''),
    async silent(r) {
      if (typeof r.aptos.isConnected === 'function' && !r.aptos.isConnected()) return '';
      return String((await r.aptos.account())?.address ?? '');
    },
  },
  cardano: {
    available: (r) => !!r?.cardano,
    async connect(r) {
      const api = await r.cardano.enable();
      const used = await api.getUsedAddresses().catch(() => []);
      return cardanoAddress(first(used) || (await api.getChangeAddress()));
    },
  },
  cosmos: {
    available: (r) => !!r?.cosmos,
    async connect(r) {
      await r.cosmos.enable(COSMOS_HUB);
      return String((await r.cosmos.getKey(COSMOS_HUB))?.bech32Address ?? '');
    },
  },
  stellar: {
    available: (r) => !!r?.stellar,
    connect: async (r) => String((await r.stellar.getAddress())?.address ?? ''),
  },
  // OneKey's own algorand.connect() sends `algo_requestAccounts`, which the
  // OneKey app rejects ("Method not supported"); the app answers `connect`
  // and `accounts` (ProviderApiAlgo), each with a list of addresses.
  algorand: {
    available: (r) => !!r?.algorand,
    async connect(r) {
      if (typeof r.algorand.request !== 'function') return String((await r.algorand.connect())?.address ?? '');
      return first(await r.algorand.request({ method: 'connect' }));
    },
    async silent(r) {
      if (typeof r.algorand.request !== 'function') return '';
      return first(await r.algorand.request({ method: 'accounts' }));
    },
  },
};
