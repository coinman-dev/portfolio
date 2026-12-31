import { getGasPrice, readContract } from '@wagmi/core';
import { BaseError, encodeFunctionData, formatUnits, parseAbi } from 'viem';
import { wagmiConfig } from '../../../wallet/wallet';
import { BrChain, NoRoute, Provider, QuoteRequest } from '../types';
import { tr } from '../i18n';
import { TON_CHAIN_ID, fetchTokens, isNative, tonAccount } from '../catalog';
import { tronToHex } from '../../approvals/codec';
import { receiverBytes } from '../execute/address';
import { receiverOf, sameAddress, sameChain, toUnits } from './common';

/**
 * Tenet, called USDT0 until December 2026: Tether's own network for moving
 * USDT. Its "native mesh" pools hold the real USDT of Ethereum, Arbitrum,
 * Tron, TON and Celo: one is paid in, the other pays out, with LayerZero
 * carrying the message. 0.03% (read from the contract) plus LayerZero's
 * delivery in the source coin. The contracts are called directly, so no
 * service stands between and no key is needed.
 *
 * Contracts from LayerZero's OFT registry (metadata.layerzero-api.com,
 * "USDT0 Native Mesh"), checked on chain 2026-12-31: the token each holds and
 * the peers they name.
 */
interface MeshPool {
  /** LayerZero endpoint id. */
  eid: number;
  token: string;
  /** The pool; only those USDT can be sent from in the app need it. */
  contract?: `0x${string}`;
}
export const TENET_MESH: Record<number, MeshPool> = {
  1: { eid: 30101, token: '0xdAC17F958D2ee523a2206206994597C13D831ec7', contract: '0x1f748c76de468e9d11bd340fa9d5cbadf315dfb0' },
  42161: { eid: 30110, token: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', contract: '0x77652d5aba086137b595875263fc200182919b92' },
  42220: { eid: 30125, token: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e' },
  728126428: { eid: 30420, token: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' },
  [TON_CHAIN_ID]: { eid: 30343, token: 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs' },
};

/** Ethereum waits for finality-like confirmations; typical times of the last hundred transfers. */
const SECONDS: Record<number, number> = { 1: 220, 42161: 60 };
/** What `send` takes in a dry run (2026-12-31). */
const SEND_GAS = 310_000n;

const SEND_PARAM = 'struct SendParam { uint32 dstEid; bytes32 to; uint256 amountLD; uint256 minAmountLD; bytes extraOptions; bytes composeMsg; bytes oftCmd; }';
const FEE = 'struct MessagingFee { uint256 nativeFee; uint256 lzTokenFee; }';
export const TENET_ABI = parseAbi([
  SEND_PARAM,
  FEE,
  'struct OFTLimit { uint256 minAmountLD; uint256 maxAmountLD; }',
  'struct OFTFeeDetail { int256 feeAmountLD; string description; }',
  'struct OFTReceipt { uint256 amountSentLD; uint256 amountReceivedLD; }',
  'function quoteOFT(SendParam sendParam) view returns (OFTLimit limit, OFTFeeDetail[] fees, OFTReceipt receipt)',
  'function quoteSend(SendParam sendParam, bool payInLzToken) view returns (MessagingFee fee)',
  'function send(SendParam sendParam, MessagingFee fee, address refundAddress) payable',
]);

/** A receiver as LayerZero writes it: 32 bytes, short addresses padded in front. */
export function meshReceiver(chain: BrChain, address: string): `0x${string}` {
  if (chain.type === 'TON') {
    const [workchain, hash] = (tonAccount(address) ?? '').split(':');
    if (workchain !== '0' || !hash) throw new NoRoute(tr('enter the {chain} receiver address', { chain: chain.name }));
    return `0x${hash}`;
  }
  // Decoding a Tron address checks its checksum: a typo must not become a receiver.
  const bytes = chain.type === 'TVM' ? tronToHex(address).slice(2) : receiverBytes(address).slice(2);
  return `0x${bytes.padStart(64, '0')}`;
}

export interface MeshQuote {
  contract: `0x${string}`;
  sent: bigint;
  received: bigint;
  /** LayerZero's delivery, in the source coin. */
  nativeFee: bigint;
}

/** What the pool pays out for the amount and what LayerZero charges, both read from the contract. */
export async function meshQuote(req: QuoteRequest, receiver: string): Promise<MeshQuote> {
  if (sameChain(req)) throw new NoRoute(tr('cross-chain only'));
  const from = TENET_MESH[req.fromChain.id];
  const to = TENET_MESH[req.toChain.id];
  if (!from?.contract || !to) {
    throw new NoRoute(tr('{chain} is not supported', { chain: from?.contract ? req.toChain.name : req.fromChain.name }));
  }
  if (!sameAddress(req.fromChain, req.fromToken.address, from.token) || !sameAddress(req.toChain, req.toToken.address, to.token)) {
    throw new NoRoute(tr('moves USDT only'));
  }
  const contract = from.contract;
  const read = <T,>(functionName: 'quoteOFT' | 'quoteSend', args: readonly unknown[]) =>
    readContract(wagmiConfig, { address: contract, abi: TENET_ABI, functionName, args, chainId: req.fromChain.id } as any) as Promise<T>;
  const param = sendParam(req, receiver, 0n);
  const [limit, , receipt] = await read<
    readonly [{ minAmountLD: bigint; maxAmountLD: bigint }, unknown, { amountSentLD: bigint; amountReceivedLD: bigint }]
  >('quoteOFT', [param]);
  if (req.amount > limit.maxAmountLD) {
    // The pool on the other side pays out only what it holds.
    if (limit.maxAmountLD < 1_000_000n) throw new NoRoute(tr('its pool on {chain} is empty right now', { chain: req.toChain.name }));
    throw new NoRoute(
      tr('at most {amount} USDT to {chain} right now', {
        amount: Math.floor(Number(formatUnits(limit.maxAmountLD, 6))).toLocaleString('en-US'),
        chain: req.toChain.name,
      })
    );
  }
  const fee = await read<{ nativeFee: bigint }>('quoteSend', [param, false]);
  if (receipt.amountSentLD !== req.amount || receipt.amountReceivedLD <= 0n) throw new NoRoute(tr('no route'));
  return { contract, sent: receipt.amountSentLD, received: receipt.amountReceivedLD, nativeFee: fee.nativeFee };
}

function sendParam(req: QuoteRequest, receiver: string, minimum: bigint) {
  return {
    dstEid: TENET_MESH[req.toChain.id].eid,
    to: meshReceiver(req.toChain, receiver),
    amountLD: req.amount,
    minAmountLD: minimum,
    extraOptions: '0x' as const,
    composeMsg: '0x' as const,
    oftCmd: '0x' as const,
  };
}

/** The `send` call: this amount to `receiver`, the fee refunded to the sender where it is more than needed. */
export function meshSendData(req: QuoteRequest, quote: MeshQuote, value: bigint): `0x${string}` {
  return encodeFunctionData({
    abi: TENET_ABI,
    functionName: 'send',
    args: [
      sendParam(req, req.toAddress!, quote.received),
      { nativeFee: value, lzTokenFee: 0n },
      req.fromAddress as `0x${string}`,
    ],
  });
}

export const layerZeroScanUrl = (hash: string) => `https://layerzeroscan.com/tx/${hash}`;

export const tenetProvider: Provider = {
  id: 'tenet',
  name: 'Tenet (USDT0)',
  async quote(req, signal) {
    // The contract reads take no signal of their own.
    const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    const quote = await Promise.race([meshQuote(req, receiverOf(req)), stopped]).catch((err) => {
      throw err instanceof BaseError ? new NoRoute(err.shortMessage.split('\n')[0]) : err;
    });
    // The form's price of the coin may still be loading, and the delivery can cost dollars (to Tron).
    const coin =
      req.fromNativePriceUSD ||
      (await fetchTokens(req.fromChain.id).catch(() => [])).find((t) => isNative(req.fromChain, t))?.priceUSD ||
      0;
    const deliveryUSD = toUnits(quote.nativeFee, 18) * coin;
    const gasPrice = coin > 0 ? await getGasPrice(wagmiConfig, { chainId: req.fromChain.id as any }).catch(() => 0n) : 0n;
    const fee = quote.sent - quote.received;
    return [
      {
        id: 'tenet:quote',
        provider: 'tenet',
        providerName: 'Tenet (USDT0)',
        via: tr("Tether's USDT pools"),
        toAmount: quote.received,
        // The contract pays exactly this or takes nothing.
        toAmountMin: quote.received,
        toUSD: 0,
        gasUSD: gasPrice > 0n ? toUnits(gasPrice * SEND_GAS, 18) * coin : null,
        extraUSD: deliveryUSD,
        serviceFeePct: (Number(fee) / Number(quote.sent)) * 100,
        fees: [
          { label: tr('Tenet fee'), usd: toUnits(fee, req.fromToken.decimals) * (req.fromToken.priceUSD || 1), included: true },
          {
            label: tr('LayerZero delivery, {amount} {symbol}', {
              amount: toUnits(quote.nativeFee, 18).toFixed(6),
              symbol: req.fromChain.nativeSymbol,
            }),
            usd: deliveryUSD,
            included: false,
          },
        ],
        durationSec: SECONDS[req.fromChain.id],
        reliability: 2,
        site: { name: 'tenet.network', url: 'https://tenet.network/transfer/' },
      },
    ];
  },
};
