import { useEffect, useRef, useState } from 'react';
import { listWallets, selectWallet, subscribeWalletStatus, WalletInfo } from '../../wallet/wallet';
import { oneKeyLink } from '../../wallet/onekey';
import { dashWallets, DashState } from '../../wallet/dash';
import { SAVED_NETWORKS, savedAddresses, savedNetworkOf, SavedState } from './saved';
import type { AccountNetwork, OneKeyStatus } from '../../onekey/coinman';
import { ONEKEY_NETWORKS } from '../../onekey/protocol';
import { shortAddress } from './format';
import { useT } from './i18n';

/** What the wallet button shows: the address the pair works with. */
export interface ShownWallet {
  address: string;
  /** The network the address is for: Ethereum, Starknet, Solana, Litecoin… */
  network?: string;
  viewOnly?: boolean;
}

interface Props {
  shown: ShownWallet | null;
  oneKey: OneKeyStatus;
  /** OneKey networks of the chosen pair, marked in the list. */
  pairNetworks: AccountNetwork[];
  /** Exchange → Wallets → Dash Core. */
  dash: DashState;
  /** The pair has DASH on one side. */
  pairDash: boolean;
  /** My addresses: Litecoin, Dogecoin, Bitcoin Cash, XRP. */
  saved: SavedState;
  /** Networks of the chosen pair that My addresses covers (address keys). */
  pairSaved: string[];
}

/** Dash Core addresses shown at most; the ones with coins come first. */
const DASH_ROWS = 25;

export const accountNetworkName = (network: AccountNetwork) =>
  network === 'starknet' ? 'Starknet' : ONEKEY_NETWORKS.find((n) => n.id === network)?.name ?? network;

const symbolOf = (network: AccountNetwork) =>
  network === 'starknet' ? 'STRK' : ONEKEY_NETWORKS.find((n) => n.id === network)?.symbol ?? '';

/**
 * The wallet button of Best Rate with its list: the Wallet Connect (EVM)
 * wallets and the OneKey address of every network. A click on a wallet makes
 * it the active one; a click on a OneKey network uses its address (or stops).
 */
