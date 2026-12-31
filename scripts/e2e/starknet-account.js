// A public Starknet account with STRK for the tests, from the latest blocks (many are
// empty, so several are read): the richest one of a wallet kind that others there use
// too — one-off contracts often refuse a dry run. Never the user's own.
const STRK = '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d';
const BALANCE_OF = '0x2e4263afad30923c891518314c3c95dbe830a16874e8abc5777a9a20b54c76e';
const BLOCKS = 12;

async function publicStarknetAccount(rpc, minimum = 3n * 10n ** 18n) {
  const last = await rpc('starknet_blockNumber', []);
  const blocks = await Promise.all(Array.from({ length: BLOCKS }, (_, i) => rpc('starknet_getBlockWithTxs', { block_id: { block_number: last - i } }).catch(() => null)));
  const senders = [...new Set(blocks.flatMap((b) => b?.transactions ?? []).filter((t) => t.type === 'INVOKE' && t.version === '0x3').map((t) => t.sender_address))].slice(0, 60);
  const found = await Promise.all(senders.map(async (address) => {
    const [balance, kind] = await Promise.all([
      rpc('starknet_call', { request: { contract_address: STRK, entry_point_selector: BALANCE_OF, calldata: [address] }, block_id: 'latest' }).catch(() => null),
      rpc('starknet_getClassHashAt', { block_id: 'latest', contract_address: address }).catch(() => ''),
    ]);
    return { address, kind, balance: balance ? BigInt(balance[0]) : 0n };
  }));
  const common = found.filter((a) => a.kind && found.filter((b) => b.kind === a.kind).length > 1);
  const best = (common.length ? common : found).filter((a) => a.balance > minimum).sort((a, b) => (a.balance < b.balance ? 1 : -1))[0];
  return best ? '0x' + BigInt(best.address).toString(16).padStart(64, '0') : null;
}

module.exports = { publicStarknetAccount };
