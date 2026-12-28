#!/usr/bin/env node
// Read-only check of a deployment record against Stellar testnet and Bitcoin
// mainnet. No keys. Needs node 22, stellar CLI 30 and a local contract build.
// Exit 1 on any mismatch.
//
//   node scripts/verify.mjs [deployments/testnet.json]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { flip, headerAt, hashAt, proofOf } from "./btc.mjs";
import { p2wpkhAddress } from "./btc-address.mjs";

const HORIZON = "https://horizon-testnet.stellar.org";
const root = new URL("..", import.meta.url);
const path = process.argv[2] ?? "deployments/testnet.json";
const record = JSON.parse(readFileSync(new URL(path, root)));

let failed = 0;
function check(ok, label, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}${detail ? `  ${detail}` : ""}`);
}

function stellar(args) {
  return execFileSync("stellar", args, {
    encoding: "utf8",
    timeout: 120_000,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 1 << 24,
  }).trim();
}

/** Simulates a view. A public key is enough as the source, nothing is signed. */
const view = (id, ...args) =>
  JSON.parse(
    stellar(["contract", "invoke", "--id", id, "--source-account", record.accounts.deployer,
      "--network", "testnet", "--send=no", "--", ...args]),
  );

async function main() {
  // demo.sh writes the last section only after every step has passed
  if (!record.demo) {
    check(false, `${path} is incomplete: scripts/demo.sh is still running or stopped before the end`);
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
  console.log("\nmeasured resources (scripts/measure.sh)");
  for (const [name, m] of Object.entries(measured)) {
    if (!m.hash) continue;
    const res = await fetch(`${HORIZON}/transactions/${m.hash}`, { signal: AbortSignal.timeout(30_000) });
    const tx = res.ok ? await res.json() : null;
    check(tx?.successful === true && Number(tx.fee_charged) === m.fee_charged_stroops,
      `${name}: ${m.instructions} instructions, ${m.fee_charged_stroops} stroops`, m.hash);
  }

  console.log("\ncontract code (compared with target/, built by: stellar contract build)");
  for (const [name, id, file, hash] of [
    ["headers", record.headers.id, "headers", record.headers.wasm_hash],
    ["puts", record.puts.id, "puts", record.puts.wasm_hash],
    ["drill puts", record.drill_puts.id, "puts", record.puts.wasm_hash],
  ]) {
    const local = createHash("sha256")
      .update(readFileSync(new URL(`target/wasm32v1-none/release/${file}.wasm`, root)))
      .digest("hex");
    const fetched = execFileSync("stellar", ["contract", "fetch", "--id", id, "--network", "testnet"], {
      timeout: 120_000,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 1 << 24,
    });
    const deployed = createHash("sha256").update(fetched).digest("hex");
    check(deployed === local && local === hash, `${name} deployed code is the local build`,
      `deployed ${deployed.slice(0, 16)} local ${local.slice(0, 16)}`);
  }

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

  const config = view(record.puts.id, "config");
  check(config.cash === record.cash.sac && config.headers === headers, "puts uses testnet USDC and this header chain");
  check(
    config.min_conf === record.puts.min_conf && String(config.max_open_strike) === record.puts.max_open_strike &&
      Number(config.challenge_secs) === record.puts.challenge_secs,
    "puts limits are as recorded",
    `min_conf ${config.min_conf}, cap ${config.max_open_strike}, challenge ${config.challenge_secs} s`,
  );
}

main()
  .catch((e) => check(false, "verification could not finish", e.message))
  .finally(() => {
    console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
    process.exit(failed ? 1 : 0);
  });
