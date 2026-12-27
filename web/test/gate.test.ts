import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type GateInput, SAFE_MARGIN_BLOCKS, addressGate } from '../src/lib/gate.ts';

const ok: GateInput = {
  sold: true,
  isHolder: true,
  expiryHeight: 1000 + SAFE_MARGIN_BLOCKS,
  now: 10_000,
  maxTipAge: 3600,
  contractTip: { height: 1000, hash: 'aa', time: 9_000 },
  publicTip: 1000,
  publicHashAtContractTip: 'aa',
};

test('address is shown only when every condition holds', () => {
  assert.equal(addressGate(ok).show, true);
  const refused: [Partial<GateInput>, RegExp][] = [
    [{ sold: false }, /not in the sold state/],
    [{ isHolder: false }, /Only that account/],
    [{ now: 9_000 + 3601 }, /stale/],
    [{ publicHashAtContractTip: 'bb' }, /different chain/],
    // the public chain is ahead of the contract: blocks left are counted from the public tip
    [{ publicTip: 1001 }, /Only 5 blocks/],
    [{ publicTip: 2000 }, /Only 0 blocks/],
  ];
  for (const [change, why] of refused) {
    const out = addressGate({ ...ok, ...change });
    assert.equal(out.show, false);
    assert.match(out.reasons.join(' '), why);
  }
});
