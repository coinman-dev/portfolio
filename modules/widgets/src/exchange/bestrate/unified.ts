import { blake2b } from '@noble/hashes/blake2b';
import { isBech32 } from './catalog';

/**
 * Zcash unified addresses (u1…, ZIP 316): several receivers in one address, scrambled
 * together so that a changed letter spoils all of it. Read here to tell whether coins
 * sent to it land in the shielded balance at all.
 */
const LETTERS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32M = 0x2bc830a3;
/** The receiver of the shielded pools Orchard and, since July 2026, Ironwood. */
const SHIELDED = 3;

function bytesOf(address: string): Uint8Array | null {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of address.slice(2, -6)) {
    value = ((value << 5) | LETTERS.indexOf(char)) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  // What is left over must be padding: fewer than five zero bits.
  return bits < 5 && (value & ((1 << bits) - 1)) === 0 ? Uint8Array.from(out) : null;
}

const xor = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => v ^ b[i]);
const personal = (kind: 'H' | 'G', round: number, part = 0) =>
  Uint8Array.from([...new TextEncoder().encode(`UA_F4Jumble_${kind}`), round, part & 0xff, part >> 8]);

/** Undoes F4Jumble: four rounds of BLAKE2b over the two parts of the message. */
function unscramble(message: Uint8Array): Uint8Array {
  const half = Math.min(64, message.length >> 1);
  const short = (round: number, data: Uint8Array) => blake2b(data, { dkLen: half, personalization: personal('H', round) });
  const long = (round: number, data: Uint8Array) => {
    const out = new Uint8Array(message.length - half);
    for (let at = 0, part = 0; at < out.length; at += 64, part++) {
      out.set(blake2b(data, { dkLen: 64, personalization: personal('G', round, part) }).subarray(0, out.length - at), at);
    }
    return out;
  };
  let left = message.slice(0, half);
  let right = message.slice(half);
  left = xor(left, short(1, right));
  right = xor(right, long(1, left));
  left = xor(left, short(0, right));
  right = xor(right, long(0, left));
  return Uint8Array.from([...left, ...right]);
}

/** The kinds of receivers in a unified address; null when it is not one. */
export function unifiedReceivers(address: string): number[] | null {
  const value = address.trim();
  if (!isBech32(value, 'u', BECH32M)) return null;
  const raw = bytesOf(value);
  if (!raw || raw.length < 48) return null;
  const data = unscramble(raw);
  const end = data.length - 16;
  // The padding names the kind of address: "u" and zeros.
  if (data[end] !== 0x75 || data.slice(end + 1).some((b) => b !== 0)) return null;
  const kinds: number[] = [];
  let at = 0;
  const number = () => {
    const first = data[at++];
    if (first < 253) return first;
    const size = first === 253 ? 2 : first === 254 ? 4 : 8;
    let sum = 0;
    for (let i = 0; i < size; i++) sum += data[at++] * 256 ** i;
    return sum;
  };
  while (at < end) {
    kinds.push(number());
    const size = number();
    at += size;
  }
  return at === end ? kinds : null;
}

/** Coins paid to this address arrive in the shielded balance. */
export const isShieldedZcash = (address: string): boolean => !!unifiedReceivers(address)?.includes(SHIELDED);
