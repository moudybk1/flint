"use client";
// The terminal shell: header, wallet, oracle advisory, guided demo, and the
// data every screen shares (series list, oracle guard, the wallet's portfolio).
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button, buttonClass, cx, Icon, Notice } from "@/components/ui";
import { elapsed, LiveNum, TxProvider, useApi, useStored, useTx, useWallet, WalletProvider, type Loaded } from "@/lib/client";
import { decayMultiplier, sizeForExecution } from "@/lib/decay-math";
import { accountUrl } from "@/lib/deployment";
import { num, shortAddress, toNumber, toUnits, trim, UNIT } from "@/lib/format";
import { actions } from "@/lib/stellar";
import type { FaucetResult, GuardView, OrderbookView, PortfolioView, ProtocolEvent, SeriesView } from "@/lib/types";

// --- Shared data ------------------------------------------------------------------

export type Portfolio = PortfolioView & { events: ProtocolEvent[] };
type Terminal = {
  series: Loaded<{ series: SeriesView[] }>;
  guard: Loaded<GuardView>;
  portfolio: Loaded<Portfolio>;
  /** The five-minute series the guided demo runs on. */
  demo: SeriesView | undefined;
  /** The guided demo can be put away; the footer brings it back. */
  demoHidden: boolean;
  setDemoHidden: (hidden: boolean) => void;
  /** Kept here, above the screens: a step may land after the visitor has moved on to another one. */
  progress: { flags: DemoFlags; setFlags: (flags: DemoFlags) => void; loaded: boolean };
};
/** `at` is when the last position was opened, on the page's own clock. */
type DemoFlags = { wrote?: number; reclaimed?: boolean; bought?: number; exercised?: boolean; at?: number };
const TerminalCtx = createContext<Terminal | null>(null);

export function useTerminal() {
  const ctx = useContext(TerminalCtx);
  if (!ctx) throw new Error("useTerminal needs <TerminalShell>");
  return ctx;
}

export function TerminalShell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <TxProvider>
        <Shell>{children}</Shell>
      </TxProvider>
    </WalletProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { wallet } = useWallet();
  const series = useApi<{ series: SeriesView[] }>("/api/v1/series", 5_000);
  const guard = useApi<GuardView>("/api/v1/oracles/guard", 10_000);
  const portfolio = useApi<Portfolio>(wallet ? `/api/v1/portfolio/${wallet.address}` : null, 5_000);
  const [demoHidden, setDemoHidden] = useStored<boolean>("flint.demo.hidden", false);
  const [flags, setFlags, loaded] = useStored<DemoFlags>(wallet ? `flint.demo.${wallet.address}` : null, {});
  const value = useMemo<Terminal>(
    () => ({ series, guard, portfolio, demo: series.data?.series.find((s) => s.demo), demoHidden, setDemoHidden, progress: { flags, setFlags, loaded } }),
    [series, guard, portfolio, demoHidden, setDemoHidden, flags, setFlags, loaded],
  );

  return (
    <TerminalCtx.Provider value={value}>
      <div className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift">
          Skip to content
        </a>
        <Header />
        {children}
        <footer className="border-t border-line bg-white">
          <div className="label-caps mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 leading-relaxed text-muted sm:px-5">
            <p>Flint Protocol on Stellar Testnet. Test tokens only; nothing here has monetary value.</p>
            <span className="flex flex-wrap gap-x-6 gap-y-2">
              {demoHidden && (
                <button type="button" onClick={() => setDemoHidden(false)} className="uppercase text-royal underline decoration-line hover:decoration-peri lg:hidden">Show the guided demo</button>
              )}
              <Link href="/" className="text-royal underline decoration-line hover:decoration-peri">About the protocol</Link>
            </span>
          </div>
        </footer>
      </div>
    </TerminalCtx.Provider>
  );
}

/**
 * The frame every screen shares. Deep Orbit carries what is read: the screen's name, its live
 * readouts and the guided demo. White, below it, carries what is operated.
 */
