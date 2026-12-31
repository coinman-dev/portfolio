import { ProviderId } from '../types';
import { lifiDiamond } from '../../lifiGuard';
import { thorlikeConfig } from '../providers/thorlike';
import { ACROSS_SPOKE_POOLS, acrossPeriphery } from '../providers/across';
import { VELORA_AUGUSTUS } from '../providers/velora';
import { sushiRouter } from '../providers/sushi';
import { TENET_MESH } from '../providers/tenet';

/**
 * The only contracts a Best Rate transaction may call, or approve, per
 * service — taken from each service's own documentation (checked
 * 2026-09-29). A quote pointing anywhere else is refused before the wallet
 * sees it.
 */

// Relay: depository (deposits), approval proxy and router (swaps), receiver.
// https://docs.relay.link/references/protocol/addresses, api.relay.link/chains
const RELAY_DEPOSITORY_ALT = '0x59916da825d2d2ec1bf878d71c88826f6633ecca';
const RELAY_DEPOSITORY_ALT_CHAINS = new Set([25, 1088, 5000, 59144]);
const RELAY_COMMON = [
  '0xccc88a9d1b4ed6b0eaba998850414b24f1c315be', // ApprovalProxy
  '0xb92fe925dc43a0ecde6c8b1a2709c170ec4fff4f', // ERC20Router
];
const relayContracts = (chainId: number) => [
  RELAY_DEPOSITORY_ALT_CHAINS.has(chainId) ? RELAY_DEPOSITORY_ALT : '0x4cd00e387622c35bddb9b4c962c136462338bc31',
  ...RELAY_COMMON,
  chainId === 747474 ? '0x9ff28846cd0640ba4aac04d3ebbe651cac5fe609' : '0xa5f565650890fba1824ee0f21ebbbf660a179934',
];

// Socket: Allowance Holder and Open Router, same on every EVM chain.
// https://docs.socket.tech/about/chain-support
const SOCKET = ['0x50c4e75a512f2a14a7b304787adf79c4531a5909', '0x50cfe7c1938db66a1a6d2e86d36f39fbef3d5c4a'];

// KyberSwap: MetaAggregationRouterV2 and KSAggregationRouterV3.
// https://docs.kyberswap.com/developer-guide/aggregator-api/contracts
const KYBER = ['0x6131b5fae19ea4f9d964eac0408e4408b66337b5', '0x6868d319c8c9a78f7d39dc3602c5c917315132d7'];

// deBridge: DlnSource only. Orders placed through DeBridgeRouter (a swap
// first) cannot be checked field by field, so they go to the site instead.
// https://docs.debridge.com/dln-details/overview/deployed-contracts
export const DLN_SOURCE = '0xef4fb24ad0916217251f553c0596f8edc630eb66';

export function allowedContracts(provider: ProviderId, chainId: number): Set<string> {
  switch (provider) {
    case 'relay':
      return new Set(relayContracts(chainId));
    case 'socket':
      return new Set(SOCKET);
    case 'kyberswap':
      return new Set(KYBER);
    case 'debridge':
      return new Set([DLN_SOURCE]);
    case 'lifi': {
      const diamond = lifiDiamond(chainId);
      return new Set(diamond ? [diamond] : []);
    }
    // Across: the chain's SpokePool (tokens) and SpokePoolPeriphery (native ETH).
    case 'across': {
      const pool = ACROSS_SPOKE_POOLS[chainId];
      return new Set(pool ? [pool, acrossPeriphery(chainId)] : []);
    }
    case 'velora':
      return new Set([VELORA_AUGUSTUS]);
    case 'sushi':
      return new Set([sushiRouter(chainId)]);
    // Tenet (USDT0): the chain's own USDT pool.
    case 'tenet': {
      const pool = TENET_MESH[chainId]?.contract;
      return new Set(pool ? [pool] : []);
    }
    // Maya / THORChain: the router the network publishes for the chain.
    case 'maya':
    case 'thorchain': {
      const router = thorlikeConfig(provider)?.routers[chainId];
      return new Set(router ? [router] : []);
    }
    default:
      return new Set();
  }
}
