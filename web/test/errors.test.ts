import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explain } from '../src/lib/errors.ts';
import { again } from '../src/lib/again.ts';

test('an answer of the RPC that is not an Error is still told in words', () => {
  assert.equal(explain({ code: -32603, message: 'could not read the ledger' }), 'could not read the ledger');
});

test('a signature the user rejects in the wallet is told plainly, and a contract refusal is not hidden by it', () => {
  const said = 'Signing was cancelled. Nothing was sent.';
  for (const m of ['User declined access', 'The user rejected the request', 'Request denied', 'Transaction cancelled by user']) assert.equal(explain({ code: -4, message: m }), said);
  assert.equal(explain(new Error('Error(Contract, #106) cancel')), 'Refused (contract error 106). That put is not open for sale.');
});

test('a failure for lack of USDC points to the Get test USDC button', () => {
  for (const m of ['trustline entry is missing for account', 'HostError: resulting balance is not within the allowed range']) assert.match(explain(new Error(m)), /Get test USDC/);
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
