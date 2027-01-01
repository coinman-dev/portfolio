import React, { useEffect, useState } from 'react';
import { BrToken, QuoteRequest, RouteQuote } from './types';
import { RankedRoute } from './search';
import { TON_CHAIN, TON_CHAIN_ID } from './catalog';
import { amountUSD, sameAddress } from './providers/common';
import { TENET_MESH } from './providers/tenet';
import { readTonBalance, readTonCoins } from './execute/ton';
import { NextSwap, SwapRecord, loadHistory, onHistoryChange, updateRecord } from './history';
import { formatAmount, formatDuration, formatUSD, shortAddress } from './format';
import { useT } from './i18n';

/** Coins a swap inside TON attaches for gas at most; most of it comes back. */
const TON_GAS_NEEDED = 2_000_000_000n;
const USDT_DECIMALS = 6;

const lossOf = (inUSD: number, outUSD: number) => (inUSD > 0 && outUSD > 0 ? ((inUSD - outUSD) / inUSD) * 100 : 0);

/** The same request with USDT on TON as what arrives: the first of the two swaps. */
export const firstRequest = (req: QuoteRequest, route: RouteQuote): QuoteRequest => ({ ...req, toToken: route.twoStep!.middle });

/** The first swap as a route the usual window can sign. */
export const firstRoute = (route: RankedRoute): RankedRoute => ({
  ...route,
  ...route.twoStep!.first,
  toUSD: amountUSD(route.twoStep!.middleAmount, route.twoStep!.middle),
  gasUSD: route.twoStep!.first.gasUSD ?? route.gasUSD,
  twoStep: undefined,
  badges: [],
});

interface CardProps {
  route: RankedRoute;
  req: QuoteRequest;
  /** Why the first step cannot be signed now; null when it can. */
  blocker: string | null;
  onStart: () => void;
}

/** One route of two swaps, with what is left at the end and the cost of both. */
export const TwoStepCard: React.FC<CardProps> = ({ route, req, blocker, onStart }) => {
  const t = useT();
  const { middle, middleAmount, first, secondName, parts } = route.twoStep!;
  const inUSD = amountUSD(req.amount, req.fromToken);
  const loss = lossOf(inUSD, route.netUSD);
  const partsLoss = parts ? lossOf(inUSD, amountUSD(parts.toAmount, req.toToken)) : 0;
  return (
    <section className="br-section br-two">
      <div className="br-section__head">
        <h4>{t('In two steps')}</h4>
        <span className="br-muted">{t('two swaps in a row, both signed here')}</span>
      </div>
      <div className="br-route">
        <div className="br-route__main">
          <div className="br-route__info">
            <div className="br-route__amount">
              ≈ {formatAmount(route.toAmount, req.toToken.decimals)} <span>{req.toToken.symbol}</span>
            </div>
            <div className="br-muted br-route__via">
              {formatUSD(route.toUSD)} · <strong>{route.providerName}</strong>
            </div>
          </div>
          <div className="br-route__actions">
            <button
              type="button"
              className="br-btn br-btn--primary"
              disabled={blocker !== null}
              title={blocker ?? t('Shows both steps before anything is signed')}
              onClick={onStart}
            >
              {t('Two steps')}
            </button>
          </div>
        </div>
        <ol className="br-two__steps">
          <li>
            {t("{amount} {symbol} from {chain} to TON through Tether's pools: {received} USDT arrive", {
              amount: formatAmount(req.amount, req.fromToken.decimals),
              symbol: req.fromToken.symbol,
              chain: req.fromChain.name,
              received: formatAmount(middleAmount, middle.decimals),
            })}{' '}
            <span className="br-muted">
              ({t('your {chain} wallet', { chain: req.fromChain.name })}, ~{formatDuration(first.durationSec)})
            </span>
          </li>
          <li>
            {t('USDT to {symbol} inside TON with {service}', { symbol: req.toToken.symbol, service: secondName })}{' '}
            <span className="br-muted">({t('OneKey')})</span>
          </li>
        </ol>
        <div className="br-route__facts">
          <span title={t('What arrives, minus gas and fees paid on top')}>
            {t('Net')} <strong>{formatUSD(route.netUSD)}</strong>
          </span>
          <span>
            {t('Total loss')} <strong>{loss.toFixed(2)}%</strong>
          </span>
          <span>
            {t('Time')} <strong>{formatDuration(route.durationSec)}</strong>
          </span>
        </div>
        {parts && (
          <div className="br-muted br-two__note">
            {t(
              'The second step moves the price. In {count} parts of {amount} USDT with pauses it gives up to {total} {symbol} (loss {loss}%), if the price returns between them.',
              {
                count: parts.count,
                amount: formatAmount(parts.amount, middle.decimals),
                total: formatAmount(parts.toAmount, req.toToken.decimals),
                symbol: req.toToken.symbol,
                loss: partsLoss.toFixed(2),
              }
            )}
          </div>
        )}
        {blocker && <div className="br-warn br-two__note">{blocker}</div>}
      </div>
    </section>
  );
};

