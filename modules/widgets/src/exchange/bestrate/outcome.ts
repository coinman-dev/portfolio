import { getBalance, getTransactionReceipt } from '@wagmi/core';
import { wagmiConfig } from '../../wallet/wallet';
import { STARKNET_CHAIN_ID, fetchChains } from './catalog';
import type { SwapRecord } from './history';
import { algorandSwapResult } from './execute/algorand';
import { starknetSwapResult } from './execute/starknet';
import { tonSwapResult } from './execute/ton';
import { tronSwapResult } from './execute/tron';
import { acrossStatusUrl } from './providers/across';
import { chainflipSwap } from './providers/chainflip';
import { getJson, humanAmount } from './providers/common';
import { assetId } from './providers/haystack';
import { nearStatus } from './providers/near';
import { relayRequest } from './providers/relay';
import { thorlikeConfig, thorlikeTx } from './providers/thorlike';

/**
 * What a finished swap really came to: how much arrived, in which transaction, what
 * came back and the network fee. Read once after the swap ends, from the service that
 * carried it or from the chain, for the history and its export.
 */
export interface SwapOutcome {
  /** Amounts are decimal numbers in whole coins, as text. */
  received?: string;
  /** Set when another coin than the one asked for arrived. */
  receivedSymbol?: string;
  /** The payout's transaction on the receiving network. */
  outTx?: string;
  /** The deposit's transaction, when the service found it by itself. */
  inTx?: string;
  refunded?: string;
  refundTx?: string;
  /** The network fee of the user's own transactions. */
  fee?: { amount: string; symbol: string };
}

type Hex = `0x${string}`;
const ASK_MS = 20_000;
const ZERO = /^0x(0{40}|e{40})$/i;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** A transaction's hash; the all-zero one THORChain writes for its own payouts is none. */
const text = (value: unknown): string | undefined => (typeof value === 'string' && /[^0]/.test(value.replace(/^0x/i, '')) ? value : undefined);
/** A positive amount in base units as a decimal number; undefined for nothing or nonsense. */
function units(value: unknown, decimals: number): string | undefined {
  try {
    const amount = BigInt(String(value));
    return amount > 0n ? humanAmount(amount, decimals) : undefined;
  } catch {
    return undefined;
  }
}
const decimal = (value: unknown): string | undefined => (/^\d+(\.\d+)?$/.test(String(value ?? '')) && Number(value) > 0 ? String(value) : undefined);
/** 1e-8 of a coin, as Maya and THORChain count every one of them. */
const coins = (list: any[]) => units(list.reduce((sum: bigint, tx) => sum + BigInt(tx.coins?.[0]?.amount ?? 0), 0n), 8);

const evmChain = (chainId: number) => wagmiConfig.chains.find((c) => c.id === chainId);
const receiptOf = (chainId: number, hash: string) => getTransactionReceipt(wagmiConfig, { chainId: chainId as any, hash: hash as Hex });

/** What one EVM transaction brought to the receiver: by the token's events, or by the balance for the chain's coin. */
async function evmReceived(record: SwapRecord, hash: string, ownTx: boolean): Promise<string | undefined> {
  const { chainId, address, decimals } = record.to;
  if (!evmChain(chainId) || !/^0x[0-9a-f]{64}$/i.test(hash)) return undefined;
  const receipt = await receiptOf(chainId, hash);
  const receiver = record.receiver.toLowerCase();
  if (!ZERO.test(address)) {
    const sum = receipt.logs
      .filter((l) => l.address.toLowerCase() === address.toLowerCase() && l.topics[0] === TRANSFER_TOPIC && l.topics[2]?.slice(-40).toLowerCase() === receiver.slice(2))
      .reduce((all: bigint, l) => all + BigInt(l.data === '0x' ? '0x0' : l.data.slice(0, 66)), 0n);
    return units(sum, decimals);
  }
  // Public nodes remember balances for a short time only: an old swap stays without the amount.
  const at = (blockNumber: bigint) => getBalance(wagmiConfig, { chainId: chainId as any, address: receiver as Hex, blockNumber }).then((b) => b.value);
  try {
    const [before, after] = await Promise.all([at(receipt.blockNumber - 1n), at(receipt.blockNumber)]);
    const paidGas = ownTx && record.user.toLowerCase() === receiver;
    const got = after - before + (paidGas ? gasOf(receipt) : 0n);
    // Another payment in the same block would be counted in: such a figure is not shown.
    return got > 0n && got <= (BigInt(record.to.expected) * 11n) / 10n ? units(got, decimals) : undefined;
  } catch {
    return undefined;
  }
}

