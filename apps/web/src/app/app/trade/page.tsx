"use client";
// Screen 2: Trade & Write.
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useState } from "react";

import { tickTime } from "@/components/charts";
import { Button, cx, Empty, Field, Notice, Panel, PanelHead, Row, Skeleton, StatusBadge } from "@/components/ui";
import { elapsed, LiveNum, useApi, useTx, useWallet, type Loaded } from "@/lib/client";
import { decayMultiplier, halfLifeWords, sizeForExecution } from "@/lib/decay-math";
import { duration, num, shortAddress, toNumber, toUnits, trim, UNIT } from "@/lib/format";
import { actions } from "@/lib/stellar";
import type { AskRow, OrderbookView, SeriesView } from "@/lib/types";

import { useTerminal } from "../terminal";

/** Orders below this are rejected by the book contract (1 quote token). */
const MIN_NOTIONAL = UNIT;

/** The screen's own shape while the first read is in flight: series bar, book, ticket. */
const LOADING = (
  <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading the market">
    <Panel className="px-5 py-4"><Skeleton className="h-11 w-full max-w-2xl" /></Panel>
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <Panel className="p-5"><Skeleton className="h-44 w-full" /></Panel>
      <Panel className="p-5"><Skeleton className="h-80 w-full" /></Panel>
    </div>
  </div>
);

export default function TradePage() {
  return (
    <Suspense fallback={LOADING}>
      <Trade />
    </Suspense>
  );
}

