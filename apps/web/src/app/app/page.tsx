"use client";
// Screen 1: Market & Decay Visualizer.
import Link from "next/link";
import { useState } from "react";

import { CHART, DecayChart, Legend, PayoffChart, tickTime } from "@/components/charts";
import { buttonClass, cx, Icon, OracleBadge, Panel, PanelHead, Row, Skeleton, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, useTick } from "@/lib/client";
import { decayMultiplier, halfLifeWords } from "@/lib/decay-math";
import { ago, duration, num, pct, trim } from "@/lib/format";
import type { SeriesView } from "@/lib/types";

import { useTerminal } from "./terminal";

export default function MarketPage() {
  const { series } = useTerminal();
  const all = series.data?.series;
  const [picked, setPicked] = useState<number | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const retired = all?.filter((s) => s.retired).length ?? 0;
  // The demo series leads; it is the one where decay is visible in real time.
  const rows = all?.filter((s) => showRetired || !s.retired).sort((a, b) => Number(b.demo) - Number(a.demo) || a.id - b.id);
  const selected = all?.find((s) => s.id === picked) ?? all?.find((s) => s.demo) ?? all?.[0];

  return (
    <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Panel>
        <PanelHead title="Option series" hint="Perpetual options have no expiry. The share still alive halves every half-life." />
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-sm">
            <thead>
              <tr className="label-caps text-muted">
                <th scope="col" className="px-5 py-3 text-left font-semibold">Series</th>
                <th scope="col" className="px-2.5 py-3 text-right font-semibold">Half-life</th>
                <th scope="col" className="px-2.5 py-3 text-right font-semibold">Still alive</th>
                <th scope="col" className="px-2.5 py-3 text-right font-semibold">Best ask</th>
                <th scope="col" className="px-2.5 py-3 text-right font-semibold">On offer</th>
                <th scope="col" className="py-3 pl-2.5 pr-5 text-left font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {!rows && [0, 1, 2, 3].map((i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-5 py-4" colSpan={6}><Skeleton className="h-5 w-full" /></td>
                </tr>
              ))}
              {rows?.map((s) => {
                const active = s.id === selected?.id;
                return (
                  <tr key={s.id} onClick={() => setPicked(s.id)}
                    className={cx("cursor-pointer border-t border-line transition-colors duration-150", active ? "bg-[#eef0ff]" : "hover:bg-mist")}>
                    <th scope="row" className="whitespace-nowrap px-5 py-3 text-left font-normal">
                      <button type="button" aria-pressed={active} onClick={() => setPicked(s.id)} className="num whitespace-nowrap rounded text-left text-[13px] font-semibold text-orbit">
                        {s.ticker}
                      </button>
                      {s.demo && <span className="ml-2 text-xs text-muted">demo</span>}
                      <span className="mt-0.5 block whitespace-nowrap text-xs text-muted">
                        #{s.id} · {s.isCall ? "Call" : "Put"}, strike {trim(s.strike, 2)} {s.quote.symbol}
                      </span>
                    </th>
                    <td className="num px-2.5 py-3 text-right">{tickTime(s.halfLifeSec)}</td>
                    <td className="px-2.5 py-3 text-right">
                      <LiveNum dp={4} suffix="%" value={() => s.decayFactor * decayMultiplier(elapsed(s, series.at), s.halfLifeSec) * 100} />
                    </td>
                    <td className="num px-2.5 py-3 text-right">{s.bestAsk === null ? <span className="text-muted">none</span> : trim(s.bestAsk, 4)}</td>
                    <td className="num px-2.5 py-3 text-right">{s.askCount ? num(s.askDepth, 2) : <span className="text-muted">0.00</span>}</td>
                    <td className="py-3 pl-2.5 pr-5"><StatusBadge status={s.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {retired > 0 && (
          <div className="border-t border-line px-5 py-3">
            <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-muted">
              <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} className="size-4 accent-royal" />
              Show {retired} older demo series
            </label>
          </div>
        )}
        <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-muted">
          Best ask is in the quote token per whole live option. A fresh five-minute demo series is created about every 10 minutes so decay is always visible.
        </p>
      </Panel>

      {selected ? <SeriesDetail s={selected} at={series.at} /> : <Panel className="p-5"><Skeleton className="h-[420px] w-full" /></Panel>}
    </div>
  );
}

function SeriesDetail({ s, at }: { s: SeriesView; at: number }) {
  useTick(1_000);
  const age = s.seriesAgeSec + elapsed(s, at) - s.ageSec;
  const sinceRead = () => decayMultiplier(elapsed(s, at), s.halfLifeSec);
  const dead = s.status === "settlement_only";
  const toHalving = s.halfLifeSec - (age % s.halfLifeSec);
  const moneyness = s.refPrice === null ? null : (s.isCall ? s.refPrice - s.strike : s.strike - s.refPrice);
  const priceDp = s.strike < 10 ? 4 : 2;
  // Where exercise pays the premium back: now, and once the claim has halved again.
  const breakEven = (halvings: number) => (s.bestAsk === null ? null : s.strike + (s.isCall ? 1 : -1) * s.bestAsk * 2 ** halvings);
  const later = breakEven(1);

  return (
    <Panel aria-labelledby="series-title">
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="series-title" className="num text-lg font-semibold">{s.ticker}</h2>
          <StatusBadge status={s.status} />
        </div>
        <Link href={`/app/trade?series=${s.id}`} className={cx(buttonClass("spark", "sm"), "group")}>
          Trade this series <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </Link>
      </header>

      <div className="on-indigo mx-3 rounded-md bg-orbit p-5 text-white">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ice">Still alive</dt>
            <dd className="mt-1 text-2xl font-medium leading-none">
              {dead ? <span className="num">0.000000%</span> : <LiveNum dp={6} suffix="%" movingClass="text-haze" value={() => s.decayFactor * sinceRead() * 100} />}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ice">Unlocked to writers</dt>
            <dd className="mt-1 text-2xl font-medium leading-none">
              {dead ? <span className="num">100.000000%</span> : <LiveNum dp={6} suffix="%" movingClass="text-haze" value={() => (1 - s.decayFactor * sinceRead()) * 100} />}
            </dd>
          </div>
          <div className="max-sm:col-span-2">
            <dt className="text-xs text-ice">Next halving in</dt>
            <dd className="num mt-1 text-2xl font-medium leading-none">{dead ? "—" : duration(toHalving)}</dd>
          </div>
        </dl>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Legend items={[
            { color: CHART.live, label: "Still alive" },
            { color: CHART.unlocked, label: "Unlocked to writers" },
            { color: CHART.strong, label: "Now", dashed: true },
          ]} />
          <p className="text-xs text-haze">Halves every {halfLifeWords(s.halfLifeSec)}</p>
        </div>
        <div className="mt-3">
          <DecayChart halfLifeSec={s.halfLifeSec} ageSec={age} />
        </div>
        <details className="mt-3 text-xs text-ice">
          <summary className="w-fit rounded font-medium underline decoration-orbit-line hover:decoration-haze">Show as a table</summary>
          <table className="num mt-3 w-full max-w-sm border-collapse text-right">
            <thead>
              <tr className="text-haze">
                <th scope="col" className="py-1 text-left font-medium">After</th>
                <th scope="col" className="py-1 font-medium">Still alive</th>
                <th scope="col" className="py-1 font-medium">Unlocked</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3, 4, 5, 6].map((k) => (
                <tr key={k} className="border-t border-orbit-line">
                  <th scope="row" className="py-1 text-left font-normal">{tickTime(k * s.halfLifeSec)}</th>
                  <td className="py-1">{pct(2 ** -k, 4)}</td>
                  <td className="py-1">{pct(1 - 2 ** -k, 4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>

      {s.status === "active" && !s.retired && (
        <div className="on-indigo mx-3 mt-3 rounded-md bg-orbit p-5 text-white">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1.5">
            <h3 className="label-caps text-ice">Payoff at exercise</h3>
            <p className="text-xs text-haze">
              {s.quote.symbol} per live option{s.bestAsk === null ? ", before any premium" : `, bought at the best ask of ${num(s.bestAsk, priceDp)}`}
            </p>
          </div>
          <div className="mt-4">
            <Legend items={[
              { color: CHART.live, label: "Exercised now" },
              { color: CHART.live, label: "One half-life later", dashed: true },
              ...(s.refPrice === null ? [] : [{ color: CHART.strong, label: "Reference price, advisory", dashed: true }]),
            ]} />
          </div>
          <div className="mt-3">
            <PayoffChart strike={s.strike} premium={s.bestAsk} isCall={s.isCall} refPrice={s.refPrice} base={s.base.symbol} quote={s.quote.symbol} />
          </div>
          {s.bestAsk === null ? (
            <p className="mt-4 text-xs leading-relaxed text-ice">Nothing is on offer in this series, so the lines show exercise value alone. A premium would shift both down by what you pay.</p>
          ) : (
            <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-ice">Most you can lose</dt>
                <dd className="num mt-1 text-sm">{num(s.bestAsk, priceDp)} {s.quote.symbol}</dd>
              </div>
              <div>
                <dt className="text-xs text-ice">Break-even, exercised now</dt>
                <dd className="num mt-1 text-sm">{num(breakEven(0) ?? 0, priceDp)} {s.quote.symbol}</dd>
              </div>
              <div>
                <dt className="text-xs text-ice">Break-even, one half-life later</dt>
                <dd className="num mt-1 text-sm">{later !== null && later > 0 ? `${num(later, priceDp)} ${s.quote.symbol}` : "Out of reach"}</dd>
              </div>
            </dl>
          )}
        </div>
      )}

      <dl className="divide-y divide-line px-5 py-2">
        <Row label="Strike" hint={`What one option pays to take one ${s.base.symbol}`}>{num(s.strike, 2)} {s.quote.symbol}</Row>
        <Row label="Reference price" hint="Advisory only. Settlement never reads it.">
          {s.refPrice === null ? <span className="font-sans text-muted">No feed for {s.base.symbol}</span> : (
            <span className="inline-flex flex-wrap items-center justify-end gap-2">
              {num(s.refPrice, s.refPrice < 10 ? 4 : 2)} {s.quote.symbol}
              {s.oracleStatus && <OracleBadge status={s.oracleStatus} />}
            </span>
          )}
        </Row>
        {moneyness !== null && (
          <Row label="Exercise value now">
            {moneyness > 0 ? <>{num(moneyness, moneyness < 10 ? 4 : 2)} {s.quote.symbol} <span className="font-sans">in the money</span></> : <span className="font-sans text-muted">Out of the money</span>}
          </Row>
        )}
        <Row label="Live options outstanding">
          <LiveNum dp={4} value={() => (dead ? 0 : s.liveSupply * sinceRead())} />
        </Row>
        <Row label="Collateral in the vault">{num(s.vaultBalance, 4)} {s.collateral.symbol}</Row>
        <Row label="Coverage of all claims">
          <span className={s.solvent ? "text-ok-ink" : "text-[#be123c]"}>{pct(s.solvencyRatio)}</span>
        </Row>
        {s.hasYield && <Row label="Base yield on locked collateral" hint="Mock venue on Testnet">5.00% APY</Row>}
        <Row label="Launched"><span className="font-sans">{ago(age)}</span></Row>
      </dl>
    </Panel>
  );
}
