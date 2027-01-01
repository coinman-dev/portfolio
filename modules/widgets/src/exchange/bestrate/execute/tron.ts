import { decodeErrorResult, encodeFunctionData, parseAbi, sha256 } from 'viem';
import { QuoteRequest } from '../types';
import { SUN_ROUTER, SunRoute, TRX, abiAddress, sunRoute, sunSwapData } from '../providers/sunswap';
import { bytesToHex, hexToBytes, tronToHex } from '../../approvals/codec';
import { tr } from '../i18n';

/**
 * Swaps within Tron signed in OneKey, through the CoinMan page in its browser.
 * The transactions are put together here byte by byte; TronGrid gives the chain's
 * state, a dry run and the way to the network, and OneKey only the signature.
 */

const TRONGRID = 'https://api.trongrid.io';
/** SUN.io's Permit2: tokens reach the router through it. Seen in the router's own calls. */
export const PERMIT2 = 'TTJxU3P8rHycAyFY4kVtGNfmnMH4ezcuM9';
/** OneKey has this long to sign, and the network to take the transaction. */
export const TRON_TX_TTL_S = 360;
/** The router's permission to take the token from Permit2. */
const PERMISSION_TTL_S = 1_800;
/** The most a transaction may burn for energy, in sun: a limit, not the price. */
const FEE_LIMIT = { permission: 50_000_000n, swap: 100_000_000n };
const TIMEOUT_MS = 15_000;
/** A signed transaction as the network counts it: the raw bytes, a signature and the result field. */
const EXTRA_BYTES = 134;

const ABI = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);
const PERMIT2_ABI = parseAbi([
  'function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
]);
const ERRORS = parseAbi([
  'error Error(string)',
  'error ExecutionFailed(uint256 commandIndex, bytes message)',
  'error InsufficientToken()',
  'error InsufficientETH()',
  'error TransactionDeadlinePassed()',
]);
const TRANSFER_TOPIC = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

type Hex = `0x${string}`;

