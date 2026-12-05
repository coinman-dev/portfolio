import {
  getAccount,
  getPublicClient,
  readContract,
  sendTransaction,
  switchChain,
  waitForTransactionReceipt,
} from '@wagmi/core';
import { encodeFunctionData, parseAbi, type PublicClient } from 'viem';
import { wagmiConfig } from '../../../wallet/wallet';
import { diag } from '../../../diag';
import { QuoteRequest } from '../types';
import { tr } from '../i18n';
import { ExecPlan, checkPlan } from './plan';

type Hex = `0x${string}`;

export type RunStep = 'reset' | 'approve' | 'swap';

export interface RunProgress {
  step: RunStep;
  /** `checking`: the swap is dry-run (after a fresh approval, until the RPC shows it). */
  state: 'checking' | 'wallet' | 'pending' | 'done';
  hash?: Hex;
}

const ERC20_ABI = parseAbi([
  'function approve(address spender, uint256 amount)',
  'function allowance(address owner, address spender) view returns (uint256)',
]);

/** Where the wallet is on this plan, if anywhere: the steps it must go through. */
export async function pendingApprovals(plan: ExecPlan): Promise<RunStep[]> {
  if (!plan.token || !plan.spender) return [];
  const allowance = (await readContract(wagmiConfig, {
    chainId: plan.chainId as any,
    address: plan.token,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: [plan.user, plan.spender],
  })) as bigint;
  if (allowance >= plan.amount) return [];
  // USDT and a few others refuse to change a non-zero allowance directly.
  return allowance > 0n ? ['reset', 'approve'] : ['approve'];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long to wait for the RPC to report a fresh approval, and how often to look. */
const ALLOWANCE_WAIT_MS = 30_000;
const ALLOWANCE_POLL_MS = 2_000;
/** About one Ethereum block: a second dry run after a lagging node catches up. */
const DRY_RUN_RETRY_MS = 12_000;

/**
 * Public RPCs spread requests over several nodes, and one of them may not
 * have the approval's block yet even though another gave its receipt. Waits
 * until the allowance reads as granted (or the time runs out; the dry run
 * then decides).
 */
async function waitForAllowance(client: PublicClient, plan: ExecPlan): Promise<void> {
  const deadline = Date.now() + ALLOWANCE_WAIT_MS;
  while (Date.now() < deadline) {
    try {
      const allowance = (await client.readContract({
        address: plan.token as Hex,
        abi: ERC20_ABI,
        functionName: 'allowance',
        args: [plan.user, plan.spender as Hex],
      })) as bigint;
      if (allowance >= plan.amount) return;
    } catch {
      // A failed read is retried like a stale one.
    }
    await sleep(ALLOWANCE_POLL_MS);
  }
  diag('warn', 'BESTRATE', `${plan.providerName}: the approval still does not show after ${ALLOWANCE_WAIT_MS / 1000}s`);
}

async function send(
  plan: ExecPlan,
  step: RunStep,
  tx: { to: Hex; data: Hex; value: bigint },
  onProgress: (p: RunProgress) => void
): Promise<Hex> {
  onProgress({ step, state: 'wallet' });
  const hash = await sendTransaction(wagmiConfig, {
    account: plan.user,
    chainId: plan.chainId as any,
    to: tx.to,
    data: tx.data,
    value: tx.value,
  });
  diag('info', 'BESTRATE', `${plan.providerName} ${step} sent: ${hash}`);
  onProgress({ step, state: 'pending', hash });
  const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: plan.chainId as any });
  if (receipt.status !== 'success') throw new Error(tr('The {step} transaction reverted ({hash}).', { step: tr(step), hash }));
  onProgress({ step, state: 'done', hash });
  return hash;
}

/**
 * Approves exactly the input (resetting first where the token needs it),
 * dry-runs the swap against the live chain, then sends it. Returns the
 * swap's transaction hash.
 */
export async function runPlan(
  plan: ExecPlan,
  req: QuoteRequest,
  onProgress: (p: RunProgress) => void
): Promise<Hex> {
  checkPlan(plan, req);
  const account = getAccount(wagmiConfig);
  if (!account.address || account.address.toLowerCase() !== plan.user.toLowerCase()) {
    throw new Error(tr('The connected wallet changed — review the swap again.'));
  }
  if (account.chainId !== plan.chainId) {
    await switchChain(wagmiConfig, { chainId: plan.chainId as any });
  }

  const approveTx = (amount: bigint) => ({
    to: plan.token as Hex,
    data: encodeFunctionData({ abi: ERC20_ABI, functionName: 'approve', args: [plan.spender as Hex, amount] }),
    value: 0n,
  });
  const approvals = await pendingApprovals(plan);
  for (const step of approvals) {
    await send(plan, step, approveTx(step === 'reset' ? 0n : plan.amount), onProgress);
  }

  // With the allowance in place the swap can be tried for real, without sending.
  // One client type for all wallet networks (the union of 16 chain clients is too big for TypeScript).
  const client = getPublicClient(wagmiConfig, { chainId: plan.chainId as any }) as unknown as PublicClient;
  const justApproved = approvals.length > 0;
  onProgress({ step: 'swap', state: 'checking' });
  if (justApproved) await waitForAllowance(client, plan);
  const dryRun = () => client.call({ account: plan.user, to: plan.tx.to, data: plan.tx.data, value: plan.tx.value });
  const wouldFail = (err: any) =>
    new Error(tr('The swap would fail right now ({reason}). It was not sent.', { reason: err?.shortMessage ?? err?.message ?? err }));
  try {
    await dryRun();
  } catch (first: any) {
    // Right after an approval a revert may only mean a node a block behind.
    if (!justApproved) throw wouldFail(first);
    diag('warn', 'BESTRATE', `${plan.providerName} dry run reverted right after the approval; trying again in a block`);
    await sleep(DRY_RUN_RETRY_MS);
    try {
      await dryRun();
    } catch (err: any) {
      throw wouldFail(err);
    }
  }
  return send(plan, 'swap', plan.tx, onProgress);
}
