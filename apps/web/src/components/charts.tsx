"use client";
// Charts sit on Deep Orbit cards. Series colours are the brand coral and
// periwinkle snapped to steps that pass the dataviz validator on that surface
// (lightness band, CVD separation, 3:1 contrast). Text uses text tints, never a series colour.
import { useEffect, useMemo, useRef } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { decayCurve } from "@/lib/decay-math";
import { num, pct, tickTime, trim } from "@/lib/format";
import { onFrame } from "@/lib/live";

import { CHART, cx } from "./ui";

export { CHART, Legend } from "./ui";
export { tickTime } from "@/lib/format";

const AXIS = { fontSize: 11, fill: CHART.text, fontFamily: "var(--font-mono)" };
/** Keeps a label legible where a curve runs behind it. */
const HALO = { stroke: CHART.surface, strokeWidth: 5, paintOrder: "stroke" };


function TipCard({ title, rows }: { title: string; rows: { color?: string; label: string; value: string }[] }) {
  return (
    <div className="rounded-sm border border-line bg-white px-3 py-2 text-orbit shadow-lift">
      <p className="text-xs font-semibold">{title}</p>
      <dl className="mt-1.5 flex flex-col gap-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-6 text-xs">
            <dt className="flex items-center gap-1.5 text-muted">
              {r.color && <span className="size-2" style={{ background: r.color }} aria-hidden="true" />}
              {r.label}
            </dt>
            <dd className="num">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The claim as one bar, repainted per frame: coral is still live, periwinkle has unlocked to writers. */
export function ShareBar({ live, className }: { live: () => number; className?: string }) {
  const bar = useRef<HTMLSpanElement>(null);
  const fn = useRef(live);
  fn.current = live;
  useEffect(() => {
    const paint = () => {
      if (bar.current) bar.current.style.width = `${Math.max(0, Math.min(1, fn.current())) * 100}%`;
    };
    paint();
    return onFrame(paint);
  }, []);
  return (
    <div aria-hidden="true" className={cx("flex h-1.5", className)} style={{ background: CHART.unlocked }}>
      <span ref={bar} className="border-r-2 border-orbit" style={{ background: CHART.live }} />
    </div>
  );
}

/**
 * The next three halvings of one amount, as split bars: what stays live (coral) and what has
 * unlocked (periwinkle). `side` picks which of the two the figures count.
 */
export function Halvings({ amount, unit, halfLifeSec, side }: { amount: number; unit: string; halfLifeSec: number; side: "live" | "unlocked" }) {
  return (
    <ol className="grid grow grid-cols-4 gap-px">
      {[0, 1, 2, 3].map((k) => {
        const live = 2 ** -k;
        const shown = amount * (side === "live" ? live : 1 - live);
        return (
          <li key={k} className="flex flex-col bg-white/[0.06] px-3 pb-3 pt-2.5">
            <p className="text-xs text-haze">{k === 0 ? "Now" : `In ${tickTime(k * halfLifeSec)}`}</p>
            <div aria-hidden="true" className="mt-3 flex min-h-16 grow flex-col-reverse xl:min-h-42" style={{ background: CHART.unlocked }}>
              <span className={cx(k > 0 && "border-t-2 border-orbit")} style={{ flex: `${live} 0 0`, background: CHART.live }} />
              <span style={{ flex: `${1 - live} 0 0` }} />
            </div>
            <p className="num mt-3 text-[15px] leading-none text-white">{trim(shown, shown >= 100 ? 0 : 3)}</p>
            <p className="mt-1.5 text-xs text-haze">{unit === "options" && shown === 1 ? "option" : unit}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** The amortization curve of a series: what is still a live claim, and what has unlocked to writers. */
export function DecayChart({ halfLifeSec, ageSec, height = 220 }: { halfLifeSec: number; ageSec: number; height?: number }) {
  const now = ageSec / halfLifeSec;
  const span = Math.min(40, Math.max(6, Math.ceil(now) + 1));
  const data = useMemo(() => decayCurve(span, span * 12), [span]);
  const step = Math.ceil(span / 6);
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step);
  const shown = Math.min(now, span);
  const alive = 2 ** -shown;

  return (
    <div style={{ height }} role="img"
      aria-label={`Decay curve. ${pct(alive)} of each option is still live ${tickTime(ageSec)} after launch; the rest has unlocked to writers. The live share halves every ${tickTime(halfLifeSec)}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="t" type="number" domain={[0, span]} ticks={ticks} tickFormatter={(t: number) => tickTime(t * halfLifeSec)}
            tick={AXIS} tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
          <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v: number) => `${v * 100}%`} tick={AXIS} tickLine={false} axisLine={false} width={44} />
          <Tooltip cursor={{ stroke: CHART.text, strokeWidth: 1 }} isAnimationActive={false}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { t: number; live: number; unlocked: number } | undefined;
              if (!active || !p) return null;
              return (
                <TipCard title={`${tickTime(p.t * halfLifeSec)} after launch (${num(p.t, 1)} half-lives)`}
                  rows={[
                    { color: CHART.live, label: "Still live", value: pct(p.live) },
                    { color: CHART.unlocked, label: "Unlocked to writers", value: pct(p.unlocked) },
                  ]} />
              );
            }} />
          <Area dataKey="live" type="monotone" stroke={CHART.live} strokeWidth={2} fill={CHART.live} fillOpacity={0.12} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          <Line dataKey="unlocked" type="monotone" stroke={CHART.unlocked} strokeWidth={2} dot={false} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          <ReferenceLine x={shown} stroke={CHART.strong} strokeWidth={1.5} strokeDasharray="6 4"
            label={{ value: "Now", position: shown > span * 0.85 ? "insideTopRight" : "insideTopLeft", fill: CHART.strong, fontSize: 11, fontWeight: 600, offset: 6, ...HALO }} />
          <ReferenceDot x={shown} y={alive} r={5} fill={CHART.live} stroke={CHART.surface} strokeWidth={2} />
          <ReferenceDot x={shown} y={1 - alive} r={5} fill={CHART.unlocked} stroke={CHART.surface} strokeWidth={2} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** What the vault holds against what it owes, over time (from indexed snapshots). Fills its positioned parent. */
export function CoverageChart({ history, unit }: {
  history: { ts: number; vault: number; claims: number; unclaimed: number }[];
  unit: string;
}) {
  const clock = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);
  const from = history[0].ts, span = history[history.length - 1].ts - from;
  return (
    <div className="absolute inset-0" role="img" aria-label={`Vault balance against outstanding claims over time, in ${unit}. The vault stays at or above the sum of live claims and unlocked writer collateral.`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={history} margin={{ top: 8, right: 18, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="ts" type="number" domain={["dataMin", "dataMax"]} tickFormatter={clock} ticks={[0, 1, 2, 3, 4].map((k) => from + (span * k) / 4)} interval={0} tick={AXIS} tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
          <YAxis domain={[0, "auto"]} tickCount={5} tick={AXIS} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => trim(v, 1)} />
          <Tooltip cursor={{ stroke: CHART.text, strokeWidth: 1 }} isAnimationActive={false}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof history)[number] | undefined;
              if (!active || !p) return null;
              return (
                <TipCard title={`${clock(p.ts)} UTC`}
                  rows={[
                    { label: "Vault holds", value: `${num(p.vault, 4)} ${unit}` },
                    { color: CHART.live, label: "Owed to holders", value: num(p.claims, 4) },
                    { color: CHART.unlocked, label: "Owed to writers", value: num(p.unclaimed, 4) },
                  ]} />
              );
            }} />
          <Area dataKey="claims" stackId="owed" type="monotone" stroke={CHART.live} strokeWidth={2} fill={CHART.live} fillOpacity={0.14} isAnimationActive={false} />
          <Area dataKey="unclaimed" stackId="owed" type="monotone" stroke={CHART.unlocked} strokeWidth={2} fill={CHART.unlocked} fillOpacity={0.14} isAnimationActive={false} />
          <Line dataKey="vault" type="monotone" stroke={CHART.strong} strokeWidth={1.5} strokeDasharray="6 4" dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

const signed = (v: number, dp: number) => `${v > 0 ? "+" : v < 0 ? "-" : ""}${num(Math.abs(v), dp)}`;

/**
 * Profit or loss of one live option at exercise, against the price of the underlying.
 * The dashed line is the same option one half-life later: the claim has halved, so it needs
 * twice the move to earn the premium back. `premium` is null when nothing is on offer.
 */
export function PayoffChart({ strike, premium, isCall, refPrice, base, quote, height = 200 }: {
  strike: number; premium: number | null; isCall: boolean; refPrice: number | null; base: string; quote: string; height?: number;
}) {
  const cost = premium ?? 0;
  const dp = strike < 10 ? 4 : 2;
  const side = isCall ? 1 : -1;
  const breakEven = strike + side * cost;
  const { data, lo, hi, ticks } = useMemo(() => {
    // Wide enough to hold the strike, both break-evens and the reference price, then widened to round ticks.
    const marks = [strike, breakEven, strike + side * 2 * cost, refPrice ?? strike].filter((x) => x > 0);
    const pad = Math.max(strike * 0.12, (Math.max(...marks) - Math.min(...marks)) * 0.2);
    const from = Math.max(0, Math.min(...marks) - pad);
    const raw = (Math.max(...marks) + pad - from) / 5;
    const pow = 10 ** Math.floor(Math.log10(raw));
    const step = pow * [1, 2, 2.5, 5, 10].find((k) => k * pow >= raw)!;
    const first = Math.floor(from / step);
    const ticks = Array.from({ length: Math.ceil((Math.max(...marks) + pad) / step) - first + 1 }, (_, i) => (first + i) * step);
    const lo = ticks[0], hi = ticks[ticks.length - 1];
    const xs = [...new Set([...Array.from({ length: 49 }, (_, i) => lo + ((hi - lo) * i) / 48), ...marks])].sort((a, b) => a - b);
    return {
      lo, hi, ticks,
      data: xs.map((x) => {
        const value = Math.max(side * (x - strike), 0);
        return { x, now: value - cost, later: value / 2 - cost };
      }),
    };
  }, [strike, cost, side, breakEven, refPrice]);
  const refShown = refPrice !== null && refPrice > lo && refPrice < hi;
  const refRight = (refPrice ?? strike) >= strike;

  return (
    <div style={{ height }} role="img"
      aria-label={`Payoff of one live ${isCall ? "call" : "put"} option at exercise, in ${quote}, against the price of ${base}. ${premium === null
        ? "Nothing is on offer, so the line shows exercise value before any premium."
        : `Bought at ${num(cost, dp)}, the most it can lose is that premium, and it breaks even at ${num(breakEven, dp)} if exercised now.`} One half-life later the claim has halved, so the break-even moves further from the strike.`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="x" type="number" domain={[lo, hi]} ticks={ticks} tickFormatter={(v: number) => trim(v, dp)} tick={AXIS} tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} />
          <YAxis tickCount={5} tickFormatter={(v: number) => trim(v, dp)} tick={AXIS} tickLine={false} axisLine={false} width={52} />
          <Tooltip cursor={{ stroke: CHART.text, strokeWidth: 1 }} isAnimationActive={false}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as { x: number; now: number; later: number } | undefined;
              if (!active || !p) return null;
              return (
                <TipCard title={`${base} at ${num(p.x, dp)} ${quote}`}
                  rows={[
                    { color: CHART.live, label: "Exercised now", value: signed(p.now, dp) },
                    { label: "One half-life later", value: signed(p.later, dp) },
                  ]} />
              );
            }} />
          <ReferenceLine y={0} stroke={CHART.text} strokeWidth={1} />
          <ReferenceLine x={strike} stroke={CHART.text} strokeWidth={1}
            label={{ value: "Strike", position: refRight ? "insideTopRight" : "insideTopLeft", fill: CHART.text, fontSize: 11, fontWeight: 600, offset: 6 }} />
          {refShown && (
            <ReferenceLine x={refPrice} stroke={CHART.strong} strokeWidth={1.5} strokeDasharray="6 4"
              label={{ value: "Reference", position: refRight ? "insideTopLeft" : "insideTopRight", fill: CHART.strong, fontSize: 11, fontWeight: 600, offset: 6 }} />
          )}
          <Line dataKey="later" type="linear" stroke={CHART.live} strokeWidth={2} strokeDasharray="3 5" dot={false} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          <Line dataKey="now" type="linear" stroke={CHART.live} strokeWidth={2} dot={false} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          {premium !== null && <ReferenceDot x={breakEven} y={0} r={5} fill={CHART.live} stroke={CHART.surface} strokeWidth={2} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
