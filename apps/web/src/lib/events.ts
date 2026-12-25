// Plain-language summaries of indexed contract events.
import { tickTime } from "@/components/charts";

import { num, optionCount, toNumber, trim } from "./format";
import type { ProtocolEvent, SeriesView } from "./types";

const STATUS = ["active", "settlement only", "paused after a clawback"];
const amount = (v: unknown, dp = 4) => trim(toNumber(String(v ?? 0)), dp);

export function describeEvent(e: ProtocolEvent, series: SeriesView[] = []): string {
  const s = series.find((x) => x.id === e.seriesId);
  const collateral = s?.collateral.symbol ?? "collateral";
  const quote = s?.quote.symbol ?? "quote";
  const proceeds = s ? (s.isCall ? s.quote.symbol : s.base.symbol) : "proceeds";
  const d = e.data;
  switch (e.type) {
    case "series_created":
      return `Series created with a ${tickTime(Number(d.half_life_sec))} half-life`;
    case "option_minted":
      return `Wrote ${optionCount(amount(d.active_minted))}, locking ${amount(d.collateral)} ${collateral}`;
    case "ask_placed":
      return `Listed ${optionCount(amount(d.active_qty))} at ${amount(d.price_per_active_unit)} ${quote} each`;
    case "ask_filled":
      return `Bought ${optionCount(amount(d.active_filled))} for ${amount(d.quote_paid)} ${quote}`;
    case "ask_cancelled":
      return `Cancelled ask #${d.order_id}`;
    case "ask_evicted":
      return `Ask #${d.order_id} made way for another on a full book`;
    case "long_transferred":
      return `${optionCount(amount(d.active_amount))} changed hands`;
    case "option_exercised":
      return `Exercised ${optionCount(amount(d.active_amount))}: paid ${amount(d.payment_in)} ${proceeds}, received ${amount(d.collateral_out)} ${collateral}`;
    case "collateral_reclaimed": {
      const parts = [`${amount(d.collateral, 7)} ${collateral}`];
      if (Number(d.yield_amount) > 0) parts.push(`${amount(d.yield_amount, 7)} yield`);
      if (Number(d.proceeds) > 0) parts.push(`${amount(d.proceeds)} ${proceeds} in exercise proceeds`);
      return `Reclaimed ${parts.join(", ")}`;
    }
    case "status_changed":
      return `Series became ${STATUS[Number(d.status)] ?? "updated"}`;
    case "clawback_haircut":
      return `Clawback absorbed: each claim now pays ${num(toNumber(String(d.collateral_factor), 12), 2)} of its collateral`;
    default:
      return e.type.replace(/_/g, " ");
  }
}
