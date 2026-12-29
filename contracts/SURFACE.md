# Hardfloor contract interface

Source of truth for the web and script lanes. Soroban, soroban-sdk =30.0.0, testnet. Cash amounts are i128 in 7-decimal units. Times are unix seconds (u64). Put ids start at 1.

**Byte order:** every 32-byte Bitcoin hash here (block hash, txid, merkle branch node) is in internal order, the order inside the header. Explorers print the reverse. Reverse the bytes of an explorer hex before passing it in.

## Where this differs from FLOOR.md, and why

1. `verify` and `exercise` take two more arguments, `coinbase` and `coinbase_branch`. A block header does not state its Merkle depth, so the depth has to be proven. The contract proves the coinbase at position 0 and requires the payment branch to have the same length. A 64-byte `tx` or `coinbase` is also rejected.
2. `verify` and `exercise` take `height: u32` in place of `block_hash`. The contract keeps the best chain by height, so no per-hash index is written for every header.
3. `max_open_strike` counts puts that are sold and not yet settled, and is the price of one confirmation step, not a ceiling. A put bought when the open strikes (its own included) are within `k` caps needs `k * min_conf` confirmations, stored as `put.conf`. A forged branch of `k * min_conf` blocks settles at most `k` caps, and one account cannot close the market by buying its own puts.
4. `puts` has two more limits: `min_expiry_blocks` (constructor) and `MAX_TENOR = 4320` blocks. The tenor limit keeps every provable block inside the headers that `headers` retains.
5. A payout is sent directly. If the transfer fails (for example a removed USDC trustline) it becomes a credit, taken later with `withdraw`.
6. One put per script **per writer**, and an outpoint counts once **per writer**. A global rule would let a stranger burn a writer's address by writing a put on it first.
7. `exercise` also counts a block at or below `bought_height` whose `first_seen` is later than the purchase. A block at the purchase height can be replaced, and the holder's payment mined in the replacement must count.

## Contract `headers`

No admin, no upgrade.

```rust
fn __constructor(checkpoint: Bytes,        // 80-byte header
                 height: u32,
                 epoch_start: u32,         // timestamp of block height - height % 2016
                 prev_times: Vec<u32>);    // timestamps of blocks height-10 .. height-1, oldest first
fn submit(headers: Bytes) -> Tip;          // anyone; 1..=N concatenated 80-byte headers, each linked to the previous one
fn verify(tx: Bytes,                       // non-witness serialization, at most 122880 bytes
          branch: Vec<BytesN<32>>,         // siblings, leaf first
          pos: u32,                        // index of tx in the block
          height: u32,
          coinbase: Bytes,                 // non-witness serialization
          coinbase_branch: Vec<BytesN<32>>,
          min_conf: u32) -> TxInfo;
// views
fn tip() -> Tip;
fn header(height: u32) -> HeaderInfo;
fn work() -> u128;                         // cumulative work of the best chain since the checkpoint
fn checkpoint_height() -> u32;

struct Tip        { height: u32, hash: BytesN<32>, time: u32, work: u128 }
struct HeaderInfo { height: u32, hash: BytesN<32>, merkle_root: BytesN<32>, time: u32, bits: u32, work: u128, first_seen: u64 }
struct TxOut      { value: u64, script: Bytes }
struct TxInfo     { txid: BytesN<32>, height: u32, confirmations: u32, outputs: Vec<TxOut> }
```

Behaviour:
- A header already on the best chain is skipped, so two relayers sending the same blocks both succeed.
- A branch with no more work than the best chain is stored (30 days) and does not move the tip. Equal work keeps the current tip.
- A branch may replace at most 144 blocks (`WINDOW`).
- Best-chain headers are kept for at least 8192 blocks behind the tip, then removed.
- A block dropped by a reorg is forgotten. To relay a branch built on one, send it from the last block the contract still has on its best chain (walk back comparing `header(h).hash` with a Bitcoin node).
- `confirmations = tip.height - height + 1`.

Errors (`headers`):

