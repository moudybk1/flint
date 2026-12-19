import { keepDemoAlive } from "@/lib/server/relayer";
import { freshen, listSeries, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/series: every option series with its live decay, book and solvency summary. */
export function GET(req: Request) {
  return respond(async () => {
    freshen(req);
    const series = await listSeries();
    keepDemoAlive(series);
    return { series };
  });
}
