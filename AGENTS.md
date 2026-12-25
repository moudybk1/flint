# Working in this repository

Flint Protocol: perpetual options on Stellar that decay by half-life instead of expiring. Soroban contracts in `contracts/`, one Next.js app in `apps/web/`, scripts in `scripts/`. Read `README.md` first.

## Commands

```bash
pnpm install              # once (corepack enable first)
pnpm demo                 # web app, development mode
pnpm typecheck            # must stay clean
pnpm build                # production build
pnpm contracts:test       # cargo test --workspace (28 tests, about a minute: the solvency fuzz runs 10,400 steps)
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings
node apps/web/src/lib/decay-math.ts   # self-check, prints "decay-math ok"
node apps/web/src/lib/format.ts       # self-check, prints "format ok"
node scripts/check-rpc-retry.ts       # self-check, prints "rpc retry ok" (offline, ten seconds)
pnpm verify:testnet       # end to end against the live deployment, with CPU and memory per call (about two minutes, real Testnet transactions)
```

Node runs the TypeScript in `scripts/` and `apps/web/src/lib/` directly, so those files use relative imports with the `.ts` extension. Files that only Next.js loads use the `@/` alias.

## Rules that are easy to break

- **Addresses come from `deployments/testnet.json`.** Never paste a contract id into code.
- **No secrets in the repo.** The relayer key is generated into `apps/web/.data/` (git-ignored) or read from `FLINT_RELAYER_SECRET`.
- **Amounts are integers with 7 decimals** (`UNIT = 10_000_000n`). The decay factor has 12 (`SCALE`). Convert to numbers only for display (`toNumber`), and parse user input with `toUnits`: it reads a decimal comma as well as a point, and refuses "1,234", which could be either number.
- **Size decaying amounts for execution.** A signature commits to exact nested-call amounts and the claim keeps decaying after signing. Anything like "exercise all" or "buy the whole ask" goes through `sizeForExecution`.
- **Keep the simulation leeway** in `invoke()` (`cpuInstructions`). Execution can cost more CPU than simulation predicted.
- **Simulation and execution are a ledger apart.** A transaction fails on any ledger entry its simulation did not touch, and others move the series in between. Name what a call may also need through the `mayTouch` argument of `invoke()`: a listing names the next `SPARE_ORDERS` order numbers (the book numbers orders in sequence), a new series the next `SPARE_SERIES` series numbers, a reclaim names both tokens (someone else's exercise adds proceeds). `invoke()` itself names the yield adapter for every call on the market or the book: one simulated in the same second as the series' last settlement skips it. `node scripts/demo-load.ts 16` checks this with a crowd, `node scripts/check-in-flight.ts` the adapter and new series.
- **Only `NothingTaken` may lead to another attempt.** `invoke()` throws it when a call was refused in simulation or failed on-chain. The guided demo buys through `actions.fillFirst`, which then moves on to the next ask, because another buyer can empty one in flight. Any other error may hide a purchase that landed, so it ends the attempt. The demo's saved progress lives in the terminal shell, above the screens, and is checked against the portfolio: a step whose position is gone must never leave a dead button. A ticket on Trade never switches asks by itself, not even one it opened on: when its ask is gone it says so and offers the next one at its price.
- **An ask is worth what its seller still holds.** The book's `get_orders` returns what was listed, and exercising spends listed options too. Read asks through `flint.asks`, which cuts each to its backing. A fill the simulation shortens is refused before it is signed: its cost keeps decaying and would no longer match.
- **A full book must not cost a seller their place.** Options move and decay after they are listed, so `make_room` in `flint_book` checks asks again when all 64 places are taken: five per listing, which keeps it under the 35M instruction budget (31.1M at worst on Testnet, on a series with the yield adapter; local cost estimates read about 3M lower). Good asks go to the back of the queue, so do not read the index as an order of price or age.
- **An XLM balance is not what a wallet can spend.** The network keeps a minimum in the account and every call takes a fee. Limits and "Use max" read `spendable` from the portfolio (`flint.spendableXlm`); only a displayed holding reads `amount`.
- **Every RPC request is retried in one place**, the wrapped `server.httpClient.post` in `lib/stellar.ts`. Do not add retries around single calls. A `sendTransaction` whose answer was lost is never repeated, because it may have landed.
- **Nothing waits forever.** `components/boot.tsx` reloads a page whose stylesheet or scripts did not arrive (twice at most, then it says so), `app/error.tsx` does the same for a screen whose code is gone after a deploy, and every request has a time limit (`usePoll`, the RPC client, the faucet). Give a new `fetch` an `AbortSignal.timeout` too.
- **Settlement never reads an oracle.** Prices are advisory and must be labelled so in the UI.
- **Never invent numbers.** Everything shown comes from a chain read; mocks are labelled as mocks.
- **Never read every series one by one.** The demo adds one every ten minutes, and a new server instance starts with an empty cache. Series that have run out come from one bulk read of the ledger (`spentSeries` in `lib/server/views.ts`), and so does the question which of them a wallet has a position in (`flint.heldAmong`). What needs the contract's arithmetic is still asked of the contract. `node scripts/check-old-series.ts` compares the two.
- **Server work that outlives a response goes through `after()`.** The live demo is on Vercel, where an instance is frozen once the response is sent. Module state (caches, the faucet lanes) is per instance.
- **The relayer signs for the demo series only**, and the guided demo runs on no other: anyone can open a five-minute series, so `listSeries` picks by creator, and among those the newest that still has the relayer's asks (`isStocked`, which the keeper reads too), because two instances can open one each at the same moment. An account carries one transaction at a time, and every instance shares the relayer, so anything a visitor waits for goes out on a lane (`onLane` in `lib/server/relayer.ts`). `node scripts/faucet-load.ts 25` checks it under load. Friendbot refills the relayer below `LOW_XLM`; `node scripts/check-refill.ts` checks that and which series the demo takes. Do not budget fees from one measurement: Testnet's rent rate moves several-fold within a day.
- **`.vercelignore` is an allowlist.** `vercel deploy` uploads the working tree, so a new top-level file the build needs must be added there, and nothing else should be.
- **The landing page must not import `@stellar/stellar-sdk`.** It uses `lib/live.tsx` and the API. Wallet and transaction code lives in `lib/client.tsx` and `lib/stellar.ts`.

## Interface conventions

The look follows the SharpLink reference (landing.love/sites/sharplink) in Flint's own brand. The system is stated by the constants at the top of `apps/web/src/components/landing.tsx` (`SHELL`, `LABEL`, `H2`, `CHIP`, `GHOST`, `SOLID`, `GUIDE`).

- Brand tokens are in `apps/web/src/app/globals.css`: no black anywhere, Deep Orbit `#1E1B4B` is the darkest surface. Coral Spark marks the live claim and the primary action; periwinkle marks unlocked collateral; teal, amber and crimson carry state only.
- Corners are square: every radius token is 2px. No pills. Markers, badges and status swatches are small squares; the one round mark is the pulsing live dot.
- Small uppercase labels (`LABEL` on the landing page, `label-caps` in the terminal) name chips, readouts and table heads. Sections and panels are named by a real heading, with no label or marker above it.
- Landing actions are chips: a caps label box with an arrow square beside it (`Action`), 32px high; `big` (48px) is for the one choice a section asks for. The header is a bar of adjacent chips over a blur with a thin wash of the section's own tone, which keeps the ink legible when a dark panel passes under it; its ink follows the section under it, read from `data-tone="dark|light"` markers in DOM order. A section whose gradient crosses from light to dark places an empty `<i data-tone>` where the ink should flip.
- Landing surfaces are the `bg-*` utilities in `globals.css` (`bg-dusk`, `bg-sky`, `bg-morning`, `bg-nightfall`, `bg-daybreak`, `bg-evening`, `bg-panel`, `bg-panel-lit`, `bg-night`). Dark is Deep Orbit and light is Porcelain Mist; anything between uses the twilight ramp (`--dusk-1` to `--dusk-8`), which leans to sky blue at its light end and whose chroma is deliberately low. Do not put raw periwinkle, a brighter indigo or a lavender tint into a gradient: large areas of it read as neon. Dark surfaces carry `--grain`. Light reaches a dark surface as a glow or a curved horizon, not as a flat stripe. Margins hug the edge (`SHELL`). A three-column section may draw a dotted guide down one gutter (`Guides`), never one a heading spans; rules are dotted hairlines.
- Numerals use the `num` utility (Azeret Mono, tabular). Figures that change continuously use `LiveNum`, which repaints per frame without re-rendering React. The exception is display-size figures on the landing page (mechanism stats, proof cards, the footer's two live shares): they use the text face, because the mono full stop is too wide at that size. The footer's pair changes continuously, so it is painted by `Big` in `landing.tsx`: tabular digits, with the point and the sign kept outside them.
- Text on the spark gradient is Deep Orbit. State text on white uses the darker inks (`ok-ink`, `warn-ink`), since the brand state colours fail contrast as small text.
- Chart colours are `CHART` in `components/ui.tsx`. They were validated for the Deep Orbit surface; do not substitute the raw brand coral.
- The landing page's object is `components/sculpture.tsx`: the emblem as chrome, rendered with three.js, which only that file may import and only dynamically. Its metal stays neutral silver; colour comes from the two enamel strips, which are bound to a live share. Do not replace it with particles, blobs or a stock 3D shape.
- Motion on the landing page is GSAP inside `useMotion`, which only runs when the visitor has not asked for reduced motion. First-paint entrances are CSS so content is never hidden without a script. Hidden start states are set only when an element reaches the viewport (`onArrive`), so a fast scroll cannot leave a section invisible.
- In the terminal, Deep Orbit carries what is read and white carries what is operated. Every screen is wrapped in `Screen` (`app/app/terminal.tsx`): a dark stage with the screen's name, its live readouts (`Stat`) and the guided demo strip (four named steps, spelled out on Market and one line elsewhere), then the work surface. Trade shows what happens next (`BuyNext`, `WriteNext`) beside the ticket, before anything is signed. The selected series and its charts are a dark instrument (`bg-night`) standing on the ground, never a dark card inside a white panel. Tables, tickets and forms are flat white panels: one hairline border, no shadow. `shadow-lift` is for things above the page (menus, toasts, tooltips). The terminal keeps its dense 13/14/15px scale; only names (screen, instrument, panel) are larger. Long lists show what a visitor can act on and put the rest behind one control.
- Landing sections run: hero, How it works, buyer and writer either side of a live vault, Safety, the demo, Proof with the vault table, FAQ, footer. The demo section shows a real capture of Market (`src/assets/market*.webp`): retake both files when that screen changes. The hero says in one plain sentence what the product is before any other claim.
- Name an option in words with `seriesName` ("tJQQQ call at 500"); the ticker and `#id` are secondary, in `num`. The interface says "still live" and "unlocked", "halves every", "price" and "for sale", not decay factor, half-life column, ask or series. Counts go through `optionCount`, field text through `toInput`.
- Each terminal screen names its next action. Spark buttons are for that action only: the guided demo's current step on Market, a ticket's submit on Trade, Reclaim on Portfolio. On the other screens the demo strip's button is `white`, so two sparks never compete; a ticket's submit becomes the wallet or faucet step while one is missing, instead of a disabled button. A stale reference price is a header chip, not a banner: it changes nothing a visitor can do.
- Edges are shared. A dark instrument has a 1px border in its own colour (`border-orbit`), because a white panel's hairline moves its text in by one pixel. Panels that stand side by side give their lists the same line shape and the same number of lines. A figure never parts from its unit (`Row`), a label never wraps above a figure that has a neighbour, and a phone table drops columns before it overflows; check 320, 360 and 390px.
- Anything the landing page decides by width goes through `gsap.matchMedia`, not a one-time `innerWidth`: turning a phone crosses 768px.
- No gradient text, no one-sided border bars.

## Contracts

- `soroban-sdk` is pinned to `=30.0.0`. Contracts are configured in `__constructor`.
- Every state-changing entry point in `flint_market` settles the caller against the current decay factor first. New entry points must do the same.
- Overflow-prone products use `mul_div_floor` / `mul_div_ceil` (256-bit, checked). Round against the caller.
- Error codes repeat between contracts, so `explain()` finds the one that refused in the simulation's events, never in the error text. `node scripts/check-errors.ts` checks the sentences against the live contracts.
- Adding a contract error or event means updating `ERRORS` in `apps/web/src/lib/stellar.ts` and `describeEvent()` in `apps/web/src/lib/events.ts`.
