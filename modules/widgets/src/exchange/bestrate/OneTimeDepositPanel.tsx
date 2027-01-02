import React, { useEffect, useRef, useState } from 'react';
import { diag } from '../../diag';
import { QuoteRequest, RouteQuote } from './types';
import { amountUSD, humanAmount } from './providers/common';
import { nearDeposit, nearSubmitDeposit } from './providers/near';
import { chainflipDeposit, chainflipScanUrl } from './providers/chainflip';
import { openExternal } from '../../earn/openExternal';
import { formatAmount, formatDuration, formatUSD, isAddressFor, addressName } from './format';
import { intlLocale, useT } from './i18n';
import { NextSwap, recordDeposit, updateRecord } from './history';
import { Delivery, watchDelivery } from './execute/status';
import { StatusRef } from './execute/plan';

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

/** What either service gives: an address to send to, until `deadline`. */
interface OneTimeDeposit {
  address: string;
  memo?: string;
  amountIn: bigint;
  amountOut: bigint;
  minAmountOut: bigint;
  deadline: number;
  timeEstimate?: number;
  /** Chainflip's id of the address. */
  channel?: string;
  /** When the address closes: what is confirmed later is lost. */
  closes?: number;
}

interface Props {
  route: RouteQuote;
  req: QuoteRequest;
  /** The sender address the form already has (a wallet, a typed or saved one); refunds go there. */
  refundGuess?: string;
  /** One of two swaps in a row: what comes next, or the record of the first. */
  next?: NextSwap;
  stepOf?: string;
  title?: string;
  /** What to mind when sending, above the address. */
  notice?: string;
  onClose: () => void;
}

/**
 * NEAR Intents (1Click) and Chainflip by hand: the refund address is confirmed
 * first, then the service gives a one-time deposit address; the user sends
 * exactly the amount from any wallet and the swap is followed until the payout.
 * With "Private swap" on, the NEAR quote asks for Confidential Intents. A
 * Chainflip address is shown only after Chainflip itself has confirmed it.
 */
