// Keeps the SQLite index current without a browser open: series snapshots
// (the solvency history charts), oracle ticks, the order books and protocol
// events. The web app does the same work lazily while pages are open, so
// this is only needed for unattended history.
//
//   pnpm indexer            loop every 10 s (FLINT_INDEX_INTERVAL_MS)
//   pnpm indexer -- --once  one pass, then exit
import { recentEvents, syncEvents } from "../apps/web/src/lib/server/store.ts";
import { getGuard, getOrderbook, listSeries } from "../apps/web/src/lib/server/views.ts";

const once = process.argv.includes("--once");
const every = Number(process.env.FLINT_INDEX_INTERVAL_MS ?? 10_000);

for (;;) {
  try {
    const series = (await listSeries()).filter((s) => !s.retired);
    const [guard, added] = await Promise.all([getGuard(), syncEvents(0), ...series.map((s) => getOrderbook(s.id))]);
    const unhealthy = guard.assets.filter((a) => a.status !== "healthy").map((a) => a.asset);
    console.log(
      `${new Date().toISOString()} ${series.length} series, ${series.filter((s) => s.solvent).length} solvent; ` +
        `oracles ${unhealthy.length ? `flagged: ${unhealthy.join(", ")}` : "agree"}; ${added} new events (latest: ${recentEvents({ limit: 1 })[0]?.type ?? "none"})`,
    );
  } catch (err) {
    console.warn(`${new Date().toISOString()} pass failed: ${err instanceof Error ? err.message : err}`);
  }
  if (once) break;
  await new Promise((r) => setTimeout(r, every));
}
