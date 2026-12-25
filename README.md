# Flint Protocol

**Perpetual RWA Options. Zero Liquidations.**

Liquidation-free perpetual options for Stellar real-world assets. An option here has no expiry date: its claim halves every half-life, and the collateral behind the decayed part unlocks back to its writer. Every option is 100% physically collateralised, exercise is physical, and settlement never reads an oracle.

Built for Stellar Hacks: Full Orbit. The contracts are deployed on **Stellar Testnet** and this repository contains everything that talks to them: six Soroban contracts, a landing page, a four-screen trading terminal, a REST API with a SQLite index, and the deploy and verification scripts.

**Live demo:** https://flint-vert.vercel.app

![The landing page: the Flint emblem in chrome, its coral strip bound to the live claim of a series on Testnet](docs/landing.jpg)

| Market | Trade | Solvency audit |
| --- | --- | --- |
| ![Market screen: the list of options beside a live decay curve](docs/terminal-market.jpg) | ![Trade screen: the buy ticket, what happens next, and the options for sale](docs/terminal-trade.jpg) | ![Audit screen: coverage per series and the vault behind one of them](docs/terminal-audit.jpg) |

> Testnet only. The tokens are test tokens with no value and the contracts have not been audited.

## Run it

You need Node 22.18 or newer. Nothing else: the contracts are already deployed and no `.env` is required.

```bash
corepack enable
pnpm install
pnpm demo
```

Open the address Next.js prints, normally <http://localhost:3000> (it picks the next free port if 3000 is taken).

- `/` is the landing page. Its chrome emblem and every figure on it are live reads from Testnet.
- `/app` is the terminal. A strip under each screen's title names the four steps of an option's life (fund, write, reclaim, exercise) and walks through them one button at a time:

| Step | What happens on chain |
| --- | --- |
| 1. Get test funds | A wallet is created in your browser, Friendbot funds it, and the faucet sends tJQQQ and tUSDC. |
| 2. Write a call | Locks 1 tJQQQ in the five-minute series and lists the option at 20 tUSDC (`mint_and_ask`). |
| 3. Reclaim what decayed | A counter shows collateral unlocking at 60 fps; one click takes it back (`reclaim_decayed`). |
| 4. Buy and exercise | Buys half an option from the book (`fill_ask`), then pays the strike and receives tJQQQ (`exercise`). |

A fresh five-minute series is created and seeded with asks about every ten minutes while the app is in use, so decay is always visible in real time. If its asks are bought up, the server lists new ones there, or opens a fresh series when that one is past its first half-life, so step 4 finds an ask within about half a minute. The demo only runs on a series its own relayer opened: anyone can open one (`pnpm verify:testnet` does), at any strike.

