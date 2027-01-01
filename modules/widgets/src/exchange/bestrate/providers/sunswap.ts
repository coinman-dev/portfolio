import { concatHex, encodeAbiParameters, encodeFunctionData, encodePacked, parseAbi, parseAbiParameters, toHex } from 'viem';
import { NoRoute, Provider, QuoteRequest } from '../types';
import { amountUSD, getJson, humanAmount, sameChain, sourceCoinUSD } from './common';
import { tr } from '../i18n';
import { tronToHex } from '../../approvals/codec';

/**
 * SunSwap (SUN.io), the exchange of the Tron network: quotes of its public API
 * and the call to its Universal Router, written here rather than taken from the
 * service. The router takes nothing for itself; the pools' fees are in the price.
 * Encoding as in SUN.io's universal-router-sdk 1.2.1 (TradePlanner).
 */
const SUN_API = 'https://open.sun.io/apiv2/quote/swap/routerUniversal';
export const TRON_CHAIN_ID = 728126428;
/** docs.sun.io/protocols/universal-router/reference/contract */
export const SUN_ROUTER = 'TQqgNg13s2DjvXhW1ky4v6TsR8wZGvb7Y4';
/** TRX itself, as LI.FI and SUN.io write it: the zero account. */
export const TRX = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';
export const WTRX = 'TNUC9Qb1rRpS5CbWLmNMxXBjyFoydXjWFR';
/** What can be encoded here: the coin's wrapper and the pools of four versions (not Curve, PSM or HTX). */
const POOLS = 'WTRX,SUNSWAP_V1,SUNSWAP_V2,SUNSWAP_V3,SUNSWAP_V4';
/** Network costs in TRX, rounded up: bandwidth and the user's 1% of the router's energy… */
const SWAP_COST_TRX = 1.5;
/** …and, when a token is sold, its two permissions (Tether's own contract is the dear one). */
const PERMISSIONS_COST_TRX = 15;

type Hex = `0x${string}`;
type Kind = 'wrap' | 'v1' | 'v2' | 'v3' | 'v4';

interface V4Key {
  token0: string;
  token1: string;
  hooks: string;
  fee: number;
  parameters: string;
}

interface Hop {
  kind: Kind;
  from: string;
  to: string;
  /** In millionths, V3. */
  fee: number;
  key?: V4Key;
}

export interface SunRoute {
  hops: Hop[];
  amountIn: bigint;
  amountOut: bigint;
  /** "TRX → USDT (V4)". */
  via: string;
}

const isTronAddress = (value: unknown): value is string => {
  try {
    return typeof value === 'string' && !!tronToHex(value);
  } catch {
    return false;
  }
};

/** A Tron address as the router's ABI has it: 20 bytes, TRX as zero. */
export const abiAddress = (address: string): Hex => `0x${tronToHex(address).slice(2)}`;

function readRoute(data: any, req: QuoteRequest): SunRoute | null {
  const tokens: string[] = Array.isArray(data?.tokens) ? data.tokens : [];
  const versions: string[] = Array.isArray(data?.poolVersions) ? data.poolVersions : [];
  if (versions.length < 1 || versions.length > 4 || tokens.length !== versions.length + 1 || !tokens.every(isTronAddress)) return null;
  // The route must be the pair and the amount asked for, whatever the service says.
  if (tokens[0] !== req.fromToken.address || tokens[tokens.length - 1] !== req.toToken.address) return null;
  if (String(data.amountInRaw) !== req.amount.toString() || !/^\d+$/.test(String(data.amountOutRaw)) || data.containsUnverifiedHook) return null;
  const hops: Hop[] = [];
  for (let i = 0; i < versions.length; i++) {
    const [from, to] = [tokens[i], tokens[i + 1]];
    if ([from, to].includes(TRX) && [from, to].includes(WTRX)) {
      hops.push({ kind: 'wrap', from, to, fee: 0 });
      continue;
    }
    const kind = versions[i] as Kind;
    const fee = Number(data.poolFees?.[i]);
    const key = data.poolKeys?.[i] as V4Key | null;
    if (!['v1', 'v2', 'v3', 'v4'].includes(kind)) return null;
    if (kind === 'v3' && !(Number.isInteger(fee) && fee > 0 && fee < 1 << 24)) return null;
    if (kind === 'v4') {
      const fits =
        !!key &&
        [key.token0, key.token1, key.hooks].every(isTronAddress) &&
        [key.token0, key.token1].includes(from) &&
        [key.token0, key.token1].includes(to) &&
        Number.isInteger(key.fee) &&
        /^(0x)?[0-9a-fA-F]{64}$/.test(String(key.parameters));
      if (!fits) return null;
    }
    hops.push({ kind, from, to, fee: fee || 0, key: kind === 'v4' ? key! : undefined });
  }
  const symbols: string[] = Array.isArray(data.symbols) ? data.symbols.map(String) : [];
  const names = [...new Set(hops.filter((h) => h.kind !== 'wrap').map((h) => h.kind.toUpperCase()))];
  const path = symbols.filter((s, i) => i === 0 || i === symbols.length - 1 || s !== 'WTRX').join(' → ');
  return { hops, amountIn: req.amount, amountOut: BigInt(data.amountOutRaw), via: `SunSwap ${names.join(' + ')}${hops.length > 2 ? `, ${path}` : ''}` };
}

