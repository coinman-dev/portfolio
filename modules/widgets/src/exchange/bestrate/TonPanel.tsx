import React, { useCallback, useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { openExternal } from '../../earn/openExternal';
import { oneKeyLink } from '../../wallet/onekey';
import { QuoteRequest } from './types';
import { RankedRoute } from './search';
import { amountUSD } from './providers/common';
import { buildTonSwap, signedHash, TonSwapPlan } from './execute/ton';
import { Delivery, watchDelivery } from './execute/status';
import { recordOneKeySwap, updateRecord } from './history';
import { formatAmount, formatExchangeRates, formatUSD, shortAddress } from './format';
import { tr, useT } from './i18n';

/** A plan older than this is rebuilt before signing — quotes go stale. */
const PLAN_TTL_MS = 60_000;
const LOSS_WARN_PCT = 1;
const LARGE_USD = 50_000;

type Phase = 'building' | 'review' | 'wallet' | 'pending' | 'done' | 'error';

/** Brings the OneKey app forward (frontend/onekey.js). */
const openOneKey = () => (window as any).AppOneKey?.openOneKey?.();

interface TonPanelProps {
  route: RankedRoute;
  req: QuoteRequest;
  onClose: (finished: boolean) => void;
}

/**
 * A swap from TON (swap.coffee, DeDust or Relay), signed in the OneKey
 * desktop app through the CoinMan page in its browser. What the service asks
 * to sign is read and dry-run first (execute/ton.ts); a swap inside TON whose
 * dry run fails or cannot be made is not offered for signing.
 */
export const TonPanel: React.FC<TonPanelProps> = (props) => {
  // Frozen at opening: a price refresh behind the dialog must not change what is being signed.
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [phase, setPhase] = useState<Phase>('building');
  const [plan, setPlan] = useState<TonSwapPlan | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const abort = useRef(new AbortController());

  const inputUSD = amountUSD(req.amount, req.fromToken);

  const prepare = useCallback(async (): Promise<void> => {
    setPhase('building');
    setError(null);
    // Agreed to for the numbers shown then.
    setAcceptLoss(false);
    const signal = abort.current.signal;
    try {
      const status = oneKeyLink.getStatus();
      const account = status.accounts.ton;
      if (status.state !== 'connected' || !account) {
        throw new Error(tr('OneKey is not connected: Exchange → Connect wallet → OneKey.'));
      }
      void oneKeyLink.ping().then((answer) => !signal.aborted && setOnline(answer));
      const built = await buildTonSwap(route, req, account, signal);
      setPlan(built);
      setPhase('review');
      const sim = built.simulation;
      diag(
        'info',
        'BESTRATE',
        `ton plan ${route.providerName} ${built.via}: ${built.messages.map((m) => `${m.amount} to ${shortAddress(m.address)}`).join(' + ')}, ` +
          `min ${built.toAmountMin}, dry run ${sim.supported ? (sim.ok ? `ok, received ${sim.received ?? '-'}` : `failed: ${sim.error}`) : `n/a (${sim.error})`}`
      );
    } catch (err: any) {
      if (signal.aborted) return;
      setError(t(String(err?.message ?? err)));
      setPhase('error');
      diag('warn', 'BESTRATE', `ton plan refused: ${err?.message ?? err}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, req]);

  useEffect(() => {
    void prepare();
    const controller = abort.current;
    return () => controller.abort();
  }, [prepare]);

  const confirm = async () => {
    const current = plan;
    if (!current) return;
    if (Date.now() - current.builtAt > PLAN_TTL_MS) {
      // Stale quote: rebuild and show the fresh numbers; the user confirms again.
      await prepare();
      return;
    }
    setPhase('wallet');
    setError(null);
    openOneKey();
    let sent: string | null = null;
    // OneKey is asked now and gives the message five minutes.
    const until = Date.now() + 6 * 60_000;
    const status = current.status.kind === 'ton' ? { ...current.status, until } : current.status;
    try {
      sent = signedHash(await oneKeyLink.sendTon(current.account, current.messages));
      setHash(sent);
      const record = recordOneKeySwap({
        provider: route.provider,
        providerName: route.providerName,
        via: current.via,
        req,
        account: current.account,
        amount: current.amount,
        expected: current.toAmount,
        min: current.toAmountMin,
        hash: sent,
        receiver: current.receiver,
        statusRef: status,
      });
      diag('info', 'BESTRATE', `ton swap sent through OneKey: ${sent}`);
      setPhase('pending');
      const onUpdate = (d: Delivery) => !abort.current.signal.aborted && setNote(d.state === 'pending' ? d.detail ?? null : null);
      const result = await watchDelivery(status, sent, onUpdate, abort.current.signal);
      if (result.state === 'pending') return; // closed or slow: the history follows it
      void updateRecord(record, { status: result.state, detail: result.detail });
      if (result.state === 'done') {
        setNote(result.detail ?? null);
        setPhase('done');
      } else {
        setError(
          result.state === 'refunded'
            ? tr('{service} refunded the deposit to your account.', { service: route.providerName })
            : tr('The swap failed{detail}.', { detail: result.detail ? ` (${result.detail})` : '' })
        );
        setPhase('error');
      }
      diag('info', 'BESTRATE', `ton swap ${sent}: ${result.state} ${result.detail ?? ''}`);
    } catch (err: any) {
      const message = String(err?.message ?? err);
      setError(
        sent
          ? message
          : /reject|denied|declin|cancel/i.test(message)
            ? tr('Cancelled in OneKey. Nothing was sent.')
            : /expired/i.test(message)
              ? tr('OneKey did not answer in 5 minutes. If you confirmed it there, check the account in OneKey before trying again.')
              : t(message)
      );
      setPhase('error');
      diag('warn', 'BESTRATE', `ton swap through OneKey stopped: ${message}`);
    }
  };

  const link = (path: string, label: string) => (
    <button type="button" className="br-link" onClick={() => openExternal(`${req.fromChain.explorer}/${path}`)}>
      {label} ↗
    </button>
  );
  const txLink = hash ? link(`transaction/${hash}`, shortAddress(hash)) : null;

  const outUSD = plan ? amountUSD(plan.toAmount, req.toToken) : 0;
  const rates = plan ? formatExchangeRates(plan.amount, req.fromToken, plan.toAmount, req.toToken) : null;
  const lossPct = inputUSD > 0 && outUSD > 0 ? ((inputUSD - outUSD) / inputUSD) * 100 : 0;
  const needsLossAck = lossPct > LOSS_WARN_PCT;
  const sim = plan?.simulation;
  // Relay's contract is known, so its deposit may go without a dry run; a route
  // inside TON goes to contracts the service picks, and there it is required.
  const blocked = !!plan && !!sim && (sim.supported ? !sim.ok : !plan.crossChain);
  const canConfirm = phase === 'review' && !blocked && (!needsLossAck || acceptLoss);
  const busy = phase === 'building' || phase === 'wallet';

  return (
    <div className="br-modal" role="dialog" aria-label={t('Confirm swap')} onMouseDown={() => !busy && onClose(phase === 'done')}>
      <div className="br-modal__panel br-exec br-ton" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {route.providerName} · {req.fromToken.symbol} → {req.toToken.symbol}
          </h3>
          <button
            type="button"
            className="br-icon-btn"
            aria-label={t('Close')}
            disabled={phase === 'wallet'}
            onClick={() => onClose(phase === 'done')}
          >
            ×
          </button>
        </div>

        {phase === 'building' && <div className="br-muted br-pad">{t('Building the transaction and simulating it…')}</div>}

        {plan && phase !== 'building' && (
          <div className="br-exec__rows">
            <div>
              <span className="br-muted">{t('You send')}</span>
              <strong>
                {formatAmount(plan.amount, req.fromToken.decimals)} {req.fromToken.symbol}
              </strong>
              <span className="br-muted">{t('{usd} on {chain}', { usd: formatUSD(inputUSD), chain: req.fromChain.name })}</span>
            </div>
            <div>
              <span className="br-muted">{t('You receive')}</span>
              <strong>
                ≈ {formatAmount(plan.toAmount, req.toToken.decimals)} {req.toToken.symbol}
              </strong>
              <span className="br-muted">
                {t('at least {amount} on {chain}', {
                  amount: formatAmount(plan.toAmountMin, req.toToken.decimals),
                  chain: req.toChain.name,
                })}
              </span>
            </div>
            {rates && (
              <div>
                <span className="br-muted">{t('Rate')}</span>
                <span>
                  <strong>{rates.direct}</strong> <span className="br-muted">·</span> <strong>{rates.inverse}</strong>
                </span>
              </div>
            )}
            <div>
              <span className="br-muted">{t('OneKey account')}</span>
              <strong className="br-mono">{plan.account}</strong>
              <span className="br-muted">{plan.crossChain ? t('sends; refunds come here too') : t('sends and receives')}</span>
            </div>
            {plan.crossChain && (
              <div>
                <span className="br-muted">{t('Receiver')}</span>
                <strong className="br-mono">{plan.receiver}</strong>
                <span className="br-muted">{req.toChain.name}</span>
              </div>
            )}
            <div>
              <span className="br-muted">{t('Contract')}</span>
              {plan.contracts.map((address) => (
                <strong key={address} className="br-mono">
                  {address}
                </strong>
              ))}
              <span className="br-muted">{plan.contractNote}</span>
            </div>
            <div>
              <span className="br-muted">{t('Route')}</span>
              <strong>{plan.via}</strong>
            </div>
          </div>
        )}

        {phase === 'review' && sim && (
          <div className={blocked ? 'br-exec__sim is-bad' : 'br-exec__sim'}>
            {blocked
              ? sim.supported
                ? t('Simulation failed — nothing will be sent: {reason}', { reason: sim.error ?? '' })
                : t('The dry run could not be made ({error}), and without it this route is not signed here. Try again in a minute.', {
                    error: sim.error ?? '',
                  })
              : !sim.supported
                ? t('The dry run could not be made ({error}); the contract and the amount were checked.', { error: sim.error ?? '' })
                : plan!.crossChain
                  ? t('Dry run from your account: the deposit goes through.')
                  : t('Simulated from your account: you receive {amount} {symbol}.', {
                      amount: formatAmount(sim.received ?? 0n, req.toToken.decimals),
                      symbol: req.toToken.symbol,
                    })}
            {!blocked && sim.supported && sim.fee != null && sim.fee > 0n && (
              <> {t('Gas about {amount} GRAM.', { amount: formatAmount(sim.fee, 9) })}</>
            )}
          </div>
        )}
        {phase === 'review' && plan?.rerouted && (
          <div className="br-muted">
            {t("The best route of {service} would not go through in the dry run; this one goes through the pair's own pools, so the amount may be lower than in the list.", {
              service: route.providerName,
            })}
          </div>
        )}
        {phase === 'review' && online === false && (
          <div className="br-warn">
            {t('The CoinMan tab in OneKey does not answer. Open OneKey and its browser tab with the CoinMan page before you swap.')}{' '}
            <button type="button" className="br-link" onClick={openOneKey}>
              {t('Open OneKey')}
            </button>
          </div>
        )}
        {phase === 'review' && needsLossAck && (
          <label className="br-check br-warn">
            <input type="checkbox" checked={acceptLoss} onChange={(e) => setAcceptLoss(e.target.checked)} />
            <span>{t('You receive {pct}% less than you send in value. I understand.', { pct: lossPct.toFixed(2) })}</span>
          </label>
        )}
        {phase === 'review' && inputUSD >= LARGE_USD && (
          <div className="br-muted">{t('Large amount: consider a small test swap on this route first.')}</div>
        )}

        {phase === 'wallet' && (
          <div className="br-exec__sim">
            {t('Check the transaction in OneKey and confirm it there.')}{' '}
            <button type="button" className="br-link" onClick={openOneKey}>
              {t('Open OneKey')}
            </button>
          </div>
        )}
        {phase === 'pending' && (
          <div className="br-exec__sim">
            {plan?.crossChain
              ? t('Sent. Waiting for {service} to pay out… You can close this window; the history follows it.', { service: route.providerName })
              : t('Sent. Waiting for TON to finish the swap… You can close this window; the history follows it.')}{' '}
            {note && <span className="br-muted">({note})</span>} {txLink}
          </div>
        )}
        {phase === 'done' && (
          <div className={note ? 'br-exec__sim br-warn' : 'br-exec__sim br-ok'}>
            {note ?? t('Done — the swap went through.')} {txLink}
          </div>
        )}
        {phase === 'error' && error && (
          <div className="br-exec__sim is-bad">
            {error} {txLink}
          </div>
        )}

        <div className="br-exec__actions">
          {phase === 'review' && !blocked && (
            <button type="button" className="br-btn br-btn--primary" disabled={!canConfirm} onClick={() => void confirm()}>
              {t('Swap in OneKey')}
            </button>
          )}
          {((phase === 'error' && !hash) || (phase === 'review' && blocked)) && (
            <button type="button" className="br-btn br-btn--ghost" onClick={() => void prepare()}>
              {t('Try again')}
            </button>
          )}
          <button type="button" className="br-btn br-btn--ghost" disabled={phase === 'wallet'} onClick={() => onClose(phase === 'done')}>
            {phase === 'done' || phase === 'pending' ? t('Close') : t('Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};
