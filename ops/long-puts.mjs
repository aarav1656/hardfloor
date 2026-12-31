#!/usr/bin/env node
// Two puts that stay on sale for about 29 days, the length of Bitcoin's 4,320 block
// buying limit allows. One is written by the demo writer, one by the writer account
// with the owner's ML-DSA-65 signature, which is not bound by the mandate's end date.
// Each holds its whole strike and has a Bitcoin address whose key we keep. The premium
// follows the listed ask for the same floor and month. A second run cancels the unsold
// long puts of the record and writes them again at the new price.
//
//   node ops/long-puts.mjs <writer dir> <demo dir>    recorded in deployments/testnet.json
//
// <writer dir> is the .stellar/writer-* directory ops/writer.mjs made, <demo dir> the
// .stellar/demo-* one of ops/demo.sh. Needs node 24.8 and "npm ci" in web/. Testnet only.
import assert from "node:assert";
import { createPrivateKey, sign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { listed, listedTerms, market } from "./price.mjs";

const root = new URL("..", import.meta.url);
const sdk = createRequire(new URL("web/package.json", root))("@stellar/stellar-sdk");
const { Address, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } = sdk;

const [writerDir, demoDir] = process.argv.slice(2);
assert(writerDir && demoDir, "usage: node ops/long-puts.mjs <writer dir> <demo dir>");
const file = new URL("deployments/testnet.json", root);
const record = JSON.parse(readFileSync(file));
const PUTS = record.puts.id;
const CASH = record.cash.sac;
const ACCOUNT = record.writer_account.id;
const server = new rpc.Server(record.rpc);
const AUTH = Buffer.from("hardfloor writer auth v1");
const DAY = 86_400;
const SALE_DAYS = 29;
const BLOCKS = 4300; // buy refuses an expiry more than 4,320 blocks above the header tip

const eoa = Keypair.fromSecret(execFileSync("stellar", ["--config-dir", demoDir, "keys", "secret", "writer"], { cwd: root, encoding: "utf8" }).trim());
const payer = Keypair.fromSecret(readFileSync(new URL(`${writerDir}/payer.key`, root), "utf8").trim());
const owner = createPrivateKey(readFileSync(new URL(`${writerDir}/owner.pem`, root)));
assert.equal(eoa.publicKey(), record.accounts.writer, "the demo writer is the one in the record");

const addr = (a) => new Address(a).toScVal();
const num = (v, type) => nativeToScVal(BigInt(v), { type });
const bytes = (h) => xdr.ScVal.scvBytes(Buffer.from(h, "hex"));
const invoke = (contract, fn, args, auth) => Operation.invokeContractFunction({ contract, function: fn, args, auth });

async function busy(read) {
  for (let i = 1; ; i++) {
    try {
      return await read();
    } catch (e) {
      if (i === 6 || !/queue full|retry later|429|503|fetch failed|timeout/i.test(`${e.message} ${e.code}`)) throw e;
      await new Promise((ok) => setTimeout(ok, i * 3000));
    }
  }
}
async function build(source, op) {
  const account = await busy(() => server.getAccount(source.publicKey()));
  return new TransactionBuilder(account, { fee: "2000000", networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(180).build();
}
const simulate = async (source, op) => busy(async () => server.simulateTransaction(await build(source, op)));
async function view(contract, fn, args = []) {
  const sim = await simulate(payer, invoke(contract, fn, args));
  if (sim.error) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}
async function send(source, op) {
  let tx = rpc.assembleTransaction(await build(source, op), await busy(async () => {
    const sim = await simulate(source, op);
    if (sim.error) throw new Error(sim.error);
    return sim;
  })).build();
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  assert.equal(sent.status, "PENDING", JSON.stringify(sent.errorResult ?? sent.status));
  for (let i = 0; i < 60; i++) {
    const r = await busy(() => server.getTransaction(sent.hash));
    if (r.status === "SUCCESS") return { hash: sent.hash, id: Number(scValToNative(r.returnValue)) };
    assert.notEqual(r.status, "FAILED", `${sent.hash} failed on the ledger`);
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error(`${sent.hash} has no final result`);
}
/** The write with the account's authorization signed by the owner's ML-DSA-65 key. */
async function ownerSigned(fn, args) {
  const sim = await simulate(payer, invoke(PUTS, fn, args));
  if (sim.error) throw new Error(sim.error);
  const until = sim.latestLedger + 200;
  const auth = await Promise.all(sim.result.auth.map((entry) =>
    sdk.authorizeEntry(entry, (_, payload) => ({ signatureScVal: bytes(sign(null, payload, { key: owner, context: AUTH }).toString("hex")) }),
      until, Networks.TESTNET)));
  return invoke(PUTS, fn, args, auth);
}

const tip = (await view(record.headers.id, "tip")).height;
const spot = await market();
const price = { ...spot, ...(await listed(spot.btc_usd, SALE_DAYS)), block_height: tip };
const sellBy = Math.floor(Date.now() / 1000) + SALE_DAYS * DAY;
const expiry = tip + BLOCKS;
const cash = (who) => view(CASH, "balance", [addr(who)]);
const bitcoin = (n) => JSON.parse(execFileSync("node", ["ops/btc-address.mjs", `${demoDir}/btc-long-${stamp}-${n}.key`], { cwd: root, encoding: "utf8" }));

for (const old of record.long_puts?.puts ?? []) {
  const id = [num(old.id, "u64")];
  if ((await view(PUTS, "put", id)).status !== 0) continue;
  const done = old.writer === ACCOUNT ? await send(payer, await ownerSigned("cancel", id)) : await send(eoa, invoke(PUTS, "cancel", id));
  assert.equal((await view(PUTS, "put", id)).status, 4, `put ${old.id} is cancelled`);
  console.log(`put ${old.id} cancelled, its strike is back with the writer, tx ${done.hash}`);
}

const stamp = Date.now();
const long = [];
for (const [n, who, sats] of [[1, "demo writer", 40_000], [2, "writer account", 30_000]]) {
  const t = listedTerms(price, sats);
  const btc = bitcoin(n);
  const writer = n === 1 ? eoa.publicKey() : ACCOUNT;
  const args = [addr(writer), num(t.sats, "u64"), num(t.strike, "i128"), num(t.premium, "i128"), bytes(btc.script), num(sellBy, "u64"), nativeToScVal(expiry, { type: "u32" })];
  const before = await cash(writer);
  const done = n === 1 ? await send(eoa, invoke(PUTS, "write", args)) : await send(payer, await ownerSigned("write", args));
  assert.equal(before - (await cash(writer)), BigInt(t.strike), `${who} locked the whole strike`);
  const put = await view(PUTS, "put", [num(done.id, "u64")]);
  assert.equal(put.status, 0, "the put is on sale");
  assert.equal(put.writer, writer);
  assert.equal(put.expiry_height, expiry);
  assert.equal(put.sell_by, BigInt(sellBy));
  long.push({ id: done.id, writer, who, btc_address: btc.address, btc_script: btc.script, ...t, sell_by: sellBy, expiry_height: expiry, tx: done.hash });
  console.log(`put ${done.id} by the ${who}: ${t.sats} sats, strike ${t.strike}, premium ${t.premium}, tx ${done.hash}`);
}
record.long_puts = { written_at: new Date().toISOString(), header_tip: tip, price, puts: long };
writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
execFileSync("node", ["ops/snapshot.mjs"], { cwd: root, stdio: "inherit" });
