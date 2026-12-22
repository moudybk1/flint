"use client";
// Screen 1: Market & Decay Visualizer.
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";

import { CHART, DecayChart, Legend, PayoffChart, tickTime } from "@/components/charts";
import { buttonClass, cx, Icon, OracleBadge, Panel, PanelHead, Row, Skeleton, Stat, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, onFrame, useTick } from "@/lib/client";
import { decayMultiplier, halfLifeWords } from "@/lib/decay-math";
import { ago, duration, num, pct, trim } from "@/lib/format";
import type { SeriesView } from "@/lib/types";

import { Screen, useTerminal } from "./terminal";

export default function MarketPage() {
  const { series } = useTerminal();
  const all = series.data?.series;
  const [picked, setPicked] = useState<number | null>(null);
  const [showRetired, setShowRetired] = useState(false);
  const detail = useRef<HTMLElement>(null);
  const current = all?.filter((s) => !s.retired) ?? [];
  const retired = (all?.length ?? 0) - current.length;
  // The demo series leads; it is the one where decay is visible in real time.
  const rows = all?.filter((s) => showRetired || !s.retired).sort((a, b) => Number(b.demo) - Number(a.demo) || a.id - b.id);
  const selected = all?.find((s) => s.id === picked) ?? all?.find((s) => s.demo) ?? all?.[0];

  const pick = (id: number) => {
    setPicked(id);
    // Below xl the series sits under the list, so a tap would change something out of sight.
    if (!matchMedia("(min-width: 80rem)").matches) detail.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Screen title="Market" lead="Perpetual options that halve on a clock and never expire. Pick a series to watch it decay, then buy from its book or write into it."
      aside={current.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-4 sm:gap-x-10">
          <Stat label="Series">{current.length}</Stat>
          <Stat label="Open asks">{current.reduce((n, s) => n + s.askCount, 0)}</Stat>
          <Stat label="Lowest coverage">{pct(Math.min(...current.map((s) => s.solvencyRatio)))}</Stat>
        </dl>
      )}>
      {/* The list and the facts share the left column; the instrument runs down the right. Below xl: list, instrument, facts. */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
        <Panel className="xl:col-start-1">
          <PanelHead title="Option series" hint="The share still alive halves every half-life. Select a series to open it." />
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
                    <tr key={s.id} onClick={() => pick(s.id)}
                      className={cx("cursor-pointer border-t border-line transition-colors duration-150", active ? "bg-[#eef0ff]" : "hover:bg-mist")}>
                      <th scope="row" className="whitespace-nowrap px-5 py-3 text-left font-normal">
                        <span className="flex items-center gap-2.5">
                          <span aria-hidden="true" className={cx("size-[5px] shrink-0 transition-colors duration-150", active ? "bg-coral" : "bg-line")} />
                          <button type="button" aria-pressed={active} onClick={() => pick(s.id)} className="num whitespace-nowrap rounded text-left text-[13px] font-semibold text-orbit">
                            {s.ticker}
                          </button>
                          {s.demo && <span className="text-xs text-muted">demo</span>}
                        </span>
                        <span className="mt-0.5 block whitespace-nowrap pl-[15px] text-xs text-muted">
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

        {selected ? <SeriesDetail s={selected} at={series.at} anchor={detail} /> : <Panel className={cx(INSTRUMENT, "p-5")}><Skeleton className="h-[420px] w-full" /></Panel>}
      </div>
    </Screen>
  );
}

const INSTRUMENT = "min-w-0 scroll-mt-28 xl:col-start-2 xl:row-span-2 xl:row-start-1";

/** The claim as one bar, repainted per frame: coral is still alive, periwinkle has unlocked to writers. */
function ShareBar({ alive }: { alive: () => number }) {
  const bar = useRef<HTMLSpanElement>(null);
  const fn = useRef(alive);
  fn.current = alive;
  useEffect(() => {
    const paint = () => {
      if (bar.current) bar.current.style.width = `${Math.max(0, Math.min(1, fn.current())) * 100}%`;
    };
    paint();
    return onFrame(paint);
  }, []);
  return (
    <div aria-hidden="true" className="flex h-1.5" style={{ background: CHART.unlocked }}>
      <span ref={bar} className="border-r-2 border-orbit" style={{ background: CHART.live }} />
    </div>
  );
}

