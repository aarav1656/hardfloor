# Hardfloor

**Lock in a dollar floor for your bitcoin. If the price drops, send the coins to the writer's own Bitcoin address, and a Stellar contract pays you the strike in USDC.**

Hardfloor is a put option on native BTC. The contract checks a real Bitcoin payment against Bitcoin's own proof of work. It reads no price feed, uses no bridge and never holds BTC.

## Who it is for

- **The holder:** a small miner or a freelancer paid in BTC who wants a known dollar floor without an exchange account.
- **The writer:** someone with idle USDC who is paid a premium while waiting to buy BTC at the strike.

## How it works

1. **The writer locks USDC.** They name an amount of BTC, a strike, a premium, an expiry block and their own Bitcoin address.
2. **The holder pays the premium.** It goes straight to the writer.
3. **If BTC is worth more than the strike,** the holder does nothing and keeps the coins.
4. **If BTC is worth less,** the holder sends the coins to the writer's Bitcoin address before the expiry block.
5. **Anyone submits the proof.** The contract pays the strike to the recorded holder and to nobody else.

If no payment arrives, the writer gets the USDC back after a challenge period that leaves time for a late proof.

The `headers` contract follows Bitcoin mainnet. It checks proof of work, difficulty changes and median time, and it follows the chain with the most work. Anyone can relay headers. Neither contract has an admin key or an upgrade path.

## Live on Stellar testnet

| Contract | Address |
|---|---|
| Bitcoin headers | [CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD](https://stellar.expert/explorer/testnet/contract/CBV4F4E3K6DR6KC7JLI53NXE7PFZKKYKRQKRFL7O4EDA4SLMKFBNJ7HD) |
| Puts | [CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5](https://stellar.expert/explorer/testnet/contract/CDK7OWIQBUUQJWZJSACE4UOT76ANDX4JOJ2BMFJRBNAFLEE5R4CMFLN5) |

| What happened | Transaction |
|---|---|
| Writer locks the strike | [6fa1f319](https://stellar.expert/explorer/testnet/tx/6fa1f3196b64385376401e579748ce6d828b3b07ec5a951f5bda9adcaec06b13) |
| Holder buys the put | [1595383a](https://stellar.expert/explorer/testnet/tx/1595383a820bbca17ff7a67069db3f135cb01fa3c20fafb9fdeb9504ee40c919) |
| Real mainnet headers relayed | [c400df09](https://stellar.expert/explorer/testnet/tx/c400df09d27ad0221425891ee0de9aea4721ee919f07ad217892ca63e45588d1) |
| Payment proved, holder paid | [6ca2281b](https://stellar.expert/explorer/testnet/tx/6ca2281b42cc65fccf9b9e5253e404e793236ed75aed3d6d9e7f1ffaa2de9e03) |
| Unused put reclaimed after the challenge | [9f819916](https://stellar.expert/explorer/testnet/tx/9f8199160834615851380bef3acb1511a8acfd345933b31b5cce1f34eee764c0) |

The same run shows the refusals: a forged header, a wrong amount, a replayed payment and an early reclaim. All steps are in [deployments/testnet.json](deployments/testnet.json).

## How to run

You need Rust through rustup, Stellar CLI 30, Node 22 or newer, `jq`, `curl` and GNU `timeout`.

**Run the whole thing on testnet with fresh accounts. You need no BTC:**

```sh
scripts/demo.sh
```

**Check the recorded deployment, without keys:**

```sh
stellar contract build && node scripts/verify.mjs
```

It checks every transaction, compares the deployed code with your local build, and compares the contract's blocks with two public Bitcoin APIs. It exits 1 on any mismatch.

**Run the tests:** `cargo test`

**Run the web app:** `cd web && npm ci && npm run dev`, then open **Try it**.

## Before you send bitcoin

- A payment mined after the expiry block is lost to the holder. The app shows the last safe block and hides the address when too little time remains.
- The writer must give an address that nobody else pays. A stranger's payment of the right size would also trigger the payout.
- [contracts/INTERFACE.md](contracts/INTERFACE.md) lists the address types and the payments that can be proved.

## What is real and what is a test asset

- The Bitcoin headers and the Bitcoin payment in the demo are real mainnet data. **The payment is a stranger's transaction, not the holder's.** The demo picks a payment that already exists, so you can run it without BTC.
- No holder has yet sent their own BTC through Hardfloor.
- The USDC is Circle's testnet USDC. Hardfloor runs on testnet.
- The drill contract is the same code with a 1-block expiry and a 60-second challenge, so a reclaim can be shown in minutes.
- The review in `audit/` is our own work, not a third-party audit.
