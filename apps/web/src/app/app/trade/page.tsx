"use client";
// Screen 2: Trade & Write.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useId, useRef, useState, type ReactNode } from "react";

import { CHART, Halvings, Legend, PayoffChart, tickTime } from "@/components/charts";
import { Button, cx, Empty, Field, Notice, Panel, PanelHead, Row, Skeleton, Stat } from "@/components/ui";
import { elapsed, LiveNum, useApi, useTx, useWallet, type Loaded } from "@/lib/client";
import { decayMultiplier, halfLifeWords, sizeForExecution } from "@/lib/decay-math";
import { duration, num, optionCount, seriesName, shortAddress, toInput, toNumber, toUnits, trim, UNIT } from "@/lib/format";
import { actions } from "@/lib/stellar";
import type { AskRow, OrderbookView, SeriesView } from "@/lib/types";

import { Screen, StartButton, useFaucet, useTerminal } from "../terminal";

/** Orders below this are rejected by the book contract (1 quote token). */
const MIN_NOTIONAL = UNIT;

/** What will still be on offer when a transaction lands, and whether that clears the book's minimum order. */
const onOffer = (a: AskRow, s: SeriesView) => sizeForExecution(BigInt(a.raw.qty), s.halfLifeSec);
const fillable = (a: AskRow, s: SeriesView) => (onOffer(a, s) * BigInt(a.raw.price)) / UNIT >= MIN_NOTIONAL;

const LEAD = "Buy an option for a one-time price, or lock collateral and sell one. You see what happens next before you sign anything.";
/** The ticket, and beside it what follows from it, with the offers underneath. */
const COLUMNS = "grid grid-cols-1 items-start gap-5 lg:grid-cols-[23.5rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[26rem_minmax(0,1fr)]";
/** It stays in view while the offers are read, since picking one changes it. */
const TICKET = "lg:sticky lg:top-[4.75rem] lg:row-span-2";
const BOOK = "lg:col-start-2";

/** The screen's own shape while the first read is in flight: ticket, consequences, book. */
const LOADING = (
  <Screen title="Trade" lead={LEAD}>
    <div className={COLUMNS} aria-busy="true" aria-label="Loading the market">
      <Panel className={cx(TICKET, "p-5")}><Skeleton className="h-96 w-full" /></Panel>
      <div className="border border-orbit bg-night p-5"><Skeleton className="h-96 w-full opacity-10" /></div>
      <Panel className={cx(BOOK, "p-5")}><Skeleton className="h-44 w-full" /></Panel>
    </div>
  </Screen>
);

const SIDES = {
  buy: { title: "Buy", line: "Pay once. That is the most you can lose." },
  write: { title: "Write and earn", line: "Lock collateral, sell the option, keep the price." },
};
type Side = keyof typeof SIDES;

export default function TradePage() {
  return (
    <Suspense fallback={LOADING}>
      <Trade />
    </Suspense>
  );
}

