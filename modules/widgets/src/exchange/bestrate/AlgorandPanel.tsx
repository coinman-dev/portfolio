import React, { useCallback, useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { openExternal } from '../../earn/openExternal';
import { oneKeyLink } from '../../wallet/onekey';
import { QuoteRequest } from './types';
import { RankedRoute } from './search';
import { amountUSD } from './providers/common';
import { ROUTER_APP } from './providers/haystack';
import { AlgorandPlan, buildAlgorandSwap, groupToSign, sendAlgorandGroup } from './execute/algorand';
import { watchDelivery } from './execute/status';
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

interface AlgorandPanelProps {
  route: RankedRoute;
  req: QuoteRequest;
  onClose: (finished: boolean) => void;
}

/**
 * A swap within Algorand by Haystack Router, signed in the OneKey desktop app
 * through the CoinMan page in its browser: one signature for the payment to the
 * router, in a group that goes through whole or not at all (execute/algorand.ts).
 */
export const AlgorandPanel: React.FC<AlgorandPanelProps> = (props) => {
  // Frozen at opening: a price refresh behind the dialog must not change what is being signed.
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [phase, setPhase] = useState<Phase>('building');
  const [plan, setPlan] = useState<AlgorandPlan | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const abort = useRef(new AbortController());

  const { symbol, decimals } = req.fromToken;
  const inputUSD = amountUSD(req.amount, req.fromToken);

  const fail = useCallback((message: string) => {
    if (abort.current.signal.aborted) return;
    setError(message);
    setPhase('error');
    diag('warn', 'BESTRATE', `algorand swap stopped: ${message}`);
  }, []);

  const prepare = useCallback(async (): Promise<void> => {
    setPhase('building');
    setError(null);
    // Agreed to for the numbers shown then.
    setAcceptLoss(false);
    const { signal } = abort.current;
    try {
      const status = oneKeyLink.getStatus();
      const account = status.accounts.algorand;
      if (status.state !== 'connected' || !account) {
        throw new Error(tr('OneKey is not connected: Exchange → Connect wallet → OneKey.'));
      }
      void oneKeyLink.ping().then((answer) => !signal.aborted && setOnline(answer));
      const built = await buildAlgorandSwap(req, account, signal);
      if (signal.aborted) return;
      setPlan(built);
      setPhase('review');
      const sim = built.simulation;
      diag(
        'info',
        'BESTRATE',
        `algorand plan ${built.via}: ${built.group.length} transactions, min ${built.toAmountMin}, dry run ${sim.ok ? `ok, received ${sim.received}` : `failed: ${sim.error}`}`
      );
    } catch (err: any) {
      fail(t(String(err?.message ?? err)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req, fail]);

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
    const { signal } = abort.current;
    setError(null);
    setPhase('wallet');
    openOneKey();
    let sent: string | null = null;
    try {
      const answers = await oneKeyLink.signAlgorand(current.account, groupToSign(current));
      sent = await sendAlgorandGroup(current, answers);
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
        statusRef: current.status,
      });
      diag('info', 'BESTRATE', `algorand swap sent: ${sent}`);
      setPhase('pending');
      const result = await watchDelivery(current.status, sent, () => undefined, signal);
      if (result.state === 'pending') return; // closed or slow: the history follows it
      void updateRecord(record, { status: result.state, detail: result.detail });
      if (result.state === 'done') setPhase('done');
      else fail(tr('The swap failed{detail}.', { detail: result.detail ? ` (${result.detail})` : '' }));
      diag('info', 'BESTRATE', `algorand swap ${sent}: ${result.state} ${result.detail ?? ''}`);
    } catch (err: any) {
      const message = String(err?.message ?? err);
      fail(
        sent
          ? message
          : /reject|denied|declin|cancel/i.test(message)
            ? tr('Cancelled in OneKey. Nothing was sent.')
            : /expired/i.test(message)
              ? tr('OneKey did not answer in 5 minutes. The swap was not sent.')
              : t(message)
      );
    }
  };

  const txLink = hash ? (
    <button type="button" className="br-link" onClick={() => openExternal(`${req.fromChain.explorer}/tx/${hash}`)}>
      {shortAddress(hash)} ↗
    </button>
  ) : null;

  const outUSD = plan ? amountUSD(plan.toAmount, req.toToken) : 0;
  const rates = plan ? formatExchangeRates(plan.amount, req.fromToken, plan.toAmount, req.toToken) : null;
  const lossPct = inputUSD > 0 && outUSD > 0 ? ((inputUSD - outUSD) / inputUSD) * 100 : 0;
  const needsLossAck = lossPct > LOSS_WARN_PCT;
  const sim = plan?.simulation;
  const blocked = sim?.ok === false;
  const canConfirm = phase === 'review' && !blocked && (!needsLossAck || acceptLoss);
  const busy = phase === 'building' || phase === 'wallet';

  return (
    <div className="br-modal" role="dialog" aria-label={t('Confirm swap')} onMouseDown={() => !busy && onClose(phase === 'done')}>
      <div className="br-modal__panel br-exec br-algo" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {route.providerName} · {symbol} → {req.toToken.symbol}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} disabled={phase === 'wallet'} onClick={() => onClose(phase === 'done')}>
            ×
          </button>
        </div>

        {phase === 'building' && <div className="br-muted br-pad">{t('Building the transaction and simulating it…')}</div>}

        {plan && phase !== 'building' && (
          <div className="br-exec__rows">
            <div>
              <span className="br-muted">{t('You send')}</span>
              <strong>
                {formatAmount(plan.amount, decimals)} {symbol}
              </strong>
              <span className="br-muted">{t('{usd} on {chain}', { usd: formatUSD(inputUSD), chain: req.fromChain.name })}</span>
            </div>
            <div>
              <span className="br-muted">{t('You receive')}</span>
              <strong>
                ≈ {formatAmount(plan.toAmount, req.toToken.decimals)} {req.toToken.symbol}
              </strong>
              <span className="br-muted">
                {t('at least {amount} on {chain}', { amount: formatAmount(plan.toAmountMin, req.toToken.decimals), chain: req.toChain.name })}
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
              <span className="br-muted">{t('sends and receives')}</span>
            </div>
            <div>
              <span className="br-muted">{t('Contract')}</span>
              <strong className="br-mono">{ROUTER_APP}</strong>
              <span className="br-muted">{t("Haystack Router's application")}</span>
            </div>
            <div>
              <span className="br-muted">{t('Route')}</span>
              <strong>{plan.via}</strong>
            </div>
            <div>
              <span className="br-muted">{t('Network fee')}</span>
              <strong>{formatAmount(plan.fee, 6)} ALGO</strong>
              {plan.addsToken && (
                <span className="br-muted">
                  {t('{symbol} is new to this account: it is added in the same signature, and 0.1 ALGO stays locked for it', { symbol: req.toToken.symbol })}
                </span>
              )}
            </div>
          </div>
        )}

        {phase === 'review' && plan && sim && (
          <div className={blocked ? 'br-exec__sim is-bad' : 'br-exec__sim'}>
            {sim.ok
              ? t('Simulated from your account: you receive {amount} {symbol}.', {
                  amount: formatAmount(sim.received ?? 0n, req.toToken.decimals),
                  symbol: req.toToken.symbol,
                })
              : t('Simulation failed — nothing will be sent: {reason}', { reason: sim.error ?? '' })}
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
            {t('Sent. Waiting for the Algorand network… You can close this window; the history follows it.')} {txLink}
          </div>
        )}
        {phase === 'done' && (
          <div className="br-exec__sim br-ok">
            {t('Done — the swap went through.')} {txLink}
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
