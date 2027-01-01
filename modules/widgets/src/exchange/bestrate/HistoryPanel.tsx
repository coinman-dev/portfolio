import React, { useEffect, useState } from 'react';
import { openExternal } from '../../earn/openExternal';
import { SwapRecord, loadHistory, onHistoryChange, resumePending } from './history';
import { ExportFormat, exportHistory } from './historyExport';
import { STATUS_LABELS } from './historyLabels';
import { TxLink, depositTx, linksOf, payoutTx, refundTx, trackerUrl } from './historyLinks';
import { formatAmount, formatRateValue, shortAddress } from './format';
import { intlLocale, useT } from './i18n';

/** Shown at once, and added by "Show more": a list of thousands would be slow to draw. */
const PAGE = 100;
const STATUS_OF_TX = { reset: 'reset', approve: 'approve', swap: 'swap', deposit: 'deposit address' } as const;

/** "1,275.7064" out of a decimal number in whole coins. */
const shown = (value: string) => formatRateValue(Number(value));

function HistoryRow({ record }: { record: SwapRecord }) {
  const t = useT();
  const tracker = trackerUrl(record);
  const toOther = !!record.user && record.receiver.toLowerCase() !== record.user.toLowerCase();
  const { outcome } = record;
  const payout = outcome?.outTx ? payoutTx(record) : null;
  const links: [string, TxLink | null][] = [
    [STATUS_OF_TX.reset, linksOf(record, 'reset')],
    [STATUS_OF_TX.approve, linksOf(record, 'approve')],
    [STATUS_OF_TX.deposit, linksOf(record, 'deposit')],
    [STATUS_OF_TX.swap, depositTx(record)],
    ['payout', payout],
    ['refund', refundTx(record)],
  ];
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
        {outcome?.received ? (
          <strong title={`${outcome.received} ${outcome.receivedSymbol ?? record.to.symbol}`}>
            {shown(outcome.received)} {outcome.receivedSymbol ?? record.to.symbol}
          </strong>
        ) : (
          <strong>
            ≈ {formatAmount(BigInt(record.to.expected), record.to.decimals)} {record.to.symbol}
          </strong>
        )}{' '}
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
        {outcome?.fee && ` · ${t('network fee {amount} {symbol}', { amount: shown(outcome.fee.amount), symbol: outcome.fee.symbol })}`}
        {outcome?.refunded && ` · ${t('returned {amount} {symbol}', { amount: shown(outcome.refunded), symbol: record.from.symbol })}`}
      </div>
      <div className="br-hist__links">
        {links.map(([label, link]) =>
          !link ? null : link.url ? (
            <button key={label} type="button" className="br-link" title={link.hash} onClick={() => openExternal(link.url!)}>
              {t(label)} ↗
            </button>
          ) : (
            <span key={label} className="br-mono" title={link.hash}>
              {t(label)} {shortAddress(link.hash)}
            </span>
          )
        )}
        {tracker && (
          <button type="button" className="br-link" onClick={() => openExternal(tracker)}>
            {t('track transfer')} ↗
          </button>
        )}
      </div>
      {record.detail && (
        <div className={['done', 'pending', 'sending'].includes(record.status) ? 'br-muted' : 'br-warn'}>{t(record.detail)}</div>
      )}
    </div>
  );
}

export const HistoryPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const t = useT();
  const [records, setRecords] = useState<SwapRecord[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (format: ExportFormat) => {
    setSaving(true);
    setSaved(null);
    try {
      // As it is on the disk this moment, all of it.
      const path = await exportHistory(await loadHistory(), format);
      if (path) setSaved({ ok: true, text: t('Saved: {path}', { path }) });
    } catch (err: any) {
      const reason = String(err?.message ?? err);
      setSaved({
        ok: false,
        text: t('The file was not saved: {reason}', { reason: reason === 'FILE_IN_USE' ? t('close the file in Excel and try again') : reason }),
      });
    } finally {
      setSaving(false);
    }
  };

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
          {!!records?.length && (
            <div className="br-hist__export">
              <span className="br-muted">{t('Export')}:</span>
              <button type="button" className="br-btn br-btn--ghost" disabled={saving} onClick={() => void save('xlsx')}>
                Excel (.xlsx)
              </button>
              <button type="button" className="br-btn br-btn--ghost" disabled={saving} onClick={() => void save('csv')}>
                CSV
              </button>
            </div>
          )}
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>
        {saved && <div className={`br-hist__saved ${saved.ok ? 'br-muted' : 'br-warn'}`}>{saved.text}</div>}
        <div className="br-hist__list">
          {!records && <div className="br-muted br-pad">{t('Loading…')}</div>}
          {records && !records.length && (
            <div className="br-muted br-pad">{t('No swaps yet. Swaps signed here are listed with their transactions.')}</div>
          )}
          {records?.slice(0, limit).map((record) => <HistoryRow key={record.id} record={record} />)}
          {records && records.length > limit && (
            <button type="button" className="br-btn br-btn--ghost br-hist__more" onClick={() => setLimit((n) => n + PAGE)}>
              {t('Show more ({n} left)', { n: records.length - limit })}
            </button>
          )}
        </div>
        <div className="br-muted br-hist__note">{t('Stored on this computer in data/exchange-history.json.')}</div>
      </div>
    </div>
  );
};
