import React, { useEffect, useState } from 'react';
import { openExternal } from '../../earn/openExternal';
import { SwapRecord, SwapStatus, loadHistory, onHistoryChange, resumePending } from './history';
import { formatAmount, shortAddress } from './format';
import { intlLocale, useT } from './i18n';
import { thorlikeConfig } from './providers/thorlike';
import { TRON_CHAIN_ID } from './providers/sunswap';
import { ALGORAND_CHAIN_ID, APTOS_CHAIN_ID, CARDANO_CHAIN_ID, STELLAR_CHAIN_ID, TON_CHAIN_ID } from './catalog';
import { layerZeroScanUrl } from './providers/tenet';
import { chainflipScanUrl } from './providers/chainflip';

const STATUS_LABELS: Record<SwapStatus, string> = {
  sending: 'Sending',
  pending: 'In progress',
  done: 'Completed',
  refunded: 'Refunded',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const STEP_LABELS: Record<string, string> = { reset: 'reset', approve: 'approve', swap: 'swap', deposit: 'deposit address' };

/** The services' own pages that follow a transfer across chains. */
function trackerUrl(record: SwapRecord): string | null {
  const swap = record.txs.find((tx) => tx.step === 'swap');
  if (record.statusRef.kind === 'lifi' && swap) return `https://scan.li.fi/tx/${swap.hash}`;
  if (record.statusRef.kind === 'across' && swap) return `https://app.across.to/transactions`;
  if (record.statusRef.kind === 'layerzero' && swap) return layerZeroScanUrl(swap.hash);
  if (record.statusRef.kind === 'thorlike' && swap) {
    const cfg = thorlikeConfig(record.statusRef.provider);
    if (cfg) return cfg.tracker.tx(swap.hash.replace(/^0x/i, '').toUpperCase());
  }
  if (record.statusRef.kind === 'chainflip') return chainflipScanUrl(record.statusRef.channel);
  if (record.statusRef.kind === 'debridge') {
    return `https://app.debridge.finance/order?orderId=${record.statusRef.orderId}`;
  }
  return null;
}

/** A transaction (or a deposit address) in the source chain's explorer. */
function explorerUrl(record: SwapRecord, tx: SwapRecord['txs'][number]): string {
  if (record.from.chainId === TON_CHAIN_ID) {
    return tx.step === 'deposit' ? `${record.explorer}/${tx.hash}` : `${record.explorer}/transaction/${tx.hash}`;
  }
  const address = tx.step === 'deposit';
  if (record.from.chainId === TRON_CHAIN_ID) return `https://tronscan.org/#/${address ? 'address' : 'transaction'}/${tx.hash}`;
  if (record.from.chainId === ALGORAND_CHAIN_ID) return `${record.explorer}/${address ? 'account' : 'tx'}/${tx.hash}`;
  if (record.from.chainId === APTOS_CHAIN_ID) {
    return `${record.explorer}/${address ? 'account' : 'txn'}/${tx.hash}?network=mainnet`;
  }
  if (record.from.chainId === CARDANO_CHAIN_ID) return `${record.explorer}/${address ? 'address' : 'transaction'}/${tx.hash}`;
  if (record.from.chainId === STELLAR_CHAIN_ID) return `${record.explorer}/${address ? 'account' : 'tx'}/${tx.hash}`;
  return `${record.explorer}/${address ? 'address' : 'tx'}/${tx.hash}`;
}

function HistoryRow({ record }: { record: SwapRecord }) {
  const t = useT();
  const tracker = trackerUrl(record);
  const toOther = !!record.user && record.receiver.toLowerCase() !== record.user.toLowerCase();
  return (
    <div className="br-hist__row">
      <div className="br-hist__top">
        <span className="br-muted">{new Date(record.createdAt).toLocaleString(intlLocale())}</span>
        <span className={`br-hist__status is-${record.status}`}>{t(STATUS_LABELS[record.status])}</span>
      </div>
      <div className="br-hist__main">
        <strong>
          {formatAmount(BigInt(record.from.amount), record.from.decimals)} {record.from.symbol}
        </strong>{' '}
        <span className="br-muted">{record.from.chainName}</span> →{' '}
        <strong>
          ≈ {formatAmount(BigInt(record.to.expected), record.to.decimals)} {record.to.symbol}
        </strong>{' '}
        <span className="br-muted">{record.to.chainName}</span>
      </div>
      <div className="br-muted">
        {record.providerName} {t('via')} {record.via}
        {toOther && ` · ${t('to {address}', { address: shortAddress(record.receiver) })}`}
        {' · '}
        {t('minimum {amount} {symbol}', {
          amount: formatAmount(BigInt(record.to.min), record.to.decimals),
          symbol: record.to.symbol,
        })}
      </div>
      <div className="br-hist__links">
        {record.txs.map((tx) =>
          record.explorer ? (
            <button
              key={tx.step}
              type="button"
              className="br-link"
              onClick={() => openExternal(explorerUrl(record, tx))}
            >
              {t(STEP_LABELS[tx.step] ?? tx.step)} ↗
            </button>
          ) : (
            <span key={tx.step} className="br-mono">
              {t(STEP_LABELS[tx.step] ?? tx.step)} {shortAddress(tx.hash)}
            </span>
          )
        )}
        {tracker && (
          <button type="button" className="br-link" onClick={() => openExternal(tracker)}>
            {t('track transfer')} ↗
          </button>
        )}
      </div>
      {record.detail && <div className={record.status === 'done' ? 'br-muted' : 'br-warn'}>{t(record.detail)}</div>}
    </div>
  );
}

export const HistoryPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const t = useT();
  const [records, setRecords] = useState<SwapRecord[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const reload = () => void loadHistory().then(setRecords);
    reload();
    const off = onHistoryChange(reload);
    // Transfers still on their way when the app was closed get followed again.
    void resumePending(controller.signal);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      controller.abort();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="br-modal" role="dialog" aria-label={t('Swap history')} onMouseDown={onClose}>
      <div className="br-modal__panel br-hist" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {t('Swap history')}
            {records ? ` (${records.length})` : ''}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="br-hist__list">
          {!records && <div className="br-muted br-pad">{t('Loading…')}</div>}
          {records && !records.length && (
            <div className="br-muted br-pad">{t('No swaps yet. Swaps signed here are listed with their transactions.')}</div>
          )}
          {records?.map((record) => <HistoryRow key={record.id} record={record} />)}
        </div>
        <div className="br-muted br-hist__note">{t('Stored on this computer in data/exchange-history.json.')}</div>
      </div>
    </div>
  );
};
