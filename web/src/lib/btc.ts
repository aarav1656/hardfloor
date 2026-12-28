/**
 * Bitcoin mainnet primitives, checked in the browser before anything is sent to Stellar.
 * "Display" hex is the reversed byte order that explorers show; everything else is wire order.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bech32, bech32m, createBase58check, hex } from '@scure/base';

const b58 = createBase58check(sha256);

export const sha256d = (b: Uint8Array) => sha256(sha256(b));
export const toHex = (b: Uint8Array) => hex.encode(b);
export const fromHex = (s: string) => hex.decode(s.toLowerCase());
export const reversed = (b: Uint8Array) => Uint8Array.from(b).reverse();
export const displayHash = (b: Uint8Array) => toHex(reversed(b));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** The four standard output scripts a put accepts, as a mainnet address. Null for anything else. */
export function scriptToAddress(s: Uint8Array): string | null {
  if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 20 && s[23] === 0x88 && s[24] === 0xac)
    return b58.encode(concat(Uint8Array.of(0x00), s.subarray(3, 23)));
  if (s.length === 23 && s[0] === 0xa9 && s[1] === 20 && s[22] === 0x87)
    return b58.encode(concat(Uint8Array.of(0x05), s.subarray(2, 22)));
  if (s.length === 22 && s[0] === 0x00 && s[1] === 20)
    return bech32.encode('bc', [0, ...bech32.toWords(s.subarray(2))]);
  if (s.length === 34 && s[0] === 0x51 && s[1] === 32)
    return bech32m.encode('bc', [1, ...bech32m.toWords(s.subarray(2))]);
  return null;
}

/** Mainnet address to output script. Throws with a plain reason for anything else. */
export function addressToScript(address: string): Uint8Array {
  const a = address.trim();
  if (/^bc1/i.test(a)) {
    const lower = a.toLowerCase() as `bc1${string}`;
    if (a !== lower && a !== a.toUpperCase()) throw new Error('A bech32 address cannot mix upper and lower case.');
    const v0 = bech32.decodeUnsafe(lower);
    if (v0 && v0.prefix === 'bc' && v0.words[0] === 0) {
      const program = bech32.fromWords(v0.words.slice(1));
      if (program.length === 20) return concat(Uint8Array.of(0x00, 20), program);
    }
    const v1 = bech32m.decodeUnsafe(lower);
    if (v1 && v1.prefix === 'bc' && v1.words[0] === 1) {
      const program = bech32m.fromWords(v1.words.slice(1));
      if (program.length === 32) return concat(Uint8Array.of(0x51, 32), program);
    }
    if (!v0 && !bech32m.decodeUnsafe(lower)) throw new Error('This address has a typo: its checksum does not match. Copy it again.');
    throw new Error('Not a supported bc1 address. Use P2WPKH (bc1q, 42 characters) or Taproot (bc1p).');
  }
  if (/^[13]/.test(a)) {
    let data: Uint8Array;
    try {
      data = b58.decode(a);
    } catch {
      throw new Error('The address checksum is wrong. Copy it again.');
    }
    if (data.length === 21 && data[0] === 0x00) return concat(Uint8Array.of(0x76, 0xa9, 20), data.subarray(1), Uint8Array.of(0x88, 0xac));
    if (data.length === 21 && data[0] === 0x05) return concat(Uint8Array.of(0xa9, 20), data.subarray(1), Uint8Array.of(0x87));
  }
  throw new Error('Enter a Bitcoin mainnet address (starts with bc1, 1 or 3).');
}

export type TxOut = { sats: bigint; script: Uint8Array };
export type Tx = {
  /** serialization without witness data: what the contract hashes into the txid */
  stripped: Uint8Array;
  /** display hex */
  txid: string;
  /** "display txid:vout" of every coin spent */
  inputs: string[];
  outputs: TxOut[];
};

export function parseTx(raw: Uint8Array): Tx {
  let at = 0;
  const take = (n: number) => {
    if (n < 0 || at + n > raw.length) throw new Error('The transaction bytes are cut short.');
    at += n;
    return raw.subarray(at - n, at);
  };
  const le = (n: number) => take(n).reduceRight((v, b) => v * 256n + BigInt(b), 0n);
  const varint = () => {
    const first = take(1)[0];
    if (first < 0xfd) return first;
    return Number(le(first === 0xfd ? 2 : first === 0xfe ? 4 : 8));
  };

  const version = take(4);
  const segwit = raw[at] === 0x00 && raw[at + 1] === 0x01;
  if (segwit) at += 2;
  const bodyStart = at;
  const inputs: string[] = [];
  const nIn = varint();
  for (let i = 0; i < nIn; i++) {
    const prev = take(32);
    inputs.push(`${displayHash(prev)}:${le(4)}`);
    take(varint());
    take(4);
  }
  const outputs: TxOut[] = [];
  const nOut = varint();
  for (let i = 0; i < nOut; i++) {
    const sats = le(8);
    outputs.push({ sats, script: take(varint()) });
  }
  const body = raw.subarray(bodyStart, at);
  if (segwit) for (let i = 0; i < nIn; i++) for (let n = varint(); n > 0; n--) take(varint());
  const locktime = take(4);
  if (at !== raw.length) throw new Error('The transaction has extra bytes at the end.');
  const stripped = concat(version, body, locktime);
  return { stripped, txid: displayHash(sha256d(stripped)), inputs, outputs };
}

