import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type BuyInput, type GateInput, SAFE_MARGIN_BLOCKS, addressGate, buyGate, tipFreshness } from '../src/lib/gate.ts';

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

test('a tip is stale only when older than the limit, exactly equal is fresh', () => {
  assert.deepEqual(tipFreshness(10_000, 10_000 - 14_400, 14_400), { ageSecs: 14_400, stale: false, freshForSecs: 0 });
  assert.deepEqual(tipFreshness(10_000, 10_000 - 14_401, 14_400), { ageSecs: 14_401, stale: true, freshForSecs: 0 });
  assert.deepEqual(tipFreshness(10_000, 9_000, 14_400), { ageSecs: 1000, stale: false, freshForSecs: 13_400 });
});

test('buying is refused for a closed sale and an expiry too close to the tip; a stale tip only asks for headers first', () => {
  const open: BuyInput = { now: 10_000, sellBy: 10_000, expiryHeight: 1036, maxTipAge: 3600, minExpiryBlocks: 36, contractTip: { height: 1000, time: 9_000 } };
  assert.deepEqual(buyGate(open), { stale: false, reasons: [] });
  const refused: [Partial<BuyInput>, RegExp][] = [
    [{ now: 10_001 }, /closed/],
    [{ expiryHeight: 1035 }, /under 36 blocks/],
  ];
  for (const [change, why] of refused) assert.match(buyGate({ ...open, ...change }).reasons.join(' '), why);
  // stale: the button relays first, so no refusal, and the expiry is judged against the public tip the contract will reach
  const stale = { ...open, contractTip: { height: 1000, time: 10_000 - 3601 } };
  assert.deepEqual(buyGate(stale), { stale: true, reasons: [] });
  assert.deepEqual(buyGate({ ...stale, publicTip: 1035 }).reasons.length, 1);
  assert.match(buyGate({ ...stale, publicTip: 1035 }).reasons[0], /newest Bitcoin block 1035/);
  assert.deepEqual(buyGate({ ...stale, publicTip: 1000 }).reasons, []);
});
