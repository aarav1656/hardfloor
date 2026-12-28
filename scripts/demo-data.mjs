// Collects the mainnet data one demo run needs and prints it as JSON: a
// checkpoint, the headers after it, two real payments in one later block, the
// BTC price and the put terms. Read from two public APIs and compared.
//
//   node scripts/demo-data.mjs            checkpoint a few blocks behind the tip
//   node scripts/demo-data.mjs HEIGHT     the deployed header chain ends at HEIGHT
//
// Exit 3 when too few blocks have been mined after HEIGHT.
import { both, checkpointAt, hashAt, headersFrom, proofOf, tipHeight } from "./btc.mjs";
import { market, terms } from "./price.mjs";

const BEHIND = 12;
const NEEDED = 7; // the payment block and its 6 confirmations
const TERM = 1008; // about 7 days of blocks

const tip = await tipHeight();
const from = process.argv[2] === undefined ? null : Number(process.argv[2]);
if (from !== null && tip < from + NEEDED) {
  console.error(`chain tip ${tip}, waiting for ${from + NEEDED}`);
  process.exit(3);
}
const checkpoint = await checkpointAt(from ?? tip - BEHIND);
const headers = await headersFrom(checkpoint.height + 1, tip);
const relayFirst = from === null ? 4 : 0; // headers relayed before the purchases

const paidAt = checkpoint.height + relayFirst + 1;
const txids = await both(`/block/${await hashAt(paidAt)}/txids`, "json");
const payments = [];
for (const txid of txids.slice(1, 300)) {
  // the two APIs differ in extra fields, so compare the ones used here
  const tx = await both(`/tx/${txid}`, "json", (t) => ({
    vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value, o.scriptpubkey_address]),
    size: t.size,
  }));
  // small payments, so that a floor near the market costs a few tens of USDC
  const vout = tx.vout.findIndex(([type, , value]) => type === "v0_p2wpkh" && value >= 20_000 && value <= 60_000);
  if (vout < 0 || tx.size > 1000) continue;
  const [, script, value, address] = tx.vout[vout];
  // the contract takes the first output that fits, so the script must appear once
  if (tx.vout.filter((o) => o[1] === script).length > 1 || payments.some((p) => p.script === script)) continue;
  payments.push({ ...(await proofOf(txid)), vout, value, script, address });
  if (payments.length === 2) break;
}
if (payments.length < 2) throw new Error(`no two suitable payments in block ${paidAt}`);

const price = { ...(await market()), block_height: tip };
const [a, b] = payments;
console.log(JSON.stringify({
  tip,
  checkpoint,
  headers,
  relayFirst,
  term: TERM,
  payments,
  price,
  puts: {
    a: terms(price, a.value, TERM),
    b: terms(price, b.value + 1, TERM), // asks 1 sat more than was paid
    drill: terms(price, 40_000, 1),
    sale: terms(price, 40_000, TERM),
  },
}));
