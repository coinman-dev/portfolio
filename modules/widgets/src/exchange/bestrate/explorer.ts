import {
  ALGORAND_CHAIN_ID,
  APTOS_CHAIN_ID,
  CARDANO_CHAIN_ID,
  DASH_CHAIN_ID,
  LTC_CHAIN_ID,
  STARKNET_CHAIN_ID,
  STELLAR_CHAIN_ID,
  TON_CHAIN_ID,
  XRP_CHAIN_ID,
} from './catalog';
import { TRON_CHAIN_ID } from './providers/sunswap';

const SOLANA_CHAIN_ID = 1151111081099710;
const SUI_CHAIN_ID = 9270000000000000;

/** How each explorer writes its links, where that is not `/tx/…` and `/address/…`. */
const WORDS: Record<number, { tx?: string; address?: string; query?: string; base?: string }> = {
  [TON_CHAIN_ID]: { tx: 'transaction', address: '' },
  [TRON_CHAIN_ID]: { base: 'https://tronscan.org/#', tx: 'transaction' },
  [ALGORAND_CHAIN_ID]: { address: 'account' },
  [APTOS_CHAIN_ID]: { tx: 'txn', address: 'account', query: '?network=mainnet' },
  [CARDANO_CHAIN_ID]: { tx: 'transaction' },
  [STELLAR_CHAIN_ID]: { address: 'account' },
  [STARKNET_CHAIN_ID]: { address: 'contract' },
  [XRP_CHAIN_ID]: { address: 'account' },
  [SOLANA_CHAIN_ID]: { address: 'account' },
  [SUI_CHAIN_ID]: { tx: 'txblock', address: 'account' },
  // insight.dash.org answers 404 to a link that leads straight to a transaction.
  [DASH_CHAIN_ID]: { base: 'https://blockchair.com/dash', tx: 'transaction' },
  [LTC_CHAIN_ID]: { base: 'https://blockchair.com/litecoin', tx: 'transaction' },
};

/** A transaction or an address in its chain's explorer; null when the chain has none. */
export function explorerLink(chainId: number, explorer: string | undefined, kind: 'tx' | 'address', value: string): string | null {
  const words = WORDS[chainId] ?? {};
  const base = words.base ?? explorer;
  if (!base || !value) return null;
  const word = words[kind] ?? kind;
  return `${base}/${word ? `${word}/` : ''}${value}${words.query ?? ''}`;
}
