# Hardfloor: adversarial audit

Scope: `contracts/headers` and `contracts/puts` at commit 17f27ca. sha256: puts/src/lib.rs f292376c, headers/src/lib.rs a233f28f, headers/src/btc.rs 46a22fa1. Everything outside `audit/` was read only. The web app and scripts were read where a finding touches them, not audited.

| id | severity | state |
|---|---|---|
| F-01 a buyer who sends no bitcoin takes the strike when a stranger pays the writer's address | High | open by ruling: the app refuses used addresses since d9cc11f, the contract is unchanged |
| F-02 a payment in a transaction over 32 KiB can never be proven | Medium | fixed in 56bd8ba |
| F-03 a one block reorg at the purchase height voids a payment | Medium: rare, full loss | fixed in 56bd8ba |
| F-05 one account can close the market at no cost but idle capital | Medium | fixed in 56bd8ba |
| F-04 a stranger can burn a writer's address | Low | fixed in 56bd8ba |
| F-06 a sold put stops being provable 8192 blocks after the payment | Low | open, wording |

No Critical. No path was found that takes locked USDC with a forged header, a forged proof or a replayed payment.

How to run:

```
cd audit/poc && ./sync.sh wasm
cargo test findings::  # each test states the safe property, red = open
cargo test f06         # the same, on real headers
cargo test sound::     # attacks that failed, must be green
cargo test real::s_    # real mainnet headers, must be green
cargo test mined::     # a mined fork across a retarget, must be green
```

`sync.sh` copies the current contract source. `fetch.py` reads the header fixtures again; every header is checked for its link and its proof of work.

Commit 56bd8ba fixed F-02 to F-05, after this audit of 17f27ca. The finding texts below describe the code before that commit.

`fixes.patch` holds the audit's own fixes for F-02 to F-05 and the matching changes to the builder's tests. With it those findings turn green, the attacks below still fail, and all 24 builder tests pass. It changes the `Put` struct, `script_used` and the bytecode, so INTERFACE.md, the web app and the deployment have to follow.

## Findings

### F-01 High: a buyer who sends no bitcoin takes the strike
- Where: puts/src/lib.rs:435 accepts any payer and any amount from `sats` up. lib.rs:393 records the contract's tip, not the real one.
- Steps: a writer uses an address that also receives other payments. A stranger's payment of at least `sats` is mined. The contract tip is behind, which `buy` allows for up to 4 hours. Mallory buys, relays the headers and exercises, all in one ledger, with the outcome known beforehand.
- Measured: strike 500, premium 20, Mallory gains 480. The writer loses the strike.
- The testnet demo shows the same mechanism: transaction 99b29317dee54e7ff997ecf22892d384cb2e67d8086ed1efc3cb4642f21d7ebd paid the holder for a stranger's payment.
- Test: `f01_a_buyer_who_sends_no_bitcoin_must_not_get_the_strike`.
- Fix in the app: refuse an address with any history, and warn the writer. Done in d9cc11f, read and not run here. A writer who calls the contract directly, or whose wallet hands the address out again, is still exposed.
- Contract option, tested, `f01-exact-amount.patch`: `value != sats` in place of `value < sats`. It stops payments of any other amount. The price is that a holder who pays one sat too much gets nothing, so it is the lead's decision. Not in `fixes.patch`.

### F-02 Medium: a payment in a transaction over 32 KiB can never be proven
- Where: headers/src/lib.rs:29 and :471, MAX_TX_BYTES.
- Steps: the holder withdraws from an exchange that pays 1,100 people in one transaction, or a miner pays from 230 small P2PKH coins. The payment is mined in time. `exercise` fails with BadTxLength. The holder has lost the bitcoin and gets no strike. The app does not warn about size.
- Tests: `f02_a_payment_inside_a_large_batch_must_count`, `f02_a_payment_from_many_small_coins_must_count`.
- Fix: raise the limit to 120 KiB, just under the network's 132,096 byte transaction, and add outputs to the result in groups. Raising the limit alone is not enough: 3,700 outputs then need 59.4 MB, over the network's 41.9 MB. With both changes they take 73.5M instructions and 6.5 MB.
- Left over: a larger payment still cannot be proven. Tell the holder to pay from their own wallet and not from an exchange batch.

### F-03 Medium: a one block reorg at the purchase height voids a payment
- Where: puts/src/lib.rs:416.
- Steps: the holder buys at tip N and pays at once. Block N is replaced, and the payment is mined in the new block N. `exercise` fails with BlockBeforePurchase although the payment came after the purchase. The bitcoin is gone.
- Test: `f03_a_payment_after_purchase_must_survive_a_one_block_reorg`.
- Fix: record the purchase time and also accept a block whose `first_seen` is later than it. `headers` already stores `first_seen` for this.
- Without a redeploy: the app shows the address only once the contract tip is 2 blocks above `bought_height`. Not tested.

