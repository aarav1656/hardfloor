# Hardfloor

**Live on Stellar testnet: https://hardfloor.vercel.app/**

**Watch the demo:** https://www.youtube.com/watch?v=3yiXZDLUmfA

![The Hardfloor home page: a 45,000 USD floor for 40,000 sats, its payoff chart, a fee of 0.66 USDC and a payout of 18.00 USDC](docs/home-1440.png)

**Lock in a dollar floor for your bitcoin. If the price drops, send the coins to the writer's own Bitcoin address, and a Stellar contract pays you the strike in USDC.**

Hardfloor is a put option on native BTC. The contract checks a real Bitcoin payment against Bitcoin's own proof of work. It reads no price feed, uses no bridge and never holds BTC.

## How to run

```sh
git clone https://github.com/aarav1656/hardfloor && cd hardfloor && ops/demo.sh
```

It plays the whole story on testnet with fresh accounts: deploy, lock the strike, buy, relay real mainnet headers, prove the payment, pay the holder. It takes about 9 minutes and no BTC. It uses Rust through rustup, Stellar CLI 30, Node 22 or newer, `jq`, `curl` and GNU `timeout`.

**In the browser, with nothing to install:** open [Try it](https://hardfloor.vercel.app/try) and press **Start the full run**.

**The payment in the recorded run:** Bitcoin block **982,102**, txid [40b623ad1af2eeccacdf81a4576019b35c0fd3484bd9dcbe0df36e26a596e685](https://mempool.space/tx/40b623ad1af2eeccacdf81a4576019b35c0fd3484bd9dcbe0df36e26a596e685), 20,316 sats. It is a stranger's real mainnet transaction, not the holder's. It was already mined when the put was written, in a block the contract had not been given yet.

## Verify on testnet

| Contract | Address |
|---|---|
| Bitcoin headers | [CC2ZRJG2SAKMCIE5WOIOZCJDL7A2BZKYIR5SQS5SLE3EZMVGNO3JKVZ5](https://stellar.expert/explorer/testnet/contract/CC2ZRJG2SAKMCIE5WOIOZCJDL7A2BZKYIR5SQS5SLE3EZMVGNO3JKVZ5) |
| Puts | [CBOWBMICF3T6KWXMMJ7IBTTIP7IGX42IXIKSTGWXHSCWPVAZ3N5DM2Y5](https://stellar.expert/explorer/testnet/contract/CBOWBMICF3T6KWXMMJ7IBTTIP7IGX42IXIKSTGWXHSCWPVAZ3N5DM2Y5) |
| Writer account | [CBQ72KSA6EPJFR4KPQX43ZF5GR6G7PFT365NRHCIMVFE7UMKO4PPJOLI](https://stellar.expert/explorer/testnet/contract/CBQ72KSA6EPJFR4KPQX43ZF5GR6G7PFT365NRHCIMVFE7UMKO4PPJOLI) |

| What happened | Transaction |
|---|---|
| Real mainnet headers relayed | [1911f63d](https://stellar.expert/explorer/testnet/tx/1911f63dd17a511e75f6ae2d0b3518713a6fbc6879e9d68196e806ea7ff605fe) |
| Payment proved, holder paid 9.1422 USDC | [da4f1443](https://stellar.expert/explorer/testnet/tx/da4f1443408d08b287588784ed59481afd55a5b701eb087b73515aa73801e385) |
| An owner signs a mandate with ML-DSA-65, a post-quantum key | [1598a761](https://stellar.expert/explorer/testnet/tx/1598a76115d42128522dda8123292e230db08e93d7c1b11b526a53d10648b636) |
| Its delegate puts four floors on sale with one signature | [225122e3](https://stellar.expert/explorer/testnet/tx/225122e305d4655c9cb225b48c58b009afb202f8367fdb2605056fb68c19a1d2) |
| Two of them are settled, each by its own payment in block 982,110 | [61935bb8](https://stellar.expert/explorer/testnet/tx/61935bb81bff259b0fde2e752c4bc0991f42506bbdf8cc34ea1d0f93533072fe) and [6cf3d559](https://stellar.expert/explorer/testnet/tx/6cf3d559ad2d0bd80d576ab89124cf908203a8c872bfdcd623e765fd6ec00344) |

Check all of it without keys. The script reads every recorded transaction, compares the deployed code with your local build and the contract's blocks with two public Bitcoin APIs, and exits 1 on any mismatch:

```sh
stellar contract build && node ops/verify.mjs
```

The deployed wasm is in [deployments/wasm](deployments/wasm). It is a macOS arm64 build, and CI rebuilds it from source on every push and matches it with the chain: [![wasm](https://github.com/aarav1656/hardfloor/actions/workflows/wasm.yml/badge.svg)](https://github.com/aarav1656/hardfloor/actions/workflows/wasm.yml)

Every step, with the refused calls, is in [deployments/testnet.json](deployments/testnet.json).

## A floor near the market price

With BTC at 49,181 USD (Coinbase and Kraken, 2026-12-29 05:35 UTC, Bitcoin block 982109), a writer offered a floor of **45,000 USD per BTC**.

| Settled put | |
|---|---|
| Bitcoin covered | 20,316 sats |
| Floor | 45,000 USD per BTC |
| Strike locked | 9.1422 USDC |
| Premium paid | 0.34 USDC |
| Bitcoin payment (mainnet block 982102) | [40b623ad](https://mempool.space/tx/40b623ad1af2eeccacdf81a4576019b35c0fd3484bd9dcbe0df36e26a596e685) |
| Stellar payout of the strike | [da4f1443](https://stellar.expert/explorer/testnet/tx/da4f1443408d08b287588784ed59481afd55a5b701eb087b73515aa73801e385) |

BTC was above the floor, so a real holder would have kept the coins. The run shows that settlement works.

**Put 3, on sale until 2027-01-03 05:38 UTC:** 40,000 sats at a 45,000 USD floor, strike 18 USDC, premium 0.66 USDC. It can be exercised up to Bitcoin block 983117. Its Bitcoin address is `bc1q759gvk0yvppka3hqtuluyfs0s722n9pxf8ehmk`, and we hold the key. **Do not send real bitcoin. The payout is test USDC with no value.** A purchase needs a header chain no more than 4 hours old: **Relay headers** in the app brings it up to date.

**On sale for four weeks and more, puts 16 and 17:** each stays on sale until 2027-01-30 08:06 UTC and can be exercised up to Bitcoin block 986879, about 29 days of Bitcoin blocks. Put 16 is written by the demo writer: 40,000 sats at a 45,000 USD floor, strike 18 USDC, premium 0.62 USDC, Bitcoin address `bc1qu4kh38vjeedu2ay9yf25hkz0vd0td3f83vjnty`. Put 17 is written by the writer account with the owner's ML-DSA-65 signature: 30,000 sats at the same floor, strike 13.50 USDC, premium 0.46 USDC, Bitcoin address `bc1qtsnl6hrfjxs4wvjwegvqware2dhm47j5k9hkrv`. Each holds its whole strike and we hold the key of each address. Put 12, the same kind of put at a 46,000 USD floor, is sold: our own test wallet paid its 0.60 USDC premium in [d9761b68](https://stellar.expert/explorer/testnet/tx/d9761b68d09ab2855f62fd9d28e7b7c57e53821866f1c6b472fae0458d25d77c).
The premium follows the market: Deribit asked 0.028 BTC for its 29 January 45,000 USD put on 2027-01-01 08:06 UTC ([public order book](https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option)), and the writer asks that price for 40,000 sats plus 10%, rounded up to 0.01 USDC. `ops/long-puts.mjs` reads the listing and writes both puts. The floor is 92% of spot rounded down to 1,000 USD. The shorter puts use twice the Black-Scholes value at 30 day realized volatility. The writer chooses these numbers; the contract reads no price. All of them are in [deployments/testnet.json](deployments/testnet.json).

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

A put settled here covered 20,316 sats, 49 times less than 0.01 BTC, with no exchange account: put 1 in the table above.

On-chain option venues skip the account as well. They settle in cash on a price feed, as [Kairos](https://github.com/Teolhyn/kairos) does on Stellar testnet. Hardfloor buys the coins themselves at the floor: the holder pays real bitcoin to the writer, and the contract reads that payment from Bitcoin's own headers.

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

The mandate fixes the Bitcoin addresses, the highest price per bitcoin, the lowest premium, a budget, the last sale time and the last expiry block. The `puts` contract is unchanged and does not know any of this: it asks the writer to authorize, and the account answers. The owner key arrives with a proof of ownership over the key and the address of its `puts` contract, so a stranger cannot deploy the same code with your key, your proof and a `puts` contract of his own.

**Someone who steals the delegate key can sell puts at the owner's own worst terms. They cannot send the USDC anywhere.** On testnet a key proof made for another `puts` contract was refused at deploy, and the delegate was refused a transfer, a mandate of its own, an unlisted address and a price above the ceiling. A mandate signed earlier and delivered late was refused as well. Play it yourself:

```sh
(cd web && npm ci) && node ops/writer.mjs
```

It needs Node 24.8 or newer. It waits for nothing but a payment the contract has not seen: if the contract is already at the tip, it says how many Bitcoin blocks to wait.

### A ladder of floors in one signature

Small holders need different sizes, floors and dates. One call, `offer`, puts them all on sale together, or none of them if one breaks a term. Each put keeps its whole strike locked and has its own Bitcoin address, so one payment never settles two. In the recorded run four puts went on sale under one delegate signature, for 9,367,263 instructions, and two holders were paid by two separate Bitcoin payments. Those payments are strangers' real mainnet transactions, not the holders'.

| Put | Floor | Size | Last block | State when recorded |
|---|---|---|---|---|
| 4 | 45,000 USD per BTC | 31,800 sats | 983123 | Settled, payment [fecfc643](https://mempool.space/tx/fecfc643aec874da8fcc54a35a24181da5607f141ffb8b1f9458a5cec050dca5), payout [61935bb8](https://stellar.expert/explorer/testnet/tx/61935bb81bff259b0fde2e752c4bc0991f42506bbdf8cc34ea1d0f93533072fe) |
| 5 | 43,000 USD per BTC | 31,689 sats | 984131 | Settled, payment [29392747](https://mempool.space/tx/293927472ffca55cbf5f491c733f85a3804926d387f34466ee4f09784ac84d7e), payout [6cf3d559](https://stellar.expert/explorer/testnet/tx/6cf3d559ad2d0bd80d576ab89124cf908203a8c872bfdcd623e765fd6ec00344) |
| 6 | 41,000 USD per BTC | 40,000 sats | 986147 | On sale |
| 7 | 45,000 USD per BTC | 20,000 sats | 983123 | Cancelled by the delegate |

Rules for an owner:

- List a Bitcoin address in one account only. `puts` counts a payment once per writer, so one payment to an address shared by two accounts pays out twice.
- Fund only an account you deployed yourself, or compare its code and its `puts()` address first.
- To take back a signed mandate, end the mandate and sign a new one.
- Ending the mandate stops new offers. Offers on sale stay on sale, so cancel them first.
- The mandate, its addresses and its limits are public.
- Nobody can recover a lost owner key, and the USDC in the account stays with it.

## Measured costs

Read on Stellar testnet with `ops/measure.sh`, 2026-12-29 05:43 UTC. The limit is 400,000,000 instructions per transaction. The headers are real mainnet headers.

| Call | Instructions | Share of the limit | Fee | Transaction |
|---|---|---|---|---|
| Relay 1 header | 1,271,700 | 0.3% | 0.0006 XLM | [78dece19](https://stellar.expert/explorer/testnet/tx/78dece19c4ad93932ef57352e02e468471c2b85d06a56a302155ca69d08d39f1) |
| Relay 24 headers across a difficulty change | 5,086,862 | 1.3% | 0.3440 XLM | [76c029bc](https://stellar.expert/explorer/testnet/tx/76c029bc080db75e3adf4c44d68c42aeddb25cdc26a8c63ac7715b14d06e727f) |
| Relay 144 headers, one day of Bitcoin | 21,145,835 | 5.3% | 3.0891 XLM | [de3c7598](https://stellar.expert/explorer/testnet/tx/de3c7598a76c0e5ad6d1c663669e36a432993f8092b8674a11f3e7a70cbcc7c3) |
| Prove a payment and pay the holder | 3,039,596 | 0.8% | 0.0522 XLM | [0d776191](https://stellar.expert/explorer/testnet/tx/0d776191932eaef82ac65ab50b28be1de43201926f6613190f3427ccea446a57) |

**Blocks needed after the checkpoint:** every header up to the payment's block and 5 more, for 6 confirmations. A chain that starts one block before the payment needs 6 headers. Larger open totals ask for 6 more confirmations per 10,000 USDC of sold puts.

## The first version

The first version of Hardfloor stays on testnet, and its whole record stays in [deployments/first-version](deployments/first-version). Its contracts, with their own evidence:

| First version | Address |
|---|---|
| Bitcoin headers | [CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD](https://stellar.expert/explorer/testnet/contract/CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD) |
| Puts | [CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5](https://stellar.expert/explorer/testnet/contract/CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5) |
| Writer account | [CB4SX6QQ5DYMH6ML2H4DHQGSQVWNDVWCOCCKHNHMS64UUNLZKW5Z5OHW](https://stellar.expert/explorer/testnet/contract/CB4SX6QQ5DYMH6ML2H4DHQGSQVWNDVWCOCCKHNHMS64UUNLZKW5Z5OHW) |

| First version, what happened | Transaction |
|---|---|
| A stranger's payment in block 981,905 (40,689 sats), proved, holder paid 18.31005 USDC | [cbb5e9a2](https://stellar.expert/explorer/testnet/tx/cbb5e9a221d5564740d102665f23412072e20b916bba899bdf3865b5c48cd4d6), payment [c3716032](https://mempool.space/tx/c3716032670717cfbe459e2093a3130d75c825431e1ec6b9f8a9db30510928ba) |
| A ladder of four puts, two settled by strangers' payments in block 981,996 | [0e8e8a73](https://stellar.expert/explorer/testnet/tx/0e8e8a73431d7bc5b599b569cb6e8dca7a1ebed2bc3a2a955f1045629f62f714) and [4cc6e95b](https://stellar.expert/explorer/testnet/tx/4cc6e95b9369e787b5271c70a699d74176798f4cb3767645b66249c41069d843) |

## Tests

```sh
cargo test
```

`cd web && npm test` covers the app: the address gate, the Bitcoin proof, the sale dates, the payment finder and the fallback between Bitcoin sources.

Property tests cover the money rules of `puts` and of the writer account. `ops/mutate.sh` breaks one guard at a time and expects the tests to fail: [contracts/MUTATIONS.md](contracts/MUTATIONS.md) is its last output.

**Run the web app:** `cd web && npm ci && npm run dev`

**Keep the header chain fresh:** `node ops/relay.mjs` sends the contract every Bitcoin block it lacks from a new faucet account, and [a workflow](.github/workflows/relay.yml) runs it on GitHub without a stored key. While the chain is fresh a purchase is one transaction; after four hours the app relays first. `node ops/relay.mjs --check` reads the age without sending.

`ops/demo.sh --replay` plays the story again on the contracts above. It waits for 7 new mainnet blocks, about 70 minutes.

## Test USDC, real bitcoin headers

- The Bitcoin headers and the Bitcoin payment in the demo are real mainnet data. **The payment is a stranger's transaction, not the holder's.** The demo picks a payment that already exists, so you can run it without BTC.
- No holder has yet sent their own BTC through Hardfloor.
- The USDC is Circle's testnet USDC. Hardfloor runs on testnet.
- The drill contract is the same code with a 1-block expiry and a 60-second challenge, so a reclaim can be shown in minutes.
- The review in `review/` is our own work, not a third-party audit.