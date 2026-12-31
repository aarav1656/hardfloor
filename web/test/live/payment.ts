// Read only: the payment finder against the puts of the public testnet contracts and mainnet Bitcoin.
//   node test/live/payment.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { payingOutput } from '../../src/lib/btc.ts';
import { paymentFor } from '../../src/lib/payment.ts';
import { getPut } from '../../src/lib/puts.ts';
import { evidenceFor } from '../../src/lib/sources.ts';

setDefaultAutoSelectFamilyAttemptTimeout(5000);
const d = JSON.parse(readFileSync(new URL('../../../deployments/testnet.json', import.meta.url), 'utf8'));
const ids = [d.demo.put_exercised, ...d.writer_account.puts.settled];

// The addresses are strangers' own and some are paid again and again, so the finder may name a later
// payment than the recorded one. Whatever it names has to be provable and pay the put.
for (const id of ids) {
  const put = await getPut(d.puts.id, BigInt(id));
  const found = await paymentFor(put);
  console.log('put', id, JSON.stringify(found));
  assert.ok(found.state === 'ready');
  const proof = await evidenceFor(found.txid);
  assert.equal(proof.height, found.height);
  assert.ok(proof.height > put.bought_height && proof.height <= put.expiry_height);
  assert.ok(payingOutput(proof.tx, put.btc_script, put.sats) >= 0);
}
// the recorded run asks one satoshi more than the stranger paid
const short = await paymentFor(await getPut(d.puts.id, BigInt(d.demo.put_left_sold)));
console.log('put', d.demo.put_left_sold, JSON.stringify(short, (_, v) => (typeof v === 'bigint' ? String(v) : v)));
assert.equal(short.state, 'short');
// on sale and never paid
const none = await paymentFor(await getPut(d.puts.id, BigInt(d.demo.put_on_sale.id)));
console.log('put', d.demo.put_on_sale.id, JSON.stringify(none));
assert.equal(none.state, 'none');
