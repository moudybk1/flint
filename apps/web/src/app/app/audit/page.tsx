"use client";
// Screen 4: Solvency & Safety Audit.
import { useRef, useState } from "react";

import { CHART, CoverageChart, Legend, tickTime } from "@/components/charts";
import { Badge, cx, Empty, ExternalLink, Notice, OracleBadge, Panel, PanelHead, Row, Skeleton, Stat, StatusBadge } from "@/components/ui";
import { useApi } from "@/lib/client";
import { contractUrl, CONTRACTS, DEPLOYMENT, txUrl } from "@/lib/deployment";
import { describeEvent } from "@/lib/events";
import { ago, num, pct, seriesName, shortAddress, trim } from "@/lib/format";
import type { ProtocolEvent, SeriesView, SolvencyView } from "@/lib/types";

import { Screen, useTerminal } from "../terminal";

const LEAD = "Can every vault pay what it owes? Check it yourself: these figures come from the contracts every few seconds, not from us.";

const TH = "whitespace-nowrap px-2 sm:px-3 py-3 text-right font-semibold first:pl-5 first:text-left last:pr-5 sm:first:pl-5 sm:last:pr-5";
const TD = "px-2 sm:px-3 py-3.5 text-right first:pl-5 first:text-left last:pr-5 sm:first:pl-5 sm:last:pr-5";
/** The two lists at the foot stand side by side, so their lines share one shape: a name, then its details and its link. */
const LINE = "px-5 py-3 text-[13px] leading-snug";
const LINE_META = "mt-1.5 flex items-baseline justify-between gap-4 text-xs text-muted";

const CONTRACT_LIST: { key: keyof typeof CONTRACTS; label: string; note: string }[] = [
  { key: "market", label: "flint_market", note: "Options engine: mint, decay, exercise, reclaim" },
  { key: "book", label: "flint_book", note: "Non-custodial ask book" },
  { key: "oracleGuard", label: "flint_oracle_guard", note: "Advisory multi-oracle guard" },
  { key: "yieldAdapter", label: "flint_yield_adapter", note: "Mock yield venue, 5% APY" },
  { key: "priceFeed", label: "mock_price_feed", note: "Mock equity feed with market hours" },
  { key: "tJQQQ", label: "tJQQQ", note: "Mock RWA token" },
  { key: "tUSDC", label: "tUSDC", note: "Test quote token" },
  { key: "tSAFO", label: "tSAFO", note: "Mock RWA with issuer clawback" },
];

