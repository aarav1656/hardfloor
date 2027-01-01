#!/usr/bin/env node
// Read-only check of a deployment record against Stellar testnet and Bitcoin
// mainnet. No keys. Needs node 22, stellar CLI 30 and a local contract build.
// Exit 1 on any mismatch.
//
//   node ops/verify.mjs [deployments/testnet.json] [--code]   (--code: contract code only)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { flip, headerAt, hashAt, proofOf } from "./btc.mjs";
import { p2wpkhAddress } from "./btc-address.mjs";

const HORIZON = "https://horizon-testnet.stellar.org";
const root = new URL("..", import.meta.url);
const CONTRACT_DIR = "target/wasm32v1-none/release";
const path = process.argv.slice(2).find((a) => a !== "--code") ?? "deployments/testnet.json";
const record = JSON.parse(readFileSync(new URL(path, root)));

let failed = 0;
function check(ok, label, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}`);
}

/** Only ever reads, so a read the public RPC was too busy for is tried again. */
function stellar(args) {
  for (let i = 1; ; i++) {
    try {
      return execFileSync("stellar", args, {
        encoding: "utf8",
        timeout: 120_000,
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 1 << 24,
      }).trim();
    } catch (e) {
      if (i === 4) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 3000);
    }
  }
}

/** Simulates a view. A public key is enough as the source, nothing is signed. */
const view = (id, ...args) =>
  JSON.parse(
    stellar(["contract", "invoke", "--id", id, "--source-account", record.accounts.deployer,
      "--network", "testnet", "--send=no", "--", ...args]),
  );

/** Puts that stay on sale for at least four weeks, from one writer each, with the whole strike locked. */
function longPuts({ written_at, header_tip, puts }) {
  console.log("\nputs on sale for four weeks or more");
  for (const r of puts) {
    const p = view(record.puts.id, "put", "--id", String(r.id));
    check(p.status === 0 || p.status === 1, `put ${r.id} is on sale or bought`, `status ${p.status}`);
    check(p.writer === r.writer && p.btc_script === r.btc_script && String(p.sats) === String(r.sats) &&
      String(p.strike) === r.strike && String(p.premium) === r.premium && p.expiry_height === r.expiry_height &&
      String(p.sell_by) === String(r.sell_by), "its terms are as recorded", `${r.sats} sats, strike ${r.strike}, expiry block ${r.expiry_height}`);
    check(p2wpkhAddress(r.btc_script) === r.btc_address, "its Bitcoin address matches the script", r.btc_address);
    check(r.sell_by - Date.parse(written_at) / 1000 >= 28 * 86_400 && r.expiry_height - header_tip >= 4 * 1008,
      "the sale window and the last block run at least four weeks",
      `on sale until ${new Date(r.sell_by * 1000).toISOString()}, last block ${r.expiry_height}`);
  }
}

/** The deployed bytes are committed in deployments/wasm/. builds.json names the host whose build they
 *  are, and the hash of this source's build on hosts where the compiler's output differs. */
function code() {
  console.log("\ncontract code (compared with target/, built by: stellar contract build)");
  const builds = JSON.parse(readFileSync(new URL("deployments/wasm/builds.json", root)));
  const host = `${process.platform}-${process.arch}`;
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  const w = record.writer_account;
  for (const [name, id, file, hash] of [
    ["headers", record.headers.id, "headers", record.headers.wasm_hash],
    ["puts", record.puts.id, "puts", record.puts.wasm_hash],
    ["drill puts", record.drill_puts.id, "puts", record.puts.wasm_hash],
    ...(w ? [["writer account", w.id, "writer", w.wasm_hash]] : []),
  ]) {
    const deployed = sha(execFileSync("stellar", ["contract", "fetch", "--id", id, "--network", "testnet"], {
      timeout: 120_000,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 1 << 24,
    }));
    const kept = sha(readFileSync(new URL(`deployments/wasm/${file}.wasm`, root)));
    check(deployed === kept && kept === hash, `${name} on chain is deployments/wasm/${file}.wasm`,
      `deployed ${deployed.slice(0, 16)}`);
    const local = sha(readFileSync(new URL(`${CONTRACT_DIR}/${file}.wasm`, root)));
    const here = builds.other_hosts[host]?.[file];
    if (here && local !== deployed) {
      check(local === here, `${name} your build is the ${host} build of this source`, `local ${local.slice(0, 16)}`);
      console.log(`note  ${name} is deployed from a ${builds.deployed_build} build, which ${host} does not reproduce byte for byte. CI on ${builds.deployed_build} compares it with the chain: ${builds.ci}`);
    } else {
      check(local === deployed, `${name} your build is the deployed code`,
        `deployed ${deployed.slice(0, 16)} local ${local.slice(0, 16)}`);
    }
  }
}

async function main() {
  if (process.argv.includes("--code")) return code();
  // demo.sh writes the last section only after every step has passed
  if (!record.demo) {
    check(false, `${path} is incomplete: ops/demo.sh is still running or stopped before the end`);
    return;
  }
  console.log("transactions (Horizon testnet)");
  const hashed = record.steps.filter((s) => s.hash);
  check(hashed.length > 10, "the record has transactions", `${hashed.length}`);
  for (const s of hashed) {
    const res = await fetch(`${HORIZON}/transactions/${s.hash}`, { signal: AbortSignal.timeout(30_000) });
    const tx = res.ok ? await res.json() : null;
    check(tx?.successful === true, s.step, s.hash);
  }

  const measured = JSON.parse(readFileSync(new URL("deployments/measurements.json", root)));
  console.log("\nmeasured resources (ops/measure.sh)");
  for (const [name, m] of Object.entries(measured)) {
    if (!m.hash) continue;
    const res = await fetch(`${HORIZON}/transactions/${m.hash}`, { signal: AbortSignal.timeout(30_000) });
    const tx = res.ok ? await res.json() : null;
    check(tx?.successful === true && Number(tx.fee_charged) === m.fee_charged_stroops,
      `${name}: ${m.instructions} instructions, ${m.fee_charged_stroops} stroops`, m.hash);
  }

  code();

  console.log("\nBitcoin (two public APIs, compared)");
  const { id: headers, checkpoint } = record.headers;
  check((await headerAt(checkpoint.height)) === checkpoint.header && (await hashAt(checkpoint.height)) === checkpoint.hash,
    `checkpoint is mainnet block ${checkpoint.height}`, checkpoint.hash);
  const tip = view(headers, "tip");
  check(tip.height > checkpoint.height, "the header chain advanced", `tip ${tip.height}`);
  // every height for a short chain, a spread of 24 for a long one
  const span = tip.height - checkpoint.height;
  const stride = Math.max(1, Math.ceil(span / 24));
  const heights = [];
  for (let h = tip.height; h > checkpoint.height; h -= stride) heights.push(h);
  let matching = 0;
  for (const h of heights) {
    if (flip(view(headers, "header", "--height", String(h)).hash) === (await hashAt(h))) matching++;
  }
  check(matching === heights.length, "contract blocks are mainnet blocks", `${matching} of ${heights.length} checked`);

  console.log("\nsettlement");
  const { payments, put_exercised, put_left_sold, drill_put_reclaimed } = record.demo;
  const put = view(record.puts.id, "put", "--id", String(put_exercised));
  const paid = payments[0];
  const proof = await proofOf(paid.txid);
  check(proof.height === paid.height, "the payment is in mainnet", `${paid.txid} at ${proof.height}`);
  check(put.status === 2 && put.holder === record.accounts.holder, "put A is exercised, to the recorded holder");
  check(put.btc_script === paid.script && BigInt(paid.value) >= BigInt(put.sats), "the payment covers put A",
    `${paid.value} sats, asked ${put.sats}`);
  check(put.bought_height < paid.height && paid.height <= put.expiry_height, "the payment's block is above the tip the contract held at purchase, and before expiry");
  check(view(record.puts.id, "put", "--id", String(put_left_sold)).status === 1, "put B (wrong amount) is still sold");
  check(view(record.drill_puts.id, "put", "--id", String(drill_put_reclaimed)).status === 3, "the drill put is reclaimed");

  console.log("\nput on sale");
  const { price, put_on_sale: sale } = record.demo;
  if (!price || !sale) {
    check(false, "the record has a BTC price and a put on sale");
    return;
  }
  const offered = view(record.puts.id, "put", "--id", String(sale.id));
  check(offered.status === 0 || offered.status === 1, "the put near the market is on sale or bought",
    `put ${sale.id} is ${["on sale", "bought"][offered.status] ?? `status ${offered.status}`}`);
  check(
    offered.writer === record.accounts.writer && offered.btc_script === sale.btc_script &&
      String(offered.sats) === String(sale.sats) && String(offered.strike) === sale.strike &&
      String(offered.premium) === sale.premium && offered.expiry_height === sale.expiry_height,
    "its terms are as recorded",
    `${sale.sats} sats, strike ${sale.strike}, premium ${sale.premium}, expiry block ${sale.expiry_height}`,
  );
  check(p2wpkhAddress(sale.btc_script) === sale.btc_address, "its Bitcoin address matches the script", sale.btc_address);

  console.log("\nfloor of every demo put against the recorded BTC price");
  const [first, second] = price.sources.map((s) => s.usd);
  check(price.sources.length === 2 && Math.abs(first - second) / first < 0.01, "two price sources agree",
    `${first} and ${second} USD at ${price.at}, block ${price.block_height}`);
  for (const [label, contract, id] of [
    ["put A", record.puts.id, put_exercised],
    ["put B", record.puts.id, put_left_sold],
    ["drill put", record.drill_puts.id, drill_put_reclaimed],
    ["put on sale", record.puts.id, sale.id],
  ]) {
    const p = view(contract, "put", "--id", String(id));
    const floor = Number(p.strike) / 1e7 / (Number(p.sats) / 1e8);
    check(floor < price.btc_usd && floor > price.btc_usd / 2, `${label} floor is below the price and above half of it`,
      `floor ${floor.toFixed(0)} USD per BTC, BTC ${price.btc_usd} USD`);
  }

  if (record.long_puts) longPuts(record.long_puts);
  if (record.writer_account) await writerAccount(record.writer_account);
  if (path === "deployments/testnet.json") recordedFigures();

  const config = view(record.puts.id, "config");
  check(config.cash === record.cash.sac && config.headers === headers, "puts uses testnet USDC and this header chain");
  check(
    config.min_conf === record.puts.min_conf && String(config.max_open_strike) === record.puts.max_open_strike &&
      Number(config.challenge_secs) === record.puts.challenge_secs,
    "puts limits are as recorded",
    `min_conf ${config.min_conf}, cap ${config.max_open_strike}, challenge ${config.challenge_secs} s`,
  );
}

/** deployments/recorded.json is what the pages show before testnet answers: it has to say what the chain says. */
function recordedFigures() {
  console.log("\nfigures the app shows before testnet answers");
  const rec = JSON.parse(readFileSync(new URL("deployments/recorded.json", root)));
  check(rec.puts_id === record.puts.id && rec.puts.length > 0, "they are of the recorded put contract", `${rec.puts.length} puts at ${rec.at}`);
  const count = Number(view(record.puts.id, "count"));
  const now = [];
  for (let start = 1; start <= count; start += 20) now.push(...view(record.puts.id, "puts", "--start", String(start), "--limit", "20"));
  const terms = (p) => [p.writer, p.sats, p.strike, p.premium, p.expiry_height, p.btc_script].join();
  const wrong = rec.puts.filter((r) => {
    const p = now.find((x) => String(x.id) === String(r.id));
    return !p || terms(p) !== terms(r) || (r.status >= 2 && p.status !== r.status);
  });
  check(wrong.length === 0, "every recorded put is as the contract holds it", wrong.map((p) => `put ${p.id}`).join(", "));
  const w = record.writer_account;
  if (w) check(rec.writer?.id === w.id && view(w.id, "owner") === rec.writer.owner, "the recorded owner key is the account's");
}

/** The put writer owned by an ML-DSA-65 key, with a delegate: who signed what, read from the ledger. */
async function writerAccount(w) {
  console.log("\nwriter account with a post-quantum owner and a limited delegate");
  const sum = (b) => createHash("sha256").update(b).digest("hex");
  const owner = Buffer.from(view(w.id, "owner"), "hex");
  check(owner.length === 1952 && sum(owner) === w.owner_key_sha256, "its owner is the recorded ML-DSA-65 key", `${owner.length} bytes`);

  check(view(w.id, "puts") === record.puts.id, "it can write only on the recorded puts contract", record.puts.id);

  let owned = 0;
  let delegated = 0;
  let rungs = 0;
  for (const s of w.steps.filter((x) => x.hash)) {
    const res = await fetch(`${HORIZON}/transactions/${s.hash}`, { signal: AbortSignal.timeout(30_000) });
    const tx = res.ok ? await res.json() : null;
    check(tx?.successful === true, s.step, s.hash);
    if (!tx) continue;
    const envelope = JSON.parse(execFileSync("stellar", ["xdr", "decode", "--type", "TransactionEnvelope", "--input", "single-base64"], {
      input: tx.envelope_xdr, encoding: "utf8", timeout: 30_000, maxBuffer: 1 << 24,
    }));
    const { auth, host_function } = envelope.tx.tx.operations[0].body.invoke_host_function ?? {};
    const call = host_function?.invoke_contract;
    if (call?.contract_address === w.id && call.function_name === "offer") rungs += call.args[0].vec.length;
    for (const { credentials } of auth ?? []) {
      const own = credentials.address_v2;
      const by = credentials.address_with_delegates;
      if (own?.address === w.id && own.signature.bytes?.length === 2 * 3309) owned++;
      if (by?.address_credentials.address === w.id && by.address_credentials.signature === "void" &&
        by.delegates.length === 1 && by.delegates[0].address === w.delegate) delegated++;
    }
  }
  check(owned === 2, "the mandate and one put carry a 3,309 byte ML-DSA-65 signature", `${owned}`);
  check(delegated === 2 && rungs === 4, "a ladder of four puts and a cancel carry only the delegate's signature", `${delegated}`);

  const { settled, on_sale, cancelled, owner: direct } = w.puts;
  const put = (id) => view(record.puts.id, "put", "--id", String(id));
  const paid = settled.map(put);
  const [sale, back] = [on_sale, cancelled].map(put);
  const ladder = [...paid, sale, back];
  check([...ladder, put(direct)].every((p) => p.writer === w.id), "the account is the writer of all five puts");
  check(back.status === 4, `put ${cancelled} was cancelled by the delegate`);
  check(ladder.every((p) => BigInt(p.strike) * 100_000_000n <= BigInt(w.mandate.max_price) * BigInt(p.sats) &&
    BigInt(p.premium) * 10_000n >= BigInt(p.strike) * BigInt(w.mandate.min_premium_bps) &&
    Number(p.sell_by) <= w.mandate.valid_until && p.expiry_height <= w.mandate.last_expiry_height),
    "every put of the ladder is inside the signed mandate");
  check(new Set(ladder.map((p) => p.btc_script)).size === 4 && new Set(w.payments.map((p) => p.txid)).size === 2,
    "every put has its own Bitcoin address, and each settled one its own payment");
  for (const [i, p] of paid.entries()) {
    const pay = w.payments[i];
    const proof = await proofOf(pay.txid);
    check(p.status === 2 && p.holder === w.holders[i], `put ${settled[i]} is exercised, to its own holder`, p.holder);
    check(proof.height === pay.height && p.bought_height < proof.height && proof.height <= p.expiry_height,
      "its Bitcoin payment is in mainnet, after the purchase and before expiry", `${pay.txid} at ${proof.height}`);
  }
}

main()
  .catch((e) => check(false, "verification could not finish", e.message))
  .finally(() => {
    console.log(failed ? `\n${failed} check(s) failed` : "\nevery floor check holds");
    process.exit(failed ? 1 : 0);
  });
