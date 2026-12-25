"use client";
// Screen 3: Portfolio & Reclaim.
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { ShareBar, tickTime } from "@/components/charts";
import { Button, buttonClass, cx, Empty, ExternalLink, Field, Icon, Notice, Panel, PanelHead, Skeleton, Stage, type STAGES, Stat, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, useTx, useWallet } from "@/lib/client";
import { decayMultiplier, sizeForExecution } from "@/lib/decay-math";
import { txUrl } from "@/lib/deployment";
import { describeEvent } from "@/lib/events";
import { ago, duration, num, optionCount, seriesName, toInput, toNumber, toUnits, trim, UNIT } from "@/lib/format";
import { actions } from "@/lib/stellar";
import type { Position, SeriesView } from "@/lib/types";

import { Screen, StartButton, useFaucet, useTerminal, type Portfolio } from "../terminal";

const LEAD = "What you hold, what you wrote, and what is yours to take back right now.";
const ARROW = <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />;

const TH = "whitespace-nowrap px-2 sm:px-3 py-3 text-right font-semibold first:pl-5 first:text-left last:pr-5 sm:first:pl-5 sm:last:pr-5";
const TD = "px-2 sm:px-3 py-3.5 text-right first:pl-5 first:text-left last:pr-5 sm:first:pl-5 sm:last:pr-5";
/** Columns a phone does without: the row's own second line carries them there. */
const WIDE = "max-sm:hidden";

const PREVIEW: { stage: keyof typeof STAGES; title: string; body: string }[] = [
  { stage: "sell", title: "Options you wrote", body: "The price a buyer pays is yours at once. Your collateral follows as the option decays." },
  { stage: "halve", title: "What has unlocked", body: "It grows by the second. One click takes it back, and the rest keeps unlocking." },
  { stage: "release", title: "Options you hold", body: "Pay the strike and take the asset out of the vault, on any day you like." },
];