export default function AuditPage() {
  const { series, guard } = useTerminal();
  const all = series.data?.series;
  const live = all?.filter((s) => !s.retired);
  const [picked, setPicked] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const selected = live?.find((s) => s.id === picked) ?? live?.[0];
  const events = useApi<{ events: ProtocolEvent[] }>("/api/v1/events?limit=14", 8_000);
  const drill = all?.find((s) => s.status === "clawback_paused");

  if (!live) {
    return (
      <Screen title="Solvency audit" lead={LEAD}>
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" aria-busy="true" aria-label="Loading the audit">
          <Panel className="p-5"><Skeleton className="h-72 w-full" /></Panel>
          <Panel className="p-5"><Skeleton className="h-72 w-full" /></Panel>
        </div>
      </Screen>
    );
  }
  const covered = live.filter((s) => s.solvent).length;
  // Short: the lasting vaults, the demo's, the one clawed back, and any that falls short. The rest is one click away.
  const rows = live.filter((s) => showAll || s.halfLifeSec >= 86_400 || s.demo || !s.solvent || s.id === drill?.id || s.id === selected?.id);
  const eventSeries = (id: number) => {
    const s = all?.find((x) => x.id === id);
    return s ? `${seriesName(s)}, #${id}` : `#${id}`;
  };

  return (
    <Screen title="Solvency audit" lead={LEAD}
      aside={live.length > 0 && (
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
          <Stat label="Vaults fully covered">{covered} of {live.length}</Stat>
          <Stat label="Lowest coverage">{pct(Math.min(...live.map((s) => s.solvencyRatio)))}</Stat>
          <Stat label="Paused by a clawback">{live.filter((s) => s.status === "clawback_paused").length}</Stat>
        </dl>
      )}>
      {covered < live.length && (
        <Notice tone="alert" title={`${live.length - covered} of ${live.length} vaults report a shortfall`}>Pick one below for the figures.</Notice>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHead title="Vault by vault" hint="Coverage is what a vault holds against everything it owes. Each option has a vault of its own, so a loss in one never reaches another." />
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="label-caps text-muted">
                  <th scope="col" className={TH}>Option</th>
                  <th scope="col" className={TH}>Holds</th>
                  <th scope="col" className={cx(TH, "max-sm:hidden")}>Owes holders</th>
                  <th scope="col" className={cx(TH, "max-sm:hidden")}>Owes writers</th>
                  <th scope="col" className={TH}>Coverage</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const active = s.id === selected?.id;
                  return (
                    <tr key={s.id} onClick={() => setPicked(s.id)} className={cx("cursor-pointer border-t border-line transition-colors duration-150", active ? "bg-[#eef0ff]" : "hover:bg-mist")}>
                      <th scope="row" className={cx(TD, "font-normal")}>
                        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                          <button type="button" aria-pressed={active} onClick={() => setPicked(s.id)} className="rounded text-left text-[15px] font-semibold leading-tight">{seriesName(s)}</button>
                          {s.status !== "active" && <StatusBadge status={s.status} />}
                        </span>
                        <span className="num mt-1 block text-xs text-muted min-[390px]:whitespace-nowrap">{s.ticker} #{s.id}</span>
                      </th>
                      <td className={cx(TD, "num")}>{num(s.vaultBalance, 2)}<span className="block font-sans text-xs text-muted">{s.collateral.symbol}</span></td>
                      <td className={cx(TD, "num max-sm:hidden")}>{num(s.liveSupply, 2)}</td>
                      <td className={cx(TD, "num max-sm:hidden")}>{num(s.unclaimedCollateral, 2)}</td>
                      <td className={cx(TD, "num font-medium", s.solvent ? "text-ok-ink" : "text-[#be123c]")}>{pct(s.solvencyRatio)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {(showAll || rows.length < live.length) && (
              <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className="w-full border-t border-line px-5 py-3.5 text-left text-[13px] font-semibold text-royal transition-colors duration-150 hover:bg-mist">
                {showAll ? "Show fewer" : `Show all ${live.length} vaults`}
              </button>
            )}
        </Panel>
        {selected && <SeriesAudit key={selected.id} s={selected} />}
      </div>

      {drill && <ClawbackDrill s={drill} others={live.filter((s) => s.id !== drill.id)} />}

      <Panel id="oracles" className="scroll-mt-20">
        <PanelHead title="Oracle guard" hint="Three independent feeds per asset, medianised, with staleness and deviation limits. Advisory only: exercise and reclaim never read a price." />
        {!guard.data ? <div className="p-5"><Skeleton className="h-32 w-full" /></div> : (
          <div className="grid gap-px bg-line lg:grid-cols-2">
            {guard.data.assets.map((a) => (
              <div key={a.asset} className="bg-white px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="num text-sm font-semibold">{a.asset} / USD</h3>
                  <div className="flex items-center gap-2">
                    {a.mock && <Badge tone="indigo">Mock feed</Badge>}
                    <OracleBadge status={a.status} />
                  </div>
                </div>
                <p className="mt-3 text-[13px] text-muted">
                  Median <span className="num font-medium text-orbit">{a.price === null ? "unavailable" : num(a.price, a.price < 10 ? 5 : 2)}</span>
                  {" · "}spread <span className="num text-orbit">{a.spreadBps}</span> bps (limit {a.maxDeviationBps})
                  {" · "}stale after <span className="num text-orbit">{tickTime(a.maxStalenessSec)}</span>
                </p>
                <table className="mt-3 w-full table-fixed border-collapse text-[13px]">
                  <thead>
                    <tr className="label-caps text-muted">
                      <th scope="col" className="w-[36%] py-2 text-left font-semibold">Source</th>
                      <th scope="col" className="py-2 text-right font-semibold">Price</th>
                      <th scope="col" className="py-2 text-right font-semibold">Age</th>
                      <th scope="col" className="py-2 text-right font-semibold">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.feeds.map((f) => (
                      <tr key={f.source} className="border-t border-line">
                        <th scope="row" className="py-2 text-left font-medium">{f.source}</th>
                        <td className="num py-2 text-right">{f.price === null ? "—" : num(f.price, f.price < 10 ? 5 : 2)}</td>
                        <td className="num py-2 text-right text-muted">{f.ageSec === null ? "—" : f.ageSec < 1 ? "0s" : tickTime(f.ageSec)}</td>
                        <td className={cx("py-2 text-right font-medium", f.fresh ? "text-ok-ink" : "text-warn-ink")}>{!f.ok ? "No answer" : f.fresh ? "Fresh" : "Stale"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {a.mock && <p className="mt-3 text-xs leading-relaxed text-muted">All three sources are this repo’s mock equity feed, which only updates 14:30 to 21:00 UTC on weekdays to imitate market hours.</p>}
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <Panel>
          <PanelHead title="Contracts" hint="Deployed on Stellar Testnet. Each link opens the contract on Stellar Expert." />
          <ul className="divide-y divide-line">
            {CONTRACT_LIST.map((c) => (
              <li key={c.key} className={LINE}>
                <p className="num font-semibold">{c.label}</p>
                <p className={LINE_META}>
                  <span>{c.note}</span>
                  <ExternalLink href={contractUrl(CONTRACTS[c.key])} className="num shrink-0 text-royal">{shortAddress(CONTRACTS[c.key])}</ExternalLink>
                </p>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <PanelHead title="Latest protocol events" hint="Indexed from the market and book contracts." />
          {!events.data ? <div className="p-5"><Skeleton className="h-40 w-full" /></div> : events.data.events.length === 0 ? (
            <Empty title="No events indexed yet">Events appear once the RPC node returns them, usually within a few seconds.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {events.data.events.filter((e) => e.type !== "long_transferred").slice(0, CONTRACT_LIST.length).map((e) => (
                <li key={e.id} className={LINE}>
                  <p>{describeEvent(e, all)}</p>
                  <p className={LINE_META}>
                    <span>{e.seriesId !== null && `${eventSeries(e.seriesId)}, `}{ago(Date.now() / 1000 - e.ts)}</span>
                    <ExternalLink href={txUrl(e.txHash)} className="num shrink-0 text-royal">{e.txHash.slice(0, 8)}</ExternalLink>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </Screen>
  );
}

function SeriesAudit({ s }: { s: SeriesView }) {
  const audit = useApi<SolvencyView>(`/api/v1/series/${s.id}/solvency`, 6_000);
  const a = audit.data;
  // While another series loads, the last plot stays up, dimmed, instead of a blank panel.
  const lastPlot = useRef<SolvencyView | undefined>(undefined);
  if (a) lastPlot.current = a;
  const plot = a ?? lastPlot.current;
  const unit = s.collateral.symbol;
  return (
    <>
      <section aria-labelledby="audit-title" className="on-indigo flex min-w-0 flex-col border border-orbit bg-night p-5 text-white">
        <header className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="audit-title" className="text-[clamp(1.5rem,2.1vw,1.875rem)] leading-none tracking-[-0.025em]">{seriesName(s)} <span className="text-sm font-normal tracking-normal text-ice">vault #{s.id}</span></h2>
          <ExternalLink href={contractUrl(CONTRACTS.market)} className="text-xs text-ice">Market contract</ExternalLink>
        </header>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <Legend items={[
            { color: CHART.strong, label: "Vault holds", dashed: true },
            { color: CHART.live, label: "Owed to holders" },
            { color: CHART.unlocked, label: "Owed to writers" },
          ]} />
          <p className="text-xs text-haze">{unit}, stacked</p>
        </div>
        <div className={cx("relative mt-3 min-h-[220px] flex-1 transition-opacity duration-200", !a && plot && "opacity-40")} aria-busy={!a}>
          {!plot ? (
            <p className="absolute inset-0 grid place-items-center text-[13px] text-ice">Reading this vault&rsquo;s history from Testnet</p>
          ) : plot.history.length < 2 ? (
            <p className="absolute inset-0 grid place-content-center text-center text-[13px] leading-relaxed text-ice">
              History is recorded while the terminal or the indexer is running.<br />The first points appear within a minute.
            </p>
          ) : <CoverageChart history={plot.history} unit={unit} />}
        </div>
      </section>
      <Panel className="xl:col-span-2">
      <PanelHead title="The full books" hint={`Every figure for ${seriesName(s)}, vault #${s.id}, to seven decimals.`} />
      {a ? (
        /* Each line's rule sits on the one above it, the first on the panel head's own. */
        <dl className="grid gap-x-10 px-5 pb-1 lg:grid-cols-2 [&>div]:-mt-px [&>div]:border-t [&>div]:border-line">
          <Row label="Vault holds">{num(a.vaultBalance, 7)} {unit}</Row>
          <Row label="Held liquid in the contract">{num(a.liquidCollateral, 7)}</Row>
          {a.adapterValue > 0 && <Row label="Deployed to the yield venue" hint="Mock venue on Testnet">{num(a.adapterValue, 7)}</Row>}
          <Row label="Owed to holders" hint="Options that are still live">{num(a.activeLongClaims, 7)}</Row>
          <Row label="Owed to writers" hint="Unlocked, not reclaimed yet">{num(a.unclaimedShortCollateral, 7)}</Row>
          {a.accruedYield > 0 && <Row label="Yield accrued for writers">{num(a.accruedYield, 7)}</Row>}
          <Row label="Rounding dust kept by the vault">{trim(a.surplusDust, 7)}</Row>
          <Row label="Token balance matches the books" hint="Per-asset reserve tracked by the contract against the real token balance">
            <span className={cx("font-sans font-medium", a.reserveActual >= a.reserveTracked ? "text-ok-ink" : "text-[#be123c]")}>
              {a.reserveActual >= a.reserveTracked ? "Yes" : `Short by ${trim(a.reserveTracked - a.reserveActual, 7)}`}
            </span>
          </Row>
          {a.collateralFactor < 1 && <Row label="Payout per claim after clawback">{num(a.collateralFactor, 4)}</Row>}
        </dl>
      ) : <div className="p-5">{audit.error ? <Notice tone="alert" title="The audit did not load">{audit.error}</Notice> : <Skeleton className="h-40 w-full" />}</div>}
      </Panel>
    </>
  );
}

function ClawbackDrill({ s, others }: { s: SeriesView; others: SeriesView[] }) {
  const lost = 1 - s.collateralFactor;
  return (
    <Panel aria-labelledby="drill-title">
      <PanelHead title="Clawback containment drill" hint="Regulated RWA issuers can claw tokens back. This is what happened when one did, on Testnet." />
      <div className="grid gap-px bg-line lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="bg-white px-5 py-4">
          <h3 id="drill-title" className="flex min-h-6 flex-wrap items-center gap-3 text-sm font-semibold">
            {seriesName(s)} <StatusBadge status={s.status} />
          </h3>
          <ol className="mt-3 flex flex-col gap-3 text-[13px] leading-relaxed text-muted">
            <li>
              The {s.base.symbol} issuer clawed back <span className="num font-medium text-orbit">{pct(lost, 0)}</span> of the collateral in this series’ vault.{" "}
              <ExternalLink href={txUrl(DEPLOYMENT.evidence.clawbackTx)} className="text-royal">clawback tx</ExternalLink>
            </li>
            <li>
              Anyone can call the haircut sync. It found the shortfall, wrote it down pro rata and paused the series.{" "}
              <ExternalLink href={txUrl(DEPLOYMENT.evidence.haircutSyncTx)} className="text-royal">sync tx</ExternalLink>
            </li>
            <li>
              Holders and writers of this series now settle at <span className="num font-medium text-orbit">{num(s.collateralFactor, 2)}</span> per claim. The vault still covers{" "}
              <span className="num font-medium text-orbit">{pct(s.solvencyRatio)}</span> of what it owes after the write-down.
            </li>
          </ol>
        </div>
        <div className="flex flex-col bg-white px-5 py-4">
          <h3 className="flex min-h-6 items-center text-sm font-semibold">What one claim pays today</h3>
          <dl className="mt-3 grid grow grid-cols-2 gap-x-6">
            <div className="flex flex-col border-t border-line pt-4">
              <dt className="order-last mt-2 text-[13px] leading-snug text-muted">on {seriesName(s)}, the vault that lost collateral</dt>
              <dd className="text-[clamp(2.75rem,5vw,4.5rem)] leading-none tracking-[-0.045em]">{num(s.collateralFactor, 2)}</dd>
            </div>
            <div className="flex flex-col border-t border-line pt-4">
              <dt className="order-last mt-2 text-[13px] leading-snug text-muted">the lowest on the other {others.length} vaults</dt>
              <dd className="text-[clamp(2.75rem,5vw,4.5rem)] leading-none tracking-[-0.045em]">{others.length ? num(Math.min(...others.map((o) => o.collateralFactor)), 2) : "—"}</dd>
            </div>
          </dl>
          <p className="mt-5 text-pretty text-xs leading-relaxed text-muted">Each series keeps its own books and each asset its own reserve, so a loss in one token cannot be socialised across the protocol.</p>
        </div>
      </div>
    </Panel>
  );
}
