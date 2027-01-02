import React, { useEffect, useRef, useState } from 'react';
import { formatUnits, parseUnits } from 'viem';
import { BrChain, BrToken, QuoteRequest, RouteQuote } from './types';
import { amountUSD, sameAddress } from './providers/common';
import { nearProvider } from './providers/near';
import { ZEC_CHAIN_ID, ZEC_DECIMALS, ZcashWay, firstLeg, secondLeg, zcashToken } from './providers/zcash';
import { NextSwap, SwapRecord, loadHistory, onHistoryChange, updateRecord } from './history';
import { addressName, formatAmount, formatDuration, formatUSD, isAddressFor, shortAddress } from './format';
import { isShieldedZcash, unifiedReceivers } from './unified';
import { useT } from './i18n';

/** Zcash takes this at most for a payment from a shielded balance of a few parts. */
const FEE_RESERVE = 30_000n;
/** The less time between the two swaps, the easier they are put together. */
const WAIT_MS = 24 * 60 * 60_000;
const QUOTE_DELAY_MS = 600;

const lossOf = (inUSD: number, outUSD: number) => (inUSD > 0 && outUSD > 0 ? ((inUSD - outUSD) / inUSD) * 100 : 0);
const worth = (route: RouteQuote, token: BrToken) => amountUSD(route.toAmount, token) || route.toUSD;
const zecText = (amount: bigint) => formatAmount(amount, ZEC_DECIMALS);

/** Why coins may not go to this address as the shielded one; null when they may. English, for t(). */
function shieldedProblem(address: string): string | null {
  const value = address.trim();
  if (isShieldedZcash(value)) return null;
  if (/^t[13]/.test(value)) return 'This is an open (transparent) address: everybody sees what is on it. Take the one that starts with u1.';
  if (/^zs1/.test(value)) return 'Addresses that start with zs1 are out of use: take the one that starts with u1.';
  if (unifiedReceivers(value)) return 'This u1 address has no shielded part: the coins would be seen by everybody. Take another one in your wallet.';
  return 'Not a shielded Zcash address, or there is a typo in it.';
}

interface ShieldedFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children?: React.ReactNode;
}

const ShieldedField: React.FC<ShieldedFieldProps> = ({ label, value, onChange, children }) => {
  const t = useT();
  const problem = value.trim() ? shieldedProblem(value) : null;
  return (
    <label className="br-address">
      <span className="br-side__label">{label}</span>
      <input
        className={`br-input br-mono${problem ? ' is-invalid' : ''}`}
        placeholder="u1…"
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {problem && <span className="br-warn">{t(problem)}</span>}
      {children}
    </label>
  );
};

interface CardProps {
  way: ZcashWay;
  req: QuoteRequest;
  onStart: () => void;
}

/** The way through Zcash with what it costs as a whole. */
export const ZcashCard: React.FC<CardProps> = ({ way, req, onStart }) => {
  const t = useT();
  const inUSD = amountUSD(req.amount, req.fromToken);
  const outUSD = worth(way.second, req.toToken);
  const loss = lossOf(inUSD, outUSD);
  return (
    <section className="br-section br-two br-zcash">
      <div className="br-section__head">
        <h4>{t('Private through Zcash')}</h4>
        <span className="br-muted">{t('two swaps with a pause; in between the coins are on your own shielded address')}</span>
      </div>
      <div className="br-route">
        <div className="br-route__main">
          <div className="br-route__info">
            <div className="br-route__amount">
              ≈ {formatAmount(way.second.toAmount, req.toToken.decimals)} <span>{req.toToken.symbol}</span>
            </div>
            <div className="br-muted br-route__via">
              {formatUSD(outUSD)} · <strong>NEAR Intents</strong> · {t('no API key needed')}
            </div>
          </div>
          <div className="br-route__actions">
            <button type="button" className="br-btn br-btn--primary" title={t('Shows both steps before anything is sent')} onClick={onStart}>
              {t('Two steps')}
            </button>
          </div>
        </div>
        <ol className="br-two__steps">
          <li>
            {t('{amount} {symbol} → ≈ {zec} ZEC to your shielded address', {
              amount: formatAmount(req.amount, req.fromToken.decimals),
              symbol: req.fromToken.symbol,
              zec: zecText(way.zecAmount),
            })}
          </li>
          <li>{t('A pause: the longer, the harder it is to put the two swaps together')}</li>
          <li>
            {t('ZEC → {symbol} to a fresh address on {chain}', { symbol: req.toToken.symbol, chain: req.toChain.name })}
          </li>
        </ol>
        <div className="br-route__facts">
          <span title={t('Both swaps together; network fees of your wallets are not in it')}>
            {t('Total loss')} <strong>{inUSD > 0 && outUSD > 0 ? `${loss.toFixed(2)}%` : '—'}</strong>
            {loss > 0 && <em className="br-lost"> −{formatUSD(inUSD - outUSD)}</em>}
          </span>
          <span>
            {t('Service fee')} <strong>2 × {way.first.serviceFeePct?.toFixed(2)}%</strong>
          </span>
        </div>
        <div className="br-muted br-two__note">{t('The price of ZEC can move during the pause, either way.')}</div>
      </div>
    </section>
  );
};