| code | name | meaning |
|---|---|---|
| 1 | BadCheckpoint | constructor input is inconsistent |
| 2 | BadLength | headers is empty or not a multiple of 80 |
| 3 | UnknownParent | first header does not link to a block known within 144 blocks of the tip |
| 4 | ForkTooDeep | a stored branch now starts more than 144 blocks below the tip |
| 5 | BadPow | hash is above the target |
| 6 | BadBits | nBits differs from the value the chain requires |
| 7 | TimeTooOld | not above median time past of 11 |
| 8 | TimeTooNew | more than 7200 s ahead of ledger time |
| 9 | UnknownHeight | height is above the tip, below the checkpoint, or removed |
| 10 | TooFewConfirmations | fewer than min_conf |
| 11 | BadTxLength | tx or coinbase is 64 bytes, or over 122880 bytes |
| 12 | BadTx | tx does not parse exactly |
| 13 | BadCoinbase | coinbase argument is not a coinbase transaction |
| 14 | BadProofDepth | the two branches differ in length, or pos does not fit the depth |
| 15 | BadProof | a branch does not reach the block's Merkle root |

Events: topic `["tip"]`, data `{ height: u32, hash: BytesN<32>, work: u128 }` when the tip moves. Topic `["reorg"]`, data `{ fork_height: u32, old_hash: BytesN<32>, new_hash: BytesN<32> }` when blocks are replaced.

## Contract `puts`

No admin, no upgrade.

```rust
fn __constructor(cash: Address, headers: Address, min_conf: u32, max_tip_age_secs: u64,
                 min_expiry_blocks: u32, max_open_strike: i128, challenge_secs: u64);
fn write(writer: Address, sats: u64, strike: i128, premium: i128, btc_script: Bytes,
         sell_by: u64, expiry_height: u32) -> u64;          // writer signs (covers the strike transfer)
fn cancel(id: u64);                                         // writer signs, unsold only
fn buy(id: u64, holder: Address);                           // holder signs (covers the premium transfer)
fn exercise(id: u64, tx: Bytes, branch: Vec<BytesN<32>>, pos: u32, height: u32,
            coinbase: Bytes, coinbase_branch: Vec<BytesN<32>>);   // anyone; pays the holder only
fn start_reclaim(id: u64);                                  // anyone, when tip.height >= expiry_height + put.conf
fn reclaim(id: u64);                                        // anyone, challenge_secs later; pays the writer only
fn withdraw(who: Address) -> i128;                          // who signs
// views
fn config() -> Config;
fn put(id: u64) -> Put;
fn count() -> u64;                                          // highest id
fn puts(start: u64, limit: u32) -> Vec<Put>;                // ids start.., limit capped at 20
fn open_strike() -> i128;                                   // sold and not settled
fn credit(who: Address) -> i128;
fn script_used(writer: Address, btc_script: Bytes) -> bool;

enum Status { Open = 0, Sold = 1, Exercised = 2, Reclaimed = 3, Cancelled = 4 }   // u32
struct Put { id: u64, writer: Address, holder: Option<Address>, sats: u64, strike: i128, premium: i128,
             btc_script: Bytes, sell_by: u64, expiry_height: u32, bought_height: u32,
             bought_at: u64, conf: u32,                     // bought_height, bought_at, conf are 0 until bought
             reclaim_at: u64, status: Status }              // reclaim_at 0 until start_reclaim
struct Config { cash: Address, headers: Address, min_conf: u32, max_tip_age_secs: u64,
                min_expiry_blocks: u32, max_open_strike: i128, challenge_secs: u64 }
```

Rules:
- `btc_script` is the output script (not the address): P2WPKH `0014<20>`, P2TR `5120<32>`, P2SH `a914<20>87`, P2PKH `76a914<20>88ac`. One put per script for each writer, ever.
- `buy` needs all of: status Open, `now <= sell_by`, `now - tip.time <= max_tip_age_secs`, `tip.height + min_expiry_blocks <= expiry_height <= tip.height + 4320`.
- `buy` sets `conf = min_conf * ceil((open_strike + strike) / max_open_strike)` and fails with CapExceeded only when `conf > 2160`. Show `put.conf` after buying: it is the confirmations this holder's payment needs.
- `exercise` needs: status Sold, `height <= expiry_height`, a block after the purchase (`height > bought_height`, or `header(height).first_seen > bought_at`), `put.conf` confirmations, one output with `script == btc_script` and `value >= sats` (paying more is fine), and that outpoint unused for this writer.
- `exercise` works until `reclaim` succeeds and while `headers` still has the payment's block, which is at least 8192 blocks behind the tip. A holder has at least 3872 blocks (about 27 days) after expiry. After that the proof fails with UnknownHeight.
- The holder's payment transaction must be at most 122880 bytes without witnesses. Pay from your own wallet, not from a large exchange batch.
- `start_reclaim` and `reclaim` need `tip.height >= expiry_height + put.conf`.
- **Last safe block for the holder is `expiry_height`.** A payment mined later never counts.
- **The writer's script must receive nothing but this put's exercise.** The contract proves that a payment was made, not who made it. Anyone's payment of at least `sats` to `btc_script`, in a block after `bought_height` and up to `expiry_height`, pays the strike to the holder. That includes a payment already mined but above the header chain's tip at purchase. So the writer must use a new address, never give it to anyone else, and check that the wallet will not hand the same unused address out again. A write form must refuse an address with any confirmed or mempool history. The demo relies on exactly this property: its payments are strangers' transactions.

