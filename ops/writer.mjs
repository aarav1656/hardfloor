#!/usr/bin/env node
// A put writer whose money answers to two keys, played on Stellar testnet
// against the contracts already in deployments/testnet.json.
//
//   node ops/writer.mjs            play; the record goes to .stellar/writer.json
//   node ops/writer.mjs --record   the same, recorded in deployments/testnet.json
//
// The owner is an ML-DSA-65 key (post-quantum, FIPS 204) and signs a mandate. A
// plain Stellar account is the delegate: it offers puts, cancels one, and is
// refused everything else. One offer is then bought and settled with a real
// Bitcoin mainnet payment. That payment is a stranger's, not the holder's.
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
const TERM = 1008; // about 7 days of blocks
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

/** One ordinary P2WPKH payment of a stranger in the block at `height`. */
async function strangerPayment(height) {
  for (const txid of (await both(`/block/${await hashAt(height)}/txids`, "json")).slice(1, 300)) {
    const tx = await both(`/tx/${txid}`, "json", (t) => ({ size: t.size, vout: t.vout.map((o) => [o.scriptpubkey_type, o.scriptpubkey, o.value, o.scriptpubkey_address]) }));
    const vout = tx.vout.findIndex(([type, , v]) => type === "v0_p2wpkh" && v >= 20_000 && v <= 60_000);
    if (vout < 0 || tx.size > 1000) continue;
    const [, script, value, address] = tx.vout[vout];
    if (tx.vout.filter((o) => o[1] === script).length > 1) continue;
    return { ...(await proofOf(txid)), value, script, address };
  }
  throw new Error(`no suitable payment in block ${height}`);
}

const dir = `.stellar/writer-${Math.floor(Date.now() / 1000)}`;
mkdirSync(new URL(dir, root), { recursive: true, mode: 0o700 });
const keep = (name, text) => writeFileSync(new URL(`${dir}/${name}`, root), text, { mode: 0o600, flag: "wx" });