export type Header = {
  raw: Uint8Array;
  hash: string;
  prev: string;
  merkleRoot: Uint8Array;
  time: number;
  bits: number;
};

const u32le = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset + at, 4).getUint32(0, true);

export function target(bits: number): bigint {
  const exp = bits >>> 24;
  const mantissa = BigInt(bits & 0x7fffff);
  return exp <= 3 ? mantissa >> BigInt(8 * (3 - exp)) : mantissa << BigInt(8 * (exp - 3));
}

/** Parses an 80-byte header and refuses one that does not meet its own target. */
export function parseHeader(raw: Uint8Array): Header {
  if (raw.length !== 80) throw new Error('A Bitcoin block header is 80 bytes.');
  const hash = displayHash(sha256d(raw));
  const bits = u32le(raw, 72);
  if (BigInt('0x' + hash) > target(bits)) throw new Error('This header does not carry its stated proof of work.');
  return { raw, hash, prev: displayHash(raw.subarray(4, 36)), merkleRoot: raw.subarray(36, 68), time: u32le(raw, 68), bits };
}

export type Proof = { branch: Uint8Array[]; pos: number };

/** Merkle branch for one txid from the block's full txid list (display hex, block order). */
export function merkleProof(txids: string[], txid: string): Proof & { root: Uint8Array } {
  const pos = txids.indexOf(txid);
  if (pos < 0) throw new Error('That transaction is not in this block.');
  let level: Uint8Array[] = txids.map((t) => reversed(fromHex(t)));
  const branch: Uint8Array[] = [];
  for (let i = pos; level.length > 1; i >>= 1) {
    if (level.length % 2) level.push(level[level.length - 1]);
    branch.push(level[i ^ 1]);
    const up: Uint8Array[] = [];
    for (let j = 0; j < level.length; j += 2) up.push(sha256d(concat(level[j], level[j + 1])));
    level = up;
  }
  return { branch, pos, root: level[0] };
}

/** Walks a branch from a txid (wire order) to the root. */
export function rootFromProof(txidWire: Uint8Array, { branch, pos }: Proof): Uint8Array {
  let node = txidWire;
  let i = pos;
  for (const sibling of branch) {
    node = sha256d(i & 1 ? concat(sibling, node) : concat(node, sibling));
    i >>= 1;
  }
  if (i !== 0) throw new Error('The position does not fit a branch of this length.');
  return node;
}

/** Largest transaction (without witness data) the headers contract will hash. */
export const MAX_TX_BYTES = 122_880;

export type Evidence = Proof & { tx: Tx; header: Header; coinbase: Tx; coinbaseBranch: Uint8Array[] };

/**
 * Everything exercise sends, checked here first.
 * The coinbase (position 0) goes along: its branch length is the tree depth, so a payment branch of
 * the same length cannot start at an inner node (CVE-2017-12842). 64-byte transactions are refused too.
 */
export function buildEvidence(raw: Uint8Array, headerBytes: Uint8Array, txids: string[], coinbaseRaw: Uint8Array): Evidence {
  const tx = parseTx(raw);
  const coinbase = parseTx(coinbaseRaw);
  if (tx.stripped.length === 64 || coinbase.stripped.length === 64) throw new Error('64-byte transactions cannot be proven safely and are refused.');
  if (tx.stripped.length > MAX_TX_BYTES)
    throw new Error(`This transaction is ${tx.stripped.length} bytes without witnesses. The contract proves at most ${MAX_TX_BYTES}.`);
  const header = parseHeader(headerBytes);
  const proof = merkleProof(txids, tx.txid);
  if (!same(proof.root, header.merkleRoot)) throw new Error('The transaction list does not match the block header.');
  if (!same(rootFromProof(sha256d(tx.stripped), proof), header.merkleRoot))
    throw new Error('The Merkle branch does not lead to the block header.');
  if (coinbase.txid !== txids[0] || coinbase.inputs.length !== 1 || coinbase.inputs[0] !== `${'0'.repeat(64)}:4294967295`)
    throw new Error('The first transaction of the list is not this block coinbase.');
  const first = merkleProof(txids, coinbase.txid);
  if (!same(first.root, header.merkleRoot) || first.branch.length !== proof.branch.length)
    throw new Error('The coinbase proof does not match the block header.');
  return { tx, header, branch: proof.branch, pos: proof.pos, coinbase, coinbaseBranch: first.branch };
}

/** Index of the first output paying at least `sats` to `script`, or -1. */
export const payingOutput = (tx: Tx, script: Uint8Array, sats: bigint) =>
  tx.outputs.findIndex((o) => o.sats >= sats && same(o.script, script));
