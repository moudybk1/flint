import { freshen, getOrderbook, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/series/:id/orderbook: open asks, cheapest first, with quantities decayed to now. */
export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    freshen(req);
    return getOrderbook(Number((await params).id));
  });
}