/** The fee of a transaction; rollups add their cost on Ethereum (`l1Fee`). */
const gasOf = (receipt: { gasUsed: bigint; effectiveGasPrice: bigint; l1Fee?: unknown }): bigint =>
  receipt.gasUsed * receipt.effectiveGasPrice + BigInt(String(receipt.l1Fee ?? 0));

/** Gas of all the transactions signed for the swap, approvals too. */
async function evmFee(record: SwapRecord): Promise<SwapOutcome['fee']> {
  const chain = evmChain(record.from.chainId);
  const hashes = record.txs.filter((tx) => tx.step !== 'deposit' && /^0x[0-9a-f]{64}$/i.test(tx.hash)).map((tx) => tx.hash);
  // A deposit by hand has no sender written down: its gas is not known to be the user's.
  if (!chain || !record.user || !hashes.length) return undefined;
  const receipts = await Promise.all(hashes.map((hash) => receiptOf(chain.id, hash)));
  const amount = units(receipts.reduce((sum, r) => sum + gasOf(r), 0n), 18);
  return amount ? { amount, symbol: chain.nativeCurrency.symbol } : undefined;
}

/** What the service that carried the swap tells of it. */
async function byService(record: SwapRecord, hash: string, signal: AbortSignal): Promise<SwapOutcome> {
  const { statusRef: ref, from, to } = record;
  switch (ref.kind) {
    case 'relay': {
      const request = await relayRequest(ref.requestId, signal);
      const data = request?.data;
      if (!data) return {};
      const outTx = text(data.outTxs?.[data.outTxs.length - 1]?.txHash);
      if (record.status !== 'done') {
        const back = data.refundCurrencyData;
        return { refundTx: outTx, refunded: decimal(back?.amountFormatted) };
      }
      return { outTx, received: decimal(data.route?.actual?.destination?.outputCurrency?.amountFormatted) };
    }
    case 'debridge': {
      const order = await getJson(`https://stats-api.dln.trade/api/Orders/${ref.orderId}`, { signal });
      if (record.status !== 'done') {
        return { refundTx: text(order.claimedOrderCancelSrcEventInfo?.transactionMetadata?.transactionHash?.stringValue) };
      }
      return {
        outTx: text(order.fulfilledDstEventMetadata?.transactionHash?.stringValue),
        received: units(order.actualFulfillAmount?.stringValue ?? order.takeOfferWithMetadata?.finalAmount?.stringValue, to.decimals),
      };
    }
    case 'socket': {
      const body = await getJson(`https://public-backend.socket.tech/v3/swap/status?quoteId=${ref.quoteId}`, { signal });
      const result = body.result ?? {};
      if (record.status !== 'done') return { refundTx: text(result.refund?.txHash) };
      const out = result.destination?.output?.[0];
      return { outTx: text(result.destination?.txHash), received: units(out?.amount, out?.token?.decimals ?? to.decimals) };
    }
    case 'lifi': {
      const params = new URLSearchParams({ txHash: hash, bridge: ref.bridge, fromChain: String(ref.fromChain), toChain: String(ref.toChain) });
      const body = await getJson(`https://li.quest/v1/status?${params}`, { signal });
      const side = body.receiving ?? {};
      const amount = units(side.amount, side.token?.decimals ?? to.decimals);
      if (record.status !== 'done') return { refundTx: text(side.txHash), refunded: amount };
      const other = side.token?.address && side.token.address.toLowerCase() !== to.address.toLowerCase() && side.token.symbol !== to.symbol;
      return { outTx: text(side.txHash), received: amount, ...(other && amount ? { receivedSymbol: String(side.token.symbol) } : {}) };
    }
    case 'across': {
      const body = await getJson(acrossStatusUrl(ref.originChainId, hash), { signal });
      return record.status === 'done'
        ? { outTx: text(body.fillTxnRef) ?? text(body.fillTx) }
        : { refundTx: text(body.depositRefundTxnRef) ?? text(body.depositRefundTxHash) };
    }
    case 'layerzero': {
      const body = await getJson(`https://scan.layerzero-api.com/v1/messages/tx/${hash}`, { signal });
      const message = body.data?.[0];
      return { outTx: text(message?.destination?.tx?.txHash), received: decimal(message?.transfers?.[0]?.amount) };
    }
    case 'thorlike': {
      const cfg = thorlikeConfig(ref.provider);
      if (!cfg) return {};
      const outs: any[] = (await thorlikeTx(cfg, hash, signal)).out_txs ?? [];
      const back = outs.filter((tx) => /^REFUND/i.test(String(tx.memo ?? '')));
      const paid = outs.filter((tx) => !back.includes(tx));
      // The services' own shares are paid out beside the user's.
      const mine = paid.filter((tx) => String(tx.to_address ?? '').toLowerCase().endsWith(record.receiver.toLowerCase().replace(/^bitcoincash:/, '')));
      return { outTx: text(mine[0]?.id), received: coins(mine), refundTx: text(back[0]?.id), refunded: coins(back) };
    }
    case 'near': {
      const { details } = await nearStatus(ref.depositAddress, ref.depositMemo, signal, ref.keyless);
      const last = (list: any[] | undefined) => text(list?.[list.length - 1]?.hash);
      const paid = record.status === 'done';
      return {
        inTx: last(details?.originChainTxHashes),
        ...(paid ? { outTx: last(details?.destinationChainTxHashes), received: decimal(details?.amountOutFormatted) } : {}),
        refunded: decimal(details?.refundedAmountFormatted),
      };
    }
    case 'chainflip': {
      const swap = await chainflipSwap(ref.channel, signal);
      return {
        inTx: text(swap.deposit?.txRef),
        outTx: text(swap.swapEgress?.txRef),
        received: units(swap.swapEgress?.amount, to.decimals),
        refundTx: text(swap.refundEgress?.txRef),
        refunded: units(swap.refundEgress?.amount, from.decimals),
      };
    }
    case 'ton': {
      const sold = from.address === 'ton' ? BigInt(from.amount) : 0n;
      const { received, fee } = await tonSwapResult(hash, ref, sold, signal);
      const gas = units(fee ?? 0n, 9);
      return { received: units(received, to.decimals), ...(gas ? { fee: { amount: gas, symbol: 'GRAM' } } : {}) };
    }
    case 'tron': {
      const { received, fee } = await tronSwapResult(hash, record.user, to.address, signal);
      const gas = units(fee, 6);
      return { received: units(received, to.decimals), ...(gas ? { fee: { amount: gas, symbol: 'TRX' } } : {}) };
    }
    case 'algorand': {
      const { received, fee } = await algorandSwapResult(hash, record.user, assetId(to.address), signal);
      const gas = units(fee, 6);
      return { received: units(received, to.decimals), ...(gas ? { fee: { amount: gas, symbol: 'ALGO' } } : {}) };
    }
    case 'none': {
      if (from.chainId !== STARKNET_CHAIN_ID) return { received: await evmReceived(record, hash, true) };
      const { received, feeFri } = await starknetSwapResult(hash, record.user, to.address, signal);
      const gas = units(feeFri ?? 0n, 18);
      return { received: units(received, to.decimals), ...(gas ? { fee: { amount: gas, symbol: 'STRK' } } : {}) };
    }
  }
}

