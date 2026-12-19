// Client-side mirror of `flint_market::math`.
//
// The contract is the source of truth; this file only projects a value read
// from chain forward in time so counters can animate at 60 fps between reads,
// and sizes orders so they still fit after the decay that happens between
// signing a transaction and its execution.

/** Fixed-point scale of the on-chain decay factor (12 decimals). */
export const SCALE = 1_000_000_000_000n;

/** D(dt) = 2^(-dt / H). */
export function decayMultiplier(dtSec: number, halfLifeSec: number): number {
  if (dtSec <= 0) return 1;
  const halvings = dtSec / halfLifeSec;
  return halvings >= 64 ? 0 : 2 ** -halvings;
}

/** A value that decays with the series, `dtSec` after it was observed. */
export function project(value: number, dtSec: number, halfLifeSec: number): number {
  return value * decayMultiplier(dtSec, halfLifeSec);
}

/**
 * Largest whole number of units that will still be available `bufferSec`
 * from now. A signature commits to an exact amount, so "max" has to be sized
 * for the ledger the transaction lands in, not the one it was built on.
 */
export function sizeForExecution(units: bigint, halfLifeSec: number, bufferSec = 30): bigint {
  const keep = decayMultiplier(bufferSec, halfLifeSec);
  // 1e9 keeps the multiplication in integers without losing useful precision.
  return (units * BigInt(Math.floor(keep * 1e9))) / 1_000_000_000n;
}

/** Fraction of an option that is still alive after `dtSec`. */
export function remainingShare(dtSec: number, halfLifeSec: number): number {
  return decayMultiplier(dtSec, halfLifeSec);
}

/** Decay-curve samples for charts: x in half-lives, y in [0, 1]. */
export function decayCurve(halfLives = 6, steps = 96): { t: number; live: number; unlocked: number }[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = (halfLives * i) / steps;
    const live = 2 ** -t;
    return { t, live, unlocked: 1 - live };
  });
}

export function halfLifeLabel(sec: number): string {
  if (sec % 86_400 === 0) return `${sec / 86_400}D`;
  if (sec % 3_600 === 0) return `${sec / 3_600}H`;
  if (sec % 60 === 0) return `${sec / 60}M`;
  return `${sec}S`;
}

/** "7 days", "5 minutes": for prose rather than tickers. */
export function halfLifeWords(sec: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (sec % 86_400 === 0) return plural(sec / 86_400, "day");
  if (sec % 3_600 === 0) return plural(sec / 3_600, "hour");
  if (sec % 60 === 0) return plural(sec / 60, "minute");
  return plural(sec, "second");
}

// Self-check: `node apps/web/src/lib/decay-math.ts`
if (typeof window === "undefined" && process.argv?.[1] && import.meta.url === `file://${process.argv[1]}`) {
  const assert = (ok: boolean, msg: string) => {
    if (!ok) throw new Error(msg);
  };
  assert(decayMultiplier(0, 300) === 1, "dt = 0 is a no-op");
  assert(decayMultiplier(300, 300) === 0.5, "one half-life halves");
  assert(decayMultiplier(64 * 300, 300) === 0, "64 half-lives clamp to zero");
  assert(sizeForExecution(10_000_000n, 300, 0) === 10_000_000n, "no buffer keeps everything");
  const sized = sizeForExecution(10_000_000n, 300, 30);
  assert(sized < 10_000_000n && sized > 9_300_000n, `30 s on a 5 min half-life keeps ~93%: ${sized}`);
  assert(halfLifeLabel(604_800) === "7D" && halfLifeLabel(300) === "5M", "labels");
  console.log("decay-math ok");
}
