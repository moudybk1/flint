import { getGuard, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";

/** GET /api/v1/oracles/guard: advisory multi-oracle report. Settlement never reads it. */
export function GET() {
  return respond(getGuard);
}
