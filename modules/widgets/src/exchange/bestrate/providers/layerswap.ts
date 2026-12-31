import { BrChain, BrToken, NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { STARKNET_CHAIN_ID, TON_CHAIN_ID } from '../catalog';
import { baseUnits, getJson, humanAmount, isNativeToken, sameAddress, sameChain, touchesStarknet, touchesTon } from './common';

/**
 * Layerswap: bridges Starknet and TON to and from the EVM chains, Solana,
 * Tron and Bitcoin from its own liquidity. The quote needs no key; the fee is part of
 * it (taken out of the amount received). Used here for Starknet and TON routes, signed
 * on layerswap.io (a swap by API needs a partner key).
 */
const LAYERSWAP_API = 'https://api.layerswap.io/api/v2';

/** LI.FI chain ids of the non-EVM networks Layerswap names in its own way. */
const NON_EVM: Record<string, number> = {
  STARKNET_MAINNET: STARKNET_CHAIN_ID,
  TON_MAINNET: TON_CHAIN_ID,
  SOLANA_MAINNET: 1151111081099710,
  TRON_MAINNET: 728126428,
  BITCOIN_MAINNET: 20000000000001,
};

let networks: Promise<any[]> | null = null;

function layerswapNetworks(signal: AbortSignal): Promise<any[]> {
  networks ??= getJson(`${LAYERSWAP_API}/networks`, { signal })
    .then((body) => (Array.isArray(body?.data) ? body.data : []))
    .catch((err) => {
      networks = null;
      throw err;
    });
  return networks;
}

function networkOf(list: any[], chain: BrChain): any {
  return list.find((n) =>
    chain.type === 'EVM' ? n.type === 'evm' && String(n.chain_id) === String(chain.id) : NON_EVM[n.name] === chain.id
  );
}

/** Layerswap's symbol for the token, or null when it does not bridge it on that network. */
function assetOf(network: any, chain: BrChain, token: BrToken): string | null {
  const native = isNativeToken(chain, token);
  const match = (network?.tokens ?? []).find((t: any) =>
    // Starknet has no contract-less coin: STRK is matched by its address.
    native && chain.type !== 'STARKNET' ? !t.contract : !!t.contract && sameAddress(chain, t.contract, token.address)
  );
  return match?.symbol ?? null;
}

/** "00:00:17.4825455" → 17 */
function seconds(span: unknown): number | undefined {
  const m = /^(?:(\d+)\.)?(\d+):(\d+):(\d+)/.exec(String(span ?? ''));
  if (!m) return undefined;
  return Number(m[1] ?? 0) * 86_400 + Number(m[2]) * 3_600 + Number(m[3]) * 60 + Number(m[4]) || undefined;
}

export const layerswapProvider: Provider = {
  id: 'layerswap',
  name: 'Layerswap',
  async quote(req: QuoteRequest, signal) {
    if (!touchesStarknet(req) && !touchesTon(req)) throw new NoRoute(tr('used for Starknet and TON routes only'));
    if (sameChain(req)) throw new NoRoute(tr('cross-chain only'));
    const list = await layerswapNetworks(signal);
    const from = networkOf(list, req.fromChain);
    const to = networkOf(list, req.toChain);
    if (!from || !to) {
      throw new NoRoute(tr('{chain} is not supported', { chain: from ? req.toChain.name : req.fromChain.name }));
    }
    const fromAsset = assetOf(from, req.fromChain, req.fromToken);
    const toAsset = assetOf(to, req.toChain, req.toToken);
    if (!fromAsset || !toAsset) {
      const [token, chain] = fromAsset ? [req.toToken, req.toChain] : [req.fromToken, req.fromChain];
      throw new NoRoute(tr('{symbol} on {chain} is not supported', { symbol: token.symbol, chain: chain.name }));
    }
    const amount = humanAmount(req.amount, req.fromToken.decimals);
    const params = new URLSearchParams({
      source_network: from.name,
      source_token: fromAsset,
      destination_network: to.name,
      destination_token: toAsset,
      amount,
    });
    const body = await getJson(`${LAYERSWAP_API}/quote?${params}`, { signal }).catch((err) => {
      // Its limits follow the liquidity it holds, for TON a few dollars at times.
      if (/greater than max/i.test(String(err?.message))) throw new NoRoute(tr('the amount is over its current limit'));
      throw err;
    });
    const quote = body?.data?.quote;
    if (!quote?.receive_amount) throw new NoRoute(body?.error?.message ?? 'no quote');
    const requested = Number(quote.requested_amount) || Number(amount);
    const serviceFee = Number(quote.service_fee) || 0;
    const toAmount = baseUnits(quote.receive_amount, req.toToken.decimals);
    const site = new URLSearchParams({ from: from.name, to: to.name, fromAsset, toAsset, amount });
    if (req.toAddress) site.set('destAddress', req.toAddress);
    return [
      {
        id: 'layerswap:quote',
        provider: 'layerswap',
        providerName: 'Layerswap',
        via: 'Layerswap',
        toAmount,
        toAmountMin: quote.min_receive_amount != null ? baseUnits(quote.min_receive_amount, req.toToken.decimals) : undefined,
        toUSD: 0,
        // A plain transfer from the wallet; Layerswap does not price it.
        gasUSD: null,
        extraUSD: 0,
        serviceFeePct: requested > 0 ? (serviceFee / requested) * 100 : null,
        fees: [{ label: tr('Layerswap fee and network costs'), usd: Number(quote.total_fee_in_usd) || 0, included: true }],
        durationSec: seconds(quote.avg_completion_time),
        reliability: 2,
        site: { name: 'layerswap.io', url: `https://layerswap.io/app?${site}` },
      },
    ];
  },
};
