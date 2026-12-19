"use client";
// Charts sit on Deep Orbit cards. Series colours are the brand coral and
// periwinkle snapped to steps that pass the dataviz validator on that surface
// (lightness band, CVD separation, 3:1 contrast). Text uses text tints, never a series colour.
import { useMemo } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { decayCurve } from "@/lib/decay-math";
import { num, pct, tickTime, trim } from "@/lib/format";

import { CHART } from "./ui";

export { CHART, Legend } from "./ui";
export { tickTime } from "@/lib/format";

const AXIS = { fontSize: 11, fill: CHART.text, fontFamily: "var(--font-mono)" };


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
      aria-label={`Decay curve. ${pct(alive)} of each option is still alive ${tickTime(ageSec)} after launch; the rest has unlocked to writers. The live share halves every ${tickTime(halfLifeSec)}.`}>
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
                    { color: CHART.live, label: "Still alive", value: pct(p.live) },
                    { color: CHART.unlocked, label: "Unlocked to writers", value: pct(p.unlocked) },
                  ]} />
              );
            }} />
          <Area dataKey="live" type="monotone" stroke={CHART.live} strokeWidth={2} fill={CHART.live} fillOpacity={0.12} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          <Line dataKey="unlocked" type="monotone" stroke={CHART.unlocked} strokeWidth={2} dot={false} isAnimationActive={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
          <ReferenceLine x={shown} stroke={CHART.strong} strokeWidth={1.5} strokeDasharray="6 4"
            label={{ value: "Now", position: shown > span * 0.85 ? "insideTopRight" : "insideTopLeft", fill: CHART.strong, fontSize: 11, fontWeight: 600, offset: 6 }} />
          <ReferenceDot x={shown} y={alive} r={5} fill={CHART.live} stroke={CHART.surface} strokeWidth={2} />
          <ReferenceDot x={shown} y={1 - alive} r={5} fill={CHART.unlocked} stroke={CHART.surface} strokeWidth={2} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** What the vault holds against what it owes, over time (from indexed snapshots). */
export function CoverageChart({ history, unit, height = 220 }: {
  history: { ts: number; vault: number; claims: number; unclaimed: number }[];
  unit: string;
  height?: number;
}) {
  const clock = (ts: number) => new Date(ts * 1000).toISOString().slice(11, 16);
  return (
    <div style={{ height }} role="img" aria-label={`Vault balance against outstanding claims over time, in ${unit}. The vault stays at or above the sum of live claims and unlocked writer collateral.`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={history} margin={{ top: 8, right: 28, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART.grid} vertical={false} />
          <XAxis dataKey="ts" type="number" domain={["dataMin", "dataMax"]} tickFormatter={clock} tick={AXIS} tickLine={false} axisLine={{ stroke: CHART.grid }} tickMargin={8} tickCount={5} />
          <YAxis domain={[0, "auto"]} tickCount={5} tick={AXIS} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => trim(v, 1)} />
          <Tooltip cursor={{ stroke: CHART.text, strokeWidth: 1 }} isAnimationActive={false}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof history)[number] | undefined;
              if (!active || !p) return null;
              return (
                <TipCard title={`${clock(p.ts)} UTC`}
                  rows={[
                    { label: "Vault holds", value: `${num(p.vault, 4)} ${unit}` },
                    { color: CHART.live, label: "Live option claims", value: num(p.claims, 4) },
                    { color: CHART.unlocked, label: "Unlocked, not yet reclaimed", value: num(p.unclaimed, 4) },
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
