# Flint Protocol

**Perpetual RWA Options. Zero Liquidations.**

Liquidation-free perpetual options for Stellar real-world assets. An option here has no expiry date: its claim halves every half-life, and the collateral behind the decayed part unlocks back to its writer. Every option is 100% physically collateralised, exercise is physical, and settlement never reads an oracle.

Built for Stellar Hacks: Full Orbit. The contracts are deployed on **Stellar Testnet** and this repository contains everything that talks to them: six Soroban contracts, a landing page, a four-screen trading terminal, a REST API with a SQLite index, and the deploy and verification scripts.

**Live demo:** https://flint-vert.vercel.app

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
- `/app` is the terminal. A strip under each screen's title walks through the whole lifecycle in four clicks, showing one step and its one button at a time:

| Step | What happens on chain |
| --- | --- |
| 1. Get test funds | A wallet is created in your browser, Friendbot funds it, and the faucet sends tJQQQ and tUSDC. |
| 2. Write a call | Locks 1 tJQQQ in the five-minute series and lists the option at 20 tUSDC (`mint_and_ask`). |
| 3. Reclaim what decayed | A counter shows collateral unlocking at 60 fps; one click takes it back (`reclaim_decayed`). |
| 4. Buy and exercise | Buys half an option from the book (`fill_ask`), then pays the strike and receives tJQQQ (`exercise`). |

A fresh five-minute series is created and seeded with asks about every ten minutes while the app is in use, so decay is always visible in real time. If the newest one has none of the relayer's asks on it (`pnpm verify:testnet` opens its own series), the server lists them there, or opens a fresh series when that one is past its first half-life, so step 4 finds an ask within about half a minute.

To connect Varial (formerly Freighter), xBull, Albedo, LOBSTR, Rabet or Hana instead of the built-in demo wallet, use **Connect** in the terminal header and set the wallet to Testnet.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm demo` | Starts the web app in development mode. |
| `pnpm build` then `pnpm start` | Production build and server. |
| `pnpm verify:testnet` | Two fresh accounts run write, list, buy, decay, reclaim and exercise against the live deployment, asserting balances at each step and printing every transaction link. Takes about two minutes. |
| `pnpm indexer` | Keeps the SQLite index (snapshots, oracle ticks, events) current without a browser open. `pnpm indexer --once` runs a single pass. |
| `pnpm contracts:test` | 24 contract tests, including solvency fuzzing and the clawback path. |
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
| `flint_book` | Non-custodial ask book priced per live option: `place_ask`, `mint_and_ask`, `fill_ask`, `cancel_ask`. The seller keeps the option until it is bought; the book holds an allowance that expires with the order. | `CCNQ7G5KITTP54IEVV6R4ZLE4H6RNRAZGBCQTRQSYLQ5M2CGTLG3VXRB` |
| `flint_oracle_guard` | Median of three feeds per asset (Reflector, RedStone and Chainlink formats) with staleness and deviation limits. Advisory. | `CA7ININIJNIFOII4AYDUMXVFAJVHCQZYC2QTHCLT7M5XMBC2NMMSFHUT` |
| `flint_yield_adapter` | Mock yield venue paying 5% APY on idle collateral. | `CAR7KSNVFR5QLTOO2NE6R5QDPI2JPMHDSOZPUAXVULUZ3FW67E4PU7L2` |
| `mock_rwa_token` | Test tokens with a faucet and issuer clawback: tJQQQ, tUSDC, tSAFO. | see `deployments/testnet.json` |
| `mock_price_feed` | Mock equity price that only updates 14:30 to 21:00 UTC on weekdays. | `CA6JEL6QTQHCNVXEACDHZWWNBRZERRHG6BZC26Y64E4V2WS6GIIJVOM7` |

`deployments/testnet.json` is the single source of truth for addresses; the web app, the API and the scripts all read it. Open any address at `https://stellar.expert/explorer/testnet/contract/<address>`.

Fees: 5 bps on exercise, taken out of the strike payment (the buyer pays exactly strike × quantity). The book charges nothing.

### Verified on Testnet

