import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from '../src/lib/errors.ts';
import { again } from '../src/lib/again.ts';

test('an answer of the RPC that is not an Error is still told in words', () => {
  assert.equal(explain({ code: -32603, message: 'could not read the ledger' }), 'could not read the ledger');
});

test('a read is asked again after an RPC fault, and a refusal of the contract is not', async () => {
  let asked = 0;
  const flaky = async () => {
    if (++asked < 3) throw { code: -32603, message: 'busy' };
    return 'read';
  };
  assert.equal(await again(flaky, 1), 'read');
  assert.equal(asked, 3);
  let refused = 0;
  await assert.rejects(again(async () => { refused++; throw new Error('Error(Contract, #5)'); }, 1), /#5/);
  assert.equal(refused, 1);
});
