#!/usr/bin/env node
// A put settled by the team's own bitcoin, not by a stranger's payment.
//
//   node ops/own-payment.mjs setup    fresh accounts and Bitcoin address; write and buy a 5,000 sat put
//   node ops/own-payment.mjs          once the address is paid: wait for 6 confirmations, relay, prove,
//                                     read back the holder's balance
//
// Add --rehearsal to both to run the same code on a put whose address is a
// stranger's, paid in a block the contract has not been given yet.
//
// It works on the first version of the contracts (deployments/first-version), where the put lives.
// It never sends bitcoin. Exit 1: no payment the put accepts, nothing proven.
// Exit 3: a payment is in the mempool, run again when it is mined.
// Needs node 22 and stellar CLI 30. Keys only under .stellar/ (gitignored).
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { both, hashAt, headersFrom, proofOf, SOURCES, tipHeight } from "./btc.mjs";
import { p2wpkhAddress } from "./btc-address.mjs";
import { prove } from "./btc-spend.mjs";
import { market, terms } from "./price.mjs";

const SATS = 5000;
const TERM = 1008; // about 7 days of blocks
const HORIZON = "https://horizon-testnet.stellar.org";
const SOLD = 1;
const EXERCISED = 2;

/** The first output of these transactions that settles `put`, or why none does. */
export function match(txs, put) {
  const refused = [];
  for (const t of txs) {
    for (const [vout, [script, value]] of t.vout.entries()) {
      if (script !== put.btc_script) continue;
      const at = `${t.txid}:${vout} in block ${t.height}`;
      if (value < put.sats) refused.push(`${at} pays ${value} sats, the put needs ${put.sats}`);
      else if (t.height <= put.bought_height) refused.push(`${at} was mined before the put was bought`);
      else if (t.height > put.expiry_height) refused.push(`${at} was mined after the last block ${put.expiry_height}`);
      else return { txid: t.txid, vout, height: t.height, value, refused };
    }
  }
  return { refused };
}
{
  const put = { btc_script: "aa", sats: 5000, bought_height: 100, expiry_height: 200 };
  const tx = (height, script, value) => [{ txid: "t", height, vout: [[script, value]] }];
  assert.equal(match(tx(101, "aa", 5000), put).txid, "t");
  assert.equal(match(tx(200, "aa", 5000), put).txid, "t");
  for (const bad of [tx(101, "aa", 4999), tx(101, "bb", 5000), tx(100, "aa", 5000), tx(201, "aa", 5000)]) {
    assert.equal(match(bad, put).txid, undefined, JSON.stringify(bad));
  }
}

const root = new URL("..", import.meta.url);
const record = JSON.parse(readFileSync(new URL("deployments/first-version/testnet.json", root)));
const sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));

const rehearsal = process.argv.includes("--rehearsal");
const dir = fileURLToPath(new URL(`.stellar/own-payment/${rehearsal ? "rehearsal" : "own"}`, root));
const file = rehearsal ? `${dir}/record.json` : fileURLToPath(new URL("deployments/first-version/own-payment.json", root));

/** Runs the stellar CLI with this run's own keys. Returns stdout and the hash of what it sent. */
function stellar(...args) {
  const run = spawnSync("stellar", ["--config-dir", dir, ...args], { encoding: "utf8", timeout: 180_000 });
  if (run.status !== 0) throw new Error(`stellar ${args.slice(0, 6).join(" ")}: ${run.stderr.slice(-600)}`);
  const hash = [...run.stderr.matchAll(/Signing transaction: ([0-9a-f]{64})/g)].pop()?.[1];
  return { out: run.stdout.trim(), hash };
}
const steps = [];
function send(step, source, id, ...call) {
  const { out, hash } = stellar("contract", "invoke", "--id", id, "--source", source, "--network", "testnet", "--send=yes", "--", ...call);
  assert(hash, `no transaction hash for: ${step}`);
  steps.push({ step, hash });
  console.log(`  ${step}\n      ${hash}`);
  return { result: out ? JSON.parse(out) : null, hash };
}
/** A read, tried again when the public RPC is busy: it must not stop a run after the payout. */
function view(id, ...call) {
  for (let i = 1; ; i++) {
    try {
      return JSON.parse(stellar("contract", "invoke", "--id", id, "--source", "relayer", "--network", "testnet", "--send=no", "--", ...call).out);
    } catch (e) {
      if (i === 4) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 3000);
    }
  }
}
const address = (name) => stellar("keys", "address", name).out;

