#!/usr/bin/env node
// A put writer whose money answers to two keys, played on Stellar testnet
// against the contracts already in deployments/testnet.json.
//
//   node ops/writer.mjs            play; the record goes to .stellar/writer.json
//   node ops/writer.mjs --record   the same, recorded in deployments/testnet.json
//
// The owner is an ML-DSA-65 key (post-quantum, FIPS 204) and signs a mandate. A
// plain Stellar account is the delegate: with one signature it offers a ladder of
// puts, each with its own size, floor and last block. It cancels one and is
// refused everything else. Two holders then buy a put each, and each is settled
// by its own real Bitcoin mainnet payment. Those payments are strangers', not the
// holders'.
//
// Needs node 24.8, stellar CLI 30 and "npm ci" in web/. Keys go only to
// .stellar/ (gitignored). Testnet only.
import assert from "node:assert";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { both, hashAt, headersFrom, proofOf, tipHeight } from "./btc.mjs";
import { market, terms } from "./price.mjs";

const root = new URL("..", import.meta.url);
const sdk = createRequire(new URL("web/package.json", root))("@stellar/stellar-sdk");
const { Address, Asset, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } = sdk;

const HORIZON = "https://horizon-testnet.stellar.org";
const PASS = Networks.TESTNET;
const AUTH = Buffer.from("hardfloor writer auth v1");
const KEY = Buffer.from("hardfloor writer key v1");
const WEEK = 1008; // blocks
const CONF = 6;
const file = new URL("deployments/testnet.json", root);
const record = JSON.parse(readFileSync(file));
const PUTS = record.puts.id;
const HEADERS = record.headers.id;
const CASH = record.cash.sac;
const server = new rpc.Server(record.rpc);

const addr = (a) => new Address(a).toScVal();
const num = (v, type) => nativeToScVal(BigInt(v), { type });
const u32 = (v) => nativeToScVal(v, { type: "u32" });
const bytes = (b) => xdr.ScVal.scvBytes(typeof b === "string" ? Buffer.from(b, "hex") : b);
const list = (l) => xdr.ScVal.scvVec(l.map(bytes));
const struct = (o) =>
  xdr.ScVal.scvMap(Object.keys(o).sort().map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: o[k] })));

/** Repeats a read the public RPC was too busy to answer. Never used for a send. */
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
const simulate = (tx) => busy(() => server.simulateTransaction(tx));

const steps = [];
function note(step, more) {
  steps.push({ step, ...more });
  console.log(`  ${step}\n      ${more.hash ?? `refused, ${more.refused}`}`);
}

