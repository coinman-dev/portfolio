import React, { useCallback, useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { openExternal } from '../../earn/openExternal';
import { oneKeyLink } from '../../wallet/onekey';
import { QuoteRequest } from './types';
import { RankedRoute } from './search';
import { amountUSD } from './providers/common';
import { SUN_ROUTER, TRX } from './providers/sunswap';
import { PERMIT2, TronStep, TronSwapPlan, buildTronSwap, sendTronStep, waitTronTx } from './execute/tron';
import { Delivery, watchDelivery } from './execute/status';
import { recordOneKeySwap, updateRecord } from './history';
import { formatAmount, formatExchangeRates, formatUSD, shortAddress } from './format';
import { tr, useT } from './i18n';

/** A plan older than this is rebuilt before signing — quotes go stale. */
const PLAN_TTL_MS = 60_000;
const LOSS_WARN_PCT = 1;
const LARGE_USD = 50_000;
const SUN = 6;

type Phase = 'building' | 'review' | 'wallet' | 'confirming' | 'pending' | 'done' | 'error';

/** Brings the OneKey app forward (frontend/onekey.js). */
const openOneKey = () => (window as any).AppOneKey?.openOneKey?.();

const STEP_NAMES: Record<TronStep['kind'], string> = {
  reset: 'Clear the old permission for {symbol}',
  approve: 'Allow Permit2 to take exactly {amount} {symbol}',
  permit: 'Allow the SunSwap router to take exactly {amount} {symbol}, for 30 minutes',
  swap: 'Swap {amount} {symbol}',
};

interface TronPanelProps {
  route: RankedRoute;
  req: QuoteRequest;
  onClose: (finished: boolean) => void;
}

/**
 * A swap within Tron by SunSwap, signed in the OneKey desktop app through the
 * CoinMan page in its browser. TRX takes one signature; a token needs two
 * permissions for exactly the amount first, and the swap is quoted and dry-run
 * again after them, right before its own signature.
 */
export const TronPanel: React.FC<TronPanelProps> = (props) => {
  // Frozen at opening: a price refresh behind the dialog must not change what is being signed.
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [phase, setPhase] = useState<Phase>('building');
  const [plan, setPlan] = useState<TronSwapPlan | null>(null);
  const [step, setStep] = useState(0);
  const [online, setOnline] = useState<boolean | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const abort = useRef(new AbortController());

  const { symbol, decimals } = req.fromToken;
  const inputUSD = amountUSD(req.amount, req.fromToken);

  const build = useCallback(async (): Promise<TronSwapPlan> => {
    const status = oneKeyLink.getStatus();
    const account = status.accounts.tron;
    if (status.state !== 'connected' || !account) {
      throw new Error(tr('OneKey is not connected: Exchange → Connect wallet → OneKey.'));
    }
    const built = await buildTronSwap(req, account, abort.current.signal);
    const sim = built.simulation;
    diag(
      'info',
      'BESTRATE',
      `tron plan ${built.via}: ${built.steps.map((s) => s.kind).join(' + ')}, min ${built.toAmountMin}, ` +
        `dry run ${sim.ok === null ? 'after the permissions' : sim.ok ? `ok, received ${sim.received}` : `failed: ${sim.error}`}, cost ${built.cost} sun`
    );
    return built;
  }, [req]);

  const fail = useCallback(
    (message: string) => {
      if (abort.current.signal.aborted) return;
      setError(message);
      setPhase('error');
      diag('warn', 'BESTRATE', `tron swap stopped: ${message}`);
    },
    []
  );

  const prepare = useCallback(async (): Promise<void> => {
    setPhase('building');
    setError(null);
    // Agreed to for the numbers shown then.
    setAcceptLoss(false);
    setMoved(false);
    setStep(0);
    try {
      void oneKeyLink.ping().then((answer) => !abort.current.signal.aborted && setOnline(answer));
      const built = await build();
      if (abort.current.signal.aborted) return;
      setPlan(built);
      setPhase('review');
    } catch (err: any) {
      fail(t(String(err?.message ?? err)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [build, fail]);

  useEffect(() => {
    void prepare();
    const controller = abort.current;
    return () => controller.abort();
  }, [prepare]);

  const confirm = async () => {
    let current = plan;
    if (!current) return;
    if (Date.now() - current.builtAt > PLAN_TTL_MS) {
      // Stale quote: rebuild and show the fresh numbers; the user confirms again.
      await prepare();
      return;
    }
    const { signal } = abort.current;
    const account = current.account;
    setError(null);
    setMoved(false);
    openOneKey();
    let sent: string | null = null;
    try {
      const sign = (transaction: Parameters<typeof oneKeyLink.signTron>[1]) => oneKeyLink.signTron(account, transaction);
      const permissions = current.steps.slice(0, -1);
      for (let i = 0; i < permissions.length; i++) {
        setStep(i);
        setPhase('wallet');
        const { id } = await sendTronStep(account, permissions[i], sign, signal);
        diag('info', 'BESTRATE', `tron ${permissions[i].kind} sent: ${id}`);
        setPhase('confirming');
        await waitTronTx(id, signal);
      }
      if (permissions.length) {
        // Minutes have passed: a fresh quote, and the dry run that was not possible before.
        setPhase('confirming');
        const fresh = await build();
        signal.throwIfAborted();
        const wanted = current.toAmountMin;
        setPlan(fresh);
        setStep(0);
        current = fresh;
        if (fresh.steps.length !== 1 || !fresh.simulation.ok || fresh.toAmountMin < wanted) {
          setMoved(fresh.steps.length === 1 && !!fresh.simulation.ok);
          setAcceptLoss(false);
          setPhase('review');
          return;
        }
      }
      setPhase('wallet');
      const swap = await sendTronStep(account, current.steps[current.steps.length - 1], sign, signal);
      sent = swap.id;
      const status = { kind: 'tron' as const, expires: swap.expires };
      setHash(sent);
      const record = recordOneKeySwap({
        provider: route.provider,
        providerName: route.providerName,
        via: current.via,
        req,
        account,
        amount: current.amount,
        expected: current.toAmount,
        min: current.toAmountMin,
        hash: sent,
        statusRef: status,
      });
      diag('info', 'BESTRATE', `tron swap sent: ${sent}`);
      setPhase('pending');
      const result: Delivery = await watchDelivery(status, sent, () => undefined, signal);
      if (result.state === 'pending') return; // closed or slow: the history follows it
      void updateRecord(record, { status: result.state, detail: result.detail });
      if (result.state === 'done') setPhase('done');
      else fail(tr('The swap failed{detail}.', { detail: result.detail ? ` (${result.detail})` : '' }));
      diag('info', 'BESTRATE', `tron swap ${sent}: ${result.state} ${result.detail ?? ''}`);
    } catch (err: any) {
      const message = String(err?.message ?? err);
      fail(
        sent
          ? message
          : /reject|denied|declin|cancel/i.test(message)
            ? tr('Cancelled in OneKey. The swap was not sent.')
            : /expired/i.test(message)
              ? tr('OneKey did not answer in 5 minutes. The swap was not sent.')
              : t(message)
      );
    }
  };

  const txLink = hash ? (
    <button type="button" className="br-link" onClick={() => openExternal(`https://tronscan.org/#/transaction/${hash}`)}>
      {shortAddress(hash)} ↗
    </button>
  ) : null;

  const outUSD = plan ? amountUSD(plan.toAmount, req.toToken) : 0;
  const rates = plan ? formatExchangeRates(plan.amount, req.fromToken, plan.toAmount, req.toToken) : null;
  const lossPct = inputUSD > 0 && outUSD > 0 ? ((inputUSD - outUSD) / inputUSD) * 100 : 0;
  const needsLossAck = lossPct > LOSS_WARN_PCT;
  const sim = plan?.simulation;
  const spend = plan ? plan.cost + (req.fromToken.address === TRX ? plan.amount : 0n) : 0n;
  const shortOfTrx = !!plan && plan.trx < spend;
  const blocked = !!plan && (sim?.ok === false || shortOfTrx);
  const canConfirm = phase === 'review' && !blocked && (!needsLossAck || acceptLoss);
  const busy = phase === 'building' || phase === 'wallet' || phase === 'confirming';
  const total = plan?.steps.length ?? 0;
  const stepName = (s: TronStep) => t(STEP_NAMES[s.kind], { amount: formatAmount(req.amount, decimals), symbol });

  return (
    <div className="br-modal" role="dialog" aria-label={t('Confirm swap')} onMouseDown={() => !busy && onClose(phase === 'done')}>
      <div className="br-modal__panel br-exec br-tron" onMouseDown={(e) => e.stopPropagation()}>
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
              <strong className="br-mono">{SUN_ROUTER}</strong>
              {plan.steps.some((s) => s.kind !== 'swap') && <strong className="br-mono">{PERMIT2}</strong>}
              <span className="br-muted">
                {plan.steps.some((s) => s.kind !== 'swap') ? t("SUN.io's router and its Permit2") : t("SUN.io's router")}
              </span>
            </div>
            <div>
              <span className="br-muted">{t('Route')}</span>
              <strong>{plan.via}</strong>
            </div>
            <div>
              <span className="br-muted">{t('Network fee')}</span>
              <strong>{t('about {amount} TRX', { amount: formatAmount(plan.cost, SUN) })}</strong>
              <span className="br-muted">{t('with the energy and bandwidth of the account counted; you have {amount} TRX', { amount: formatAmount(plan.trx, SUN) })}</span>
            </div>
          </div>
        )}

        {plan && total > 1 && phase !== 'building' && phase !== 'done' && (
          <div className="br-exec__sim">
            {t('{count} signatures in OneKey, one after another:', { count: total })}
            <ol className="br-tron__steps">
              {plan.steps.map((s, i) => (
                <li key={s.kind} className={busy && i === step ? 'is-now' : busy && i < step ? 'br-muted' : ''}>
                  {stepName(s)} {busy && i < step && '✓'}
                </li>
              ))}
            </ol>
          </div>
        )}

        {phase === 'review' && plan && sim && (
          <div className={blocked ? 'br-exec__sim is-bad' : 'br-exec__sim'}>
            {shortOfTrx
              ? t('Not enough TRX for the network fee: about {amount} TRX is needed.', { amount: formatAmount(spend, SUN) })
              : sim.ok === false
                ? t('Simulation failed — nothing will be sent: {reason}', { reason: sim.error ?? '' })
                : sim.ok
                  ? t('Simulated from your account: you receive {amount} {symbol}.', {
                      amount: formatAmount(sim.received ?? 0n, req.toToken.decimals),
                      symbol: req.toToken.symbol,
                    })
                  : t('The swap is simulated after the permissions, right before its own signature; if it would fail or give less, it is not sent.')}
          </div>
        )}
        {phase === 'review' && moved && (
          <div className="br-warn">{t('The permissions are there, but the price has moved: check the new amount and confirm.')}</div>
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
            {total > 1 && <strong>{t('Step {step} of {count}.', { step: step + 1, count: total })} </strong>}
            {t('Check the transaction in OneKey and confirm it there.')}{' '}
            <button type="button" className="br-link" onClick={openOneKey}>
              {t('Open OneKey')}
            </button>
          </div>
        )}
        {phase === 'confirming' && <div className="br-exec__sim">{t('Waiting for the Tron network to confirm the permission…')}</div>}
        {phase === 'pending' && (
          <div className="br-exec__sim">
            {t('Sent. Waiting for the Tron network… You can close this window; the history follows it.')} {txLink}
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