interface PanelProps {
  route: RankedRoute;
  req: QuoteRequest;
  /** The OneKey account on TON: the first step pays it, the second is signed by it. */
  account: string;
  onStart: (route: RankedRoute, req: QuoteRequest, next: NextSwap) => void;
  onClose: () => void;
}

/** Both steps on one page, and whether the TON account can make the second one. */
export const TwoStepPanel: React.FC<PanelProps> = (props) => {
  // Frozen at opening, like the windows that sign.
  const [{ route, req, account }] = useState(() => ({ route: props.route, req: props.req, account: props.account }));
  const { onStart, onClose } = props;
  const t = useT();
  const [coins, setCoins] = useState<{ balance: bigint; active: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [look, setLook] = useState(0);
  const { middle, middleAmount, first, secondName, parts } = route.twoStep!;

  useEffect(() => {
    const controller = new AbortController();
    setCoins(null);
    setError(null);
    readTonCoins(account, controller.signal)
      .then((c) => !controller.signal.aborted && setCoins(c))
      .catch((err) => !controller.signal.aborted && setError(String(err?.message ?? err)));
    return () => controller.abort();
  }, [account, look]);

  const short = coins && coins.balance < TON_GAS_NEEDED;
  const ready = !!coins && coins.active && !short;
  return (
    <div className="br-modal" role="dialog" aria-label={t('In two steps')} onMouseDown={onClose}>
      <div className="br-modal__panel br-exec br-two-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {t('In two steps')} · {req.fromToken.symbol} → {req.toToken.symbol}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="br-exec__rows">
          <div>
            <span className="br-muted">{t('Step 1 of 2')}</span>
            <strong>
              {formatAmount(req.amount, req.fromToken.decimals)} {req.fromToken.symbol} ({req.fromChain.name}) →{' '}
              {formatAmount(middleAmount, middle.decimals)} USDT (TON)
            </strong>
            <span className="br-muted">
              {t('Tenet, signed in your {chain} wallet, about {time}', { chain: req.fromChain.name, time: formatDuration(first.durationSec) })}
            </span>
          </div>
          <div>
            <span className="br-muted">{t('Step 2 of 2')}</span>
            <strong>
              {formatAmount(middleAmount, middle.decimals)} USDT → ≈ {formatAmount(route.toAmount, req.toToken.decimals)} {req.toToken.symbol}
            </strong>
            <span className="br-muted">
              {t('{service}, signed in OneKey; quoted anew at that moment', { service: secondName })}
              {parts && ` · ${t('or in parts of {amount}', { amount: formatAmount(parts.amount, middle.decimals) })}`}
            </span>
          </div>
          <div>
            <span className="br-muted">{t('OneKey account')}</span>
            <strong className="br-mono">{account}</strong>
            <span className="br-muted">{t('receives the USDT and makes the second swap')}</span>
          </div>
        </div>
        <div className="br-exec__sim">
          {t('Between the steps you hold USDT on TON: you can stop there, and the price of {symbol} can move by the second step.', {
            symbol: req.toToken.symbol,
          })}
        </div>
        {!coins && !error && <div className="br-muted">{t('Checking your TON account…')}</div>}
        {error && (
          <div className="br-warn">
            {t('The TON account could not be checked: {error}.', { error })}{' '}
            <button type="button" className="br-link" onClick={() => setLook((n) => n + 1)}>
              {t('Try again')}
            </button>
          </div>
        )}
        {coins && !ready && (
          <div className="br-exec__sim is-bad">
            {short
              ? t('The second step needs about 2 GRAM on the TON account for gas (most of it comes back); it has {amount}. Get a little GRAM first, for example 20 USDT through Relay.', {
                  amount: formatAmount(coins.balance, 9),
                })
              : t('This TON account has not sent anything yet. Send any small amount from it in OneKey first, then swap here.')}
          </div>
        )}
        <div className="br-exec__actions">
          <button
            type="button"
            className="br-btn br-btn--primary"
            disabled={!ready}
            onClick={() =>
              onStart(firstRoute(route), firstRequest(req, route), {
                token: req.toToken.address,
                symbol: req.toToken.symbol,
                part: parts?.amount.toString(),
              })
            }
          >
            {t('Start with step 1')}
          </button>
          <button type="button" className="br-btn br-btn--ghost" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};

/** Swaps whose second step is still open: under way, or arrived with this much USDT left. */
interface OpenStep {
  record: SwapRecord;
  /** null while the first step is on its way. */
  left: bigint | null;
}

interface NextProps {
  /** Fills the form with USDT on TON → the wanted coin. */
  onSwap: (record: SwapRecord, amount: bigint) => void;
}

/** Above the routes: the second step of a two-step swap, until it is made or put away. */
export const NextStepBar: React.FC<NextProps> = ({ onSwap }) => {
  const t = useT();
  const [open, setOpen] = useState<OpenStep[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => onHistoryChange(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const all = await loadHistory();
      const records = all.filter(
        (r) => r.next && !r.next.closed && r.to.chainId === TON_CHAIN_ID && ['pending', 'done'].includes(r.status)
      );
      const steps: OpenStep[] = [];
      const usdt = TENET_MESH[TON_CHAIN_ID].token;
      for (const record of records) {
        if (record.status === 'pending') {
          steps.push({ record, left: null });
          continue;
        }
        // Less what was swapped since: other USDT on the account are not part of this.
        const made = all.filter(
          (r) =>
            r.createdAt > record.createdAt &&
            ['pending', 'done'].includes(r.status) &&
            r.from.chainId === TON_CHAIN_ID &&
            sameAddress(TON_CHAIN, r.from.address, usdt) &&
            r.to.address === record.next!.token &&
            sameAddress(TON_CHAIN, r.user, record.receiver)
        );
        const arrived = BigInt(record.to.expected) - made.reduce((sum, r) => sum + BigInt(r.from.amount), 0n);
        if (arrived < 1_000_000n) {
          if (made.every((r) => r.status === 'done')) void updateRecord(record, { next: { ...record.next!, closed: true } });
          continue;
        }
        // Toncenter can be a moment behind LayerZero: a fresh arrival counts as whole.
        const fresh = Date.now() - record.updatedAt < 60_000;
        const held = await readTonBalance(false, usdt, record.receiver, signal).catch(() => arrived);
        if (signal.aborted) return;
        const left = held < arrived ? held : arrived;
        if (left < 1_000_000n && !fresh) {
          // Swapped or moved elsewhere: nothing is left for the second step.
          void updateRecord(record, { next: { ...record.next!, closed: true } });
          continue;
        }
        steps.push({ record, left: left < 1_000_000n ? arrived : left });
      }
      if (!signal.aborted) setOpen(steps);
    })();
    return () => controller.abort();
  }, [tick]);

  // Looked at again while something is open: parts already swapped lower the rest.
  const watching = open.length > 0;
  useEffect(() => {
    if (!watching) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [watching]);

  if (!open.length) return null;
  return (
    <>
      {open.map(({ record, left }) => {
        const next = record.next!;
        const part = next.part && left != null && BigInt(next.part) * 3n < left * 2n ? BigInt(next.part) : null;
        const usdt = (amount: bigint) => formatAmount(amount, USDT_DECIMALS);
        return (
          <div key={record.id} className="br-next">
            <div>
              {left == null ? (
                <>
                  <strong>{t('Step 1 of 2 is under way')}</strong>
                  <span className="br-muted">
                    {t('{amount} USDT are going to {address} on TON; the second step opens when they arrive.', {
                      amount: usdt(BigInt(record.to.expected)),
                      address: shortAddress(record.receiver),
                    })}
                  </span>
                </>
              ) : (
                <>
                  <strong>{t('Step 2 of 2: swap USDT into {symbol}', { symbol: next.symbol })}</strong>
                  <span className="br-muted">
                    {t('{amount} USDT are on your TON account {address}.', { amount: usdt(left), address: shortAddress(record.receiver) })}
                  </span>
                </>
              )}
            </div>
            <div className="br-next__actions">
              {part && (
                <button type="button" className="br-btn br-btn--ghost" onClick={() => onSwap(record, part)}>
                  {t('A part: {amount} USDT', { amount: usdt(part) })}
                </button>
              )}
              {left != null && (
                <button type="button" className="br-btn br-btn--primary" onClick={() => onSwap(record, left)}>
                  {t('All: {amount} USDT', { amount: usdt(left) })}
                </button>
              )}
              <button
                type="button"
                className="br-icon-btn"
                title={t('Put away; the USDT stay on your account')}
                aria-label={t('Close')}
                onClick={() => void updateRecord(record, { next: { ...next, closed: true } })}
              >
                ×
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
};

interface SmallerProps {
  amount: bigint;
  route: RankedRoute;
  from: BrToken;
  to: BrToken;
  onUse: () => void;
}

/** Nothing takes the whole amount: the largest one found that something does. */
export const SmallerAmount: React.FC<SmallerProps> = ({ amount, route, from, to, onUse }) => {
  const t = useT();
  return (
    <div className="br-next">
      <div>
        <strong>{t('A smaller amount has a route')}</strong>
        <span className="br-muted">
          {t('{amount} {symbol} through {service}: ≈ {out} {target}, loss {loss}%. The rest in further swaps.', {
            amount: formatAmount(amount, from.decimals),
            symbol: from.symbol,
            service: route.providerName,
            out: formatAmount(route.toAmount, to.decimals),
            target: to.symbol,
            loss: Math.max(0, lossOf(amountUSD(amount, from), route.netUSD)).toFixed(2),
          })}
        </span>
      </div>
      <div className="br-next__actions">
        <button type="button" className="br-btn br-btn--ghost" onClick={onUse}>
          {t('Set {amount}', { amount: formatAmount(amount, from.decimals) })}
        </button>
      </div>
    </div>
  );
};
