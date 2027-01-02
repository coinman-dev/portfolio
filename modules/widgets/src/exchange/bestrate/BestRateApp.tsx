import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatUnits, parseUnits } from 'viem';
import { ExchangeMountOptions } from '../../types';
import { getWalletStatus, subscribeWalletStatus, wagmiConfig } from '../../wallet/wallet';
import { openExternal } from '../../earn/openExternal';
import { diag } from '../../diag';
import { BrChain, ChainType, BrToken, ProviderId, QuoteRequest, RouteQuote } from './types';
import { chainsAreFallback, fetchChains, fetchToken, fetchTokens, isNative, nativePriceOf, seedChains } from './catalog';
import {
  CLOSE_PCT,
  FEE_CAP_PCT,
  Failure,
  PROVIDER_FEES,
  PROVIDERS,
  askedProviders,
  largestRoute,
  otherSites,
  rankRoutes,
  searchRoutes,
} from './search';
import { addressKey, addressName, formatAmount, formatUSD, isAddressFor, shortAddress } from './format';
import { oneKeyLink } from '../../wallet/onekey';
import { dashWallets, DashState } from '../../wallet/dash';
import { canSave, savedAddresses, savedAddressOf, savedNetworkOf, SavedState } from './saved';
import type { AccountNetwork, OneKeyStatus } from '../../onekey/coinman';
import { cowTradeForPair } from './providers/cow';
import { jumperPairUrl } from './providers/lifi';
import { amountUSD, humanAmount, sameAddress } from './providers/common';
import { Logo, TokenSelect } from './TokenSelect';
import { RouteCard, RouteSection } from './RouteCard';
import { ExecutePanel } from './ExecutePanel';
import { StarknetPanel } from './StarknetPanel';
import { TonPanel } from './TonPanel';
import { TronPanel } from './TronPanel';
import { AlgorandPanel } from './AlgorandPanel';
import { readAlgorandBalance } from './execute/algorand';
import { readTronBalance } from './execute/tron';
import { accountNetworkName, ShownWallet, WalletMenu } from './WalletMenu';
import { DepositPanel } from './DepositPanel';
import { OneTimeDepositPanel } from './OneTimeDepositPanel';
import { setNearApiKey } from './providers/near';
import { isDepositChain, thorlikeConfig } from './providers/thorlike';
import { HistoryPanel } from './HistoryPanel';
import { ZcashCard, ZcashDeposit, ZcashFirstPanel, ZcashNextBar, ZcashSecondPanel } from './Zcash';
import { ZEC_CHAIN_ID, ZcashWay, zcashFits, zcashQuote } from './providers/zcash';
import { NextStepBar, SmallerAmount, TwoStepCard, TwoStepPanel, firstRequest, firstRoute } from './TwoStep';
import { twoStepFits, twoStepQuote } from './providers/twostep';
import { NextSwap, SwapRecord, resumePending } from './history';
import { executionBlocker } from './execute/plan';
import { readBalance } from './execute/balance';
import { readStarknetBalance } from './execute/starknet';
import { readTonBalance } from './execute/ton';
import { RankedRoute } from './search';
import { Lang, intlLocale, plural, setLang, tr, useLang, useSavedLang, useT } from './i18n';
import './bestrate.css';

/** swap.cow.fi/#/<chain>/swap/<sell>/<buy>?sellAmount=… → the pair for the CoW Swap tab. */
function cowTrade(url: string) {
  const match = /^https:\/\/swap\.cow\.fi\/#\/(\d+)\/swap\/([^/?]+)\/([^/?]+)(?:\?(.*))?$/.exec(url);
  if (!match) return null;
  const sellAmount = new URLSearchParams(match[4] ?? '').get('sellAmount') ?? undefined;
  return { chainId: Number(match[1]), sell: match[2], buy: match[3], sellAmount };
}

/**
 * Services the app has a tab for open there with the pair filled in: jumper.xyz
 * in the Jumper Exchange tab (with the CoinMan wallet), CoW Swap in its own
 * tab; other sites in the browser.
 */
function openSite(url: string): void {
  const exchange = (window as any).AppExchange;
  if (url.startsWith('https://jumper.xyz/') && typeof exchange?.openJumper === 'function') {
    exchange.openJumper(url);
    return;
  }
  const trade = cowTrade(url);
  if (trade && typeof exchange?.openCowSwap === 'function') {
    exchange.openCowSwap(trade);
    return;
  }
  openExternal(url);
}

/** Chains the wallet connection can send on. */
const WALLET_CHAINS = wagmiConfig.chains.map((c) => c.id as number);
/** Services whose routes get a Swap button (others only link to their site). */
const SIGNABLE: ProviderId[] = ['relay', 'socket', 'across', 'tenet', 'kyberswap', 'velora', 'sushi', 'debridge', 'lifi', 'maya', 'thorchain'];
/** Services whose Starknet routes are signed here, in OneKey (Exchange → Connect wallet → OneKey). */
const STARKNET_SIGNABLE: ProviderId[] = ['avnu', 'fibrous'];
/** Services whose routes from TON are signed here, in OneKey. */
const TON_SIGNABLE: ProviderId[] = ['swapcoffee', 'dedust', 'relay'];
/** …and from Tron. */
const TRON_SIGNABLE: ProviderId[] = ['sunswap'];
/** …and within Algorand. */
const ALGORAND_SIGNABLE: ProviderId[] = ['haystack'];
/** The OneKey network whose address can stand for a chain's typed-in one. */
function oneKeyNetworkOf(chain: BrChain): AccountNetwork | null {
  switch (chain.type) {
    case 'STARKNET':
      return 'starknet';
    case 'SVM':
      return 'solana';
    case 'TVM':
      return 'tron';
    case 'MVM':
      return 'sui';
    case 'TON':
      return 'ton';
    case 'CARDANO':
      return 'cardano';
    case 'APTOS':
      return 'aptos';
    case 'STELLAR':
      return 'stellar';
    case 'COSMOS':
      return 'cosmos';
    case 'ALGORAND':
      return 'algorand';
    case 'UTXO':
      return chain.key === 'btc' ? 'bitcoin' : null;
    default:
      return null;
  }
}
const networkName = accountNetworkName;

/** STRK kept back by "Max" on Starknet for the network fee (a swap costs well under 1 STRK). */
const STRK_FEE_RESERVE = 10n ** 18n;
/** GRAM kept back by "Max": a swap attaches up to about 2 GRAM for gas and gets most of it back. */
const GRAM_FEE_RESERVE = 2_200_000_000n;
/** …and TRX for its swap's bandwidth and energy. */
const TRX_FEE_RESERVE = 5_000_000n;
/** …and ALGO for its group of transactions and a new token. */
const ALGO_FEE_RESERVE = 500_000n;

interface Pick {
  chainId: number;
  token: string;
}

interface BestRateSettings {
  from?: Pick;
  to?: Pick;
  amount?: string;
  slippageBps?: number;
  feeCapPct?: number;
  disabled?: ProviderId[];
  /**
   * Typed-in addresses, keyed by `addressKey`: one per non-EVM family, one per
   * UTXO chain (EVM comes from the wallet). `UTXO` is an older Bitcoin entry.
   */
  addresses?: Partial<Record<string, string>>;
  nearApiKey?: string;
  relayApiKey?: string;
  chainflipKey?: string;
  /** Only routes that hide the deposit-payout link (NEAR Confidential Intents). */
  privateSwap?: boolean;
  /** The shielded address of the way through Zcash. */
  zcashShielded?: string;
  lang?: Lang;
}

