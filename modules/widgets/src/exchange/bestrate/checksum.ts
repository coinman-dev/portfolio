import { sha256 } from 'viem';
import { isBech32 } from './catalog';

/**
 * Checksums of typed-in addresses: a mistyped letter is caught here, and so is
 * an address of another network that looks the same (a Tron one for Solana).
 */
const BITCOIN = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const RIPPLE = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';

export function base58Decode(text: string, alphabet = BITCOIN): Uint8Array | null {
  let value = 0n;
  for (const char of text) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return null;
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  for (; value > 0n; value >>= 8n) bytes.unshift(Number(value & 0xffn));
  for (const char of text) {
    if (char !== alphabet[0]) break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

/** The version in front of a 20-byte hash, in hex ("41" for Tron), when the four checksum bytes are right. */
function hashVersion(address: string, alphabet?: string): string | null {
  const raw = base58Decode(address, alphabet);
  if (!raw || raw.length < 25) return null;
  const body = raw.slice(0, -4);
  const sum = sha256(sha256(body, 'bytes'), 'bytes');
  if (raw.slice(-4).some((b, i) => b !== sum[i])) return null;
  return Array.from(raw.slice(0, -24), (b) => b.toString(16).padStart(2, '0')).join('');
}

const isHash = (address: string, versions: string[], alphabet?: string) => versions.includes(hashVersion(address, alphabet) ?? '-');

/** bc1q… (version 0) has a bech32 checksum, bc1p… and later ones bech32m. */
const isSegwit = (address: string, prefix: string) =>
  isBech32(address, prefix, address[prefix.length + 1] === 'q' ? 1 : 0x2bc830a3);

/** Bitcoin Cash's q… and p… addresses, written without "bitcoincash:". */
function isCashAddr(address: string): boolean {
  const data = [...address].map((c) => 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.indexOf(c));
  if (data.includes(-1)) return false;
  let check = 1n;
  for (const v of [...[...'bitcoincash'].map((c) => c.charCodeAt(0) & 31), 0, ...data]) {
    const top = check >> 35n;
    check = ((check & 0x07ffffffffn) << 5n) ^ BigInt(v);
    [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n].forEach((g, i) => {
      if ((top >> BigInt(i)) & 1n) check ^= g;
    });
  }
  return check === 1n;
}

/** By address key (see `addressKey`); networks not here are checked elsewhere or have no checksum. */
export const CHECKSUMS: Record<string, (address: string) => boolean> = {
  btc: (a) => (a.startsWith('bc1') ? isSegwit(a, 'bc') : isHash(a, ['00', '05'])),
  ltc: (a) => (a.startsWith('ltc1') ? isSegwit(a, 'ltc') : isHash(a, ['30', '32', '05'])),
  doge: (a) => isHash(a, ['1e', '16']),
  bch: (a) => (/^[qp]/.test(a) ? isCashAddr(a) : isHash(a, ['00', '05'])),
  dash: (a) => isHash(a, ['4c', '10']),
  zec: (a) => isHash(a, ['1cb8', '1cbd']),
  TVM: (a) => isHash(a, ['41']),
  XRPL: (a) => isHash(a, ['00'], RIPPLE),
  // No checksum, but a key is 32 bytes: base58 of another network's address is not.
  SVM: (a) => base58Decode(a)?.length === 32,
};
