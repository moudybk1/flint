<!-- impeccable:product-schema 1 -->
# Flint Protocol

Facts below come from `FLINT PROJECT .pdf` and `Flint_Protocol_Brand_Kit/`. Lines marked *(inferred)* were derived from those two sources rather than confirmed in conversation.

## Platform

Web. One Next.js app with two surfaces: a marketing landing page at `/` and a four-screen trading terminal at `/app`. Desktop first; both must stay usable on a phone.

## Stack

Next.js 15, React 19, Tailwind CSS v4, Recharts, GSAP + Lenis (landing motion), `@stellar/stellar-sdk` 17, Stellar Wallets Kit. Soroban contracts in Rust (SDK 30). Node 22.18+, pnpm 9.

## Users

- **Hackathon judges** (Stellar Hacks: Full Orbit, DoraHacks). Technical, short on time, at a laptop. They want to see the whole lifecycle work on Testnet in a few minutes and to check the safety claims themselves.
- **RWA holders who write options.** Hold tokenized treasuries or equities on Stellar and want premium income on top of base yield without margin or liquidation risk.
- **Option buyers.** Want capped downside and physical exercise at any time, including when markets and oracles are closed.

## Product Purpose

Liquidation-free perpetual options for Stellar real-world assets. An option has no expiry; its claim halves every half-life, and the collateral behind the decayed part unlocks back to the writer. Every option is 100% physically collateralized, exercise is physical, and settlement never reads an oracle.

## Positioning

Options that cannot be liquidated and cannot be mispriced at settlement, because there is no margin and no settlement oracle. Approved lines:

- Hero: "Perpetual RWA Options. Zero Liquidations."
- Writers: "Earn option premiums on top of your Blend & treasury APY."
- Buyers: "Capped downside. Exercise physically — even on weekends."

## Operating Context

A hackathon submission running on Stellar Testnet. All tokens are test tokens with no value. The landing page is reached from the submission page; the terminal is where judging happens. *(inferred)* A first-time visitor has no wallet set up, so a built-in Testnet demo wallet is the default path.

## Capabilities and Constraints

- Live on Testnet: write (mint and list), buy, exercise, reclaim decayed collateral, solvency audit, oracle guard, clawback isolation.
- The yield adapter and the tJQQQ price feed are mocks, and are labelled as such. Mock market hours are 14:30–21:00 UTC on weekdays, so the tJQQQ feed reads stale at weekends by design.
- Fees: 5 bps on exercise. The order book charges no fee in this build.
- No mainnet deployment, no audit, no real assets. Never claim otherwise.
- Numbers shown in the UI come from chain reads. Never invent volume, TVL, users or partners.

## Brand Commitments

- No-black palette: Royal Indigo `#312E81`, Deep Orbit `#1E1B4B`, Orbit Periwinkle `#6366F1`, Coral Spark `#FB7185`, Warm Apricot `#FDBA74`, Porcelain Mist `#F7F8FC`. Never pure black, charcoal or heavy dark slabs.
- Semantic colours carry state only: Solvency Teal `#0D9488`, Oracle Amber `#F59E0B`, Clawback Crimson `#E11D48`.
- Type: Schibsted Grotesk for UI and headlines, Azeret Mono for numerals (tabular, right-aligned in tables), Audiowide only inside the logo and ultra-short display.
- The logo is never recoloured, stretched, shadowed or rendered in 3D. The indigo wordmark never sits on a dark surface.
- No cliché crypto imagery (coins, rockets, neon grids).
- Both surfaces follow the SharpLink reference (landing.love/sites/sharplink) in Flint's own brand: square corners, small uppercase labels, chip actions with an arrow square, full-bleed indigo-to-ice gradients, dotted guides, an annotated central object, numbered sequence cards, a sticky scroll list and a cropped wordmark at the foot, with more animation and motion than the reference. The user asked for this style twice; treat it as settled.

## Evidence on Hand

- Contracts deployed on Testnet; addresses in `deployments/testnet.json`, transactions in the deploy log.
- 24 contract tests including solvency fuzzing; decay math accurate to 1e-12 against a float reference.
- A clawback drill executed on Testnet: 30% of one series' collateral clawed back, contained to that series.
- Live solvency, order book and oracle reads through `/api/v1/*`.

## Product Principles

1. Show the mechanism working rather than describe it.
2. Every number is real and traceable to a contract read or a transaction.
3. The demo must succeed for someone with no wallet and no test funds.
4. Safety states (stale oracle, paused series) are stated plainly, with what still works.

## Accessibility

WCAG AA contrast on both surfaces. Full keyboard operation with visible focus. `prefers-reduced-motion` reduces spatial motion on the landing page and keeps the live numbers. State is never carried by colour alone.
