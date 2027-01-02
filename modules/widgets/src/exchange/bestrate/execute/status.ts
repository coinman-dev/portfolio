import { StatusRef } from './plan';
import { thorlikeConfig, thorlikeTxStatus } from '../providers/thorlike';
import { acrossStatusUrl } from '../providers/across';
import { relayStatus } from '../providers/relay';
import { nearStatus } from '../providers/near';
import { chainflipStatus } from '../providers/chainflip';
import { tonTxState } from './ton';
import { tronTxState } from './tron';
import { algorandTxState } from './algorand';
import { tr } from '../i18n';

export type DeliveryState = 'pending' | 'done' | 'refunded' | 'failed';

export interface Delivery {
  state: DeliveryState;
  detail?: string;
  /** The service's network has not seen the deposit so far. */
  unseen?: boolean;
}

const POLL_MS = 6_000;
const GIVE_UP_MS = 60 * 60_000;
/** A slow Bitcoin transaction may come days after the address closed. */
const NO_DEPOSIT_MS = 7 * 24 * 60 * 60_000;

async function json(url: string, signal: AbortSignal): Promise<any> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

/** One look at where a cross-chain transfer stands, in each service's own terms. */
export async function checkDelivery(ref: StatusRef, hash: string, signal: AbortSignal): Promise<Delivery> {
  switch (ref.kind) {
    case 'none':
      return { state: 'done' };
    case 'relay':
      return relayStatus(ref.requestId, signal);
    case 'debridge': {
      const body = await json(`https://dln.debridge.finance/v1.0/dln/order/${ref.orderId}/status`, signal);
      const status = String(body.status ?? '');
      if (['Fulfilled', 'SentUnlock', 'ClaimedUnlock'].includes(status)) return { state: 'done' };
      if (['OrderCancelled', 'SentOrderCancel', 'ClaimedOrderCancel'].includes(status)) return { state: 'refunded' };
      return { state: 'pending', detail: status };
    }
    case 'socket': {
      const body = await json(`https://public-backend.socket.tech/v3/swap/status?quoteId=${ref.quoteId}`, signal);
      const status = String(body.result?.status ?? body.status ?? '').toUpperCase();
      if (status === 'COMPLETED') return { state: 'done' };
      if (status === 'REFUNDED') return { state: 'refunded' };
      if (status === 'FAILED' || status === 'EXPIRED') return { state: 'failed', detail: status };
      return { state: 'pending', detail: status };
    }
    case 'lifi': {
      const params = new URLSearchParams({
        txHash: hash,
        bridge: ref.bridge,
        fromChain: String(ref.fromChain),
        toChain: String(ref.toChain),
      });
      const body = await json(`https://li.quest/v1/status?${params}`, signal);
      if (body.status === 'DONE') {
        return body.substatus === 'REFUNDED' ? { state: 'refunded' } : {
          state: 'done',
          // The bridge went through and the swap after it did not: its coin came instead.
          detail: body.substatus === 'PARTIAL' ? tr('another coin arrived than the one asked for') : undefined,
        };
      }
      if (body.status === 'FAILED' || body.status === 'INVALID') return { state: 'failed', detail: body.substatusMessage };
      return { state: 'pending', detail: body.substatus };
    }
    case 'across': {
      const body = await json(acrossStatusUrl(ref.originChainId, hash), signal);
      const status = String(body.status ?? '').toLowerCase();
      if (status === 'filled') return { state: 'done' };
      if (status === 'refunded') return { state: 'refunded' };
      if (status === 'expired') return { state: 'pending', detail: tr('expired — Across refunds it to your wallet') };
      return { state: 'pending', detail: status };
    }
    case 'layerzero': {
      const body = await json(`https://scan.layerzero-api.com/v1/messages/tx/${hash}`, signal);
      const status = String(body.data?.[0]?.status?.name ?? '');
      if (status === 'DELIVERED') return { state: 'done' };
      if (status === 'FAILED') return { state: 'failed' };
      return { state: 'pending', detail: status.toLowerCase().replace(/_/g, ' ') };
    }
    case 'thorlike': {
      const cfg = thorlikeConfig(ref.provider);
      return cfg ? thorlikeTxStatus(cfg, hash, signal) : { state: 'pending' };
    }
    case 'tron':
      return tronTxState(hash, signal, ref.expires);
    case 'algorand':
      return algorandTxState(hash, ref.lastValid, signal);
    case 'ton':
      return tonTxState(hash, ref, signal);
    case 'chainflip':
      return chainflipStatus(ref.channel, signal);
    case 'near': {
      const { status } = await nearStatus(ref.depositAddress, ref.depositMemo, signal, ref.keyless);
      if (status === 'SUCCESS') return { state: 'done' };
      if (status === 'REFUNDED') return { state: 'refunded' };
      if (status === 'FAILED') return { state: 'failed' };
      // Said to be sent, but the address has long closed without a deposit.
      if (status === 'PENDING_DEPOSIT' && ref.deadline && Date.now() > ref.deadline + NO_DEPOSIT_MS) {
        return { state: 'failed', detail: tr('the deposit address has closed and no deposit came') };
      }
      // Less than the quoted amount arrived: 1Click waits, then refunds.
      if (status === 'INCOMPLETE_DEPOSIT') return { state: 'pending', detail: tr('less than the quoted amount arrived') };
      return { state: 'pending', detail: status.toLowerCase().replace(/_/g, ' ') };
    }
  }
}

/** Polls until the transfer lands, is refunded or fails; stops on `signal`. */
export async function watchDelivery(
  ref: StatusRef,
  hash: string,
  onUpdate: (d: Delivery) => void,
  signal: AbortSignal
): Promise<Delivery> {
  const started = Date.now();
  while (!signal.aborted) {
    try {
      const delivery = await checkDelivery(ref, hash, signal);
      onUpdate(delivery);
      if (delivery.state !== 'pending') return delivery;
    } catch {
      // A missed poll is not a failed transfer — try again.
    }
    if (Date.now() - started > GIVE_UP_MS) {
      const stale: Delivery = { state: 'pending', detail: tr('still in progress after an hour — check the explorer') };
      onUpdate(stale);
      return stale;
    }
    if (signal.aborted) break;
    // Ends at once when the window closes, so that the history can follow the swap from there.
    await pause(POLL_MS, signal);
  }
  return { state: 'pending' };
}

/** Waits `ms`, or until `signal`. */
export const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const wake = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    signal.addEventListener('abort', wake);
  });
