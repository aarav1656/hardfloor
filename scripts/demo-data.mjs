// Collects the mainnet data one demo run needs and prints it as JSON: a
// checkpoint a few blocks behind the tip, the headers after it, and two real
// payments in one of those blocks. Read from two public APIs and compared.
import { both, checkpointAt, hashAt, headersFrom, proofOf, tipHeight } from "./btc.mjs";

const BEHIND = 12;
const PAID_AFTER = 5; // payment block: checkpoint + 5, so 8 confirmations at the tip

const tip = await tipHeight();
const checkpoint = await checkpointAt(tip - BEHIND);
const headers = await headersFrom(checkpoint.height + 1, tip);

const paidAt = checkpoint.height + PAID_AFTER;
const txids = await both(`/block/${await hashAt(paidAt)}/txids`, "json");
const payments = [];
for (const txid of txids.slice(1, 80)) {
  // the two APIs differ in extra fields, so compare the ones used here
  const tx = await both(`/tx/${txid}`, "json", (t) => ({
    vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value, o.scriptpubkey_address]),
    size: t.size,
  }));
  const vout = tx.vout.findIndex(([type, , value]) => type === "v0_p2wpkh" && value >= 10_000);
  if (vout < 0 || tx.size > 1000) continue;
  const [, script, value, address] = tx.vout[vout];
  // the contract takes the first output that fits, so the script must appear once
  if (tx.vout.filter((o) => o[1] === script).length > 1 || payments.some((p) => p.script === script)) continue;
  payments.push({ ...(await proofOf(txid)), vout, value, script, address });
  if (payments.length === 2) break;
}
if (payments.length < 2) throw new Error(`no two suitable payments in block ${paidAt}`);

console.log(JSON.stringify({ tip, checkpoint, headers, payments }));
