#!/usr/bin/env node
// What the pages show before testnet answers: every put and the writer account,
// read from the contracts in deployments/testnet.json into deployments/recorded.json.
//
//   node ops/snapshot.mjs      needs node 22 and stellar CLI 30, signs nothing
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const record = JSON.parse(readFileSync(new URL("deployments/testnet.json", root)));

function view(id, ...args) {
  for (let i = 1; ; i++) {
    try {
      return JSON.parse(execFileSync("stellar", ["contract", "invoke", "--id", id, "--source-account", record.accounts.deployer,
        "--network", "testnet", "--send=no", "--", ...args], { encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] }));
    } catch (e) {
      if (i === 4) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 3000);
    }
  }
}

const count = Number(view(record.puts.id, "count"));
const puts = [];
for (let start = 1; start <= count; start += 20) puts.push(...view(record.puts.id, "puts", "--start", String(start), "--limit", "20"));
const tip = view(record.headers.id, "tip");
const w = record.writer_account;
const out = {
  at: new Date().toISOString(),
  puts_id: record.puts.id,
  headers_tip: { height: tip.height, time: Number(tip.time) },
  puts,
  writer: w && {
    id: w.id,
    owner: view(w.id, "owner"),
    mandate: view(w.id, "mandate"),
    usdc: view(record.cash.sac, "balance", "--id", w.id),
  },
};
writeFileSync(new URL("deployments/recorded.json", root), JSON.stringify(out) + "\n");
console.log(`recorded ${puts.length} puts and the writer account at ${out.at}`);
