import { drip } from "@/lib/server/relayer";
import { HttpError, respond } from "@/lib/server/views";

export const dynamic = "force-dynamic";
// Friendbot plus two token drips can take a few ledgers.
export const maxDuration = 60;

/** POST /api/v1/faucet { address }: Testnet XLM for a new account plus tJQQQ and tUSDC. */
export function POST(req: Request) {
  return respond(async () => {
    const body = await req.json().catch(() => {
      throw new HttpError(400, "Send a JSON body: { \"address\": \"G…\" }.");
    });
    return drip(body?.address);
  });
}
