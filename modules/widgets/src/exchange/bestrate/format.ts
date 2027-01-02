import { isAddress } from 'viem';
import { algorandBytes, isBech32, isStellarAccount, tonAccount } from './catalog';
import { CHECKSUMS } from './checksum';
import { isShieldedZcash } from './unified';
import { BrChain, ChainType } from './types';
import { tr } from './i18n';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

export const formatUSD = (value: number) => (Number.isFinite(value) ? usd.format(value) : '—');

/** Token amounts: up to 6 significant decimals, grouped thousands. */
export function formatAmount(amount: bigint, decimals: number): string {
  const value = Number(amount) / 10 ** decimals;
  const digits = value >= 1000 ? 2 : value >= 1 ? 4 : 6;
  return value.toLocaleString('en-US', { maximumFractionDigits: digits });
}

/** Exchange rate: keeps both large values and tiny fractions (e.g. 0.00001234) readable. */
export function formatRateValue(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—';
  if (rate >= 1000) return rate.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (rate >= 1) return rate.toLocaleString('en-US', { maximumFractionDigits: 4 });
  if (rate >= 0.001) return rate.toLocaleString('en-US', { maximumFractionDigits: 6 });
  return rate.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

export interface ExchangeRates {
  direct: string;
  inverse: string;
}

/** Direct (1 FROM = X TO) and inverse (1 TO = Y FROM) exchange rates. */
export function formatExchangeRates(
  fromAmount: bigint,
  fromToken: { decimals: number; symbol: string },
  toAmount: bigint,
  toToken: { decimals: number; symbol: string }
): ExchangeRates | null {
  if (fromAmount <= 0n || toAmount <= 0n) return null;
  const fromNum = Number(fromAmount) / 10 ** fromToken.decimals;
  const toNum = Number(toAmount) / 10 ** toToken.decimals;
  if (!Number.isFinite(fromNum) || !Number.isFinite(toNum) || fromNum <= 0 || toNum <= 0) return null;
  return {
    direct: `1 ${fromToken.symbol} = ${formatRateValue(toNum / fromNum)} ${toToken.symbol}`,
    inverse: `1 ${toToken.symbol} = ${formatRateValue(fromNum / toNum)} ${fromToken.symbol}`,
  };
}

export function formatPct(value: number | null): string {
  if (value == null) return tr('not disclosed');
  if (value === 0) return '0%';
  return `${value < 0.01 ? value.toFixed(4) : value.toFixed(2)}%`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '—';
  if (seconds < 60) return tr('{n} s', { n: Math.round(seconds) });
  if (seconds < 3600) return tr('{n} min', { n: Math.round(seconds / 60) });
  return tr('{n} h', { n: (seconds / 3600).toFixed(1) });
}

export const shortAddress = (address: string) =>
  address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;

const ADDRESS_PATTERNS: Record<ChainType, RegExp> = {
  EVM: /^0x[0-9a-fA-F]{40}$/,
  TVM: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
  SVM: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
  UTXO: /^(bc1[0-9a-z]{25,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/,
  MVM: /^0x[0-9a-fA-F]{64}$/,
  // Classic address; an X-address or a destination tag cannot go into a swap memo.
  XRPL: /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/,
  // A field element: wallets write 64 hex digits, some drop leading zeros. Longer
  // than an EVM address, so the two cannot be mixed up.
  STARKNET: /^0x[0-9a-fA-F]{50,64}$/,
  // Mainnet user-friendly form (EQ… bounceable, UQ… non-bounceable) or raw 0:<hex>.
  TON: /^((EQ|UQ)[A-Za-z0-9_-]{46}|0:[0-9a-fA-F]{64})$/,
  // Shelley mainnet addresses; old Byron ones (Ae2…, Ddz…) are not accepted by NEAR Intents.
  CARDANO: /^addr1[02-9ac-hj-np-z]{53,98}$/,
  // 64 hex digits; some wallets drop leading zeros. Longer than an EVM address.
  APTOS: /^0x[0-9a-fA-F]{60,64}$/,
  // A plain account; a muxed one (M…) carries an exchange's memo, which a swap cannot pay.
  STELLAR: /^G[A-Z2-7]{55}$/,
  COSMOS: /^cosmos1[02-9ac-hj-np-z]{38}$/,
  ALGORAND: /^[A-Z2-7]{58}$/,
};

/** UTXO chains each have their own format; the family pattern above is Bitcoin's. */
const UTXO_PATTERNS: Record<string, RegExp> = {
  btc: ADDRESS_PATTERNS.UTXO,
  // Transparent ones; shielded u1… addresses are read in isAddressFor (NEAR Intents alone pays them).
  zec: /^t[13][1-9A-HJ-NP-Za-km-z]{33}$/,
  dash: /^[X7][1-9A-HJ-NP-Za-km-z]{33}$/,
  ltc: /^(ltc1[0-9a-z]{25,87}|[LM3][1-9A-HJ-NP-Za-km-z]{25,34})$/,
  doge: /^[DA9][1-9A-HJ-NP-Za-km-z]{25,34}$/,
  // CashAddr without the "bitcoincash:" prefix (its colon would break a memo), or legacy.
  bch: /^([qp][0-9a-z]{41}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/,
};

/**
 * Which typed-in address a chain uses: one per family, except UTXO chains,
 * where Bitcoin, Zcash and Dash addresses differ.
 */
export const addressKey = (chain: BrChain): string =>
  chain.type === 'UTXO' && UTXO_PATTERNS[chain.key] ? chain.key : chain.type;

/** Format and checksum: a typo is caught wherever the network's addresses carry one (in EVM ones the mixed case). */
export function isAddressFor(chain: BrChain, address: string): boolean {
  const value = address.trim();
  if (chain.type === 'EVM') return isAddress(value);
  // The checksum of a TON address is checked too.
  if (chain.type === 'TON') return ADDRESS_PATTERNS.TON.test(value) && tonAccount(value) !== null;
  if (chain.type === 'STELLAR') return isStellarAccount(value);
  if (chain.type === 'ALGORAND') return algorandBytes(value) !== null;
  if (chain.type === 'CARDANO') return ADDRESS_PATTERNS.CARDANO.test(value) && isBech32(value, 'addr');
  if (chain.type === 'COSMOS') return ADDRESS_PATTERNS.COSMOS.test(value) && isBech32(value, 'cosmos');
  const key = addressKey(chain);
  if (key === 'zec' && value.startsWith('u1')) return isShieldedZcash(value);
  return (UTXO_PATTERNS[key] ?? ADDRESS_PATTERNS[chain.type]).test(value) && (CHECKSUMS[key]?.(value) ?? true);
}

export const FAMILY_NAMES: Record<ChainType, string> = {
  EVM: 'EVM',
  TVM: 'Tron',
  SVM: 'Solana',
  UTXO: 'Bitcoin',
  MVM: 'Sui',
  XRPL: 'XRP',
  STARKNET: 'Starknet',
  TON: 'TON',
  CARDANO: 'Cardano',
  APTOS: 'Aptos',
  STELLAR: 'Stellar',
  COSMOS: 'Cosmos',
  ALGORAND: 'Algorand',
};

/** "Dash address", "Solana address": UTXO chains by their own name. */
export const addressName = (chain: BrChain) =>
  chain.type === 'UTXO' ? chain.name : FAMILY_NAMES[chain.type];
