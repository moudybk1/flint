# Submission kit

Two things to paste and perform: the DoraHacks BUIDL text, and the script for the walkthrough video. Every figure below was measured on 22 December 2026 and is reproducible with the command beside it.

## 1. DoraHacks BUIDL

Fill in yourself: team members, track, contact, and the video link once it is uploaded.

**Name**

Flint Protocol

**One line**

Perpetual options for Stellar real-world assets that halve on a clock instead of expiring, with no margin, no liquidations and no oracle at settlement.

**Links**

- Live demo: https://flint-vert.vercel.app
- Terminal: https://flint-vert.vercel.app/app
- Source: https://github.com/moudybk1/flint
- Video: _add after upload_

**Description**

### The problem

Options on tokenized real-world assets inherit three problems from the venues that list them. They expire, so a position has to be rolled and liquidity is split across dates. They are margined, so a gap in the underlying, such as a Monday open after a weekend, liquidates writers. And they settle against an oracle, so a stale or manipulated price can settle a position wrongly. Regulated assets add a fourth: an issuer can claw tokens back out of a shared vault.

### What Flint does

A Flint option has no expiry. Its claim halves every half-life, continuously, and the collateral behind the part that has decayed unlocks back to the writer, who can take it out at any time without closing the position.

- **Fully collateralised.** A call locks the underlying one for one; a put locks the strike. There is no margin, so there is nothing to liquidate.
- **Physical exercise, no oracle.** The holder pays the strike and receives the asset from the vault. Settlement never reads a price. Prices shown in the interface are advisory and labelled so.
- **One vault per series.** A clawback on one asset pauses that series and cannot touch another. A paused series on Testnet shows this.
- **One signature to write and list.** `mint_and_ask` locks collateral and lists the options on the on-chain order book in one transaction.

### What is built

- Six Soroban contracts on Stellar Testnet (`soroban-sdk` 30.0.0): the market engine, an order book, an oracle guard that takes the median of Reflector, RedStone and Chainlink feeds, a yield adapter, and the test token and price feed.
- A four-screen terminal (Market, Trade, Portfolio, Solvency audit) and a landing page, both reading live from the contracts.
- A guided demo: four steps under every screen's title run the whole lifecycle on Testnet with a wallet created in the browser. No extension and no faucet page are needed.
- A REST API and index, a deploy script, and an end-to-end verification script.

### Evidence

| Claim | Measured | Reproduce |
| --- | --- | --- |
| The whole lifecycle runs on Testnet | 11 asserted steps, 9 transactions (10 when it opens its own series) | `pnpm verify:testnet` |
| Every call fits the CPU budget | Largest call 6,798,243 instructions (`mint_and_ask`) against a 35,000,000 budget | printed by `pnpm verify:testnet` |
| Solvency holds under random flows | 10,400 random operations over 26 seeds, every invariant checked after each | `pnpm contracts:test` |
| Decay math is accurate | 10,000 random samples against floating point | `pnpm contracts:test` |
| A new visitor finishes the demo quickly | Wallet creation to physical exercise in 45 seconds of transaction time | the guided demo at `/app` |

### What is real and what is mocked

Real on Testnet: the market, the order book, the oracle guard and its three XLM feeds, every series, every transaction the interface sends.

Mocked, and labelled as mocks in the interface: the yield venue (5% APY), the tJQQQ price feed (it imitates market hours, so it reads stale at weekends by design), and the tokens tJQQQ, tUSDC and tSAFO.

Not built: the order book fee and the yield fee from the Mainnet plan, and a put series on Testnet (the contracts support and test puts). MetaMask is not offered because its Stellar connector signs for Mainnet only. The contracts are unaudited.

### Judge it in two minutes

1. Open https://flint-vert.vercel.app/app.
2. Click **Create wallet and fund it**, then follow the three steps that appear: write a call, reclaim what decayed, buy and exercise.
3. Open **Audit**: every series is covered 100% by its own vault.

## 2. Walkthrough video

Target length 2:45. Record the live site at 1440 × 900 in a private window, so the guided demo starts at step 1. Each transaction takes about five seconds to confirm: keep recording, the wait is part of the proof. The header chip "price stale, advisory only" is expected outside US market hours and needs no apology.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 | Landing page, top. Let the emblem turn for three seconds. | "This is Flint: perpetual options for real-world assets on Stellar. They never expire, and nobody gets liquidated." |
| 0:12 | Click **Mechanism** in the header ("Half-life, not expiry."). Drag across the chart. | "Instead of an expiry date, an option's claim halves every half-life. One line is what the holder can still exercise. The other is collateral that has unlocked back to the writer." |
| 0:30 | Click **Launch the terminal**. Market screen; point at the live percentages. | "Everything here is read from contracts on Testnet. This series halves every five minutes, so you can watch it decay." |
| 0:45 | Guided demo strip: click **Create wallet and fund it**. Wait for the confirmation. | "A new visitor needs no extension. One click creates a wallet in the browser, funds it through Friendbot and sends test tokens." |
| 1:00 | Click **Lock 1 tJQQQ and list**. | "Now I write a call. One signature locks one tJQQQ as collateral and lists the option on the on-chain order book." |
| 1:15 | The unlocking counter runs. Click **Reclaim now**. Open the hash link in the confirmation at the bottom right. | "The option is already decaying, and the collateral behind the decayed part is mine again. I take it back without closing the position. Here is the transaction on Stellar Expert." |
| 1:40 | Click **Buy 0.5 options**, then **Exercise**. | "Now the buyer's side. I buy half an option from the book, and my loss is capped at that premium. Then I exercise: I pay the strike, and the vault delivers the asset. No oracle is read at any point." |
| 2:05 | Open **Portfolio**. | "Portfolio shows what I hold and what I wrote, with the claim still decaying." |
| 2:15 | Open **Audit**. Point at "5 of 5" and at the paused series. | "Every series has its own vault and is covered one hundred percent. This one was paused by an issuer clawback, and no other series was affected." |
| 2:30 | Terminal window: the end of `pnpm verify:testnet`, with its resource table. | "The repository verifies itself: this script runs the whole lifecycle on Testnet and checks every call against the CPU budget. The contract tests fuzz the solvency invariants over ten thousand random operations." |
| 2:42 | Landing page footer, the two live figures. | "Flint Protocol. Perpetual options, zero liquidations, live on Stellar Testnet." |
