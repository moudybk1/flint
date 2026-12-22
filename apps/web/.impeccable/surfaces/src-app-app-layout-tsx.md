---
version: 1
slug: "src-app-app-layout-tsx"
primary_target: "src/app/app/layout.tsx"
related_targets: ["src/app/app/page.tsx"]
---

# Trading terminal

Scope: `/app`, `/app/trade`, `/app/portfolio`, `/app/audit`. Mode: Operate.

Audience: judges running the demo, then writers and buyers. Tasks: get test funds, write and list an option, buy from the book, exercise, reclaim decayed collateral, check solvency and oracle state. Important states: no wallet, no funds, transaction pending, transaction failed with a reason, oracle stale (advisory), series settlement-only, series paused after a clawback, empty book, empty portfolio.

## Direction contract

THESIS: A terminal where quantities visibly move: option balances tick down and reclaimable collateral ticks up between chain reads, because decay is the product. It refuses the dark neon trading dashboard.

OWN-WORLD: Porcelain ground, flat white panels with indigo hairline borders and square corners, a Deep Orbit header of adjacent caps chips, panel titles as small caps labels with a coral square, square badges; the same language as the landing page. Azeret Mono tabular numerals, right-aligned in tables. Coral marks the decaying claim, periwinkle the unlocked collateral; teal, amber and crimson appear only as solvency, oracle and clawback states, always with a text label.

STORY: With no wallet and no funds, the visitor creates a demo wallet, gets test tokens, writes a call on the five-minute series, watches it decay, reclaims, buys and exercises, then confirms on the Audit screen that the vault covers every claim.

FIRST VIEWPORT: Deep Orbit top bar with logo, four tab chips (the active one white), network chip and wallet chip. Beneath it the guided demo: four named steps, each with a line on what it does, and one spark button. Left, "Pick an option" (name in words with the ticker beneath, halves every, still live, price, for sale). Right, the selected option: one sentence on what it is, Buy and Write, live figures, the decay curve with a moving now-marker, and the oracle reference marked advisory. A glossary of six words closes the screen.

FORM: Top-bar terminal with four tabs, standard web controls, code-led. Signature move: live numerals that tick every frame, with the decay curve's now-marker moving in step. seed: none (pinned) "4-screen trading terminal: Market & Decay Visualizer, Trade & Write, Portfolio & Reclaim, Solvency & Safety Audit" (FLINT PROJECT .pdf).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