/** The best route SUN.io has now that can be encoded here. */
export async function sunRoute(req: QuoteRequest, signal: AbortSignal): Promise<SunRoute> {
  const params = new URLSearchParams({
    fromToken: req.fromToken.address,
    toToken: req.toToken.address,
    amountIn: req.amount.toString(),
    typeList: POOLS,
  });
  const body = await getJson(`${SUN_API}?${params}`, { signal });
  if (body.code !== 0) throw new NoRoute(String(body.message || 'no route'));
  const routes = ((body.data ?? []) as any[]).map((d) => readRoute(d, req)).filter((r): r is SunRoute => !!r && r.amountOut > 0n);
  if (!routes.length) throw new NoRoute('no route');
  return routes.reduce((best, r) => (r.amountOut > best.amountOut ? r : best));
}

/* ---------- the router call ---------- */

const ROUTER_ABI = parseAbi(['function execute(bytes commands, bytes[] inputs, uint256 deadline) payable']);
/** The router's own marks: itself as the receiver, and "all it holds now". */
const ROUTER_ITSELF: Hex = '0x0000000000000000000000000000000000000002';
const ALL_HELD = 1n << 255n;
const NO_HOOK_DATA: Hex = '0x0000000000000000000000000000000000000000';

const COMMAND = { v3: 0x00, transferIn: 0x02, sweep: 0x04, v2: 0x08, wrap: 0x0b, unwrap: 0x0c, v1: 0x10, v4: 0x12 } as const;
const V4_ACTION = { swapSingle: 6, swap: 7, settle: 11, take: 14 } as const;

const SWAP_BY_PATH = parseAbiParameters('address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser');
const SWAP_BY_BYTES = parseAbiParameters('address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser');
const POOL_KEY = 'struct PoolKey { address currency0; address currency1; address hooks; uint24 fee; bytes32 parameters; }';
const PATH_KEY = 'struct PathKey { address intermediateCurrency; uint24 fee; address hooks; bytes hookData; bytes32 parameters; }';
const V4_SINGLE = parseAbiParameters([
  'Params params',
  'struct Params { PoolKey poolKey; bool zeroForOne; uint128 amountIn; uint128 amountOutMinimum; bytes hookData; }',
  POOL_KEY,
]);
const V4_MANY = parseAbiParameters([
  'Params params',
  'struct Params { address currencyIn; PathKey[] path; uint128 amountIn; uint128 amountOutMinimum; }',
  PATH_KEY,
]);

const bytes32 = (value: string): Hex => `0x${value.replace(/^0x/, '').toLowerCase()}`;

/** One V4_SWAP: pay in, swap through the pools, take everything out. */
function v4Input(hops: Hop[], amountIn: bigint, payerIsUser: boolean): Hex {
  const [first, last] = [hops[0], hops[hops.length - 1]];
  const swap =
    hops.length === 1
      ? encodeAbiParameters(V4_SINGLE, [
          {
            poolKey: {
              currency0: abiAddress(first.key!.token0),
              currency1: abiAddress(first.key!.token1),
              hooks: abiAddress(first.key!.hooks),
              fee: first.key!.fee,
              parameters: bytes32(first.key!.parameters),
            },
            zeroForOne: first.from === first.key!.token0,
            amountIn: 0n,
            amountOutMinimum: 0n,
            hookData: NO_HOOK_DATA,
          },
        ])
      : encodeAbiParameters(V4_MANY, [
          {
            currencyIn: abiAddress(first.from),
            path: hops.map((h) => ({
              intermediateCurrency: abiAddress(h.to),
              fee: h.key!.fee,
              hooks: abiAddress(h.key!.hooks),
              hookData: NO_HOOK_DATA,
              parameters: bytes32(h.key!.parameters),
            })),
            amountIn: 0n,
            amountOutMinimum: 0n,
          },
        ]);
  const actions = [V4_ACTION.settle, hops.length === 1 ? V4_ACTION.swapSingle : V4_ACTION.swap, V4_ACTION.take];
  return encodeAbiParameters(parseAbiParameters('bytes actions, bytes[] params'), [
    concatHex(actions.map((a) => toHex(a, { size: 1 }))),
    [
      encodeAbiParameters(parseAbiParameters('address currency, uint256 amount, bool payerIsUser'), [abiAddress(first.from), amountIn, payerIsUser]),
      swap,
      encodeAbiParameters(parseAbiParameters('address currency, address recipient, uint256 amount'), [abiAddress(last.to), ROUTER_ITSELF, 0n]),
    ],
  ]);
}

