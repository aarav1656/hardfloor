// Run against real mainnet data (scripts/fixture.mjs). Every check has a case that must be refused.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MAX_TX_BYTES, addressToScript, buildEvidence, displayHash, fromHex, parseHeader, parseTx, payingOutput,
  rootFromProof, scriptToAddress, sha256d, toHex,
} from '../src/lib/btc.ts';

const f = JSON.parse(readFileSync(new URL('./fixtures/block.json', import.meta.url), 'utf8'));
const header = () => fromHex(f.header);
const tx = () => fromHex(f.tx);
const cb = () => fromHex(f.coinbase);
const flip = (b: Uint8Array, at: number) => {
  const c = Uint8Array.from(b);
  c[at] ^= 1;
  return c;
};

test('real transaction: txid, witness stripped, outputs as the API reports them', () => {
  const t = parseTx(tx());
  assert.equal(t.txid, f.txid);
  assert.deepEqual(
    t.outputs.map((o) => ({ script: toHex(o.script), address: scriptToAddress(o.script), sats: Number(o.sats) })),
    f.outputs,
  );
  assert.throws(() => parseTx(tx().subarray(0, -1)), /cut short/);
});

test('header: hash and proof of work', () => {
  assert.equal(parseHeader(header()).hash, f.hash);
  assert.throws(() => parseHeader(flip(header(), 76)), /proof of work/);
});

test('the branch built from the txid list matches the one the API serves', () => {
  const e = buildEvidence(tx(), header(), f.txids, cb());
  assert.equal(e.pos, f.merkleProof.pos);
  assert.deepEqual(e.branch.map(displayHash), f.merkleProof.merkle);
});

test('refuses a changed amount, a changed txid list, a wrong position and a short branch', () => {
  const e = buildEvidence(tx(), header(), f.txids, cb());
  const stripped = e.tx.stripped;
  const root = toHex(e.header.merkleRoot);
  assert.equal(toHex(rootFromProof(sha256d(stripped), e)), root);
  assert.notEqual(toHex(rootFromProof(sha256d(flip(stripped, stripped.length - 40)), e)), root);
  assert.notEqual(toHex(rootFromProof(sha256d(stripped), { branch: e.branch, pos: e.pos ^ 1 })), root);
  assert.notEqual(toHex(rootFromProof(sha256d(stripped), { branch: e.branch.slice(1), pos: e.pos >> 1 })), root);
  const forged = [...f.txids];
  forged[forged.length - 1] = forged[0];
  assert.throws(() => buildEvidence(tx(), header(), forged, cb()), /does not match/);
  assert.throws(() => buildEvidence(tx(), header(), f.txids.filter((t: string) => t !== f.txid), cb()), /not in this block/);
});

test('a 64-byte transaction is refused (inner node attack)', () => {
  // one input with an empty script, one output with a 4-byte script: 64 bytes, all zero otherwise
  const short = fromHex('01000000' + '01' + '00'.repeat(36) + '00' + 'ffffffff' + '01' + '00'.repeat(8) + '0400000000' + '00000000');
  assert.equal(short.length, 64);
  assert.throws(() => buildEvidence(short, header(), f.txids, cb()), /64-byte/);
});

test('coinbase proof has the same depth and another transaction cannot stand in for it', () => {
  const e = buildEvidence(tx(), header(), f.txids, cb());
  assert.equal(e.coinbaseBranch.length, e.branch.length);
  assert.equal(toHex(rootFromProof(sha256d(e.coinbase.stripped), { branch: e.coinbaseBranch, pos: 0 })), toHex(e.header.merkleRoot));
  assert.throws(() => buildEvidence(tx(), header(), f.txids, tx()), /coinbase/);
});

test('a transaction over the contract size limit is refused before sending', () => {
  // one input with a script of MAX_TX_BYTES bytes, one empty output
  const big = fromHex('01000000' + '01' + '00'.repeat(36) + 'fe' + '00e00100' + '00'.repeat(MAX_TX_BYTES) + 'ffffffff' + '01' + '00'.repeat(9) + '00000000');
  assert.throws(() => buildEvidence(big, header(), f.txids, cb()), /at most 122880/);
});

test('paying output: right script and amount only', () => {
  const t = parseTx(tx());
  const i = t.outputs.findIndex((o) => scriptToAddress(o.script));
  const o = t.outputs[i];
  assert.equal(payingOutput(t, o.script, o.sats), i);
  assert.equal(payingOutput(t, o.script, o.sats + 1n), -1);
  assert.equal(payingOutput(t, flip(o.script, o.script.length - 1), 1n), -1);
});

test('addresses round trip for all four script types; bad input refused', () => {
  // published vectors: genesis P2PKH, BIP13 P2SH, BIP173 P2WPKH, BIP350 P2TR
  const good = [
    ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', '76a914' + '62e907b15cbf27d5425399ebf6f0fb50ebb88f18' + '88ac'],
    ['3P14159f73E4gFr7JterCCQh9QjiTjiZrG', null],
    ['bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', '0014751e76e8199196d454941c45d1b3a323f1433bd6'],
    ['bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0', '512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'],
  ] as const;
  for (const [address, script] of good) {
    const s = addressToScript(address);
    if (script) assert.equal(toHex(s), script);
    assert.equal(scriptToAddress(s), address);
  }
  for (const bad of [
    'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5', // checksum
    '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb', // checksum
    'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', // testnet
    'bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs', // unused witness version
  ])
    assert.throws(() => addressToScript(bad), bad);
  assert.throws(() => addressToScript('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5'), /typo/);
  assert.throws(() => addressToScript('bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs'), /Not a supported bc1 address/);
  assert.equal(scriptToAddress(fromHex('6a0454657374')), null);
});