export const OneTimeDepositPanel: React.FC<Props> = (props) => {
  const [{ route, req }] = useState(() => ({ route: props.route, req: props.req }));
  const { onClose, next, stepOf, title, notice } = props;
  // The two halves of a private way are not tied together by the user's own key.
  const keyless = !!stepOf || next?.kind === 'zcash';
  const chainflip = route.provider === 'chainflip';
  const service = chainflip ? 'Chainflip' : 'NEAR Intents';
  const t = useT();
  const [refund, setRefund] = useState(() =>
    props.refundGuess && isAddressFor(req.fromChain, props.refundGuess) ? props.refundGuess : ''
  );
  const [deposit, setDeposit] = useState<OneTimeDeposit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  // Chainflip: how far the price may fall before the coins are returned.
  const advised = route.chainflip?.slippagePct ?? 1;
  const own = req.slippageBps / 100;
  const [slippage, setSlippage] = useState(advised);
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
    setChecking(false);
    try {
      const found: OneTimeDeposit = chainflip
        ? await chainflipDeposit(
            req,
            {
              key: req.chainflipKey,
              refundTo: refund.trim(),
              slippagePct: slippage,
              inParts: !!route.chainflip?.dca,
              onChecking: () => !controller.signal.aborted && setChecking(true),
            },
            controller.signal
          )
        : await nearDeposit(req, refund.trim(), controller.signal);
      if (controller.signal.aborted) return;
      setDeposit(found);
      setNow(Date.now());
      diag(
        'info',
        'BESTRATE',
        `${service} deposit ${req.fromToken.symbol} → ${req.toToken.symbol} (${req.toChain.name})${req.privateSwap ? ' confidential' : ''}: ${found.address}${found.channel ? ` (${found.channel})` : ''}`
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
    if (hash && !deposit.channel) void nearSubmitDeposit(deposit.address, hash, deposit.memo, keyless);
    const statusRef: StatusRef = deposit.channel
      ? { kind: 'chainflip', channel: deposit.channel }
      : { kind: 'near', depositAddress: deposit.address, depositMemo: deposit.memo, deadline: deposit.deadline, ...(keyless ? { keyless } : {}) };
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
      next: next && { ...next, sentFrom: refund.trim() },
      stepOf,
    });
    setFollowing(true);
    void watchDelivery(statusRef, hash, setDelivery, watch.current.signal).then((result) => {
      if (result.state !== 'pending') void updateRecord(record, { status: result.state, detail: result.detail });
    });
  };

  const amount = deposit ? humanAmount(deposit.amountIn, req.fromToken.decimals) : '';
  const secondsLeft = deposit ? Math.max(0, Math.floor((deposit.deadline - now) / 1000)) : 0;
  // Once the user says it is sent, the countdown no longer matters.
  const expired = !!deposit && !following && secondsLeft === 0;
  const name = addressName(req.fromChain);
  // An address the coins may be on their way to is not closed by a stray click.
  const keep = !!deposit && !following;

  return (
    <div className="br-modal" role="dialog" aria-label={route.providerName} onMouseDown={() => !keep && onClose()}>
      <div className="br-modal__panel br-exec br-deposit" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {title && `${title} · `}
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

        {notice && <div className="br-exec__sim">{notice}</div>}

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
            {chainflip && (
              <div className="br-address">
                <span className="br-side__label">{t('Return the coins if the price falls by more than')}</span>
                <span className="br-seg br-deposit__slip">
                  {[...new Set([own, advised])]
                    .sort((a, b) => a - b)
                    .map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        className={slippage === pct ? 'is-active' : ''}
                        disabled={loading}
                        onClick={() => setSlippage(pct)}
                      >
                        {pct}%{pct === advised ? ` · ${t('advised by Chainflip')}` : ''}
                      </button>
                    ))}
                </span>
                <span className="br-muted">
                  {t('The price is fixed only when the deposit is confirmed. A small limit protects the amount but returns the coins more often, less the network fees.')}
                </span>
              </div>
            )}
            {linked && (
              <div className="br-exec__sim is-bad">
                {t('The payout goes to the same address you send from: a private swap hides nothing then. Receive to another address of yours.')}
              </div>
            )}
          </>
        )}

        {loading && (
          <div className="br-muted br-pad">
            {checking
              ? t('Checking the address with the Chainflip network, up to a minute…')
              : t('Asking {service} for a deposit address…', { service })}
          </div>
        )}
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
              {deposit.channel && (
                <span className="br-ok">
                  {t('Checked with the Chainflip network: the address, the receiver, the refund address and the minimum match.')}{' '}
                  <button type="button" className="br-link" onClick={() => openExternal(chainflipScanUrl(deposit.channel!))}>
                    {t('see it on Chainflip')} ↗
                  </button>
                </span>
              )}
            </div>
            {deposit.memo && (
              <div>
                <span className="br-muted">{req.fromChain.type === 'STELLAR' ? t('With the memo (type: text)') : t('With the memo')}</span>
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
              {deposit.closes && (
                <span className="br-warn">
                  {t('The address closes on {date}: coins that are confirmed later are lost. Set a normal network fee, not the lowest.', {
                    date: new Date(deposit.closes).toLocaleString(intlLocale()),
                  })}
                </span>
              )}
            </div>
            <div>
              <span className="br-muted">{t('Refunds go to')}</span>
              <span className="br-mono">{refund.trim()}</span>
            </div>
          </div>
        )}

        {deposit && !deposit.channel && (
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
                ? t('{service} refunded the deposit to the refund address.', { service })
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
          {/* Stays after the timer: coins sent in time are still to be followed. */}
          {deposit && !following && (
            <button type="button" className={`br-btn ${expired ? 'br-btn--ghost' : 'br-btn--primary'}`} onClick={follow}>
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