async function settled(hash) {
  for (let i = 0; i < 60; i++) {
    const r = await busy(() => server.getTransaction(hash));
    if (r.status === "SUCCESS") return r;
    if (r.status === "FAILED") throw new Error(`${hash} failed on the ledger`);
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  throw new Error(`${hash} has no final result`);
}

async function build(source, op) {
  const account = await busy(() => server.getAccount(source.publicKey()));
  return new TransactionBuilder(account, { fee: "2000000", networkPassphrase: PASS }).addOperation(op).setTimeout(180).build();
}

/** Simulates, signs, sends and waits for the ledger. */
async function send(step, source, op, classic = false) {
  let tx = await build(source, op);
  let cost = {};
  if (!classic) {
    const sim = await simulate(tx);
    if (sim.error) throw new Error(`${step}: ${sim.error}`);
    tx = rpc.assembleTransaction(tx, sim).build();
    cost = { instructions: Number(sim.transactionData.build().resources.instructions), tx_bytes: tx.toEnvelope().toXdr().length };
  }
  tx.sign(source);
  const sent = await server.sendTransaction(tx);
  if (sent.status !== "PENDING") throw new Error(`${step}: ${sent.status} ${JSON.stringify(sent.errorResult ?? "")}`);
  const done = await settled(sent.hash);
  note(step, { hash: sent.hash, ...cost });
  return done.returnValue ? scValToNative(done.returnValue) : null;
}

const invoke = (contract, fn, args, auth) => Operation.invokeContractFunction({ contract, function: fn, args, auth });
async function view(contract, fn, args = []) {
  const sim = await simulate(await build(payer, invoke(contract, fn, args)));
  if (sim.error) throw new Error(sim.error);
  return scValToNative(sim.result.retval);
}

/** The call with its authorization for the account signed by `by`. */
async function signed(contract, fn, args, by) {
  const sim = await simulate(await build(payer, invoke(contract, fn, args)));
  if (sim.error) throw new Error(`${fn}: ${sim.error}`);
  const until = sim.latestLedger + 200;
  const auth = await Promise.all(sim.result.auth.map((entry) => by(entry, until)));
  return invoke(contract, fn, args, auth);
}
const byOwner = (key) => (entry, until) =>
  sdk.authorizeEntry(entry, (_, payload) => ({ signatureScVal: bytes(sign(null, payload, { key, context: AUTH })) }), until, PASS);
const byDelegate = (who) => (entry, until) =>
  sdk.authorizeEntry(
    sdk.buildWithDelegatesEntry({ entry, validUntilLedgerSeq: until, delegates: [{ address: who.publicKey() }] }),
    who, until, PASS, who.publicKey(),
  );

const BAD_SIGNATURE = "Error(Crypto, InvalidInput)";
/** Every error the call raised. The error text names only the outermost, "Auth, InvalidAction". */
const errorsOf = (events) =>
  events.flatMap((e) => (e.toXdrObject().event.body.v0?.topics ?? []).map((t) => t.error).filter(Boolean))
    .map((e) => (e.type === 0 ? `Error(Contract, #${e.contractCode})` : e.type === 5 && e.code === 2 ? BAD_SIGNATURE : ""));

/** A signed call that must be refused with exactly this error. */
async function refused(step, op, want) {
  const sim = await simulate(await build(payer, op));
  assert(sim.error, `${step}: expected a refusal`);
  const raised = errorsOf(sim.events);
  assert(raised.includes(want), `${step}: wrong error, ${sim.error} ${raised}`);
  note(step, { refused: want });
}

async function buyUsdc(step, who, amount) {
  const [code, issuer] = record.cash.asset.split(":");
  const asset = new Asset(code, issuer);
  await send(`${step} trusts testnet USDC`, who, Operation.changeTrust({ asset }), true);
  const q = new URLSearchParams({
    source_assets: "native", destination_asset_type: "credit_alphanum4", destination_asset_code: code,
    destination_asset_issuer: issuer, destination_amount: amount,
  });
  const best = (await (await fetch(`${HORIZON}/paths/strict-receive?${q}`)).json())._embedded.records[0];
  if (!best) throw new Error("the testnet DEX offers no USDC right now");
  const path = best.path.map((p) => (p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer)));
  await send(`${step} buys ${amount} USDC with XLM on the DEX`, who, Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: (Number(best.source_amount) * 1.05).toFixed(7), destination: who.publicKey(),
    destAsset: asset, destAmount: amount, path,
  }), true);
}

/** Ordinary P2WPKH payments of strangers in the block at `height`, to different addresses. */
async function strangerPayments(height, count) {
  const found = [];
  for (const txid of (await both(`/block/${await hashAt(height)}/txids`, "json")).slice(1, 300)) {
    const tx = await both(`/tx/${txid}`, "json", (t) => ({ size: t.size, vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value, o.scriptpubkey_address]) }));
    const vout = tx.vout.findIndex(([type, , v]) => type === "v0_p2wpkh" && v >= 20_000 && v <= 40_000);
    if (vout < 0 || tx.size > 1000) continue;
    const [, script, value, address] = tx.vout[vout];
    if (tx.vout.filter((o) => o[1] === script).length > 1 || found.some((p) => p.script === script)) continue;
    found.push({ ...(await proofOf(txid)), value, script, address });
    if (found.length === count) return found;
  }
  throw new Error(`block ${height} has fewer than ${count} suitable payments`);
}

const dir = `.stellar/writer-${Math.floor(Date.now() / 1000)}`;
mkdirSync(new URL(dir, root), { recursive: true, mode: 0o700 });
const keep = (name, text) => writeFileSync(new URL(`${dir}/${name}`, root), text, { mode: 0o600, flag: "wx" });

