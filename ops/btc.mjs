// Bitcoin mainnet data. Every value used is read from two independent public
// APIs and compared; the others stand in when one is down or rate limiting.
// Node 22, no dependencies.
import { createHash } from "node:crypto";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// the 250 ms default gives up on slow or half-configured IPv6 networks
setDefaultAutoSelectFamilyAttemptTimeout(5000);

export const SOURCES = [
  "https://blockstream.info/api",
  "https://mempool.space/api",
  "https://mempool.emzy.de/api",
  "https://btcscan.org/api",
];
const coolUntil = new Map();

async function get(base, path, as) {
  // a source that does not answer is asked last for ten minutes, and said once
  const res = await fetch(base + path, { signal: AbortSignal.timeout(8_000) }).catch((e) => {
    if (!(coolUntil.get(base) > Date.now())) console.error(`${new URL(base).host} did not answer, using the other sources`);
    coolUntil.set(base, Date.now() + 600_000);
    throw e;
  });
  if (res.status === 429) coolUntil.set(base, Date.now() + 120_000);
  if (!res.ok) throw new Error(`${res.status} from ${base}${path}`);
  return as === "json" ? res.json() : (await res.text()).trim();
}

/** The answers of two different sources to the same request. */
async function two(path, as) {
  const got = new Map();
  let last;
  for (let round = 1; round <= 5; round++) {
    const order = [...SOURCES].sort((a, b) => (coolUntil.get(a) > Date.now()) - (coolUntil.get(b) > Date.now()));
    for (const base of order) {
      if (got.has(base)) continue;
      try {
        got.set(base, await get(base, path, as));
      } catch (e) {
        last = e;
      }
      if (got.size === 2) return [...got.values()];
    }
    await new Promise((r) => setTimeout(r, round * 3000));
  }
  throw new Error(`two Bitcoin sources did not answer ${path}: ${last?.message}`);
}

/** The same answer from both sources, or an error. */
export async function both(path, as = "text", pick = (v) => v) {
  const [a, b] = (await two(path, as)).map(pick);
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`sources disagree on ${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
  return a;
}

export const sha256d = (b) =>
  createHash("sha256").update(createHash("sha256").update(b).digest()).digest();

/** Explorer hex to internal byte order and back. */
export const flip = (hex) => Buffer.from(hex, "hex").reverse().toString("hex");

const hashes = new Map();
export async function hashAt(height) {
  if (!hashes.has(height)) hashes.set(height, await both(`/block-height/${height}`));
  return hashes.get(height);
}

/** The lower of the two tip heights, so both sources have every block asked for. */
export async function tipHeight() {
  return Math.min(...(await two("/blocks/tip/height", "text")).map(Number));
}

export async function headerAt(height) {
  const hash = await hashAt(height);
  const hex = await both(`/block/${hash}/header`);
  if (flip(sha256d(Buffer.from(hex, "hex")).toString("hex")) !== hash) {
    throw new Error(`header at ${height} does not hash to ${hash}`);
  }
  return hex;
}

export const headerTime = (hex) => Buffer.from(hex, "hex").readUInt32LE(68);

/** Constructor arguments of the headers contract for a checkpoint at `height`. */
export async function checkpointAt(height) {
  const epochStart = headerTime(await headerAt(height - (height % 2016)));
  const prevTimes = [];
  for (let h = height - 10; h < height; h++) prevTimes.push(headerTime(await headerAt(h)));
  return { height, header: await headerAt(height), hash: await hashAt(height), epochStart, prevTimes };
}

export async function headersFrom(first, last) {
  const out = [];
  for (let h = first; h <= last; h++) out.push(await headerAt(h));
  return out;
}

/** Drops the segwit marker, flag and witnesses: the bytes a txid commits to. */
export function stripWitness(hex) {
  const b = Buffer.from(hex, "hex");
  if (b[4] !== 0) return hex;
  let p = 6;
  const varint = () => {
    const f = b[p++];
    if (f < 0xfd) return f;
    const n = f === 0xfd ? 2 : f === 0xfe ? 4 : 8;
    const v = Number(n === 8 ? b.readBigUInt64LE(p) : b.readUIntLE(p, n));
    p += n;
    return v;
  };
  const skip = () => {
    const n = varint();
    p += n;
  };
  const start = p;
  const inputs = varint();
  for (let i = 0; i < inputs; i++) {
    p += 36;
    skip();
    p += 4;
  }
  const outputs = varint();
  for (let i = 0; i < outputs; i++) {
    p += 8;
    skip();
  }
  const end = p;
  for (let i = 0; i < inputs; i++) {
    const items = varint();
    for (let k = 0; k < items; k++) skip();
  }
  return Buffer.concat([b.subarray(0, 4), b.subarray(start, end), b.subarray(p, p + 4)]).toString("hex");
}

/** Everything `verify` and `exercise` need for one transaction, in contract byte order. */
export async function proofOf(txid) {
  const merkle = await both(`/tx/${txid}/merkle-proof`, "json");
  const blockHash = await hashAt(merkle.block_height);
  const coinbaseId = await both(`/block/${blockHash}/txid/0`);
  const coinbaseMerkle = await both(`/tx/${coinbaseId}/merkle-proof`, "json");
  const tx = stripWitness(await both(`/tx/${txid}/hex`));
  const coinbase = stripWitness(await both(`/tx/${coinbaseId}/hex`));
  for (const [hex, id] of [[tx, txid], [coinbase, coinbaseId]]) {
    if (flip(sha256d(Buffer.from(hex, "hex")).toString("hex")) !== id) {
      throw new Error(`stripped transaction does not hash to ${id}`);
    }
  }
  return {
    txid,
    height: merkle.block_height,
    pos: merkle.pos,
    tx,
    branch: merkle.merkle.map(flip),
    coinbase,
    coinbaseBranch: coinbaseMerkle.merkle.map(flip),
  };
}