async function trongrid(path: string, body: object, signal: AbortSignal): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    let status = 0;
    try {
      const res = await fetch(`${TRONGRID}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
      });
      status = res.status;
      if (res.ok) return await res.json();
    } catch (err) {
      if (signal.aborted) throw err;
    }
    // The free tier throttles bursts; a pause is enough.
    if (attempt >= 4 || (status && status !== 429 && status < 500)) {
      throw new Error(tr('the Tron node does not answer now ({status})', { status: status || '—' }));
    }
    await new Promise((resolve) => setTimeout(resolve, 900 * (attempt + 1)));
  }
}

const hex = (address: string) => tronToHex(address);
const words = (data: string) => data.match(/.{64}/g) ?? [];
const uint = (word: string | undefined) => (word ? BigInt(`0x${word}`) : 0n);

interface ConstantCall {
  ok: boolean;
  error?: string;
  result: string;
  energy: number;
  logs: any[];
  internal: any[];
}

/** Why a call reverted, in words when the contract gives any. */
function revertText(result: string, message: string): string {
  const read = (data: Hex): string => {
    try {
      const { errorName, args } = decodeErrorResult({ abi: ERRORS, data });
      if (errorName === 'Error') return String(args[0]);
      if (errorName === 'ExecutionFailed') return read(args[1]) || `command ${args[0]}`;
      if (errorName === 'TransactionDeadlinePassed') return tr('the time for this transaction has passed');
      return tr('less than the minimum would arrive');
    } catch {
      return data.length >= 10 ? data.slice(0, 10) : '';
    }
  };
  const words = result ? read(`0x${result}`) : '';
  return words || message || 'REVERT';
}

async function constantCall(owner: string, contract: string, data: Hex, value: bigint, signal: AbortSignal): Promise<ConstantCall> {
  const body = await trongrid(
    '/wallet/triggerconstantcontract',
    { owner_address: hex(owner), contract_address: hex(contract), data: data.slice(2), call_value: Number(value) },
    signal
  );
  const result = String(body?.constant_result?.[0] ?? '');
  const message = body?.result?.message ? new TextDecoder().decode(hexToBytes(String(body.result.message))) : '';
  const ok = body?.result?.result === true && body?.transaction?.ret?.[0]?.ret !== 'FAILED';
  return {
    ok,
    error: ok ? undefined : revertText(result, message),
    result,
    energy: Number(body?.energy_used ?? 0),
    logs: body?.logs ?? [],
    internal: body?.internal_transactions ?? [],
  };
}

/** TRX or a token on the account. */
export async function readTronBalance(token: string, account: string, signal: AbortSignal): Promise<bigint> {
  if (token === TRX) {
    const body = await trongrid('/wallet/getaccount', { address: hex(account) }, signal);
    return BigInt(body?.balance ?? 0);
  }
  const call = await constantCall(account, token, encodeFunctionData({ abi: ABI, functionName: 'balanceOf', args: [abiAddress(account)] }), 0n, signal);
  return uint(words(call.result)[0]);
}

/* ---------- a transaction, byte by byte ---------- */

const varint = (value: bigint): number[] => {
  const out: number[] = [];
  let rest = value;
  do {
    const low = Number(rest & 0x7fn);
    rest >>= 7n;
    out.push(rest > 0n ? low | 0x80 : low);
  } while (rest > 0n);
  return out;
};
/** Protobuf: field `n` as a number, and as bytes. */
const number = (n: number, value: bigint) => [...varint(BigInt(n << 3)), ...varint(value)];
const bytes = (n: number, value: ArrayLike<number>) => [...varint(BigInt((n << 3) | 2)), ...varint(BigInt(value.length)), ...Array.from(value)];

const TYPE_URL = 'type.googleapis.com/protocol.TriggerSmartContract';
const TRIGGER_SMART_CONTRACT = 31n;

/** A transaction as wallets take it. */
export interface TronTransaction {
  visible: false;
  txID: string;
  raw_data: {
    contract: Array<{ type: string; parameter: { type_url: string; value: Record<string, unknown> } }>;
    ref_block_bytes: string;
    ref_block_hash: string;
    expiration: number;
    timestamp: number;
    fee_limit: number;
  };
  raw_data_hex: string;
}

interface CallToSign {
  owner: string;
  contract: string;
  data: Hex;
  value: bigint;
  feeLimit: bigint;
}

interface BlockRef {
  bytes: string;
  hash: string;
  time: number;
}

/** A recent block: a transaction names one, so that it cannot be replayed on a fork. */
async function blockRef(signal: AbortSignal): Promise<BlockRef> {
  const block = await trongrid('/wallet/getnowblock', {}, signal);
  const id = String(block?.blockID ?? '');
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error(tr('the Tron node does not answer now ({status})', { status: '—' }));
  return { bytes: id.slice(12, 16), hash: id.slice(16, 32), time: Number(block.block_header?.raw_data?.timestamp) };
}

/** `TriggerSmartContract` in Tron's protobuf; the id is the SHA-256 of the raw bytes. */
export function buildTransaction(call: CallToSign, ref: BlockRef, timestamp: number, expiration: number): TronTransaction {
  const data = hexToBytes(call.data);
  const value = [
    ...bytes(1, hexToBytes(hex(call.owner))),
    ...bytes(2, hexToBytes(hex(call.contract))),
    ...(call.value > 0n ? number(3, call.value) : []),
    ...bytes(4, data),
  ];
  const contract = [...number(1, TRIGGER_SMART_CONTRACT), ...bytes(2, [...bytes(1, new TextEncoder().encode(TYPE_URL)), ...bytes(2, value)])];
  const raw = Uint8Array.from([
    ...bytes(1, hexToBytes(ref.bytes)),
    ...bytes(4, hexToBytes(ref.hash)),
    ...number(8, BigInt(expiration)),
    ...bytes(11, contract),
    ...number(14, BigInt(timestamp)),
    ...number(18, call.feeLimit),
  ]);
  return {
    visible: false,
    txID: sha256(raw).slice(2),
    raw_data: {
      contract: [
        {
          type: 'TriggerSmartContract',
          parameter: {
            type_url: TYPE_URL,
            value: {
              data: call.data.slice(2),
              owner_address: hex(call.owner),
              contract_address: hex(call.contract),
              ...(call.value > 0n ? { call_value: Number(call.value) } : {}),
            },
          },
        },
      ],
      ref_block_bytes: ref.bytes,
      ref_block_hash: ref.hash,
      expiration,
      timestamp,
      fee_limit: Number(call.feeLimit),
    },
    raw_data_hex: bytesToHex(raw),
  };
}

/* ---------- the plan ---------- */

export type TronStepKind = 'reset' | 'approve' | 'permit' | 'swap';

export interface TronStep {
  kind: TronStepKind;
  contract: string;
  data: Hex;
  value: bigint;
  feeLimit: bigint;
}

export interface TronSimulation {
  /** null: not possible yet, the router may not take the token before its permissions. */
  ok: boolean | null;
  error?: string;
  /** What reaches the account. */
  received?: bigint;
}

export interface TronSwapPlan {
  account: string;
  amount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  via: string;
  /** What is still to be signed, in order; the swap is last. */
  steps: TronStep[];
  simulation: TronSimulation;
  /** Network costs of all steps, in sun, and whether the account has them. */
  cost: bigint;
  trx: bigint;
  builtAt: number;
}

const approveData = (amount: bigint): Hex => encodeFunctionData({ abi: ABI, functionName: 'approve', args: [abiAddress(PERMIT2), amount] });

/** The permissions still missing for exactly `amount` of the token. */
async function missingPermissions(account: string, token: string, amount: bigint, signal: AbortSignal): Promise<TronStep[]> {
  const steps: TronStep[] = [];
  const own = await constantCall(account, token, encodeFunctionData({ abi: ABI, functionName: 'allowance', args: [abiAddress(account), abiAddress(PERMIT2)] }), 0n, signal);
  if (!own.ok) throw new Error(tr('cannot read the permissions of the token: {error}', { error: own.error ?? '' }));
  const allowed = uint(words(own.result)[0]);
  if (allowed < amount) {
    // Tether lets a permission be changed only from or to zero.
    if (allowed > 0n) steps.push({ kind: 'reset', contract: token, data: approveData(0n), value: 0n, feeLimit: FEE_LIMIT.permission });
    steps.push({ kind: 'approve', contract: token, data: approveData(amount), value: 0n, feeLimit: FEE_LIMIT.permission });
  }
  const args = [abiAddress(account), abiAddress(token), abiAddress(SUN_ROUTER)] as const;
  const inner = await constantCall(account, PERMIT2, encodeFunctionData({ abi: PERMIT2_ABI, functionName: 'allowance', args }), 0n, signal);
  if (!inner.ok) throw new Error(tr('cannot read the permissions of the token: {error}', { error: inner.error ?? '' }));
  const [left, until] = words(inner.result).map(uint);
  const now = Math.floor(Date.now() / 1000);
  if (left < amount || Number(until) < now + TRON_TX_TTL_S) {
    steps.push({
      kind: 'permit',
      contract: PERMIT2,
      data: encodeFunctionData({
        abi: PERMIT2_ABI,
        functionName: 'approve',
        args: [abiAddress(token), abiAddress(SUN_ROUTER), amount, now + PERMISSION_TTL_S],
      }),
      value: 0n,
      feeLimit: FEE_LIMIT.permission,
    });
  }
  return steps;
}

/** What a dry run, or a real one, pays the account, from its token transfers or its TRX payments. */
function receivedIn(call: Pick<ConstantCall, 'logs' | 'internal'>, token: string, account: string): bigint {
  const to = hex(account).slice(2);
  if (token === TRX) {
    return call.internal
      .filter((t) => String(t.transferTo_address ?? '').toLowerCase().endsWith(to) && !t.rejected)
      .flatMap((t) => t.callValueInfo ?? [])
      .reduce((sum: bigint, v: any) => sum + (v?.tokenId ? 0n : BigInt(v?.callValue ?? 0)), 0n);
  }
  return call.logs
    .filter((l) => String(l.address ?? '').toLowerCase().endsWith(hex(token).slice(2)) && l.topics?.[0] === TRANSFER_TOPIC && String(l.topics?.[2] ?? '').endsWith(to))
    .reduce((sum: bigint, l) => sum + uint(String(l.data ?? '').slice(0, 64)), 0n);
}

const swapStep = (route: SunRoute, minOut: bigint, account: string): TronStep => ({
  kind: 'swap',
  contract: SUN_ROUTER,
  data: sunSwapData(route, minOut, account, Math.floor(Date.now() / 1000) + TRON_TX_TTL_S),
  value: route.hops[0].from === TRX ? route.amountIn : 0n,
  feeLimit: FEE_LIMIT.swap,
});

/** Energy the signer pays for: the router's owner takes 99% of its own while it has energy left. */
async function routerShare(energy: number, signal: AbortSignal): Promise<number> {
  const info = await trongrid('/wallet/getcontract', { value: hex(SUN_ROUTER) }, signal).catch(() => null);
  const percent = Number(info?.consume_user_resource_percent ?? 100);
  if (percent >= 100 || !info?.origin_address) return energy;
  const left = await trongrid('/wallet/getaccountresource', { address: info.origin_address }, signal).catch(() => null);
  const spare = Number(left?.EnergyLimit ?? 0) - Number(left?.EnergyUsed ?? 0);
  const theirs = Math.min(Math.floor((energy * (100 - percent)) / 100), Math.max(0, spare));
  return energy - theirs;
}

/** What the account has for free or staked: energy, and bandwidth of either kind (a transaction takes all of its bytes from one). */
async function ownResources(account: string, signal: AbortSignal) {
  const r = await trongrid('/wallet/getaccountresource', { address: hex(account) }, signal).catch(() => null);
  const left = (limit: unknown, used: unknown) => Math.max(0, Number(limit ?? 0) - Number(used ?? 0));
  return { energy: left(r?.EnergyLimit, r?.EnergyUsed), staked: left(r?.NetLimit, r?.NetUsed), free: left(r?.freeNetLimit, r?.freeNetUsed) };
}

/** What a permission costs when its dry run does not say (energy). */
const TYPICAL_PERMISSION = 45_000;
const TYPICAL_SWAP = 300_000;

/**
 * A fresh route, what is still to be signed for it, and a dry run from the
 * account. Before the permissions are there the swap itself cannot be dry-run:
 * it is then, right before its own signature.
 */
export async function buildTronSwap(req: QuoteRequest, account: string, signal: AbortSignal): Promise<TronSwapPlan> {
  if (req.toAddress !== account) throw new Error(tr('a swap within {chain} is paid to the same account', { chain: req.toChain.name }));
  const token = req.fromToken.address;
  const [route, trx, permissions, params, own] = await Promise.all([
    sunRoute(req, signal),
    readTronBalance(TRX, account, signal),
    token === TRX ? Promise.resolve([]) : missingPermissions(account, token, req.amount, signal),
    trongrid('/wallet/getchainparameters', {}, signal).catch(() => null),
    ownResources(account, signal),
  ]);
  const balance = token === TRX ? trx : await readTronBalance(token, account, signal);
  if (balance < req.amount) throw new Error(tr('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol }));
  const toAmountMin = (route.amountOut * BigInt(10_000 - req.slippageBps)) / 10_000n;
  const steps = [...permissions, swapStep(route, toAmountMin, account)];

  const price = (key: string, fallback: number) => Number((params?.chainParameter ?? []).find((p: any) => p.key === key)?.value ?? fallback);
  const [energyPrice, bytePrice] = [price('getEnergyFee', 100), price('getTransactionFee', 1000)];
  let energy = 0;
  let burned = 0;
  let simulation: TronSimulation = { ok: null };
  for (const step of steps) {
    // Dry-run what does not wait for a step before it: the swap does, and Tether's approval after a reset.
    const tried = step === steps[0] || step.kind === 'permit' ? await constantCall(account, step.contract, step.data, step.value, signal) : null;
    if (step.kind === 'swap') {
      if (tried) {
        const received = tried.ok ? receivedIn(tried, req.toToken.address, account) : 0n;
        simulation = !tried.ok
          ? { ok: false, error: tried.error }
          : received < toAmountMin
            ? { ok: false, error: tr('less than the minimum would arrive') }
            : { ok: true, received };
      }
      energy += await routerShare(tried?.ok ? tried.energy : TYPICAL_SWAP, signal);
    } else {
      if (tried && !tried.ok) throw new Error(tr('the permission for the token does not go through: {error}', { error: tried.error ?? '' }));
      energy += tried?.energy || TYPICAL_PERMISSION;
    }
    const size = step.data.length / 2 + 220 + EXTRA_BYTES;
    if (own.staked >= size) own.staked -= size;
    else if (own.free >= size) own.free -= size;
    else burned += size;
  }
  return {
    account,
    amount: req.amount,
    toAmount: route.amountOut,
    toAmountMin,
    via: route.via,
    steps,
    simulation,
    cost: BigInt(Math.ceil(Math.max(0, energy - own.energy) * energyPrice + burned * bytePrice)),
    trx,
    builtAt: Date.now(),
  };
}

/* ---------- signing and sending ---------- */

const BROADCAST_TRIES = 5;

/**
 * Hands the signed bytes to the network. When an answer is lost the network may
 * have taken them all the same: then it is not called a failure, and the id tells.
 */
async function broadcast(transaction: string): Promise<void> {
  let lost = false;
  for (let attempt = 1; ; attempt++) {
    let refusal: string;
    try {
      const res = await fetch(`${TRONGRID}/wallet/broadcasthex`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transaction }),
        // Signed already: closing the window does not take it back.
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        const sent = await res.json();
        if (sent?.result || sent?.code === 'DUP_TRANSACTION_ERROR') return;
        const text = /^[0-9a-f]+$/i.test(String(sent?.message ?? '')) ? new TextDecoder().decode(hexToBytes(sent.message)) : String(sent?.message ?? '');
        refusal = tr('the Tron network did not take the transaction: {reason}', { reason: `${sent?.code ?? ''} ${text}`.trim() });
        if (lost) return;
        throw new Refused(refusal);
      }
      if (res.status >= 500) lost = true;
      refusal = tr('the Tron node does not answer now ({status})', { status: res.status });
    } catch (err) {
      if (err instanceof Refused) throw err;
      lost = true;
      refusal = tr('the Tron node does not answer now ({status})', { status: '—' });
    }
    if (attempt >= BROADCAST_TRIES) {
      if (lost) return;
      throw new Error(refusal);
    }
    await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
  }
}
class Refused extends Error {}

/**
 * One step: the transaction is built now, OneKey signs it, and the bytes built
 * here go to the network with that signature. Returns the transaction's id and
 * the time (ms) after which the network no longer takes it.
 */
export async function sendTronStep(
  account: string,
  step: TronStep,
  sign: (transaction: TronTransaction) => Promise<{ signature: string; txID?: string; rawDataHex?: string }>,
  signal: AbortSignal
): Promise<{ id: string; expires: number }> {
  const ref = await blockRef(signal);
  const expires = ref.time + TRON_TX_TTL_S * 1000;
  const transaction = buildTransaction(
    { owner: account, contract: step.contract, data: step.data, value: step.value, feeLimit: step.feeLimit },
    ref,
    Date.now(),
    expires
  );
  const signed = await sign(transaction);
  if ((signed.txID && signed.txID.toLowerCase() !== transaction.txID) || (signed.rawDataHex && signed.rawDataHex.toLowerCase() !== transaction.raw_data_hex)) {
    throw new Error(tr('OneKey signed another transaction than asked. Nothing was sent.'));
  }
  const signature = signed.signature.replace(/^0x/, '').toLowerCase();
  if (!/^[0-9a-f]{130}$/.test(signature)) throw new Error(tr('OneKey returned no signature. Nothing was sent.'));
  const whole = bytesToHex(Uint8Array.from([...bytes(1, hexToBytes(transaction.raw_data_hex)), ...bytes(2, hexToBytes(signature))]));
  await broadcast(whole);
  return { id: transaction.txID, expires };
}

/** Room for a wrong clock and a node that is behind. */
const LATE_MS = 15 * 60_000;

export interface TronTxState {
  state: 'pending' | 'done' | 'failed';
  detail?: string;
}

/** Whether a sent transaction is in a block, and how it ended; one not there long after `expires` never will be. */
export async function tronTxState(id: string, signal: AbortSignal, expires?: number): Promise<TronTxState> {
  const info = await trongrid('/wallet/gettransactioninfobyid', { value: id.replace(/^0x/, '') }, signal);
  if (!info?.id) {
    return expires && Date.now() > expires + LATE_MS ? { state: 'failed', detail: tr('the time for this transaction has passed') } : { state: 'pending' };
  }
  const result = String(info.receipt?.result ?? (info.result === 'FAILED' ? 'FAILED' : 'SUCCESS'));
  if (result === 'SUCCESS') return { state: 'done' };
  return { state: 'failed', detail: revertText(String(info.contractResult?.[0] ?? ''), result) };
}

/** Waits for a permission to be in a block before the next step. */
export async function waitTronTx(id: string, signal: AbortSignal): Promise<void> {
  const until = Date.now() + TRON_TX_TTL_S * 1000;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    signal.throwIfAborted();
    const { state, detail } = await tronTxState(id, signal).catch((): TronTxState => ({ state: 'pending' }));
    if (state === 'done') return;
    if (state === 'failed') throw new Error(tr('the permission for the token does not go through: {error}', { error: detail ?? '' }));
  }
  throw new Error(tr('the Tron network has not confirmed the permission in time. Try again.'));
}

/** What a swap in a block paid the account, and the TRX it burned (both in base units). */
export async function tronSwapResult(id: string, account: string, token: string, signal: AbortSignal): Promise<{ received: bigint; fee: bigint }> {
  const info = await trongrid('/wallet/gettransactioninfobyid', { value: id.replace(/^0x/, '') }, signal);
  if (!info?.id) throw new Error('not in a block yet');
  return { received: receivedIn({ logs: info.log ?? [], internal: info.internal_transactions ?? [] }, token, account), fee: BigInt(info.fee ?? 0) };
}
