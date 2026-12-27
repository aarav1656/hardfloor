import assert from 'node:assert/strict';
import { test } from 'node:test';
import { floorUsd, nearMarket } from '../src/lib/floor.ts';

test('floor per bitcoin and near market amounts', () => {
  // 19 USDC for 40,000 sats is a floor of 47,500 USD
  assert.equal(floorUsd(190_000_000n, 40_000n), 47_500);
  const { strike, premium } = nearMarket(40_000n, 49_000);
  assert.equal(strike, 190_100_000n);
  assert.equal(premium, 3_800_000n);
  assert.ok(floorUsd(strike, 40_000n) < 49_000 && floorUsd(strike, 40_000n) > 47_000);
});
