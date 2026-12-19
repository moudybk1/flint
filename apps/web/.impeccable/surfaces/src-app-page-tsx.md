---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: []
---

# Landing page

Scope: `/`, the marketing page. Mode: Persuade.

Audience: hackathon judges first, then RWA holders and option buyers. Job: understand in one viewport what an option without expiry or liquidation is, believe it because the numbers are live from Testnet, and open the terminal. Proof: live series data, solvency reads and the clawback drill from `/api/v1/*`. Constraints: brand kit rules in PRODUCT.md; no invented metrics; Testnet only.

Memorable moment: the Flint emblem as a chrome instrument, whose coral strip is the share of a live option still claimable, read from the chain.

## Direction contract

THESIS: An option here is a quantity that halves, not a date that expires. The page shows one body of collateral halving and returning to its writer, with live Testnet numbers on it. It refuses the crypto landing default: neon on black, a stat row and three icon cards.

OWN-WORLD: Full-bleed gradients that run between Deep Orbit and ice, dark for the opening and the close, light for the reading sections. Square corners throughout. Coral-to-apricot spark is reserved for the live claim and the primary action; periwinkle is unlocked collateral. Small uppercase labels, adjacent chips with an arrow square, dotted vertical guides and hairlines, dotted line art, annotation boxes tied to the object by dashed leaders. Schibsted Grotesk at regular weight with tight tracking for headlines; Azeret Mono tabular numerals for small and table figures; Audiowide only inside the logo.

STORY: The visitor understands that the claim decays and the collateral comes back; believes it because the vault, the order book and the solvency ratio on the page are live reads; opens the terminal and runs the four-step demo.

FIRST VIEWPORT: Full-bleed Deep Orbit over a lit horizon, with a periwinkle glow behind the object and a fine grain. Logo top left, a row of adjacent caps chips top right ending in "Launch terminal" with a coral arrow square. Headline "Perpetual RWA Options. Zero Liquidations." top left on two lines at up to 5.75rem, two stacked chip actions beneath it. Right of centre, the emblem rendered as chrome in WebGL, two orbit rings about a coral spark; two legend tags carry its live figures. Along the foot: the deployment credential bottom left, the one-sentence description beside it, and a translucent live-series card bottom right.

PAGE: Mechanism (three columns: headline, draggable decay chart card, four numbered step cards), Guarantees (sticky list of five on a light-to-indigo gradient with the pinned object), Interlude (dotted frame with a wireframe), Statement (word-by-word highlight), Writers and buyers (icon list beside the live vault table), Proof (three clawback-drill cards), FAQ (native details rows), Footer (three columns, legal row, cropped wordmark).

FORM: Annotated-object landing after the SharpLink reference, code-led (no image generation in this session). Signature interaction: dragging the decay curve scrubs time and the figures follow. Motion grammar: things arrive by being drawn and leave by decaying. seed: none (pinned) "use this https://www.landing.love/sites/sharplink/ as a website tempalte but please polish it to be more better with add more animation and motion", "refer to @Flint_Protocol_Brand_Kit/ for the brand identity and logo"; then, after the first build: "the website is still bad, UI UX layouting bad, please refer to https://www.landing.love/sites/sharplink/ i wanna same style website like that".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
