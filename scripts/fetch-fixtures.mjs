// Writes contracts/headers/fixtures/mainnet.json, the real Bitcoin data the tests
// run on. Each value is read from two public APIs and compared (scripts/btc.mjs).
import { mkdirSync, writeFileSync } from "node:fs";
import { both, checkpointAt, hashAt, headerAt, headersFrom, headerTime, proofOf } from "./btc.mjs";

const BOUNDARY = 487 * 2016; // first block of a difficulty epoch
const CHECKPOINT = BOUNDARY - 20;
const LAST = BOUNDARY + 20;

const checkpoint = await checkpointAt(CHECKPOINT);
const headers = await headersFrom(CHECKPOINT + 1, LAST);

// Real retargets: the first 20 epochs (difficulty floor), the 4x clamp at 68544, then a spread.
const epochs = [...Array.from({ length: 20 }, (_, i) => i + 1), 34];
for (let k = 40; k <= 480; k += 40) epochs.push(k);
epochs.push(487);
const retargets = [];
for (const k of epochs) {
  const height = k * 2016;
  const [first, last, next] = [await headerAt(height - 2016), await headerAt(height - 1), await headerAt(height)];
  const bits = (h) => Buffer.from(h, "hex").readUInt32LE(72);
  retargets.push({ height, epochStart: headerTime(first), prevTime: headerTime(last), prevBits: bits(last), bits: bits(next) });
}

// One real segwit payment to a P2WPKH output, three blocks after the boundary.
const blockHash = await hashAt(BOUNDARY + 3);
const txids = await both(`/block/${blockHash}/txids`, "json");
let payment;
for (const txid of txids.slice(1)) {
  // the two APIs differ in extra fields, so compare the ones used here
  const tx = await both(`/tx/${txid}`, "json", (t) => ({
    vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value]),
    segwit: t.vin.some((i) => i.witness),
  }));
  const vout = tx.vout.findIndex(([type]) => type === "v0_p2wpkh");
  if (vout >= 0 && tx.vout.length <= 3 && tx.segwit) {
    const [, script, value] = tx.vout[vout];
    payment = { ...(await proofOf(txid)), vout, value, script };
    break;
  }
}
if (!payment) throw new Error("no suitable payment found");

const out = new URL("../contracts/headers/fixtures/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("mainnet.json", out), JSON.stringify({ checkpoint, headers, retargets, payment }, null, 1) + "\n");
console.log(`checkpoint ${CHECKPOINT}, ${headers.length} headers, ${retargets.length} retargets, payment ${payment.txid}`);