export function WalletMenu({ shown, oneKey, pairNetworks, dash, pairDash, saved, pairSaved }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [wallets, setWallets] = useState<WalletInfo[]>(() => listWallets());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [formKey, setFormKey] = useState('ltc');
  const [formAddress, setFormAddress] = useState('');
  const [formLabel, setFormLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => subscribeWalletStatus(() => setWallets(listWallets())), []);

  useEffect(() => {
    if (!open) return;
    setWallets(listWallets());
    setError(null);
    setAdding(false);
    if (oneKey.state === 'connected') void oneKeyLink.refreshNetworks().catch(() => undefined);
    if (dash.configured) void dashWallets.refresh().catch(() => undefined);
    const outside = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const connected = oneKey.state === 'connected';
  const known = !!oneKey.starknet;
  // Networks OneKey offers, plus any with an address from before.
  const networks: AccountNetwork[] = [
    'starknet',
    ...ONEKEY_NETWORKS.map((n) => n.id).filter((id) => !oneKey.available || oneKey.available.includes(id) || oneKey.accounts[id]),
  ];

  const pickWallet = (wallet: WalletInfo) => {
    if (wallet.selected) return setOpen(false);
    setBusy(wallet.id);
    selectWallet(wallet.id)
      .then(() => setOpen(false))
      .catch((err) => setError(String(err?.message ?? err)))
      .finally(() => setBusy(null));
  };

  const pickNetwork = (network: AccountNetwork) => {
    const address = network === 'starknet' ? oneKey.starknet : oneKey.accounts[network];
    if (address) {
      oneKeyLink.setUse(network, oneKey.use[network] === false);
      return;
    }
    setBusy(network);
    setError(null);
    (window as any).AppOneKey?.openOneKey?.();
    oneKeyLink
      .connectNetwork(network as Exclude<AccountNetwork, 'starknet'>)
      .catch((err) => setError(String(err?.message ?? err)))
      .finally(() => setBusy(null));
  };

  const openForm = () => {
    setFormKey(pairSaved[0] ?? 'ltc');
    setFormAddress('');
    setFormLabel('');
    setFormError(null);
    setAdding(true);
  };

  const saveForm = () => {
    const problem = savedAddresses.add(formKey, formAddress, formLabel);
    if (problem) return setFormError(t(problem, { name: savedNetworkOf(formKey)?.name ?? '' }));
    setAdding(false);
  };

  const pickSaved = (key: string, address: string, on: boolean) => savedAddresses.setUse(key, on ? null : address);

  // Grouped by network, in the order of SAVED_NETWORKS.
  const savedRows = SAVED_NETWORKS.flatMap((n) => saved.addresses.filter((a) => a.key === n.key));

  return (
    <div className="br-wallet-menu" ref={root}>
      <button
        type="button"
        className={`br-wallet${shown ? (shown.viewOnly ? ' is-view' : '') : ' is-empty'}`}
        title={
          shown
            ? `${shown.network ? `${shown.network}: ` : ''}${shown.address}${shown.viewOnly ? t(' — view only, reconnect to sign') : ''}`
            : t('No wallet connected — quotes use a stand-in address')
        }
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {shown?.network && <span className="br-wallet__net">{shown.network}</span>}
        {shown?.viewOnly && <span className="br-wallet__view">{t('view only')}</span>}
        {shown ? (
          // The whole address when it fits; otherwise cut in the middle, the end always shown.
          <span className="br-wallet__addr">
            <span className="br-wallet__addr-head">{shown.address.slice(0, -8)}</span>
            <span className="br-wallet__addr-tail">{shown.address.slice(-8)}</span>
          </span>
        ) : (
          t('Connect wallet')
        )}
        <span className="br-wallet__caret">▾</span>
      </button>

      {open && (
        <div className="br-wallet-pop" role="menu">
          <div className="br-wallet-pop__title">
            Wallet Connect <span className="br-muted">{t('EVM networks')}</span>
          </div>
          {wallets.length === 0 && <div className="br-muted br-wallet-pop__empty">{t('No wallets connected yet.')}</div>}
          {wallets.map((w) => (
            <button
              key={w.id}
              type="button"
              role="menuitemradio"
              aria-checked={w.selected}
              className={`br-wallet-row${w.selected ? ' is-on' : ''}`}
              disabled={busy === w.id}
              onClick={() => pickWallet(w)}
            >
              <span className={`br-dot${w.connected ? ' is-good' : ''}`} />
              <span className="br-wallet-row__name">
                {w.name}
                {/* Under the name: beside the address there is room for the check mark only. */}
                {!w.connected && <span className="br-wallet-row__note">{t('view only')}</span>}
              </span>
              <span className="br-mono br-wallet-row__addr">{w.address ? shortAddress(w.address) : '—'}</span>
              <span className="br-wallet-row__state">{w.selected ? '✓' : ''}</span>
            </button>
          ))}
          <button
            type="button"
            className="br-link br-wallet-pop__more"
            onClick={() => {
              setOpen(false);
              void (window as any).AppExchange?.handleWalletClick?.();
            }}
          >
            {wallets.length ? t('Add or manage wallets…') : t('Connect a wallet…')}
          </button>

          <div className="br-wallet-pop__title">
            OneKey Connect <span className="br-muted">{t('other networks from the OneKey app')}</span>
          </div>
          {!known && !connected ? (
            <button
              type="button"
              className="br-link br-wallet-pop__more"
              onClick={() => {
                setOpen(false);
                (window as any).AppOneKey?.open?.();
              }}
            >
              {t('Connect OneKey…')}
            </button>
          ) : (
            <>
              {!connected && <div className="br-muted br-wallet-pop__note">{t('OneKey is not connected now — saved addresses only.')}</div>}
              {connected && !oneKey.networksReady && (
                <div className="br-warn br-wallet-pop__note">
                  {t('Connect is off until OneKey has the new CoinMan page: reload the CoinMan tab in OneKey.')}
                </div>
              )}
              {networks.map((network) => {
                const address = network === 'starknet' ? oneKey.starknet : oneKey.accounts[network];
                const on = !!address && oneKey.use[network] !== false;
                const canConnect = connected && oneKey.networksReady && network !== 'starknet';
                return (
                  <button
                    key={network}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    className={`br-wallet-row${on ? ' is-on' : ''}${pairNetworks.includes(network) ? ' is-pair' : ''}`}
                    disabled={busy === network || (!address && !canConnect)}
                    title={
                      address
                        ? on
                          ? t('Used in the app — click to enter another address instead')
                          : t('Click to use this address in the app')
                        : t('Ask OneKey for the address')
                    }
                    onClick={() => pickNetwork(network)}
                  >
                    <span className={`br-dot${on ? ' is-good' : ''}`} />
                    <span className="br-wallet-row__name">
                      {accountNetworkName(network)} <span className="br-muted">{symbolOf(network)}</span>
                    </span>
                    <span className="br-mono br-wallet-row__addr">
                      {address ? shortAddress(address) : busy === network ? t('Confirm in OneKey…') : t('Connect')}
                    </span>
                    <span className="br-wallet-row__state">{on ? '✓' : ''}</span>
                  </button>
                );
              })}
            </>
          )}

          <div className="br-wallet-pop__title">
            Dash Core <span className="br-muted">{t('DASH from your Dash-Qt wallets')}</span>
          </div>
          {!dash.configured ? (
            <button
              type="button"
              className="br-link br-wallet-pop__more"
              onClick={() => {
                setOpen(false);
                (window as any).AppDashCore?.open?.();
              }}
            >
              {t('Connect Dash Core…')}
            </button>
          ) : (
            <>
              {dash.loading && !dash.addresses && <div className="br-muted br-wallet-pop__note">{t('Reading the wallets…')}</div>}
              {dash.error && <div className="br-warn br-wallet-pop__note">{t(dash.error)}</div>}
              {dash.pick && !(dash.addresses ?? []).some((a) => a.address === dash.pick!.address) && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked
                  className={`br-wallet-row is-on${pairDash ? ' is-pair' : ''}`}
                  title={t('Used in the app — click to enter another address instead')}
                  onClick={() => dashWallets.setPick(null)}
                >
                  <span className="br-dot is-good" />
                  <span className="br-wallet-row__name">{dash.pick.wallet || t('default wallet')}</span>
                  <span className="br-mono br-wallet-row__addr">{shortAddress(dash.pick.address)}</span>
                  <span className="br-wallet-row__state">✓</span>
                </button>
              )}
              {(dash.addresses ?? []).slice(0, DASH_ROWS).map((a) => {
                const on = dash.pick?.address === a.address && dash.pick?.wallet === a.wallet;
                return (
                  <button
                    key={`${a.wallet}|${a.address}`}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    className={`br-wallet-row${on ? ' is-on' : ''}${on && pairDash ? ' is-pair' : ''}`}
                    title={`${a.address}${a.label ? ` — ${a.label}` : ''}`}
                    onClick={() => dashWallets.setPick(on ? null : { wallet: a.wallet, address: a.address })}
                  >
                    <span className={`br-dot${on ? ' is-good' : ''}`} />
                    <span className="br-wallet-row__name">
                      {a.label || a.wallet || t('default wallet')}{' '}
                      <span className="br-muted">{a.balance > 0n ? `${dashWallets.formatBalance(a.balance)} DASH` : ''}</span>
                    </span>
                    <span className="br-mono br-wallet-row__addr">{shortAddress(a.address)}</span>
                    <span className="br-wallet-row__state">{on ? '✓' : ''}</span>
                  </button>
                );
              })}
              {(dash.addresses?.length ?? 0) > DASH_ROWS && (
                <div className="br-muted br-wallet-pop__note">
                  {t('{count} more addresses (fewer coins) are not listed.', { count: dash.addresses!.length - DASH_ROWS })}
                </div>
              )}
              {dash.addresses && !dash.addresses.length && (
                <div className="br-muted br-wallet-pop__note">{t('No ordinary (X…) addresses in the open wallets.')}</div>
              )}
            </>
          )}

          <div className="br-wallet-pop__title">
            {t('My addresses')} <span className="br-muted">{t('Litecoin, Dogecoin, Bitcoin Cash, XRP')}</span>
          </div>
          {!savedRows.length && !adding && (
            <div className="br-muted br-wallet-pop__note">
              {t('OneKey does not give these to apps: copy the address from OneKey (Receive) and save it here once.')}
            </div>
          )}
          {savedRows.map((a) => {
            const network = savedNetworkOf(a.key)!;
            const on = saved.use[a.key] === a.address;
            return (
              <div key={`${a.key}|${a.address}`} className="br-saved-row">
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={on}
                  className={`br-wallet-row${on ? ' is-on' : ''}${pairSaved.includes(a.key) ? ' is-pair' : ''}`}
                  title={on ? t('Used in the app — click to enter another address instead') : t('Click to use this address in the app')}
                  onClick={() => pickSaved(a.key, a.address, on)}
                >
                  <span className={`br-dot${on ? ' is-good' : ''}`} />
                  <span className="br-wallet-row__name" title={a.address}>
                    {network.name} <span className="br-muted">{a.label || network.symbol}</span>
                  </span>
                  <span className="br-mono br-wallet-row__addr">{shortAddress(a.address)}</span>
                  <span className="br-wallet-row__state">{on ? '✓' : ''}</span>
                </button>
                <button
                  type="button"
                  className="br-saved-row__remove"
                  title={t('Remove this address from the list')}
                  aria-label={t('Remove this address from the list')}
                  onClick={() => savedAddresses.remove(a.key, a.address)}
                >
                  ×
                </button>
              </div>
            );
          })}
          {adding ? (
            <form
              className="br-saved-form"
              onSubmit={(e) => {
                e.preventDefault();
                saveForm();
              }}
            >
              <select
                className="br-saved-form__net"
                value={formKey}
                onChange={(e) => {
                  setFormKey(e.target.value);
                  setFormError(null);
                }}
              >
                {SAVED_NETWORKS.map((n) => (
                  <option key={n.key} value={n.key}>
                    {n.name} ({n.symbol})
                  </option>
                ))}
              </select>
              <input
                className="br-saved-form__input br-mono"
                placeholder={t('Your {name} address', { name: savedNetworkOf(formKey)?.name ?? '' })}
                spellCheck={false}
                autoComplete="off"
                autoFocus
                value={formAddress}
                onChange={(e) => {
                  setFormAddress(e.target.value);
                  setFormError(null);
                }}
              />
              <input
                className="br-saved-form__input"
                placeholder={t('Name (optional), e.g. OneKey')}
                autoComplete="off"
                value={formLabel}
                maxLength={40}
                onChange={(e) => setFormLabel(e.target.value)}
              />
              {formError && <div className="br-warn br-saved-form__error">{formError}</div>}
              <div className="br-saved-form__buttons">
                <button type="submit" className="br-btn br-btn--ghost" disabled={!formAddress.trim()}>
                  {t('Save and use')}
                </button>
                <button type="button" className="br-link" onClick={() => setAdding(false)}>
                  {t('Cancel')}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="br-link br-wallet-pop__more" onClick={openForm}>
              {t('Add an address…')}
            </button>
          )}

          {error && <div className="br-warn br-wallet-pop__note">{error}</div>}
        </div>
      )}
    </div>
  );
}
