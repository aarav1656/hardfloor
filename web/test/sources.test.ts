import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agreed, first, tipHeight } from '../src/lib/sources.ts';

// one source that never answers, as mempool.space does from some networks
const DOWN = 'https://mempool.space';

test('a source that times out is not waited for again while the others answer', async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    if (url.startsWith(DOWN)) throw new DOMException('The operation timed out.', 'TimeoutError');
    return new Response('982000');
  });
  const waits = () => asked.filter((u) => u.startsWith(DOWN)).length;

  assert.equal(await tipHeight(), 982000);
  const before = waits();
  assert.ok(before <= 1);
  for (let i = 0; i < 30; i++) await first(`/block/${i}/header`, String);
  assert.equal((await agreed('/block-height/1')).body, '982000');
  await tipHeight();
  assert.equal(waits(), before, 'the silent source was asked again');
});

test('two sources still answer and are compared when the first one is silent', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.startsWith(DOWN)) throw new DOMException('The operation timed out.', 'TimeoutError');
    return new Response(url.startsWith('https://blockstream.info') ? 'aa' : 'bb');
  });
  await assert.rejects(agreed('/block-height/2'), /disagree/);
});
