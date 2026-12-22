"use client";
// Screen 1: Market & Decay Visualizer.
import Link from "next/link";
import { useRef, useState, type RefObject } from "react";

import { CHART, DecayChart, ShareBar, tickTime } from "@/components/charts";
import { buttonClass, cx, Icon, OracleBadge, Panel, PanelHead, Row, Skeleton, Stat, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, useTick } from "@/lib/client";
import { decayMultiplier, halfLifeWords } from "@/lib/decay-math";
import { duration, num, pct, seriesName, trim } from "@/lib/format";
import type { SeriesView } from "@/lib/types";

import { Screen, useTerminal } from "./terminal";

export default function MarketPage() {
  const { series, demoHidden } = useTerminal();
  const all = series.data?.series;
  const [picked, setPicked] = useState<number | null>(null);
  const [showQuiet, setShowQuiet] = useState(false);
  const detail = useRef<HTMLElement>(null);
  const current = all?.filter((s) => !s.retired) ?? [];
  // Earlier five-minute options and ones nobody is selling would bury the few a visitor can act on.
  const quiet = (s: SeriesView) => !s.demo && (s.retired || s.askCount === 0 || s.halfLifeSec <= 300);
  const hidden = all?.filter(quiet).length ?? 0;
  // The demo series leads; it is the one where decay is visible in real time.
  const rows = all?.filter((s) => showQuiet || !quiet(s)).sort((a, b) => Number(b.demo) - Number(a.demo) || Number(quiet(a)) - Number(quiet(b)) || a.id - b.id);
  const selected = all?.find((s) => s.id === picked) ?? all?.find((s) => s.demo) ?? all?.[0];

  const pick = (id: number) => {
    setPicked(id);
    // Below xl the series sits under the list, so a tap would change something out of sight.
    if (!matchMedia("(min-width: 80rem)").matches) detail.current?.scrollIntoView({ block: "start" });
  };

  return (
    <Screen title="Market"
      lead={demoHidden
        ? "Options that never expire: each one halves on a clock instead. Pick one to watch it, then buy it or write your own."
        : "New here? The four steps below take you through the whole life of an option. Nothing to install, and only test tokens are used."}
      aside={current.length > 0 && (
        <dl className="flex flex-wrap gap-x-8 gap-y-4 max-sm:hidden 2xl:gap-x-10">
          <Stat label="Options listed">{current.length}</Stat>
          <Stat label="Offers to buy from">{current.reduce((n, s) => n + s.askCount, 0)}</Stat>
          <Stat label="Lowest vault coverage">{pct(Math.min(...current.map((s) => s.solvencyRatio)))}</Stat>
        </dl>
      )}>
      {/* The list and the glossary share the left column; the picked option runs down the right. Below xl: list, option, glossary. */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] xl:grid-rows-[auto_1fr]">
        <Panel className="xl:col-start-1">
          <PanelHead title="Pick an option" hint="Prices are for one whole option. What is still live halves on each option’s own clock." />
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="label-caps text-muted">
                <th scope="col" className="px-5 py-3 text-left font-semibold">Option</th>
                <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-semibold max-sm:hidden">Halves every</th>
                <th scope="col" className="whitespace-nowrap px-2.5 py-3 text-right font-semibold max-sm:px-1.5">Still live</th>
                <th scope="col" className="py-3 pl-2.5 pr-5 text-right font-semibold sm:pr-2.5">Price</th>
                <th scope="col" className="py-3 pl-2.5 pr-5 text-right font-semibold max-sm:hidden">For sale</th>
              </tr>
            </thead>
            <tbody>
              {!rows && [0, 1, 2, 3].map((i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-5 py-4" colSpan={5}><Skeleton className="h-6 w-full" /></td>
                </tr>
              ))}
              {rows?.map((s) => {
                const active = s.id === selected?.id;
                return (
                  <tr key={s.id} onClick={() => pick(s.id)}
                    className={cx("cursor-pointer border-t border-line transition-colors duration-150", active ? "bg-[#eef0ff]" : "hover:bg-mist")}>
                    <th scope="row" className="relative py-4 pl-[35px] pr-2.5 text-left font-normal max-sm:pr-1.5">
                      <span aria-hidden="true" className={cx("absolute left-5 top-[1.4375rem] size-[5px] transition-colors duration-150", active ? "bg-coral" : "bg-line")} />
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                        <button type="button" aria-pressed={active} onClick={() => pick(s.id)} className="rounded text-left text-[15px] font-semibold leading-tight text-orbit">
                          {seriesName(s)}
                        </button>
                        {s.status !== "active" && <StatusBadge status={s.status} />}
                      </span>
                      <span className="mt-1 block text-xs leading-snug text-muted">
                        <span className="sm:hidden">Halves every <span className="whitespace-nowrap">{halfLifeWords(s.halfLifeSec)}</span></span>
                        <span className="whitespace-nowrap max-sm:hidden"><span className="num">{s.ticker} #{s.id}</span>{s.demo && <span className="xl:max-[1400px]:hidden">, demo</span>}</span>
                      </span>
                    </th>
                    <td className="whitespace-nowrap px-2.5 py-3 text-right max-sm:hidden">{halfLifeWords(s.halfLifeSec)}</td>
                    <td className="px-2.5 py-3 text-right max-sm:px-1.5">
                      <LiveNum dp={2} suffix="%" value={() => s.decayFactor * decayMultiplier(elapsed(s, series.at), s.halfLifeSec) * 100} />
                      <ShareBar className="ml-auto mt-2 h-1 w-24 max-sm:w-16" live={() => s.decayFactor * decayMultiplier(elapsed(s, series.at), s.halfLifeSec)} />
                    </td>
                    <td className="whitespace-nowrap py-3 pl-2.5 pr-5 text-right sm:pr-2.5">
                      {s.bestAsk === null ? <span className="text-muted">No offers</span> : <><span className="num text-[15px] font-medium">{trim(s.bestAsk, 4)}</span> <span className="text-xs text-muted max-sm:block">{s.quote.symbol}</span></>}
                    </td>
                    <td className="num py-3 pl-2.5 pr-5 text-right max-sm:hidden">{s.askCount ? num(s.askDepth, 2) : <span className="text-muted">0</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {hidden > 0 && (
            <div className="border-t border-line px-5 py-3">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-muted">
                <input type="checkbox" checked={showQuiet} onChange={(e) => setShowQuiet(e.target.checked)} className="shrink-0 size-4 accent-royal" />
                Show {hidden} more: earlier five-minute options, and ones with nothing for sale
              </label>
            </div>
          )}
        </Panel>

        {selected ? <SeriesDetail s={selected} at={series.at} anchor={detail} /> : <div className={cx(DETAIL, "border border-orbit bg-night p-5")}><Skeleton className="h-[420px] w-full opacity-10" /></div>}
        <Glossary />
      </div>
    </Screen>
  );
}

const TERMS = [
  ["Option", "The right to buy an asset (a call) or sell it (a put) at a fixed price, the strike. Never a duty."],
  ["Writer", "Locks the asset in a vault, sells the option on it and keeps the price paid."],
  ["Buyer", "Pays that price once. It is the most a buyer can lose."],
  ["Half-life", "How long an option takes to halve. It replaces the expiry date."],
  ["Unlocked", "Collateral behind the part that has decayed. Its writer can take it back at any time."],
  ["Exercise", "Pay the strike and receive the asset from the vault. No price feed is involved."],
];

function Glossary() {
  return (
    <Panel className="xl:col-start-1">
      <PanelHead title="The words used here" />
      <dl className="grid gap-x-8 gap-y-5 p-5 sm:grid-cols-2">
        {TERMS.map(([term, meaning]) => (
          <div key={term}>
            <dt className="text-sm font-semibold">{term}</dt>
            <dd className="mt-1 max-w-[44ch] text-pretty text-[13px] leading-relaxed text-muted">{meaning}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const DETAIL = "min-w-0 scroll-mt-28 xl:col-start-2 xl:row-span-2 xl:row-start-1";

function SeriesDetail({ s, at, anchor }: { s: SeriesView; at: number; anchor: RefObject<HTMLElement | null> }) {
  useTick(1_000);
  const { demoHidden } = useTerminal();
  const age = s.seriesAgeSec + elapsed(s, at) - s.ageSec;
  const sinceRead = () => decayMultiplier(elapsed(s, at), s.halfLifeSec);
  const dead = s.status === "settlement_only";
  const alive = () => (dead ? 0 : s.decayFactor * sinceRead());
  const toHalving = s.halfLifeSec - (age % s.halfLifeSec);
  const moneyness = s.refPrice === null ? null : (s.isCall ? s.refPrice - s.strike : s.strike - s.refPrice);
  const live = { movingClass: "text-haze" };

  return (
    <div className={cx(DETAIL, "flex flex-col gap-5")}>
      <section ref={anchor} aria-labelledby="series-title" className="on-indigo scroll-mt-28 border border-orbit bg-night text-white">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 pt-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 id="series-title" className="text-[clamp(1.5rem,2.1vw,1.875rem)] leading-none tracking-[-0.025em]">{seriesName(s)}</h2>
              {s.status !== "active" && <StatusBadge status={s.status} />}
            </div>
            <p className="mt-2.5 max-w-[46ch] text-pretty text-sm leading-relaxed text-ice">
              The right to {s.isCall ? "buy" : "sell"} 1 {s.base.symbol} for {trim(s.strike, 4)} {s.quote.symbol}, whenever you like. It halves every {halfLifeWords(s.halfLifeSec)}.
            </p>
          </div>
          {s.status === "active" ? (
            <div className="flex flex-wrap gap-2">
              {/* With nothing for sale the first thing to do is to be the seller. */}
              {s.askCount > 0 && (
                <Link href={`/app/trade?series=${s.id}`} className={cx(buttonClass(demoHidden ? "spark" : "white"), "group")}>
                  Buy it <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
              )}
              <Link href={`/app/trade?series=${s.id}&side=write`} className={buttonClass(s.askCount > 0 ? "glass" : demoHidden ? "spark" : "white")}>Write and earn</Link>
            </div>
          ) : (
            <Link href={`/app/trade?series=${s.id}`} className={buttonClass("glass")}>See its offers</Link>
          )}
        </header>

        <dl className="grid grid-cols-2 items-end gap-x-6 gap-y-5 px-5 pt-6 sm:grid-cols-3">
          <Stat big label="Still live" swatch={CHART.live}>
            {dead ? "0.0000%" : <LiveNum dp={4} suffix="%" {...live} value={() => alive() * 100} />}
          </Stat>
          <Stat big label="Unlocked" swatch={CHART.unlocked}>
            {dead ? "100.0000%" : <LiveNum dp={4} suffix="%" {...live} value={() => (1 - alive()) * 100} />}
          </Stat>
          <Stat big label="Halves again in">{dead ? "—" : duration(toHalving)}</Stat>
        </dl>
        <div className="mt-5 px-5"><ShareBar live={alive} /></div>

        <p className="mt-6 px-5 text-xs text-haze">Share of one option that is still live, and share unlocked to its writer, from launch</p>
        <div className="mt-3 px-5">
          <DecayChart halfLifeSec={s.halfLifeSec} ageSec={age} />
        </div>
        <details className="px-5 pb-5 pt-3 text-xs text-ice">
          <summary className="-my-1.5 w-fit rounded py-1.5 font-medium underline decoration-orbit-line hover:decoration-haze">Show as a table</summary>
          <table className="num mt-3 w-full max-w-sm border-collapse text-right">
            <thead>
              <tr className="text-haze">
                <th scope="col" className="py-1 text-left font-medium">After</th>
                <th scope="col" className="py-1 font-medium">Still live</th>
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
      </section>

      <Panel>
        <PanelHead title="The details" hint={<><span className="num font-medium text-orbit">{s.ticker} #{s.id}</span>, read from its contract a few seconds ago.</>} />
        <dl className="divide-y divide-line px-5 py-2">
          <Row label="Reference price" hint="Advisory only. Exercising never reads it.">
            <ReferencePrice s={s} />
          </Row>
          {moneyness !== null && (
            <Row label="Worth if exercised now" hint="Against the advisory reference price">
              {moneyness > 0 ? `${num(moneyness, moneyness < 10 ? 4 : 2)} ${s.quote.symbol}` : <span className="whitespace-normal font-sans text-muted">Nothing yet: the price is {s.isCall ? "below" : "above"} the strike</span>}
            </Row>
          )}
          <Row label="Options outstanding">
            <LiveNum dp={4} value={() => (dead ? 0 : s.liveSupply * sinceRead())} />
          </Row>
          <Row label="Collateral in the vault">{num(s.vaultBalance, 4)} {s.collateral.symbol}</Row>
          <Row label="Vault coverage" hint="What it holds against everything it owes">
            <span className={s.solvent ? "text-ok-ink" : "text-[#be123c]"}>{pct(s.solvencyRatio)}</span>
          </Row>
          {s.hasYield && <Row label="Yield on locked collateral" hint="Mock venue on Testnet">5.00% APY</Row>}
        </dl>
      </Panel>
    </div>
  );
}

/** The advisory price with the state of its feeds. A stale guard reports no price, which is not the same as having no feed. */
function ReferencePrice({ s }: { s: SeriesView }) {
  if (s.refPrice === null) {
    return s.oracleStatus
      ? <span className="inline-flex flex-wrap items-center justify-end gap-2 font-sans text-muted">Unavailable <OracleBadge status={s.oracleStatus} /></span>
      : <span className="font-sans text-muted">No feed for {s.base.symbol}</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      {num(s.refPrice, s.refPrice < 10 ? 4 : 2)} {s.quote.symbol}
      {s.oracleStatus && <OracleBadge status={s.oracleStatus} />}
    </span>
  );
}