`pnpm verify:testnet` funds two fresh accounts and runs the whole lifecycle against the deployed contracts. This is the run of 22 December 2026; every run produces a new set.

| # | Step | Transaction |
| --- | --- | --- |
| 1 | Friendbot funded both accounts; faucet sent 10.0000000 tJQQQ to the writer | [`306a5fd56445d481d1fbba4a8eca5f9729e67f4b024ded07c5c8a895c680c437`](https://stellar.expert/explorer/testnet/tx/306a5fd56445d481d1fbba4a8eca5f9729e67f4b024ded07c5c8a895c680c437) |
| 2 | Faucet sent 10000.0000000 tUSDC to the buyer | [`7600b43028c7e41c0e06dd9b0ce041d1582b13e6df40207f18f4edc6f6001f83`](https://stellar.expert/explorer/testnet/tx/7600b43028c7e41c0e06dd9b0ce041d1582b13e6df40207f18f4edc6f6001f83) |
| 3 | Created five-minute series #32 | [`c1517795b159c4340cfe7c5919d256f57150d3382f366ca1f3f06df0e56e3cfb`](https://stellar.expert/explorer/testnet/tx/c1517795b159c4340cfe7c5919d256f57150d3382f366ca1f3f06df0e56e3cfb) |
| 4 | Writer locked 1.9999999 tJQQQ and listed 1.9999999 options at 20 tUSDC | [`248d24f623b2620848c5facbc3badf056e16d03dccbf189769fc3f4798acd5a9`](https://stellar.expert/explorer/testnet/tx/248d24f623b2620848c5facbc3badf056e16d03dccbf189769fc3f4798acd5a9) |
| 5 | Buyer bought 0.5000000 options; writer received 10.0000000 tUSDC of premium | [`a0d3f1bc13053ab884a07dd7fb63258853bfffa5af7a9895354636ea78759e72`](https://stellar.expert/explorer/testnet/tx/a0d3f1bc13053ab884a07dd7fb63258853bfffa5af7a9895354636ea78759e72) |
| 6 | Anyone can checkpoint the decay factor: now 0.901250 | [`89f9682a9d6a301cc4f507df3de6be26f5b94c7cbebd56b300e2fcaccd458928`](https://stellar.expert/explorer/testnet/tx/89f9682a9d6a301cc4f507df3de6be26f5b94c7cbebd56b300e2fcaccd458928) |
| 7 | Writer reclaimed 0.1974990 tJQQQ of decayed collateral without closing the position | [`299b6ff7a3ee8cc3c9d66bcb3e2527fa561a7c7686255291e243440698c1db3b`](https://stellar.expert/explorer/testnet/tx/299b6ff7a3ee8cc3c9d66bcb3e2527fa561a7c7686255291e243440698c1db3b) |
| 8 | Buyer exercised 0.4253335 options: paid 212.6667500 tUSDC, received 0.4253335 tJQQQ | [`41a4733e77c5a69bcb354aaa1729d20d48907b8cc9e789c1026d83a12a241ad3`](https://stellar.expert/explorer/testnet/tx/41a4733e77c5a69bcb354aaa1729d20d48907b8cc9e789c1026d83a12a241ad3) |
| 9 | Writer collected 212.5604166 tUSDC of exercise proceeds | [`6b976c20fde105cac9c2ea2883ae751c6360f2366104c014035f25ca765594e8`](https://stellar.expert/explorer/testnet/tx/6b976c20fde105cac9c2ea2883ae751c6360f2366104c014035f25ca765594e8) |
| 10 | Writer cancelled the rest of the ask | [`b537359a8130d646a1c5f4b3ece11cbb7b42c67afb276913bba5b62706639df4`](https://stellar.expert/explorer/testnet/tx/b537359a8130d646a1c5f4b3ece11cbb7b42c67afb276913bba5b62706639df4) |
| 11 | Series #32 is solvent at 100.00% coverage; the vault holds 1.3408837 tJQQQ | read only |

The clawback drill on series #4 is two more: the issuer's clawback [`2ef33aec104e04e1e3d8a5472d641143d56bae51d747557f734c2305f583a858`](https://stellar.expert/explorer/testnet/tx/2ef33aec104e04e1e3d8a5472d641143d56bae51d747557f734c2305f583a858) and the write-down anyone may trigger [`71ebad56ae697879620fb41413faa76300a9353214c9a52d1f90693bc422bfea`](https://stellar.expert/explorer/testnet/tx/71ebad56ae697879620fb41413faa76300a9353214c9a52d1f90693bc422bfea).

### Web app and API

`apps/web` is one Next.js 15 app.

- **Landing** (`/`): laid out after the SharpLink reference. A chrome emblem rendered in WebGL and bound to the live demo series (its coral strip shortens as the claim decays), a decay chart you can drag through time, a sticky list of the five guarantees, the live vault table, the clawback drill and an FAQ.
- **Terminal** (`/app`): Market (decay curve and payoff at exercise for each series), Trade and write, Portfolio and reclaim, Solvency and safety audit.
- **API** (`/api/v1`): chain reads shaped for the UI, plus an index in SQLite (`node:sqlite`, stored in `apps/web/.data/flint.db`). Reads are cached for four seconds; an older one is still served for up to thirty more while a fresh read loads behind it, so pages never wait on the chain for data they already have. Every view carries its chain timestamp, so decaying figures stay exact, and the cache is dropped after each transaction.

| Endpoint | Returns |
| --- | --- |
| `GET /api/v1/series` | Every series with decay factor, live supply, vault balance, best ask, coverage and status. |
| `GET /api/v1/series/:id/orderbook` | Resting asks with quantities as of now. |
| `GET /api/v1/series/:id/solvency` | The on-chain solvency audit plus recorded history. |
| `GET /api/v1/oracles/guard` | Per-asset guard status and the three feeds behind it. |
| `GET /api/v1/portfolio/:address` | Balances, long and short positions, open asks and recent activity for an account. |
| `GET /api/v1/events?limit=&series=` | Indexed contract events. |
| `POST /api/v1/faucet` `{ "address": "G..." }` | Friendbot funding plus tJQQQ and tUSDC from the relayer. |

Index tables: `option_series`, `series_snapshots`, `orderbook_asks`, `protocol_events`, `oracle_feed_ticks`. The index is a cache of public chain data and can be deleted at any time.

### Configuration

Everything is optional. See `apps/web/.env.example`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_FLINT_RPC_URL` | Soroban RPC endpoint. Defaults to the public Testnet RPC. |
| `NEXT_PUBLIC_SITE_URL` | Public URL, used for social preview links. |
| `FLINT_RELAYER_SECRET` | Secret key of the Testnet account that pays for faucet drips and seeds the demo series. If unset, one is generated on first use, Friendbot-funded and stored in `apps/web/.data/relayer.json` (git-ignored, mode 0600). |
| `FLINT_DISABLE_KEEPER` | Set to `1` to stop the server creating and stocking the five-minute series. |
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
- **Several instances can try to roll the demo series at once.** One wins; the others log that the network did not confirm and find the asks a minute later.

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
- **A relayer account exists.** It only holds Friendbot XLM and test tokens, pays for faucet drips, and rolls the five-minute demo series.
- **The clawback drill is real.** Series #4 (tSAFO) had 30% of its vault clawed back on Testnet and was written down to 0.70 per claim. Both transactions are linked from the Audit screen and recorded under `evidence` in `deployments/testnet.json`.
- **Two Soroban details the client handles for you.** A signature commits to the exact amounts of nested calls, so "max" amounts are sized for the ledger the transaction lands in (`sizeForExecution`), since the claim keeps decaying after you sign. And execution can need more CPU than simulation predicted, so transactions are assembled with instruction leeway.

## Brand

Logo, palette and type rules are in `Flint_Protocol_Brand_Kit/`. The interface uses the no-black palette (Royal Indigo, Deep Orbit, Orbit Periwinkle, Coral Spark, Warm Apricot, Porcelain Mist), Schibsted Grotesk for text and Azeret Mono for numerals. Design tokens live in `apps/web/src/app/globals.css`; the interface conventions (square corners, caps labels, chip actions, gradient surfaces) are in `AGENTS.md`.

## License

MIT. See [LICENSE](LICENSE).