### F-05 Medium: one account can close the market
- Where: puts/src/lib.rs:387.
- Steps: Mallory writes a put with a strike equal to the cap, any premium and 30 days to run, and buys it herself. The premium returns to her. Every other `buy` fails with CapExceeded. She gets the strike back by reclaim, or at any time by paying her own address. On the deployed contract this needs 10,000 USDC of idle capital.
- Test: `f05_one_account_must_not_close_the_market_for_free`.
- Fix: keep the cap as a price per confirmation. Each further cap's worth of open strikes needs `min_conf` more blocks, stored in the put. A forged branch of k * min_conf blocks still settles at most k caps. The builder's random test now checks that bound for k up to 6. Mallory can then only make later puts slower to settle.

### F-04 Low: a stranger can burn a writer's address
- Where: puts/src/lib.rs:318.
- Steps: Mallory sees the script in the writer's transaction, writes a put of 0.0000001 USDC on it first and cancels. The script is refused for ever. It costs a network fee and can be repeated for each new address.
- Winning that race on the network was not tried. No money is lost, the writer needs another address.
- Test: `f04_a_stranger_must_not_block_a_writers_address`.
- Fix: key the script and the outpoint by writer. Both must change together. With only the script keyed by writer, a copied put could use up the holder's payment; `a_copied_script_cannot_consume_the_holders_payment` guards that.

### F-06 Low: a sold put stops being provable
- Where: headers/src/lib.rs:443.
- Steps: a payment is mined two blocks after the purchase, nobody starts a reclaim, and the chain moves on by more than 8,192 blocks. The put is still Sold, but `exercise` fails with UnknownHeight. INTERFACE.md says it works until `reclaim` succeeds.
- Run on 8,700 real headers and a real payment: `f06_a_sold_put_must_stay_provable_until_reclaim`.
- The holder has at least 3,872 blocks after expiry, about 27 days. Fix: state that limit in INTERFACE.md and in the app. No code change is needed.

## Attacks that failed

Headers:
- All 487 mainnet retargets up to block 981,792 are reproduced from real header data.
- 8,700 real headers across four retargets give the right hashes and the right total work.
- 20,000 random retargets agree with a second implementation on the host's 256-bit integers. Compact encoding agrees with Bitcoin Core's vectors, including negative, zero and overflowing values.
- Easier nBits right after the checkpoint, inside an epoch and at a real boundary are refused.
- A fork across a retarget that is shorter but heavier wins, the heights above the new tip are gone, and the old branch does not come back. This used real proof of work, seven headers at difficulty 1 and 4, mined for this audit.

Verify:
- Every single flipped byte of a mined payment, a longer count encoding, the witness form, wrong positions up to u32::MAX, and branches of 0 to 40 nodes are refused.
- A duplicated last leaf (CVE-2012-2459) proves the same txid at two positions and pays once.
- 40,000 random and mutated transactions do not crash the parser.
- The inner node attack is covered by the builder's test. The coinbase depth proof is sound: a fake coinbase would need 28 chosen bytes in a hash. Read, not run.

Puts:
- The first block after purchase and the expiry block count, the block after expiry does not.
- A writer who hides the headers, relays them all and starts the reclaim at once still waits out the whole challenge, and the holder's proof wins.
- A payment dropped by a reorg does not count until it is mined again. A reorg after the payout does not pay twice.
- The tip age limit is exact to the second. A buyer's signature for one put does not work on another. The contract cannot be made a holder.

Cost with the release Wasm in the local host, against the 400M instruction limit both networks report:

| call | instructions | memory |
|---|---|---|
| exercise, 1 output, branch of 12 | 2.4M | 2.6 MB |
| exercise, 1,050 outputs, 32.6 KB | 23.7M | 7.6 MB |
| submit 1 header | 1.0M | 1.3 MB |
| submit 144 headers | 19.1M | 1.6 MB |

The green tests can fail: 13 of 13 deliberate bugs put into the contract copies turned at least one of them red. One survived the first run, and the parser test was extended to catch it.

## The cap against the cost of faking confirmations
The arithmetic in the puts header comment holds: six blocks forgo 18.75 BTC, or 4.6875 BTC with a four times lower difficulty. The subsidy halves at block 1,050,000, about 68,000 blocks from now, and the cap cannot change. From then on the floor is 2.34 BTC, and 10,000 USDC is under it at any price above 4,267 USD.

## UNPROVEN
- A writer could attach low fee transactions to the holder's unconfirmed payment, which makes it costly for the holder to raise the fee before expiry. This follows from node relay policy and was not run. The holder should pay a high fee at first.
- Headers prove work, not valid blocks. Miners who extend an invalid block give it confirmations here. Not run.
- Nothing was sent to testnet for this audit. Restoring archived entries, a tampered footprint on `exercise`, and winning the race in F-04 were not run on a network.
- A put bought before a reorg that lowers the tip was not run. Only `headers` was tested there.
