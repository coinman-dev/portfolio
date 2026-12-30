import SignClient from '@walletconnect/sign-client';
import { PROJECT_ID } from './project';
import { defaultMetadata } from './wallet';
import { walletConnectStorage, walletStore } from './store';
import { createOneKeyLink } from '../onekey/coinman';
import { ONEKEY_NETWORKS } from '../onekey/protocol';
import { diag } from '../diag';

/**
 * Exchange → Connect wallet → OneKey, in the app: the link to the CoinMan
 * page in OneKey's browser (onekey/protocol.ts). Its WalletConnect client
 * keeps the session in data/wallets.json under a namespace of its own, like
 * the Tron and Solana pairings. The sign-client package is the copy the
 * Tron connector already brings along.
 */

const STORAGE_ID = 'onekey';
/** The account, for the menu mark that onekey.js shows before this bundle loads. */
const SUMMARY_KEY = 'coinman.onekey';

export const oneKeyLink = createOneKeyLink({
  client: () =>
    SignClient.init({
      projectId: PROJECT_ID,
      metadata: defaultMetadata,
      customStoragePrefix: STORAGE_ID,
      storage: walletConnectStorage(STORAGE_ID) as any,
    }),
  hasSaved: () => walletStore.keys().some((key) => key.startsWith(`wc:${STORAGE_ID}:`)),
  saveSummary: (summary) => {
    if (summary) walletStore.set(SUMMARY_KEY, JSON.stringify(summary));
    else walletStore.remove(SUMMARY_KEY);
  },
  loadSummary: () => JSON.parse(walletStore.get(SUMMARY_KEY) ?? 'null'),
  log: (level, message) => diag(level, 'ONEKEY', message),
});

void oneKeyLink.restore();

export const CoinmanOneKey = {
  getStatus: oneKeyLink.getStatus,
  subscribe: oneKeyLink.subscribe,
  connect: oneKeyLink.connect,
  cancelPairing: oneKeyLink.cancelPairing,
  ping: oneKeyLink.ping,
  disconnect: oneKeyLink.disconnect,
  refreshNetworks: oneKeyLink.refreshNetworks,
  connectNetwork: oneKeyLink.connectNetwork,
  setUse: oneKeyLink.setUse,
  networks: ONEKEY_NETWORKS,
};
