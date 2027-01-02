import { BrChain, BrToken, ChainType, NoRoute, QuoteRequest, Reliability } from '../types';
import { addressKey } from '../format';
import { tonAccount } from '../catalog';
import { tr } from '../i18n';

/**
 * Stand-in addresses for quotes before the user's own are known. Execution
 * and deposits never use them: they take `fromAddress`/`toAddress` only.
 * Tron and the UTXO chains get the all-zero key hash, which nobody holds a
 * key for; Solana and Sui still need a real address.
 */
const STAND_IN: Partial<Record<ChainType, string>> = {
  EVM: '0x000000000000000000000000000000000000dEaD',
  TVM: 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb',
  // ACCOUNT_ZERO, the XRP Ledger's all-zero account.
  XRPL: 'rrrrrrrrrrrrrrrrrrrrrhoLvTp',
  // No deployed account; NEAR Intents rejects the zero address and short ones.
  STARKNET: '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  // 0:0123…cdef, no deployed account. Relay refuses the all-zero account
  // ("a token contract"), so it is not used here.
  TON: 'UQABI0VniavN7wEjRWeJq83vASNFZ4mrze8BI0VniavN7_z7',
  // 0123…cdef as a key: nobody's.
  CARDANO: 'addr1vyqjx3t83x4ummcpydzk0zdtehhszg69v7y6hn00qy352eclvzwut',
  APTOS: '0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  COSMOS: 'cosmos1qy352euf40x77qfrg4ncn27dauqjx3t8fxgrh7',
  // USDC is quoted only for an account that has added it, and never for an
  // exchange's, so this is someone's real account (two signatures). Dry quotes
  // only: a deposit always takes the user's own address.
  STELLAR: 'GA22W76BFOIKO4GFJVTVLDBIHUFNJFXHEOKXZMNTULGRYYTE6IJ6FNDG',
};
const UTXO_STAND_IN: Record<string, string> = {
  btc: '1111111111111111111114oLvT2',
  dash: 'XagqqFetxiDb9wbartKDrXgnqLah6SqX2S',
  zec: 't1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs',
  ltc: 'LKDxGDJq5fF4FohAB8zJH24mDDNHDNtqsE',
  doge: 'D596YFweJQuHY1BbjazZYmAbt8jJPbKehC',
  bch: '1111111111111111111114oLvT2',
};

export const standInOf = (chain: BrChain) => (chain.type === 'UTXO' ? UTXO_STAND_IN[chain.key] : STAND_IN[chain.type]);

export function senderOf(req: QuoteRequest): string {
  const address = req.fromAddress || standInOf(req.fromChain);
  if (!address) throw new NoRoute(tr('needs a {chain} sender address', { chain: req.fromChain.name }));
  return address;
}

export function receiverOf(req: QuoteRequest): string {
  // The sender's address doubles as the receiver only where the format is
  // shared (any EVM chain); Bitcoin and Dash are both UTXO but differ.
  const sameFormat = addressKey(req.fromChain) === addressKey(req.toChain);
  const address = req.toAddress || (sameFormat ? req.fromAddress : undefined) || standInOf(req.toChain);
  if (!address) throw new NoRoute(tr('needs a {chain} receiver address', { chain: req.toChain.name }));
  return address;
}

export const toUnits = (amount: bigint, decimals: number) => Number(amount) / 10 ** decimals;