console.log("== fresh accounts and an ML-DSA-65 owner key");
const [payer, delegate, holder, stranger] = ["payer", "delegate", "holder", "stranger"].map((name) => {
  const k = Keypair.random();
  keep(`${name}.key`, k.secret() + "\n");
  return k;
});
await Promise.all([payer, delegate, holder, stranger].map(async (k) => {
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
const account = await send("deploy the writer account, owned by an ML-DSA-65 key", payer, Operation.createCustomContract({
  address: new Address(payer.publicKey()), wasmHash, salt: randomBytes(32),
  constructorArgs: [bytes(ownerKey), bytes(sign(null, ownerKey, { key: owner.privateKey, context: KEY })), addr(PUTS)],
}));
await buyUsdc("payer", payer, "70");
await buyUsdc("holder", holder, "3");
const balance = (who) => view(CASH, "balance", [addr(who)]);
await send("65 USDC moved into the account", payer, invoke(CASH, "transfer", [addr(payer.publicKey()), addr(account), num(650_000_000, "i128")]));

console.log("== headers up to the block before a stranger's payment");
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
const payment = await strangerPayment(payHeight);

console.log("== the owner signs the mandate");
const price = { ...(await market()), block_height: tip };
const offers = {
  settled: { ...terms(price, payment.value, TERM), script: payment.script },
  on_sale: { ...terms(price, 40_000, TERM), ...newAddress(1) },
  cancelled: { ...terms(price, 20_000, TERM), ...newAddress(2) },
};
const spare = newAddress(3);
const sellBy = Math.floor(Date.now() / 1000) + 5 * 86_400;
const expiry = tip + TERM;
const mandate = {
  budget: "600000000", // 60 USDC of strikes
  max_price: String(price.floor_usd * 1e7),
  min_premium_bps: 200,
  valid_until: sellBy,
  last_expiry_height: expiry,
  seq: await view(account, "seq"),
};
const mandateArg = (delegateId, seq = mandate.seq) => struct({
  delegate: addr(delegateId),
  scripts: list([offers.settled.script, offers.on_sale.script, offers.cancelled.script]),
  max_price: num(mandate.max_price, "i128"),
  min_premium_bps: u32(mandate.min_premium_bps),
  budget: num(mandate.budget, "i128"),
  valid_until: num(sellBy, "u64"),
  last_expiry_height: u32(expiry),
  seq: u32(seq),
});
const own = byOwner(owner.privateKey);
const hand = byDelegate(delegate);
const setMandate = [account, "set_mandate", [mandateArg(delegate.publicKey())]];
await refused("another ML-DSA key signs the mandate", await signed(...setMandate, byOwner(generateKeyPairSync("ml-dsa-65").privateKey)), BAD_SIGNATURE);
const [now, later] = [await signed(...setMandate, own), await signed(...setMandate, own)];
await send("the owner signs a mandate with ML-DSA-65", payer, now);
await refused("a mandate the owner signed earlier arrives late", later, "Error(Contract, #211)");

console.log("== the delegate offers puts on the owner's terms");
const write = (o) => [PUTS, "write", [
  addr(account), num(o.sats, "u64"), num(o.strike, "i128"), num(o.premium, "i128"), bytes(o.script), num(sellBy, "u64"), u32(expiry),
]];
const ids = {};
for (const [name, o] of Object.entries(offers)) {
  ids[name] = Number(await send(`the delegate offers a put of ${o.sats} sats`, payer, await signed(...write(o), hand)));
}
await send("the delegate cancels one offer, the strike returns to the account", payer, await signed(PUTS, "cancel", [num(ids.cancelled, "u64")], hand));

console.log("== the delegate is refused everything else");
const small = { ...terms(price, 5_000, TERM), script: spare.script };
await refused("the delegate sends the account's USDC to another account", await signed(CASH, "transfer", [addr(account), addr(payer.publicKey()), num(1, "i128")], hand), "Error(Contract, #204)");
await refused("the delegate writes itself a new mandate", await signed(account, "set_mandate", [mandateArg(stranger.publicKey(), await view(account, "seq"))], hand), "Error(Contract, #204)");
await refused("the delegate names a Bitcoin address the owner did not list", await signed(...write(small), hand), "Error(Contract, #206)");
await refused("the delegate offers above the owner's price", await signed(...write({ ...small, strike: String(BigInt(small.strike) + 1n) }), hand), "Error(Contract, #207)");
await refused("an account the owner did not name signs", await signed(...write(small), byDelegate(stranger)), "Error(Contract, #203)");

console.log("== the owner's key is above the mandate");
ids.owner = Number(await send("the owner offers a put on an address outside the mandate, signed with ML-DSA-65", payer, await signed(...write(small), own)));

console.log("== a delegated put is bought and settled with real bitcoin headers");
await send(`the holder buys put ${ids.settled}`, holder, invoke(PUTS, "buy", [num(ids.settled, "u64"), addr(holder.publicKey())]));
await relay(tip);
const before = await balance(holder.publicKey());
await send(`a stranger's payment in block ${payHeight} is proved, the holder is paid`, payer, invoke(PUTS, "exercise", [
  num(ids.settled, "u64"), bytes(payment.tx), list(payment.branch), u32(payment.pos), u32(payment.height), bytes(payment.coinbase), list(payment.coinbaseBranch),
]));
const payout = steps.at(-1).hash;
assert.equal((await balance(holder.publicKey())) - before, BigInt(offers.settled.strike), "the holder received the strike");

const left = await view(account, "mandate");
const spent = Object.values(offers).reduce((sum, o) => sum + BigInt(o.strike), 0n);
assert.equal(left.budget, BigInt(mandate.budget) - spent, "every offer came out of the budget");
assert.equal(left.scripts.length, 0, "every listed address is used");

const played = {
  id: account,
  wasm_hash: wasmHash.toString("hex"),
  owner_key_sha256: createHash("sha256").update(ownerKey).digest("hex"),
  delegate: delegate.publicKey(),
  holder: holder.publicKey(),
  played_at: new Date().toISOString(),
  mandate,
  puts: ids,
  payment: { txid: payment.txid, height: payment.height, value: payment.value, address: payment.address },
  payment_is: "a real mainnet transaction by a stranger, not by the holder",
  payout_tx: payout,
  price,
  steps,
};
const keepRecord = process.argv[2] === "--record";
if (keepRecord) record.writer_account = played;
writeFileSync(keepRecord ? file : new URL(".stellar/writer.json", root), JSON.stringify(keepRecord ? record : played, null, 2) + "\n");
console.log(`\ndone: account ${account}, record in ${keepRecord ? "deployments/testnet.json" : ".stellar/writer.json"}`);
