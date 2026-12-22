"use client";
// The terminal shell: header, wallet, oracle advisory, guided demo, and the
// data every screen shares (series list, oracle guard, the wallet's portfolio).
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Badge, Button, cx, Icon, Notice } from "@/components/ui";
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
};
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
  const value = useMemo<Terminal>(
    () => ({ series, guard, portfolio, demo: series.data?.series.find((s) => s.demo) }),
    [series, guard, portfolio],
  );

  return (
    <TerminalCtx.Provider value={value}>
      <div className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lift">
          Skip to content
        </a>
        <Header />
        <div className="mx-auto w-full max-w-[1680px] flex-1 px-4 pb-16 pt-5 sm:px-5">
          <div className="flex flex-col gap-4">
            {series.error && !series.data && (
              <Notice tone="alert" title="Cannot load series from Stellar Testnet">{series.error} The page retries on its own.</Notice>
            )}
            <OracleAdvisory guard={guard.data} />
            <DemoGuide />
          </div>
          <main id="main" className="mt-5">{children}</main>
        </div>
        <footer className="border-t border-line bg-white">
          <div className="label-caps mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-4 leading-relaxed text-muted sm:px-5">
            <p>Flint Protocol on Stellar Testnet. Test tokens only; nothing here has monetary value.</p>
            <Link href="/" className="text-royal underline decoration-line hover:decoration-peri">About the protocol</Link>
          </div>
        </footer>
      </div>
    </TerminalCtx.Provider>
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
  return (
    <header className="on-indigo sticky top-0 z-40 bg-orbit text-white">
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
          wallet ? "bg-white/10 text-white hover:bg-white/20" : "bg-spark text-orbit hover:brightness-105")}>
        <Icon.wallet />
        {wallet ? <span className="num">{shortAddress(wallet.address)}</span> : "Connect"}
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