console.log("== fresh accounts and an ML-DSA-65 owner key");
const [payer, delegate, first, second, stranger] = ["payer", "delegate", "holder-1", "holder-2", "stranger"].map((name) => {
  const k = Keypair.random();
  keep(`${name}.key`, k.secret() + "\n");
  return k;
});
await Promise.all([payer, delegate, first, second, stranger].map(async (k) => {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${k.publicKey()}`);
  if (!res.ok) throw new Error(`friendbot: ${res.status}`);
}));
const owner = generateKeyPairSync("ml-dsa-65");
keep("owner.pem", owner.privateKey.export({ type: "pkcs8", format: "pem" }));
const ownerKey = owner.publicKey.export({ type: "spki", format: "der" }).subarray(-1952);
const newAddress = (n) => JSON.parse(execFileSync("node", ["ops/btc-address.mjs", `${dir}/btc-${n}.key`], { cwd: root, encoding: "utf8" }));

console.log("== the account");
execFileSync("stellar", ["contract", "build"], { cwd: root, stdio: "ignore", timeout: 900_000 });
const wasm = readFileSync(new URL("target/wasm32v1-none/release/writer.wasm", root));
const wasmHash = createHash("sha256").update(wasm).digest();
await send("upload the writer account code", payer, Operation.uploadContractWasm({ wasm }));
const keyProof = (puts) => bytes(sign(null, Buffer.concat([ownerKey, addr(puts).toXDR()]), { key: owner.privateKey, context: KEY }));
const deployOp = (proof) => Operation.createCustomContract({
  address: new Address(payer.publicKey()), wasmHash, salt: randomBytes(32),
  constructorArgs: [bytes(ownerKey), proof, addr(PUTS)],
});
await refused("a key proof made for another puts contract does not install the key", deployOp(keyProof(record.drill_puts.id)), BAD_SIGNATURE);
const account = await send("deploy the writer account, owned by an ML-DSA-65 key", payer, deployOp(keyProof(PUTS)));
await buyUsdc("payer", payer, "80");
await buyUsdc("the first holder", first, "3");
await buyUsdc("the second holder", second, "3");
const balance = (who) => view(CASH, "balance", [addr(who)]);
await send("75 USDC moved into the account", payer, invoke(CASH, "transfer", [addr(payer.publicKey()), addr(account), num(750_000_000, "i128")]));

console.log("== headers up to the block before the strangers' payments");
const tip = await tipHeight();
const payHeight = tip - CONF + 1;
let at = (await view(HEADERS, "tip")).height;
if (at >= payHeight) throw new Error(`the contract already has block ${payHeight}: wait for ${at - payHeight + 1} more Bitcoin blocks`);
async function relay(to) {
  while (at < to) {
    const end = Math.min(at + 48, to);
    await send(`relay blocks ${at + 1} to ${end}`, payer, invoke(HEADERS, "submit", [bytes((await headersFrom(at + 1, end)).join(""))]));
    at = end;
  }
}
await relay(payHeight - 1);
const payments = await strangerPayments(payHeight, 2);

console.log("== the owner signs the mandate");
const price = { ...(await market()), block_height: tip };
// each floor ends on its own block: the lower it is, the longer it lasts
const rung = (sats, below, weeks, to) => ({
  ...terms({ ...price, floor_usd: price.floor_usd - below }, sats, weeks * WEEK), ...to, expiry: tip + weeks * WEEK,
});
const ladder = [
  rung(payments[0].value, 0, 1, { script: payments[0].script }),
  rung(payments[1].value, 2000, 2, { script: payments[1].script }),
  rung(40_000, 4000, 4, newAddress(1)),
  rung(20_000, 0, 1, newAddress(2)),
];
const sellBy = Math.floor(Date.now() / 1000) + 5 * 86_400;
const mandate = {
  budget: "700000000", // 70 USDC of strikes
  max_price: String(price.floor_usd * 1e7),
  min_premium_bps: 200,
  valid_until: sellBy,
  last_expiry_height: tip + 4 * WEEK,
  seq: await view(account, "seq"),
};
const mandateArg = (delegateId, seq = mandate.seq) => struct({
  delegate: addr(delegateId),
  scripts: list(ladder.map((o) => o.script)),
  max_price: num(mandate.max_price, "i128"),
  min_premium_bps: u32(mandate.min_premium_bps),
  budget: num(mandate.budget, "i128"),
  valid_until: num(sellBy, "u64"),
  last_expiry_height: u32(mandate.last_expiry_height),
  seq: u32(seq),
});
const own = byOwner(owner.privateKey);
const hand = byDelegate(delegate);
const setMandate = [account, "set_mandate", [mandateArg(delegate.publicKey())]];
await refused("another ML-DSA key signs the mandate", await signed(...setMandate, byOwner(generateKeyPairSync("ml-dsa-65").privateKey)), BAD_SIGNATURE);
const [now, later] = [await signed(...setMandate, own), await signed(...setMandate, own)];
await send("the owner signs a mandate with ML-DSA-65", payer, now);
await refused("a mandate the owner signed earlier arrives late", later, "Error(Contract, #211)");

console.log("== the delegate offers a ladder on the owner's terms");
const offer = (list) => [account, "offer", [xdr.ScVal.scvVec(list.map((o) => struct({
  sats: num(o.sats, "u64"), strike: num(o.strike, "i128"), premium: num(o.premium, "i128"), btc_script: bytes(o.script),
  sell_by: num(sellBy, "u64"), expiry_height: u32(o.expiry),
})))]];
const small = rung(5_000, 0, 1, newAddress(3));
await refused("a ladder with one address the owner did not list is refused whole", await signed(...offer([...ladder.slice(1), small]), hand), "Error(Contract, #206)");
const ids = (await send(`the delegate offers ${ladder.length} puts with one signature`, payer, await signed(...offer(ladder), hand))).map(Number);
const [, , onSale, cancelled] = ids;
await send(`the delegate cancels put ${cancelled}, the strike returns to the account`, payer, await signed(PUTS, "cancel", [num(cancelled, "u64")], hand));

console.log("== the delegate is refused everything else");
await refused("the delegate sends the account's USDC to another account", await signed(CASH, "transfer", [addr(account), addr(payer.publicKey()), num(1, "i128")], hand), "Error(Contract, #204)");
await refused("the delegate writes itself a new mandate", await signed(account, "set_mandate", [mandateArg(stranger.publicKey(), await view(account, "seq"))], hand), "Error(Contract, #204)");
await refused("the delegate offers above the owner's price", await signed(...offer([{ ...small, strike: String(BigInt(small.strike) + 1n) }]), hand), "Error(Contract, #207)");
await refused("an account the owner did not name signs", await signed(...offer([small]), byDelegate(stranger)), "Error(Contract, #203)");

console.log("== the owner's key is above the mandate");
const direct = Number(await send("the owner offers a put on an address outside the mandate, signed with ML-DSA-65", payer, await signed(PUTS, "write", [
  addr(account), num(small.sats, "u64"), num(small.strike, "i128"), num(small.premium, "i128"), bytes(small.script), num(sellBy, "u64"), u32(small.expiry),
], own)));

console.log("== two holders buy, and each put is settled with its own bitcoin payment");
const holders = [first, second];
for (const [i, who] of holders.entries()) {
  await send(`the ${["first", "second"][i]} holder buys put ${ids[i]}`, who, invoke(PUTS, "buy", [num(ids[i], "u64"), addr(who.publicKey())]));
}
await relay(tip);
const exercise = (id, p) => invoke(PUTS, "exercise", [
  num(id, "u64"), bytes(p.tx), list(p.branch), u32(p.pos), u32(p.height), bytes(p.coinbase), list(p.coinbaseBranch),
]);
await refused(`the payment for put ${ids[0]} is used on put ${ids[1]}`, exercise(ids[1], payments[0]), "Error(Contract, #115)");
const payouts = [];
for (const [i, who] of holders.entries()) {
  const before = await balance(who.publicKey());
  await send(`a stranger's payment in block ${payHeight} is proved, the holder of put ${ids[i]} is paid`, payer, exercise(ids[i], payments[i]));
  payouts.push(steps.at(-1).hash);
  assert.equal((await balance(who.publicKey())) - before, BigInt(ladder[i].strike), "the holder received the strike");
}

const left = await view(account, "mandate");
const spent = ladder.reduce((sum, o) => sum + BigInt(o.strike), 0n);
assert.equal(left.budget, BigInt(mandate.budget) - spent, "every offer came out of the budget");
assert.equal(left.scripts.length, 0, "every listed address is used");

const played = {
  id: account,
  wasm_hash: wasmHash.toString("hex"),
  owner_key_sha256: createHash("sha256").update(ownerKey).digest("hex"),
  delegate: delegate.publicKey(),
  holders: holders.map((k) => k.publicKey()),
  played_at: new Date().toISOString(),
  mandate,
  puts: { settled: ids.slice(0, 2), on_sale: onSale, cancelled, owner: direct },
  payments: payments.map(({ txid, height, value, address }) => ({ txid, height, value, address })),
  payments_are: "real mainnet transactions by strangers, not by the holders",
  payout_txs: payouts,
  price,
  steps,
};
const keepRecord = process.argv[2] === "--record";
if (keepRecord) record.writer_account = played;
writeFileSync(keepRecord ? file : new URL(".stellar/writer.json", root), JSON.stringify(keepRecord ? record : played, null, 2) + "\n");
// what the pages show before testnet answers
if (keepRecord) execFileSync("node", ["ops/snapshot.mjs"], { cwd: root, stdio: "inherit" });
console.log(`\ndone: account ${account}, record in ${keepRecord ? "deployments/testnet.json" : ".stellar/writer.json"}`);
