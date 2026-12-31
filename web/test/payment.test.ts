import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type AddressTx, findPayment } from '../src/lib/payment.ts';

const SCRIPT = '0014' + 'ab'.repeat(20);
const put = { script: SCRIPT, sats: 40_000n, boughtHeight: 100, expiryHeight: 200, conf: 6 };
const tx = (txid: string, value: number, height?: number, script = SCRIPT): AddressTx => ({
  txid,
  vout: [{ scriptpubkey: script, value }],
  status: height === undefined ? { confirmed: false } : { confirmed: true, block_height: height },
});
const state = (txs: AddressTx[], tip = 180) => findPayment(txs, put, tip);

test('nothing paid, another address, or too little', () => {
  assert.deepEqual(state([]), { state: 'none' });
  assert.deepEqual(state([tx('a', 90_000, 150, '0014' + 'cd'.repeat(20))]), { state: 'none' });
  assert.deepEqual(state([tx('a', 39_999, 150)]), { state: 'short', txid: 'a', sats: 39_999n });
});

test('a payment is ready only with its confirmations, mined after the purchase and in time', () => {
  assert.deepEqual(state([tx('a', 40_000)]), { state: 'mempool', txid: 'a' });
  assert.deepEqual(state([tx('a', 40_000, 176)]), { state: 'confirming', txid: 'a', height: 176, have: 5, need: 6 });
  assert.deepEqual(state([tx('a', 40_000, 175)]), { state: 'ready', txid: 'a', height: 175 });
  assert.deepEqual(state([tx('a', 40_000, 201)], 220), { state: 'late', txid: 'a', height: 201 });
  assert.deepEqual(state([tx('a', 40_000, 200)], 220), { state: 'ready', txid: 'a', height: 200 });
  assert.deepEqual(state([tx('a', 40_000, 100)]), { state: 'early', txid: 'a', height: 100 });
});

test('the payment that can be proven wins over the ones that cannot', () => {
  const txs = [tx('late', 40_000, 201), tx('small', 10, 150), tx('waiting', 40_000), tx('good', 41_000, 150)];
  assert.deepEqual(state(txs, 220), { state: 'ready', txid: 'good', height: 150 });
});

test('of two payments to one address the older one is named', () => {
  // a source lists the newest first
  assert.deepEqual(state([tx('second', 40_000, 170), tx('first', 40_000, 120)]), { state: 'ready', txid: 'first', height: 120 });
});