/** Gives the header contract every block up to `to`. Blocks it already has are skipped. */
async function relay(to) {
  const tip = view(record.headers.id, "tip");
  if (tip.height >= to) return tip;
  const from = tip.height - 5; // a few known blocks first, in case the last one was replaced
  for (let first = from; first <= to; first += 100) {
    const last = Math.min(to, first + 99);
    const headers = (await headersFrom(first, last)).join("");
    send(`relay blocks ${first} to ${last}`, "relayer", record.headers.id, "submit", "--headers", headers);
  }
  return view(record.headers.id, "tip");
}

async function usdc(who, amount) {
  const [code, issuer] = record.cash.asset.split(":");
  stellar("tx", "new", "change-trust", "--line", record.cash.asset, "--source", who, "--network", "testnet");
  const q = new URLSearchParams({
    source_assets: "native", destination_asset_type: "credit_alphanum4", destination_asset_code: code,
    destination_asset_issuer: issuer, destination_amount: (Number(amount) / 1e7).toFixed(7),
  });
  const best = (await (await fetch(`${HORIZON}/paths/strict-receive?${q}`)).json())._embedded.records[0];
  assert(best, "the testnet DEX offers no USDC right now");
  stellar("tx", "new", "path-payment-strict-receive", "--source", who, "--network", "testnet",
    "--send-asset", "native", "--send-max", String(Math.ceil(Number(best.source_amount) * 1.2 * 1e7)),
    "--destination", address(who), "--dest-asset", record.cash.asset, "--dest-amount", String(amount));
}

/** An ordinary payment of a stranger in the block at `height`. */
async function strangers(height) {
  for (const txid of (await both(`/block/${await hashAt(height)}/txids`, "json")).slice(1, 300)) {
    const tx = await both(`/tx/${txid}`, "json", (t) => ({ size: t.size, vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value]) }));
    const out = tx.vout.find(([type, , v]) => type === "v0_p2wpkh" && v >= 20_000 && v <= 40_000);
    if (out && tx.size < 1000 && tx.vout.filter((o) => o[1] === out[1]).length === 1) return { script: out[1], sats: out[2] };
  }
  throw new Error(`no suitable payment in block ${height}`);
}

async function setup() {
  assert(!existsSync(dir), `${dir} exists: this put is already set up, see ${file}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(`${dir}/config.toml`, "[settings]\ndotenv_parent_resolution = false\n");
  for (const name of ["writer", "holder", "relayer"]) stellar("keys", "generate", name, "--network", "testnet", "--fund");

  const seen = view(record.headers.id, "tip").height;
  const tip = await tipHeight();
  let script, sats = SATS;
  if (rehearsal) {
    assert(tip > seen, `the contract is at Bitcoin's tip ${tip}: wait for a block and run again`);
    ({ script, sats } = await strangers(seen + 1));
  } else {
    const key = `${dir}/btc.key`;
    script = JSON.parse(execFileSync("node", ["ops/btc-address.mjs", key], { cwd: root, encoding: "utf8" })).script;
    prove(key, script);
    console.log("  signed a dummy spend with the new Bitcoin key and verified it");
    await relay(tip);
  }

  const price = await market();
  price.floor_usd = Math.ceil((price.btc_usd * 1.12) / 1000) * 1000; // above spot: the holder should exercise
  const t = terms(price, sats, TERM);
  await usdc("writer", t.strike);
  await usdc("holder", t.premium);

  const now = Math.floor(Date.now() / 1000);
  const written = send(`writer offers ${sats} sats at ${price.floor_usd} USD per BTC`, "writer", record.puts.id, "write",
    "--writer", address("writer"), "--sats", String(sats), "--strike", t.strike, "--premium", t.premium,
    "--btc_script", script, "--sell_by", String(now + 3600), "--expiry_height", String(tip + TERM));
  const id = Number(written.result);
  send("holder buys it", "holder", record.puts.id, "buy", "--id", String(id), "--holder", address("holder"));
  const put = view(record.puts.id, "put", "--id", String(id));
  assert.equal(put.status, SOLD);

  const out = {
    what: rehearsal ? "rehearsal on a stranger's payment" : "a put to be settled with the team's own bitcoin, not a customer's",
    puts: record.puts.id, headers: record.headers.id, put: id,
    writer: address("writer"), holder: address("holder"),
    btc_address: p2wpkhAddress(script), btc_script: script,
    sats, strike: t.strike, premium: t.premium, floor_usd: price.floor_usd,
    price: { btc_usd: price.btc_usd, at: price.at, sources: price.sources },
    bought_height: put.bought_height, expiry_height: put.expiry_height, steps,
  };
  writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log(`put ${id} sold. Pay ${sats} sats to ${out.btc_address}, mined after block ${put.bought_height} and no later than ${put.expiry_height}.`);
}

