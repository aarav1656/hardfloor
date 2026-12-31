import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Put, featuredPut, onSale } from '../src/lib/puts.ts';

const put = (id: number, status: number, sellBy: number) => ({ id: BigInt(id), status, sell_by: BigInt(sellBy) }) as Put;

test('an unsold put past its sale date is not on sale', () => {
  assert.equal(onSale(put(3, 0, 1000), 1000), true);
  assert.equal(onSale(put(3, 0, 1000), 1001), false);
  assert.equal(onSale(put(3, 1, 9999), 1000), false);
});

test('the front page shows the recorded put while it sells, then another one that does', () => {
  const puts = [put(3, 0, 1000), put(6, 0, 1500), put(9, 0, 9000), put(5, 2, 9999)];
  assert.equal(featuredPut(puts, 3n, 500)?.id, 3n);
  assert.equal(featuredPut(puts, 3n, 2000)?.id, 9n);
  // nothing sells: the recorded one is still drawn, marked as closed by its status
  assert.equal(featuredPut(puts, 3n, 10_000)?.id, 3n);
});
