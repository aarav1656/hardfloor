import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duration, floorUsd, nearMarket } from '../src/lib/floor.ts';
import { money, money2, units, usdcSteps } from '../src/lib/puts.ts';

test('floor per bitcoin and near market amounts', () => {
  // 19 USDC for 40,000 sats is a floor of 47,500 USD
  assert.equal(floorUsd(190_000_000n, 40_000n), 47_500);
  const { strike, premium } = nearMarket(40_000n, 49_000);
  assert.equal(strike, 190_100_000n);
  assert.equal(premium, 3_800_000n);
  assert.ok(floorUsd(strike, 40_000n) < 49_000 && floorUsd(strike, 40_000n) > 47_000);
});

test('test USDC: a new account is funded, the trustline joins the purchase, an account with enough is left alone', () => {
  assert.deepEqual(usdcSteps(false, null), { fund: true, trust: true, buy: true });
  assert.deepEqual(usdcSteps(true, null), { fund: false, trust: true, buy: true });
  assert.deepEqual(usdcSteps(true, units('5')), { fund: false, trust: false, buy: true });
  assert.deepEqual(usdcSteps(true, units('30')), { fund: false, trust: false, buy: false });
});

test('tables show two decimals, the detail view every digit', () => {
  assert.equal(money2(183_100_500n), '18.31 USDC');
  assert.equal(money2(154_717_200n), '15.47 USDC');
  assert.equal(money2(67_000_000n), '6.70 USDC');
  assert.equal(money(183_100_500n), '18.31005 USDC');
});

test('spans read in the largest plain unit', () => {
  const got = [0, 1, 2040, 3600, 14_400, 16_200, 7 * 86_400].map(duration);
  assert.deepEqual(got, ['0 seconds', '1 second', '34 minutes', '1 hour', '4 hours', '4.5 hours', '7 days']);
});
