#!/usr/bin/env node
// Signs a spend of a P2WPKH output whose key we hold, so bitcoin paid to us can
// be returned. Offline signing: it prints a transaction and broadcasts nothing.
//
//   node ops/btc-spend.mjs prove KEYFILE           sign a dummy spend and verify it
//   node ops/btc-spend.mjs return KEYFILE TXID     pay that payment back to its sender
import assert from "node:assert";
import { createECDH, createHash, createPrivateKey, createPublicKey, createSign, createVerify } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { both, flip } from "./btc.mjs";
import { p2wpkhScript } from "./btc-address.mjs";

const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const sha = (b) => createHash("sha256").update(b).digest();
const hex = (s) => Buffer.from(s, "hex");
const le = (v, bytes) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b.subarray(0, bytes);
};
/** A byte string behind its length. Every one used here is under 253 bytes. */
const sized = (b) => (assert(b.length < 0xfd), Buffer.concat([le(b.length, 1), b]));
const output = ({ value, script }) => Buffer.concat([le(value, 8), sized(hex(script))]);

/** BIP143 preimage for spending input `index`, a P2WPKH output of `keyhash`. */
function preimage({ version, outpoints, sequences, index, keyhash, value, outputs, locktime }) {
  return Buffer.concat([
    le(version, 4), sha(sha(Buffer.concat(outpoints))), sha(sha(Buffer.concat(sequences.map((s) => le(s, 4))))),
    outpoints[index], hex(`1976a914${keyhash}88ac`), le(value, 8), le(sequences[index], 4),
    sha(sha(Buffer.concat(outputs.map(output)))), le(locktime, 4), le(1, 4),
  ]);
}
// Bitcoin signs the double hash, so the signer is given the first one
const verified = (pre, publicKey, signature) => createVerify("sha256").update(sha(pre)).verify(publicKey, signature);

// BIP143 "Native P2WPKH" vector: a wrong preimage must not sign anything
{
  const pre = preimage({
    version: 1,
    outpoints: [
      hex("fff7f7881a8099afa6940d42d1e7f6362bec38171ea3edf433541db4e4ad969f00000000"),
      hex("ef51e1b804cc89d182d279655c3aa89e815b1b309fe287d9b2b55d57b90ec68a01000000"),
    ],
    sequences: [0xffffffee, 0xffffffff],
    index: 1,
    keyhash: "1d0f172a0ecb48aee1be1f2687d2963ae33f71a1",
    value: 600000000,
    outputs: [
      { value: 112340000, script: "76a9148280b37df378db99f66f85c95a783a76ac7a6d5988ac" },
      { value: 223450000, script: "76a9143bde42dbee7e4dbe6a21b2d50ce2f0167faa815988ac" },
    ],
    locktime: 0x11,
  });
  assert.equal(sha(sha(pre)).toString("hex"), "c37af31116d1b27caf68aae9e3ac82f1477929014d5b917657d0eb49478cb670");
}

function keys(file) {
  const d = hex(readFileSync(file, "utf8").trim());
  const ecdh = createECDH("secp256k1");
  ecdh.setPrivateKey(d);
  const point = ecdh.getPublicKey(null, "uncompressed");
  const b64 = (b) => b.toString("base64url");
  const jwk = { kty: "EC", crv: "secp256k1", d: b64(d), x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)) };
  const privateKey = createPrivateKey({ key: jwk, format: "jwk" });
  const compressed = ecdh.getPublicKey(null, "compressed");
  return { privateKey, publicKey: createPublicKey(privateKey), compressed, script: p2wpkhScript(compressed) };
}

function der(r, s) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const v = b.subarray(i);
    return Buffer.concat([hex("02"), sized(v[0] & 0x80 ? Buffer.concat([hex("00"), v]) : v)]);
  };
  return Buffer.concat([hex("30"), sized(Buffer.concat([int(r), int(s)]))]);
}

/** The signed transaction spending `coins` ({txid, vout, value}) of this key to one output. */
export function spend(key, coins, to) {
  const outpoints = coins.map((c) => Buffer.concat([hex(flip(c.txid)), le(c.vout, 4)]));
  const sequences = coins.map(() => 0xfffffffd);
  const witnesses = coins.map((c, index) => {
    const pre = preimage({ version: 2, outpoints, sequences, index, keyhash: key.script.slice(4), value: c.value, outputs: [to], locktime: 0 });
    const rs = createSign("sha256").update(sha(pre)).sign({ key: key.privateKey, dsaEncoding: "ieee-p1363" });
    let s = BigInt("0x" + rs.subarray(32).toString("hex"));
    if (s > N / 2n) s = N - s; // relays refuse the high S form
    const signature = der(rs.subarray(0, 32), hex(s.toString(16).padStart(64, "0")));
    assert(verified(pre, key.publicKey, signature), "the signature does not verify");
    assert(!verified(Buffer.concat([pre, hex("00")]), key.publicKey, signature), "the verifier accepts anything");
    return Buffer.concat([hex("02"), sized(Buffer.concat([signature, hex("01")])), sized(key.compressed)]);
  });
  return Buffer.concat([
    le(2, 4), hex("0001"), le(coins.length, 1),
    ...outpoints.map((o, i) => Buffer.concat([o, hex("00"), le(sequences[i], 4)])),
    hex("01"), output(to), ...witnesses, le(0, 4),
  ]).toString("hex");
}

/** Signs a spend of an output that does not exist, with the key behind `script`. */
export function prove(file, script) {
  const key = keys(file);
  assert.equal(key.script, script, "this key does not control the address");
  spend(key, [{ txid: "11".repeat(32), vout: 0, value: 5000 }], { value: 4800, script });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, file, txid] = process.argv.slice(2);
  if (mode === "prove" && file) {
    prove(file, keys(file).script);
    console.log("signed a dummy spend of this key's address and verified the signature");
  } else if (mode === "return" && file && txid) {
    const key = keys(file);
    const tx = await both(`/tx/${txid}`, "json", (t) => ({
      from: t.vin[0].prevout.scriptpubkey,
      vout: t.vout.map((o) => [o.scriptpubkey, o.value]),
    }));
    const coins = tx.vout.flatMap(([script, value], vout) => (script === key.script ? [{ txid, vout, value }] : []));
    assert(coins.length, "that transaction pays nothing to this key");
    const res = await fetch("https://mempool.space/api/v1/fees/recommended");
    const rate = Math.max(2, (await res.json()).halfHourFee);
    const value = coins.reduce((a, c) => a + c.value, 0) - rate * (43 + 68 * coins.length);
    assert(value >= 546, "too little is left after the fee");
    console.log(`back to the sender's script ${tx.from}: ${value} sats. Not broadcast. Raw transaction:`);
    console.log(spend(key, coins, { value, script: tx.from }));
  } else {
    console.error("usage: btc-spend.mjs prove KEYFILE | return KEYFILE TXID");
    process.exit(2);
  }
}
