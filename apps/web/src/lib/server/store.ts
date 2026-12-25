// The index: a local SQLite file holding protocol events, per-series
// snapshots, the last seen order book and oracle ticks. It is a cache of
// public chain data and can be deleted at any time.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Keypair, rpc, scValToNative } from "@stellar/stellar-sdk";

import { CONTRACTS, DEPLOYMENT } from "../deployment.ts";
import { bigintSafe, server } from "../stellar.ts";
import type { ProtocolEvent } from "../types.ts";

/** `apps/web/.data`, wherever the process was started from. */
export function dataDir(): string {
  if (process.env.FLINT_DATA_DIR) return process.env.FLINT_DATA_DIR;
  let dir = process.cwd();
  while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml")) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  const data = path.join(dir, "apps", "web", ".data");
  fs.mkdirSync(data, { recursive: true });
  return data;
}

let key: Keypair | undefined;
export function relayer(): Keypair {
  if (key) return key;
  if (process.env.FLINT_RELAYER_SECRET) return (key = Keypair.fromSecret(process.env.FLINT_RELAYER_SECRET));
  const file = path.join(dataDir(), "relayer.json");
  if (fs.existsSync(file)) return (key = Keypair.fromSecret(JSON.parse(fs.readFileSync(file, "utf8")).secret));
  key = Keypair.random();
  fs.writeFileSync(
    file,
    JSON.stringify({ note: "Testnet-only relayer key, generated on first run. Never fund it on mainnet.", public: key.publicKey(), secret: key.secret() }, null, 2),
    { mode: 0o600 },
  );
  return key;
}