export function Screen({ title, lead, aside, guide = true, children }: { title: string; lead: string; aside?: ReactNode; guide?: boolean; children: ReactNode }) {
  const { series } = useTerminal();
  return (
    <>
      <div className="on-indigo bg-panel text-white">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-end justify-between gap-x-12 gap-y-5 px-4 pb-6 pt-6 sm:px-5 lg:pb-7 lg:pt-9">
          <div className="min-w-0">
            <h1 className="text-[clamp(2.125rem,3.6vw,3.25rem)] leading-none tracking-[-0.036em]">{title}</h1>
            <p className="mt-3.5 max-w-[60ch] text-pretty text-[15px] leading-relaxed text-ice">{lead}</p>
          </div>
          {aside}
        </div>
        {guide && <DemoGuide />}
      </div>
      <main id="main" className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-5 px-4 pb-16 pt-5 sm:px-5">
        {series.error && !series.data && (
          <Notice tone="alert" title="Cannot load series from Stellar Testnet">{series.error} The page retries on its own.</Notice>
        )}
        {children}
      </main>
    </>
  );
}

// --- Header -----------------------------------------------------------------------

const TABS = [
  { href: "/app", label: "Market" },
  { href: "/app/trade", label: "Trade" },
  { href: "/app/portfolio", label: "Portfolio" },
  { href: "/app/audit", label: "Audit" },
];

function Header() {
  const path = usePathname();
  const { guard, demoHidden, setDemoHidden } = useTerminal();
  return (
    <header className="on-indigo sticky top-0 z-40 bg-night text-white">
      {/* Below sm the four tabs take their own row, so none is clipped behind the wallet button. */}
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center gap-x-3 px-4 sm:h-14 sm:flex-nowrap sm:gap-x-5 sm:px-5">
        <Link href="/" aria-label="Flint Protocol home" className="-ml-[22px] shrink-0 rounded-sm max-sm:py-2">
          <Image src="/brand/flint-logo-horizontal-dark-surface-transparent.png" alt="Flint" width={1600} height={480} priority className="h-10 w-auto" />
        </Link>
        <nav aria-label="Terminal" className="flex min-w-0 items-center gap-px max-sm:order-last max-sm:basis-full max-sm:pb-2 sm:flex-1">
          {TABS.map((tab) => {
            const active = tab.href === "/app" ? path === "/app" : path.startsWith(tab.href);
            return (
              <Link key={tab.href} href={tab.href} aria-current={active ? "page" : undefined}
                className={cx("label-caps inline-flex h-8 items-center justify-center px-3 transition-colors duration-150 max-sm:h-9 max-sm:flex-1 max-sm:px-1",
                  active ? "bg-white text-orbit" : "bg-white/10 text-white hover:bg-white/20")}>
                {tab.label}
              </Link>
            );
          })}
        </nav>
        {demoHidden && (
          <button type="button" onClick={() => setDemoHidden(false)} className="label-caps h-8 bg-white/10 px-2.5 text-white transition-colors duration-150 hover:bg-white/20 max-lg:hidden">Guided demo</button>
        )}
        <OracleChip guard={guard.data} />
        <span className="label-caps hidden h-8 items-center gap-2 bg-white/10 px-2.5 text-ice lg:inline-flex">
          <span className="size-1.5 rounded-full bg-apricot [animation:pulse-dot_2.4s_ease-out_infinite]" aria-hidden="true" />
          Stellar Testnet
        </span>
        <div className="max-sm:ml-auto"><WalletMenu /></div>
      </div>
    </header>
  );
}

