# Hardfloor

**Live on Stellar testnet: https://hardfloor.vercel.app/**

![The Hardfloor home page: a 45,000 USD floor for 40,000 sats, its payoff chart, a fee of 0.67 USDC and a payout of 18.00 USDC](docs/home-1440.png)

**Lock in a dollar floor for your bitcoin. If the price drops, send the coins to the writer's own Bitcoin address, and a Stellar contract pays you the strike in USDC.**

Hardfloor is a put option on native BTC. The contract checks a real Bitcoin payment against Bitcoin's own proof of work. It reads no price feed, uses no bridge and never holds BTC.

## How to run

```sh
git clone https://github.com/aarav1656/hardfloor && cd hardfloor && ops/demo.sh
```

It plays the whole story on testnet with fresh accounts: deploy, lock the strike, buy, relay real mainnet headers, prove the payment, pay the holder. It takes about 5 minutes and no BTC. It uses Rust through rustup, Stellar CLI 30, Node 22 or newer, `jq`, `curl` and GNU `timeout`.

**In the browser, with nothing to install:** open [Try it](https://hardfloor.vercel.app/try) and press **Start the full run**.

**The payment in the recorded run:** Bitcoin block **981,905**, txid [c3716032670717cfbe459e2093a3130d75c825431e1ec6b9f8a9db30510928ba](https://mempool.space/tx/c3716032670717cfbe459e2093a3130d75c825431e1ec6b9f8a9db30510928ba), 40,689 sats. It is a stranger's real mainnet transaction, not the holder's. It was already mined when the put was written, in a block the contract had not been given yet.

## Verify on testnet

| Contract | Address |
|---|---|
| Bitcoin headers | [CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD](https://stellar.expert/explorer/testnet/contract/CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD) |
| Puts | [CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5](https://stellar.expert/explorer/testnet/contract/CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5) |
| Writer account | [CB4SX6QQ5DYMH6ML2H4DHQGSQVWNDVWCOCCKHNHMS64UUNLZKW5Z5OHW](https://stellar.expert/explorer/testnet/contract/CB4SX6QQ5DYMH6ML2H4DHQGSQVWNDVWCOCCKHNHMS64UUNLZKW5Z5OHW) |

| What happened | Transaction |
|---|---|
| Real mainnet headers relayed | [4951735a](https://stellar.expert/explorer/testnet/tx/4951735aa46c8dec120ef2cdef8c1b13ca703cefe61373f548c2a3acc5f67970) |
| Payment proved, holder paid 18.31005 USDC | [cbb5e9a2](https://stellar.expert/explorer/testnet/tx/cbb5e9a221d5564740d102665f23412072e20b916bba899bdf3865b5c48cd4d6) |
| An owner signs a mandate with ML-DSA-65, a post-quantum key | [37332652](https://stellar.expert/explorer/testnet/tx/37332652f08c1e68cc5aab69b4157554401dd9e46f7d86c8f134478f0f0367f3) |
| Its delegate puts four floors on sale with one signature | [0a0b3491](https://stellar.expert/explorer/testnet/tx/0a0b3491a4dc1fe8ee971bb320681c30429337c51723540153d0253e6d93ebb6) |
| Two of them are settled, each by its own payment in block 981,996 | [0e8e8a73](https://stellar.expert/explorer/testnet/tx/0e8e8a73431d7bc5b599b569cb6e8dca7a1ebed2bc3a2a955f1045629f62f714) and [4cc6e95b](https://stellar.expert/explorer/testnet/tx/4cc6e95b9369e787b5271c70a699d74176798f4cb3767645b66249c41069d843) |

Check all of it without keys. The script reads every recorded transaction, compares the deployed code with your local build and the contract's blocks with two public Bitcoin APIs, and exits 1 on any mismatch:

```sh
stellar contract build && node ops/verify.mjs
```

Every step, with the refused calls, is in [deployments/testnet.json](deployments/testnet.json).

## A floor near the market price

With BTC at 49,154 USD (Coinbase and Kraken, 2026-12-28 00:39 UTC, Bitcoin block 981911), a writer offered a floor of **45,000 USD per BTC**.

| Settled put | |
|---|---|
| Bitcoin covered | 40,689 sats |
| Floor | 45,000 USD per BTC |
| Strike locked | 18.31005 USDC |
| Premium paid | 0.68 USDC |
| Bitcoin payment (mainnet block 981905) | [c3716032](https://mempool.space/tx/c3716032670717cfbe459e2093a3130d75c825431e1ec6b9f8a9db30510928ba) |
| Stellar payout of the strike | [cbb5e9a2](https://stellar.expert/explorer/testnet/tx/cbb5e9a221d5564740d102665f23412072e20b916bba899bdf3865b5c48cd4d6) |

BTC was above the floor, so a real holder would have kept the coins. The run shows that settlement works.

**On sale now, put 7:** 40,000 sats at a 45,000 USD floor, strike 18 USDC, premium 0.67 USDC. It is on sale until 2027-01-02 00:42 UTC and can be exercised up to Bitcoin block 982919. Its Bitcoin address is `bc1qky7w3kcnkawrfaap48yh0hvgxkkjjzn7squ5nq`, and we hold the key. **Do not send real bitcoin. The payout is test USDC with no value.** A purchase needs a header chain no more than 4 hours old: **Relay headers** in the app brings it up to date.

The premium is twice the Black-Scholes value of the put for a 7 day term, at the 30 day realized volatility (90%) and zero rate, rounded up to 0.01 USDC. The floor is 92% of spot rounded down to 500 USD. The writer chooses these numbers; the contract reads no price. All of them are in [deployments/testnet.json](deployments/testnet.json).

## Holders and writers

- **The holder:** a small miner or a freelancer paid in BTC who wants a known dollar floor without an exchange account.
- **The writer:** someone with idle USDC who is paid a premium while waiting to buy BTC at the strike.

## Dollar bills, bitcoin income

Miners and freelancers, in their own words:

> "We have expenses denominated primarily in United States dollars. As such, we are likely to need to sell a portion of the bitcoin we mine to generate dollars to meet expenses."
> Cipher Mining, a listed miner, [annual report for 2023](https://www.sec.gov/Archives/edgar/data/1819989/000095017024025442/cifr-20231231.htm)

> "Electricity for the miners was paid each month with the bitcoin mined. Of the .9 BTC mined between 2021 and today, .7 BTC went to electricity costs."
> A home miner with six machines, [r/Bitcoin, 2024](https://www.reddit.com/r/Bitcoin/comments/1cr3m1b/psa_i_lost_nearly_all_my_bitcoin_by_mining_bitcoin/)

> "Can't immediately pay my bills with it." and "Is influenced by the market trends, so if there's a crash like with Bitcoin, I lose money."
> A freelancer on why they do not take crypto, [r/freelance, 2018](https://www.reddit.com/r/freelance/comments/83xx0f/comment/dvlreeg/)

> "which crypto exchange allows for crypto options trading with expiration (call or put) without KYC?"
> A trader asking on [r/CryptoFutures, 2024](https://www.reddit.com/r/CryptoFutures/comments/1g6c3cr/crypto_exchange_with_call_or_put_options_without/)

What the options venues ask for, from their own pages:

- **Identity.** Deribit: "Each individual client is required to complete our Know-Your-Customer (“KYC”) process before they can make any deposits and start trading." ([Verify as Individual](https://support.deribit.com/hc/en-us/articles/25944516151965-Verify-as-Individual))
- **Custody.** Deribit: "Customers are required to deposit underlying Virtual Assets as initial and variation margin when they enter into derivative contracts" ([Custody Policy](https://support.deribit.com/hc/en-us/articles/25944547383453-Custody-Policy))
- **Residency.** Deribit is closed to residents of the United States, Canada and Japan, and to UK retail clients, among others. ([Restricted Jurisdictions](https://support.deribit.com/hc/en-us/articles/25944487427741-Restricted-Jurisdictions))
- **Size.** The smallest bitcoin option on these venues, read from their public APIs on 2026-12-28 13:13 UTC, with BTC at 48,298 USD (Coinbase):

| Venue | Smallest order | In coins' value | Source |
|---|---|---|---|
| Deribit, BTC settled | 0.1 BTC | 4,830 USD | [get_instruments](https://www.deribit.com/api/v2/public/get_instruments?currency=BTC&kind=option), `min_trade_amount` |
| Deribit, USDC settled | 0.01 BTC | 483 USD | [get_instruments](https://www.deribit.com/api/v2/public/get_instruments?currency=USDC&kind=option), `min_trade_amount` |
| Binance | 0.01 BTC | 483 USD | [exchangeInfo](https://eapi.binance.com/eapi/v1/exchangeInfo), `minQty` |
| Bybit | 0.01 BTC | 483 USD | [instruments-info](https://api.bybit.com/v5/market/instruments-info?category=option&baseCoin=BTC), `minOrderQty` |
| OKX | 0.01 BTC | 483 USD | [instruments](https://www.okx.com/api/v5/public/instruments?instType=OPTION&instFamily=BTC-USD), `minSz` times `ctMult` |

A put settled here covered 22,107 sats, 45 times less than 0.01 BTC, with no exchange account: put 28 in the ladder below.

## The payment, then the payout

1. **The writer locks USDC.** They name an amount of BTC, a strike, a premium, an expiry block and their own Bitcoin address.
2. **The holder pays the premium.** It goes straight to the writer.
3. **If BTC is worth more than the strike,** the holder does nothing and keeps the coins.
4. **If BTC is worth less,** the holder sends the coins to the writer's Bitcoin address before the expiry block.
5. **Anyone submits the proof.** The contract pays the strike to the recorded holder and to nobody else.

If no payment arrives, the writer gets the USDC back after a challenge period that leaves time for a late proof.

The `headers` contract follows Bitcoin mainnet. It checks proof of work, difficulty changes and median time, and it follows the chain with the most work. Anyone can relay headers. Neither `headers` nor `puts` has an admin key or an upgrade path.

## Before you send bitcoin

A Bitcoin payment cannot be undone, and the USDC arrives only after the payment is mined and proven. So the app checks first, and shows a Bitcoin address only when every check passes.

- **A payment mined after `expiry_height` is lost.** The writer keeps the coins and the holder gets nothing. The app shows this last safe block beside every put and hides the address when too little time remains.
- **The contract accepts a purchase only on fresh headers.** Its newest Bitcoin block may be at most 4 hours old. The app shows the age, disables the buy button when it is over the limit, and says why. **Relay headers** is one click, for anyone, with no wallet.
- **The contract checks that the bitcoin was paid, not who paid it.** Anyone's payment of the right size to a put's address pays that put's holder. So a writer uses a new address for every put, gives it to nobody else, and the app refuses an address that has any history.
- **A payment can be proven while the contract keeps its block:** at least 8,192 blocks, about 8 weeks. After a put's last block that leaves at least 3,872 blocks, about 27 days. The bound keeps the contract's storage finite, and a put's term is capped so that it always fits.
- **Offers are public:** the strike, the premium and the Bitcoin address of every put are on the ledger.
- Pay from your own wallet. A payment transaction over 120 KB, such as a large exchange batch, cannot be proven. [contracts/SURFACE.md](contracts/SURFACE.md) lists the address types.

## The price is for reading, the proof is for paying

The app shows a reference price from mempool.space or Coinbase, so a holder can judge a floor. No contract call takes a price. A test runs a put from offer to payout and asserts that the contract calls nothing but the header chain and the USDC token, and a second test asserts that the app cannot put a price into a call.

## A writer that keeps its main key offline

A desk that writes puts every day needs a key online. With a plain account that key can also send all the USDC away. The **writer account** splits the two:

| Key | What it can do |
|---|---|
| **Owner**, an ML-DSA-65 key (FIPS 204, post-quantum, CAP-87) | Everything: move USDC, sign a mandate, end it, hand the account over |
| **Delegate**, any Stellar address (CAP-71) | Offer puts on the terms the owner signed, cancel an unsold offer, collect a credit |

The mandate fixes the Bitcoin addresses, the highest price per bitcoin, the lowest premium, a budget, the last sale time and the last expiry block. The `puts` contract is unchanged and does not know any of this: it asks the writer to authorize, and the account answers.

**Someone who steals the delegate key can sell puts at the owner's own worst terms. They cannot send the USDC anywhere.** On testnet the delegate was refused a transfer, a mandate of its own, an unlisted address and a price above the ceiling. A mandate signed earlier and delivered late was refused as well. Play it yourself:

```sh
(cd web && npm ci) && node ops/writer.mjs
```

It needs Node 24.8 or newer. It waits for nothing but a payment the contract has not seen: if the contract is already at the tip, it says how many Bitcoin blocks to wait.

### A ladder of floors in one signature

Small holders need different sizes, floors and dates. One call, `offer`, puts them all on sale together, or none of them if one breaks a term. Each put keeps its whole strike locked and has its own Bitcoin address, so one payment never settles two. In the recorded run four puts went on sale under one delegate signature, for 9,360,560 instructions, and two holders were paid by two separate Bitcoin payments. Those payments are strangers' real mainnet transactions, not the holders'.

| Put | Floor | Size | Last block | State when recorded |
|---|---|---|---|---|
| 28 | 44,000 USD per BTC | 22,107 sats | 983009 | Settled, payment [1c8d6b89](https://mempool.space/tx/1c8d6b89c55e94b726d74858c9563ccd0148fdfc8ca19ec427a00dd8c840893c), payout [0e8e8a73](https://stellar.expert/explorer/testnet/tx/0e8e8a73431d7bc5b599b569cb6e8dca7a1ebed2bc3a2a955f1045629f62f714) |
| 29 | 42,000 USD per BTC | 31,239 sats | 984017 | Settled, payment [93121fad](https://mempool.space/tx/93121fad06b953a338117a86bb8460786b91f5230ff6c4fc6c2fbeac46a33705), payout [4cc6e95b](https://stellar.expert/explorer/testnet/tx/4cc6e95b9369e787b5271c70a699d74176798f4cb3767645b66249c41069d843) |
| 30 | 40,000 USD per BTC | 40,000 sats | 986033 | On sale |
| 31 | 44,000 USD per BTC | 20,000 sats | 983009 | Cancelled by the delegate |

Rules for an owner:

- List a Bitcoin address in one account only. `puts` counts a payment once per writer, so one payment to an address shared by two accounts pays out twice.
- Fund only an account you deployed yourself, or compare its code and its `puts()` address first.
- To take back a signed mandate, end the mandate and sign a new one.
- Ending the mandate stops new offers. Offers on sale stay on sale, so cancel them first.
- The mandate, its addresses and its limits are public.
- Nobody can recover a lost owner key, and the USDC in the account stays with it.

## Measured costs

Read on Stellar testnet with `ops/measure.sh`, 2026-12-28 10:29 UTC. The limit is 400,000,000 instructions per transaction. The headers are real mainnet headers.

| Call | Instructions | Share of the limit | Fee | Transaction |
|---|---|---|---|---|
| Relay 1 header | 1,271,700 | 0.3% | 0.0006 XLM | [14a87c40](https://stellar.expert/explorer/testnet/tx/14a87c40bc56b79f0249a2e62fee90eaf64b85c520ce0f4528683a4e07250cba) |
| Relay 24 headers across a difficulty change | 5,086,862 | 1.3% | 0.3212 XLM | [6094340e](https://stellar.expert/explorer/testnet/tx/6094340ed6f04e7e3bc1d9feedd9d2807af8f88f17813b9d21b619fad8b2109f) |
| Relay 144 headers, one day of Bitcoin | 21,145,835 | 5.3% | 2.8845 XLM | [e9d35638](https://stellar.expert/explorer/testnet/tx/e9d356382830615dfa03d64476bd9d2710a2d5645dbcbf2b65d81db16fd269b5) |
| Prove a payment and pay the holder | 3,038,712 | 0.8% | 0.0489 XLM | [f82f72f1](https://stellar.expert/explorer/testnet/tx/f82f72f128128eb88eb94615944adad92a1581793b5b733f29e7e692d7f20126) |

**Blocks needed after the checkpoint:** every header up to the payment's block and 5 more, for 6 confirmations. A chain that starts one block before the payment needs 6 headers. Larger open totals ask for 6 more confirmations per 10,000 USDC of sold puts.

## Tests

```sh
cargo test
```

Property tests cover the money rules of `puts` and of the writer account. `ops/mutate.sh` breaks one guard at a time and expects the tests to fail: [contracts/MUTATIONS.md](contracts/MUTATIONS.md) is its last output.

**Run the web app:** `cd web && npm ci && npm run dev`

`ops/demo.sh --replay` plays the story again on the contracts above. It waits for 7 new mainnet blocks, about 70 minutes.

## Test USDC, real bitcoin headers

- The Bitcoin headers and the Bitcoin payment in the demo are real mainnet data. **The payment is a stranger's transaction, not the holder's.** The demo picks a payment that already exists, so you can run it without BTC.
- No holder has yet sent their own BTC through Hardfloor.
- The USDC is Circle's testnet USDC. Hardfloor runs on testnet.
- The drill contract is the same code with a 1-block expiry and a 60-second challenge, so a reclaim can be shown in minutes.
- The review in `review/` is our own work, not a third-party audit.