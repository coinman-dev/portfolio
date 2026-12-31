import { sha256 } from 'viem';

/**
 * Just enough of TON's cell format ("bag of cells") to read what a service
 * asks to sign, hash the signed message, and pass an address to a contract —
 * instead of a whole TON library.
 */
export interface Cell {
  bytes: Uint8Array;
  bits: number;
  refs: Cell[];
  exotic: boolean;
  level: number;
}

function bytesOf(boc: string): Uint8Array {
  const text = boc.trim();
  if (/^[0-9a-fA-F]+$/.test(text) && text.length % 2 === 0) {
    return Uint8Array.from(text.match(/../g)!, (h) => parseInt(h, 16));
  }
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

/** The root cell of a serialized message or payload (base64 or hex); throws when it is not one. */
export function parseBoc(boc: string): Cell {
  const data = bytesOf(boc);
  let at = 0;
  const read = (n: number) => {
    if (at + n > data.length) throw new Error('TON cell data is cut short');
    let value = 0;
    for (let i = 0; i < n; i++) value = value * 256 + data[at++];
    return value;
  };
  if (read(4) !== 0xb5ee9c72) throw new Error('not TON cell data');
  const flags = read(1);
  const size = flags & 7;
  const offset = read(1);
  const count = read(size);
  const roots = read(size);
  read(size); // absent cells
  read(offset); // total size
  if (roots !== 1 || count < 1 || count > 4096) throw new Error('unexpected TON cell data');
  const root = read(size);
  if (flags & 0x80) at += count * offset;
  const raw: { cell: Cell; refs: number[] }[] = [];
  for (let i = 0; i < count; i++) {
    const d1 = read(1);
    const d2 = read(1);
    const length = Math.ceil(d2 / 2);
    if ((d1 & 7) > 4 || at + length > data.length) throw new Error('unexpected TON cell data');
    const bytes = data.slice(at, at + length);
    at += length;
    let bits = length * 8;
    if (d2 % 2) {
      // The last byte ends with a 1 and zeros that mark where the data stops.
      const last = bytes[length - 1];
      if (!last) throw new Error('unexpected TON cell data');
      bits -= Math.log2(last & -last) + 1;
    }
    raw.push({
      cell: { bytes, bits, refs: [], exotic: !!(d1 & 8), level: d1 >> 5 },
      refs: Array.from({ length: d1 & 7 }, () => read(size)),
    });
  }
  raw.forEach(({ cell, refs }, i) => {
    // A cell points only at later ones, so there are no loops.
    cell.refs = refs.map((r) => {
      if (r <= i || r >= count) throw new Error('unexpected TON cell data');
      return raw[r].cell;
    });
  });
  return raw[root].cell;
}

/** Reads a cell's bits from the start. */
export function reader(cell: Cell) {
  let at = 0;
  const uint = (bits: number): bigint => {
    if (at + bits > cell.bits) throw new Error('TON cell data is cut short');
    let value = 0n;
    for (let i = 0; i < bits; i++, at++) value = (value << 1n) | BigInt((cell.bytes[at >> 3] >> (7 - (at & 7))) & 1);
    return value;
  };
  return {
    uint,
    coins: () => uint(Number(uint(4)) * 8),
    /** A standard address as `0:<hex>`; null for an empty one. */
    address(): string | null {
      const kind = uint(2);
      if (kind === 0n) return null;
      if (kind !== 2n || uint(1) !== 0n) throw new Error('unexpected TON address');
      const workchain = Number(BigInt.asIntN(8, uint(8)));
      return `${workchain}:${uint(256).toString(16).padStart(64, '0')}`;
    },
  };
}

/** A cell's hash (SHA-256 of its representation), hex. */
export function cellHash(cell: Cell): string {
  const seen = new Map<Cell, { hash: Uint8Array; depth: number }>();
  const visit = (c: Cell): { hash: Uint8Array; depth: number } => {
    const known = seen.get(c);
    if (known) return known;
    const refs = c.refs.map(visit);
    const head = [c.refs.length + (c.exotic ? 8 : 0) + 32 * c.level, Math.floor(c.bits / 8) + Math.ceil(c.bits / 8)];
    const repr = Uint8Array.from([
      ...head,
      ...c.bytes,
      ...refs.flatMap((r) => [r.depth >> 8, r.depth & 255]),
      ...refs.flatMap((r) => [...r.hash]),
    ]);
    const result = { hash: sha256(repr, 'bytes'), depth: refs.length ? Math.max(...refs.map((r) => r.depth)) + 1 : 0 };
    seen.set(c, result);
    return result;
  };
  return [...visit(cell).hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** An address (`0:<hex>`) as the one-cell slice contracts take, base64. */
export function addressSlice(raw: string): string {
  const [workchain, hash] = raw.split(':');
  // addr_std: tag 10, no anycast, 8-bit workchain, 256-bit hash; then the end mark.
  const value = (((((4n << 8n) | BigInt.asUintN(8, BigInt(workchain))) << 256n) | BigInt(`0x${hash}`)) << 5n) | 16n;
  const data = value.toString(16).padStart(68, '0');
  const bytes = `b5ee9c72010101010024000043${data}`.match(/../g)!.map((h) => parseInt(h, 16));
  return btoa(String.fromCharCode(...bytes));
}
