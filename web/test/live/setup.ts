// Testnet and mainnet reads, no contracts needed: node test/live/setup.ts
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { buyWithXlm, friendbot, keypairSigner, trust, view } from '../../src/lib/chain.ts';
import { addressToScript, payingOutput, toHex } from '../../src/lib/btc.ts';
import { addr, cashAsset, units } from '../../src/lib/puts.ts';
import { blockHash, evidenceFor, tipHeight } from '../../src/lib/sources.ts';
import { strangerPayments } from '../../src/lib/stranger.ts';

const d = {
  cash: {
    sac: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
    asset: 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    decimals: 7,
  },
} as Parameters<typeof cashAsset>[0];

const me = keypairSigner(Keypair.random().secret());
await friendbot(me.address);
await trust(me, cashAsset(d));
const bought = await buyWithXlm(me, cashAsset(d), '2');
assert.equal(await view<bigint>(d.cash.sac, 'balance', [addr(me.address)]), units('2'));
console.log('funded', me.address, 'bought 2 USDC in', bought.hash);

const height = (await tipHeight()) - 5;
const [a, b] = await strangerPayments(await blockHash(height), 2);
for (const p of [a, b]) {
  assert.equal(toHex(addressToScript(p.address)), toHex(p.script));
  const e = await evidenceFor(p.txid);
  assert.equal(e.height, height);
  assert.ok(payingOutput(e.tx, p.script, p.sats) >= 0);
  assert.equal(payingOutput(e.tx, p.script, p.sats + 1n), -1);
  console.log('stranger payment', height, p.txid, p.sats.toString(), 'sats, branch', e.branch.length);
}
