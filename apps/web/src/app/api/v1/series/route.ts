import { after } from "next/server";

import { keepDemoAlive } from "@/lib/server/relayer";
import { freshen, listSeries, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";
// The demo upkeep below can take a few ledgers.
export const maxDuration = 60;

/** GET /api/v1/series: every option series with its live decay, book and solvency summary. */
export function GET(req: Request) {
  return respond(async () => {
    freshen(req);
    const series = await listSeries();
    // Not awaited, but registered: a serverless host freezes work that outlives the response.
    after(keepDemoAlive(series));
    return { series };
  });
}