function Trade() {
  const router = useRouter();
  const wanted = Number(useSearchParams().get("series"));
  const { series } = useTerminal();
  const all = series.data?.series;
  const s = all?.find((x) => x.id === wanted) ?? all?.find((x) => x.demo) ?? all?.find((x) => x.status === "active");
  const book = useApi<OrderbookView>(s ? `/api/v1/series/${s.id}/orderbook` : null, 4_000);
  const [tab, setTab] = useState<"buy" | "write">("buy");
  const [askId, setAskId] = useState<string | null>(null);

  if (!s || !all) return LOADING;
  const paused = s.status === "clawback_paused";

  return (
    <div className="flex flex-col gap-5">
      <Panel className="flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
        <div>
          <label htmlFor="series" className="mb-1.5 block text-[13px] font-medium">Series</label>
          <select id="series" value={s.id} onChange={(e) => router.replace(`/app/trade?series=${e.target.value}`)}
            className="num h-10 rounded-sm border border-line bg-white pl-3 pr-8 text-sm font-semibold focus:border-peri">
            {all.filter((x) => !x.retired || x.id === s.id).map((x) => (
              <option key={x.id} value={x.id}>{x.ticker} (#{x.id}{x.demo ? ", demo" : ""})</option>
            ))}
          </select>
        </div>
        <dl className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <Fact label="Status"><StatusBadge status={s.status} /></Fact>
          <Fact label="Strike"><span className="num">{num(s.strike, 2)} {s.quote.symbol}</span></Fact>
          <Fact label="Half-life"><span className="num">{tickTime(s.halfLifeSec)}</span></Fact>
          <Fact label="Still alive">
            <LiveNum dp={4} suffix="%" value={() => s.decayFactor * decayMultiplier(elapsed(s, series.at), s.halfLifeSec) * 100} />
          </Fact>
          {s.refPrice !== null && <Fact label="Reference price (advisory)"><span className="num">{num(s.refPrice, s.refPrice < 10 ? 4 : 2)}</span></Fact>}
        </dl>
      </Panel>

      {paused && (
        <Notice tone="alert" title="This series is paused after an issuer clawback">
          It cannot be written or traded. Holders can still exercise and writers can still reclaim, at {num(s.collateralFactor, 2)} of each claim. See the Audit screen for what happened.
        </Notice>
      )}
      {s.status === "settlement_only" && (
        <Notice tone="indigo" title="This series has decayed past the precision floor">
          New options can no longer be written here. Existing positions can still be exercised and reclaimed.
        </Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <OrderBook s={s} book={book} askId={askId} onPick={(id) => { setAskId(id); setTab("buy"); }} />
        <Panel>
          <div role="tablist" aria-label="Order type" className="grid grid-cols-2 gap-1 border-b border-line p-1.5">
            {(["buy", "write"] as const).map((t) => (
              <button key={t} type="button" role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls={`panel-${t}`} onClick={() => setTab(t)}
                className={cx("h-10 rounded-sm text-sm font-semibold transition-colors duration-150", tab === t ? "bg-royal text-white" : "text-muted hover:bg-mist hover:text-orbit")}>
                {t === "buy" ? "Buy options" : "Write and earn"}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="p-5">
            {tab === "buy"
              ? <BuyTicket key={s.id} s={s} book={book} askId={askId} disabled={paused} />
              : <WriteTicket key={s.id} s={s} disabled={s.status !== "active"} />}
          </div>
        </Panel>
      </div>
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-xs text-muted">{label}</dt>
    <dd className="mt-1">{children}</dd>
  </div>
);

// --- Order book -------------------------------------------------------------------

function OrderBook({ s, book, askId, onPick }: { s: SeriesView; book: Loaded<OrderbookView>; askId: string | null; onPick: (id: string) => void }) {
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const asks = book.data?.asks;
  const now = book.data ? book.data.asOf : 0;

  return (
    <Panel>
      <PanelHead title="Asks" hint={`Prices are ${s.quote.symbol} per whole live option. Quantities shrink as the options decay.`} />
      {book.error && !asks && <Empty title="The order book did not load">{book.error}</Empty>}
      {!asks && !book.error && <div className="p-5"><Skeleton className="h-40 w-full" /></div>}
      {asks?.length === 0 && (
        <Empty title="No asks on this series yet">
          The book fills when a writer lists options. Switch to “Write and earn” to list the first one.
        </Empty>
      )}
      {asks && asks.length > 0 && (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="label-caps text-muted">
                <th scope="col" className="py-3 pl-5 pr-3 text-left font-semibold">Pick</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Price</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Options</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Total</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Ask valid for</th>
                <th scope="col" className="py-3 pl-3 pr-5 text-left font-semibold">Seller</th>
              </tr>
            </thead>
            <tbody>
              {asks.map((a, i) => {
                const mine = a.seller === wallet?.address;
                const picked = askId ? askId === a.orderId : i === asks.findIndex((x) => x.seller !== wallet?.address);
                const live = () => a.qty * decayMultiplier(elapsed(book.data!, book.at), s.halfLifeSec);
                return (
                  <tr key={a.orderId} className={cx("border-t border-line transition-colors duration-150", picked && !mine ? "bg-[#eef0ff]" : "hover:bg-mist")}>
                    <td className="py-3 pl-5 pr-3">
                      {mine ? <span className="text-xs font-semibold text-muted">Yours</span> : (
                        <input type="radio" name="ask" checked={picked} onChange={() => onPick(a.orderId)} aria-label={`Buy from ask at ${trim(a.price, 4)} ${s.quote.symbol}`} className="size-4 accent-royal" />
                      )}
                    </td>
                    <td className="num px-3 py-3 text-right font-medium">{trim(a.price, 4)}</td>
                    <td className="px-3 py-3 text-right"><LiveNum dp={4} value={live} /></td>
                    <td className="px-3 py-3 text-right"><LiveNum dp={2} value={() => live() * a.price} /></td>
                    <td className="num px-3 py-3 text-right text-muted">{duration(a.expiryTs - now)}</td>
                    <td className="py-3 pl-3 pr-5">
                      {mine ? (
                        <Button variant="outline" size="sm" busy={pending === `Cancel ask #${a.orderId}`} disabled={!!pending}
                          onClick={() => run(`Cancel ask #${a.orderId}`, (signer) => actions.cancelAsk(signer, BigInt(a.orderId)))}>
                          Cancel
                        </Button>
                      ) : <span className="num text-xs text-muted">{shortAddress(a.seller)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

// --- Tickets ----------------------------------------------------------------------

function useBalance(tokenId: string): bigint | null {
  const { portfolio } = useTerminal();
  const amount = portfolio.data?.balances.find((b) => b.token.id === tokenId)?.amount;
  return amount === undefined ? null : BigInt(Math.round(amount * 1e7));
}

function BuyTicket({ s, book, askId, disabled }: { s: SeriesView; book: Loaded<OrderbookView>; askId: string | null; disabled: boolean }) {
  const id = useId();
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const balance = useBalance(s.quote.id);
  const [qty, setQty] = useState("");

  const asks = book.data?.asks.filter((a) => a.seller !== wallet?.address) ?? [];
  const ask: AskRow | undefined = asks.find((a) => a.orderId === askId) ?? asks[0];
  if (!ask) {
    if (!book.data) return <div className="p-5" aria-busy="true" aria-label="Loading the book"><Skeleton className="h-56 w-full" /></div>;
    return <Empty title="Nothing to buy yet">There are no asks from other wallets on this series. Write one from the other tab, or pick another series.</Empty>;
  }

  const price = BigInt(ask.raw.price);
  // What will still be on offer when the transaction lands, not what is on offer now.
  const available = sizeForExecution(BigInt(ask.raw.qty), s.halfLifeSec);
  const affordable = balance === null ? available : (balance * UNIT) / price;
  const max = available < affordable ? available : affordable;
  const units = toUnits(qty);
  const cost = units ? (units * price) / UNIT : 0n;

  let error: string | null = null;
  if (qty !== "" && !units) error = "Enter a quantity such as 0.5 (up to 7 decimals).";
  else if (units && units > available) error = `Only ${trim(toNumber(available), 4)} options will still be on this ask when your order lands.`;
  else if (units && cost < MIN_NOTIONAL) error = `Orders must be worth at least 1 ${s.quote.symbol}.`;
  else if (units && balance !== null && cost > balance) error = `That costs ${num(toNumber(cost))} ${s.quote.symbol}; you hold ${num(toNumber(balance))}.`;

  const submit = async () => {
    if (!units || error) return;
    const ok = await run(`Buy ${trim(toNumber(units), 4)} options`, (signer) => actions.fillAsk(signer, BigInt(ask.orderId), units, cost + 1n));
    if (ok) setQty("");
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-4">
      <Field id={`${id}-qty`} label="Options to buy" unit="options" placeholder="0.0" value={qty} onChange={setQty} error={error}
        onMax={() => setQty(toNumber(max).toFixed(7).replace(/\.?0+$/, ""))}
        hint={`From the ask at ${trim(ask.price, 4)} ${s.quote.symbol}. Pick another row in the book to change it.`} />
      <dl className="divide-y divide-line border-y border-line">
        <Row label="Price per option">{trim(ask.price, 4)} {s.quote.symbol}</Row>
        <Row label="You pay">{num(toNumber(cost), 2)} {s.quote.symbol}</Row>
        <Row label="Each option lets you" hint="Any time, with no expiry">
          <span className="font-sans">{s.isCall ? "buy" : "sell"} 1 {s.base.symbol} at {num(s.strike, 2)} {s.quote.symbol}</span>
        </Row>
      </dl>
      <p className="text-[13px] leading-relaxed text-muted">
        Your downside is capped at what you pay. The options halve every {halfLifeWords(s.halfLifeSec)}, so their claim shrinks while you wait.
      </p>
      <Button type="submit" variant="spark" size="lg" busy={!!pending && pending.startsWith("Buy")} disabled={disabled || !!pending || !units || !!error}>
        {wallet ? (units && !error ? `Buy for ${num(toNumber(cost), 2)} ${s.quote.symbol}` : "Enter a quantity") : "Connect a wallet to buy"}
      </Button>
    </form>
  );
}

const LIFETIMES = [
  { sec: 3_600, label: "1 hour" },
  { sec: 86_400, label: "1 day" },
  { sec: 7 * 86_400, label: "7 days" },
];

function WriteTicket({ s, disabled }: { s: SeriesView; disabled: boolean }) {
  const id = useId();
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const balance = useBalance(s.collateral.id);
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [ttl, setTtl] = useState(LIFETIMES[1].sec);

  // Start from the best ask so a first-time writer sees a sensible price.
  useEffect(() => {
    if (price === "" && s.bestAsk !== null) setPrice(String(s.bestAsk));
    // Only when the series changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id]);

  const collateral = toUnits(amount);
  const ask = toUnits(price);
  const strike = BigInt(s.raw.strike);
  // A call is backed one for one by the base asset; a put by strike in the quote asset.
  const options = collateral ? (s.isCall ? collateral : (collateral * UNIT) / strike) : 0n;
  const proceeds = ask ? (options * ask) / UNIT : 0n;

  let amountError: string | null = null;
  if (amount !== "" && !collateral) amountError = "Enter an amount such as 1.5 (up to 7 decimals).";
  else if (collateral && balance !== null && collateral > balance) amountError = `You hold ${trim(toNumber(balance), 4)} ${s.collateral.symbol}.`;
  let priceError: string | null = null;
  if (price !== "" && !ask) priceError = "Enter a price such as 20.";
  else if (collateral && ask && proceeds < MIN_NOTIONAL) priceError = `The listing must be worth at least 1 ${s.quote.symbol}.`;
  const ready = !!collateral && !!ask && !amountError && !priceError;

  const submit = async () => {
    if (!ready) return;
    const ok = await run(`Write ${trim(toNumber(options), 4)} options`, (signer) => actions.mintAndAsk(signer, s.id, collateral!, ask!, ttl));
    if (ok) setAmount("");
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="flex flex-col gap-4">
      <Field id={`${id}-amount`} label="Collateral to lock" unit={s.collateral.symbol} placeholder="0.0" value={amount} onChange={setAmount} error={amountError}
        onMax={balance ? () => setAmount(toNumber(balance).toFixed(7).replace(/\.?0+$/, "")) : undefined}
        hint={balance === null ? "100% physical collateral. No margin, so nothing can be liquidated." : `You hold ${trim(toNumber(balance), 4)} ${s.collateral.symbol}. No margin, so nothing can be liquidated.`} />
      <Field id={`${id}-price`} label="Ask price per option" unit={s.quote.symbol} placeholder="0.0" value={price} onChange={setPrice} error={priceError} />
      <div>
        <label htmlFor={`${id}-ttl`} className="mb-1.5 block text-[13px] font-medium">Keep the listing open for</label>
        <select id={`${id}-ttl`} value={ttl} onChange={(e) => setTtl(Number(e.target.value))} className="h-11 w-full rounded-sm border border-line bg-white px-3 text-sm focus:border-peri">
          {LIFETIMES.map((l) => <option key={l.sec} value={l.sec}>{l.label}</option>)}
        </select>
      </div>
      <dl className="divide-y divide-line border-y border-line">
        <Row label="Options listed">{trim(toNumber(options), 4)}</Row>
        <Row label="Premium if all of it sells">{num(toNumber(proceeds), 2)} {s.quote.symbol}</Row>
        <Row label="Collateral back to you" hint="Reclaim it on the Portfolio screen"><span className="font-sans">half every {halfLifeWords(s.halfLifeSec)}</span></Row>
      </dl>
      {s.hasYield && <p className="text-[13px] leading-relaxed text-muted">Locked collateral keeps earning base yield (a mock 5% APY venue on Testnet), paid when you reclaim.</p>}
      <Button type="submit" variant="spark" size="lg" busy={!!pending && pending.startsWith("Write")} disabled={disabled || !!pending || !ready}>
        {wallet ? (ready ? `Lock ${trim(toNumber(collateral!), 4)} ${s.collateral.symbol} and list` : "Enter an amount and a price") : "Connect a wallet to write"}
      </Button>
    </form>
  );
}