/**
 * `execute(commands, inputs, deadline)`: every swap leaves its output in the
 * router, and the last command pays `account` all of it, or reverts the whole
 * transaction when that is less than `minOut`. The router pays nobody but the
 * signer (its RecipientErr).
 */
export function sunSwapData(route: SunRoute, minOut: bigint, account: string, deadline: number): Hex {
  const commands: number[] = [];
  const inputs: Hex[] = [];
  const add = (command: number, input: Hex) => {
    commands.push(command);
    inputs.push(input);
  };
  const native = route.hops[0].from === TRX;
  let i = 0;
  while (i < route.hops.length) {
    const first = i === 0;
    const { kind } = route.hops[i];
    // Neighbouring pools of one version are one command (V1 swaps through one at a time).
    let end = i + 1;
    while (kind !== 'wrap' && kind !== 'v1' && end < route.hops.length && route.hops[end].kind === kind) end++;
    const hops = route.hops.slice(i, end);
    const amount = first ? route.amountIn : ALL_HELD;
    const payerIsUser = first && !native;
    const path = [hops[0].from, ...hops.map((h) => h.to)].map(abiAddress);
    if (kind === 'wrap') {
      if (hops[0].from === TRX) {
        add(COMMAND.wrap, encodeAbiParameters(parseAbiParameters('address recipient, uint256 amount'), [ROUTER_ITSELF, amount]));
      } else {
        // Unwrapping spends only what the router holds: the user's WTRX goes there first.
        if (first) add(COMMAND.transferIn, encodeAbiParameters(parseAbiParameters('address token, address recipient, uint160 amount'), [abiAddress(WTRX), ROUTER_ITSELF, amount]));
        add(COMMAND.unwrap, encodeAbiParameters(parseAbiParameters('address recipient, uint256 amountMin'), [ROUTER_ITSELF, 0n]));
      }
    } else if (kind === 'v4') {
      add(COMMAND.v4, v4Input(hops, amount, payerIsUser));
    } else if (kind === 'v3') {
      const types = ['address', ...hops.flatMap(() => ['uint24', 'address'])];
      const values = [path[0], ...hops.flatMap((h, n) => [h.fee, path[n + 1]])];
      add(COMMAND.v3, encodeAbiParameters(SWAP_BY_BYTES, [ROUTER_ITSELF, amount, 0n, encodePacked(types, values), payerIsUser]));
    } else {
      // V1 takes TRX by what the router holds.
      add(COMMAND[kind], encodeAbiParameters(SWAP_BY_PATH, [ROUTER_ITSELF, kind === 'v1' && native ? ALL_HELD : amount, 0n, path, payerIsUser]));
    }
    i = end;
  }
  const out = route.hops[route.hops.length - 1].to;
  add(COMMAND.sweep, encodeAbiParameters(parseAbiParameters('address token, address recipient, uint160 amountMin'), [abiAddress(out), abiAddress(account), minOut]));
  return encodeFunctionData({
    abi: ROUTER_ABI,
    functionName: 'execute',
    args: [concatHex(commands.map((c) => toHex(c, { size: 1 }))), inputs, BigInt(deadline)],
  });
}

export const sunswapProvider: Provider = {
  id: 'sunswap',
  name: 'SunSwap',
  async quote(req, signal) {
    if (req.fromChain.id !== TRON_CHAIN_ID || !sameChain(req)) throw new NoRoute(tr('swaps within Tron only'));
    const route = await sunRoute(req, signal);
    const cost = SWAP_COST_TRX + (req.fromToken.address === TRX ? 0 : PERMISSIONS_COST_TRX);
    const site = new URLSearchParams({
      tokenAddress: req.fromToken.address,
      toTokenAddress: req.toToken.address,
      amount: humanAmount(req.amount, req.fromToken.decimals),
    });
    return [
      {
        id: 'sunswap:route',
        provider: 'sunswap',
        providerName: 'SunSwap',
        via: route.via,
        toAmount: route.amountOut,
        toAmountMin: (route.amountOut * BigInt(10_000 - req.slippageBps)) / 10_000n,
        toUSD: amountUSD(route.amountOut, req.toToken),
        gasUSD: sourceCoinUSD(req) > 0 ? cost * sourceCoinUSD(req) : null,
        extraUSD: 0,
        serviceFeePct: 0,
        serviceFeeNote: 'none of its own; the pool fee is in the price',
        fees: [],
        durationSec: req.fromToken.address === TRX ? 6 : 40,
        reliability: 3,
        site: { name: 'sun.io', url: `https://sun.io/#/home?${site}` },
      },
    ];
  },
};
