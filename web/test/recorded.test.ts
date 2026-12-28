import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { differs, recordedPut } from '../src/lib/recorded.ts';

const file = JSON.parse(readFileSync(new URL('../../deployments/recorded.json', import.meta.url), 'utf8'));
const puts = file.puts.map(recordedPut);

test('the recorded puts parse and agree with themselves', () => {
  assert.ok(puts.length > 0);
  assert.equal(typeof puts[0].strike, 'bigint');
  assert.deepEqual(differs(puts, puts), []);
});

test('a changed term, a missing put and an undone finish are differences; a purchase and a new put are not', () => {
  const open = { ...puts[0], status: 0 };
  const done = { ...puts[0], status: 2 };
  for (const change of [{ strike: open.strike + 1n }, { premium: 1n }, { sats: 1n }, { writer: 'G' }, { expiry_height: 1 }, { btc_script: new Uint8Array(1) }]) {
    assert.deepEqual(differs([open], [{ ...open, ...change }]), [open.id], Object.keys(change)[0]);
  }
  assert.deepEqual(differs([open], []), [open.id]);
  assert.deepEqual(differs([done], [{ ...done, status: 1 }]), [done.id]);
  assert.deepEqual(differs([open], [{ ...open, status: 1 }, { ...open, id: 999n }]), []);
});