/** Its address, or undefined without a usable key: reading the chain must not depend on one. */
export function relayerAddress(): string | undefined {
  try {
    return relayer().publicKey();
  } catch {
    return undefined;
  }
}

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 3000;
CREATE TABLE IF NOT EXISTS option_series (
  series_id INTEGER PRIMARY KEY, ticker TEXT NOT NULL, base_asset TEXT NOT NULL, quote_asset TEXT NOT NULL,
  strike_price TEXT NOT NULL, is_call INTEGER NOT NULL, half_life_sec INTEGER NOT NULL,
  yield_adapter TEXT, creator TEXT NOT NULL, created_ts INTEGER NOT NULL, status INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS series_snapshots (
  series_id INTEGER NOT NULL, ts INTEGER NOT NULL, decay_factor REAL NOT NULL, active_long_claims REAL NOT NULL,
  vault_balance REAL NOT NULL, unclaimed_short_collateral REAL NOT NULL, solvency_ratio_ppm INTEGER NOT NULL,
  status INTEGER NOT NULL, PRIMARY KEY (series_id, ts)
);
CREATE TABLE IF NOT EXISTS orderbook_asks (
  order_id INTEGER PRIMARY KEY, series_id INTEGER NOT NULL, seller TEXT NOT NULL, price_per_active_unit TEXT NOT NULL,
  active_qty TEXT NOT NULL, expiry_ts INTEGER NOT NULL, seen_ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS protocol_events (
  id TEXT PRIMARY KEY, ledger INTEGER NOT NULL, ts INTEGER NOT NULL, contract TEXT NOT NULL, type TEXT NOT NULL,
  series_id INTEGER, account TEXT, tx_hash TEXT NOT NULL, data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS protocol_events_ledger ON protocol_events (ledger DESC);
CREATE TABLE IF NOT EXISTS oracle_feed_ticks (
  asset TEXT NOT NULL, source INTEGER NOT NULL, ts INTEGER NOT NULL, price REAL, age_sec INTEGER, fresh INTEGER NOT NULL,
  PRIMARY KEY (asset, source, ts)
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

let handle: DatabaseSync | undefined;
export function db(): DatabaseSync {
  if (!handle) {
    handle = new DatabaseSync(path.join(dataDir(), "flint.db"));
    handle.exec(SCHEMA);
  }
  return handle;
}

// --- Snapshots, asks and oracle ticks (written as a side effect of reads) -------

export function recordSeries(row: {
  id: number; ticker: string; base: string; quote: string; strike: string; isCall: boolean; halfLifeSec: number;
  adapter: string | null; creator: string; createdTs: number; status: number;
}) {
  db()
    .prepare(
      `INSERT INTO option_series VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(series_id) DO UPDATE SET status = excluded.status`,
    )
    .run(row.id, row.ticker, row.base, row.quote, row.strike, row.isCall ? 1 : 0, row.halfLifeSec, row.adapter,
      row.creator, row.createdTs, row.status);
}

export function recordSnapshot(s: {
  id: number; ts: number; decay: number; claims: number; vault: number; unclaimed: number; ratioPpm: number; status: number;
}) {
  // One point per series every 20 s is plenty for a chart.
  const last = db().prepare("SELECT max(ts) AS ts FROM series_snapshots WHERE series_id = ?").get(s.id) as { ts: number | null };
  if (last.ts !== null && s.ts - last.ts < 20) return;
  db()
    .prepare("INSERT OR REPLACE INTO series_snapshots VALUES (?,?,?,?,?,?,?,?)")
    .run(s.id, s.ts, s.decay, s.claims, s.vault, s.unclaimed, s.ratioPpm, s.status);
}

export function seriesHistory(id: number, limit = 240) {
  const rows = db()
    .prepare(
      `SELECT ts, vault_balance AS vault, active_long_claims AS claims, unclaimed_short_collateral AS unclaimed,
              decay_factor AS decay
       FROM series_snapshots WHERE series_id = ? ORDER BY ts DESC LIMIT ?`,
    )
    .all(id, limit) as { ts: number; vault: number; claims: number; unclaimed: number; decay: number }[];
  return rows.reverse();
}

export function recordAsks(seriesId: number, ts: number, asks: { orderId: string; seller: string; price: string; qty: string; expiryTs: number }[]) {
  const d = db();
  d.prepare("DELETE FROM orderbook_asks WHERE series_id = ?").run(seriesId);
  const insert = d.prepare("INSERT OR REPLACE INTO orderbook_asks VALUES (?,?,?,?,?,?,?)");
  for (const a of asks) insert.run(Number(a.orderId), seriesId, a.seller, a.price, a.qty, a.expiryTs, ts);
}

export function recordOracleTick(asset: string, source: number, ts: number, price: number | null, ageSec: number | null, fresh: boolean) {
  db().prepare("INSERT OR REPLACE INTO oracle_feed_ticks VALUES (?,?,?,?,?,?)").run(asset, source, ts, price, ageSec, fresh ? 1 : 0);
}

// --- Events ---------------------------------------------------------------------

const NAMES: Record<string, "market" | "book"> = { [CONTRACTS.market]: "market", [CONTRACTS.book]: "book" };

let syncing: Promise<number> | null = null;
let lastSync = 0;

/** Pulls new contract events from RPC. Safe to call on every request: it throttles itself. */
export function syncEvents(minIntervalMs = 4_000): Promise<number> {
  if (syncing) return syncing;
  if (Date.now() - lastSync < minIntervalMs) return Promise.resolve(0);
  syncing = pull()
    .catch((err) => {
      console.warn("[indexer] event sync failed:", err instanceof Error ? err.message : err);
      return 0;
    })
    .finally(() => {
      lastSync = Date.now();
      syncing = null;
    });
  return syncing;
}

async function pull(): Promise<number> {
  const d = db();
  const insert = d.prepare("INSERT OR IGNORE INTO protocol_events VALUES (?,?,?,?,?,?,?,?,?)");
  const saveCursor = d.prepare("INSERT INTO meta VALUES ('events_cursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  let cursor = (d.prepare("SELECT value FROM meta WHERE key = 'events_cursor'").get() as { value: string } | undefined)?.value;
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [CONTRACTS.market, CONTRACTS.book] }];
  let added = 0;

  // RPC scans a bounded ledger range per call, so page until the cursor reaches the tip.
  for (let page = 0; page < 25; page++) {
    let res: rpc.Api.GetEventsResponse;
    try {
      res = cursor
        ? await server.getEvents({ cursor, filters, limit: 200 })
        : await server.getEvents({ startLedger: await firstLedger(), filters, limit: 200 });
    } catch (err) {
      // The saved cursor fell out of the RPC retention window: restart from the oldest ledger kept.
      if (!cursor) throw err;
      cursor = undefined;
      d.prepare("DELETE FROM meta WHERE key = 'events_cursor'").run();
      continue;
    }
    for (const e of res.events) {
      const [name, ...topics] = e.topic.map((t) => scValToNative(t) as unknown);
      const data = scValToNative(e.value) as Record<string, unknown>;
      const contract = e.contractId?.contractId() ?? "";
      const account = (topics.find((t) => typeof t === "string") as string | undefined) ?? (data?.creator as string) ?? null;
      const result = insert.run(
        e.id, e.ledger, Math.floor(Date.parse(e.ledgerClosedAt) / 1000), NAMES[contract] ?? contract, String(name),
        typeof topics[0] === "bigint" ? Number(topics[0]) : null, account, e.txHash,
        JSON.stringify({ ...data, topics: topics.slice(1) }, bigintSafe),
      );
      added += Number(result.changes);
    }
    if (!res.cursor || res.cursor === cursor) break;
    cursor = res.cursor;
    saveCursor.run(cursor);
    const cursorLedger = Number(BigInt(cursor.split("-")[0]) >> 32n);
    if (res.events.length < 200 && cursorLedger >= res.latestLedger - 1) break;
  }
  return added;
}

async function firstLedger(): Promise<number> {
  const { oldestLedger } = await server.getHealth();
  return Math.max(DEPLOYMENT.startLedger, oldestLedger + 1);
}

export function recentEvents(opts: { limit?: number; account?: string; seriesId?: number } = {}): ProtocolEvent[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.account) {
    // Fills and transfers name the counterparty in the event body rather than a topic.
    where.push("(account = ? OR instr(data, ?) > 0)");
    args.push(opts.account, opts.account);
  }
  if (opts.seriesId !== undefined) {
    where.push("series_id = ?");
    args.push(opts.seriesId);
  }
  const rows = db()
    .prepare(
      `SELECT id, ledger, ts, contract, type, series_id AS seriesId, account, tx_hash AS txHash, data
       FROM protocol_events ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY ledger DESC, id DESC LIMIT ?`,
    )
    .all(...args, Math.min(Math.max(opts.limit ?? 50, 1), 200)) as (Omit<ProtocolEvent, "data"> & { data: string })[];
  return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
}