function Trade() {
  const router = useRouter();
  const params = useSearchParams();
  const wanted = Number(params.get("series"));
  const { series } = useTerminal();
  const all = series.data?.series;
  // Without a link to one option, open on one that has a seller, and stay on it while the reads refresh.
  const opened = useRef<number | undefined>(undefined);
  const open = all?.filter((x) => x.status === "active" && !x.retired) ?? [];
  if (!open.some((x) => x.id === opened.current)) {
    opened.current = (open.find((x) => x.demo && x.askCount > 0) ?? open.find((x) => x.askCount > 0) ?? open.find((x) => x.demo) ?? open[0])?.id;
  }
  const s = all?.find((x) => x.id === wanted) ?? all?.find((x) => x.id === opened.current);
  const book = useApi<OrderbookView>(s ? `/api/v1/series/${s.id}/orderbook` : null, 4_000);
  const [tab, setTab] = useState<Side>(params.get("side") === "write" ? "write" : "buy");
  const [pick, setPick] = useState<{ series: number; order: string } | null>(null);
  const { wallet } = useWallet();

  if (!s || !all) return LOADING;
  const paused = s.status === "clawback_paused";
  // Opens on the cheapest offer and stays on it. When it is gone the ticket says so: the next one may cost more.
  const offers = book.data?.asks.filter((a) => a.seller !== wallet?.address && fillable(a, s)) ?? [];
  const askId = pick?.series === s.id ? pick.order : null;
  const onPick = (order: string) => setPick({ series: s.id, order });
  const own = book.data?.asks.some((a) => a.orderId === askId && a.seller === wallet?.address);
  if (offers[0] && (askId === null || own)) onPick(offers[0].orderId);

  /** The ticket's frame: which side, which option, then the side's own form. */
  const ticket = (form: ReactNode) => (
    <Panel className={TICKET}>
      <div role="tablist" aria-label="What do you want to do?" className="grid grid-cols-2 gap-px border-b border-line bg-line">
        {(["buy", "write"] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} onClick={() => setTab(t)}
            className={cx("flex flex-col gap-1.5 px-5 py-4 text-left transition-colors duration-150", tab === t ? "on-indigo bg-night text-white" : "bg-white hover:bg-mist")}>
            <span className="flex items-center gap-2.5 text-[15px] font-semibold">
              <span aria-hidden="true" className={cx("size-[5px] shrink-0", tab === t ? "bg-coral" : "bg-line")} />
              {SIDES[t].title}
            </span>
            <span className={cx("text-xs leading-snug", tab === t ? "text-ice" : "text-muted")}>{SIDES[t].line}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="flex flex-col gap-4 p-5">
        <div>
          <label htmlFor="series" className="mb-1.5 block text-[13px] font-medium">Option, and how often it halves</label>
          <select id="series" value={s.id} onChange={(e) => router.replace(`/app/trade?series=${e.target.value}${tab === "write" ? "&side=write" : ""}`, { scroll: false })}
            className="h-11 w-full rounded-sm border border-line bg-white px-3 text-sm font-semibold transition-colors duration-150 hover:border-peri">
            {([["For sale now", true], ["Nothing for sale yet", false]] as const).map(([label, sold]) => {
              const group = all.filter((x) => (!x.retired || x.id === s.id) && x.askCount > 0 === sold);
              return group.length > 0 && (
                <optgroup key={label} label={label}>
                  {group.map((x) => <option key={x.id} value={x.id}>{seriesName(x)}, {halfLifeWords(x.halfLifeSec)} (#{x.id})</option>)}
                </optgroup>
              );
            })}
          </select>
        </div>
        {form}
      </div>
    </Panel>
  );

  return (
    <Screen title="Trade" lead={LEAD}
      aside={
        <dl className="flex flex-wrap gap-x-8 gap-y-4 max-sm:hidden 2xl:gap-x-10">
          <Stat label="Strike">{num(s.strike, s.strike < 10 ? 4 : 2)} {s.quote.symbol}</Stat>
          <Stat label="Halves every">{tickTime(s.halfLifeSec)}</Stat>
          <Stat label="Still live">
            <LiveNum dp={2} suffix="%" movingClass="text-haze" value={() => s.decayFactor * decayMultiplier(elapsed(s, series.at), s.halfLifeSec) * 100} />
          </Stat>
          {s.refPrice !== null && <Stat label="Reference price, advisory">{num(s.refPrice, s.refPrice < 10 ? 4 : 2)}</Stat>}
        </dl>
      }>
      {paused && (
        <Notice tone="alert" title="This option is paused after an issuer clawback">
          It cannot be written or traded. Holders can still exercise and writers can still reclaim, at {num(s.collateralFactor, 2)} of each claim. The Audit screen shows what happened.
        </Notice>
      )}
      {s.status === "settlement_only" && (
        <Notice tone="indigo" title="This option has decayed to almost nothing">
          No new ones can be written here. Existing positions can still be exercised and reclaimed.
        </Notice>
      )}

      <div className={COLUMNS}>
        {tab === "buy"
          ? <BuyTicket key={s.id} s={s} offers={book.data && offers} askId={askId} disabled={paused} frame={ticket} onPick={onPick} onWrite={() => setTab("write")} />
          : <WriteTicket key={s.id} s={s} disabled={s.status !== "active"} frame={ticket} />}
        <OrderBook s={s} book={book} askId={askId} buying={tab === "buy"} onPick={onPick} />
      </div>
    </Screen>
  );
}

// --- Order book -------------------------------------------------------------------

function OrderBook({ s, book, askId, buying, onPick }: { s: SeriesView; book: Loaded<OrderbookView>; askId: string | null; buying: boolean; onPick: (id: string) => void }) {
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const asks = book.data?.asks;
  const now = book.data ? book.data.asOf : 0;

  return (
    <Panel className={BOOK}>
      <PanelHead title="Options for sale" hint={buying ? "Cheapest first. Pick a row to buy from that seller." : "What other writers ask for the same option."} />
      {book.error && !asks && <Empty title="The offers did not load">{book.error}</Empty>}
      {!asks && !book.error && <div className="p-5"><Skeleton className="h-40 w-full" /></div>}
      {asks?.length === 0 && <Empty title="Nothing for sale yet">Offers appear here when a writer lists an option. “Write and earn” lists the first one.</Empty>}
      {asks && asks.length > 0 && (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="label-caps text-muted">
              {buying && <th scope="col" className="py-3 pl-5 pr-1 text-left"><span className="sr-only">Pick</span></th>}
              <th scope="col" className={cx("py-3 pr-2 text-left font-semibold", buying ? "pl-2" : "pl-5")}>Price each</th>
              <th scope="col" className="px-2 py-3 text-right font-semibold">Options</th>
              <th scope="col" className="py-3 pl-2 pr-5 text-right font-semibold">All of it</th>
            </tr>
          </thead>
          <tbody>
            {asks.map((a) => {
              const mine = a.seller === wallet?.address;
              const open = buying && !mine && fillable(a, s);
              const picked = open && askId === a.orderId;
              const live = () => a.qty * decayMultiplier(elapsed(book.data!, book.at), s.halfLifeSec);
              return (
                <tr key={a.orderId} onClick={open ? () => onPick(a.orderId) : undefined}
                  className={cx("border-t border-line align-top transition-colors duration-150", open && "cursor-pointer hover:bg-mist", picked && "bg-[#eef0ff]")}>
                  {buying && (
                    <td className="w-9 py-3 pl-5 pr-1">
                      {open && <input type="radio" name="ask" checked={picked} onChange={() => onPick(a.orderId)} aria-label={`Buy at ${trim(a.price, 4)} ${s.quote.symbol} each`} className="mt-0.5 size-4 accent-royal" />}
                    </td>
                  )}
                  <td className={cx("py-3 pr-2", buying ? "pl-2" : "pl-5")}>
                    <span className="num font-medium">{trim(a.price, 4)}</span>
                    <span className="mt-1 block text-xs text-muted">{mine ? "Your listing" : buying && !open ? "Too little left" : <span className="num">{shortAddress(a.seller)}</span>}</span>
                  </td>
                  <td className="px-2 py-3 text-right">
                    <LiveNum dp={3} value={live} />
                    <span className="mt-1 block whitespace-nowrap text-xs text-muted">{duration(a.expiryTs - now).split(" ")[0]} left</span>
                  </td>
                  <td className="py-3 pl-2 pr-5 text-right">
                    {mine ? (
                      <Button variant="outline" size="sm" busy={pending === `Cancel ask #${a.orderId}`} disabled={!!pending}
                        onClick={() => run(`Cancel ask #${a.orderId}`, (signer) => actions.cancelAsk(signer, BigInt(a.orderId)))}>
                        Cancel
                      </Button>
                    ) : <><LiveNum dp={2} value={() => live() * a.price} /><span className="mt-1 block text-xs text-muted">{s.quote.symbol}</span></>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

// --- What happens next ------------------------------------------------------------

const PART = "flex min-w-0 flex-col border-t border-dotted border-white/25 px-5 py-5";

/** Beside the ticket: the consequences of the ticket beside it, in its own numbers. */
function Next({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby="next-title" className="on-indigo min-w-0 border border-orbit bg-night text-white">
      <header className="px-5 pb-5 pt-5">
        <h2 id="next-title" className="text-[clamp(1.5rem,2.1vw,1.875rem)] leading-[1.1] tracking-[-0.025em]">{title}</h2>
        <p className="mt-2 max-w-[60ch] text-pretty text-sm leading-relaxed text-ice">{lead}</p>
      </header>
      <div className="grid xl:grid-cols-2 xl:divide-x xl:divide-dotted xl:divide-white/25">{children}</div>
    </section>
  );
}

const SHARES = <Legend items={[{ color: CHART.live, label: "Still live" }, { color: CHART.unlocked, label: "Unlocked to the writer" }]} />;

function BuyNext({ s, units, price }: { s: SeriesView; units: bigint; price: number | null }) {
  const dp = s.strike < 10 ? 4 : 2;
  const side = s.isCall ? 1 : -1;
  // Where exercising pays the price back: now, and once the claim has halved.
  const breakEven = (halvings: number) => s.strike + side * (price ?? 0) * 2 ** halvings;
  const later = breakEven(1);
  const amount = toNumber(units);
  return (
    <Next title={`If you buy ${optionCount(trim(amount, 4))}`}
      lead={<>You can {s.isCall ? "buy" : "sell"} {trim(amount, 4)} {s.base.symbol} for {trim(s.strike, 4)} {s.quote.symbol}{amount === 1 ? "" : " each"}, any day. There is no deadline, but waiting costs you: half is gone every {halfLifeWords(s.halfLifeSec)}.</>}>
      <div className={PART}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h3 className="text-sm font-semibold">What you still hold if you wait</h3>
          {SHARES}
        </div>
        <Halvings amount={amount} unit="options" halfLifeSec={s.halfLifeSec} side="live" />
      </div>
      <div className={PART}>
        <h3 className="text-sm font-semibold">What you make when you exercise</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-haze">
          {s.quote.symbol} per option, by the price of {s.base.symbol}{price === null ? ". Nothing is for sale, so no price is taken off." : `, less the ${num(price, dp)} paid.`}
        </p>
        <div className="mt-3">
          <Legend items={[
            { color: CHART.live, label: "Exercised now" },
            { color: CHART.live, label: "One halving later", dashed: true },
            ...(s.refPrice === null ? [] : [{ color: CHART.strong, label: "Reference price, advisory", dashed: true }]),
          ]} />
        </div>
        <div className="mt-3">
          <PayoffChart strike={s.strike} premium={price} isCall={s.isCall} refPrice={s.refPrice} base={s.base.symbol} quote={s.quote.symbol} height={180} />
        </div>
        {price !== null && (
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4">
            <Stat label="Break-even now">{num(breakEven(0), dp)}</Stat>
            <Stat label="After one halving">{later > 0 ? num(later, dp) : "Out of reach"}</Stat>
          </dl>
        )}
      </div>
    </Next>
  );
}

function WriteNext({ s, collateral, proceeds, ttl }: { s: SeriesView; collateral: bigint; proceeds: bigint; ttl: string }) {
  const amount = toNumber(collateral);
  const paid = proceeds > 0n ? `${num(toNumber(proceeds), 2)} ${s.quote.symbol}` : "the price";
  const outcomes = [
    { when: "Nobody buys it", then: `The listing closes after ${ttl}. Your ${s.collateral.symbol} still unlocks back to you as the option decays.` },
    { when: "It sells and is never exercised", then: `You keep ${paid}, and all of your ${s.collateral.symbol} unlocks back to you.` },
    {
      when: "It sells and the buyer exercises",
      then: `You keep ${paid}, and the strike comes in for what the vault hands over: ${s.isCall ? `${trim(s.strike, 4)} ${s.quote.symbol} per ${s.base.symbol}` : `1 ${s.base.symbol} per ${trim(s.strike, 4)} ${s.quote.symbol}`}, less a 0.05% fee. All writers of this option share exercises pro rata.`,
    },
  ];
  return (
    <Next title={`If you lock ${trim(amount, 4)} ${s.collateral.symbol}`}
      lead="The option you sell shrinks on its clock, and the collateral behind the part that is gone unlocks to you. You can take it back whenever you like. Nothing is borrowed, so nothing can be liquidated.">
      <div className={PART}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h3 className="text-sm font-semibold">What has come back to you</h3>
          {SHARES}
        </div>
        <Halvings amount={amount} unit={s.collateral.symbol} halfLifeSec={s.halfLifeSec} side="unlocked" />
      </div>
      <div className={PART}>
        <h3 className="text-sm font-semibold">Three ways it can go</h3>
        <dl className="mt-3 divide-y divide-dotted divide-white/25">
          {outcomes.map((o) => (
            <div key={o.when} className="grid gap-x-6 gap-y-1 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_1fr] xl:grid-cols-1 2xl:grid-cols-[11rem_1fr]">
              <dt className="text-[13px] font-semibold">{o.when}</dt>
              <dd className="text-pretty text-[13px] leading-relaxed text-ice">{o.then}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Next>
  );
}

// --- Tickets ----------------------------------------------------------------------

/** What the wallet can spend of a token. */
function useBalance(tokenId: string): bigint | null {
  const { portfolio } = useTerminal();
  const amount = portfolio.data?.balances.find((b) => b.token.id === tokenId)?.spendable;
  return amount === undefined ? null : BigInt(Math.round(amount * 1e7));
}

/** A first size for a ticket: one option, or enough hundreds of a cheap one to clear the book's minimum order. */
function firstSize(price: bigint): bigint {
  const least = (MIN_NOTIONAL * UNIT) / price + 1n;
  const hundred = 100n * UNIT;
  return least <= UNIT ? UNIT : (least / hundred + 1n) * hundred;
}

/** The last line of a ticket: one click for a funded wallet, then the order itself. */
function Submit({ s, token, balance, disabled, busy, children }: { s: SeriesView; token: string; balance: bigint | null; disabled: boolean; busy: boolean; children: ReactNode }) {
  const { wallet } = useWallet();
  const { pending } = useTx();
  const faucet = useFaucet();
  const funding = pending === "Get test funds";
  if (!wallet) return <StartButton />;
  // The faucet drips the two demo tokens; other collateral has to arrive from elsewhere.
  if (balance === 0n && s.status === "active" && (token === "tJQQQ" || token === "tUSDC")) {
    return <Button variant="spark" size="lg" busy={funding} disabled={!!pending} onClick={faucet}>{funding ? "Sending test funds" : `Get test ${token} first`}</Button>;
  }
  return <Button type="submit" variant="spark" size="lg" busy={busy} disabled={disabled || !!pending}>{children}</Button>;
}

const NEXT = "text-pretty text-xs leading-relaxed text-muted";
const NEXT_LINK = "font-semibold text-royal underline decoration-line hover:decoration-peri";

/** The line a ticket turns on: what leaves the wallet, at reading size. */
const Total = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-6 py-3">
    <dt className="text-sm font-semibold">{label}</dt>
    <dd className="num text-xl font-medium leading-none">{children}</dd>
  </div>
);

/** `offers` are those this wallet can buy from, cheapest first; undefined until they are read. */
function BuyTicket({ s, offers, askId, disabled, frame, onPick, onWrite }: { s: SeriesView; offers?: AskRow[]; askId: string | null; disabled: boolean; frame: (form: ReactNode) => ReactNode; onPick: (order: string) => void; onWrite: () => void }) {
  const id = useId();
  const { run, pending } = useTx();
  const balance = useBalance(s.quote.id);
  // Untouched, the field follows a size that will still be on the picked offer. "max" follows the most that can be bought: a figure would be out of date within seconds.
  const [typed, setTyped] = useState<string | null>(null);

  const ask = offers?.find((a) => a.orderId === askId);
  const next = offers?.[0];
  if (!ask) {
    return (
      <>
        {frame(!offers ? <div aria-busy="true" aria-label="Loading the offers"><Skeleton className="h-56 w-full" /></div> : next ? (
          <div role="status" className="border-t border-line pt-4">
            <p className="text-sm font-semibold">This offer is gone</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">It was bought, cancelled or expired, or too little of it is left. Pick another seller from the list, or take the cheapest one.</p>
            <Button variant="outline" className="mt-4" onClick={() => onPick(next.orderId)}>See the offer at {trim(next.price, 4)} {s.quote.symbol}</Button>
          </div>
        ) : (
          <div className="border-t border-line pt-4">
            <p className="text-sm font-semibold">Nothing to buy yet</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">Nobody else is selling this option right now. Pick another one above, or write it yourself.</p>
            <Button variant="outline" className="mt-4" onClick={onWrite}>Write and earn instead</Button>
          </div>
        ))}
        <BuyNext s={s} units={UNIT} price={next ? next.price : null} />
      </>
    );
  }

  const price = BigInt(ask.raw.price);
  const available = onOffer(ask, s);
  const affordable = balance === null || balance === 0n ? available : (balance * UNIT) / price;
  const max = available < affordable ? available : affordable;
  const start = firstSize(price);
  const qty = typed === "max" ? toInput(toNumber(max)) : typed ?? toInput(toNumber(((start < available ? start : available) / 100_000n) * 100_000n));
  const units = toUnits(qty);
  const cost = units ? (units * price) / UNIT : 0n;
  const strike = units ? (units * BigInt(s.raw.strike)) / UNIT : 0n;

  const strikeSide = `${num(toNumber(strike), 2)} ${s.quote.symbol}`;
  const baseSide = `${trim(units ? toNumber(units) : 0, 4)} ${s.base.symbol}`;

  let error: string | null = null;
  if (qty !== "" && !units) error = "Enter a quantity such as 0.5 (up to 7 decimals).";
  else if (units && units > available) error = `Only ${trim(toNumber(available), 4)} options will still be on this offer when your order lands.`;
  else if (units && cost < MIN_NOTIONAL) error = `Orders must be worth at least 1 ${s.quote.symbol}.`;
  else if (units && balance && cost > balance) error = `That costs ${num(toNumber(cost))} ${s.quote.symbol}; you can spend ${num(toNumber(balance))}.`;

  const submit = async () => {
    if (!units || error) return;
    const ok = await run(`Buy ${optionCount(trim(toNumber(units), 4))}`, (signer) => actions.fillAsk(signer, BigInt(ask.orderId), units, cost + 1n));
    if (ok) setTyped("");
  };

  return (
    <>
      {frame(
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-4">
          <Field id={`${id}-qty`} label="How many" unit="options" placeholder="0.0" value={qty} onChange={setTyped} error={error}
            onMax={() => setTyped("max")}
            hint={`${trim(toNumber(available), 2)} on this offer, at ${trim(ask.price, 4)} ${s.quote.symbol} each.`} />
          <dl className="divide-y divide-line border-y border-line">
            <Total label="You pay now">{num(toNumber(cost), 2)} {s.quote.symbol}</Total>
            <Row label="The most you can lose">{num(toNumber(cost), 2)} {s.quote.symbol}</Row>
            <Row label="If you exercise, you pay" hint="Your choice, any day">{s.isCall ? strikeSide : baseSide}</Row>
            <Row label="and you receive">{s.isCall ? baseSide : strikeSide}</Row>
          </dl>
          <Submit s={s} token={s.quote.symbol} balance={balance} busy={!!pending && pending.startsWith("Buy")} disabled={disabled || !units || !!error}>
            {units && !error ? `Buy for ${num(toNumber(cost), 2)} ${s.quote.symbol}` : "Enter a quantity"}
          </Submit>
          <p className={NEXT}>What you buy appears in your <Link href="/app/portfolio" className={NEXT_LINK}>Portfolio</Link>, where you exercise it.</p>
        </form>,
      )}
      <BuyNext s={s} units={units ?? UNIT} price={ask.price} />
    </>
  );
}

const LIFETIMES = [
  { sec: 3_600, label: "1 hour" },
  { sec: 86_400, label: "1 day" },
  { sec: 7 * 86_400, label: "7 days" },
];

function WriteTicket({ s, disabled, frame }: { s: SeriesView; disabled: boolean; frame: (form: ReactNode) => ReactNode }) {
  const id = useId();
  const { run, pending } = useTx();
  const balance = useBalance(s.collateral.id);
  const strike = BigInt(s.raw.strike);
  // Start from the lowest price on offer, so a first-time writer sees a sensible one, and a size that clears the minimum.
  const [price, setPrice] = useState(() => (s.bestAsk === null ? "" : toInput(s.bestAsk)));
  const [amount, setAmount] = useState(() => {
    const options = firstSize(toUnits(price) ?? UNIT);
    return toInput(toNumber(s.isCall ? options : (options * strike) / UNIT));
  });
  const [ttl, setTtl] = useState(LIFETIMES[1].sec);

  const collateral = toUnits(amount);
  const ask = toUnits(price);
  // A call is backed one for one by the base asset; a put by strike in the quote asset.
  const options = collateral ? (s.isCall ? collateral : (collateral * UNIT) / strike) : 0n;
  const proceeds = ask ? (options * ask) / UNIT : 0n;

  const kept = s.collateral.symbol === "XLM" ? ", since some has to stay in the wallet for fees" : "";
  let amountError: string | null = null;
  if (amount !== "" && !collateral) amountError = "Enter an amount such as 1.5 (up to 7 decimals).";
  else if (collateral && balance && collateral > balance) amountError = `You can lock up to ${trim(toNumber(balance), 4)} ${s.collateral.symbol}${kept}.`;
  let priceError: string | null = null;
  if (price !== "" && !ask) priceError = "Enter a price such as 20.5.";
  else if (collateral && ask && proceeds < MIN_NOTIONAL) priceError = `The listing must be worth at least 1 ${s.quote.symbol}.`;
  const ready = !!collateral && !!ask && !amountError && !priceError;

  const submit = async () => {
    if (!ready) return;
    const ok = await run(`Write ${optionCount(trim(toNumber(options), 4))}`, (signer) => actions.mintAndAsk(signer, s.id, collateral!, ask!, ttl));
    if (ok) setAmount("");
  };

  return (
    <>
      {frame(
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-4">
          <Field id={`${id}-amount`} label="Collateral to lock" unit={s.collateral.symbol} placeholder="0.0" value={amount} onChange={setAmount} error={amountError}
            onMax={balance ? () => setAmount(toInput(toNumber(balance))) : undefined}
            hint={<>{balance !== null && <>You can lock up to {trim(toNumber(balance), 4)} {s.collateral.symbol}. </>}{s.isCall ? "One option per " : `One option per ${trim(s.strike, 4)} `}{s.collateral.symbol}.</>} />
          <Field id={`${id}-price`} label="Price per option" unit={s.quote.symbol} placeholder="0.0" value={price} onChange={setPrice} error={priceError}
            hint={s.bestAsk === null ? "Nobody else is selling this one, so you set the price." : `The lowest price on offer is ${trim(s.bestAsk, 4)}.`} />
          <div>
            <label htmlFor={`${id}-ttl`} className="mb-1.5 block text-[13px] font-medium">Keep it for sale for</label>
            <select id={`${id}-ttl`} value={ttl} onChange={(e) => setTtl(Number(e.target.value))} className="h-11 w-full rounded-sm border border-line bg-white px-3 text-sm transition-colors duration-150 hover:border-peri focus:border-peri">
              {LIFETIMES.map((l) => <option key={l.sec} value={l.sec}>{l.label}</option>)}
            </select>
          </div>
          <dl className="divide-y divide-line border-y border-line">
            <Total label="You earn if it all sells">{num(toNumber(proceeds), 2)} {s.quote.symbol}</Total>
            {s.hasYield && <Row label="Plus yield on what is locked" hint="Mock venue on Testnet, paid when you reclaim">5% APY</Row>}
          </dl>
          <Submit s={s} token={s.collateral.symbol} balance={balance} busy={!!pending && pending.startsWith("Write")} disabled={disabled || !ready}>
            {ready ? `Lock ${trim(toNumber(collateral!), 4)} ${s.collateral.symbol} and list it` : "Enter an amount and a price"}
          </Submit>
          <p className={NEXT}>Your listing and the collateral that unlocks are in your <Link href="/app/portfolio" className={NEXT_LINK}>Portfolio</Link>.</p>
        </form>,
      )}
      <WriteNext s={s} collateral={collateral ?? firstSize(UNIT)} proceeds={proceeds} ttl={LIFETIMES.find((l) => l.sec === ttl)!.label} />
    </>
  );
}
