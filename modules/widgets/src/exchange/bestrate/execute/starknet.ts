import { keccak256, stringToBytes } from 'viem';
import type { StarknetCall } from '../../../onekey/protocol';
import { tr } from '../i18n';

export type { StarknetCall };

/** A swap within Starknet turned into the exact calls to sign, checked field by field (AVNU, Fibrous). */
export interface StarknetSwapPlan {
  account: string;
  calls: StarknetCall[];
  amount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  via: string;
  /** The calls approve exactly `amount` first (one transaction with the swap). */
  approves: boolean;
  builtAt: number;
  /** The contract the swap goes to, and what was checked about it. */
  contract: string;
  contractNote: string;
}

/**
 * Starknet reads for Best Rate: balances, a dry run of a swap from the
 * user's account, and the receipt of a sent transaction. Public JSON-RPC
 * nodes without a key that the app's webview may call (checked 2026-12-10):
 * PublicNode first, ZAN and OnFinality when it does not answer.
 */
const RPCS = [
  'https://starknet-rpc.publicnode.com',
  'https://api.zan.top/public/starknet-mainnet',
  'https://starknet.api.onfinality.io/public',
];
const RPC_TIMEOUT_MS = 15_000;

/** A JSON-RPC answer with an error: the node worked, the request did not. */
export class StarknetRpcError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message);
  }
}

let preferred = 0;

/** Calls the first node that answers; a node error (not a refusal) moves on to the next. */
export async function starknetRpc<T = any>(method: string, params: unknown, signal?: AbortSignal): Promise<T> {
  let lastError: unknown = null;
  for (let i = 0; i < RPCS.length; i++) {
    const index = (preferred + i) % RPCS.length;
    try {
      const res = await fetch(RPCS[index], {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(RPC_TIMEOUT_MS)]) : AbortSignal.timeout(RPC_TIMEOUT_MS),
      });
      const body = await res.json();
      if (body?.error) {
        const data = body.error.data;
        const detail = typeof data === 'string' ? data : data?.revert_error ?? data?.execution_error ?? '';
        const text = [body.error.message, typeof detail === 'string' ? detail : JSON.stringify(detail)].filter(Boolean).join(': ');
        throw new StarknetRpcError(Number(body.error.code), text);
      }
      if (!res.ok || !('result' in (body ?? {}))) throw new Error(`HTTP ${res.status}`);
      preferred = index;
      return body.result as T;
    } catch (err) {
      if (err instanceof StarknetRpcError || signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw new Error(tr('Starknet nodes do not answer: {error}', { error: (lastError as any)?.message ?? String(lastError) }));
}

const MASK_250 = (1n << 250n) - 1n;

/** An entry point's selector: Starknet's keccak of its name (the low 250 bits). */
export function selector(name: string): string {
  return `0x${(BigInt(keccak256(stringToBytes(name))) & MASK_250).toString(16)}`;
}

const felt = (value: unknown) => {
  try {
    return BigInt(String(value));
  } catch {
    return -1n;
  }
};
const hex = (value: bigint) => `0x${value.toString(16)}`;
const sameFelt = (a: unknown, b: unknown) => felt(a) === felt(b) && felt(a) >= 0n;

/** `owner`'s balance of an ERC-20 on Starknet (STRK included: it is a token contract). */
export async function readStarknetBalance(token: string, owner: string, signal?: AbortSignal): Promise<bigint> {
  let result: string[] | null = null;
  // Newer tokens answer `balance_of`, older ones `balanceOf`; most both.
  for (const name of ['balanceOf', 'balance_of']) {
    try {
      result = await starknetRpc<string[]>(
        'starknet_call',
        { request: { contract_address: token, entry_point_selector: selector(name), calldata: [owner] }, block_id: 'latest' },
        signal
      );
      break;
    } catch (err) {
      if (!(err instanceof StarknetRpcError) || name === 'balance_of') throw err;
    }
  }
  const [low, high = '0x0'] = result ?? [];
  return felt(low) + (felt(high) << 128n);
}

/** Is there an account contract at `address` yet? OneKey deploys a new one with its first transaction. */
export async function isDeployed(address: string, signal?: AbortSignal): Promise<boolean> {
  try {
    await starknetRpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: address }, signal);
    return true;
  } catch (err) {
    if (err instanceof StarknetRpcError && err.code === 20) return false; // CONTRACT_NOT_FOUND
    throw err;
  }
}