/** A decimal amount from an API ("999.116525", or a number) in base units; extra digits are cut. */
export function baseUnits(value: unknown, decimals: number): bigint {
  const text = typeof value === 'number' ? value.toFixed(decimals) : String(value ?? '0');
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

/** Same address? Starknet and Aptos ones are compared as numbers, TON ones by account (EQ…/UQ…/0:…), EVM ones in any case. */
export function sameAddress(chain: BrChain, a: string, b: string): boolean {
  if (chain.type === 'TON') {
    const account = tonAccount(a);
    return !!account && account === tonAccount(b);
  }
  if (chain.type === 'STARKNET' || chain.type === 'APTOS') {
    const n = (x: string) => x.trim().toLowerCase().replace(/^0x0*/, '');
    return n(a) === n(b);
  }
  return chain.type === 'EVM' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Networks missing from LI.FI's list that only a few services know. */
const RARE: ChainType[] = ['STARKNET', 'TON', 'CARDANO', 'APTOS', 'STELLAR', 'COSMOS', 'ALGORAND'];

/**
 * For services that do not know these networks: a plain "not supported"
 * instead of their own error.
 */
export function refuseRare(req: QuoteRequest, except: ChainType[] = []): void {
  const chain = [req.fromChain, req.toChain].find((c) => RARE.includes(c.type) && !except.includes(c.type));
  if (chain) throw new NoRoute(tr('{chain} is not supported', { chain: chain.name }));
}

/** Starknet is on one side of the swap: the services below serve only those routes here. */
export const touchesStarknet = (req: QuoteRequest) => req.fromChain.type === 'STARKNET' || req.toChain.type === 'STARKNET';

/** TON is on one side of the swap. */
export const touchesTon = (req: QuoteRequest) => req.fromChain.type === 'TON' || req.toChain.type === 'TON';

export const amountUSD = (amount: bigint, token: BrToken) => toUnits(amount, token.decimals) * token.priceUSD;

/** The source chain's coin in USD: from the pair itself while the chain's own price is still loading. */
export function sourceCoinUSD(req: QuoteRequest): number {
  if (req.fromNativePriceUSD > 0) return req.fromNativePriceUSD;
  if (isNativeToken(req.fromChain, req.fromToken)) return req.fromToken.priceUSD;
  return req.fromChain.id === req.toChain.id && isNativeToken(req.toChain, req.toToken) ? req.toToken.priceUSD : 0;
}

/** A shielded Zcash address (u1…) is given: only NEAR Intents pays to one or takes it for a refund. */
export function refuseShielded(req: QuoteRequest): void {
  if (req.toAddress?.startsWith('u1') && req.toChain.type === 'UTXO') throw new NoRoute(tr('does not pay to shielded Zcash addresses'));
}

/** Plain decimal string for site links: 1000.5 rather than 1.0005e3. */
export function humanAmount(amount: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = amount / base;
  const fraction = (amount % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** Bridges and DEXs with a long record and heavy volume. */
const PROVEN = [
  'across', 'stargate', 'cctp', 'circle', 'relay', 'debridge', 'dln', 'cow', 'kyber', '1inch',
  '0x', 'paraswap', 'velora', 'odos', 'openocean', 'uniswap', 'sushi', 'curve', 'balancer',
  'canonical', 'native bridge', 'arbitrum bridge', 'optimism bridge', 'polygon bridge',
];

/** Established, but newer, solver-based or with thinner liquidity. */
const KNOWN = [
  'symbiosis', 'mayan', 'near', 'layerswap', 'rhino', 'avnu', 'ekubo', 'ston.fi', 'dedust', 'swap.coffee', 'usdt0', 'tenet', 'glacis', 'eco', 'gaszip', 'gas.zip', 'orbiter',
  'allbridge', 'chainflip', 'thorchain', 'squid', 'hop', 'cbridge', 'celer', 'meson', 'owlto',
  'nordstern', 'fynd', 'hashflow', 'bebop', 'lifi', 'li.fi', 'okx', 'bitget', 'dodo',
];

export function reliabilityOf(toolNames: string[]): Reliability {
  let worst: Reliability = 3;
  for (const raw of toolNames) {
    const name = raw.toLowerCase();
    const tier: Reliability = PROVEN.some((p) => name.includes(p))
      ? 3
      : KNOWN.some((p) => name.includes(p))
        ? 2
        : 1;
    if (tier < worst) worst = tier;
  }
  return worst;
}

export async function getJson(url: string, init: RequestInit & { signal: AbortSignal }): Promise<any> {
  const res = await fetch(url, init);
  if (res.status === 429) throw new NoRoute('too many requests right now — try Refresh in a minute');
  const text = await res.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`${res.status}: ${text.slice(0, 80)}`);
  }
  if (!res.ok) {
    const message = body?.message ?? body?.error?.message ?? body?.error ?? body?.errorMessage ?? text.slice(0, 120);
    throw new NoRoute(typeof message === 'string' ? message : JSON.stringify(message).slice(0, 120));
  }
  return body;
}

export const sameChain = (req: QuoteRequest) => req.fromChain.id === req.toChain.id;

export const isNativeToken = (chain: BrChain, token: BrToken) =>
  token.address.toLowerCase() === chain.nativeAddress.toLowerCase();