export default function PortfolioPage() {
  const { wallet, ready } = useWallet();
  const { portfolio, series } = useTerminal();
  const { pending } = useTx();
  const faucet = useFaucet();

  if (ready && !wallet) {
    return (
      // The strip would offer the same first step as the panel, so here only the panel does.
      <Screen title="Portfolio" lead={LEAD} guide={false}>
        <section className="on-indigo bg-panel-lit grid flex-1 text-white lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="flex flex-col items-start justify-between gap-12 p-5 sm:p-8 lg:p-10">
            <h2 className="text-[clamp(2rem,3.9vw,3.75rem)] leading-[1.04] tracking-[-0.035em]">Nothing here yet.<br />One click starts it.</h2>
            <div>
              <p className="mb-6 max-w-[46ch] text-pretty text-[15px] leading-relaxed text-ice">
                A demo wallet is created in this browser and filled with test tokens. Nothing to install. If you have a Stellar wallet, connect it at the top right instead.
              </p>
              <StartButton />
            </div>
          </div>
          <dl className="flex flex-col px-5 pb-5 sm:px-8 lg:py-6 lg:pl-0 lg:pr-10">
            {PREVIEW.map((x) => (
              <div key={x.title} className="flex flex-1 items-center gap-6 border-t border-dotted border-white/30 py-7 lg:gap-8 lg:first:border-t-0">
                <Stage name={x.stage} className="size-16 lg:size-20" />
                <div>
                  <dt className="text-xl leading-tight tracking-[-0.02em]">{x.title}</dt>
                  <dd className="mt-2 max-w-[44ch] text-pretty text-sm leading-relaxed text-ice">{x.body}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>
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
  const find = (id: number) => all.find((x) => x.id === id);

  const getFunds = (variant: "glass" | "spark") => (
    <Button variant={variant} busy={pending === "Get test funds"} disabled={!!pending} onClick={faucet}>{variant === "glass" ? "Get more" : "Get test funds"}</Button>
  );

  return (
    <Screen title="Portfolio" lead={LEAD}
      aside={
        // On a phone the balances and the button share one grid of two columns.
        <div className="flex flex-wrap items-end gap-x-10 gap-y-4 max-sm:grid max-sm:grid-cols-2 max-sm:justify-items-start max-sm:gap-x-4">
          <dl className="flex flex-wrap gap-x-10 gap-y-4 max-sm:contents">
            {/* The faucet does not give tSAFO, so an empty balance of it is only noise. */}
            {p.balances.filter((b) => b.amount > 0 || b.token.symbol !== "tSAFO").map((b) => (
              <Stat key={b.token.id} label={<span className="normal-case tracking-normal">{b.token.symbol}</span>}>{num(b.amount, b.amount >= 1000 ? 2 : 4)}</Stat>
            ))}
          </dl>
          {!unfunded && getFunds("glass")}
        </div>
      }>
      {unfunded && (
        <Notice tone="indigo" title="This wallet is empty" action={getFunds("spark")}>
          The faucet sends 10 tJQQQ and 10,000 tUSDC, plus XLM for fees if the account is new. One drip per token every five minutes.
        </Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel>
            <PanelHead title="Options you wrote" hint="Take back what has unlocked whenever you like. The rest keeps unlocking." />
            {shorts.length === 0 ? (
              <Empty title="You have not written any options">
                <p>Lock collateral, sell the option on it and keep the price. What decays unlocks back to you here.</p>
                <Link href="/app/trade?side=write" className={cx(buttonClass("solid"), "group mt-4")}>Write and earn {ARROW}</Link>
              </Empty>
            ) : (
              <ul className="divide-y divide-line">
                {shorts.map((pos) => <ShortRow key={pos.seriesId} pos={pos} s={find(pos.seriesId)} since={since} />)}
              </ul>
            )}
          </Panel>

          <Panel>
            <PanelHead title="Options you hold" hint="Exercising pays the strike and delivers the asset from the vault, weekends included." />
            {longs.length === 0 ? (
              <Empty title="You hold no options">
                <p>Buy one from another writer. Options you write also sit here until someone buys them.</p>
                <Link href="/app/trade" className={cx(buttonClass("solid"), "group mt-4")}>Buy an option {ARROW}</Link>
              </Empty>
            ) : (
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="label-caps text-muted">
                    <th scope="col" className={TH}>Option</th>
                    <th scope="col" className={TH}>You hold</th>
                    <th scope="col" className={cx(TH, WIDE)}>Halves in</th>
                    <th scope="col" className={cx(TH, WIDE)}>Strike</th>
                    <th scope="col" className={TH}><span className="sr-only">Exercise</span></th>
                  </tr>
                </thead>
                <tbody>
                  {longs.map((pos) => <LongRow key={pos.seriesId} pos={pos} s={find(pos.seriesId)} p={p} since={since} />)}
                </tbody>
              </table>
            )}
          </Panel>

          {p.asks.length > 0 && <OpenAsks p={p} all={all} since={since} />}
        </div>

        <Panel>
          <PanelHead title="Activity" hint="Your transactions, read from contract events." />
          {p.events.length === 0 ? (
            <Empty title="No activity yet">Transactions from this wallet appear here a few seconds after they confirm.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {p.events.filter((e) => e.type !== "long_transferred").slice(0, 12).map((e) => {
                const s = all.find((x) => x.id === e.seriesId);
                return (
                  <li key={e.id} className="px-5 py-3 text-[13px] leading-snug">
                    <p className="text-pretty">{describeEvent(e, all)}</p>
                    <p className="mt-1.5 flex items-baseline justify-between gap-4 text-xs text-muted">
                      <span>{s ? seriesName(s) : e.seriesId !== null && `#${e.seriesId}`}, {ago(Date.now() / 1000 - e.ts)}</span>
                      <ExternalLink href={txUrl(e.txHash)} className="num text-royal">{e.txHash.slice(0, 8)}</ExternalLink>
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </Screen>
  );
}

/** The option's name over its ticker. */
function OptionName({ seriesId, ticker, s, children }: { seriesId: number; ticker: string; s?: SeriesView; children?: ReactNode }) {
  return (
    <>
      <span className="text-[15px] font-semibold leading-tight">{s ? seriesName(s) : ticker}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span className="num min-[390px]:whitespace-nowrap">{ticker} #{seriesId}</span>
        {children}
      </span>
    </>
  );
}

function LongRow({ pos, s, p, since }: { pos: Position; s?: SeriesView; p: Portfolio; since: () => number }) {
  const id = useId();
  const { run, pending } = useTx();
  const [open, setOpen] = useState(false);
  // Untouched, the field follows the most that will still be alive: a figure would be out of date within seconds.
  const [typed, setTyped] = useState<string | null>(null);
  const dead = pos.status === "settlement_only" && (s?.decayFactor ?? 0) < 1e-6;

  // Sized for the ledger the transaction lands in: the balance keeps decaying until then.
  const max = sizeForExecution(BigInt(pos.raw.activeLong), pos.halfLifeSec);
  const qty = typed ?? toInput(toNumber(max));
  const units = toUnits(qty);
  const strike = s ? BigInt(s.raw.strike) : 0n;
  // After a clawback both sides shrink: the strike is charged on what the vault still hands over.
  const pays = s && units ? toNumber(s.isCall ? (units * strike) / UNIT : units) * s.collateralFactor : 0;
  const payToken = s ? (s.isCall ? s.quote : s.base) : undefined;
  const gets = s && units ? toNumber(s.isCall ? units : (units * strike) / UNIT) * s.collateralFactor : 0;
  const balance = p.balances.find((b) => b.token.id === payToken?.id)?.spendable ?? 0;

  let error: string | null = null;
  if (qty !== "" && !units) error = "Enter a quantity such as 0.5.";
  else if (units && units > max) error = `At most ${trim(toNumber(max), 5)} will still be alive when this lands.`;
  else if (units && pays > balance) error = `Exercising costs ${num(pays)} ${payToken?.symbol}; you can spend ${num(balance)}.`;

  const submit = async () => {
    if (!units || error || !s) return;
    const ok = await run(`Exercise ${optionCount(trim(toNumber(units), 4))}`, (signer) => actions.exercise(signer, s.id, units));
    if (ok) setOpen(false);
  };

  return (
    <>
      <tr className="border-t border-line">
        <th scope="row" className={cx(TD, "font-normal")}>
          <OptionName seriesId={pos.seriesId} ticker={pos.ticker} s={s}>{pos.status !== "active" && <StatusBadge status={pos.status} />}</OptionName>
        </th>
        <td className={TD}>{dead ? <span className="num text-muted">0.00000</span> : <LiveNum dp={5} value={() => pos.activeLong * decayMultiplier(since(), pos.halfLifeSec)} />}</td>
        <td className={cx(TD, WIDE, "num text-muted")}>{s && !dead ? duration(pos.halfLifeSec - (s.seriesAgeSec % pos.halfLifeSec)) : "—"}</td>
        <td className={cx(TD, WIDE, "num")}>{s ? `${num(s.strike, 2)} ${s.quote.symbol}` : "—"}</td>
        <td className={TD}>
          <Button variant={open ? "outline" : "solid"} size="sm" aria-expanded={open} disabled={dead || !s} onClick={() => { setOpen(!open); setTyped(null); }}>
            {open ? "Close" : dead ? "Fully decayed" : "Exercise"}
          </Button>
        </td>
      </tr>
      {open && s && (
        <tr className="border-t border-line bg-mist">
          <td colSpan={5} className="px-5 py-4">
            <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-wrap gap-x-6 gap-y-4">
              <Field id={`${id}-qty`} className="w-full sm:max-w-[280px]" label="Options to exercise" unit="options" value={qty} onChange={setTyped} error={error}
                onMax={() => setTyped(null)} />
              <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm sm:order-last sm:w-full">
                <div>
                  <dt className="text-xs text-muted">You pay</dt>
                  <dd className="num mt-1 font-medium">{num(pays, 2)} {payToken?.symbol}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">You receive</dt>
                  <dd className="num mt-1 font-medium">{trim(gets, 7)} {s.collateral.symbol}</dd>
                </div>
              </dl>
              <Button type="submit" variant="spark" className="h-11 max-sm:w-full sm:mt-[24.56px]" busy={!!pending && pending.startsWith("Exercise")} disabled={!!pending || !units || !!error}>{units && !error ? `Pay ${num(pays, 2)} ${payToken?.symbol} and exercise` : "Exercise"}</Button>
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

/** One written position: how much of its collateral has come back, and the one thing to do about it. */
function ShortRow({ pos, s, since }: { pos: Position; s?: SeriesView; since: () => number }) {
  const { run, pending } = useTx();
  const label = `Reclaim from ${pos.ticker}`;
  const decay = () => decayMultiplier(since(), pos.halfLifeSec);
  const total = pos.lockedCollateral + pos.claimable.collateral;
  const unit = s?.collateral.symbol ?? "";
  const proceedsToken = s ? (s.isCall ? s.quote.symbol : s.base.symbol) : "";
  const extras = [
    pos.claimable.proceeds > 0 && `${num(pos.claimable.proceeds, 2)} ${proceedsToken} from buyers who exercised`,
    pos.claimable.yield > 0 && `${trim(pos.claimable.yield, 7)} ${unit} of yield`,
  ].filter(Boolean);
  return (
    <li className="grid items-center gap-x-10 gap-y-4 px-5 py-4 md:grid-cols-[13rem_minmax(0,1fr)_auto]">
      <div>
        <OptionName seriesId={pos.seriesId} ticker={pos.ticker} s={s}>{pos.status !== "active" && <StatusBadge status={pos.status} />}</OptionName>
      </div>
      <div className="min-w-0">
        <ShareBar live={() => (total > 0 ? (pos.lockedCollateral * decay()) / total : 0)} />
        <dl className="mt-3 flex justify-between gap-6 text-sm">
          <div>
            <dt className="text-xs text-muted">Still locked</dt>
            <dd className="mt-1"><LiveNum dp={5} value={() => pos.lockedCollateral * decay()} /></dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-muted">Yours to take back</dt>
            <dd className="mt-1"><LiveNum dp={5} className="font-medium" value={() => pos.claimable.collateral + pos.lockedCollateral * (1 - decay())} suffix={` ${unit}`} /></dd>
          </div>
        </dl>
        {extras.length > 0 && <p className="mt-2.5 text-[13px] leading-snug">Plus {extras.join(" and ")}.</p>}
      </div>
      <Button variant="spark" className="max-md:w-full" busy={pending === label} disabled={!!pending} onClick={() => run(label, (signer) => actions.reclaim(signer, pos.seriesId))}>
        Reclaim
      </Button>
    </li>
  );
}

function OpenAsks({ p, all, since }: { p: Portfolio; all: SeriesView[]; since: () => number }) {
  const { run, pending } = useTx();
  return (
    <Panel>
      <PanelHead title="What you have for sale" hint="A listed option stays in your wallet until someone buys it." />
      <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="label-caps text-muted">
              <th scope="col" className={TH}>Option</th>
              <th scope="col" className={TH}>Price<span className={WIDE}> each</span></th>
              <th scope="col" className={cx(TH, WIDE)}>Options left</th>
              <th scope="col" className={cx(TH, WIDE)}>For sale for</th>
              <th scope="col" className={TH}><span className="sr-only">Cancel</span></th>
            </tr>
          </thead>
          <tbody>
            {p.asks.map((a) => (
              <tr key={a.orderId} className="border-t border-line">
                <th scope="row" className={cx(TD, "font-normal")}>
                  <OptionName seriesId={a.seriesId} ticker={a.ticker} s={all.find((x) => x.id === a.seriesId)} />
                </th>
                <td className={cx(TD, "num")}>{trim(a.price, 4)}</td>
                <td className={cx(TD, WIDE)}><LiveNum dp={4} value={() => a.qty * decayMultiplier(since(), a.halfLifeSec)} /></td>
                <td className={cx(TD, WIDE, "num text-muted")}>{tickTime(Math.max(0, a.expiryTs - p.asOf))}</td>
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
    </Panel>
  );
}
