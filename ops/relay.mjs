#!/usr/bin/env node
// Sends the header contract the Bitcoin blocks it lacks, so a put can be bought in one step
// (the put contract refuses a tip older than max_tip_age_secs). Anyone may relay: a new testnet
// account from the faucet pays. No key is read or kept.
//
//   node ops/relay.mjs            relay up to the public tip
//   node ops/relay.mjs --check    read only, exit 1 when a purchase would need a relay first
//
// Needs Node 24 and "npm ci" in web/.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { friendbot, keypairSigner } from "../web/src/lib/chain.ts";
import { tipFreshness } from "../web/src/lib/gate.ts";
import { contractTip, relay } from "../web/src/lib/puts.ts";

// the 250 ms default gives up on slow or half-configured IPv6 networks, as in ops/btc.mjs
setDefaultAutoSelectFamilyAttemptTimeout(5000);
const { headers, puts } = JSON.parse(readFileSync(new URL("../deployments/testnet.json", import.meta.url)));

async function report() {
  const tip = await contractTip(headers.id);
  const { ageSecs, stale } = tipFreshness(Math.floor(Date.now() / 1000), tip.time, puts.max_tip_age_secs);
  console.log(`contract holds block ${tip.height}, ${(ageSecs / 3600).toFixed(1)} h old, limit ${puts.max_tip_age_secs / 3600} h: ${stale ? "STALE" : "fresh"}`);
  return stale;
}

if (!process.argv.includes("--check")) {
  const { Keypair } = createRequire(new URL("../web/package.json", import.meta.url))("@stellar/stellar-sdk");
  const signer = keypairSigner(Keypair.random().secret());
  await friendbot(signer.address);
  const sent = await relay(signer, headers.id, console.log);
  console.log(`${sent.hashes.length} transaction(s), last ${sent.hashes.at(-1) ?? "none"}`);
}
process.exit((await report()) ? 1 : 0);
