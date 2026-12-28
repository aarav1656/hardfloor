#!/usr/bin/env node
// A new Bitcoin P2WPKH address whose key we keep. The key goes to a new file
// with mode 600 and is never printed. Never send bitcoin to it from a demo.
//
//   node scripts/btc-address.mjs .stellar/<dir>/btc.key
import assert from "node:assert";
import { createECDH, createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CHARS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => {
      if ((top >>> i) & 1) chk ^= g;
    });
  }
  return chk;
}

/** The mainnet address of a P2WPKH output script (BIP173). */
export function p2wpkhAddress(script) {
  assert(/^0014[0-9a-f]{40}$/.test(script), "not a P2WPKH script");
  const bits = [...Buffer.from(script.slice(4), "hex")].map((b) => b.toString(2).padStart(8, "0")).join("");
  const data = [0, ...bits.match(/.{5}/g).map((g) => parseInt(g, 2))];
  const hrp = [3, 3, 0, 2, 3]; // "bc" expanded
  const sum = polymod([...hrp, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const check = Array.from({ length: 6 }, (_, i) => (sum >>> (5 * (5 - i))) & 31);
  return "bc1" + [...data, ...check].map((v) => CHARS[v]).join("");
}

export const p2wpkhScript = (pubkey) =>
  "0014" + createHash("ripemd160").update(createHash("sha256").update(pubkey).digest()).digest("hex");

// BIP173 test vector: a wrong encoder must not produce an address at all
assert.equal(
  p2wpkhAddress(p2wpkhScript(Buffer.from("0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798", "hex"))),
  "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error("usage: btc-address.mjs <key file>");
  const ecdh = createECDH("secp256k1");
  const script = p2wpkhScript(ecdh.generateKeys(null, "compressed"));
  writeFileSync(process.argv[2], ecdh.getPrivateKey("hex").padStart(64, "0") + "\n", { mode: 0o600, flag: "wx" });
  console.log(JSON.stringify({ address: p2wpkhAddress(script), script }));
}