/** The calls as a Cairo 1 account's `__execute__` takes them. */
function executeCalldata(calls: StarknetCall[]): string[] {
  return [
    hex(BigInt(calls.length)),
    ...calls.flatMap((call) => [call.contractAddress, selector(call.entrypoint), hex(BigInt(call.calldata.length)), ...call.calldata]),
  ];
}

export interface StarknetSimulation {
  /** false: the dry run could not be made (account not deployed yet, nodes down). */
  supported: boolean;
  ok: boolean;
  /** How much of `watchToken` reached the account in the dry run. */
  received?: bigint;
  /** The network fee the dry run used, in fri (STRK's base unit). */
  feeFri?: bigint;
  error?: string;
}

const TRANSFER = selector('Transfer');

/** Sums the transfers to `account` in one token's events (both ERC-20 layouts). */
function transfersTo(events: any[], account: string): bigint {
  let total = 0n;
  for (const event of events) {
    const keys: string[] = event.keys ?? [];
    const data: string[] = event.data ?? [];
    if (!sameFelt(keys[0], TRANSFER)) continue;
    // Cairo 1: keys [Transfer, from, to], data [low, high]; Cairo 0: keys [Transfer], data [from, to, low, high].
    const [to, low, high] = keys.length >= 3 ? [keys[2], data[0], data[1]] : [data[1], data[2], data[3]];
    if (sameFelt(to, account)) total += felt(low) + (felt(high ?? '0x0') << 128n);
  }
  return total;
}

/** Sums `token` transfers to `account` in an invocation tree. */
function receivedIn(node: any, token: string, account: string): bigint {
  if (!node || typeof node !== 'object') return 0n;
  let total = sameFelt(node.contract_address, token) ? transfersTo(node.events ?? [], account) : 0n;
  for (const call of node.calls ?? []) total += receivedIn(call, token, account);
  return total;
}

/**
 * Runs the calls from `account` without its signature or fee charge, as the
 * next block would. A revert stops the swap; a dry run that cannot be made
 * (the account is not deployed yet, the nodes do not answer) is reported as
 * not supported and the swap stays possible — OneKey checks it again.
 */
export async function simulateStarknet(
  account: string,
  calls: StarknetCall[],
  watchToken: string,
  signal?: AbortSignal
): Promise<StarknetSimulation> {
  try {
    if (!(await isDeployed(account, signal))) {
      return { supported: false, ok: true, error: 'account not deployed' };
    }
    // Nonce and dry run on one block: the public nodes sit behind load balancers
    // whose servers can be a block apart, and a busy account's nonce moves.
    for (let attempt = 1; ; attempt++) {
      try {
        return await simulateAt(account, calls, watchToken, signal);
      } catch (err: any) {
        const retry = err instanceof StarknetRpcError && (err.code === 24 || /nonce/i.test(err.message));
        if (!retry || attempt >= 3) throw err;
      }
    }
  } catch (err: any) {
    if (signal?.aborted) throw err;
    // A refusal of the transaction itself (it would revert) blocks; anything else only skips the dry run.
    if (err instanceof StarknetRpcError && err.code === 41 && !/nonce/i.test(err.message)) {
      return { supported: true, ok: false, error: err.message };
    }
    return { supported: false, ok: true, error: err?.message ?? String(err) };
  }
}