To connect Varial (formerly Freighter), xBull, Albedo, LOBSTR, Rabet or Hana instead of the built-in demo wallet, use **Connect** in the terminal header and set the wallet to Testnet.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm demo` | Starts the web app in development mode. |
| `pnpm build` then `pnpm start` | Production build and server. |
| `pnpm verify:testnet` | Two fresh accounts run write, list, buy, decay, reclaim and exercise against the live deployment, asserting balances at each step, printing every transaction link and holding each call to the CPU budget. Takes about two minutes. |
| `node scripts/faucet-load.ts 25` | Sends 25 new visitors to a running app's faucet at the same moment and checks on-chain that each was paid in both tokens. Takes the app's URL as a second argument. |
| `node scripts/demo-load.ts 16` | Sixteen fresh accounts run the guided demo's steps on one series at the same moments, buying in pairs from one ask that has enough for one; everyone has to get through every step, and the book may not offer more than its sellers hold afterwards. |
| `node scripts/check-in-flight.ts` | Buys on the weekly series right after another transaction there, and opens three series at the same moment: neither may fail because of what others did in between. Takes about a minute. |
| `node scripts/check-errors.ts` | Makes the live contracts refuse eleven calls and checks that each refusal reads as the right sentence, then locks the most XLM the app offers to lock. Takes about half a minute. |
| `node scripts/check-old-series.ts` | Starts like a new server and checks that the series that have run out are listed from one bulk read, with the figures the contract gives, and that nobody's position in them goes missing. Read only, about fifteen seconds. |
| `node scripts/check-rpc-retry.ts` | Offline self-check: requests the RPC turns away are asked again, and a transaction that may have landed is not sent twice. |
| `pnpm indexer` | Keeps the SQLite index (snapshots, oracle ticks, events) current without a browser open. `pnpm indexer --once` runs a single pass. |
| `pnpm contracts:test` | 28 contract tests, including the clawback path, 10,000 decay samples against floating point, and a solvency fuzz of 10,400 random operations over 26 seeds with every invariant checked after each. Takes about a minute. |
| `pnpm contracts:build` | Builds the six WASM contracts (needs the Stellar CLI and the `wasm32v1-none` Rust target). |
| `pnpm deploy:testnet` | Deploys a fresh copy of everything and rewrites `deployments/testnet.json`. Resumable; see the header of `scripts/deploy-testnet.sh`. |
| `pnpm typecheck` | TypeScript check for the web app and scripts. |

## How it works

### Half-life decay

A long position stores a scaled balance. Its live claim is that balance times the series' decay factor

```
D(Δt) = 2^(−Δt / H)        12-decimal fixed point, rounded down
```

so every claim in a series halves each half-life `H` without any per-account update. When a writer mints, the collateral for the full option is locked. As the option decays, the same share of collateral becomes claimable by writers, pro rata, at any time and without closing the position.

On chain the multiplier is `2^−k · e^(−ln2 · r / H)` for `Δt = kH + r`. The exponential is a sixth-order Taylor polynomial evaluated at `x/16` with 18 decimals and squared four times, which keeps the error under 1e-12 against a float reference (the same polynomial applied directly is only good to about 1.5e-5). Products that can exceed 128 bits go through the host's checked 256-bit integers, so an overflow reverts.

### What follows from full collateral

- **No liquidation, no margin.** Nothing is borrowed. A buyer can lose the premium and nothing else.
- **No oracle in settlement.** `exercise` swaps the strike for the underlying straight from the vault. The oracle guard exists for display and is never called by the market.
- **Isolated series.** Each series keeps its own books and each asset its own reserve. If an issuer claws collateral back, `sync_clawback_haircut` (callable by anyone) measures the shortfall, writes it down pro rata inside the affected series and pauses it. Other series are untouched.

### Contracts

| Contract | Role | Address on Testnet |
| --- | --- | --- |
| `flint_market` | Options engine: `create_series`, `mint_option`, `exercise`, `reclaim_decayed`, `accrue_decay`, `sync_clawback_haircut`, long transfers and allowances, `get_solvency_audit`. | `CDCZW5YUDBJ7RKXICA2DEG2O6WTOCSG542HWPMYTE6LOVO55B2IXKURW` |
| `flint_book` | Non-custodial ask book priced per live option: `place_ask`, `mint_and_ask`, `fill_ask`, `cancel_ask`. The seller keeps the option until it is bought; the book holds an allowance that expires with the order. A series has 64 places. Only held options can be listed, and a full book gives the places of asks that can no longer deliver, or else of the dearest one, to new asks. | `CDIPMYWD6WWHF6PDADF7T3N7YH65F6NBORMSUEJPESNHADOH6XDP5CZR` |
| `flint_oracle_guard` | Median of three feeds per asset (Reflector, RedStone and Chainlink formats) with staleness and deviation limits. Advisory. | `CA7ININIJNIFOII4AYDUMXVFAJVHCQZYC2QTHCLT7M5XMBC2NMMSFHUT` |
| `flint_yield_adapter` | Mock yield venue paying 5% APY on idle collateral. | `CAR7KSNVFR5QLTOO2NE6R5QDPI2JPMHDSOZPUAXVULUZ3FW67E4PU7L2` |
| `mock_rwa_token` | Test tokens with a faucet and issuer clawback: tJQQQ, tUSDC, tSAFO. | see `deployments/testnet.json` |
| `mock_price_feed` | Mock equity price that only updates 14:30 to 21:00 UTC on weekdays. | `CA6JEL6QTQHCNVXEACDHZWWNBRZERRHG6BZC26Y64E4V2WS6GIIJVOM7` |

`deployments/testnet.json` is the single source of truth for addresses; the web app, the API and the scripts all read it. Open any address at `https://stellar.expert/explorer/testnet/contract/<address>`.

Fees: 5 bps on exercise, taken out of the strike payment (the buyer pays exactly strike × quantity). The book charges nothing.

### Verified on Testnet

