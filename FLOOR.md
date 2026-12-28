# Hardfloor: build spec

One line: **lock in a dollar floor for your bitcoin. If the price drops, send the coins to the writer's own Bitcoin address and a Stellar contract pays you the strike in USDC.**

A cash-secured put on native BTC, settled by proof of a real Bitcoin payment. No price feed, no bridge, no custody of BTC, no admin.

- User: a small miner or freelancer paid in BTC who wants a floor without an exchange account.
- Other side: a USDC holder who is paid a premium while waiting to buy BTC at the strike.
- Evidence, rivals and the working proof spike: ../research/next/PICKS.md (pick 2), ../research/next/spike. Writz already runs a Bitcoin light client on Stellar testnet: never claim the first one.

## Contract `headers` (Bitcoin mainnet light client, no admin, no upgrade)

- Constructor: checkpoint header (80 bytes), its height, the first timestamp of its difficulty epoch, and the timestamps needed for median time past. The checkpoint is public and anyone can compare it with any Bitcoin node.
- `submit(headers: Bytes)` anyone. Per header: previous hash links to a known header; double SHA-256 is at or below the target; nBits equals the expected value, with the exact mainnet retarget rule at each 2016 boundary (timespan measured from the first to the last block of the epoch, clamped to a factor of 4, target capped at the limit, compact encoding rounded as Bitcoin Core does); timestamp above median time past of 11 and at most 2 hours ahead of ledger time.
- Keeps the chain with most cumulative work. Reorgs work inside a bounded window (at least 144 blocks). Record `first_seen` (ledger time) per height on the best chain. Storage is bounded and TTLs are extended.
- `verify(tx, branch, pos, block_hash, min_conf) -> TxInfo`: tx is the non-witness serialization; reject any tx of exactly 64 bytes and any branch whose length does not match the block's coinbase proof depth, or another complete defence against the inner-node attack (CVE-2017-12842); state which one and test it. The block must be on the best chain with min_conf confirmations.
- Views: tip, header(height), work.

## Contract `puts`

Constructor: cash (USDC SAC), headers contract, min_conf (6), max_tip_age_secs, max_strike_total_open (cap on open notional, below the cost of faking min_conf blocks; write the arithmetic).

- `write(writer, sats, strike, premium, btc_script, sell_by, expiry_height) -> id` writer locks strike in USDC. btc_script: standard P2WPKH, P2TR, P2SH or P2PKH only. Each script may be used by one put ever.
- `cancel(id)` writer, only while unsold.
- `buy(id, holder)` holder pays the premium to the writer. Requires the tip to be recent (max_tip_age_secs) and expiry_height to be far enough above the tip.
- `exercise(id, tx, branch, pos, block_hash)` anyone may submit; payout goes ONLY to the recorded holder. One output of the tx pays at least `sats` to btc_script; the block height is above the height at purchase and at or below expiry_height; each Bitcoin outpoint counts once, across all puts.
- `start_reclaim(id)` anyone, when the best chain is at or above expiry_height + min_conf. Starts a wall-clock challenge of 24 h (constructor parameter), because a writer could otherwise relay the headers and reclaim in the next transaction, before the holder can prove. `reclaim(id)` after it. exercise stays valid until reclaim succeeds.
- Payouts use pull credits where a broken USDC trustline could otherwise block the other side.

Changes after the audit (review/FINDINGS.md), and contracts/SURFACE.md is exact: a larger open total needs 6 more confirmations per cap step; scripts and outpoints are unique per writer, so a stranger cannot burn a writer's address; a payment still counts when the block at the purchase height was replaced; proofs carry the coinbase branch and height. A writer must give an address nobody else pays: a stranger's payment to it also triggers the payout (F-01).

Invariants to property test: USDC held equals unsold and open strikes plus credits; a put pays out once; no outpoint pays twice; nobody but the holder receives a strike; the writer cannot reclaim while a valid proof is still possible inside the challenge.

## Contract `writer` (an account, optional)

A writer can be a contract account in place of a plain one. `puts` does not change.

- The owner is one ML-DSA-65 key. It can do anything, and it signs a mandate.
- The mandate names one delegate, any Stellar address, and binds it: listed Bitcoin addresses (one put each), highest price per bitcoin, lowest premium, budget, last sale time, last expiry block.
- One signature, by either key, offers a ladder: many puts with their own size, strike, last block and Bitcoin address, all written or none. Each keeps its whole strike locked and is settled by its own payment.
- The delegate can offer inside the mandate, cancel an unsold offer and collect a credit. Nothing else. It never sends USDC anywhere but into a put on the owner's terms.
- A mandate signed before the last offer or revoke is void.

Invariants to property test: cash leaves the account through the delegate only as the strike of a put on the mandate's terms, and never more than the budget in total.

## Known risk to design for, and to state in the app

The holder sends irreversible BTC before the USDC arrives. The app must: show the address only when the put is open, the tip is fresh and enough blocks remain; show the last safe block; refuse near expiry; let anyone relay headers with one click. A payment mined after expiry_height is lost to the holder. Say so before they pay.

## Demo (one command, no BTC needed)

Deploy with a checkpoint several blocks behind the tip, write and buy a put whose btc_script really receives a payment in a following mainnet block, relay the real headers, prove, holder is paid. Refusals on chain or in simulation: replayed payment, wrong amount, forged header, early reclaim. **README and app must say the demo's Bitcoin payment is a stranger's real mainnet transaction, not the holder's.** Bitcoin data from two independent public sources, compared.