Errors (`puts`, numbered from 101 so they never collide with `headers` codes):

| code | name | code | name |
|---|---|---|---|
| 101 | BadAmount | 112 | CapExceeded |
| 102 | BadScript | 113 | BlockBeforePurchase |
| 103 | ScriptUsed | 114 | BlockAfterExpiry |
| 104 | BadExpiry | 115 | NoPayment |
| 105 | NotFound | 116 | OutpointUsed |
| 106 | NotOpen | 117 | NotExpired |
| 107 | NotSold | 118 | ReclaimStarted |
| 108 | SaleClosed | 119 | ReclaimNotStarted |
| 109 | StaleTip | 120 | ChallengeOpen |
| 110 | ExpiryTooSoon | 121 | NothingToWithdraw |
| 111 | ExpiryTooFar | 122 | BadConfig (constructor) |

A proof that `headers` refuses fails `exercise` with the `headers` code (1 to 15).

Events (topic is the name, then the put id; data is a map):
`written{writer, strike, sats}`, `cancelled{}`, `bought{holder, height}`, `exercised{holder, txid, vout, height}`, `reclaim_started{reclaim_at}`, `reclaimed{writer}`. Credits: topic `["credited", who]` data `{amount}`, topic `["withdrawn", who]` data `{amount}`.

## Contract `writer`

A writer that is an account contract. `puts` is unchanged: it calls `writer.require_auth()`, and the host asks this contract's `__check_auth`. No admin, no upgrade.

```rust
fn __constructor(owner: BytesN<1952>,      // ML-DSA-65 public key
                 proof: BytesN<3309>,      // the owner key's signature over its own bytes and the puts address
                 puts: Address);           // the one puts contract, fixed for good
fn offer(offers: Vec<Offer>) -> Vec<u64>;  // owner, or the delegate inside the mandate; writes all puts or none
fn set_mandate(mandate: Mandate);          // owner signs; replaces the whole mandate
fn revoke();                               // owner signs
fn set_owner(owner: BytesN<1952>, proof: BytesN<3309>);   // owner signs; ends the mandate
// views
fn owner() -> BytesN<1952>;
fn puts() -> Address;
fn seq() -> u32;                           // the number the next mandate has to carry
fn mandate() -> Option<Mandate>;

struct Mandate { delegate: Address, scripts: Vec<Bytes>, max_price: i128, min_premium_bps: u32,
                 budget: i128, valid_until: u64, last_expiry_height: u32, seq: u32 }
struct Offer { sats: u64, strike: i128, premium: i128, btc_script: Bytes, sell_by: u64, expiry_height: u32 }
type Signature = Option<BytesN<3309>>;     // the owner's signature, or void when the delegate signs
```