/** Services that answer about a swap that failed, too: the coins may have come back. */
const TELL_OF_FAILURE = ['near', 'chainflip', 'thorlike', 'relay'];

/**
 * Throws when neither the service nor the chain answers; what they do not know is left out.
 * Nothing is ever put in from the quote.
 */
export async function readOutcome(record: SwapRecord): Promise<SwapOutcome> {
  const signal = AbortSignal.timeout(ASK_MS);
  const swap = record.txs.find((tx) => tx.step === 'swap') ?? record.txs.find((tx) => tx.step === 'deposit');
  if (!swap) return {};
  const ended = record.status === 'done' || record.status === 'refunded' || TELL_OF_FAILURE.includes(record.statusRef.kind);
  const [told, fee] = await Promise.all([ended ? byService(record, swap.hash, signal) : {}, evmFee(record).catch(() => undefined)]);
  const found: SwapOutcome = { ...told, ...(fee ? { fee } : {}) };
  if (record.status !== 'done') {
    delete found.received;
    delete found.outTx;
  } else if (!found.received && found.outTx) {
    found.received = await evmReceived(record, found.outTx, false).catch(() => undefined);
  }
  // The same transaction twice says nothing new.
  const same = (a?: string, b?: string) => !!a && !!b && a.replace(/^0x/i, '').toLowerCase() === b.replace(/^0x/i, '').toLowerCase();
  if (same(found.outTx, swap.hash)) delete found.outTx;
  if (same(found.inTx, swap.hash)) delete found.inTx;
  return JSON.parse(JSON.stringify(found));
}

/** The receiving chain's explorer, for records written before it was kept. */
export const explorerOf = async (chainId: number): Promise<string | undefined> =>
  (await fetchChains().catch(() => [])).find((c) => c.id === chainId)?.explorer;
