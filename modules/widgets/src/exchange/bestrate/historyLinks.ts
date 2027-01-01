import type { SwapRecord } from './history';
import { explorerLink } from './explorer';
import { chainflipScanUrl } from './providers/chainflip';
import { layerZeroScanUrl } from './providers/tenet';
import { thorlikeConfig } from './providers/thorlike';

export interface TxLink {
  hash: string;
  /** null when the network has no explorer here. */
  url: string | null;
}

const onSource = (record: SwapRecord, hash: string, kind: 'tx' | 'address' = 'tx'): TxLink => ({
  hash,
  url: explorerLink(record.from.chainId, record.explorer, kind, hash),
});

/** A transaction of the record's own steps. */
export function linksOf(record: SwapRecord, step: SwapRecord['txs'][number]['step']): TxLink | null {
  const tx = record.txs.find((t) => t.step === step);
  return tx ? onSource(record, tx.hash, step === 'deposit' ? 'address' : 'tx') : null;
}

/** What was sent: signed here, typed in by the user, or found by the service at its deposit address. */
export const depositTx = (record: SwapRecord): TxLink | null =>
  linksOf(record, 'swap') ?? (record.outcome?.inTx ? onSource(record, record.outcome.inTx) : null);

/** The address the coins were sent to by hand. */
export function depositAddress(record: SwapRecord): TxLink | null {
  const ref = record.statusRef;
  return linksOf(record, 'deposit') ?? (ref.kind === 'near' ? onSource(record, ref.depositAddress, 'address') : null);
}

/** What arrived; a swap within one network pays in the same transaction. */
export function payoutTx(record: SwapRecord): TxLink | null {
  const hash = record.outcome?.outTx;
  if (hash) return { hash, url: explorerLink(record.to.chainId, record.to.explorer, 'tx', hash) };
  return record.status === 'done' && record.from.chainId === record.to.chainId ? linksOf(record, 'swap') : null;
}

export const refundTx = (record: SwapRecord): TxLink | null =>
  record.outcome?.refundTx ? onSource(record, record.outcome.refundTx) : null;

/** The services' own pages that follow a transfer across chains. */
export function trackerUrl(record: SwapRecord): string | null {
  const swap = record.txs.find((tx) => tx.step === 'swap');
  const ref = record.statusRef;
  switch (ref.kind) {
    case 'relay':
      return `https://relay.link/transaction/${ref.requestId}`;
    case 'near':
      return `https://explorer.near-intents.org/transactions/${ref.depositAddress}`;
    case 'chainflip':
      return chainflipScanUrl(ref.channel);
    case 'debridge':
      return `https://app.debridge.finance/order?orderId=${ref.orderId}`;
    case 'lifi':
      return swap ? `https://scan.li.fi/tx/${swap.hash}` : null;
    case 'across':
      return 'https://app.across.to/transactions';
    case 'layerzero':
      return swap ? layerZeroScanUrl(swap.hash) : null;
    case 'thorlike':
      return (swap && thorlikeConfig(ref.provider)?.tracker.tx(swap.hash.replace(/^0x/i, '').toUpperCase())) || null;
    default:
      return null;
  }
}
