import React, { useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { QuoteRequest } from './types';
import { RankedRoute } from './search';
import { amountUSD, humanAmount } from './providers/common';
import { NearDeposit, nearDeposit, nearSubmitDeposit } from './providers/near';
import { formatAmount, formatDuration, formatUSD, isAddressFor, addressName } from './format';
import { useT } from './i18n';
import { recordDeposit, saveRecord } from './history';
import { Delivery, watchDelivery } from './execute/status';

const Copy: React.FC<{ value: string }> = ({ value }) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="br-link"
      onClick={() =>
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
    >
      {copied ? t('copied') : t('copy')}
    </button>
  );
};

interface Props {
  route: RankedRoute;
  req: QuoteRequest;
  /** The sender address the form already has (a wallet, a typed or saved one); refunds go there. */
  refundGuess?: string;
  onClose: () => void;
}

/**
 * NEAR Intents (1Click) by hand: the refund address is confirmed first, then
 * 1Click gives a one-time deposit address; the user sends exactly the amount
 * from any wallet and the swap is followed until the payout. With "Private
 * swap" on, the quote asks for Confidential Intents.
 */
export const NearDepositPanel: React.FC<Props> = (props) => {
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [refund, setRefund] = useState(() =>
    props.refundGuess && isAddressFor(req.fromChain, props.refundGuess) ? props.refundGuess : ''
  );
  const [deposit, setDeposit] = useState<NearDeposit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [txid, setTxid] = useState('');
  const [following, setFollowing] = useState(false);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const abort = useRef<AbortController | null>(null);
  const watch = useRef(new AbortController());

  useEffect(
    () => () => {
      abort.current?.abort();
      watch.current.abort();
    },
    []
  );
  useEffect(() => {
    if (!deposit) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [deposit]);

  const refundValid = isAddressFor(req.fromChain, refund);
  const sameFamily = req.fromChain.type === req.toChain.type;
  // Private swap back to the sending address: anyone can link the two.
  const linked =
    !!req.privateSwap && sameFamily && !!req.toAddress && refund.trim().toLowerCase() === req.toAddress.trim().toLowerCase();

  const load = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setLoading(true);
    setError(null);
    setDeposit(null);
    try {
      const found = await nearDeposit(req, refund.trim(), controller.signal);
      if (controller.signal.aborted) return;
      setDeposit(found);
      setNow(Date.now());
      diag(
        'info',
        'BESTRATE',
        `NEAR deposit ${req.fromToken.symbol} → ${req.toToken.symbol} (${req.toChain.name})${req.privateSwap ? ' confidential' : ''}: ${found.address}`
      );
    } catch (err: any) {
      if (!controller.signal.aborted) setError(t(String(err?.message ?? err)));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const follow = () => {
    if (!deposit) return;
    const hash = txid.trim();
    if (hash) void nearSubmitDeposit(deposit.address, hash, deposit.memo);
    const statusRef = { kind: 'near' as const, depositAddress: deposit.address, depositMemo: deposit.memo };
    const record = recordDeposit({
      provider: route.provider,
      providerName: route.providerName,
      via: route.via,
      req,
      expected: deposit.amountOut,
      min: deposit.minAmountOut,
      hash: hash || deposit.address,
      step: hash ? 'swap' : 'deposit',
      statusRef,
    });
    setFollowing(true);
    void watchDelivery(statusRef, hash, setDelivery, watch.current.signal).then((result) => {
      if (result.state !== 'pending') void saveRecord({ ...record, status: result.state, detail: result.detail });
    });
  };

  const amount = deposit ? humanAmount(deposit.amountIn, req.fromToken.decimals) : '';
  const secondsLeft = deposit ? Math.max(0, Math.floor((deposit.deadline - now) / 1000)) : 0;
  // Once the user says it is sent, the countdown no longer matters.
  const expired = !!deposit && !following && secondsLeft === 0;
  const name = addressName(req.fromChain);

  return (
    <div className="br-modal" role="dialog" aria-label={route.providerName} onMouseDown={onClose}>
      <div className="br-modal__panel br-exec br-deposit" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {route.providerName} · {req.fromToken.symbol} → {req.toToken.symbol}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>

        {req.privateSwap && (
          <div className="br-exec__sim">
            {t(
              'Private swap: the swap runs inside NEAR Intents, so the chain does not link your deposit to the payout. The payout itself, its amount and the receiving address are public.'
            )}
          </div>
        )}

        {!deposit && (
          <>
            <div className="br-exec__rows">
              <div>
                <span className="br-muted">{t('You receive at')}</span>
                <strong className="br-mono">{req.toAddress}</strong>
                <span className="br-muted">{req.toChain.name}</span>
              </div>
            </div>
            <label className="br-address">
              <span className="br-side__label">{t('Refund address on {chain}', { chain: req.fromChain.name })}</span>
              <input
                className={`br-input br-mono${refund.trim() && !refundValid ? ' is-invalid' : ''}`}
                placeholder={t('Your {name} address — the deposit comes back here if the swap fails', { name })}
                spellCheck={false}
                autoComplete="off"
                value={refund}
                disabled={loading}
                onChange={(e) => setRefund(e.target.value)}
              />
              {refund.trim() && !refundValid && <span className="br-warn">{t('Not a valid {name} address.', { name })}</span>}
              <span className="br-muted">{t('Use an address of your own wallet, not an exchange account.')}</span>
            </label>
            {linked && (
              <div className="br-exec__sim is-bad">
                {t('The payout goes to the same address you send from: a private swap hides nothing then. Receive to another address of yours.')}
              </div>
            )}
          </>
        )}

        {loading && <div className="br-muted br-pad">{t('Asking NEAR Intents for a deposit address…')}</div>}
        {error && <div className="br-exec__sim is-bad">{error}</div>}

        {deposit && (
          <div className={`br-exec__rows${expired ? ' is-expired' : ''}`}>
            <div>
              <span className="br-muted">{t('Send exactly')}</span>
              <strong className="br-mono">
                {amount} {req.fromToken.symbol} <Copy value={amount} />
              </strong>
              <span className="br-muted">
                {t('{usd} from your own {chain} wallet; the network fee is paid on top', {
                  usd: formatUSD(amountUSD(deposit.amountIn, req.fromToken)),
                  chain: req.fromChain.name,
                })}
              </span>
            </div>
            <div>
              <span className="br-muted">{t('To the one-time deposit address')}</span>
              <strong className="br-mono">
                {deposit.address} <Copy value={deposit.address} />
              </strong>
              <span className="br-muted">{t('made for this swap only; do not send to it twice')}</span>
            </div>
            {deposit.memo && (
              <div>
                <span className="br-muted">{t('With the memo')}</span>
                <strong className="br-mono">
                  {deposit.memo} <Copy value={deposit.memo} />
                </strong>
                <span className="br-warn">{t('Without the memo the deposit is lost.')}</span>
              </div>
            )}
            <div>
              <span className="br-muted">{t('You receive')}</span>
              <strong>
                ≈ {formatAmount(deposit.amountOut, req.toToken.decimals)} {req.toToken.symbol}
              </strong>
              <span className="br-muted">
                {t('at least {amount} on {chain}, to', {
                  amount: formatAmount(deposit.minAmountOut, req.toToken.decimals),
                  chain: req.toChain.name,
                })}{' '}
                <span className="br-mono">{req.toAddress}</span>
              </span>
            </div>
            <div>
              <span className="br-muted">{t('Timing')}</span>
              {!following && (
                <strong>{expired ? t('Quote expired') : t('Send within {time}', { time: formatDuration(secondsLeft) })}</strong>
              )}
              {deposit.timeEstimate != null && (
                <span className="br-muted">{t('then about {time} to arrive', { time: formatDuration(deposit.timeEstimate) })}</span>
              )}
            </div>
            <div>
              <span className="br-muted">{t('Refunds go to')}</span>
              <span className="br-mono">{refund.trim()}</span>
            </div>
          </div>
        )}

        {deposit && !expired && (
          <label className="br-address">
            <span className="br-side__label">{t('After sending: your transaction ID (optional)')}</span>
            <input
              className="br-input br-mono"
              placeholder={t('speeds the swap up; without it NEAR Intents waits for the deposit to show')}
              spellCheck={false}
              value={txid}
              disabled={following}
              onChange={(e) => setTxid(e.target.value)}
            />
          </label>
        )}
        {following && (
          <div className={`br-exec__sim${delivery?.state === 'done' ? ' br-ok' : delivery?.state === 'refunded' ? ' br-warn' : ''}`}>
            {delivery?.state === 'done'
              ? t('Done — the funds have arrived.')
              : delivery?.state === 'refunded'
                ? t('NEAR Intents refunded the deposit to the refund address.')
                : delivery?.state === 'failed'
                  ? t('The swap failed{detail}.', { detail: delivery.detail ? ` (${delivery.detail})` : '' })
                  : t('Following the swap{detail}… You can close this window; it stays in History.', {
                      detail: delivery?.detail ? ` (${delivery.detail})` : '',
                    })}
          </div>
        )}

        <div className="br-exec__actions">
          {!deposit && (
            <button type="button" className="br-btn br-btn--primary" disabled={!refundValid || loading || linked} onClick={() => void load()}>
              {t('Get the deposit address')}
            </button>
          )}
          {deposit && !following && !expired && (
            <button type="button" className="br-btn br-btn--primary" onClick={follow}>
              {t('I sent it — follow the swap')}
            </button>
          )}
          {deposit && expired && !following && (
            <button type="button" className="br-btn br-btn--primary" onClick={() => void load()}>
              {t('New quote')}
            </button>
          )}
          <button type="button" className="br-btn br-btn--ghost" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
      </div>
    </div>
  );
};