async function simulateAt(
  account: string,
  calls: StarknetCall[],
  watchToken: string,
  signal?: AbortSignal
): Promise<StarknetSimulation> {
  const blockId = { block_number: await starknetRpc<number>('starknet_blockNumber', [], signal) };
  const nonce = await starknetRpc<string>('starknet_getNonce', { block_id: blockId, contract_address: account }, signal);
  const tx = {
    type: 'INVOKE',
    version: '0x3',
    sender_address: account,
    calldata: executeCalldata(calls),
    signature: [],
    nonce,
    resource_bounds: {
      l1_gas: { max_amount: '0x0', max_price_per_unit: '0x0' },
      l1_data_gas: { max_amount: '0x0', max_price_per_unit: '0x0' },
      l2_gas: { max_amount: '0x3b9aca00', max_price_per_unit: '0x0' },
    },
    tip: '0x0',
    paymaster_data: [],
    account_deployment_data: [],
    nonce_data_availability_mode: 'L1',
    fee_data_availability_mode: 'L1',
  };
  const [result] = await starknetRpc<any[]>(
    'starknet_simulateTransactions',
    { block_id: blockId, transactions: [tx], simulation_flags: ['SKIP_VALIDATE', 'SKIP_FEE_CHARGE'] },
    signal
  );
  const trace = result?.transaction_trace;
  const invocation = trace?.execute_invocation;
  if (!invocation) return { supported: false, ok: true, error: 'no trace' };
  if (invocation.revert_reason) return { supported: true, ok: false, error: String(invocation.revert_reason) };
  const fee = result?.fee_estimation ?? result?.fee_estimate;
  return {
    supported: true,
    ok: true,
    received: receivedIn(invocation, watchToken, account),
    feeFri: fee?.overall_fee != null ? felt(fee.overall_fee) : undefined,
  };
}

/** The contract's own words from a Starknet error ("…('Token from balance is too low')"), else its first line. */
export function readableReason(text: string): string {
  const quoted = [...text.matchAll(/\('([^']+)'\)/g)]
    .map((m) => m[1])
    // Added by the network and the account around the contract's own words.
    .filter((words) => !/^(ENTRYPOINT_FAILED|.*multicall-failed)$/.test(words));
  if (quoted.length) return quoted[quoted.length - 1];
  return text.split('\n')[0].slice(0, 200);
}

/** A revert because the account lacks the tokens? */
export const isBalanceShort = (reason: string) =>
  /balance is too low|insufficient balance|exceeds balance|u256_sub Overflow/i.test(reason);

export type StarknetTxState = { state: 'pending' } | { state: 'done' } | { state: 'failed'; reason: string };

/** One look at a sent transaction: settled once the block is accepted on Starknet. */
export async function starknetTxState(hash: string, signal?: AbortSignal): Promise<StarknetTxState> {
  try {
    const receipt = await starknetRpc<any>('starknet_getTransactionReceipt', { transaction_hash: hash }, signal);
    if (receipt?.execution_status === 'REVERTED') return { state: 'failed', reason: String(receipt.revert_reason ?? 'reverted') };
    if (receipt?.execution_status === 'SUCCEEDED' && /^ACCEPTED_ON_L[12]$/.test(receipt.finality_status)) return { state: 'done' };
    return { state: 'pending' };
  } catch (err) {
    if (err instanceof StarknetRpcError && err.code === 29) return { state: 'pending' }; // not seen yet
    throw err;
  }
}

/** Waits for the transaction's outcome (a few seconds on Starknet); `pending` if it takes longer than `timeoutMs`. */
export async function waitStarknetTx(hash: string, signal: AbortSignal, timeoutMs = 10 * 60_000): Promise<StarknetTxState> {
  const end = Date.now() + timeoutMs;
  while (!signal.aborted && Date.now() < end) {
    try {
      const state = await starknetTxState(hash, signal);
      if (state.state !== 'pending') return state;
    } catch {
      // A node hiccup: look again.
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return { state: 'pending' };
}

/** What a swap in a block paid the account, and its network fee in fri (STRK's base unit). */
export async function starknetSwapResult(hash: string, account: string, token: string, signal?: AbortSignal): Promise<{ received: bigint; feeFri?: bigint }> {
  const receipt = await starknetRpc<any>('starknet_getTransactionReceipt', { transaction_hash: hash }, signal);
  const events = ((receipt?.events ?? []) as any[]).filter((e) => sameFelt(e.from_address, token));
  const fee = receipt?.actual_fee;
  return { received: transfersTo(events, account), feeFri: fee?.unit === 'FRI' ? felt(fee.amount) : undefined };
}
