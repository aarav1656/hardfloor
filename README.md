# Hardfloor

**Lock in a dollar floor for your bitcoin. If the price drops, send the coins to the writer's own Bitcoin address, and a Stellar contract pays you the strike in USDC.**

Hardfloor is a put option on native BTC. The contract checks a real Bitcoin payment against Bitcoin's own proof of work. It reads no price feed, uses no bridge and never holds BTC.

## A floor near today's price

With BTC at 49,154 USD (Coinbase and Kraken, 2026-12-28 00:39 UTC, Bitcoin block 981911), a writer offered a floor of **45,000 USD per BTC**.

| Settled put | |
|---|---|
| Bitcoin covered | 40,689 sats |
| Floor | 45,000 USD per BTC |
| Strike locked | 18.31005 USDC |
| Premium paid | 0.68 USDC |
| Bitcoin payment (mainnet block 981905) | [c3716032](https://mempool.space/tx/c3716032670717cfbe459e2093a3130d75c825431e1ec6b9f8a9db30510928ba) |
| Stellar payout of the strike | [cbb5e9a2](https://stellar.expert/explorer/testnet/tx/cbb5e9a221d5564740d102665f23412072e20b916bba899bdf3865b5c48cd4d6) |

The Bitcoin payment is a stranger's real mainnet transaction, not the holder's. It was already mined when the put was written, in a block the contract had not been given yet. BTC was above the floor, so a real holder would have kept the coins. The run shows that settlement works.

**On sale now, put 7:** 40,000 sats at a 45,000 USD floor, strike 18 USDC, premium 0.67 USDC. It is on sale until 2027-01-02 00:42 UTC and can be exercised up to Bitcoin block 982919. Its Bitcoin address is `bc1qky7w3kcnkawrfaap48yh0hvgxkkjjzn7squ5nq`, and we hold the key. **Do not send real bitcoin. The payout is test USDC with no value.** A purchase needs a header chain no more than 4 hours old: **Relay headers** in the app brings it up to date.

The premium is twice the Black-Scholes value of the put for a 7 day term, at the 30 day realized volatility (90%) and zero rate, rounded up to 0.01 USDC. The floor is 92% of spot rounded down to 500 USD. The writer chooses these numbers; the contract reads no price. All of them are in [deployments/testnet.json](deployments/testnet.json).

## Holders and writers

- **The holder:** a small miner or a freelancer paid in BTC who wants a known dollar floor without an exchange account.
- **The writer:** someone with idle USDC who is paid a premium while waiting to buy BTC at the strike.

## The payment, then the payout

1. **The writer locks USDC.** They name an amount of BTC, a strike, a premium, an expiry block and their own Bitcoin address.
2. **The holder pays the premium.** It goes straight to the writer.
3. **If BTC is worth more than the strike,** the holder does nothing and keeps the coins.
4. **If BTC is worth less,** the holder sends the coins to the writer's Bitcoin address before the expiry block.
5. **Anyone submits the proof.** The contract pays the strike to the recorded holder and to nobody else.

If no payment arrives, the writer gets the USDC back after a challenge period that leaves time for a late proof.

The `headers` contract follows Bitcoin mainnet. It checks proof of work, difficulty changes and median time, and it follows the chain with the most work. Anyone can relay headers. Neither contract has an admin key or an upgrade path.

## Contracts on testnet

| Contract | Address |
|---|---|
| Bitcoin headers | [CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD](https://stellar.expert/explorer/testnet/contract/CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD) |
| Puts | [CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5](https://stellar.expert/explorer/testnet/contract/CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5) |

| What happened | Transaction |
|---|---|
| Writer locks the strike | [ce8ec4d3](https://stellar.expert/explorer/testnet/tx/ce8ec4d32b6efcc09f37a63acf7fdd01976f692be16e4e468419474f9aea3b56) |
| Holder buys the put | [4da254bf](https://stellar.expert/explorer/testnet/tx/4da254bf9cd2ccc9670e094488de91f16c09febf907f4c8981c6cdbb92c9d589) |
| Real mainnet headers relayed | [4951735a](https://stellar.expert/explorer/testnet/tx/4951735aa46c8dec120ef2cdef8c1b13ca703cefe61373f548c2a3acc5f67970) |
| Payment proved, holder paid | [cbb5e9a2](https://stellar.expert/explorer/testnet/tx/cbb5e9a221d5564740d102665f23412072e20b916bba899bdf3865b5c48cd4d6) |
| Unused put reclaimed after the challenge | [d6c3592c](https://stellar.expert/explorer/testnet/tx/d6c3592c6e8c2bc25ae8dcd6ce5e7ad27fa647f3d574a5dadb6552ab2d830df6) |
| Put near the market offered | [9aa0bdc1](https://stellar.expert/explorer/testnet/tx/9aa0bdc1dd8430fe6fffe881c5acdaf171f8f77870e59b4bd07a0eedb6093e94) |

The same run shows the refusals: a forged header, a wrong amount, a replayed payment and an early reclaim. All steps are in [deployments/testnet.json](deployments/testnet.json).

## Run a put locally

You need Rust through rustup, Stellar CLI 30, Node 22 or newer, `jq`, `curl` and GNU `timeout`.

**Run the whole thing on testnet with fresh accounts. You need no BTC:**

```sh
ops/demo.sh
```

**Check the recorded deployment, without keys:**

```sh
stellar contract build && node ops/verify.mjs
```

It checks every transaction, compares the deployed code with your local build, compares the contract's blocks with two public Bitcoin APIs, and checks each demo put's floor against the recorded BTC price. It exits 1 on any mismatch.

`ops/demo.sh --replay` plays the story again on the contracts above. It waits for 7 new mainnet blocks, about 70 minutes.

**Run the tests:** `cargo test`

**Run the web app:** `cd web && npm ci && npm run dev`, then open **Try it**.

## Before you send bitcoin

- A payment mined after the expiry block is lost to the holder. The app shows the last safe block and hides the address when too little time remains.
- The writer must give an address that nobody else pays. A stranger's payment of the right size would also trigger the payout.
- [contracts/SURFACE.md](contracts/SURFACE.md) lists the address types and the payments that can be proved.

## Test USDC, real bitcoin headers

- The Bitcoin headers and the Bitcoin payment in the demo are real mainnet data. **The payment is a stranger's transaction, not the holder's.** The demo picks a payment that already exists, so you can run it without BTC.
- No holder has yet sent their own BTC through Hardfloor.
- The USDC is Circle's testnet USDC. Hardfloor runs on testnet.
- The drill contract is the same code with a 1-block expiry and a 60-second challenge, so a reclaim can be shown in minutes.
- The review in `review/` is our own work, not a third-party audit.
