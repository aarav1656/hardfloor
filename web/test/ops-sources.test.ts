import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript, no types
import { tipHeight } from '../../ops/btc.mjs';

test('the run from the README gives a silent source 8 seconds, once in ten minutes', async (t) => {
  const waits: number[] = [];
  let asked = 0;
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms: number) => (waits.push(ms), timeout(ms)));
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith('https://mempool.space')) {
      asked++;
      throw new DOMException('The operation timed out.', 'TimeoutError');
    }
    return new Response('982000');
  });
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  for (let i = 0; i < 5; i++, now += 130_000) assert.equal(await tipHeight(), 982000);
  assert.ok(Math.max(...waits) <= 8_000, `waited ${Math.max(...waits)} ms`);
  assert.equal(asked, 1);
});
