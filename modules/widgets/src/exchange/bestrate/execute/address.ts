const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Decode(text: string): Uint8Array {
  let value = 0n;
  for (const char of text) {
    const digit = BASE58.indexOf(char);
    if (digit < 0) throw new Error('bad base58');
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  for (const char of text) {
    if (char !== '1') break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

const hex = (bytes: Uint8Array) => `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;

/**
 * How a receiver address is written inside a cross-chain order: 20 bytes for
 * EVM and Tron (without Tron's 0x41 prefix), 32 bytes for Solana.
 */
export function receiverBytes(address: string): string {
  if (/^0x[0-9a-fA-F]{40}$/.test(address)) return address.toLowerCase();
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
    const raw = base58Decode(address); // 0x41 + 20 bytes + 4-byte checksum
    return hex(raw.slice(1, 21));
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return hex(base58Decode(address));
  throw new Error(`unsupported address ${address}`);
}