`pnpm verify:testnet` funds two fresh accounts and runs the whole lifecycle against the deployed contracts, then reads back what each transaction consumed and fails if any call used 35,000,000 CPU instructions or more. This is the run of 25 December 2026; every run produces a new set.

| # | Step | Call | CPU instructions | Memory | Transaction |
| --- | --- | --- | ---: | ---: | --- |
| 1 | Friendbot funded both accounts; faucet sent 10.0000000 tJQQQ to the writer | `faucet` | 642,469 | 1,215 KB | [`c4dd813496ca…`](https://stellar.expert/explorer/testnet/tx/c4dd813496ca9f3b03c8c61c688956b0bdc703b39be8ef346cf479ae194c25c1) |
| 2 | Faucet sent 10000.0000000 tUSDC to the buyer | `faucet` | 642,188 | 1,215 KB | [`3a0fb6ca693f…`](https://stellar.expert/explorer/testnet/tx/3a0fb6ca693f6d241e11982a15a48be778a389e9c5bea039dab3d6d2e166a9c9) |
| 3 | Using five-minute series #318 | read only | | | |
| 4 | Writer locked 1.9999999 tJQQQ and listed 1.9999999 options at 20 tUSDC | `mint_and_ask` | 7,984,163 | 4,240 KB | [`85d65f8496fa…`](https://stellar.expert/explorer/testnet/tx/85d65f8496faab8318fb39057eeb13c00cf0a8eea06f9825efc4d5b88a29ad4e) |
| 5 | Buyer bought 0.5000000 options; writer received 10.0000000 tUSDC of premium | `fill_ask` | 5,438,912 | 3,180 KB | [`248195e7d0ee…`](https://stellar.expert/explorer/testnet/tx/248195e7d0ee7d73f4a831fc44b02093aa3b02fa796f205f72f1184b0c48ad63) |
| 6 | Anyone can checkpoint the decay factor: now 0.548412 | `accrue_decay` | 1,237,034 | 1,333 KB | [`8a9a61426775…`](https://stellar.expert/explorer/testnet/tx/8a9a6142677568333fa370e9de7eaaa4f8937894c4c67e2f3ea6499a45127c48) |
| 7 | Writer reclaimed 0.1974990 tJQQQ of decayed collateral without closing the position | `reclaim_decayed` | 3,059,029 | 2,665 KB | [`693c92d847aa…`](https://stellar.expert/explorer/testnet/tx/693c92d847aae962ed7dd4bbc876ca98564d7bb3f16805d7f71b62b2c496d2cf) |
| 8 | Buyer exercised 0.4253335 options: paid 212.6667500 tUSDC, received 0.4253335 tJQQQ | `exercise` | 4,606,218 | 3,010 KB | [`df216dccf6c7…`](https://stellar.expert/explorer/testnet/tx/df216dccf6c723e834aa900d23530f97f24044b23817575514efb739cae2a18a) |
| 9 | Writer collected 61.1404189 tUSDC of exercise proceeds | `reclaim_decayed` | 4,132,111 | 2,893 KB | [`4e4380d2f4ca…`](https://stellar.expert/explorer/testnet/tx/4e4380d2f4ca1fda8a92ee90d45ba1d11b9ae7cb57ac7fae18f8a5e7392148f0) |
| 10 | Writer cancelled the rest of the ask | `cancel_ask` | 1,527,644 | 2,547 KB | [`7e193a89a062…`](https://stellar.expert/explorer/testnet/tx/7e193a89a0626d2d7fa45f0416426d22d0deede52ef4db38bfce1c827a00502b) |
| 11 | Series #318 is solvent at 100.00% coverage; the vault holds 9.3374036 tJQQQ | read only | | | |

The largest call is `mint_and_ask` at 8.0 million instructions: under a quarter of the brief's 35 million budget and 2% of Testnet's 400 million per transaction. On a full book, where it also has to make room, it took up to 31.1 million. `create_series`, which this run did not need, used 1,499,687 in [an earlier one](https://stellar.expert/explorer/testnet/tx/c1517795b159c4340cfe7c5919d256f57150d3382f366ca1f3f06df0e56e3cfb). Memory is 1.2 to 4.1 MB per call, which is over the 400 KB the brief asks for and a tenth of Testnet's 40 MiB limit; a plain token `faucet` call already uses 1.2 MB, so that figure is out of reach for these contracts.

The clawback drill on series #4 is two more: the issuer's clawback [`2ef33aec104e04e1e3d8a5472d641143d56bae51d747557f734c2305f583a858`](https://stellar.expert/explorer/testnet/tx/2ef33aec104e04e1e3d8a5472d641143d56bae51d747557f734c2305f583a858) and the write-down anyone may trigger [`71ebad56ae697879620fb41413faa76300a9353214c9a52d1f90693bc422bfea`](https://stellar.expert/explorer/testnet/tx/71ebad56ae697879620fb41413faa76300a9353214c9a52d1f90693bc422bfea).

### Web app and API

`apps/web` is one Next.js 15 app.

- **Landing** (`/`): laid out after the SharpLink reference. A chrome emblem rendered in WebGL and bound to the live demo series (its coral strip shortens as the claim decays), a decay chart you can drag through time, what a buyer and a writer each pay, get and risk, a sticky list of the five guarantees, the clawback drill with the live vault table, and an FAQ.
- **Terminal** (`/app`): Market (pick an option and see its decay curve, with a glossary), Trade and write (the ticket, what the next three halvings and an exercise would do, and the offers), Portfolio and reclaim, Solvency and safety audit. Options are named in words, such as "tJQQQ call at 500", with the ticker and series id beside them.
- **API** (`/api/v1`): chain reads shaped for the UI, plus an index in SQLite (`node:sqlite`, stored in `apps/web/.data/flint.db`). Reads are cached for four seconds; an older one is still served for up to thirty more while a fresh read loads behind it, so pages never wait on the chain for data they already have. Every view carries its chain timestamp, so decaying figures stay exact, and the cache is dropped after each transaction.

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/series` | Every series with decay factor, live supply, vault balance, best ask, coverage and status. |
| `GET /api/v1/series/:id/orderbook` | Resting asks with quantities as of now. |
| `GET /api/v1/series/:id/solvency` | The on-chain solvency audit plus recorded history. |
| `GET /api/v1/oracles/guard` | Per-asset guard status and the three feeds behind it. |
| `GET /api/v1/portfolio/:address` | Balances, long and short positions, open asks and recent activity for an account. |
| `GET /api/v1/events?limit=&series=` | Indexed contract events. |
| `POST /api/v1/faucet` `{ "address": "G..." }` | Friendbot funding plus tJQQQ and tUSDC. Visitors are paid side by side: 25 at once all had their tokens within 25 seconds. |

Index tables: `option_series`, `series_snapshots`, `orderbook_asks`, `protocol_events`, `oracle_feed_ticks`. The index is a cache of public chain data and can be deleted at any time.

### Configuration

Everything is optional. See `apps/web/.env.example`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_FLINT_RPC_URL` | Soroban RPC endpoint. Defaults to the public Testnet RPC. |
| `NEXT_PUBLIC_SITE_URL` | Public URL, used for social preview links. |
| `FLINT_RELAYER_SECRET` | Secret key of the Testnet account that seeds the demo series. If unset, one is generated on first use, Friendbot-funded and stored in `apps/web/.data/relayer.json` (git-ignored, mode 0600). |
| `FLINT_DISABLE_KEEPER` | Set to `1` to stop the server creating and stocking the five-minute series. The guided demo then has nothing to run on. |
| `FLINT_DATA_DIR` | Where the SQLite index and relayer key live. |

No secret is committed to this repository. The demo wallet's key lives in the browser's `localStorage` and is only ever valid on Testnet.

### Hosting

The live demo runs on Vercel from this repository, with no other service behind it.

```bash
npx vercel deploy --prod
```

- **Project settings:** root directory `apps/web`, framework Next.js. Vercel runs it on Node.js 26.
- **`FLINT_DATA_DIR=/tmp`:** the only writable path there.
- **`FLINT_RELAYER_SECRET`:** a Testnet key of its own, stored as a secret. Every deployment needs its own relayer, because two apps signing with one account collide on sequence numbers.
- **`.vercelignore` is an allowlist.** `vercel deploy` uploads the working tree, not the git index, so only the web app, the lockfile and `deployments/testnet.json` are sent.

What differs from a local run:

- **The index is temporary and per server instance.** Activity is rebuilt from the RPC's event history, but the solvency history only covers the minutes since that instance started. Durable history needs a hosted database.
- **A serverless instance is frozen between requests.** The demo series upkeep is registered with Next's `after()`, and a read past its ttl waits for the chain instead of being served stale.
- **The demo leaves a series behind every ten minutes.** Each instance reads the ones that have run out straight from the ledger, 200 to a request, and asks the contract only about the rest.
- **Several instances can try to roll the demo series at once.** They share one relayer account, so most lose and try again a minute later, but two can each open a series. The demo then runs on the newest one that has asks, and an empty one is left to decay.

## Repository layout

```
contracts/            Six Soroban contracts (Rust, soroban-sdk 30)
apps/web/             Next.js app: landing, terminal, API, index
  src/lib/            decay-math, stellar (reads and transactions), server/ (views, store, relayer)
  src/app/            routes: /, /app/*, /api/v1/*
  src/components/     landing, sculpture, charts, shared controls
scripts/              deploy-testnet.sh, verify-testnet.ts, indexer-worker.ts
deployments/          testnet.json: addresses, series ids, drill transactions
Flint_Protocol_Brand_Kit/   logo, palette, type and usage rules
```

## Things worth knowing

These are places where the build differs from a literal reading of the brief, or where Testnet forced a choice.

- **Constructors, not `initialize`.** Contracts are configured atomically at deploy time with `__constructor`, which removes the front-running window an `initialize` function has.
- **No MetaMask.** The brief names it beside Varial, but MetaMask's Stellar connector (`@metamask/connect-stellar` 0.3.0) only signs for Mainnet, and Flint is on Testnet. The wallet menu offers the kit's Testnet-capable wallets and the built-in demo wallet.
- **Mocks are labelled as mocks.** The yield venue and the tJQQQ price feed are test contracts. The feed imitates market hours, so tJQQQ reads "stale" at weekends by design. Exercise still works then, which is the point.
- **XLM staleness is relaxed to one hour on Testnet.** The real oracle networks update their Testnet feeds far less often than on Mainnet. tJQQQ keeps the production parameters (300 s, 150 bps).
- **Minimum half-life is five minutes**, which is what the guided demo uses. The long-dated series halve every seven days.
- **The index is SQLite, in process.** API routes refresh it lazily while pages are open; `pnpm indexer` does the same on a loop. There is no separate database to run.
- **A relayer account exists.** It only holds Friendbot XLM and test tokens, and rolls the five-minute demo series. Friendbot refills it when it drops below 5,000 XLM. Faucet drips do not use it: each server instance sends them from ten throwaway accounts it keeps in memory, because an account carries one transaction at a time.
- **The clawback drill is real.** Series #4 (tSAFO) had 30% of its vault clawed back on Testnet and was written down to 0.70 per claim. Both transactions are linked from the Audit screen and recorded under `evidence` in `deployments/testnet.json`.
- **Three Soroban details the client handles for you.** A signature commits to the exact amounts of nested calls, so "max" amounts are sized for the ledger the transaction lands in (`sizeForExecution`), since the claim keeps decaying after you sign. Execution can need more CPU than simulation predicted, so transactions are assembled with instruction leeway. And a reclaim simulated in the same ledger that last settled the position pays nothing, so it would carry no token transfer in its footprint and fail a ledger later; `actions.reclaim` waits until the chain shows a payout.
- **Load time, measured on the live site on 22 December 2026.** On a repeat visit the terminal's page load event fires at 0.2 s and the series data arrives at 1.0 s, inside the brief's 1.5 s. A first visit downloads 23 files (0.3 to 1.2 s here) before it can ask for data (0.3 to 0.5 s), so it can run past 1.5 s on a slow connection.
- **The guided demo, from nothing.** A browser with no wallet went from the first click to a physical exercise in 45 seconds of transaction time, clicking each step as soon as it was offered.

## Brand

Logo, palette and type rules are in `Flint_Protocol_Brand_Kit/`. The interface uses the no-black palette (Royal Indigo, Deep Orbit, Orbit Periwinkle, Coral Spark, Warm Apricot, Porcelain Mist), Schibsted Grotesk for text and Azeret Mono for numerals. Design tokens live in `apps/web/src/app/globals.css`; the interface conventions (square corners, caps labels, chip actions, gradient surfaces) are in `AGENTS.md`.

## License

MIT. See [LICENSE](LICENSE).
