import { recentEvents, syncEvents } from "@/lib/server/store";
import { HttpError, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/events?limit=&series=: indexed protocol events, newest first. */
export function GET(req: Request) {
  return respond(async () => {
    const query = new URL(req.url).searchParams;
    const limit = Number(query.get("limit") ?? 50);
    const series = query.get("series");
    if (!Number.isInteger(limit) || (series !== null && !Number.isInteger(Number(series)))) {
      throw new HttpError(400, "limit and series must be whole numbers.");
    }
    await syncEvents();
    return { events: recentEvents({ limit, seriesId: series === null ? undefined : Number(series) }) };
  });
}
