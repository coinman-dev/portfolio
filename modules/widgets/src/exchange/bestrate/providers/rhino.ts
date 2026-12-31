import { BrChain, BrToken, NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { STARKNET_CHAIN_ID, TON_CHAIN_ID } from '../catalog';
import { baseUnits, getJson, humanAmount, isNativeToken, sameAddress, sameChain, touchesStarknet, touchesTon } from './common';

/**
 * Rhino.fi: bridges stablecoins, ETH and WBTC between Starknet, TON (USDT
 * only), the EVM chains, Solana and Tron from its own liquidity. Its public quote needs no
 * key; every fee is taken out of the amount received. Signed on app.rhino.fi.
 */
const RHINO_API = 'https://api.rhino.fi/bridge';
const ZERO = '0x0000000000000000000000000000000000000000';

/** LI.FI chain ids of the non-EVM chains in Rhino's config. */
const NON_EVM: Record<string, number> = {
  STARKNET: STARKNET_CHAIN_ID,
  TON: TON_CHAIN_ID,
  SOLANA: 1151111081099710,
  TRON: 728126428,
};

let configs: Promise<Record<string, any>> | null = null;

function rhinoConfigs(signal: AbortSignal): Promise<Record<string, any>> {
  configs ??= getJson(`${RHINO_API}/configs`, { signal }).catch((err) => {
    configs = null;
    throw err;
  });
  return configs;
}

/** Rhino's key for the chain ("ETHEREUM", "STARKNET"…). */
function chainKey(all: Record<string, any>, chain: BrChain): string | undefined {
  return Object.keys(all).find((key) => {
    const c = all[key];
    if (c?.status && c.status !== 'enabled') return false;
    return chain.type === 'EVM' ? c?.type === 'EVM' && String(c.networkId) === String(chain.id) : NON_EVM[key] === chain.id;
  });
}

/** Rhino's symbol for the token on that chain. */
function tokenKey(config: any, chain: BrChain, token: BrToken): string | undefined {
  const native = isNativeToken(chain, token) && chain.type === 'EVM';
  return Object.values<any>(config?.tokens ?? {}).find((t) =>
    native ? t.address === ZERO : !!t.address && t.address !== ZERO && sameAddress(chain, t.address, token.address)
  )?.token;
}

export const rhinoProvider: Provider = {
  id: 'rhino',
  name: 'Rhino.fi',
  async quote(req: QuoteRequest, signal) {
    if (!touchesStarknet(req) && !touchesTon(req)) throw new NoRoute(tr('used for Starknet and TON routes only'));
    if (sameChain(req)) throw new NoRoute(tr('cross-chain only'));
    const all = await rhinoConfigs(signal);
    const chainIn = chainKey(all, req.fromChain);
    const chainOut = chainKey(all, req.toChain);
    if (!chainIn || !chainOut) {
      throw new NoRoute(tr('{chain} is not supported', { chain: chainIn ? req.toChain.name : req.fromChain.name }));
    }
    const tokenIn = tokenKey(all[chainIn], req.fromChain, req.fromToken);
    const tokenOut = tokenKey(all[chainOut], req.toChain, req.toToken);
    if (!tokenIn || !tokenOut) {
      const [token, chain] = tokenIn ? [req.toToken, req.toChain] : [req.fromToken, req.fromChain];
      throw new NoRoute(tr('{symbol} on {chain} is not supported', { symbol: token.symbol, chain: chain.name }));
    }
    const params = new URLSearchParams({
      chainIn,
      chainOut,
      tokenIn,
      tokenOut,
      amount: humanAmount(req.amount, req.fromToken.decimals),
      mode: 'pay',
    });
    const body = await getJson(`${RHINO_API}/quote/bridge-swap/public?${params}`, { signal });
    if (!body?.receiveAmount) throw new NoRoute(body?.message ?? body?._tag ?? 'no quote');
    const fees = body.fees ?? {};
    const payUSD = Number(body.payAmountUsd) || 0;
    const percentageUSD = Number(fees.percentageFeeUsd) || 0;
    const platformUSD = Number(fees.platformFeeUsd) || 0;
    return [
      {
        id: 'rhino:quote',
        provider: 'rhino',
        providerName: 'Rhino.fi',
        via: 'Rhino.fi',
        toAmount: baseUnits(body.receiveAmount, req.toToken.decimals),
        toUSD: Number(body.receiveAmountUsd) || 0,
        // The deposit transaction itself; the quote prices only Rhino's side.
        gasUSD: null,
        extraUSD: 0,
        serviceFeePct: payUSD > 0 ? ((percentageUSD + platformUSD) / payUSD) * 100 : null,
        fees: [
          { label: tr('Rhino.fi fee'), usd: percentageUSD + platformUSD, included: true },
          { label: tr('network costs'), usd: (Number(fees.gasFeeUsd) || 0) + (Number(fees.sourceGasFeeUsd) || 0), included: true },
        ],
        durationSec: body.speed === 'fast' ? 60 : undefined,
        reliability: 2,
        site: { name: 'app.rhino.fi', url: `https://app.rhino.fi/bridge?chainIn=${chainIn}&chainOut=${chainOut}&token=${tokenIn}` },
      },
    ];
  },
};