function WalletMenu() {
  const { wallet, ready, hasStoredDemo, openDemo, connectExternal, disconnect } = useWallet();
  const { notify } = useTx();
  const [open, setOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const external = async () => {
    setConnecting(true);
    try {
      await connectExternal();
      setOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!/closed|cancel|reject/i.test(message)) {
        notify({ tone: "error", title: "Could not connect that wallet", body: "Make sure the extension is installed, unlocked and set to Testnet, then try again." });
      }
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div ref={root} className="relative shrink-0">
      <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)} disabled={!ready}
        className={cx("label-caps inline-flex h-8 items-center gap-2 px-3 transition-colors",
          wallet ? "bg-white/10 text-white hover:bg-white/20" : "bg-white text-orbit hover:bg-ice")}>
        <Icon.wallet />
        {wallet ? <span className="num">{shortAddress(wallet.address)}</span> : "Connect wallet"}
        <Icon.chevron className={cx("transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-[300px] rounded-md border border-line bg-white p-2 text-orbit shadow-lift [animation:toast-in_220ms_var(--ease-expo)]">
          {wallet ? (
            <>
              <div className="px-3 py-2">
                <p className="text-xs text-muted">{wallet.kind === "demo" ? "Demo wallet (Testnet key stored in this browser)" : "Connected wallet"}</p>
                <p className="num mt-1 break-all text-[13px] leading-snug">{wallet.address}</p>
              </div>
              <div className="mt-1 flex flex-col border-t border-line pt-1">
                <MenuItem onClick={() => navigator.clipboard.writeText(wallet.address).then(() => notify({ tone: "info", title: "Address copied" }))}>
                  <Icon.copy /> Copy address
                </MenuItem>
                <a href={accountUrl(wallet.address)} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-sm px-3 py-2 text-[13px] font-medium hover:bg-mist">
                  <Icon.external /> View on Stellar Expert
                </a>
                <MenuItem onClick={() => { disconnect(); setOpen(false); }}>
                  <Icon.close /> Disconnect
                </MenuItem>
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <button type="button" onClick={() => { openDemo(); setOpen(false); }} className="rounded-sm px-3 py-2.5 text-left hover:bg-mist">
                <span className="block text-sm font-semibold">{hasStoredDemo ? "Resume demo wallet" : "Use a demo wallet"}</span>
                <span className="mt-0.5 block text-xs leading-snug text-muted">A Testnet-only key created in this browser. Nothing to install.</span>
              </button>
              <button type="button" onClick={external} disabled={connecting} className="rounded-sm px-3 py-2.5 text-left hover:bg-mist disabled:opacity-60">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  Connect a Stellar wallet {connecting && <Icon.spinner className="animate-spin" />}
                </span>
                <span className="mt-0.5 block text-xs leading-snug text-muted">Varial (formerly Freighter), xBull, Albedo, Lobstr, Rabet or Hana, set to Testnet.</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const MenuItem = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className="flex items-center gap-2.5 rounded-sm px-3 py-2 text-left text-[13px] font-medium hover:bg-mist">
    {children}
  </button>
);

// --- Oracle advisory --------------------------------------------------------------

/**
 * A stale feed changes nothing a visitor can do, so it is a chip, not a banner. Each reference
 * price carries its own state badge, and the Audit screen explains the feeds in full.
 */
function OracleChip({ guard }: { guard?: GuardView }) {
  const off = guard?.assets.filter((a) => a.status !== "healthy") ?? [];
  if (off.length === 0) return null;
  const stale = off.every((a) => a.status === "stale");
  return (
    <Link href="/app/audit#oracles" title={`${off.map((a) => a.asset).join(", ")}: the reference price is ${stale ? "older than its limit" : "in dispute between feeds"}. It is advisory. Buying, exercising and reclaiming work as normal, because settlement never reads an oracle.`}
      className="label-caps hidden h-8 items-center gap-2 bg-white/10 px-2.5 text-ice transition-colors duration-150 hover:bg-white/20 xl:inline-flex">
      <span className="size-1.5 bg-warn" aria-hidden="true" />
      Advisory price {stale ? "stale" : "unreliable"}
    </Link>
  );
}

// --- Faucet -----------------------------------------------------------------------

/** One click: a demo wallet if there is none, Friendbot XLM, and a drip of each demo token. */
export function useFaucet() {
  const { wallet, openDemo } = useWallet();
  const { task } = useTx();
  return () =>
    task("Get test funds", async () => {
      const address = (wallet ?? openDemo()).address;
      const res = await fetch("/api/v1/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }), signal: AbortSignal.timeout(70_000) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const result = json as FaucetResult;
      if (result.drips.every((d) => d.error)) throw new Error(result.drips[0].error);
      return result;
    }, (r) => ({
      title: "Test funds sent",
      body: r.drips.filter((d) => d.amount).map((d) => `${trim(d.amount!)} ${d.symbol}`).join(" and ") + (r.accountCreated ? ", plus Testnet XLM for fees." : "."),
    }));
}

/** What a screen offers a visitor without a wallet: one click to a funded one, or the demo wallet they already have. */
export function StartButton() {
  const { openDemo, hasStoredDemo } = useWallet();
  const { pending } = useTx();
  const faucet = useFaucet();
  if (hasStoredDemo) return <Button variant="spark" size="lg" onClick={openDemo}>Resume demo wallet</Button>;
  return <Button variant="spark" size="lg" busy={pending === "Get test funds"} disabled={!!pending} onClick={faucet}>Create a wallet with test funds</Button>;
}

// --- Guided demo ------------------------------------------------------------------

const clock = (now = performance.now()) => performance.timeOrigin + now;
const WRITE = { collateral: 1n * UNIT, price: toUnits("20")!, ttlSec: 3_600 };
const BUY_QTY = UNIT / 2n;
// The same words whatever the size: the size follows the book while a purchase is pending.
const BUY = "Buy options";

function DemoGuide() {
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const { portfolio, demo, series, demoHidden, setDemoHidden, progress: { flags, setFlags, loaded } } = useTerminal();
  const { ready } = useWallet();
  const path = usePathname();

  const p = portfolio.data;
  const funded = !!p && p.balances.some((b) => (b.token.symbol === "tJQQQ" || b.token.symbol === "tUSDC") && b.amount > 0);
  // The faucet has paid but the portfolio read has not caught up: move on, so step one cannot be clicked twice.
  const [paid, setPaid] = useState(false);
  const written = p?.positions.find((x) => x.seriesId === flags.wrote);
  const bought = p?.positions.find((x) => x.seriesId === flags.bought);
  const boughtSeries = series.data?.series.find((s) => s.id === flags.bought);
  // The balance keeps decaying until the transaction lands, so ask for what will still be there.
  const exercisable = bought && boughtSeries ? sizeForExecution(BigInt(bought.raw.activeLong), boughtSeries.halfLifeSec) : 0n;
  // Saved progress can outlive its position. A written one only disappears once everything was reclaimed,
  // on Portfolio for one. Bought options decay to nothing or are exercised there: the step starts again.
  // A portfolio read before the position was opened says nothing about it yet.
  const caughtUp = !!p && !!series.data && clock(portfolio.at) > (flags.at ?? 0);
  const reclaimed = !!flags.reclaimed || (!!flags.wrote && !written && caughtUp);
  const lost = !!flags.bought && !exercisable && caughtUp;
  const holding = !!flags.bought && !lost;
  const done = [funded || paid || !!flags.wrote, !!flags.wrote, reclaimed, !!flags.exercised];
  // Until the wallet and its saved progress are known, no step is offered: avoids a flash of step one.
  const known = ready && loaded && (!wallet || !!p || !!portfolio.error);
  const current = known ? done.indexOf(false) : -2;

  // Only needed while step four is waiting for a purchase.
  const book = useApi<OrderbookView>(current === 3 && !holding && demo ? `/api/v1/series/${demo.id}/orderbook` : null, 5_000);
  // Buy up to half an option from the cheapest ask that will still hold at least 2 tUSDC worth when the order lands. The next two stand by.
  const offers = (demo && book.data ? book.data.asks : [])
    .filter((a) => a.seller !== wallet?.address)
    .map((ask) => {
      const left = sizeForExecution(BigInt(ask.raw.qty), demo!.halfLifeSec);
      return { ask, left, qty: ((left < BUY_QTY ? left : BUY_QTY) / 100_000n) * 100_000n };
    })
    .filter((o) => (o.left * BigInt(o.ask.raw.price)) / UNIT >= 2n * UNIT)
    .slice(0, 3);
  const offer = offers.at(0);
  const buySize = offer ? trim(toNumber(offer.qty), 2) : "";

  const getFunds = useFaucet();

  const write = async () => {
    if (!demo) return;
    const ok = await run("Write a call", (s) => actions.mintAndAsk(s, demo.id, WRITE.collateral, WRITE.price, WRITE.ttlSec));
    if (ok) setFlags({ ...flags, wrote: demo.id, at: clock() });
  };
  const reclaim = async () => {
    if (!flags.wrote) return;
    const ok = await run("Reclaim collateral", (s) => actions.reclaim(s, flags.wrote!));
    if (ok) setFlags({ ...flags, reclaimed: true });
  };
  const buy = async () => {
    if (!demo || !offer) return;
    const ok = await run(BUY, (s) => actions.fillFirst(s, offers.map(({ ask, qty }) => ({ orderId: BigInt(ask.orderId), qty, maxQuote: (qty * BigInt(ask.raw.price)) / UNIT + 1n }))));
    if (ok) setFlags({ ...flags, bought: demo.id, at: clock() });
  };
  const exercise = async () => {
    if (!boughtSeries || !exercisable) return;
    const ok = await run("Exercise", (s) => actions.exercise(s, boughtSeries.id, exercisable));
    if (ok) setFlags({ ...flags, exercised: true });
  };

  if (demoHidden) return null;

  // On Deep Orbit: settled digits white, moving digits a step back.
  const live = { className: "font-medium text-white", movingClass: "text-haze" };
  // The market is where a visitor arrives, so there the four steps introduce themselves and hold
  // the screen's one spark. Elsewhere the strip is one line, and the spark belongs to the screen.
  const wide = path === "/app";
  const cta = { variant: wide ? "spark" : "white", disabled: !!pending, className: cx("max-sm:w-full", wide && "lg:w-full") } as const;
  const steps: { short: string; title: string; about: string; body: ReactNode; wait?: string; action: ReactNode }[] = [
    {
      short: "Fund",
      title: "Get test funds",
      about: "A wallet in your browser, filled with test tokens.",
      body: "Creates a demo wallet if you have none, then sends 10 tJQQQ, 10,000 tUSDC and XLM for fees.",
      wait: "Creating the account and sending the tokens. This one takes about 20 seconds.",
      action: <Button {...cta} busy={pending === "Get test funds"} onClick={async () => setPaid(!!(await getFunds()))}>{wallet ? "Get test funds" : "Create wallet and fund it"}</Button>,
    },
    {
      short: "Write",
      title: "Write a call",
      about: "Lock 1 tJQQQ and put the option on it up for sale.",
      body: demo || !series.data
        ? "Locks 1 tJQQQ and lists the option at 20 tUSDC. This one halves every five minutes, so you can watch it."
        : "Waiting for a five-minute series. One is created automatically within a minute.",
      action: <Button {...cta} busy={pending === "Write a call"} disabled={!!pending || !demo || !funded} onClick={write}>Lock 1 tJQQQ and list it</Button>,
    },
    {
      short: "Reclaim",
      title: "Reclaim what decayed",
      about: "The option shrinks, and your tJQQQ comes back.",
      body: written && portfolio.data ? (
        <>
          <LiveNum dp={7} {...live} value={() => {
            const d = decayMultiplier(elapsed(portfolio.data!, portfolio.at), written.halfLifeSec);
            return written.claimable.collateral + written.lockedCollateral * (1 - d);
          }} /> tJQQQ has unlocked so far. It is yours to take back, and the rest keeps unlocking.
        </>
      ) : "As the option decays, the collateral behind the decayed part unlocks to you.",
      action: <Button {...cta} busy={pending === "Reclaim collateral"} disabled={!!pending || !written} onClick={reclaim}>Reclaim now</Button>,
    },
    {
      short: "Exercise",
      title: "Buy and exercise",
      about: "Now the buyer’s side: pay the strike, receive tJQQQ.",
      body: holding && bought
        ? <>You hold <LiveNum dp={5} {...live} value={() => bought.activeLong * decayMultiplier(elapsed(portfolio.data!, portfolio.at), bought.halfLifeSec)} /> options. Exercising pays the strike and delivers tJQQQ from the vault.</>
        : offer && demo
          ? <>{lost && "You no longer hold the options you bought. "}Buys {buySize} options at {num(offer.ask.price)} tUSDC each. Next you exercise them: {trim(demo.strike, 2)} tUSDC in, 1 tJQQQ out, per option.</>
          : "Buys half an option, then exercises it for the real asset.",
      action: holding
        ? <Button {...cta} busy={pending === "Exercise"} disabled={!!pending || !exercisable} onClick={exercise}>Exercise</Button>
        : <Button {...cta} busy={pending === BUY} disabled={!!pending || !offer} onClick={buy}>{offer ? `Buy ${buySize} options` : book.data ? "Waiting for an ask" : "Reading the book"}</Button>,
    },
  ];
  const now = steps[current];
  // Only this strip's own actions: a ticket's transaction must not read as the demo's.
  const working = !!now && ["Get test funds", "Write a call", "Reclaim collateral", "Exercise", BUY].includes(pending ?? "");
  const body = now
    ? working ? now.wait ?? "Waiting for Testnet to confirm. Usually under ten seconds." : now.body
    : current === -1
      ? "Done. You wrote a call, took back what decayed, then bought options and exercised them, all on live Testnet contracts."
      : "Four steps, one click each, on live Testnet contracts.";

  return (
    <section aria-labelledby="demo-title" className="border-t border-dotted border-white/25">
      <div className={cx("mx-auto flex max-w-[1680px] flex-col gap-x-6 gap-y-4 px-4 py-4 sm:px-5 lg:flex-row", !wide && "lg:items-center lg:py-3")}>
        <ol aria-label="Guided demo steps" className={cx("grid grid-cols-4 gap-px", wide ? "lg:flex-1" : "lg:w-[29rem] lg:shrink-0")}>
          {steps.map((step, i) => {
            const state = done[i] ? "done" : i === current ? "current" : "todo";
            return (
              <li key={step.short} aria-current={state === "current" ? "step" : undefined}
                className={cx("min-w-0 p-2.5 transition-colors duration-300", wide && "lg:p-4", state === "current" ? "bg-white/[0.16]" : "bg-white/[0.06]")}>
                <p className="flex items-center gap-2 text-[13px] font-semibold leading-tight max-sm:flex-col max-sm:items-start">
                  <span aria-hidden="true" className={cx("num grid size-5 shrink-0 place-items-center text-xs transition-colors duration-300",
                    state === "done" ? "bg-white/20 text-white" : state === "current" ? "bg-spark text-orbit" : "bg-white/10 text-ice")}>
                    {state === "done" ? <Icon.check className="size-3.5" /> : i + 1}
                  </span>
                  <span className={cx(wide && "lg:hidden", state === "todo" && "text-ice")}>{step.short}</span>
                  {wide && <span className={cx("text-sm max-lg:hidden", state === "todo" && "text-ice")}>{step.title}</span>}
                  {state === "done" && <span className="sr-only">(done)</span>}
                </p>
                {wide && <p className="mt-2.5 max-w-[30ch] text-pretty text-[13px] leading-snug text-ice max-lg:hidden">{step.about}</p>}
              </li>
            );
          })}
        </ol>
        <div className={cx("flex min-w-0 flex-col gap-3", wide ? "lg:w-[23rem] lg:justify-between" : "lg:flex-1 lg:flex-row lg:items-center lg:gap-6")}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-4">
              <h2 id="demo-title" className="label-caps text-haze">{now ? `Guided demo, step ${current + 1} of 4` : "Guided demo"}</h2>
              <button type="button" onClick={() => setDemoHidden(true)} className={cx("label-caps -my-2 py-2 text-haze transition-colors duration-150 hover:text-white", !wide && "lg:hidden")}>Hide</button>
            </div>
            <p aria-live="off" className={cx("mt-2 text-pretty text-[13px] leading-snug text-white", wide && "lg:min-h-9")}>{body}</p>
          </div>
          {now ? now.action : current === -1 && path !== "/app/portfolio" ? (
            <Link href="/app/portfolio" className={cx(buttonClass("white"), "group max-sm:w-full")}>
              See your positions <Icon.arrowRight className="transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          ) : <span aria-hidden="true" className="h-10" />}
          {!wide && <button type="button" onClick={() => setDemoHidden(true)} className="label-caps -mx-1 h-8 px-1 text-haze transition-colors duration-150 hover:text-white max-lg:hidden">Hide</button>}
        </div>
      </div>
    </section>
  );
}