function OracleAdvisory({ guard }: { guard?: GuardView }) {
  const off = guard?.assets.filter((a) => a.status !== "healthy") ?? [];
  if (off.length === 0) return null;
  const names = off.map((a) => a.asset).join(" and ");
  const stale = off.every((a) => a.status === "stale");
  return (
    <Notice tone="warn" title={`${names} reference price is ${stale ? "stale" : "unreliable"} right now`}
      action={<Link href="/app/audit#oracles" className="shrink-0 text-[13px] font-semibold underline decoration-warn/50 hover:decoration-warn">Feed details</Link>}>
      {off.some((a) => a.mock) && stale ? "The mock equity feed only updates 14:30 to 21:00 UTC on weekdays. " : ""}
      Reference prices are advisory. Buying, exercising and reclaiming all work as normal, because settlement never reads an oracle.
    </Notice>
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
      const res = await fetch("/api/v1/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) });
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

// --- Guided demo ------------------------------------------------------------------

type DemoFlags = { wrote?: number; reclaimed?: boolean; bought?: number; exercised?: boolean };
const WRITE = { collateral: 1n * UNIT, price: toUnits("20")!, ttlSec: 3_600 };
const BUY_QTY = UNIT / 2n;

function DemoGuide() {
  const { wallet } = useWallet();
  const { run, pending } = useTx();
  const { portfolio, demo, series } = useTerminal();
  const { ready } = useWallet();
  const [flags, setFlags, flagsLoaded] = useStored<DemoFlags>(wallet ? `flint.demo.${wallet.address}` : null, {});
  const [hidden, setHidden] = useStored<boolean>("flint.demo.hidden", false);

  const p = portfolio.data;
  const funded = !!p && p.balances.some((b) => (b.token.symbol === "tJQQQ" || b.token.symbol === "tUSDC") && b.amount > 0);
  const done = [funded || !!flags.wrote, !!flags.wrote, !!flags.reclaimed, !!flags.exercised];
  // Until the wallet and its saved progress are known, no step is offered: avoids a flash of step one.
  const known = ready && flagsLoaded && (!wallet || !!p || !!portfolio.error);
  const current = known ? done.indexOf(false) : -2;

  const written = p?.positions.find((x) => x.seriesId === flags.wrote);
  const bought = p?.positions.find((x) => x.seriesId === flags.bought);
  const boughtSeries = series.data?.series.find((s) => s.id === flags.bought);
  // Only needed while step four is waiting for a purchase.
  const book = useApi<OrderbookView>(current === 3 && !flags.bought && demo ? `/api/v1/series/${demo.id}/orderbook` : null, 5_000);
  // Buy up to half an option from the cheapest ask that will still hold at least 2 tUSDC worth when the order lands.
  const offer = demo && book.data?.asks
    .filter((a) => a.seller !== wallet?.address)
    .map((a) => ({ ask: a, left: sizeForExecution(BigInt(a.raw.qty), demo.halfLifeSec) }))
    .find((o) => (o.left * BigInt(o.ask.raw.price)) / UNIT >= 2n * UNIT);
  const ask = offer ? offer.ask : undefined;
  const buyQty = offer ? ((offer.left < BUY_QTY ? offer.left : BUY_QTY) / 100_000n) * 100_000n : 0n;
  const buyLabel = `Buy ${trim(toNumber(buyQty), 2)} options`;

  const getFunds = useFaucet();

  const write = async () => {
    if (!demo) return;
    const ok = await run("Write a call", (s) => actions.mintAndAsk(s, demo.id, WRITE.collateral, WRITE.price, WRITE.ttlSec));
    if (ok) setFlags({ ...flags, wrote: demo.id });
  };
  const reclaim = async () => {
    if (!flags.wrote) return;
    const ok = await run("Reclaim collateral", (s) => actions.reclaim(s, flags.wrote!));
    if (ok) setFlags({ ...flags, reclaimed: true });
  };
  const buy = async () => {
    if (!demo || !ask) return;
    const cost = (buyQty * BigInt(ask.raw.price)) / UNIT;
    const ok = await run(buyLabel, (s) => actions.fillAsk(s, BigInt(ask.orderId), buyQty, cost + 1n));
    if (ok) setFlags({ ...flags, bought: demo.id });
  };
  const exercise = async () => {
    if (!bought || !boughtSeries) return;
    // The balance keeps decaying until the transaction lands, so ask for what will still be there.
    const amount = sizeForExecution(BigInt(bought.raw.activeLong), boughtSeries.halfLifeSec);
    const ok = await run("Exercise", (s) => actions.exercise(s, boughtSeries.id, amount));
    if (ok) setFlags({ ...flags, exercised: true });
  };

  if (hidden) {
    return (
      <button type="button" onClick={() => setHidden(false)} className="self-start text-[13px] font-semibold text-royal underline decoration-line hover:decoration-peri">
        Show the four-step demo
      </button>
    );
  }

  const steps = [
    {
      title: "Get test funds",
      body: funded ? "Your wallet holds test tJQQQ and tUSDC." : "Creates a demo wallet if you have none, then sends 10 tJQQQ, 10,000 tUSDC and XLM for fees.",
      action: <Button variant="spark" size="sm" busy={pending === "Get test funds"} disabled={!!pending} onClick={getFunds}>{wallet ? "Get test funds" : "Create wallet and fund it"}</Button>,
    },
    {
      title: "Write a call",
      body: demo
        ? <>Locks 1 tJQQQ in {demo.ticker} and lists the option at 20 tUSDC. Its half-life is five minutes.</>
        : series.data
          ? "Waiting for a five-minute series. One is created automatically within a minute."
          : "Locks 1 tJQQQ in the five-minute series and lists the option at 20 tUSDC.",
      action: <Button variant="spark" size="sm" busy={pending === "Write a call"} disabled={!!pending || !demo || !funded} onClick={write}>Lock 1 tJQQQ and list</Button>,
    },
    {
      title: "Reclaim what decayed",
      body: written && portfolio.data ? (
        <>
          <LiveNum dp={7} className="font-medium text-orbit" value={() => {
            const d = decayMultiplier(elapsed(portfolio.data!, portfolio.at), written.halfLifeSec);
            return written.claimable.collateral + written.lockedCollateral * (1 - d);
          }} /> tJQQQ has unlocked so far and is yours to take back.
        </>
      ) : "As the option decays, the collateral behind the decayed part unlocks to you.",
      action: <Button variant="spark" size="sm" busy={pending === "Reclaim collateral"} disabled={!!pending || !written} onClick={reclaim}>Reclaim now</Button>,
    },
    {
      title: "Buy and exercise",
      body: flags.exercised
        ? <>You bought options from the book and exercised them: strike paid, tJQQQ delivered, with no oracle involved.</>
        : flags.bought && bought
        ? <>You hold <LiveNum dp={5} className="font-medium text-orbit" value={() => bought.activeLong * decayMultiplier(elapsed(portfolio.data!, portfolio.at), bought.halfLifeSec)} /> options. Exercise pays the strike and delivers tJQQQ, with no oracle involved.</>
        : ask
          ? <>Buys {trim(toNumber(buyQty), 2)} options at {num(ask.price)} tUSDC each from the book, then exercises them for tJQQQ at the 500 tUSDC strike.</>
          : "Buys half an option from the book, then exercises it physically.",
      action: flags.bought
        ? <Button variant="spark" size="sm" busy={pending === "Exercise"} disabled={!!pending || !bought} onClick={exercise}>Exercise</Button>
        : <Button variant="spark" size="sm" busy={!!pending && pending.startsWith("Buy")} disabled={!!pending || !ask} onClick={buy}>{ask ? buyLabel : book.data ? "Waiting for an ask" : "Reading the book"}</Button>,
    },
  ];

  return (
    <section aria-labelledby="demo-title" className="border border-line bg-white">
      <div className={cx("flex items-start justify-between gap-3 px-5 pt-4 sm:items-center", current === -1 && "max-sm:pb-4")}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id="demo-title" className="label-caps flex items-center gap-2.5"><span aria-hidden="true" className="size-[5px] bg-coral" />The whole lifecycle in four steps</h2>
          {current === -1 ? <Badge tone="ok">Complete</Badge> : current >= 0 && <span className="text-[13px] text-muted">Step {current + 1} of 4, on live Testnet contracts</span>}
        </div>
        <button type="button" onClick={() => setHidden(true)} className="shrink-0 text-[13px] font-medium text-muted underline decoration-line hover:text-orbit">Hide</button>
      </div>
      <ol className={cx("mt-4 grid gap-px overflow-hidden rounded-b-md border-t border-line bg-line md:grid-cols-2 xl:grid-cols-4", current === -1 && "max-sm:hidden")}>
        {steps.map((step, i) => {
          const state = done[i] ? "done" : i === current ? "current" : "todo";
          return (
            <li key={step.title} aria-current={state === "current" ? "step" : undefined}
              className={cx("flex flex-col gap-2.5 px-5 py-4 transition-colors duration-300", state === "current" ? "bg-[#fff8f4]" : "bg-white max-sm:hidden")}>
              <div className="flex items-center gap-2.5">
                <span className={cx("num grid size-6 place-items-center text-xs font-semibold",
                  state === "done" ? "bg-orbit text-white" : state === "current" ? "bg-spark text-orbit" : "border border-line text-muted")}>
                  {state === "done" ? <Icon.check className="size-3.5" /> : i + 1}
                </span>
                <h3 className={cx("text-sm font-semibold", state === "todo" && "text-muted")}>{step.title}</h3>
                {state === "done" && <span className="sr-only">(done)</span>}
              </div>
              <p className="text-[13px] leading-relaxed text-muted sm:min-h-[3.75rem]">{step.body}</p>
              {state === "current" && <div>{step.action}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
