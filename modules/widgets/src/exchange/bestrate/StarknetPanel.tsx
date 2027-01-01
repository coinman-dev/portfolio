import React, { useCallback, useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { openExternal } from '../../earn/openExternal';
import { oneKeyLink } from '../../wallet/onekey';
import { QuoteRequest } from './types';
import { RankedRoute } from './search';
import { amountUSD } from './providers/common';
import { buildAvnuSwap } from './providers/avnu';
import { buildFibrousSwap } from './providers/fibrous';
import {
  StarknetSimulation,
  StarknetSwapPlan,
  isBalanceShort,
  readStarknetBalance,
  readableReason,
  simulateStarknet,
  waitStarknetTx,
} from './execute/starknet';
import { explainRevert } from './execute/balance';
import { recordOneKeySwap, updateRecord, SwapRecord } from './history';
import { formatAmount, formatExchangeRates, formatUSD, shortAddress } from './format';
import { tr, useT } from './i18n';

/** A plan older than this is rebuilt before signing — quotes go stale. */
const PLAN_TTL_MS = 60_000;
const LOSS_WARN_PCT = 1;
const LARGE_USD = 50_000;

type Phase = 'building' | 'review' | 'wallet' | 'pending' | 'done' | 'error';

/** Brings the OneKey app forward (frontend/onekey.js). */
const openOneKey = () => (window as any).AppOneKey?.openOneKey?.();

interface StarknetPanelProps {
  route: RankedRoute;
  req: QuoteRequest;
  onClose: (finished: boolean) => void;
}

/**
 * A swap within Starknet (AVNU or Fibrous), signed in the OneKey desktop app through
 * the CoinMan page in its browser (Exchange → Connect wallet → OneKey).
 * The calls are checked field by field and dry-run from the account before
 * they go to OneKey, which shows them once more for confirmation.
 */
export const StarknetPanel: React.FC<StarknetPanelProps> = (props) => {
  // Frozen at opening: a price refresh behind the dialog must not change what is being signed.
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [phase, setPhase] = useState<Phase>('building');
  const [plan, setPlan] = useState<StarknetSwapPlan | null>(null);
  const [simulation, setSimulation] = useState<StarknetSimulation | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [feeWarning, setFeeWarning] = useState<string | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptLoss, setAcceptLoss] = useState(false);
  const abort = useRef(new AbortController());

  const inputUSD = amountUSD(req.amount, req.fromToken);
  const strk = req.fromChain.nativeAddress;
  const sellsFeeCoin = req.fromToken.address.toLowerCase() === strk.toLowerCase();

  const prepare = useCallback(async (): Promise<void> => {
    setPhase('building');
    setError(null);
    setFeeWarning(null);
    // Agreed to for the numbers shown then.
    setAcceptLoss(false);
    const signal = abort.current.signal;
    try {
      const status = oneKeyLink.getStatus();
      const account = status.starknet;
      if (status.state !== 'connected' || !account) {
        throw new Error(tr('OneKey is not connected: Exchange → Connect wallet → OneKey.'));
      }
      void oneKeyLink.ping().then((answer) => !signal.aborted && setOnline(answer));
      const held = await readStarknetBalance(req.fromToken.address, account, signal);
      if (held < req.amount) {
        throw new Error(
          tr('Not enough {symbol}: the wallet holds {held}, the swap needs {needed}.', {
            symbol: req.fromToken.symbol,
            held: formatAmount(held, req.fromToken.decimals),
            needed: formatAmount(req.amount, req.fromToken.decimals),
          })
        );
      }
      const built = await (route.provider === 'fibrous' ? buildFibrousSwap : buildAvnuSwap)(req, account, signal);
      const [sim, feeCoin] = await Promise.all([
        simulateStarknet(account, built.calls, req.toToken.address, signal),
        sellsFeeCoin ? Promise.resolve(held) : readStarknetBalance(strk, account, signal).catch(() => null),
      ]);
      // The network fee is paid in STRK on top of the amount.
      const fee =
        sim.feeFri ??
        (route.gasUSD && req.fromNativePriceUSD > 0 ? BigInt(Math.ceil((route.gasUSD / req.fromNativePriceUSD) * 1e18)) : 0n);
      const spare = feeCoin == null ? null : feeCoin - (sellsFeeCoin ? req.amount : 0n);
      if (spare != null && fee > 0n && spare < fee) {
        setFeeWarning(
          tr('The wallet has {spare} {symbol} left for the network fee; about {needed} is needed.', {
            spare: formatAmount(spare < 0n ? 0n : spare, 18),
            symbol: req.fromChain.nativeSymbol,
            needed: formatAmount(fee, 18),
          })
        );
      }
      setPlan(built);
      setSimulation(sim);
      setPhase('review');
      diag(
        'info',
        'BESTRATE',
        `starknet plan ${route.providerName} ${built.via}: ${built.calls.map((c) => `${shortAddress(c.contractAddress)}.${c.entrypoint}`).join(' + ')}, ` +
          `min ${built.toAmountMin}, simulation ${sim.supported ? (sim.ok ? `ok, received ${sim.received}` : `failed: ${readableReason(sim.error ?? '')}`) : `n/a (${sim.error})`}`
      );
    } catch (err: any) {
      if (signal.aborted) return;
      setError(err?.message ?? String(err));
      setPhase('error');
      diag('warn', 'BESTRATE', `starknet plan refused: ${err?.message ?? err}`);
    }
  }, [route, req, strk, sellsFeeCoin]);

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
    let record: SwapRecord | null = null;
    try {
      const sent = await oneKeyLink.invoke(current.account, current.calls);
      setHash(sent);
      record = recordOneKeySwap({
        provider: route.provider,
        providerName: route.providerName,
        via: current.via,
        req,
        account: current.account,
        amount: current.amount,
        expected: current.toAmount,
        min: current.toAmountMin,
        hash: sent,
      });
      diag('info', 'BESTRATE', `starknet swap sent through OneKey: ${sent}`);
      setPhase('pending');
      const result = await waitStarknetTx(sent, abort.current.signal);
      if (result.state === 'pending') return; // closed or slow: the history follows it
      const detail = result.state === 'failed' ? readableReason(result.reason) : undefined;
      void updateRecord(record, { status: result.state, detail });
      if (result.state === 'done') {
        setPhase('done');
      } else {
        setError(tr('The transaction reverted on Starknet: {reason}', { reason: detail ?? '' }));
        setPhase('error');
      }
      diag('info', 'BESTRATE', `starknet swap ${sent}: ${result.state} ${detail ?? ''}`);
    } catch (err: any) {
      const message = err?.message ?? String(err);
      const rejected = /reject|denied|cancel/i.test(message);
      const expired = /expired/i.test(message);
      setError(
        rejected
          ? tr('Cancelled in OneKey. Nothing was sent.')
          : expired
            ? // Its window has no time limit: the swap may still be confirmed there.
              tr('OneKey did not answer in 5 minutes. If you confirmed it there, check the account in OneKey before trying again.')
            : tr(message)
      );
      setPhase('error');
      diag('warn', 'BESTRATE', `starknet swap through OneKey stopped: ${message}`);
    }
  };

  const explorer = req.fromChain.explorer;
  const txLink = (value?: string | null) =>
    value && explorer ? (
      <button type="button" className="br-link" onClick={() => openExternal(`${explorer}/tx/${value}`)}>
        {shortAddress(value)} ↗
      </button>
    ) : null;

  const outUSD = plan ? amountUSD(plan.toAmount, req.toToken) : 0;
  const planRates = plan ? formatExchangeRates(plan.amount, req.fromToken, plan.toAmount, req.toToken) : null;
  const lossPct = inputUSD > 0 && outUSD > 0 ? ((inputUSD - outUSD) / inputUSD) * 100 : 0;
  const needsLossAck = lossPct > LOSS_WARN_PCT;
  const simBlocks = !!simulation && simulation.supported && !simulation.ok;
  const simReason = simulation?.error ? readableReason(simulation.error) : '';
  const canConfirm = phase === 'review' && !simBlocks && (!needsLossAck || acceptLoss);
  const busy = phase === 'building' || phase === 'wallet';

  return (
    <div className="br-modal" role="dialog" aria-label={t('Confirm swap')} onMouseDown={() => !busy && onClose(phase === 'done')}>
      <div className="br-modal__panel br-exec" onMouseDown={(e) => e.stopPropagation()}>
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
            {planRates && (
              <div>
                <span className="br-muted">{t('Rate')}</span>
                <span>
                  <strong>{planRates.direct}</strong> <span className="br-muted">·</span> <strong>{planRates.inverse}</strong>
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
              <strong className="br-mono">{plan.contract}</strong>
              <span className="br-ok">{plan.contractNote}</span>
            </div>
            <div>
              <span className="br-muted">{t('Route')}</span>
              <strong>{plan.via}</strong>
            </div>
          </div>
        )}

        {plan && phase !== 'building' && (
          <ol className="br-exec__steps">
            <li className={`is-${phase === 'wallet' ? 'wallet' : phase === 'pending' ? 'pending' : phase === 'done' ? 'done' : 'todo'}`}>
              <span>
                {plan.approves
                  ? t('Approve exactly the amount and swap — one transaction in OneKey')
                  : t('Swap — one transaction in OneKey')}
              </span>
              <span className="br-muted">
                {phase === 'wallet'
                  ? t('confirm in OneKey…')
                  : phase === 'pending'
                    ? t('waiting for the block…')
                    : phase === 'done'
                      ? t('done')
                      : ''}
              </span>
              {txLink(hash)}
            </li>
          </ol>
        )}

        {phase === 'review' && simulation && (
          <div className={simBlocks ? 'br-exec__sim is-bad' : 'br-exec__sim'}>
            {simulation.supported &&
              simulation.ok &&
              (simulation.received
                ? t('Simulated from your account: you receive {amount} {symbol}.', {
                    amount: formatAmount(simulation.received, req.toToken.decimals),
                    symbol: req.toToken.symbol,
                  })
                : t('Simulated from your account: the swap goes through.'))}
            {!simulation.supported &&
              (simulation.error === 'account not deployed'
                ? t('Your Starknet account is not deployed yet: OneKey deploys it with this first transaction, so it cannot be simulated here. OneKey shows the transaction before you confirm.')
                : t('The Starknet nodes did not run the simulation ({error}); OneKey shows the transaction before you confirm.', {
                    error: simReason,
                  }))}
            {simBlocks &&
              t('Simulation failed — nothing will be sent: {reason}', {
                reason: isBalanceShort(simReason)
                  ? tr('the wallet does not hold enough {symbol} for this amount.', { symbol: req.fromToken.symbol })
                  : explainRevert(simReason, req.fromToken.symbol),
              })}
          </div>
        )}
        {phase === 'review' && feeWarning && <div className="br-warn">{feeWarning}</div>}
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
          <div className="br-exec__sim">{t('Sent. Waiting for Starknet to include it… You can close this window; the history follows it.')}</div>
        )}
        {phase === 'done' && (
          <div className="br-exec__sim br-ok">
            {t('Done — the swap went through.')} {txLink(hash)}
          </div>
        )}
        {phase === 'error' && error && <div className="br-exec__sim is-bad">{error}</div>}

        <div className="br-exec__actions">
          {phase === 'review' && (
            <button type="button" className="br-btn br-btn--primary" disabled={!canConfirm} onClick={() => void confirm()}>
              {t('Swap in OneKey')}
            </button>
          )}
          {phase === 'error' && !hash && (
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