function SeriesDetail({ s, at, anchor }: { s: SeriesView; at: number; anchor: RefObject<HTMLElement | null> }) {
  useTick(1_000);
  const age = s.seriesAgeSec + elapsed(s, at) - s.ageSec;
  const sinceRead = () => decayMultiplier(elapsed(s, at), s.halfLifeSec);
  const dead = s.status === "settlement_only";
  const alive = () => (dead ? 0 : s.decayFactor * sinceRead());
  const toHalving = s.halfLifeSec - (age % s.halfLifeSec);
  const moneyness = s.refPrice === null ? null : (s.isCall ? s.refPrice - s.strike : s.strike - s.refPrice);
  const priceDp = s.strike < 10 ? 4 : 2;
  // Where exercise pays the premium back: now, and once the claim has halved again.
  const breakEven = (halvings: number) => (s.bestAsk === null ? null : s.strike + (s.isCall ? 1 : -1) * s.bestAsk * 2 ** halvings);
  const later = breakEven(1);
  const live = { movingClass: "text-haze" };

  return (
    <>
      <section ref={anchor} aria-labelledby="series-title" className={cx(INSTRUMENT, "on-indigo bg-night text-white")}>
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 pt-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="series-title" className="num text-xl font-semibold leading-none">{s.ticker}</h2>
              <StatusBadge status={s.status} />
            </div>
            <p className="mt-2.5 text-[13px] leading-relaxed text-ice">
              {s.isCall ? "Call" : "Put"} on {s.base.symbol}, strike {num(s.strike, priceDp)} {s.quote.symbol}. Halves every {halfLifeWords(s.halfLifeSec)}.
            </p>
          </div>
          {s.status === "active" ? (
            <div className="flex flex-wrap gap-2">
              <Link href={`/app/trade?series=${s.id}`} className={cx(buttonClass("spark"), "group")}>
                Buy options <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link href={`/app/trade?series=${s.id}&side=write`} className={buttonClass("glass")}>Write and earn</Link>
            </div>
          ) : (
            <Link href={`/app/trade?series=${s.id}`} className={buttonClass("glass")}>Open its book</Link>
          )}
        </header>

        <dl className="grid grid-cols-2 items-end gap-x-6 gap-y-5 px-5 pt-6 sm:grid-cols-3">
          <Stat big label="Still alive">
            {dead ? "0.000000%" : <LiveNum dp={6} suffix="%" {...live} value={() => alive() * 100} />}
          </Stat>
          <Stat big label="Unlocked to writers">
            {dead ? "100.000000%" : <LiveNum dp={6} suffix="%" {...live} value={() => (1 - alive()) * 100} />}
          </Stat>
          <Stat big label="Next halving in">{dead ? "—" : duration(toHalving)}</Stat>
        </dl>
        <div className="mt-5 px-5"><ShareBar alive={alive} /></div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 px-5">
          <Legend items={[
            { color: CHART.live, label: "Still alive" },
            { color: CHART.unlocked, label: "Unlocked to writers" },
            { color: CHART.strong, label: "Now", dashed: true },
          ]} />
          <p className="text-xs text-haze">Share of an option minted at launch</p>
        </div>
        <div className="mt-3 px-5">
          <DecayChart halfLifeSec={s.halfLifeSec} ageSec={age} />
        </div>
        <details className="px-5 pb-5 pt-3 text-xs text-ice">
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

        {s.status === "active" && !s.retired && (
          <div className="border-t border-dotted border-white/25 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1.5">
              <h3 className="label-caps flex items-center gap-2.5"><span aria-hidden="true" className="size-[5px] bg-coral" />Payoff at exercise</h3>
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
              <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
                <Stat label="Most you can lose">{num(s.bestAsk, priceDp)} {s.quote.symbol}</Stat>
                <Stat label="Break-even now">{num(breakEven(0) ?? 0, priceDp)} {s.quote.symbol}</Stat>
                <Stat label="Break-even, a half-life on">{later !== null && later > 0 ? `${num(later, priceDp)} ${s.quote.symbol}` : "Out of reach"}</Stat>
              </dl>
            )}
          </div>
        )}
      </section>

      <Panel className="xl:col-start-1">
        <PanelHead title="Series facts" hint={<><span className="num font-medium text-orbit">{s.ticker}</span>, read from its contract a few seconds ago.</>} />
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
    </>
  );
}
