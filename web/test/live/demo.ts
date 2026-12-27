// The Try it run against the deployed wasm on testnet, outside the browser: node test/live/demo.ts
import { readFileSync } from 'node:fs';
import { STEPS, runDemo } from '../../src/lib/demo.ts';
import { assertUnused } from '../../src/lib/sources.ts';
import assert from 'node:assert/strict';

const d = JSON.parse(readFileSync(new URL('../../../deployments/testnet.json', import.meta.url), 'utf8'));
// the genesis address has history and must be refused; the run below needs no such check
await assert.rejects(assertUnused('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'), /already has Bitcoin history/);
console.log('used address refused');
const reached = new Set<number>();
await runDemo(d, (step, note) => {
  reached.add(step);
  console.log(step + 1, note.text, note.tx ?? '', note.btc ?? '');
});
assert.equal(reached.size, STEPS.length);
console.log('all steps finished');