/** What opens the deposit window: a NEAR deposit that is one of the two steps. */
export interface ZcashDeposit {
  route: RouteQuote;
  req: QuoteRequest;
  refund?: string;
  next?: NextSwap;
  stepOf?: string;
  title: string;
  notice: string;
}

interface FirstProps {
  way: ZcashWay;
  req: QuoteRequest;
  /** The shielded address used before. */
  saved: string;
  refund?: string;
  onSave: (address: string) => void;
  onStart: (deposit: ZcashDeposit) => void;
  onClose: () => void;
}

/** Both steps on one page, and the shielded address the ZEC go to. */
export const ZcashFirstPanel: React.FC<FirstProps> = (props) => {
  const [{ way, req }] = useState(() => ({ way: props.way, req: props.req }));
  const { onClose } = props;
  const t = useT();
  const [address, setAddress] = useState(props.saved);
  const [mine, setMine] = useState(false);
  const ready = isShieldedZcash(address) && mine;
  const inUSD = amountUSD(req.amount, req.fromToken);
  const outUSD = worth(way.second, req.toToken);

  const start = () => {
    const shielded = address.trim();
    props.onSave(shielded);
    props.onStart({
      route: { ...way.first, via: t('private through Zcash, step 1 of 2') },
      req: firstLeg(req, way.zecChain, way.zec, shielded),
      refund: props.refund,
      next: { kind: 'zcash', token: req.toToken.address, symbol: req.toToken.symbol, chainId: req.toChain.id, chainName: req.toChain.name },
      title: t('Step 1 of 2'),
      notice: t('The ZEC arrive on your shielded address. Then wait: the second step stays above the routes until you make it.'),
    });
  };

  return (
    <div className="br-modal" role="dialog" aria-label={t('Private through Zcash')} onMouseDown={onClose}>
      <div className="br-modal__panel br-exec br-two-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {t('Private through Zcash')} · {req.fromToken.symbol} → {req.toToken.symbol}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="br-exec__rows">
          <div>
            <span className="br-muted">{t('Step 1 of 2')}</span>
            <strong>
              {formatAmount(req.amount, req.fromToken.decimals)} {req.fromToken.symbol} ({req.fromChain.name}) → ≈ {zecText(way.zecAmount)} ZEC
            </strong>
            <span className="br-muted">{t('you send to a deposit address from your wallet; the ZEC come to your shielded address')}</span>
          </div>
          <div>
            <span className="br-muted">{t('Step 2 of 2')}</span>
            <strong>
              ≈ {zecText(way.zecAmount)} ZEC → ≈ {formatAmount(way.second.toAmount, req.toToken.decimals)} {req.toToken.symbol} ({req.toChain.name})
            </strong>
            <span className="br-muted">{t('a day or more later you send ZEC from the shielded balance; the coins come to a fresh address; quoted anew at that moment')}</span>
          </div>
          <div>
            <span className="br-muted">{t('Total loss')}</span>
            <strong>
              {inUSD > 0 && outUSD > 0 ? `${lossOf(inUSD, outUSD).toFixed(2)}% (${formatUSD(inUSD - outUSD)})` : '—'}
            </strong>
            <span className="br-muted">{t('Both swaps together; network fees of your wallets are not in it')}</span>
          </div>
        </div>
        <ShieldedField label={t('Your shielded Zcash address')} value={address} onChange={setAddress}>
          <span className="br-muted">{t('In your wallet: Zcash → Receive → the address that starts with u1. Not an exchange address.')}</span>
        </ShieldedField>
        <label className="br-check">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          <span>{t('This address is from my own wallet, and the wallet can send from its shielded balance')}</span>
        </label>
        <div className="br-exec__sim">
          {t(
            'What is hidden: the chain does not show that the two swaps belong together. What is not: each swap by itself, its amount and addresses. Close amounts, a short pause or a known receiver can give the link away. NEAR Intents holds the coins for the minutes of each swap; during the pause nobody but you does.'
          )}
        </div>
        <div className="br-exec__actions">
          <button type="button" className="br-btn br-btn--primary" disabled={!ready} onClick={start}>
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

/** ZEC of a first step that are still to be swapped; null while they are on their way. */
interface OpenZcash {
  record: SwapRecord;
  left: bigint | null;
}

const arrivedOf = (record: SwapRecord) =>
  record.outcome?.received ? parseUnits(record.outcome.received, ZEC_DECIMALS) : BigInt(record.to.expected);

/** What is left of a first step: its ZEC less the second swaps made of them. */
function leftOf(record: SwapRecord, all: SwapRecord[]): bigint {
  const made = all.filter((r) => r.stepOf === record.id && ['sending', 'pending', 'done'].includes(r.status));
  return arrivedOf(record) - made.reduce((sum, r) => sum + BigInt(r.from.amount), 0n);
}

/** Above the routes: the second step, until it is made or put away. */
export const ZcashNextBar: React.FC<{ onSwap: (record: SwapRecord, left: bigint) => void }> = ({ onSwap }) => {
  const t = useT();
  const [open, setOpen] = useState<OpenZcash[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => onHistoryChange(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    let stopped = false;
    void loadHistory().then((all) => {
      if (stopped) return;
      const steps: OpenZcash[] = [];
      for (const record of all) {
        if (record.next?.kind !== 'zcash' || record.next.closed || !['pending', 'done'].includes(record.status)) continue;
        if (record.status === 'pending') {
          steps.push({ record, left: null });
          continue;
        }
        const left = leftOf(record, all);
        // The fee kept back is all that remains.
        if (left > FEE_RESERVE * 2n) steps.push({ record, left });
      }
      setOpen(steps);
    });
    return () => {
      stopped = true;
    };
  }, [tick]);
  // The pause goes on: its length is shown.
  const watching = open.length > 0;
  useEffect(() => {
    if (!watching) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, [watching]);

  return (
    <>
      {open.map(({ record, left }) => {
        const since = Date.now() - (record.finishedAt ?? record.updatedAt);
        const next = record.next!;
        return (
          <div key={record.id} className="br-next br-next--zcash">
            <div>
              {left == null ? (
                <>
                  <strong>{t('Private through Zcash: step 1 of 2 is under way')}</strong>
                  <span className="br-muted">
                    {t('≈ {amount} ZEC are going to your shielded address {address}.', {
                      amount: zecText(BigInt(record.to.expected)),
                      address: shortAddress(record.receiver),
                    })}
                  </span>
                </>
              ) : (
                <>
                  <strong>{t('Step 2 of 2: {amount} ZEC into {symbol} on a fresh address', { amount: zecText(left), symbol: next.symbol })}</strong>
                  <span className={since < WAIT_MS ? 'br-warn' : 'br-muted'}>
                    {since < WAIT_MS
                      ? t('The ZEC came {time} ago. Better wait a day at least: swaps close in time are easy to put together.', {
                          time: formatDuration(Math.max(60, since / 1000)),
                        })
                      : t('The ZEC came {time} ago. You can also swap them in parts, on different days.', { time: formatDuration(since / 1000) })}
                  </span>
                </>
              )}
            </div>
            <div className="br-next__actions">
              {left != null && (
                <button
                  type="button"
                  className={`br-btn ${since < WAIT_MS ? 'br-btn--ghost' : 'br-btn--primary'}`}
                  onClick={() => onSwap(record, left)}
                >
                  {t('Step 2')}
                </button>
              )}
              <button
                type="button"
                className="br-icon-btn"
                title={t('Put away; the ZEC stay in your wallet')}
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

interface SecondProps {
  record: SwapRecord;
  left: bigint;
  chains: BrChain[];
  slippageBps: number;
  resolveToken: (pick: { chainId: number; token: string }) => Promise<BrToken | null>;
  /** The user's addresses on a chain CoinMan knows of: paying to one shows whose swap it is. */
  knownOn: (chain: BrChain) => string[];
  onStart: (deposit: ZcashDeposit) => void;
  onClose: () => void;
}

interface Target {
  chain: BrChain;
  token: BrToken;
  zec: BrToken;
  zecChain: BrChain;
}

/** The second step: how much, to which fresh address, and where the ZEC return if it fails. */
export const ZcashSecondPanel: React.FC<SecondProps> = (props) => {
  const [{ record, left, chains, slippageBps }] = useState(() => props);
  const { onClose, resolveToken, knownOn } = props;
  const t = useT();
  const most = left - FEE_RESERVE;
  const [target, setTarget] = useState<Target | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState(() => formatUnits(most, ZEC_DECIMALS));
  const [receiver, setReceiver] = useState('');
  const [refund, setRefund] = useState('');
  const [accept, setAccept] = useState(false);
  const [route, setRoute] = useState<{ quote: RouteQuote; amount: bigint } | null>(null);
  const [look, setLook] = useState(0);
  const resolve = useRef(resolveToken);

  useEffect(() => {
    let stopped = false;
    setError(null);
    void (async () => {
      const chain = chains.find((c) => c.id === record.next!.chainId);
      const zecChain = chains.find((c) => c.id === ZEC_CHAIN_ID);
      const [token, zec] = await Promise.all([
        resolve.current({ chainId: record.next!.chainId!, token: record.next!.token }),
        zcashToken(),
      ]);
      if (!chain || !zecChain || !token) throw new Error(t('the list of networks is not loaded'));
      if (!stopped) setTarget({ chain, token, zec, zecChain });
    })().catch((err) => !stopped && setError(t(String(err?.message ?? err))));
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  const amount = /^\d+(\.\d{1,8})?$/.test(amountText.trim()) ? parseUnits(amountText.trim(), ZEC_DECIMALS) : 0n;
  const amountFits = amount > 0n && amount <= most;
  const leg = target && amountFits ? secondLeg({ toChain: target.chain, toToken: target.token, slippageBps }, target.zecChain, target.zec, amount) : null;

  useEffect(() => {
    setRoute(null);
    if (!leg) return;
    setError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      nearProvider
        .quote(leg, controller.signal)
        .then(([quote]) => !controller.signal.aborted && setRoute({ quote, amount: leg.amount }))
        .catch((err) => !controller.signal.aborted && setError(t(String(err?.message ?? err))));
    }, QUOTE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, amount, look]);

  const to = receiver.trim();
  const receiverValid = !!target && isAddressFor(target.chain, to);
  const same = (a?: string) => !!a && !!target && sameAddress(target.chain, a, to);
  // The coins of step 1 left from there: a payout to it undoes the whole way.
  const back = receiverValid && record.from.chainId === target!.chain.id && same(record.next!.sentFrom);
  const known = receiverValid && !back && knownOn(target!.chain).some(same);
  const reused = refund.trim() === record.receiver.trim();
  const since = Date.now() - (record.finishedAt ?? record.updatedAt);
  const early = since < WAIT_MS;
  const ready = !!leg && !!route && route.amount === amount && receiverValid && !back && isShieldedZcash(refund) && (accept || !(known || early));
  const outUSD = route && target ? worth(route.quote, target.token) : 0;
  const inUSD = target ? amountUSD(amount, target.zec) : 0;

  const start = () => {
    if (!leg || !route) return;
    props.onStart({
      route: { ...route.quote, via: t('private through Zcash, step 2 of 2') },
      req: { ...leg, toAddress: to },
      refund: refund.trim(),
      stepOf: record.id,
      title: t('Step 2 of 2'),
      notice: t(
        'Send from the shielded balance of your wallet, not from a transparent (t1) address. The deposit address itself is an open one: a warning of the wallet about that is normal.'
      ),
    });
  };

  return (
    <div className="br-modal" role="dialog" aria-label={t('Private through Zcash')} onMouseDown={onClose}>
      <div className="br-modal__panel br-exec br-two-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="br-modal__head">
          <h3>
            {t('Step 2 of 2')} · ZEC → {record.next!.symbol}
            {record.next!.chainName ? ` (${record.next!.chainName})` : ''}
          </h3>
          <button type="button" className="br-icon-btn" aria-label={t('Close')} onClick={onClose}>
            ×
          </button>
        </div>
        <label className="br-address">
          <span className="br-side__label">{t('How much ZEC to swap now')}</span>
          <input
            className={`br-input br-mono${amountText.trim() && !amountFits ? ' is-invalid' : ''}`}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value.replace(',', '.'))}
          />
          <span className={amountText.trim() && !amountFits ? 'br-warn' : 'br-muted'}>
            {t('{amount} ZEC at most: a little is kept for the network fee. A part hides more than the whole; the rest waits here.', {
              amount: formatUnits(most, ZEC_DECIMALS),
            })}
          </span>
        </label>
        {target && (
          <label className="br-address">
            <span className="br-side__label">{t('Fresh {name} address for the {symbol}', { name: addressName(target.chain), symbol: target.token.symbol })}</span>
            <input
              className={`br-input br-mono${to && (!receiverValid || back) ? ' is-invalid' : ''}`}
              spellCheck={false}
              autoComplete="off"
              value={receiver}
              onChange={(e) => setReceiver(e.target.value)}
            />
            {to && !receiverValid && <span className="br-warn">{t('Not a valid {name} address.', { name: addressName(target.chain) })}</span>}
            {back && <span className="br-warn">{t('The coins of step 1 came from this very address: paying to it would show the link. Take another one.')}</span>}
            {known && <span className="br-warn">{t('CoinMan knows this address as yours: it has been used, so it can lead to you. A new, empty address is better.')}</span>}
            <span className="br-muted">{t('A new one, with no history. Funds sent to a wrong address cannot be recovered.')}</span>
          </label>
        )}
        <ShieldedField label={t('Shielded Zcash address for a refund')} value={refund} onChange={setRefund}>
          <span className="br-muted">
            {t('Your ZEC return here if the swap fails. Better another u1 address than in step 1: by the same one NEAR Intents can tell that both swaps are yours.')}{' '}
            <button type="button" className="br-link" onClick={() => setRefund(record.receiver)}>
              {t('Use the same one')}
            </button>
          </span>
          {reused && refund.trim() && <span className="br-warn">{t('The same as in step 1: the chain shows nothing, but NEAR Intents will see the link.')}</span>}
        </ShieldedField>
        {error ? (
          <div className="br-exec__sim is-bad">
            {error}{' '}
            <button type="button" className="br-link" onClick={() => setLook((n) => n + 1)}>
              {t('Try again')}
            </button>
          </div>
        ) : route && target ? (
          <div className="br-exec__rows">
            <div>
              <span className="br-muted">{t('You receive')}</span>
              <strong>
                ≈ {formatAmount(route.quote.toAmount, target.token.decimals)} {target.token.symbol}
              </strong>
              <span className="br-muted">
                {formatUSD(outUSD || NaN)}
                {inUSD > 0 && outUSD > 0 && ` · ${t('loss of this step {loss}%', { loss: lossOf(inUSD, outUSD).toFixed(2) })}`}
              </span>
            </div>
          </div>
        ) : (
          amountFits && <div className="br-muted">{t('Asking for the price…')}</div>
        )}
        {(early || known) && (
          <label className="br-check">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
            <span>
              {early
                ? t('Only {time} since step 1. I understand that this makes the link easy to guess', { time: formatDuration(Math.max(60, since / 1000)) })
                : t('I understand that this address can lead to me')}
            </span>
          </label>
        )}
        <div className="br-exec__actions">
          <button type="button" className="br-btn br-btn--primary" disabled={!ready} onClick={start}>
            {t('Continue')}
          </button>
          <button type="button" className="br-btn br-btn--ghost" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};
