// Number formatting and parsing shared by the terminal, the landing page and the scripts.

/** Every token in the demo uses 7 decimals (Stellar's native precision). */
export const DECIMALS = 7;
export const UNIT = 10_000_000n;

export const toNumber = (v: bigint | string | number, decimals = DECIMALS) => Number(v) / 10 ** decimals;

/**
 * Parses what a person typed ("1.5" or "1,5") into smallest units. `null` when it is not a positive amount,
 * or when it could be two: "1,234" is a thousand to some and one and a bit to others.
 */
export function toUnits(input: string, decimals = DECIMALS): bigint | null {
  let text = input.trim();
  if (/^\d{1,3}(,\d{3})+\.\d*$|^\d{1,3}(,\d{3}){2,}$/.test(text)) text = text.replace(/,/g, ""); // 1,234.5 or 1,234,567
  else if (/^\d{1,3}(\.\d{3})+,\d*$/.test(text)) text = text.replace(/\./g, "").replace(",", "."); // 1.234,5
  else if (/^[1-9]\d{0,2},\d{3}$/.test(text)) return null;
  else text = text.replace(",", ".");
  if (!/^\d*\.?\d*$/.test(text) || text === "" || text === ".") return null;
  const [whole, frac = ""] = text.split(".");
  if (frac.length > decimals) return null;
  const units = BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  return units > 0n ? units : null;
}

/** A number as someone would type it into a field: no grouping, no trailing zeros. */
export const toInput = (n: number) => n.toFixed(DECIMALS).replace(/\.?0+$/, "");

export const num = (n: number, dp = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/** Up to `dp` decimals, without trailing zeros. */
export const trim = (n: number, dp = 4) => n.toLocaleString("en-US", { maximumFractionDigits: dp });

export const pct = (share: number, dp = 2) => `${num(share * 100, dp)}%`;

export const shortAddress = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

/** "tJQQQ call at 500": what a series is, for people. The ticker stays beside it for the record. */
export const seriesName = (s: { base: { symbol: string }; isCall: boolean; strike: number }) =>
  `${s.base.symbol} ${s.isCall ? "call" : "put"} at ${trim(s.strike, 4)}`;

/** "1 option", "0.5 options". Takes the number as it will be shown. */
export const optionCount = (shown: string) => `${shown} option${shown === "1" ? "" : "s"}`;

export function duration(seconds: number): string {
  // Rounded once, up front: rounding the parts gives "4m 60s".
  const sec = Math.max(0, Math.round(seconds));
  if (sec < 60) return `${sec}s`;
  if (sec < 3_600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  if (sec < 86_400) return `${Math.floor(sec / 3_600)}h ${Math.floor((sec % 3_600) / 60)}m`;
  return `${Math.floor(sec / 86_400)}d ${Math.floor((sec % 86_400) / 3_600)}h`;
}

export const ago = (sec: number) => (sec < 5 ? "just now" : `${duration(sec)} ago`);

/** 300 -> "5m", 604800 -> "7d". For axis ticks. */
export function tickTime(sec: number): string {
  if (sec === 0) return "0";
  if (sec >= 86_400) return `${trim(sec / 86_400, 1)}d`;
  if (sec >= 3_600) return `${trim(sec / 3_600, 1)}h`;
  if (sec >= 60) return `${trim(sec / 60, 1)}m`;
  return `${Math.round(sec)}s`;
}

// Self-check: `node apps/web/src/lib/format.ts`
if (typeof window === "undefined" && process.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
  const eq = (a: unknown, b: unknown) => {
    if (a !== b) throw new Error(`expected ${b}, got ${a}`);
  };
  eq(toUnits("1.5"), 15_000_000n);
  eq(toUnits("0.0000001"), 1n);
  eq(toUnits("0,5"), 5_000_000n);
  eq(toUnits("0,500"), 5_000_000n);
  eq(toUnits("1200,5"), 12_005_000_000n);
  eq(toUnits("1.200,5"), 12_005_000_000n);
  eq(toUnits("1,200.5"), 12_005_000_000n);
  eq(toUnits("1,000,000"), 10_000_000_000_000n);
  eq(toUnits("1,000"), null); // a thousand or one: ask, never guess
  eq(toUnits("1,2,3"), null);
  eq(toUnits(","), null);
  eq(toUnits("0.00000001"), null); // more precision than the token has
  eq(toUnits("0"), null);
  eq(toUnits("-1"), null);
  eq(toUnits("1e3"), null);
  eq(toUnits(""), null);
  eq(toNumber(245_000_000n), 24.5);
  eq(duration(3_725), "1h 2m");
  eq(duration(299.6), "5m 0s");
  eq(duration(59.7), "1m 0s");
  eq(duration(3_599.8), "1h 0m");
  eq(duration(-1), "0s");
  eq(seriesName({ base: { symbol: "XLM" }, isCall: false, strike: 0.5 }), "XLM put at 0.5");
  eq(optionCount("1"), "1 option");
  eq(toInput(100), "100");
  eq(toInput(0.0009), "0.0009");
  eq(optionCount("0.5"), "0.5 options");
  console.log("format ok");
}