Rules:
- **Owner.** The signature is ML-DSA-65 (FIPS 204) over the 32-byte Soroban authorization payload with context string `hardfloor writer auth v1`. It allows any call. The constructor and `set_owner` take a signature with context `hardfloor writer key v1` over the key's own bytes followed by the XDR of the `puts` address, so a mistyped key is refused and a proof made for one `puts` installs the key under no other.
- **Delegate.** Credentials are `ADDRESS_WITH_DELEGATES` (CAP-71) with a void account signature and exactly one delegate, the one the mandate names. The signed tree must be exactly one call: `offer` on this account, `cancel` on `puts`, or `withdraw` for this account on `puts`. A direct `puts.write` is for the owner.
- **`offer`.** The account calls `puts.write` once per item and authorizes one transfer of exactly that strike each time. Every put has its own script, strike and payment. If one fails, none is written.
- **Terms of each put in a delegated `offer`.** `btc_script` is in `scripts` and is removed by the call. `strike * 100,000,000 <= max_price * sats`. `premium * 10,000 >= strike * min_premium_bps`. `strike <= budget`, and the budget goes down by the strike. Now and `sell_by` are at most `valid_until`. `expiry_height <= last_expiry_height`. A cancelled offer refills neither the budget nor the scripts.
- **`seq`.** Every mandate, revoke, new owner and delegated offer adds 1. A mandate signed before any of them fails with 211, so a revoke also ends a signed mandate that is still on its way, and two budgets never add up.
- `cancel` and `withdraw` keep working for the delegate after `valid_until`, until a revoke. The delegate can cancel offers the owner wrote.
- To take back a signed mandate, revoke and sign a new one. Of two signed at the same `seq` the first on the ledger wins; after 211, read `mandate()` again.
- A ladder of 35 puts fits one transaction. The next one passes the limit of 16,384 bytes of events, and the whole call fails with nothing written.
- The owner key and its proof are public. The proof covers the `puts` address, so no one can deploy an account with your key and a `puts` of their own. Fund only an account whose id you deployed, or compare its code hash and `puts()` first.
- A revoke leaves offers on sale. Cancel them first.
- `puts` counts a script and an outpoint once per writer address. List a Bitcoin address in one account only, or one payment pays out in each.
- Sign `ADDRESS_V2` credentials (the default of stellar-sdk 17.4). They name the account. With the older `ADDRESS` kind, use one key per account.
- A mandate is one instance entry of at most 65,536 bytes. 1,800 addresses fit.

Errors (`writer`, from 201). The host reports a refused signature as `Error(Auth, InvalidAction)`; the code is in the diagnostic events of the simulation.

| code | name | code | name |
|---|---|---|---|
| 201 | BadMandate | 207 | PriceTooHigh |
| 202 | NoMandate | 208 | PremiumTooLow |
| 203 | NotDelegate | 209 | OverBudget |
| 204 | NotAllowed | 210 | ExpiryTooLate |
| 205 | MandateOver | 211 | StaleMandate |
| 206 | ScriptNotListed | | |

Events: `["mandate_set", delegate]` data `{budget, valid_until}`, `["mandate_revoked"]`, `["owner_set"]`.

## Measured costs (testnet, `ops/measure.sh`, 2026-12-28T10:29:16Z)

The limit is 400,000,000 instructions per transaction. Headers are real mainnet headers; the batch of 24 crosses a retarget and the batch of 144 is one day of Bitcoin.

| call | instructions | fee in XLM | transaction |
|---|---|---|---|
| submit, 1 header | 1,271,700 | 0.0006 | `14a87c40bc56b79f0249a2e62fee90eaf64b85c520ce0f4528683a4e07250cba` |
| submit, 6 headers | 2,473,373 | 0.3208 | `350e33bd70501048263db33d301993de7599125c9e30427c99e2b7edc027c471` |
| submit, 24 headers | 5,086,862 | 0.3212 | `6094340ed6f04e7e3bc1d9feedd9d2807af8f88f17813b9d21b619fad8b2109f` |
| submit, 144 headers | 21,145,835 | 2.8845 | `e9d356382830615dfa03d64476bd9d2710a2d5645dbcbf2b65d81db16fd269b5` |
| exercise | 3,038,712 | 0.0489 | `f82f72f128128eb88eb94615944adad92a1581793b5b733f29e7e692d7f20126` |

## deployments/testnet.json

```json
{ "network": "Test SDF Network ; September 2015", "rpc": "...", "deployed_at": "...",
  "headers": { "id": "C..", "wasm_hash": "..", "checkpoint": { "height": 0, "hash": "explorer order", "header": "hex" } },
  "puts": { "id": "C..", "wasm_hash": "..", "min_conf": 6, "max_tip_age_secs": 0, "min_expiry_blocks": 0, "max_open_strike": "0", "challenge_secs": 86400 },
  "cash": { "sac": "C..", "asset": "USDC:G..", "decimals": 7 } }
```
