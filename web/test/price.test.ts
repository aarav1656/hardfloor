import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { writeArgs } from '../src/lib/puts.ts';

const lib = new URL('../src/lib/', import.meta.url);

test('a price cannot reach a contract call', () => {
  // writeArgs takes exactly these fields and makes exactly the seven arguments of write
  const src = readFileSync(new URL('puts.ts', lib), 'utf8');
  const params = /export const writeArgs = \(w: \{([^}]*)\}\)/.exec(src)![1];
  assert.deepEqual([...params.matchAll(/(\w+):/g)].map((m) => m[1]), ['writer', 'sats', 'strike', 'premium', 'script', 'sellBy', 'expiryHeight']);
  const w = { writer: 'GBYKHW3ZMFMD2OSVA3KWC34RGGVAUUK25TBM5GBZV43I2IJORNTST4GY', sats: 1n, strike: 1n, premium: 1n, script: new Uint8Array(22), sellBy: 1, expiryHeight: 1 };
  assert.equal(writeArgs(w).length, 7);
  assert.equal(writeArgs({ ...w, price: 49_000 } as typeof w).length, 7);

  // nothing that builds or sends a call imports price.ts; demo.ts alone may use it to pick terms
  for (const name of readdirSync(lib).filter((f) => f.endsWith('.ts') && !['price.ts', 'demo.ts'].includes(f)))
    assert.doesNotMatch(readFileSync(new URL(name, lib), 'utf8'), /from '\.\/price(\.ts)?'/, `${name} imports price.ts`);
});
