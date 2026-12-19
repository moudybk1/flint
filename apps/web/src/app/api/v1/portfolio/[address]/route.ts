import { recentEvents, syncEvents } from "@/lib/server/store";
import { freshen, getPortfolio, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/portfolio/:address: balances, positions, open asks and recent activity. */
export function GET(req: Request, { params }: { params: Promise<{ address: string }> }) {
  return respond(async () => {
    freshen(req);
    const { address } = await params;
    const [portfolio] = await Promise.all([getPortfolio(address), syncEvents()]);
    return { ...portfolio, events: recentEvents({ account: address, limit: 30 }) };
  });
}
