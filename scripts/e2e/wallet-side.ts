import SignClient from '@walletconnect/sign-client';
import { PROJECT_ID } from '../../modules/widgets/src/wallet/project';

// Source of wallet-side.js. Rebuild in modules/widgets (its node_modules has the client):
//   NODE_PATH=node_modules ./node_modules/.bin/esbuild ../../scripts/e2e/wallet-side.ts --bundle --format=iife --platform=browser --target=es2020 --minify --define:process.env.NODE_ENV='"production"' --define:global=window --outfile=../../scripts/e2e/wallet-side.js
//
// A stand-in EVM wallet for the tests: it approves one session and answers every
// transaction with a hash the test names. It holds no key and sends nothing.
(window as any).startWallet = async (uri: string, address: string) => {
  const state = { asked: [] as any[], hashes: [] as string[], reject: false, topic: '' };
  (window as any).wallet = state;
  const client = await SignClient.init({ projectId: PROJECT_ID, metadata: { name: 'Test wallet', description: 'test', url: 'https://example.com', icons: [] } });
  client.on('session_proposal', async ({ id, params }) => {
    const all: any = { ...params.optionalNamespaces, ...params.requiredNamespaces };
    const eip = { chains: [...new Set(Object.entries(all).flatMap(([k, v]: any) => (k === 'eip155' ? v.chains ?? [] : [])))] as string[], methods: [...new Set(Object.values(all).flatMap((v: any) => v.methods ?? []))] as string[], events: [...new Set(Object.values(all).flatMap((v: any) => v.events ?? []))] as string[] };
    const { topic } = await client.approve({ id, namespaces: { eip155: { ...eip, accounts: eip.chains.map((c) => `${c}:${address}`) } } });
    state.topic = topic;
  });
  client.on('session_request', async ({ id, topic, params }) => {
    state.asked.push({ chainId: params.chainId, ...params.request });
    const response: any = state.reject
      ? { id, jsonrpc: '2.0', error: { code: 5000, message: 'User rejected.' } }
      : { id, jsonrpc: '2.0', result: params.request.method === 'eth_sendTransaction' ? state.hashes.shift() ?? '0x' + '0'.repeat(64) : null };
    await client.respond({ topic, response });
  });
  await client.pair({ uri });
  return true;
};