/** Confirmed payments to the address, the same from two sources; then what is only in the mempool. */
async function payments(addr) {
  const confirmed = await both(`/address/${addr}/txs/chain`, "json", (l) =>
    l.map((t) => ({ txid: t.txid, height: t.status.block_height, vout: t.vout.map((o) => [o.scriptpubkey, o.value]) }))
      .sort((a, b) => a.txid.localeCompare(b.txid)));
  const res = await fetch(`${SOURCES[1]}/address/${addr}/txs/mempool`, { signal: AbortSignal.timeout(30_000) });
  assert(res.ok, `mempool: ${res.status}`);
  return { confirmed, pending: (await res.json()).map((t) => t.txid) };
}

async function settle() {
  assert(existsSync(file), `${file} is missing: run setup first`);
  assert(existsSync(dir), `${dir} is missing: the keys of this put stay in the checkout that ran setup`);
  const own = JSON.parse(readFileSync(file));
  const put = view(own.puts, "put", "--id", String(own.put));
  assert.equal(put.btc_script, own.btc_script, "the put on chain pays another address");
  assert.equal(p2wpkhAddress(put.btc_script), own.btc_address);
  assert.equal(Number(put.sats), own.sats, "the put on chain asks another amount");
  assert.equal(put.holder, address("holder"), "the put has another holder");
  if (put.status === EXERCISED) return console.log(`put ${own.put} is already exercised`);
  assert.equal(put.status, SOLD, `put ${own.put} is not in the sold state`);

  const { confirmed, pending } = await payments(own.btc_address);
  const found = match(confirmed, put);
  for (const why of found.refused) console.log(`refused: ${why}`);
  if (!found.txid) {
    if (pending.length) {
      console.log(`in the mempool, not mined: ${pending.join(" ")}. Run again after a block.`);
      process.exit(3);
    }
    console.log(`refused: no payment of ${put.sats} sats to ${own.btc_address} in blocks ${put.bought_height + 1} to ${put.expiry_height}. Nothing proven.`);
    process.exit(1);
  }
  console.log(`payment ${found.txid}:${found.vout}, ${found.value} sats, block ${found.height}`);

  const last = found.height + put.conf - 1;
  for (let tip = await tipHeight(); tip < last; tip = await tipHeight()) {
    console.log(`  ${new Date().toISOString()} ${tip - found.height + 1} of ${put.conf} confirmations`);
    await sleep(60);
  }
  await relay(await tipHeight());
  const balance = () => BigInt(view(record.cash.sac, "balance", "--id", own.holder));
  const before = balance();
  const p = await proofOf(found.txid);
  assert.equal(p.height, found.height, "the payment moved to another block, run again");
  const paid = send("prove the payment, pay the holder", "relayer", own.puts, "exercise", "--id", String(own.put),
    "--tx", p.tx, "--branch", JSON.stringify(p.branch), "--pos", String(p.pos), "--height", String(p.height),
    "--coinbase", p.coinbase, "--coinbase_branch", JSON.stringify(p.coinbaseBranch));
  const after = balance();
  assert.equal(after - before, BigInt(put.strike), "the holder's balance did not rise by the strike");
  assert.equal(view(own.puts, "put", "--id", String(own.put)).status, EXERCISED);
  console.log(`holder's USDC: ${Number(before) / 1e7} to ${Number(after) / 1e7}. Put ${own.put} is exercised.`);

  own.settled = {
    at: new Date().toISOString(), txid: found.txid, vout: found.vout, height: found.height, value: found.value,
    payout_tx: paid.hash, holder_usdc_before: String(before), holder_usdc_after: String(after),
  };
  own.steps.push(...steps);
  writeFileSync(file, JSON.stringify(own, null, 2) + "\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await (process.argv[2] === "setup" ? setup() : settle());
}
