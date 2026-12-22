"use client";
// Screen 3: Portfolio & Reclaim.
import Link from "next/link";
import { useId, useState } from "react";

import { tickTime } from "@/components/charts";
import { Button, buttonClass, cx, Empty, ExternalLink, Field, Icon, Notice, Panel, PanelHead, Skeleton, Stat, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, useTx, useWallet } from "@/lib/client";
import { decayMultiplier, sizeForExecution } from "@/lib/decay-math";
import { txUrl } from "@/lib/deployment";
import { describeEvent } from "@/lib/events";
import { ago, duration, num, toNumber, toUnits, trim, UNIT } from "@/lib/format";
import { actions } from "@/lib/stellar";
import type { Position, SeriesView } from "@/lib/types";

import { Screen, useFaucet, useTerminal, type Portfolio } from "../terminal";

const LEAD = "What you hold, what you wrote, and what is yours to take back right now.";
const ARROW = <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />;

const TH = "px-3 py-3 text-right font-semibold first:pl-5 first:text-left last:pr-5";
const TD = "px-3 py-3.5 text-right first:pl-5 first:text-left last:pr-5";

export default function PortfolioPage() {
  const { wallet, ready, openDemo, hasStoredDemo } = useWallet();
  const { portfolio, series } = useTerminal();
  const { pending } = useTx();
  const faucet = useFaucet();

  if (ready && !wallet) {
    return (
      <Screen title="Portfolio" lead={LEAD}>
        <Panel>
          <Empty title="Connect a wallet to see your positions">
            <p>A demo wallet is a Testnet-only key created in this browser. It takes one click and needs nothing installed.</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button variant="spark" onClick={openDemo}>{hasStoredDemo ? "Resume demo wallet" : "Use a demo wallet"}</Button>
              <Link href="/app" className={buttonClass("outline")}>Back to the market</Link>
            </div>
          </Empty>
        </Panel>
      </Screen>
    );
  }

  const p = portfolio.data;
  const all = series.data?.series ?? [];
  if (!p) {
    return (
      <Screen title="Portfolio" lead={LEAD}>
        <Panel className="p-5">
          {portfolio.error ? <Notice tone="alert" title="Your portfolio did not load">{portfolio.error}</Notice> : <Skeleton className="h-56 w-full" />}
        </Panel>
      </Screen>
    );
  }

  const longs = p.positions.filter((x) => x.activeLong > 0);
  const shorts = p.positions.filter((x) => x.shortUnits > 0 || x.claimable.collateral > 0 || x.claimable.proceeds > 0 || x.claimable.yield > 0);
  const unfunded = p.balances.every((b) => b.amount === 0);
  const since = () => elapsed(p, portfolio.at);

  const getFunds = (variant: "glass" | "spark") => (
    <Button variant={variant} busy={pending === "Get test funds"} disabled={!!pending} onClick={faucet}>Get test funds</Button>
  );

  return (
    <Screen title="Portfolio" lead={LEAD}
      aside={
        <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
          <dl className="flex flex-wrap gap-x-10 gap-y-4">
            {p.balances.map((b) => <Stat key={b.token.id} label={b.token.symbol}>{num(b.amount, b.amount >= 1000 ? 2 : 4)}</Stat>)}
          </dl>
          {!unfunded && getFunds("glass")}
        </div>
      }>
      {unfunded && (
        <Notice tone="indigo" title="This wallet is empty" action={getFunds("spark")}>
          The faucet sends 10 tJQQQ and 10,000 tUSDC, plus XLM for fees if the account is new. One drip per token every five minutes.
        </Notice>
      )}

      <Panel>
        <PanelHead title="Options you hold" hint="Exercise pays the strike and delivers the asset from the vault. No oracle is read, so it works at weekends too." />
        {longs.length === 0 ? (
          <Empty title="You hold no options">
            <p>Buy from a series’ book. Options you write and list also sit here until someone buys them.</p>
            <Link href="/app/trade" className={cx(buttonClass("solid"), "group mt-4")}>Buy options {ARROW}</Link>
          </Empty>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="label-caps text-muted">
                  <th scope="col" className={TH}>Series</th>
                  <th scope="col" className={TH}>Live options</th>
                  <th scope="col" className={TH}>Halves in</th>
                  <th scope="col" className={TH}>Strike</th>
                  <th scope="col" className={TH}>Exercise</th>
                </tr>
              </thead>
              <tbody>
                {longs.map((pos) => (
                  <LongRow key={pos.seriesId} pos={pos} s={all.find((x) => x.id === pos.seriesId)} p={p} since={since} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHead title="Options you wrote" hint="As your options decay, the collateral behind the decayed part unlocks. Reclaiming takes one signature and never closes the position." />
        {shorts.length === 0 ? (
          <Empty title="You have not written any options">
            <p>Lock collateral, list options and collect the premium. What decays unlocks back to you here.</p>
            <Link href="/app/trade?side=write" className={cx(buttonClass("solid"), "group mt-4")}>Write and earn {ARROW}</Link>
          </Empty>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="label-caps text-muted">
                  <th scope="col" className={TH}>Series</th>
                  <th scope="col" className={TH}>Still locked</th>
                  <th scope="col" className={TH}>Unlocked for you</th>
                  <th scope="col" className={TH}>Yield</th>
                  <th scope="col" className={TH}>Exercise proceeds</th>
                  <th scope="col" className={TH}><span className="sr-only">Reclaim</span></th>
                </tr>
              </thead>
              <tbody>
                {shorts.map((pos) => <ShortRow key={pos.seriesId} pos={pos} s={all.find((x) => x.id === pos.seriesId)} since={since} />)}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {p.asks.length > 0 && <OpenAsks p={p} since={since} />}

      <Panel>
        <PanelHead title="Activity" hint="Your transactions, read from contract events." />
        {p.events.length === 0 ? (
          <Empty title="No activity yet">Transactions from this wallet appear here a few seconds after they confirm.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {p.events.filter((e) => e.type !== "long_transferred").slice(0, 12).map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3 text-[13px]">
                <span>
                  {describeEvent(e, all)}
                  {e.seriesId !== null && <span className="num ml-2 text-xs text-muted">{all.find((s) => s.id === e.seriesId)?.ticker ?? `#${e.seriesId}`}</span>}
                </span>
                <span className="flex items-baseline gap-4 text-xs text-muted">
                  {ago(Date.now() / 1000 - e.ts)}
                  <ExternalLink href={txUrl(e.txHash)} className="num text-royal">{e.txHash.slice(0, 8)}</ExternalLink>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </Screen>
  );
}

function SeriesCell({ pos }: { pos: Position }) {
  return (
    <th scope="row" className={cx(TD, "font-normal")}>
      <span className="num whitespace-nowrap text-[13px] font-semibold">{pos.ticker}</span>
      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
        #{pos.seriesId}
        {pos.status !== "active" && <StatusBadge status={pos.status} />}
      </span>
    </th>
  );
}

function LongRow({ pos, s, p, since }: { pos: Position; s?: SeriesView; p: Portfolio; since: () => number }) {
  const id = useId();
  const { run, pending } = useTx();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("");
  const dead = pos.status === "settlement_only" && (s?.decayFactor ?? 0) < 1e-6;

  // Sized for the ledger the transaction lands in: the balance keeps decaying until then.
  const max = sizeForExecution(BigInt(pos.raw.activeLong), pos.halfLifeSec);
  const units = toUnits(qty);
  const strike = s ? BigInt(s.raw.strike) : 0n;
  const pays = s && units ? (s.isCall ? (units * strike) / UNIT : units) : 0n;
  const payToken = s ? (s.isCall ? s.quote : s.base) : undefined;
  const gets = s && units ? toNumber(s.isCall ? units : (units * strike) / UNIT) * s.collateralFactor : 0;
  const balance = p.balances.find((b) => b.token.id === payToken?.id)?.amount ?? 0;

  let error: string | null = null;
  if (qty !== "" && !units) error = "Enter a quantity such as 0.5.";
  else if (units && units > max) error = `At most ${trim(toNumber(max), 5)} will still be alive when this lands.`;
  else if (units && toNumber(pays) > balance) error = `Exercising costs ${num(toNumber(pays))} ${payToken?.symbol}; you hold ${num(balance)}.`;

  const submit = async () => {
    if (!units || error || !s) return;
    const ok = await run(`Exercise ${trim(toNumber(units), 4)} options`, (signer) => actions.exercise(signer, s.id, units));
    if (ok) { setQty(""); setOpen(false); }
  };

  return (
    <>
      <tr className="border-t border-line">
        <SeriesCell pos={pos} />
        <td className={TD}>{dead ? <span className="num text-muted">0.0000000</span> : <LiveNum dp={7} value={() => pos.activeLong * decayMultiplier(since(), pos.halfLifeSec)} />}</td>
        <td className={cx(TD, "num text-muted")}>{s && !dead ? duration(pos.halfLifeSec - (s.seriesAgeSec % pos.halfLifeSec)) : "—"}</td>
        <td className={cx(TD, "num")}>{s ? `${num(s.strike, 2)} ${s.quote.symbol}` : "—"}</td>
        <td className={TD}>
          <Button variant={open ? "ghost" : "solid"} size="sm" aria-expanded={open} disabled={dead || !s} onClick={() => { setOpen(!open); if (!open) setQty(toNumber(max).toFixed(7).replace(/\.?0+$/, "")); }}>
            {open ? "Close" : dead ? "Fully decayed" : "Exercise"}
          </Button>
        </td>
      </tr>
      {open && s && (
        <tr className="border-t border-line bg-mist">
          <td colSpan={5} className="px-5 py-4">
            <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-wrap items-end gap-x-6 gap-y-4">
              <Field id={`${id}-qty`} className="w-full max-w-[280px]" label="Options to exercise" unit="options" value={qty} onChange={setQty} error={error}
                onMax={() => setQty(toNumber(max).toFixed(7).replace(/\.?0+$/, ""))} />
              <dl className="flex gap-8 pb-1 text-sm">
                <div>
                  <dt className="text-xs text-muted">You pay</dt>
                  <dd className="num mt-1 font-medium">{num(toNumber(pays), 2)} {payToken?.symbol}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">You receive</dt>
                  <dd className="num mt-1 font-medium">{trim(gets, 7)} {s.collateral.symbol}</dd>
                </div>
              </dl>
              <Button type="submit" variant="spark" busy={!!pending && pending.startsWith("Exercise")} disabled={!!pending || !units || !!error}>Exercise physically</Button>
            </form>
            {s.collateralFactor < 1 && (
              <p className="mt-3 text-xs text-[#be123c]">After the issuer clawback this series pays {num(s.collateralFactor, 2)} of each claim, and the strike is charged on what you receive.</p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function ShortRow({ pos, s, since }: { pos: Position; s?: SeriesView; since: () => number }) {
  const { run, pending } = useTx();
  const label = `Reclaim from ${pos.ticker}`;
  const decay = () => decayMultiplier(since(), pos.halfLifeSec);
  const proceedsToken = s ? (s.isCall ? s.quote.symbol : s.base.symbol) : "";
  return (
    <tr className="border-t border-line">
      <SeriesCell pos={pos} />
      <td className={TD}><LiveNum dp={7} value={() => pos.lockedCollateral * decay()} /></td>
      <td className={TD}>
        <LiveNum dp={7} className="font-medium" value={() => pos.claimable.collateral + pos.lockedCollateral * (1 - decay())} suffix={` ${s?.collateral.symbol ?? ""}`} />
      </td>
      <td className={cx(TD, "num")}>{pos.claimable.yield > 0 ? trim(pos.claimable.yield, 7) : <span className="text-muted">0</span>}</td>
      <td className={cx(TD, "num")}>{pos.claimable.proceeds > 0 ? `${num(pos.claimable.proceeds, 2)} ${proceedsToken}` : <span className="text-muted">0</span>}</td>
      <td className={TD}>
        <Button variant="spark" size="sm" busy={pending === label} disabled={!!pending} onClick={() => run(label, (signer) => actions.reclaim(signer, pos.seriesId))}>
          Reclaim
        </Button>
      </td>
    </tr>
  );
}

function OpenAsks({ p, since }: { p: Portfolio; since: () => number }) {
  const { run, pending } = useTx();
  return (
    <Panel>
      <PanelHead title="Your open asks" hint="Listed options stay in your wallet until they are bought. Cancelling needs one signature." />
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead>
            <tr className="label-caps text-muted">
              <th scope="col" className={TH}>Series</th>
              <th scope="col" className={TH}>Ask price</th>
              <th scope="col" className={TH}>Options left</th>
              <th scope="col" className={TH}>Ask valid for</th>
              <th scope="col" className={TH}><span className="sr-only">Cancel</span></th>
            </tr>
          </thead>
          <tbody>
            {p.asks.map((a) => (
              <tr key={a.orderId} className="border-t border-line">
                <th scope="row" className={cx(TD, "font-normal")}>
                  <span className="num whitespace-nowrap text-[13px] font-semibold">{a.ticker}</span>
                  <span className="mt-0.5 block text-xs text-muted">#{a.seriesId}</span>
                </th>
                <td className={cx(TD, "num")}>{trim(a.price, 4)}</td>
                <td className={TD}><LiveNum dp={4} value={() => a.qty * decayMultiplier(since(), a.halfLifeSec)} /></td>
                <td className={cx(TD, "num text-muted")}>{tickTime(Math.max(0, a.expiryTs - p.asOf))}</td>
                <td className={TD}>
                  <Button variant="outline" size="sm" busy={pending === `Cancel ask #${a.orderId}`} disabled={!!pending}
                    onClick={() => run(`Cancel ask #${a.orderId}`, (signer) => actions.cancelAsk(signer, BigInt(a.orderId)))}>
                    Cancel
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
