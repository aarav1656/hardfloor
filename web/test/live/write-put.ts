// Writes one put on the deployed contracts for browser checks of buy and exercise.
// The Bitcoin address is a stranger's, paid in the first block above the contract tip.
import { readFileSync, writeFileSync } from 'node:fs';
import { invoke, keypairSigner } from '../../src/lib/chain.ts';
import { nearMarket } from '../../src/lib/floor.ts';
import { btcPrice } from '../../src/lib/price.ts';
import { contractTip, writeArgs } from '../../src/lib/puts.ts';
import { blockHash, tipHeight } from '../../src/lib/sources.ts';
import { strangerPayments } from '../../src/lib/stranger.ts';
import { throwawayAccount } from '../../src/lib/throwaway.ts';
import { cashAsset } from '../../src/lib/puts.ts';

const [which = 'puts', out = '/tmp/hf-qa-put.json'] = process.argv.slice(2);
const d = JSON.parse(readFileSync(new URL('../../../deployments/testnet.json', import.meta.url), 'utf8'));
const contract = d[which === 'drill' ? 'drill_puts' : 'puts'];
const store = new Map<string, string>();
globalThis.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
const writer = await throwawayAccount(cashAsset(d), d.cash.sac, () => {});

const tip = await contractTip(d.headers.id);
while ((await tipHeight()) <= tip.height) await new Promise((r) => setTimeout(r, 30_000));
const height = tip.height + 1;
const [pay] = await strangerPayments(await blockHash(height), 1);
const sent = await invoke(
  keypairSigner([...store.values()][0]),
  contract.id,
  'write',
  writeArgs({
    writer: writer.address,
    sats: pay.sats,
    ...nearMarket(pay.sats, (await btcPrice()).usd),
    script: pay.script,
    sellBy: Math.floor(Date.now() / 1000) + 6 * 3600,
    expiryHeight: tip.height + contract.min_expiry_blocks + (which === 'drill' ? 0 : 144),
  }),
);
writeFileSync(out, JSON.stringify({ id: String(sent.value), txid: pay.txid, height, contractTip: tip.height, sats: String(pay.sats), address: pay.address }));
console.log('put', String(sent.value), 'on', which, 'pays at block', height, 'txid', pay.txid, 'write tx', sent.hash);
