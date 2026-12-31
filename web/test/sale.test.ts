import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Put, featuredPut, onSale } from '../src/lib/puts.ts';

const put = (id: number, status: number, sellBy: number) => ({ id: BigInt(id), status, sell_by: BigInt(sellBy) }) as Put;

test('an unsold put past its sale date is not on sale', () => {
  assert.equal(onSale(put(3, 0, 1000), 1000), true);
  assert.equal(onSale(put(3, 0, 1000), 1001), false);
  assert.equal(onSale(put(3, 1, 9999), 1000), false);
});

test('the front page shows the put that sells longest, the lowest id among equals', () => {
  const puts = [put(3, 0, 1000), put(6, 0, 1500), put(13, 0, 9000), put(12, 0, 9000), put(5, 2, 9999)];
  assert.equal(featuredPut(puts, 3n, 500)?.id, 12n);
  // nothing sells: the recorded one is still drawn, marked as closed by its status
  assert.equal(featuredPut(puts, 3n, 10_000)?.id, 3n);
});