const DEFAULT_FROM: Pick = { chainId: 1, token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' };
const DEFAULT_TO: Pick = { chainId: 42161, token: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831' };
/** Networks no wallet here signs for: their coins go to a deposit address. */
const SENT_BY_HAND: ChainType[] = ['UTXO', 'XRPL', 'CARDANO', 'APTOS', 'STELLAR', 'COSMOS'];
/** Exchanges share one address on these and tell deposits apart by a memo or tag. */
const MEMO_NETWORKS: ChainType[] = ['TON', 'XRPL', 'STELLAR', 'COSMOS'];
const SLIPPAGES = [10, 25, 50, 100];
const FEE_CAPS = [0, 0.05, 0.1, FEE_CAP_PCT];
const SEARCH_DELAY_MS = 700;
/** How long a search waits for the price of the source network's coin (its token list may still be loading). */
const NATIVE_PRICE_WAIT_MS = 4_000;
/** The saved pair is looked up again when LI.FI did not answer at the start. */
const RESTORE_TRIES = 3;
const RESTORE_PAUSE_MS = 15_000;
/** Two services in a row take longer than one. */
const TWO_STEP_TIMEOUT_MS = 30_000;
/** Below this an empty list is about the pair, not the size. */
const SMALLER_FROM_USD = 200;

const LANGS: Lang[] = ['ru', 'en'];

const LangSwitch: React.FC = () => {
  const t = useT();
  const lang = useLang();
  return (
    <div className="br-lang" role="group" aria-label={t('Switch language')}>
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          className={lang === code ? 'is-active' : ''}
          aria-pressed={lang === code}
          onClick={() => setLang(code)}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
};

async function resolveToken(pick: Pick): Promise<BrToken | null> {
  const list = await fetchTokens(pick.chainId).catch(() => [] as BrToken[]);
  return list.find((t) => t.address.toLowerCase() === pick.token.toLowerCase()) ?? fetchToken(pick.chainId, pick.token);
}

function parseAmount(text: string, decimals: number): bigint | null {
  const clean = text.trim();
  if (!clean || !/^\d*\.?\d*$/.test(clean) || clean === '.') return null;
  try {
    const value = parseUnits(clean, decimals);
    return value > 0n ? value : null;
  } catch {
    return null;
  }
}

export const BestRateApp: React.FC<ExchangeMountOptions> = ({ initialSettings, onSettingsChange }) => {
  const saved = (initialSettings?.bestRate ?? {}) as BestRateSettings;
  const [settings, setSettings] = useState<BestRateSettings>(saved);
  // `update` is defined further down; the save only runs from an effect, after it exists.
  useSavedLang(saved.lang, (next) => update({ lang: next }));
  const t = useT();
  const lang = useLang();
  const services = (n: number) =>
    lang === 'ru' ? plural(n, 'сервис', 'сервиса', 'сервисов') : n === 1 ? 'service' : 'services';
  const [chains, setChains] = useState<BrChain[]>([]);
  const [fromToken, setFromToken] = useState<BrToken | null>(null);
  const [toToken, setToToken] = useState<BrToken | null>(null);
  const [amountText, setAmountText] = useState(saved.amount ?? '1000');
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [evmAddress, setEvmAddress] = useState<string | undefined>(getWalletStatus().address);
  /** The selected wallet is not connected: quotes and balance for it, no signing. */
  const [viewOnly, setViewOnly] = useState(getWalletStatus().readOnly);
  const [nativePrice, setNativePrice] = useState<{ chainId: number; usd: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [routes, setRoutes] = useState<RouteQuote[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [pending, setPending] = useState(0);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [executing, setExecuting] = useState<RankedRoute | null>(null);
  const [starknetExecuting, setStarknetExecuting] = useState<RankedRoute | null>(null);
  const [tonExecuting, setTonExecuting] = useState<RankedRoute | null>(null);
  const [tronExecuting, setTronExecuting] = useState<RankedRoute | null>(null);
  const [algorandExecuting, setAlgorandExecuting] = useState<RankedRoute | null>(null);
  /** Two swaps in a row (USDT to TON, then the coin there), beside the single routes. */
  const [twoStep, setTwoStep] = useState<{ quote: RouteQuote | null; note: string | null }>({ quote: null, note: null });
  const [twoStepOpen, setTwoStepOpen] = useState<RankedRoute | null>(null);
  /** Private swap: the way through the user's shielded Zcash address. */
  const [zcash, setZcash] = useState<{ way: ZcashWay | null; note: string | null }>({ way: null, note: null });
  const [zcashOpen, setZcashOpen] = useState<ZcashWay | null>(null);
  const [zcashSecond, setZcashSecond] = useState<{ record: SwapRecord; left: bigint } | null>(null);
  const [zcashDeposit, setZcashDeposit] = useState<ZcashDeposit | null>(null);
  const [firstStep, setFirstStep] = useState<{ route: RankedRoute; req: QuoteRequest; next: NextSwap } | null>(null);
  /** With no route for the whole amount: the largest share of it that has one. */
  const [smaller, setSmaller] = useState<{ amount: bigint; route: RankedRoute } | null>(null);
  const [smallerPending, setSmallerPending] = useState(false);
  const [smallerBusy, setSmallerBusy] = useState<string | null>(null);
  /** The OneKey link (Exchange → Connect wallet → OneKey): its Starknet account signs Starknet swaps. */
  const [oneKey, setOneKey] = useState<OneKeyStatus>(oneKeyLink.getStatus());
  const [networkError, setNetworkError] = useState<{ network: AccountNetwork; text: string } | null>(null);
  const oneKeyAccount = oneKey.starknet ?? undefined;
  const oneKeyReady = oneKey.state === 'connected' && !!oneKey.starknet;
  const [depositing, setDepositing] = useState<RankedRoute | null>(null);
  /** The wallet's balance of the input token; null when it cannot be read here. */
  const [balance, setBalance] = useState<bigint | null>(null);
  // Sending to someone else is set per session and never saved: after a
  // restart swaps go back to the user's own address.
  const [receiverBox, setReceiverBox] = useState(false);
  const [receiverText, setReceiverText] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Transfers that were still on their way at the last close are followed
  // again in the background, so their outcome lands in the history.
  const followRef = useRef(new AbortController());
  useEffect(() => {
    const controller = new AbortController();
    followRef.current = controller;
    void resumePending(controller.signal);
    return () => controller.abort();
  }, []);

  /** A swap window closed: fresh quotes after a finished swap; one still on its way is followed from here. */
  const afterSwap = (finished: boolean) => {
    if (finished) setRefreshTick((n) => n + 1);
    else void resumePending(followRef.current.signal);
  };
  /** A deposit said to be sent is followed from here once its window is closed. */
  const closeDeposit = () => {
    setDepositing(null);
    setZcashDeposit(null);
    void resumePending(followRef.current.signal);
  };
  const closeHistory = useCallback(() => {
    setShowHistory(false);
    // What the list was following goes on here.
    window.setTimeout(() => void resumePending(followRef.current.signal), 1_000);
  }, []);

  const update = useCallback(
    (patch: Partial<BestRateSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        onSettingsChange?.({ bestRate: next });
        return next;
      });
    },
    [onSettingsChange]
  );

  useEffect(() => oneKeyLink.subscribe(setOneKey), []);
  /** Exchange → Wallets → Dash Core: the address chosen for DASH. */
  const [dash, setDash] = useState<DashState>(dashWallets.getStatus);
  useEffect(() => dashWallets.subscribe(setDash), []);
  const [myAddresses, setMyAddresses] = useState<SavedState>(savedAddresses.getStatus);
  useEffect(() => savedAddresses.subscribe(setMyAddresses), []);

  useEffect(
    () =>
      subscribeWalletStatus((status) => {
        setEvmAddress(status.address);
        setViewOnly(status.readOnly);
      }),
    []
  );

  const savedChainsRef = useRef<unknown>(initialSettings?.bestRateChains);
  const [chainsFallback, setChainsFallback] = useState(false);
  const [chainsLoading, setChainsLoading] = useState(false);
  /** The saved pair; a token picked in the meantime stays. False when one could not be looked up. */
  const restoreTokens = useCallback(async () => {
    const load = async (pick: Pick, set: React.Dispatch<React.SetStateAction<BrToken | null>>) => {
      const token = await resolveToken(pick).catch(() => null);
      if (token) set((prev) => prev ?? token);
      return !!token;
    };
    const found = await Promise.all([load(saved.from ?? DEFAULT_FROM, setFromToken), load(saved.to ?? DEFAULT_TO, setToToken)]);
    return found.every(Boolean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const loadChains = useCallback(() => {
    setChainsLoading(true);
    fetchChains()
      .then((list) => {
        setChains(list);
        setLoadError(null);
        const fallback = chainsAreFallback();
        setChainsFallback(fallback);
        // Kept in the app's data folder: Best Rate still opens when LI.FI is down.
        if (!fallback && JSON.stringify(list) !== JSON.stringify(savedChainsRef.current)) {
          savedChainsRef.current = list;
          onSettingsChange?.({ bestRateChains: list });
        }
      })
      .catch((err) => setLoadError(tr('Could not load networks: {error}', { error: err?.message ?? err })))
      .finally(() => setChainsLoading(false));
  }, [onSettingsChange]);

  useEffect(() => {
    seedChains(initialSettings?.bestRateChains);
    loadChains();
    let timer = 0;
    let stopped = false;
    const attempt = async (left: number) => {
      if (!(await restoreTokens()) && left > 0 && !stopped) timer = window.setTimeout(() => void attempt(left - 1), RESTORE_PAUSE_MS);
    };
    void attempt(RESTORE_TRIES);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fromChain = chains.find((c) => c.id === fromToken?.chainId);
  const toChain = chains.find((c) => c.id === toToken?.chainId);

  useEffect(() => {
    if (!fromChain) return;
    let cancelled = false;
    void nativePriceOf(fromChain).then((usd) => {
      if (!cancelled && usd > 0) setNativePrice({ chainId: fromChain.id, usd });
    });
    return () => {
      cancelled = true;
    };
  }, [fromChain, refreshTick]);
  // Never another network's price: it would turn a fee of cents into tens of dollars.
  const nativePriceUSD = nativePrice && nativePrice.chainId === fromChain?.id ? nativePrice.usd : 0;

  // A picked token keeps the price it was picked with; renew it from the
  // (10-minute) token list so the "too good to be true" check compares fresh prices.
  useEffect(() => {
    const renew = (token: BrToken | null, set: React.Dispatch<React.SetStateAction<BrToken | null>>) => {
      if (!token) return;
      fetchTokens(token.chainId)
        .then((list) => {
          const fresh = list.find((t) => t.address.toLowerCase() === token.address.toLowerCase());
          if (!fresh || !(fresh.priceUSD > 0)) return;
          set((prev) =>
            prev && prev.chainId === fresh.chainId && prev.address === token.address && prev.priceUSD !== fresh.priceUSD
              ? { ...prev, priceUSD: fresh.priceUSD }
              : prev
          );
        })
        .catch(() => undefined);
    };
    const run = () => {
      renew(fromToken, setFromToken);
      renew(toToken, setToToken);
    };
    run();
    const id = window.setInterval(run, 60_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromToken?.chainId, fromToken?.address, toToken?.chainId, toToken?.address, refreshTick]);

  const amount = fromToken ? parseAmount(amountText, fromToken.decimals) : null;

  useEffect(() => {
    if (!fromChain || !toChain || !fromToken || !toToken) return;
    const sameToken =
      fromChain.id === toChain.id && fromToken.address.toLowerCase() === toToken.address.toLowerCase();
    const sellAmount = amount ? humanAmount(amount, fromToken.decimals) : undefined;
    const cow = sameToken ? null : cowTradeForPair(fromChain, fromToken, toChain, toToken, sellAmount);
    const jumper = sameToken
      ? null
      : jumperPairUrl({
          fromChainId: fromChain.id,
          fromToken: fromToken.address,
          toChainId: toChain.id,
          toToken: toToken.address,
          fromAmount: sellAmount,
        });
    (window as any).AppExchange?.setBestRatePair?.({ cowTrade: cow, jumperUrl: jumper });
  }, [fromChain, toChain, fromToken, toToken, amount]);

  const addresses = settings.addresses ?? {};
  /** The OneKey address for this chain, when OneKey gave one and it is chosen (the default). */
  const oneKeyAddressOf = (chain: BrChain): string | undefined => {
    const network = oneKeyNetworkOf(chain);
    if (!network) return undefined;
    const address = network === 'starknet' ? oneKey.starknet : oneKey.accounts[network];
    return address && oneKey.use[network] !== false ? address : undefined;
  };
  const ownTyped = (chain: BrChain) => {
    const key = addressKey(chain);
    return addresses[key] ?? (key === 'btc' ? addresses.UTXO : undefined) ?? '';
  };
  /** The Dash Core address chosen in the wallet list, for DASH. */
  const dashAddressOf = (chain: BrChain): string | undefined =>
    addressKey(chain) === 'dash' && dash.pick ? dash.pick.address : undefined;
  /** The address chosen under My addresses (Litecoin, Dogecoin, Bitcoin Cash, XRP). */
  const savedOf = (chain: BrChain): string | undefined => (canSave(chain) ? savedAddressOf(myAddresses, chain) : undefined);
  /** An address a connected wallet or My addresses gives for this chain. */
  const walletAddressOf = (chain: BrChain) => oneKeyAddressOf(chain) ?? dashAddressOf(chain) ?? savedOf(chain);
  const walletLabelOf = (chain: BrChain) => {
    const network = oneKeyNetworkOf(chain);
    if (network && oneKeyAddressOf(chain)) return networkName(network);
    if (dashAddressOf(chain)) return 'Dash';
    return savedNetworkOf(addressKey(chain))?.name ?? addressName(chain);
  };
  const typedAddress = (chain: BrChain) => walletAddressOf(chain) ?? ownTyped(chain);
  const addressOf = (chain?: BrChain) =>
    !chain ? undefined : chain.type === 'EVM' ? evmAddress : typedAddress(chain).trim() || undefined;
  const fromAddress = addressOf(fromChain);
  /** Every address of the user on a chain that CoinMan has seen. */
  const knownOn = (chain: BrChain): string[] =>
    [
      chain.type === 'EVM' ? evmAddress : undefined,
      walletAddressOf(chain),
      chain.type === 'EVM' ? undefined : ownTyped(chain),
      ...myAddresses.addresses.filter((a) => a.key === addressKey(chain)).map((a) => a.address),
    ].filter((a): a is string => !!a?.trim());

  useEffect(() => {
    setBalance(null);
    if (!fromChain || !fromToken) return;
    let cancelled = false;
    if (fromChain.type === 'STARKNET') {
      if (!fromAddress || !isAddressFor(fromChain, fromAddress)) return;
      readStarknetBalance(fromToken.address, fromAddress)
        .then((value) => !cancelled && setBalance(value))
        .catch(() => undefined);
    } else if (fromChain.type === 'TON') {
      if (!fromAddress || !isAddressFor(fromChain, fromAddress)) return;
      const controller = new AbortController();
      readTonBalance(isNative(fromChain, fromToken), fromToken.address, fromAddress, controller.signal)
        .then((value) => !cancelled && setBalance(value))
        .catch(() => undefined);
      return () => {
        cancelled = true;
        controller.abort();
      };
    } else if (fromChain.type === 'TVM' || fromChain.type === 'ALGORAND') {
      if (!fromAddress || !isAddressFor(fromChain, fromAddress)) return;
      const controller = new AbortController();
      const read = fromChain.type === 'TVM' ? readTronBalance : readAlgorandBalance;
      read(fromToken.address, fromAddress, controller.signal)
        .then((value) => !cancelled && setBalance(value))
        .catch(() => undefined);
      return () => {
        cancelled = true;
        controller.abort();
      };
    } else if (evmAddress && fromChain.type === 'EVM' && WALLET_CHAINS.includes(fromChain.id)) {
      const token = isNative(fromChain, fromToken) ? null : (fromToken.address as `0x${string}`);
      readBalance(fromChain.id, token, evmAddress as `0x${string}`)
        .then((value) => !cancelled && setBalance(value))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [fromChain, fromToken, evmAddress, fromAddress, refreshTick]);

  // The "another address" box is for a receiver that comes by itself: from a
  // wallet (EVM, OneKey, Dash Core, My addresses) or from the sending side of
  // the same network. Elsewhere the typed-in address field already is the receiver.
  const receiverChoice =
    !!toChain &&
    (toChain.type === 'EVM' || !!walletAddressOf(toChain) || (!!fromChain && addressKey(fromChain) === addressKey(toChain)));
  const customReceiver = receiverBox && receiverChoice;
  // A custom receiver replaces the default one; with the box ticked but the
  // field empty or wrong there is no receiver at all, so nothing can be sent.
  const toAddress = customReceiver ? receiverText.trim() || undefined : addressOf(toChain);
  const receiverInvalid = customReceiver && !!toChain && receiverText.trim() !== '' && !isAddressFor(toChain, receiverText);
  // One address field per non-EVM chain in use (Bitcoin and Dash need their own).
  // Coins sent by hand need none on the sending side: Maya and THORChain refund
  // to the address the deposit came from, NEAR and Chainflip ask for the refund
  // address in the deposit window.
  const sentByHand = !!fromChain && SENT_BY_HAND.includes(fromChain.type);
  const addressChains = [sentByHand ? undefined : fromChain, customReceiver ? undefined : toChain]
    .filter((c): c is BrChain => !!c && c.type !== 'EVM')
    .filter((c, i, list) => list.findIndex((o) => addressKey(o) === addressKey(c)) === i);
  // Quotes run on a stand-in for these; deposits and swaps wait for the real one.
  const missing = addressChains.filter((c) => !isAddressFor(c, typedAddress(c)));
  const missingNames = missing.map(addressName).join(t(' and '));
  // Only a missing receiver holds up a deposit or swap; a sender stand-in only shapes quotes.
  const receiverMissing = !!toChain && missing.some((c) => addressKey(c) === addressKey(toChain));
  // A chain using a wallet's address (OneKey, Dash Core) needs no field: the wallet button shows and switches it.
  const fieldChains = addressChains.filter((c) => !walletAddressOf(c));

  /** The wallet button: the address the sending side (else the receiving side) works with. */
  const shownWallet: ShownWallet | null = (() => {
    for (const chain of [fromChain, toChain]) {
      if (!chain) continue;
      if (chain.type === 'EVM') {
        if (evmAddress) return { address: evmAddress, network: chain.name, viewOnly };
        continue;
      }
      const address = walletAddressOf(chain);
      if (address) return { address, network: walletLabelOf(chain) };
    }
    return evmAddress ? { address: evmAddress, network: 'EVM', viewOnly } : null;
  })();
  const pairNetworks = [fromChain, toChain]
    .map((c) => (c ? oneKeyNetworkOf(c) : null))
    .filter((n): n is AccountNetwork => !!n);
  const pairDash = [fromChain, toChain].some((c) => !!c && addressKey(c) === 'dash');
  const pairSaved = [fromChain, toChain].filter((c): c is BrChain => !!c && canSave(c)).map(addressKey);
  /** The wallet address the coins arrive at, when the wallet button shows another one. */
  const receiverWallet = (() => {
    if (!toChain || customReceiver) return undefined;
    const address = toChain.type === 'EVM' ? evmAddress : walletAddressOf(toChain);
    if (!address || address === shownWallet?.address) return undefined;
    const label =
      toChain.type === 'EVM'
        ? t('to your wallet')
        : oneKeyAddressOf(toChain)
          ? t('to your OneKey {network} address', { network: addressName(toChain) })
          : dashAddressOf(toChain)
            ? t('to your Dash Core address')
            : t('to your saved {network} address', { network: addressName(toChain) });
    return { address, label };
  })();

  setNearApiKey(settings.nearApiKey);
  const request: QuoteRequest | null = useMemo(() => {
    if (!fromChain || !toChain || !fromToken || !toToken || !amount) return null;
    // The same coin on both sides makes sense only privately: to a fresh address through Zcash.
    if (!settings.privateSwap && fromChain.id === toChain.id && fromToken.address.toLowerCase() === toToken.address.toLowerCase()) return null;
    return {
      fromChain,
      toChain,
      fromToken,
      toToken,
      amount,
      fromAddress: fromAddress && isAddressFor(fromChain, fromAddress) ? fromAddress : undefined,
      toAddress: toAddress && isAddressFor(toChain, toAddress) ? toAddress : undefined,
      slippageBps: settings.slippageBps ?? 50,
      fromNativePriceUSD: nativePriceUSD,
      nearApiKey: settings.nearApiKey?.trim() || undefined,
      relayApiKey: settings.relayApiKey?.trim() || undefined,
      chainflipKey: settings.chainflipKey?.trim() || undefined,
      privateSwap: !!settings.privateSwap,
    };
  }, [fromChain, toChain, fromToken, toToken, amount, fromAddress, toAddress, settings.slippageBps, nativePriceUSD, settings.nearApiKey, settings.relayApiKey, settings.chainflipKey, settings.privateSwap]);

  const disabled = useMemo(() => new Set(settings.disabled ?? []), [settings.disabled]);
  const requestKey = request
    ? [
        request.fromChain.id,
        request.fromToken.address,
        request.toChain.id,
        request.toToken.address,
        request.amount.toString(),
        request.fromAddress,
        request.toAddress,
        request.slippageBps,
        request.nearApiKey,
        request.relayApiKey,
        request.privateSwap ? 'private' : '',
        [...disabled].sort().join(','),
        refreshTick,
        // Notes and reasons come back in the language asked for.
        lang,
      ].join('|')
    : '';
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    const asked = requestRef.current;
    setRoutes([]);
    setFailures([]);
    setTwoStep({ quote: null, note: null });
    setZcash({ way: null, note: null });
    setSmaller(null);
    setSmallerPending(false);
    setSmallerBusy(null);
    if (!asked) {
      setPending(0);
      return;
    }
    const controller = new AbortController();
    const enabled = (id: ProviderId) => !disabled.has(id);
    // From the first moment: until the answers are in, "no route" would be untrue.
    setPending(askedProviders(asked, enabled).length);
    const timer = setTimeout(async () => {
      // The request was made before the price of a newly chosen network's coin was known.
      const price = await Promise.race([
        nativePriceOf(asked.fromChain),
        new Promise<number>((resolve) => setTimeout(() => resolve(0), NATIVE_PRICE_WAIT_MS)),
      ]);
      if (controller.signal.aborted) return;
      const req = { ...asked, fromNativePriceUSD: price || asked.fromNativePriceUSD };
      if (twoStepFits(req)) {
        const stop = AbortSignal.any([controller.signal, AbortSignal.timeout(TWO_STEP_TIMEOUT_MS)]);
        twoStepQuote(req, enabled, stop).then(
          (quote) => !controller.signal.aborted && setTwoStep({ quote, note: null }),
          (err) => !controller.signal.aborted && setTwoStep({ quote: null, note: String(err?.message ?? err) })
        );
      }
      if (zcashFits(req) && enabled('near')) {
        const stop = AbortSignal.any([controller.signal, AbortSignal.timeout(TWO_STEP_TIMEOUT_MS)]);
        zcashQuote(req, chains.find((c) => c.id === ZEC_CHAIN_ID), stop).then(
          (way) => !controller.signal.aborted && setZcash({ way, note: null }),
          (err) => !controller.signal.aborted && setZcash({ way: null, note: String(err?.message ?? err) })
        );
      }
      void searchRoutes(req, enabled, controller.signal, (partial, left) => {
        setRoutes(partial.routes);
        setFailures(partial.failures);
        setPending(left);
        if (left === 0) {
          setUpdatedAt(new Date());
          const { ranked } = rankRoutes(partial.routes, req, settings.feeCapPct ?? FEE_CAP_PCT);
          const top = ranked.find((r) => r.badges.includes('recommended'));
          if (!ranked.length && amountUSD(req.amount, req.fromToken) >= SMALLER_FROM_USD) {
            setSmallerPending(true);
            void largestRoute(req, partial.failures, settings.feeCapPct ?? FEE_CAP_PCT, controller.signal)
              .then(({ found, busy }) => {
                if (controller.signal.aborted) return;
                setSmaller(found);
                setSmallerBusy(busy);
              })
              .finally(() => !controller.signal.aborted && setSmallerPending(false));
          }
          diag(
            'info',
            'BESTRATE',
            `${formatAmount(req.amount, req.fromToken.decimals)} ${req.fromToken.symbol} (${req.fromChain.name}) → ` +
              `${req.toToken.symbol} (${req.toChain.name}): ${partial.routes.length} routes, ` +
              `recommended ${top ? `${top.providerName} via ${top.via} net ${top.netUSD.toFixed(2)}$` : 'none'}; ` +
              `no route: ${partial.failures.map((f) => `${f.name} (${f.reason})`).join(', ') || '-'}`
          );
        }
      });
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const feeCap = settings.feeCapPct ?? FEE_CAP_PCT;
  const ranking = useMemo(
    () => (request ? rankRoutes(routes.filter((r) => !disabled.has(r.provider)), request, feeCap) : null),
    [routes, request, feeCap, disabled]
  );
  const bestNet = ranking?.ranked.find((r) => r.badges.includes('best'))?.netUSD;
  // Offered when there is no single route, or when two swaps leave clearly more.
  const twoStepRoute = useMemo(() => {
    if (!twoStep.quote || !request) return null;
    const { ranked } = rankRoutes([twoStep.quote], request, feeCap);
    const route = ranked[0];
    // Without the coin's price the two cannot be compared.
    if (!route || route.suspicious || (bestNet != null && !(request.toToken.priceUSD > 0))) return null;
    return bestNet == null || route.netUSD > bestNet * (1 + CLOSE_PCT / 100) ? { ...route, badges: [] } : null;
  }, [twoStep.quote, request, feeCap, bestNet]);
  // Routes signable in the app first, site-only ones below; each list shows
  // its best two (from different services) until expanded.
  const [expanded, setExpanded] = useState({ here: false, deposit: false, site: false });
  const sections = useMemo(() => {
    if (!ranking || !request) return null;
    const signableHere = (route: RankedRoute) =>
      !route.estimateOnly &&
      ((SIGNABLE.includes(route.provider) && request.fromChain.type === 'EVM' && WALLET_CHAINS.includes(request.fromChain.id)) ||
        (STARKNET_SIGNABLE.includes(route.provider) && request.fromChain.type === 'STARKNET') ||
        (TON_SIGNABLE.includes(route.provider) && request.fromChain.type === 'TON') ||
        (TRON_SIGNABLE.includes(route.provider) && request.fromChain.type === 'TVM') ||
        (ALGORAND_SIGNABLE.includes(route.provider) && request.fromChain.type === 'ALGORAND'));
    // Maya or THORChain from Bitcoin, Dash or Zcash: the user sends to the vault by hand.
    // NEAR Intents and Chainflip: the app gets a one-time deposit address, the user sends to it.
    const depositHere = (route: RankedRoute) => {
      if (route.provider === 'near' || route.provider === 'chainflip') return true;
      const cfg = thorlikeConfig(route.provider);
      return !!cfg && isDepositChain(cfg, request.fromChain);
    };
    return {
      here: ranking.ranked.filter(signableHere),
      deposit: ranking.ranked.filter(depositHere),
      site: ranking.ranked.filter((route) => !signableHere(route) && !depositHere(route)),
    };
  }, [ranking, request]);

  /** A receiver typed for one network must not serve another: some write addresses alike (Sui, Aptos and Starknet; Bitcoin and Litecoin). */
  const dropReceiver = (next?: BrChain) => {
    if (!next || !toChain || addressKey(next) !== addressKey(toChain)) setReceiverText('');
  };

  const choose = (side: 'from' | 'to', chain: BrChain, token: BrToken) => {
    if (side === 'from') setFromToken(token);
    else {
      dropReceiver(chain);
      setToToken(token);
    }
    update({ [side]: { chainId: chain.id, token: token.address } });
    setPicker(null);
  };

  const flip = () => {
    if (!fromToken || !toToken) return;
    dropReceiver(fromChain);
    setFromToken(toToken);
    setToToken(fromToken);
    update({
      from: { chainId: toToken.chainId, token: toToken.address },
      to: { chainId: fromToken.chainId, token: fromToken.address },
    });
  };

  const inputUSD = ranking?.inputUSD ?? 0;

  /** Under an address field: where the address comes from, and the OneKey choice for its network. */
  const oneKeyHint = (chain: BrChain): React.ReactNode => {
    const network = oneKeyNetworkOf(chain);
    if (!network) return null;
    const given = network === 'starknet' ? oneKey.starknet : oneKey.accounts[network];
    const label = networkName(network);
    if (given) {
      return (
        <span className="br-muted">
          <button type="button" className="br-link" onClick={() => oneKeyLink.setUse(network, true)}>
            {t('Use the OneKey address')}
          </button>{' '}
          <span className="br-mono">{shortAddress(given)}</span>
        </span>
      );
    }
    if (!oneKeyReady) {
      return (
        <span className="br-muted">
          <button type="button" className="br-link" onClick={() => (window as any).AppOneKey?.open?.()}>
            {t('Connect OneKey')}
          </button>{' '}
          {t('— it fills in your addresses.')}
        </span>
      );
    }
    if (network === 'starknet') return null;
    return (
      <span className="br-muted">
        <button
          type="button"
          className="br-link"
          disabled={!oneKey.networksReady}
          title={oneKey.networksReady ? undefined : t('Reload the CoinMan tab in OneKey first')}
          onClick={() => {
            (window as any).AppOneKey?.openOneKey?.();
            setNetworkError(null);
            void oneKeyLink.connectNetwork(network).catch((err) => setNetworkError({ network, text: String(err?.message ?? err) }));
          }}
        >
          {t('Get the {network} address from OneKey', { network: label })}
        </button>
        {networkError?.network === network && <span className="br-warn"> {networkError.text}</span>}
      </span>
    );
  };

  /** Why a Starknet route cannot be signed in OneKey right now; null when it can. */
  const starknetBlocker = (req: QuoteRequest): string | null => {
    if (!oneKeyReady || !oneKeyAccount) return t('connect OneKey first: Exchange → Connect wallet → OneKey');
    if (req.fromAddress && !sameAddress(req.fromChain, req.fromAddress, oneKeyAccount)) {
      return t('the Starknet address above is not your OneKey account');
    }
    if (customReceiver) return t('a swap within {chain} is paid to the same account', { chain: req.toChain.name });
    if (balance != null && balance < req.amount) return t('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol });
    return null;
  };
  /** Why a route from TON cannot be signed in OneKey right now; null when it can. */
  const tonBlocker = (req: QuoteRequest): string | null => {
    if (!oneKeyReady) return t('connect OneKey first: Exchange → Connect wallet → OneKey');
    if (!oneKey.tonReady) return t('reload the CoinMan tab in OneKey first: signing TON needs its new version');
    const account = oneKey.accounts.ton;
    if (!account) return t('get the TON address from OneKey first (the link under the address field)');
    if (!req.fromAddress || !sameAddress(req.fromChain, req.fromAddress, account)) {
      return t('the TON address above is not your OneKey account');
    }
    if (!req.toAddress) return t('enter the {chain} receiver address', { chain: req.toChain.name });
    if (req.fromChain.id === req.toChain.id && !sameAddress(req.toChain, req.toAddress, account)) {
      return t('a swap within {chain} is paid to the same account', { chain: req.toChain.name });
    }
    if (balance != null && balance < req.amount) return t('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol });
    return null;
  };
  /** Why a swap within Tron cannot be signed in OneKey right now; null when it can. */
  const tronBlocker = (req: QuoteRequest): string | null => {
    if (!oneKeyReady) return t('connect OneKey first: Exchange → Connect wallet → OneKey');
    if (!oneKey.tronReady) return t('reload the CoinMan tab in OneKey first: signing Tron needs its new version');
    const account = oneKey.accounts.tron;
    if (!account) return t('get the Tron address from OneKey first (the link under the address field)');
    if (req.fromAddress !== account) return t('the Tron address above is not your OneKey account');
    if (!req.toAddress) return t('enter the {chain} receiver address', { chain: req.toChain.name });
    if (req.toAddress !== account) return t('a swap within {chain} is paid to the same account', { chain: req.toChain.name });
    if (balance != null && balance < req.amount) return t('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol });
    return null;
  };
  /** Why a swap within Algorand cannot be signed in OneKey right now; null when it can. */
  const algorandBlocker = (req: QuoteRequest): string | null => {
    if (!oneKeyReady) return t('connect OneKey first: Exchange → Connect wallet → OneKey');
    if (!oneKey.algorandReady) return t('reload the CoinMan tab in OneKey first: signing Algorand needs its new version');
    const account = oneKey.accounts.algorand;
    if (!account) return t('get the Algorand address from OneKey first (the link under the address field)');
    if (req.fromAddress !== account) return t('the Algorand address above is not your OneKey account');
    if (!req.toAddress) return t('enter the {chain} receiver address', { chain: req.toChain.name });
    if (req.toAddress !== account) return t('a swap within {chain} is paid to the same account', { chain: req.toChain.name });
    if (balance != null && balance < req.amount) return t('not enough {symbol} in the wallet', { symbol: req.fromToken.symbol });
    return null;
  };
  const memoHint = (chain: BrChain): React.ReactNode =>
    MEMO_NETWORKS.includes(chain.type) ? (
      <span className="br-warn">
        {t('Not for exchange deposits: on {chain} they need a memo or tag, and a swap cannot add one. Use a wallet of your own.', {
          chain: chain.name,
        })}
      </span>
    ) : null;

  /** Why the first of two swaps cannot be signed now: it needs the EVM wallet, the second one OneKey. */
  const twoStepBlocker = (route: RankedRoute, req: QuoteRequest): string | null => {
    if (!oneKeyReady) return t('connect OneKey first: Exchange → Connect wallet → OneKey');
    if (!oneKey.tonReady) return t('reload the CoinMan tab in OneKey first: signing TON needs its new version');
    if (!oneKey.accounts.ton) return t('get the TON address from OneKey first (the link under the address field)');
    if (!req.toAddress || !sameAddress(req.toChain, req.toAddress, oneKey.accounts.ton)) {
      return t('the second step pays your OneKey TON account: choose it as the receiver');
    }
    if (viewOnly) return t('This wallet is view only — reconnect it (Exchange → Wallet Connect) to swap');
    return executionBlocker(firstRoute(route), firstRequest(req, route), WALLET_CHAINS, balance);
  };

  /** Fills the form with the second step: USDT on TON for the coin wanted at the start. */
  const startSecond = async (record: SwapRecord, amount: bigint) => {
    const [from, to] = await Promise.all([
      resolveToken({ chainId: record.to.chainId, token: record.to.address }),
      resolveToken({ chainId: record.to.chainId, token: record.next!.token }),
    ]).catch(() => [null, null]);
    if (!from || !to) return;
    const text = formatUnits(amount, from.decimals);
    setReceiverBox(false);
    setReceiverText('');
    setFromToken(from);
    setToToken(to);
    setAmountText(text);
    update({ from: { chainId: from.chainId, token: from.address }, to: { chainId: to.chainId, token: to.address }, amount: text });
  };

  // "Max" on STRK and GRAM keeps a little back for the network fee.
  const maxAmount =
    balance == null || !fromChain || !fromToken
      ? null
      : !isNative(fromChain, fromToken)
        ? balance
        : fromChain.type === 'STARKNET' && balance > STRK_FEE_RESERVE
          ? balance - STRK_FEE_RESERVE
          : fromChain.type === 'TON' && balance > GRAM_FEE_RESERVE
            ? balance - GRAM_FEE_RESERVE
            : fromChain.type === 'TVM' && balance > TRX_FEE_RESERVE
              ? balance - TRX_FEE_RESERVE
              : fromChain.type === 'ALGORAND' && balance > ALGO_FEE_RESERVE
                ? balance - ALGO_FEE_RESERVE
                : null;

  const twoStepCard = (route: RankedRoute, req: QuoteRequest) => (
    <TwoStepCard route={route} req={req} blocker={twoStepBlocker(route, req)} onStart={() => setTwoStepOpen(route)} />
  );

  return (
    <div className="br-root">
      <div className="br-layout">
        <section className="br-card br-form">
          <div className="br-form__head">
            <h2>{t('Best rate')}</h2>
            <LangSwitch />
            <button
              type="button"
              className="br-icon-btn"
              aria-label={t('Settings')}
              title={t('Settings')}
              onClick={() => setShowSettings(!showSettings)}
            >
              ⚙
            </button>
          </div>
          {/* Its own line: the network and address need the room. A click lists
              the Wallet Connect wallets, OneKey network addresses, Dash Core and My addresses. */}
          <div className="br-form__wallet">
            <WalletMenu
              shown={shownWallet}
              oneKey={oneKey}
              pairNetworks={pairNetworks}
              dash={dash}
              pairDash={pairDash}
              saved={myAddresses}
              pairSaved={pairSaved}
            />
          </div>
          <p className="br-muted br-form__lead">
            {t(
              'Compares {count} services side by side. Swap signs the route from your wallet after checking the contract and simulating it; the site button opens the service itself.',
              { count: PROVIDERS.length }
            )}
          </p>

          {showSettings && (
            <div className="br-settings">
              <label>
                {t('Slippage')}
                <span className="br-seg">
                  {SLIPPAGES.map((bps) => (
                    <button
                      key={bps}
                      type="button"
                      className={(settings.slippageBps ?? 50) === bps ? 'is-active' : ''}
                      onClick={() => update({ slippageBps: bps })}
                    >
                      {bps / 100}%
                    </button>
                  ))}
                </span>
              </label>
              <label>
                {t('Max service fee')}
                <span className="br-seg">
                  {FEE_CAPS.map((cap) => (
                    <button
                      key={cap}
                      type="button"
                      className={feeCap === cap ? 'is-active' : ''}
                      onClick={() => update({ feeCapPct: cap })}
                    >
                      {cap}%
                    </button>
                  ))}
                </span>
              </label>
              <div className="br-settings__providers">
                {PROVIDERS.map((p) => (
                  <label key={p.id} className="br-check">
                    <input
                      type="checkbox"
                      checked={!disabled.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(disabled);
                        if (e.target.checked) next.delete(p.id);
                        else next.add(p.id);
                        update({ disabled: [...next] });
                      }}
                    />
                    <span>
                      <strong>{p.name}</strong> <span className="br-muted">{t(PROVIDER_FEES[p.id])}</span>
                    </span>
                  </label>
                ))}
              </div>
              <label className="br-settings__key">
                {t('NEAR Intents API key')}
                <input
                  className="br-input"
                  type="password"
                  placeholder={t('From partners.near-intents.org — lowers its fee')}
                  value={settings.nearApiKey ?? ''}
                  onChange={(e) => update({ nearApiKey: e.target.value })}
                />
              </label>
              <label className="br-settings__key">
                {t('Relay API key')}
                <input
                  className="br-input"
                  type="password"
                  placeholder={t('Built in, shared by all users; your own from dashboard.relay.link has its own limit')}
                  value={settings.relayApiKey ?? ''}
                  onChange={(e) => update({ relayApiKey: e.target.value })}
                />
              </label>
              <label className="br-settings__key">
                {t('Chainflip broker API key')}
                <input
                  className="br-input"
                  type="password"
                  placeholder={t('Built in; put your own from chainflip-broker.io to use it instead')}
                  value={settings.chainflipKey ?? ''}
                  onChange={(e) => update({ chainflipKey: e.target.value })}
                />
              </label>
            </div>
          )}

          <div className="br-side">
            <span className="br-side__label">{t('You send')}</span>
            <button type="button" className="br-pick" onClick={() => setPicker('from')} disabled={!chains.length}>
              {fromToken && fromChain ? (
                <>
                  <Logo src={fromToken.logo} alt={fromToken.symbol} />
                  <span>
                    <strong>{fromToken.symbol}</strong>
                    <span className="br-muted"> {t('on {chain}', { chain: fromChain.name })}</span>
                  </span>
                </>
              ) : (
                <span className="br-muted">{t('Loading…')}</span>
              )}
            </button>
            <input
              className="br-input br-amount"
              inputMode="decimal"
              value={amountText}
              placeholder="0.0"
              onChange={(e) => {
                const text = e.target.value.replace(',', '.');
                if (/^\d*\.?\d*$/.test(text)) {
                  setAmountText(text);
                  update({ amount: text });
                }
              }}
            />
            <span className="br-side__row">
              <span className="br-muted">{inputUSD ? formatUSD(inputUSD) : ''}</span>
              {balance != null && fromToken && (
                <span className={amount && balance < amount ? 'br-warn' : 'br-muted'}>
                  {t('Balance')} {formatAmount(balance, fromToken.decimals)} {fromToken.symbol}
                  {maxAmount != null && maxAmount > 0n && (
                    <button
                      type="button"
                      className="br-link br-max"
                      title={maxAmount < balance ? t('Keeps {amount} {symbol} for the network fee', { amount: formatAmount(balance - maxAmount, fromToken.decimals), symbol: fromToken.symbol }) : undefined}
                      onClick={() => {
                        const text = formatUnits(maxAmount, fromToken.decimals);
                        setAmountText(text);
                        update({ amount: text });
                      }}
                    >
                      {t('Max')}
                    </button>
                  )}
                </span>
              )}
            </span>
            {fromToken && fromToken.status !== 'verified' && (
              <span className="br-warn">
                {t('This token is {status} — check the address.', { status: t(fromToken.status) })}
              </span>
            )}
          </div>

          <button type="button" className="br-flip" aria-label={t('Swap direction')} onClick={flip}>
            ⇅
          </button>

          <div className="br-side">
            <span className="br-side__label">{t('You receive')}</span>
            <button type="button" className="br-pick" onClick={() => setPicker('to')} disabled={!chains.length}>
              {toToken && toChain ? (
                <>
                  <Logo src={toToken.logo} alt={toToken.symbol} />
                  <span>
                    <strong>{toToken.symbol}</strong>
                    <span className="br-muted"> {t('on {chain}', { chain: toChain.name })}</span>
                  </span>
                </>
              ) : (
                <span className="br-muted">{t('Loading…')}</span>
              )}
            </button>
            {toToken && toToken.status !== 'verified' && (
              <span className="br-warn">
                {t('This token is {status} — check the address.', { status: t(toToken.status) })}
              </span>
            )}
            {receiverWallet && (
              <span className="br-muted br-receiver-line">
                <span className="br-receiver-line__label">{receiverWallet.label}:</span>
                <span className="br-receiver-line__addr br-mono" title={receiverWallet.address}>
                  <span className="br-wallet__addr-head">{receiverWallet.address.slice(0, -8)}</span>
                  <span className="br-wallet__addr-tail">{receiverWallet.address.slice(-8)}</span>
                </span>
              </span>
            )}
            {receiverChoice && (
              <label className="br-check br-receiver-toggle">
                <input
                  type="checkbox"
                  checked={customReceiver}
                  onChange={(e) => {
                    setReceiverBox(e.target.checked);
                    if (!e.target.checked) setReceiverText('');
                  }}
                />
                <span>{t('Send to another address')}</span>
              </label>
            )}
            {customReceiver && toChain && (
              <label className="br-address">
                <span className="br-side__label">{t('Receiver on {chain}', { chain: toChain.name })}</span>
                <input
                  className={`br-input br-mono${receiverInvalid ? ' is-invalid' : ''}`}
                  placeholder={t('{name} address of the receiver', { name: addressName(toChain) })}
                  spellCheck={false}
                  autoComplete="off"
                  value={receiverText}
                  onChange={(e) => setReceiverText(e.target.value)}
                />
                {receiverInvalid && (
                  <span className="br-warn">
                    {t(
                      toChain.type === 'EVM'
                        ? 'Not a valid {name} address (or a checksum typo).'
                        : 'Not a valid {name} address.',
                      { name: addressName(toChain) }
                    )}
                  </span>
                )}
                <span className="br-muted">{t('Funds sent to a wrong address cannot be recovered.')}</span>
                {memoHint(toChain)}
                {!!sections?.site.length && (
                  <span className="br-muted">{t("On a service's own site, enter this receiver there too.")}</span>
                )}
              </label>
            )}
          </div>

          {fieldChains.length > 0 && (
          <div className="br-addresses">
            {fieldChains.map((chain) => {
              const key = addressKey(chain);
              const value = typedAddress(chain);
              const invalid = value.trim() !== '' && !isAddressFor(chain, value);
              const name = addressName(chain);
              return (
                <label key={key} className="br-address">
                  <span className="br-side__label">{t('{name} address', { name })}</span>
                  <input
                    className={`br-input${invalid ? ' is-invalid' : ''}`}
                    placeholder={t('Your {name} address — for quotes, payouts and refunds', { name })}
                    value={value}
                    onChange={(e) => {
                      update({ addresses: { ...addresses, [key]: e.target.value } });
                    }}
                  />
                  {invalid && <span className="br-warn">{t('Not a valid {name} address.', { name })}</span>}
                  {oneKeyHint(chain)}
                  {addressKey(chain) === 'dash' && dash.configured && (
                    <span className="br-muted">{t('Or pick an address of your Dash Core wallet: the wallet button above.')}</span>
                  )}
                  {chain.id === toChain?.id && chain.id !== fromChain?.id && memoHint(chain)}
                  {canSave(chain) &&
                    (value.trim() && !invalid ? (
                      <span className="br-muted">
                        <button type="button" className="br-link" onClick={() => savedAddresses.add(key, value)}>
                          {t('Save to My addresses')}
                        </button>{' '}
                        {t('— then pick it under the wallet button above.')}
                      </span>
                    ) : (
                      <span className="br-muted">{t('Or keep your {name} addresses under the wallet button above (My addresses).', { name })}</span>
                    ))}
                </label>
              );
            })}
          </div>
          )}

          <div className="br-private">
            <label className="br-check">
              <input
                type="checkbox"
                checked={!!settings.privateSwap}
                onChange={(e) => update({ privateSwap: e.target.checked })}
              />
              <span>
                <strong>{t('Private swap')}</strong>{' '}
                <span className="br-muted">{t('only routes that hide which deposit paid for which payout')}</span>
              </span>
            </label>
            {settings.privateSwap && (
              <div className="br-private__notes">
                <span className="br-muted">
                  {t(
                    'Through Zcash, no key needed: your coins become ZEC on your own shielded address, then, a day or more later, the wanted coin on a fresh address. The same coin can be on both sides.'
                  )}
                </span>
                <span className="br-muted">
                  {t(
                    'NEAR Confidential Intents: solvers settle inside NEAR, so on-chain nobody can tie your deposit to your payout. Your deposit, the payout, its amount and the receiver stay public — use a fresh receiver address.'
                  )}
                </span>
                {!settings.nearApiKey?.trim() && (
                  <span className="br-warn">
                    {t('Private quotes need a NEAR Intents API key (free): get it at')}{' '}
                    <button type="button" className="br-link" onClick={() => openSite('https://partners.near-intents.org/')}>
                      partners.near-intents.org ↗
                    </button>{' '}
                    {t('and paste it in the settings (gear) → NEAR Intents API key.')}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="br-sites">
            <span className="br-side__label">{t('Also check on their own sites')}</span>
            {request &&
              otherSites(request).map((site) => (
                <button key={site.name} type="button" className="br-link" onClick={() => openSite(site.url)}>
                  {site.name} ↗ <span className="br-muted">{t(site.note)}</span>
                </button>
              ))}
          </div>
        </section>

        <section className="br-card br-results">
          <div className="br-results__head">
            <h3>{t('Routes')}</h3>
            <span className="br-muted">
              {pending > 0
                ? t('Asking {count} more {services}…', { count: pending, services: services(pending) })
                : updatedAt
                  ? t('Updated {time}', { time: updatedAt.toLocaleTimeString(intlLocale()) })
                  : ''}
            </span>
            <button type="button" className="br-btn br-btn--ghost" onClick={() => setShowHistory(true)}>
              {t('History')}
            </button>
            <button
              type="button"
              className="br-btn br-btn--ghost"
              disabled={!request || pending > 0}
              onClick={() => setRefreshTick((n) => n + 1)}
            >
              {t('Refresh')}
            </button>
          </div>

          <NextStepBar onSwap={(record, amount) => void startSecond(record, amount)} />
          <ZcashNextBar onSwap={(record, left) => setZcashSecond({ record, left })} />

          {(loadError || chainsFallback) && (
            <div className="br-warn">
              {loadError ?? t('LI.FI is not answering: networks are from the last successful load.')}{' '}
              <button type="button" className="br-btn br-btn--ghost" disabled={chainsLoading} onClick={() => { loadChains(); void restoreTokens(); }}>
                {chainsLoading ? t('Loading…') : t('Retry')}
              </button>
            </div>
          )}
          {!request && !loadError && <div className="br-muted br-pad">{t('Enter an amount to compare routes.')}</div>}
          {request && !ranking?.ranked.length && pending > 0 && <div className="br-muted br-pad">{t('Searching…')}</div>}
          {request && !ranking?.ranked.length && pending === 0 && updatedAt && !zcash.way && (
            <div className="br-muted br-pad">
              {missingNames
                ? t('No route yet — enter your {name} address; some services need it to quote.', { name: missingNames })
                : ranking?.overCap.length
                  ? t('No route under your fee limit.')
                  : twoStepRoute || smaller || smallerPending
                    ? t('No service does this swap in one go at this amount.')
                    : t('No service has a route for this pair and amount now.')}
              {smallerPending && ` ${t('Looking for the largest amount that has one…')}`}
              {smallerBusy &&
                ` ${t('{service} may take a smaller amount, but it limits requests now: press Refresh in a minute.', { service: smallerBusy })}`}
            </div>
          )}
          {smaller && request && toToken && !ranking?.ranked.length && !zcash.way && (
            <SmallerAmount
              amount={smaller.amount}
              route={smaller.route}
              from={request.fromToken}
              to={toToken}
              onUse={() => {
                const text = formatUnits(smaller.amount, request.fromToken.decimals);
                setAmountText(text);
                update({ amount: text });
              }}
            />
          )}
          {twoStepRoute && request && !ranking?.ranked.length && twoStepCard(twoStepRoute, request)}
          {zcash.way && request && <ZcashCard way={zcash.way} req={request} onStart={() => setZcashOpen(zcash.way)} />}
          {zcash.note && <div className="br-muted br-pad">{t('Private through Zcash')}: {t(zcash.note)}</div>}
          {request && missingNames && !!ranking?.ranked.length && (
            <div className="br-muted br-pad">
              {t(
                receiverMissing
                  ? 'Quoted for a placeholder {name} address — enter yours to deposit or swap.'
                  : 'Quoted for a placeholder {name} address.',
                { name: missingNames }
              )}
            </div>
          )}

          {sections && toToken && request && ranking!.ranked.length > 0 && (
            <>
              <RouteSection
                title={t('Swap here')}
                hint={t('signed from your wallet after the contract check and simulation')}
                empty={t('None of these services can be signed here for this pair.')}
                routes={sections.here}
                expanded={expanded.here}
                onToggle={() => setExpanded((prev) => ({ ...prev, here: !prev.here }))}
                renderCard={(route) => (
                  <RouteCard
                    key={route.id}
                    route={route}
                    fromToken={request.fromToken}
                    fromAmount={request.amount}
                    toToken={toToken}
                    inputUSD={inputUSD}
                    bestNetUSD={bestNet}
                    onOpenSite={openSite}
                    swapBlocker={
                      request.fromChain.type === 'STARKNET'
                        ? starknetBlocker(request)
                        : request.fromChain.type === 'TON'
                          ? tonBlocker(request)
                          : request.fromChain.type === 'TVM'
                            ? tronBlocker(request)
                            : request.fromChain.type === 'ALGORAND'
                              ? algorandBlocker(request)
                          : viewOnly
                            ? t('This wallet is view only — reconnect it (Exchange → Wallet Connect) to swap')
                            : executionBlocker(route, request, WALLET_CHAINS, balance)
                    }
                    onSwap={() =>
                      request.fromChain.type === 'STARKNET'
                        ? setStarknetExecuting(route)
                        : request.fromChain.type === 'TON'
                          ? setTonExecuting(route)
                          : request.fromChain.type === 'TVM'
                            ? setTronExecuting(route)
                            : request.fromChain.type === 'ALGORAND'
                              ? setAlgorandExecuting(route)
                          : setExecuting(route)
                    }
                  />
                )}
              />
              {sections.deposit.length > 0 && (
                <RouteSection
                  title={t('Send from your own wallet')}
                  hint={
                    !sections.deposit.some((route) => thorlikeConfig(route.provider))
                      ? t('no wallet connection: send to the deposit address shown, from any wallet')
                      : sections.deposit.every((route) => thorlikeConfig(route.provider))
                        ? t("no wallet connection: send to the network's vault with the memo shown")
                        : t('no wallet connection: send to the address shown, with the memo when there is one')
                  }
                  empty=""
                  routes={sections.deposit}
                  expanded={expanded.deposit}
                  onToggle={() => setExpanded((prev) => ({ ...prev, deposit: !prev.deposit }))}
                  renderCard={(route) => (
                    <RouteCard
                      key={route.id}
                      route={route}
                      fromToken={request.fromToken}
                      fromAmount={request.amount}
                      toToken={toToken}
                      inputUSD={inputUSD}
                      bestNetUSD={bestNet}
                      onOpenSite={openSite}
                      depositBlocker={
                        request.toAddress ? null : t('enter the {chain} receiver address', { chain: request.toChain.name })
                      }
                      onDeposit={() => setDepositing(route)}
                    />
                  )}
                />
              )}
              <RouteSection
                title={t("On the service's site")}
                hint={t('opens the service with the pair filled in — in its tab here or on its own site')}
                empty={t("Nothing extra on the services' own sites.")}
                routes={sections.site}
                expanded={expanded.site}
                onToggle={() => setExpanded((prev) => ({ ...prev, site: !prev.site }))}
                renderCard={(route) => (
                  <RouteCard
                    key={route.id}
                    route={route}
                    fromToken={request.fromToken}
                    fromAmount={request.amount}
                    toToken={toToken}
                    inputUSD={inputUSD}
                    bestNetUSD={bestNet}
                    onOpenSite={openSite}
                  />
                )}
              />
            </>
          )}

          {twoStepRoute && request && !!ranking?.ranked.length && twoStepCard(twoStepRoute, request)}

          {ranking && ranking.overCap.length > 0 && (
            <details className="br-more">
              <summary>{t('Over your {cap}% fee limit ({count})', { cap: feeCap, count: ranking.overCap.length })}</summary>
              {ranking.overCap.map((route) => (
                <div key={route.id} className="br-muted">
                  {t('{provider} via {via}: {amount} {symbol}, fee {fee}%', {
                    provider: route.providerName,
                    via: route.via,
                    amount: formatAmount(route.toAmount, toToken!.decimals),
                    symbol: toToken!.symbol,
                    fee: route.serviceFeePct?.toFixed(2) ?? '?',
                  })}
                </div>
              ))}
            </details>
          )}

          {failures.length > 0 && (
            <details className="br-more">
              <summary>
                {t('No route from {count} {services}', { count: failures.length, services: services(failures.length) })}
              </summary>
              {failures.map((f) => (
                <div key={f.provider} className="br-muted">
                  {f.name}: {t(f.reason)}
                </div>
              ))}
              {twoStep.note && (
                <div className="br-muted">
                  {t('In two steps')}: {t(twoStep.note)}
                </div>
              )}
            </details>
          )}

          <p className="br-muted br-footnote">
            {t(
              'Net = amount received minus gas and fees paid on top. When routes are within {pct}% of each other, the more reliable service is recommended. Quotes move every few seconds.',
              { pct: CLOSE_PCT }
            )}
          </p>
        </section>
      </div>

      {showHistory && <HistoryPanel onClose={closeHistory} />}

      {depositing &&
        request &&
        (depositing.provider === 'near' || depositing.provider === 'chainflip' ? (
          <OneTimeDepositPanel route={depositing} req={request} refundGuess={fromAddress} onClose={closeDeposit} />
        ) : (
          <DepositPanel route={depositing} req={request} onClose={closeDeposit} />
        ))}

      {zcashOpen && request && (
        <ZcashFirstPanel
          way={zcashOpen}
          req={request}
          saved={settings.zcashShielded ?? ''}
          refund={fromAddress}
          onSave={(address) => update({ zcashShielded: address })}
          onStart={(deposit) => {
            setZcashOpen(null);
            setZcashDeposit(deposit);
          }}
          onClose={() => setZcashOpen(null)}
        />
      )}
      {zcashSecond && (
        <ZcashSecondPanel
          record={zcashSecond.record}
          left={zcashSecond.left}
          chains={chains}
          slippageBps={settings.slippageBps ?? 50}
          resolveToken={resolveToken}
          knownOn={knownOn}
          onStart={(deposit) => {
            setZcashSecond(null);
            setZcashDeposit(deposit);
          }}
          onClose={() => setZcashSecond(null)}
        />
      )}
      {zcashDeposit && (
        <OneTimeDepositPanel
          route={zcashDeposit.route}
          req={zcashDeposit.req}
          refundGuess={zcashDeposit.refund}
          next={zcashDeposit.next}
          stepOf={zcashDeposit.stepOf}
          title={zcashDeposit.title}
          notice={zcashDeposit.notice}
          onClose={closeDeposit}
        />
      )}

      {executing && request && (
        <ExecutePanel
          route={executing}
          req={request}
          onClose={(finished) => {
            setExecuting(null);
            afterSwap(finished);
          }}
        />
      )}

      {twoStepOpen && request && oneKey.accounts.ton && (
        <TwoStepPanel
          route={twoStepOpen}
          req={request}
          account={oneKey.accounts.ton}
          onClose={() => setTwoStepOpen(null)}
          onStart={(route, req, next) => {
            setTwoStepOpen(null);
            setFirstStep({ route, req, next });
          }}
        />
      )}

      {firstStep && (
        <ExecutePanel
          route={firstStep.route}
          req={firstStep.req}
          next={firstStep.next}
          onClose={(finished) => {
            setFirstStep(null);
            // Closed on the way: go on following it, the second step opens on arrival.
            if (!finished) void resumePending(followRef.current.signal);
          }}
        />
      )}

      {starknetExecuting && request && (
        <StarknetPanel
          route={starknetExecuting}
          req={request}
          onClose={(finished) => {
            setStarknetExecuting(null);
            afterSwap(finished);
          }}
        />
      )}

      {algorandExecuting && request && (
        <AlgorandPanel
          route={algorandExecuting}
          req={request}
          onClose={(finished) => {
            setAlgorandExecuting(null);
            afterSwap(finished);
          }}
        />
      )}

      {tronExecuting && request && (
        <TronPanel
          route={tronExecuting}
          req={request}
          onClose={(finished) => {
            setTronExecuting(null);
            afterSwap(finished);
          }}
        />
      )}

      {tonExecuting && request && (
        <TonPanel
          route={tonExecuting}
          req={request}
          onClose={(finished) => {
            setTonExecuting(null);
            afterSwap(finished);
          }}
        />
      )}

      {picker && chains.length > 0 && (
        <TokenSelect
          title={picker === 'from' ? t('You send') : t('You receive')}
          chains={chains}
          chainId={(picker === 'from' ? fromToken?.chainId : toToken?.chainId) ?? 1}
          onSelect={(chain, token) => choose(picker, chain, token)}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
};
