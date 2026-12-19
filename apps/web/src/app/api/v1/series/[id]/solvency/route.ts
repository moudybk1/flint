import { freshen, getSolvency, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/series/:id/solvency: the on-chain solvency audit plus indexed history. */
export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    freshen(req);
    return getSolvency(Number((await params).id));
  });
}
