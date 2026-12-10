import { useEffect, useRef, useState } from 'react';
import { listWallets, selectWallet, subscribeWalletStatus, WalletInfo } from '../../wallet/wallet';
import { oneKeyLink } from '../../wallet/onekey';
import type { AccountNetwork, OneKeyStatus } from '../../onekey/coinman';
import { ONEKEY_NETWORKS } from '../../onekey/protocol';
import { shortAddress } from './format';
import { useT } from './i18n';

/** What the wallet button shows: the address the pair works with. */
export interface ShownWallet {
  address: string;
  /** Set for a OneKey network address (Starknet, Solana…); absent for the EVM wallet. */
  network?: string;
  viewOnly?: boolean;
}

interface Props {
  shown: ShownWallet | null;
  oneKey: OneKeyStatus;
  /** OneKey networks of the chosen pair, marked in the list. */
  pairNetworks: AccountNetwork[];
}

export const accountNetworkName = (network: AccountNetwork) =>
  network === 'starknet' ? 'Starknet' : ONEKEY_NETWORKS.find((n) => n.id === network)?.name ?? network;

const symbolOf = (network: AccountNetwork) =>
  network === 'starknet' ? 'STRK' : ONEKEY_NETWORKS.find((n) => n.id === network)?.symbol ?? '';

/**
 * The wallet button of Best Rate with its list: the Wallet Connect (EVM)
 * wallets and the OneKey address of every network. A click on a wallet makes
 * it the active one; a click on a OneKey network uses its address (or stops).
 */
export function WalletMenu({ shown, oneKey, pairNetworks }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [wallets, setWallets] = useState<WalletInfo[]>(() => listWallets());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => subscribeWalletStatus(() => setWallets(listWallets())), []);

  useEffect(() => {
    if (!open) return;
    setWallets(listWallets());
    setError(null);
    if (oneKey.state === 'connected') void oneKeyLink.refreshNetworks().catch(() => undefined);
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
        {shown ? shortAddress(shown.address) : t('Connect wallet')}
        {shown?.viewOnly && <span className="br-wallet__view">{t('view only')}</span>}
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
              <span className="br-wallet-row__name">{w.name}</span>
              <span className="br-mono br-wallet-row__addr">{w.address ? shortAddress(w.address) : '—'}</span>
              <span className="br-wallet-row__state">
                {w.selected ? '✓' : !w.connected ? t('view only') : ''}
              </span>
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
          {error && <div className="br-warn br-wallet-pop__note">{error}</div>}
        </div>
      )}
    </div>
  );
}
