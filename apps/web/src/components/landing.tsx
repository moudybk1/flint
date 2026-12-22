"use client";
// The marketing page. Its layout language: margins that hug the edge, a three-column
// grid made visible by dotted guides, squared boxes, small caps labels, chip buttons
// with an arrow square, one machined object that returns down the page, and gradient
// surfaces that hand over to one another.
//
// Motion: first-paint entrances are CSS; everything tied to scroll is GSAP and exists
// only when the visitor has not asked for reduced motion.
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import { Sculpture } from "@/components/sculpture";
import { CHART, cx, Icon } from "@/components/ui";
import { decayMultiplier, halfLifeWords } from "@/lib/decay-math";
import { CONTRACTS, contractUrl, DEPLOYMENT, txUrl } from "@/lib/deployment";
import { ago, duration, num, pct, tickTime, trim } from "@/lib/format";
import { elapsed, LiveNum, LiveText, onFrame, usePoll } from "@/lib/live";
import type { SeriesStatus, SeriesView } from "@/lib/types";

gsap.registerPlugin(ScrollTrigger, SplitText);

type Tone = "dark" | "light";

const LOGO: Record<Tone, string> = {
  dark: "/brand/flint-logo-horizontal-dark-surface-transparent.png",
  light: "/brand/flint-logo-horizontal-transparent.png",
};
const SHELL = "px-4 sm:px-6 lg:px-7";
const LABEL = "text-[11px] font-medium uppercase leading-none tracking-[0.09em]";
const H2 = "text-[clamp(2.5rem,4.72vw,4.75rem)] leading-[1.04] tracking-[-0.032em]";
const CHIP = cx(LABEL, "inline-flex h-8 items-center whitespace-nowrap px-2.5 backdrop-blur-md transition-colors duration-200 lg:h-[26px]");
const GHOST: Record<Tone, string> = {
  dark: "bg-white/10 text-white hover:bg-white/20 group-hover:bg-white/20",
  light: "bg-orbit/[0.07] text-orbit hover:bg-orbit/[0.14] group-hover:bg-orbit/[0.14]",
};
const SOLID: Record<Tone, string> = { dark: "bg-white text-orbit group-hover:bg-ice", light: "bg-orbit text-white group-hover:bg-royal" };
const GUIDE = { dark: "border-white/20", light: "border-orbit/20", mid: "border-haze/45" };

/** Stagger index for the CSS entrances. */
const i = (n: number) => ({ "--i": n }) as CSSProperties;
const clock = (sec: number) => (sec < 3_600 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}` : duration(sec));
/** Time left until a series next halves, counted from a read taken at `at`. */
const halvingIn = (d: SeriesView, at: number) => clock(d.halfLifeSec - ((d.seriesAgeSec - d.ageSec + elapsed(d, at)) % d.halfLifeSec));

/**
 * Runs `build` when scroll first brings `trigger` to the foot of the viewport. Hidden start
 * states are only ever set here, so a page that is never scrolled (print, a full-page
 * capture) shows everything.
 */
const onArrive = (trigger: gsap.DOMTarget, build: () => void) =>
  ScrollTrigger.create({ trigger, start: "top bottom", once: true, onEnter: build });

/** Scrubs a timeline forward with scroll and never back: what has been drawn stays drawn. */
const drawWithScroll = (trigger: string, start: string, end: string, tl: gsap.core.Timeline) =>
  ScrollTrigger.create({
    trigger, start, end,
    onUpdate: (self) => void (self.progress > tl.progress() && gsap.to(tl, { progress: self.progress, duration: 0.6, ease: "power2.out", overwrite: true })),
  });

/** Scroll-driven motion, built only when motion is welcome and reverted on unmount. */
function useMotion(scope: RefObject<HTMLElement | null>, build: () => void | (() => void)) {
  const fn = useRef(build);
  fn.current = build;
  useEffect(() => {
    const mm = gsap.matchMedia(scope);
    mm.add("(prefers-reduced-motion: no-preference)", () => fn.current());
    return () => mm.revert();
  }, [scope]);
}

// --- Parts ------------------------------------------------------------------------

/** The arrow square that closes a chip. The arrow leaves and re-enters on hover. */
const Arrow = ({ className }: { className?: string }) => (
  <span aria-hidden="true" className={cx("relative grid size-8 shrink-0 place-items-center overflow-hidden backdrop-blur-md transition-colors duration-200 lg:size-[26px]", className)}>
    <Icon.arrowRight className="size-3.5 transition-transform duration-500 ease-expo group-hover:translate-x-7" />
    <Icon.arrowRight className="absolute size-3.5 -translate-x-7 transition-transform duration-500 ease-expo group-hover:translate-x-0" />
  </span>
);

/** A chip link. `tone` is the surface it sits on. */
function Action({ href, children, tone = "dark", solid = false, spark = solid, arrow = true, className }: {
  href: string;
  children: ReactNode;
  tone?: Tone;
  /** Filled label box: the primary action. */
  solid?: boolean;
  /** Coral arrow square. */
  spark?: boolean;
  arrow?: boolean;
  className?: string;
}) {
  const external = href.startsWith("http");
  const body = (
    <>
      <span className={cx(CHIP, solid ? SOLID[tone] : GHOST[tone])}>{children}</span>
      {arrow && <Arrow className={spark ? "bg-coral text-orbit group-hover:bg-apricot" : GHOST[tone]} />}
      {external && <span className="sr-only"> (opens in a new tab)</span>}
    </>
  );
  const cls = cx("group inline-flex gap-px", className);
  return external || href.startsWith("#")
    ? <a href={href} className={cls} {...(external && { target: "_blank", rel: "noreferrer" })}>{body}</a>
    : <Link href={href} className={cls}>{body}</Link>;
}

const Marker = ({ className }: { className?: string }) => <span aria-hidden="true" className={cx("block size-[5px] bg-coral", className)} />;

function SectionLabel({ children, as: As = "p", className }: { children: ReactNode; as?: "p" | "h2"; className?: string }) {
  return (
    <div className={className}>
      <Marker />
      <As className={cx(LABEL, "mt-4")}>{children}</As>
    </div>
  );
}

/** The page's three-column grid, made visible. */
const Guides = ({ tone }: { tone: keyof typeof GUIDE }) => (
  <div aria-hidden="true" data-guides className={cx(SHELL, "pointer-events-none absolute inset-0 hidden grid-cols-3 gap-7 lg:grid")}>
    {[0, 1, 2].map((n) => <span key={n} className={cx("border-dotted", GUIDE[tone], n > 0 && "border-l", n < 2 && "border-r")} />)}
  </div>
);

const No = ({ n, tone = "light" }: { n: number; tone?: Tone }) => (
  <span className={cx("num inline-flex h-[18px] shrink-0 items-center gap-1.5 px-1.5 text-[10px]", tone === "light" ? "bg-orbit/[0.08] text-orbit" : "bg-white/10 text-white")}>
    <span aria-hidden="true" className="size-[3px] bg-current" />
    {String(n).padStart(2, "0")}
  </span>
);

const GLYPHS = {
  lock: <><rect x="14" y="26" width="36" height="26" /><path d="M22 26v-7a10 10 0 0 1 20 0v7" /><circle cx="32" cy="39" r="4" /></>,
  book: <path d="M10 16h44M10 27h33M10 38h23M10 49h13" />,
  halve: <><circle cx="32" cy="32" r="21" /><path d="M32 11v42M32 21a11 11 0 0 1 0 22" /></>,
  release: <><circle cx="32" cy="32" r="8" /><path d="M3 32h15M46 32h15M10 25l-7 7 7 7M54 25l7 7-7 7" /></>,
  premium: <><circle cx="24" cy="32" r="15" /><circle cx="40" cy="32" r="15" /></>,
  unlock: <><rect x="14" y="28" width="36" height="24" /><path d="M22 28v-8a10 10 0 0 1 19-4" /><circle cx="32" cy="40" r="4" /></>,
  floor: <path d="M8 10v44h48M8 42h22l22-28" />,
  deliver: <><rect x="6" y="22" width="20" height="20" /><rect x="38" y="22" width="20" height="20" /><path d="M24 12h16l-4-4M40 52H24l4 4" /></>,
};

/** Line art, drawn at one weight. */
const Glyph = ({ name, className }: { name: keyof typeof GLYPHS; className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="square" aria-hidden="true" className={cx("shrink-0", className)}>
    {GLYPHS[name]}
  </svg>
);

// --- Page -------------------------------------------------------------------------

type Live = { all?: SeriesView[]; demo?: SeriesView; at: number };

export function Landing() {
  const api = usePoll<{ series: SeriesView[] }>("/api/v1/series", 6_000);
  const all = api.data?.series;
  const demo = all?.find((s) => s.demo) ?? all?.find((s) => !s.retired && s.status === "active");
  const live: Live = { all, demo, at: api.at };
  const latest = useRef(live);
  latest.current = live;

  const root = useRef<HTMLDivElement>(null);
  // 0..1 as the hero scrolls away. The object turns with it.
  const scatter = useRef(0);

  /** Share of the demo series that is still a live claim, right now. */
  const share = () => {
    const { demo: d, at } = latest.current;
    return d ? d.decayFactor * decayMultiplier(elapsed(d, at), d.halfLifeSec) : 1;
  };

  useMotion(root, () => {
    const lenis = new Lenis({ anchors: true, lerp: 0.11 });
    lenis.on("scroll", ScrollTrigger.update);
    const raf = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const hero = { trigger: "[data-hero]", start: "top top", end: "bottom 30%" };
    ScrollTrigger.create({ ...hero, onUpdate: (self) => (scatter.current = self.progress) });
    // ponytail: read once. Below 768px the hero is a tall stack, so its parts stay put; a resize across that width needs a reload to switch.
    if (innerWidth >= 768) {
      gsap.to("[data-hero-copy]", { yPercent: -14, opacity: 0, ease: "none", scrollTrigger: { ...hero, end: "bottom 55%", scrub: true } });
      gsap.to("[data-hero-foot]", { y: -28, opacity: 0, ease: "none", scrollTrigger: { ...hero, end: "bottom 72%", scrub: true } });
      gsap.to("[data-hero-stage]", { yPercent: 14, ease: "none", scrollTrigger: { ...hero, end: "bottom top", scrub: true } });
    }

    // Headings rise line by line from behind their own baseline.
    gsap.utils.toArray<HTMLElement>("[data-split]").forEach((el) => {
      onArrive(el, () => {
        SplitText.create(el, {
          type: "lines", mask: "lines", linesClass: "line", autoSplit: true,
          onSplit: (self) => gsap.from(self.lines, { yPercent: 108, duration: 1, ease: "expo.out", stagger: 0.09, scrollTrigger: { trigger: el, start: "top 92%", once: true } }),
        });
      });
    });
    // One callback on purpose: with `once`, a fling past both ends of a trigger fires onEnter and
    // then kills it before onLeave, which would leave a block hidden for good.
    ScrollTrigger.batch("[data-reveal]", {
      start: "top bottom", once: true,
      onEnter: (els) => gsap.fromTo(els, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.8, delay: 0.1, ease: "expo.out", stagger: 0.08, overwrite: true }),
    });
    // The column guides are drawn downwards as each section arrives.
    gsap.utils.toArray<HTMLElement>("[data-guides]").forEach((el) => {
      onArrive(el, () => {
        gsap.fromTo(el.children, { clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.8, ease: "expo.out", stagger: 0.12, scrollTrigger: { trigger: el, start: "top 85%", once: true } });
      });
    });
    // The statement is read in by the scroll, a word at a time.
    onArrive("[data-words]", () => {
      const split = SplitText.create("[data-words]", { type: "words" });
      gsap.fromTo(split.words, { opacity: 0.3 }, { opacity: 1, ease: "none", stagger: 0.1, scrollTrigger: { trigger: "[data-words]", start: "top 80%", end: "top 24%", scrub: 0.5 } });
    });

    // Live rows arrive after the first layout; keep the scroll positions honest.
    // Deferred, because refreshing inside the observer callback would resize what it observes.
    let height = root.current?.offsetHeight ?? 0;
    let refresh: ReturnType<typeof setTimeout>;
    const sized = new ResizeObserver(() => {
      const next = root.current?.offsetHeight ?? 0;
      if (next === height) return;
      height = next;
      clearTimeout(refresh);
      refresh = setTimeout(() => ScrollTrigger.refresh(), 160);
    });
    if (root.current) sized.observe(root.current);

    return () => {
      clearTimeout(refresh);
      sized.disconnect();
      gsap.ticker.remove(raf);
      lenis.destroy();
      scatter.current = 0;
    };
  });

  return (
    <div ref={root} id="top" className="overflow-x-clip">
      <Header />
      <main>
        <Hero live={live} share={share} scatter={scatter} />
        <Mechanism />
        <Guarantees />
        <Interlude />
        <Statement />
        <Sides live={live} />
        <Proof live={live} />
        <Faq />
      </main>
      <Footer live={live} share={share} />
    </div>
  );
}

// --- Header -----------------------------------------------------------------------

const NAV = [["#mechanism", "Mechanism"], ["#guarantees", "Guarantees"], ["#sides", "Writers & buyers"], ["#proof", "Proof"], ["#faq", "FAQ"]];

function Header() {
  // The header has no surface of its own: it takes its ink from whatever block is under it.
  const [tone, setTone] = useState<Tone>("dark");
  useEffect(() => {
    const on = () => {
      let next: Tone = "dark";
      // Blocks are in page order, so the last one that has reached the header is the one under it.
      for (const el of document.querySelectorAll<HTMLElement>("[data-tone]")) {
        if (el.getBoundingClientRect().top > 36) break;
        next = el.dataset.tone as Tone;
      }
      setTone(next);
    };
    on();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => {
      removeEventListener("scroll", on);
      removeEventListener("resize", on);
    };
  }, []);
  return (
    <header className={cx("fixed inset-x-0 top-0 z-40", tone === "dark" && "on-indigo")}>
      {/* No surface, only a blur that fades out downwards: what scrolls under the header dissolves instead of colliding with it. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-24 backdrop-blur-md [mask-image:linear-gradient(180deg,black_0%,black_45%,transparent_100%)]" />
      <div className={cx(SHELL, "flex h-14 items-center justify-between gap-4")}>
        <Link href="/" aria-label="Flint Protocol, home" className="enter relative -ml-[22px] block aspect-[1600/480] h-10 shrink-0">
          {(["dark", "light"] as const).map((t) => (
            <Image key={t} src={LOGO[t]} alt="" fill sizes="140px" priority className={cx("transition-opacity duration-300", tone === t ? "opacity-100" : "opacity-0")} />
          ))}
        </Link>
        <nav aria-label="Page sections" className="enter flex gap-px" style={i(1)}>
          {NAV.map(([href, label]) => <a key={href} href={href} className={cx(CHIP, GHOST[tone], "max-lg:hidden")}>{label}</a>)}
          <Action href="/app" tone={tone} spark>Launch terminal</Action>
        </nav>
      </div>
    </header>
  );
}

// --- Hero -------------------------------------------------------------------------

/** A legend entry beside the object: which enamel is which, with its live figure. */
function Tag({ label, swatch, children, className, style }: { label: string; swatch: string; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx("enter flex items-start gap-2.5 bg-orbit/45 px-2.5 py-2.5 backdrop-blur-md md:absolute", className)} style={style}>
      <span aria-hidden="true" className={cx("mt-px size-[7px] shrink-0", swatch)} />
      <div>
        <p className={cx(LABEL, "whitespace-nowrap text-ice max-sm:text-[10px] max-sm:tracking-[0.05em]")}>{label}</p>
        <p className="num mt-2 text-[15px] leading-none text-white">{children}</p>
      </div>
    </div>
  );
}

function Hero({ live, share, scatter }: { live: Live; share: () => number; scatter: RefObject<number> }) {
  const d = live.demo;
  const nextHalving = () => (d ? halvingIn(d, live.at) : "");
  return (
    <section data-hero data-tone="dark" className="on-indigo bg-dusk relative isolate overflow-hidden text-white">
      <div className={cx(SHELL, "flex flex-col pb-5 pt-[clamp(5.5rem,16svh,10rem)] md:min-h-[max(100svh,700px)] lg:pb-7")}>
        <div data-hero-copy className="relative z-10">
          <h1 className="text-[clamp(2.625rem,5.6vw,5.75rem)] leading-[0.98] tracking-[-0.035em]">
            <span className="block overflow-hidden pb-[0.14em]"><span className="enter-rise">Perpetual RWA Options.</span></span>
            <span className="-mt-[0.14em] block overflow-hidden pb-[0.14em]"><span className="enter-rise" style={i(1)}>Zero Liquidations.</span></span>
          </h1>
          <div className="enter mt-6 flex flex-col items-start gap-px lg:mt-8" style={i(4)}>
            <Action href="/app" solid>Launch the terminal</Action>
            <Action href="#mechanism" arrow={false}>See how decay works</Action>
          </div>
        </div>

        {/* The object. It hangs right of centre from tablet width up; on a phone it sits in the flow. */}
        <div data-hero-stage className="relative -mx-[4%] mt-6 h-[min(108vw,60svh)] w-[108%] md:absolute md:left-[75%] md:top-[47%] md:mx-0 md:mt-0 md:aspect-square md:h-[min(84svh,54vw)] md:w-auto md:-translate-x-1/2 md:-translate-y-1/2">
          <Sculpture share={share} turn={() => scatter.current * 0.3} className="absolute inset-0 size-full"
            label="The Flint emblem as a chrome instrument: two orbit rings about a four-point spark. The coral strip in the outer ring runs along the share of the option that is still a live claim; the periwinkle strip in the inner ring runs along the share unlocked to its writer." />
          <div className="absolute inset-x-[4%] bottom-0 grid grid-cols-2 gap-px md:static md:block">
            <Tag label="Live claim" swatch="bg-coral" className="md:left-[66%] md:top-[9%]" style={i(8)}>
              {d ? <LiveNum dp={4} suffix="%" movingClass="text-haze" value={() => share() * 100} /> : "…"}
            </Tag>
            <Tag label="Unlocked to writers" swatch="bg-[#8b93ff]" className="md:right-[80%] md:top-[80%]" style={i(10)}>
              {d ? <LiveNum dp={4} suffix="%" movingClass="text-haze" value={() => (1 - share()) * 100} /> : "…"}
            </Tag>
          </div>
        </div>

        <div data-hero-foot className="relative z-10 mt-8 grid items-end gap-x-7 gap-y-8 md:mt-auto md:grid-cols-2 lg:grid-cols-3">
          <div className="enter md:max-lg:hidden" style={i(5)}>
            <p className={LABEL}>Live on</p>
            <p className="mt-3 text-[19px] leading-none tracking-[-0.01em]">Stellar Testnet</p>
          </div>
          <p className="enter max-w-[26rem] text-[clamp(1.0625rem,1.4vw,1.25rem)] leading-[1.3] tracking-[-0.01em] max-md:order-first" style={i(6)}>
            Liquidation-free perpetual options for Stellar RWAs. 100% physically backed, zero margin, zero oracle settlement risk.
          </p>
          <Link href={d ? `/app/trade?series=${d.id}` : "/app/trade"} aria-label={d ? `Trade the live series ${d.ticker}` : "Open the trading terminal"}
            className="enter group relative block bg-orbit/50 p-4 backdrop-blur-md transition-colors duration-300 hover:bg-orbit/70 lg:ml-auto lg:w-full lg:max-w-[27rem]" style={i(7)}>
            <Marker className="absolute -left-px -top-px" />
            <span className="flex items-center justify-between gap-4">
              <span className={cx(LABEL, "flex items-center gap-2")}>
                <span className="size-1.5 rounded-full bg-apricot [animation:pulse-dot_2.4s_ease-out_infinite]" />
                Live series
              </span>
              <span className={cx(LABEL, "text-ice")}><LiveText value={() => (d ? `Read ${ago(elapsed(d, live.at))}` : "Reading Testnet")} /></span>
            </span>
            <span className="mt-5 flex items-end justify-between gap-4">
              <span>
                <span className="num block text-[17px] leading-none">{d ? <>{d.ticker} <span className="text-haze">#{d.id}</span></> : "…"}</span>
                <span className="mt-3 block text-[13px] leading-snug text-ice">
                  {d ? <>Halves every {halfLifeWords(d.halfLifeSec)}, next in <LiveText className="num text-white" value={nextHalving} />. {d.bestAsk === null ? "No asks resting." : <>Best ask <span className="num text-white">{num(d.bestAsk)} {d.quote.symbol}</span>.</>}</> : "Reading the contracts on Testnet."}
                </span>
              </span>
              <Arrow className="bg-white/10 text-white group-hover:bg-coral group-hover:text-orbit" />
            </span>
          </Link>
        </div>
      </div>
    </section>
  );
}

// --- Mechanism --------------------------------------------------------------------

const SPAN = 5; // half-lives on the chart
const curve = (f: (t: number) => number) =>
  Array.from({ length: 101 }, (_, n) => `${n ? "L" : "M"}${n} ${(100 - f((SPAN * n) / 100) * 100).toFixed(2)}`).join("");
const LIVE_CURVE = curve((t) => 2 ** -t);
const UNLOCKED_CURVE = curve((t) => 1 - 2 ** -t);
const UNITS = [{ sec: 604_800, label: "7-day series" }, { sec: 300, label: "5-minute demo" }];
const STEPS: { title: string; body: string; glyph: keyof typeof GLYPHS }[] = [
  { title: "Write", glyph: "lock", body: "Lock one tJQQQ and mint one call against it. The collateral is in the vault before the option exists." },
  { title: "Sell", glyph: "book", body: "List it on the on-chain ask book. The premium is yours the moment a buyer fills." },
  { title: "Halve", glyph: "halve", body: "Every half-life the option halves, and the collateral behind that half unlocks to you." },
  { title: "Reclaim or exercise", glyph: "release", body: "Take back what has unlocked. The holder can pay the strike for what is still live, any day." },
];

function Mechanism() {
  const scope = useRef<HTMLElement>(null);
  const [t, setT] = useState(1);
  const [unit, setUnit] = useState(UNITS[0]);
  const touched = useRef(false);
  const liveShare = 2 ** -t;
  const at = unit.sec === 300 ? duration(t * unit.sec) : `${trim(t * 7, 1)} days`;

  useMotion(scope, () => {
    onArrive("[data-chart]", () => {
      const drawn = gsap.timeline({ paused: true })
        .from("[data-curves]", { clipPath: "inset(-4px 100% -4px -4px)", ease: "none", duration: 1 })
        .from("[data-marker]", { opacity: 0, duration: 0.2 }, 0.85);
      drawWithScroll("[data-chart]", "top 85%", "top 35%", drawn);
    });
    // Once drawn, the marker walks the first half-life on its own, to show that it moves.
    const walk = { v: 0 };
    let tween: gsap.core.Tween | undefined;
    ScrollTrigger.create({
      trigger: "[data-chart]", start: "top 42%", once: true,
      onEnter: () => {
        if (!touched.current) tween = gsap.to(walk, { v: 1, duration: 2.6, ease: "power2.inOut", onUpdate: () => void (touched.current || setT(walk.v)) });
      },
    });
    return () => tween?.kill();
  });

  return (
    <section ref={scope} id="mechanism" data-tone="light" className="bg-sky relative">
      <Guides tone="light" />
      <div className={cx(SHELL, "relative grid gap-x-7 gap-y-10 pb-5 pt-24 lg:min-h-[max(100svh,780px)] lg:grid-cols-3 lg:pt-[4.5rem]")}>
        <div className="flex flex-col justify-between gap-10 lg:pb-8 lg:pt-10">
          <div>
            <Marker />
            <h2 data-split className={cx(H2, "mt-6")}>Half-life, not expiry.</h2>
          </div>
          <p data-reveal className="max-w-[25rem] text-[15px] leading-relaxed text-orbit/80">
            A Flint option has no expiry date. It loses half of what is left every half-life, and whatever has decayed is collateral its writer can take back at any moment.
          </p>
        </div>

        <div data-reveal className="on-indigo bg-panel flex flex-col p-4 text-white lg:p-5">
          <dl className="grid grid-cols-2 border-b border-dotted border-white/25 pb-4">
            <div>
              <dt className={cx(LABEL, "flex items-center gap-2 text-ice")}><span className="size-[7px]" style={{ background: CHART.live }} />Live claim</dt>
              <dd className="mt-3.5 text-[clamp(1.75rem,2.5vw,2.75rem)] leading-none tracking-[-0.03em]">{pct(liveShare)}</dd>
            </div>
            <div className="border-l border-dotted border-white/25 pl-4">
              <dt className={cx(LABEL, "flex items-center gap-2 text-ice")}><span className="size-[7px]" style={{ background: CHART.unlocked }} />Unlocked</dt>
              <dd className="mt-3.5 text-[clamp(1.75rem,2.5vw,2.75rem)] leading-none tracking-[-0.03em]">{pct(1 - liveShare)}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
            <p className={cx(LABEL, "text-ice")}>After <span className="num ml-1.5 text-white">{at}</span> <span className="num ml-1.5 text-haze">{t.toFixed(2)} half-lives</span></p>
            <fieldset className="flex gap-px">
              <legend className="sr-only">Half-life shown on the time axis</legend>
              {UNITS.map((u) => (
                <label key={u.sec} className={cx(LABEL, "inline-flex h-8 cursor-pointer items-center px-2.5 transition-colors duration-200 has-focus-visible:outline-2 has-focus-visible:outline-apricot lg:h-[26px]", u === unit ? "bg-white text-orbit" : "bg-white/10 text-white hover:bg-white/20")}>
                  <input type="radio" name="half-life" className="sr-only" checked={u === unit} onChange={() => setUnit(u)} />
                  {u.label}
                </label>
              ))}
            </fieldset>
          </div>

          <div data-chart className="relative mt-2 min-h-[240px] flex-1">
            {Array.from({ length: SPAN + 1 }, (_, k) => <span key={k} aria-hidden="true" className="absolute inset-y-0 border-l border-dotted border-white/25" style={{ left: `${(k / SPAN) * 100}%` }} />)}
            <svg data-curves viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible" style={{ clipPath: "inset(-4px 0% -4px -4px)" }}>
              <path d={`${LIVE_CURVE}L100 100L0 100Z`} fill={CHART.live} fillOpacity="0.1" />
              <path d={UNLOCKED_CURVE} fill="none" stroke={CHART.unlocked} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              <path d={LIVE_CURVE} fill="none" stroke={CHART.live} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <span aria-hidden="true" className={cx(LABEL, "absolute right-1.5 top-[8%] text-ice")}>Unlocked</span>
            <span aria-hidden="true" className={cx(LABEL, "absolute bottom-[8%] right-1.5 text-ice")}>Live claim</span>
            <input type="range" min={0} max={SPAN} step={0.01} value={t} className="scrub peer absolute inset-0 z-10 size-full"
              aria-label="Time since the option was written, in half-lives"
              aria-valuetext={`${trim(t, 2)} half-lives: ${pct(liveShare)} still a live claim, ${pct(1 - liveShare)} unlocked to the writer`}
              onPointerDown={() => (touched.current = true)} onKeyDown={() => (touched.current = true)}
              onChange={(e) => { touched.current = true; setT(Number(e.target.value)); }} />
            <div data-marker aria-hidden="true" className="pointer-events-none absolute inset-y-0 peer-focus-visible:[&>i]:outline-2 peer-focus-visible:[&>i]:outline-apricot" style={{ left: `${(t / SPAN) * 100}%` }}>
              <span className="absolute inset-y-0 border-l border-dashed border-white/80" />
              <span className="absolute size-[9px] -translate-x-1/2 -translate-y-1/2 ring-2 ring-orbit" style={{ top: `${(1 - liveShare) * 100}%`, background: CHART.live }} />
              <span className="absolute size-[9px] -translate-x-1/2 -translate-y-1/2 ring-2 ring-orbit" style={{ top: `${liveShare * 100}%`, background: CHART.unlocked }} />
              <i className="absolute -bottom-3 grid size-6 -translate-x-1/2 place-items-center bg-white text-orbit outline-offset-2">
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5.5 5-3 3 3 3M10.5 5l3 3-3 3" /></svg>
              </i>
            </div>
          </div>
          <div aria-hidden="true" className="num relative mt-5 h-4 text-[10px] text-haze">
            {Array.from({ length: SPAN + 1 }, (_, k) => (
              <span key={k} className={cx("absolute", k === 0 ? "" : k === SPAN ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${(k / SPAN) * 100}%` }}>{tickTime(k * unit.sec)}</span>
            ))}
          </div>
          <p className="mt-4 text-[13px] leading-relaxed text-ice">
            Lock 100 tJQQQ and <span className="num text-white">{num((1 - liveShare) * 100)}</span> of it is yours to reclaim by now. Drag the chart, or focus it and use the arrow keys.
          </p>
          <Link href="/app" className="group mt-4 flex gap-px">
            <span className={cx(CHIP, GHOST.dark, "flex-1")}>Try it in the terminal</span>
            <Arrow className={GHOST.dark} />
          </Link>
        </div>

        <ol className="grid gap-px lg:grid-rows-4">
          {STEPS.map((step, n) => (
            <li key={step.title} data-reveal className="flex justify-between gap-4 bg-white/55 p-4 backdrop-blur-sm lg:p-5">
              <div className="flex flex-col items-start">
                <No n={n + 1} />
                <h3 className="mt-auto pt-7 text-[22px] leading-tight tracking-[-0.02em]">{step.title}</h3>
                <p className="mt-2 max-w-[32ch] text-pretty text-[13px] leading-relaxed text-orbit/75">{step.body}</p>
              </div>
              <Glyph name={step.glyph} className="size-20 text-orbit xl:size-24" />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// --- Guarantees -------------------------------------------------------------------

const REFUSALS = [
  { term: "Liquidation", instead: "100% physically backed", body: "Every option is backed one for one by the asset it delivers, locked in the vault before the option exists. Nothing is borrowed, so there is nothing to liquidate." },
  { term: "Margin calls", instead: "Zero margin", body: "A writer posts the full collateral once. A buyer pays the premium once. Neither owes anything more, whatever the price does next." },
  { term: "Expiry cliffs", instead: "Continuous half-life decay", body: "There is no expiry date. The claim halves on a fixed clock, so there is no position to roll and no closing auction to be caught in." },
  { term: "Oracle settlement", instead: "Physical exercise", body: "To exercise, pay the strike and receive the asset. No price feed is read, so a stale or manipulated oracle cannot move a payout, and exercise works while markets are closed." },
  { term: "Socialised losses", instead: "Per-series isolation", body: "Each series keeps its own vault and its own books. When the issuer clawed back 30% of one Testnet series, that series took the write-down and every other series kept paying in full." },
];

function Guarantees() {
  const scope = useRef<HTMLElement>(null);
  // null: scroll is not being followed, so every row is at full strength. -1: followed, none reached yet.
  const [active, setActive] = useState<number | null>(null);
  const shown = useRef(active);
  shown.current = active;

  useMotion(scope, () => {
    const rows = gsap.utils.toArray<HTMLElement>("[data-refusal]");
    // The strike is drawn through the word as its row comes up the screen.
    rows.forEach((el) => gsap.fromTo(el.querySelector("[data-strike]"), { scaleX: 0 }, { scaleX: 1, ease: "none", scrollTrigger: { trigger: el, start: "top 76%", end: "top 54%", scrub: 0.4 } }));
    // The active row is the last one to have crossed the reading line. Read from positions, so a fling cannot leave it stale.
    const read = () => setActive(rows.reduce((last, el, n) => (el.getBoundingClientRect().top <= innerHeight * 0.64 ? n : last), -1));
    read();
    ScrollTrigger.create({ trigger: scope.current, start: "top bottom", end: "bottom top", onUpdate: read });
    return () => setActive(null);
  });

  return (
    <section ref={scope} id="guarantees" data-tone="light" className="bg-nightfall relative">
      <i aria-hidden="true" data-tone="dark" className="absolute top-[22rem]" />
      <Guides tone="mid" />
      <div className={cx(SHELL, "relative grid gap-x-7 lg:grid-cols-3")}>
        <div className="lg:col-span-2">
          <div className="h-[34rem] pt-24 lg:pt-28">
            <SectionLabel>Guarantees</SectionLabel>
            <h2 data-split className={cx(H2, "mt-5 max-w-[13em]")}>Five things that cannot happen to you here.</h2>
          </div>
          <div className="on-indigo pb-20 text-white lg:pb-28">
            <p data-reveal className="max-w-[34rem] pb-10 text-[17px] leading-[1.4]">The contracts have no code path for any of them. This is what they do in its place.</p>
            <ul>
              {REFUSALS.map((r, n) => (
                <li key={r.term} data-refusal
                  className={cx("grid gap-x-7 gap-y-4 border-t border-dotted border-white/30 py-9 transition-opacity duration-500 sm:grid-cols-2 lg:py-12", active !== null && active !== n && "opacity-40")}>
                  <div>
                    <p className={cx(LABEL, "text-haze")}>
                      <span className="sr-only">No </span>
                      <span className="relative inline-block">
                        {r.term}
                        <span data-strike aria-hidden="true" className="absolute -inset-x-1 top-1/2 h-px origin-left bg-coral" />
                      </span>
                    </p>
                    <h3 className="mt-5 max-w-[11em] text-[clamp(1.5rem,2vw,2.125rem)] leading-[1.08] tracking-[-0.025em]">{r.instead}</h3>
                  </div>
                  <p className="max-w-[42ch] text-pretty text-sm leading-relaxed text-ice sm:pt-8">{r.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* The object stays while the list passes: it turns, and its enamel grows by a fifth, at each row. */}
        <div className="max-lg:hidden">
          <div className="sticky top-0 flex h-svh items-center justify-center">
            <div className="aspect-square w-[128%] shrink-0">
              <Sculpture className="size-full"
                share={() => (shown.current === null ? 1 : (shown.current + 1) / REFUSALS.length)}
                turn={() => (shown.current === null ? 0 : (shown.current + 1) * 0.2)}
                label="The chrome emblem again. It turns, and its coral strip grows by a fifth, as each guarantee is reached." />
            </div>
            {active !== null && (
              <p className={cx(LABEL, "absolute bottom-5 left-0 flex items-center gap-2.5 bg-orbit/70 px-2.5 py-2 text-white backdrop-blur-md")}>
                <span className="num">{String(active + 1).padStart(2, "0")} / {String(REFUSALS.length).padStart(2, "0")}</span>
                <span className="text-haze">in place</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// --- Interlude --------------------------------------------------------------------

const CORNERS = ["-left-[3px] -top-[3px]", "-right-[3px] -top-[3px]", "-bottom-[3px] -left-[3px]", "-bottom-[3px] -right-[3px]"];

function Interlude() {
  return (
    <section data-tone="dark" className="on-indigo bg-night text-white">
      <div className={cx(SHELL, "pb-5")}>
        <div className="relative grid gap-10 border border-dotted border-white/30 p-5 lg:min-h-[max(80svh,36rem)] lg:grid-cols-2 lg:p-10">
          {CORNERS.map((c) => <Marker key={c} className={cx("absolute", c)} />)}
          <div className="flex flex-col justify-between gap-14">
            <Image src="/brand/flint-icon-256x256-transparent.png" alt="" width={256} height={256} className="size-14" />
            <div>
              <h2 data-reveal className="text-[clamp(1.75rem,3vw,3.5rem)] leading-[1.08] tracking-[-0.035em]">
                Write a call. Watch it halve. <span className="text-white/50">Take your collateral back.</span>
              </h2>
              <p data-reveal className="mt-6 max-w-[46ch] text-sm leading-relaxed text-ice">
                The guided demo runs the whole lifecycle on Testnet in four clicks, with a wallet created in your browser. Nothing to install and no real funds.
              </p>
            </div>
            <div data-reveal className="flex flex-wrap gap-1.5">
              <Action href="/app" solid>Launch the terminal</Action>
              <Action href="/app/audit" arrow={false}>Read the solvency audit</Action>
            </div>
          </div>
          {/* The object as a drawing of its own edges. */}
          <div className="relative mx-auto aspect-square w-full max-w-[36rem] self-center">
            <Sculpture wire share={() => 1} className="size-full" label="A line drawing of the same emblem: two orbit rings about a four-point spark." />
            <Marker className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
          </div>
        </div>
      </div>
    </section>
  );
}

// --- Statement --------------------------------------------------------------------

function Statement() {
  return (
    <section data-tone="dark" className="on-indigo bg-daybreak relative text-white">
      <i aria-hidden="true" data-tone="light" className="absolute top-[66%]" />
      <div className={cx(SHELL, "min-h-[max(100svh,46rem)] pb-48 pt-24 lg:pt-28")}>
        <div className="flex items-start justify-between gap-4">
          <SectionLabel as="h2">One vault, two sides</SectionLabel>
          <Action href="/app/trade">Open the book</Action>
        </div>
        <p data-words className="mt-7 max-w-[25em] text-[clamp(1.5rem,3.05vw,2.875rem)] leading-[1.22] tracking-[-0.022em]">
          A Flint option is one vault seen from both sides. The writer locks the asset once and is paid the premium up front. The buyer holds a claim on that asset and can never lose more than the premium.
        </p>
      </div>
    </section>
  );
}

// --- Writers and buyers -----------------------------------------------------------

const STATUS: Record<SeriesStatus, [string, string]> = {
  active: ["bg-ok", "Active"],
  settlement_only: ["bg-warn", "Settlement only"],
  clawback_paused: ["bg-alert", "Paused after clawback"],
};

function Sides({ live }: { live: Live }) {
  // The long-dated series is the one a real writer would use.
  const s = live.all?.find((x) => x.halfLifeSec >= 86_400 && x.status === "active" && x.bestAsk !== null) ?? live.demo;
  const rows = live.all?.filter((x) => !x.retired);
  const inTheMoney = s && s.refPrice !== null ? Math.max(0, s.isCall ? s.refPrice - s.strike : s.strike - s.refPrice) : null;
  // The first and third titles are the brand kit's approved lines, verbatim.
  const items: { side: string; glyph: keyof typeof GLYPHS; title: string; body: string; figure?: [string, ReactNode] }[] = [
    {
      side: "Writers", glyph: "premium", title: "Earn option premiums on top of your Blend & treasury APY.",
      body: "The premium is paid up front, in the quote token, when your ask fills. Idle collateral can sit in a yield venue; on Testnet that venue is a mock paying 5% APY.",
      figure: [s ? `Best ask on ${s.ticker}, now` : "Best ask, now", !s ? "Reading Testnet" : s.bestAsk === null ? "No asks resting" : `${num(s.bestAsk)} ${s.quote.symbol} per option · ${num(s.askDepth)} on offer`],
    },
    { side: "Writers", glyph: "unlock", title: "Collateral unlocks as the option decays.", body: "Reclaim what has unlocked whenever you like, in one transaction, without closing the position." },
    {
      side: "Buyers", glyph: "floor", title: "Capped downside. Exercise physically — even on weekends.",
      body: "The most a buyer can lose is the premium paid. There is no margin to top up and nothing to liquidate.",
      figure: [s ? `Exercise value on ${s.ticker}, now` : "Exercise value, now", !s ? "Reading Testnet" : inTheMoney === null ? `Strike ${num(s.strike)} ${s.quote.symbol}` : `${num(inTheMoney)} ${s.quote.symbol} per option · advisory reference ${num(s.refPrice!)}`],
    },
    { side: "Buyers", glyph: "deliver", title: "Exercise is a delivery, not a price bet.", body: "Pay the strike and the asset comes to you from the vault. No price feed is consulted, and what you hold halves every half-life, so sooner is worth more." },
  ];
  return (
    <section id="sides" data-tone="light" className="bg-morning relative -mt-px">
      <Guides tone="light" />
      <div className={cx(SHELL, "relative flex items-start justify-between gap-4 pt-20")}>
        <SectionLabel as="h2">Writers and buyers</SectionLabel>
        <Action href="/app/trade" tone="light">Write or buy an option</Action>
      </div>
      <div className={cx(SHELL, "relative mt-10 grid items-start gap-x-7 gap-y-12 pb-24 lg:grid-cols-3 lg:pb-36")}>
        <ul className="border-b border-dotted border-orbit/30">
          {items.map((item) => (
            <li key={item.title} data-reveal className="flex gap-5 border-t border-dotted border-orbit/30 py-7">
              <Glyph name={item.glyph} className="size-16 text-orbit" />
              <div className="min-w-0">
                <p className={cx(LABEL, "text-orbit/60")}>{item.side}</p>
                <h3 className="mt-3 text-[15px] font-semibold leading-snug">{item.title}</h3>
                <p className="mt-2 text-pretty text-[13px] leading-relaxed text-orbit/75">{item.body}</p>
                {item.figure && (
                  <p className="mt-4 bg-orbit/[0.06] px-2.5 py-2.5">
                    <span className={cx(LABEL, "block text-orbit/60")}>{item.figure[0]}</span>
                    <span className="num mt-2 block text-[13px] leading-snug">{item.figure[1]}</span>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>

        <div data-reveal className="on-indigo bg-panel p-4 text-white lg:sticky lg:top-[4.5rem] lg:col-span-2 lg:p-5">
          <div className="flex items-center justify-between gap-4 border-b border-dotted border-white/25 pb-4">
            <h3 className={cx(LABEL, "text-ice")}>The vaults, read from chain</h3>
            <p className={cx(LABEL, "text-haze")}><LiveText value={() => (rows?.[0] ? `Read ${ago(elapsed(rows[0], live.at))}` : "Reading Testnet")} /></p>
          </div>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className={cx(LABEL, "text-haze")}>
                <th scope="col" className="py-3.5 pr-4 text-left font-medium">Series</th>
                <th scope="col" className="py-3.5 pr-4 text-right font-medium">In the vault</th>
                <th scope="col" className="py-3.5 text-right font-medium sm:pr-6">Coverage</th>
                <th scope="col" className="py-3.5 text-left font-medium max-sm:hidden">Status</th>
              </tr>
            </thead>
            <tbody>
              {(rows ?? Array.from<undefined>({ length: 4 })).map((r, n) => (
                <tr key={r?.id ?? n} className={cx("border-t border-dotted border-white/20", r && "enter")} style={i(n)}>
                  <th scope="row" className="py-3.5 pr-4 text-left font-normal">
                    <span className="num whitespace-nowrap">{r?.ticker ?? "…"}</span>
                    <span className="mt-1.5 block text-xs text-haze">{r ? `#${r.id} · halves every ${halfLifeWords(r.halfLifeSec)}` : " "}</span>
                    {r && <span className="mt-1.5 flex items-center gap-2 text-xs text-ice sm:hidden"><span className={cx("size-[7px]", STATUS[r.status][0])} />{STATUS[r.status][1]}</span>}
                  </th>
                  <td className="num py-3.5 pr-4 text-right align-top text-ice">{r ? <>{num(r.vaultBalance)} <span className="text-haze">{r.collateral.symbol}</span></> : "…"}</td>
                  <td className="num py-3.5 text-right align-top sm:pr-6">{r ? pct(r.solvencyRatio) : "…"}</td>
                  <td className="py-3.5 align-top max-sm:hidden">
                    {r && <span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px] text-ice"><span className={cx("size-[7px]", STATUS[r.status][0])} />{STATUS[r.status][1]}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-dotted border-white/25 pt-4 text-[13px] leading-relaxed text-ice">
            Coverage compares what each vault holds with everything it owes: live option claims plus collateral writers have not collected yet. The page asks the contracts again every six seconds.
          </p>
          <Link href="/app/audit" className="group mt-4 flex gap-px">
            <span className={cx(CHIP, GHOST.dark, "flex-1")}>Open the full audit</span>
            <Arrow className={GHOST.dark} />
          </Link>
        </div>
      </div>
    </section>
  );
}

// --- Proof ------------------------------------------------------------------------

function Proof({ live }: { live: Live }) {
  const rows = live.all?.filter((s) => !s.retired);
  const drill = rows?.find((s) => s.status === "clawback_paused");
  const others = rows?.filter((s) => s.id !== drill?.id);
  const cards = [
    {
      step: "Clawback", figure: drill ? pct(1 - drill.collateralFactor, 0) : "…", caption: "of one vault’s collateral, taken",
      tags: ["Clawback", "Testnet transaction"], href: txUrl(DEPLOYMENT.evidence.clawbackTx),
      title: "The tSAFO issuer clawed collateral out of one series’ vault.",
    },
    {
      step: "Write-down", figure: drill ? num(drill.collateralFactor) : "…", caption: "paid per claim on that series",
      tags: ["Sync", "Testnet transaction"], href: txUrl(DEPLOYMENT.evidence.haircutSyncTx),
      title: "Anyone may call the sync. It measured the shortfall, wrote it down pro rata and paused the series.",
    },
    {
      step: "Isolation", figure: drill && others?.length ? num(Math.min(...others.map((s) => s.collateralFactor))) : "…", caption: "paid per claim on every other series",
      tags: ["Isolation", "Live read"], href: "/app/audit",
      title: "The write-down stayed in that one series. The audit shows every vault.",
    },
  ];
  return (
    <section id="proof" data-tone="light" className="relative bg-mist">
      <Guides tone="light" />
      <div className={cx(SHELL, "relative pb-24 pt-10 lg:pb-36")}>
        <div className="flex items-start justify-between gap-4">
          <SectionLabel>Proof on Testnet</SectionLabel>
          <Action href="/app/audit" tone="light">Open the full audit</Action>
        </div>
        <h2 data-split className={cx(H2, "mt-5 max-w-[12em]")}>We clawed back 30% of a vault to see what breaks.</h2>
        <div className="mt-12 grid gap-x-7 gap-y-12 lg:mt-16 lg:grid-cols-3">
          {cards.map((c, n) => {
            const body = (
              <>
                <div className="on-indigo flex aspect-[16/10] flex-col justify-between bg-panel-lit p-4 text-white">
                  <p className="text-[15px] leading-tight"><span className="text-haze">Step {String(n + 1).padStart(2, "0")}</span><br />{c.step}</p>
                  <p>
                    <span className="block text-[clamp(3rem,5.4vw,5.75rem)] leading-none tracking-[-0.045em]">{c.figure}</span>
                    <span className={cx(LABEL, "mt-3 block text-ice")}>{c.caption}</span>
                  </p>
                </div>
                <p className="mt-3 flex justify-between gap-3">
                  {c.tags.map((tag) => <span key={tag} className="inline-flex h-5 items-center border border-orbit/20 px-1.5 text-[10px] font-medium uppercase leading-none tracking-[0.08em]">{tag}</span>)}
                </p>
                <h3 className="mt-4 max-w-[30ch] text-lg leading-snug tracking-[-0.015em]">{c.title}</h3>
                <Arrow className="mt-4 bg-orbit/[0.07] text-orbit group-hover:bg-coral" />
              </>
            );
            return c.href.startsWith("http")
              ? <a key={c.step} data-reveal href={c.href} target="_blank" rel="noreferrer" className="group block">{body}<span className="sr-only"> (opens in a new tab)</span></a>
              : <Link key={c.step} data-reveal href={c.href} className="group block">{body}</Link>;
          })}
        </div>
        <p data-reveal className="mt-12 max-w-[60ch] border-t border-dotted border-orbit/30 pt-5 text-[13px] leading-relaxed text-orbit/75">
          Regulated issuers can claw their tokens back, so we did it to ourselves on Testnet. Prices on this site come from a three-feed oracle guard and are advisory. Exercise and reclaim never read them.
        </p>
      </div>
    </section>
  );
}

// --- FAQ --------------------------------------------------------------------------

const FAQ = [
  ["What is a perpetual option?", "An option with no expiry date. A Flint option loses half of what is left every half-life, on a clock fixed when its series is created, so the claim shrinks smoothly and never falls off a cliff."],
  ["Why can a writer never be liquidated?", "Because nothing is borrowed. Every option is backed one for one by the asset it delivers, and that collateral is locked in the series’ vault before the option exists. There is no margin to fall short of."],
  ["How does exercise work without an oracle?", "The holder pays the strike in the quote token and the vault delivers the asset. No price feed is read at any point, which is why exercise works at weekends and while markets are closed."],
  ["What happens to the collateral as an option decays?", "It unlocks to the writer. Whatever share of the option has decayed is collateral the writer can reclaim at any moment, in one transaction, without closing the position."],
  ["What if an issuer claws back a vault’s collateral?", "That series alone takes the loss. Anyone can call the sync, which measures the shortfall, writes it down pro rata and pauses the series. Every other series keeps its own vault and pays in full."],
  ["Do I need a wallet to try it?", "No. The guided demo creates a wallet in your browser, funds it from Friendbot and sends it test tokens. You can also connect your own Stellar wallet, set to Testnet, from the terminal header."],
  ["Is this live with real funds?", "No. Flint runs on Stellar Testnet only. Its tokens are test tokens with no value, the contracts are unaudited, and nothing here is financial advice."],
];

function Faq() {
  return (
    <section id="faq" data-tone="light" className="relative bg-[linear-gradient(180deg,#f7f8fc_0%,#f7f8fc_45%,var(--dusk-1)_100%)]">
      <Guides tone="light" />
      <div className={cx(SHELL, "relative grid gap-x-7 gap-y-10 pb-24 pt-10 lg:grid-cols-3 lg:pb-40")}>
        <div>
          <Marker />
          <h2 data-split className={cx(H2, "mt-5")}>FAQ</h2>
        </div>
        <div className="lg:col-span-2">
          <p className="flex items-center justify-end gap-4 max-lg:justify-start">
            <span className={LABEL}>Rather see it run?</span>
            <Action href="/app" tone="light">Try the guided demo</Action>
          </p>
          <div className="mt-10 grid gap-px lg:mt-12">
            {FAQ.map(([q, a], n) => (
              <details key={q} name="faq" data-reveal className="faq group/faq bg-white/55 backdrop-blur-sm transition-colors duration-300 open:bg-white/80">
                <summary className="flex min-h-[52px] list-none items-center gap-4 px-3 py-2.5">
                  <No n={n + 1} />
                  <span className="text-[15px] font-medium leading-snug">{q}</span>
                  <span aria-hidden="true" className="ml-auto grid size-[26px] shrink-0 place-items-center bg-orbit text-white transition-colors duration-300 group-open/faq:bg-coral group-open/faq:text-orbit">
                    <Icon.close className="size-3.5 rotate-45 transition-transform duration-500 ease-expo group-open/faq:rotate-0" />
                  </span>
                </summary>
                <p className="max-w-[62ch] text-pretty pb-6 pl-[3.6rem] pr-12 pt-1 text-sm leading-relaxed text-orbit/80">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// --- Footer -----------------------------------------------------------------------

const FOOT = "text-[17px] leading-tight text-white transition-colors duration-200 hover:text-apricot";
const TERMINAL = [["/app", "Market"], ["/app/trade", "Trade and write"], ["/app/portfolio", "Portfolio and reclaim"], ["/app/audit", "Solvency audit"]];
const DEPLOYED = [["flint_market", CONTRACTS.market], ["flint_book", CONTRACTS.book], ["flint_oracle_guard", CONTRACTS.oracleGuard]];
const REPO = "https://github.com/moudybk1/flint";
const OUT = <><Icon.external className="size-3.5 opacity-70" /><span className="sr-only"> (opens in a new tab)</span></>;

/**
 * A live percentage at display size, repainted per frame. The text face, per the numeral rule, with
 * tabular digits so the figure holds still; the point and the sign sit outside them, because this
 * face's tabular set widens those too.
 */
function Big({ value }: { value: () => number }) {
  const whole = useRef<HTMLSpanElement>(null);
  const part = useRef<HTMLSpanElement>(null);
  const fn = useRef(value);
  fn.current = value;
  useEffect(() => {
    const paint = () => {
      const [a, b] = fn.current().toFixed(4).split(".");
      if (whole.current && whole.current.textContent !== a) whole.current.textContent = a;
      if (part.current && part.current.textContent !== b) part.current.textContent = b;
    };
    // Once now, so the figure is never empty while the first frame is pending (a background tab gets none).
    paint();
    return onFrame(paint);
  }, []);
  return (
    <span className="tracking-[-0.04em]">
      <span ref={whole} className="tabular-nums" />.<span ref={part} className="tabular-nums text-white/45" />%
    </span>
  );
}

/** The page closes on what it opened with: the live series, still halving, at the size of a headline. */
function Footer({ live, share }: { live: Live; share: () => number }) {
  const d = live.demo;
  const bar = useRef<HTMLSpanElement>(null);
  const fn = useRef(share);
  fn.current = share;
  useEffect(() => onFrame(() => { if (bar.current) bar.current.style.width = `${fn.current() * 100}%`; }), []);

  return (
    <footer className="on-indigo bg-evening -mt-px relative overflow-hidden text-white">
      <i aria-hidden="true" data-tone="dark" className="absolute top-[8rem]" />
      <Guides tone="dark" />
      <div className={cx(SHELL, "relative pb-5 pt-52 lg:pb-7")}>
        <div data-reveal className="flex items-start justify-between gap-4">
          <SectionLabel as="h2">Still halving</SectionLabel>
          <Action href={d ? `/app/trade?series=${d.id}` : "/app"} solid>{d ? "Trade this series" : "Launch the terminal"}</Action>
        </div>
        <dl data-reveal className="mt-10 flex items-end justify-between gap-4 text-[clamp(2rem,7.2vw,6.75rem)] leading-[0.9] lg:mt-14">
          <div>
            <dt className={cx(LABEL, "flex items-center gap-2 text-ice")}><span aria-hidden="true" className="size-[7px] bg-coral" />Live claim</dt>
            <dd className="mt-3 lg:mt-5">{d ? <Big value={() => share() * 100} /> : "…"}</dd>
          </div>
          <div className="text-right">
            <dt className={cx(LABEL, "flex items-center justify-end gap-2 text-ice")}>Unlocked to writers<span aria-hidden="true" className="size-[7px] bg-[#8b93ff]" /></dt>
            <dd className="mt-3 lg:mt-5">{d ? <Big value={() => (1 - share()) * 100} /> : "…"}</dd>
          </div>
        </dl>
        {/* One line across the page: coral is still a claim, periwinkle has gone back to the writers. */}
        <div data-reveal aria-hidden="true" className={cx("mt-5 flex h-2 lg:mt-7", d ? "bg-[#8b93ff]" : "bg-white/15")}>
          {d && <span ref={bar} className="border-r-2 border-orbit bg-coral" style={{ width: `${share() * 100}%` }} />}
        </div>
        <div data-reveal className={cx(LABEL, "mt-4 flex flex-wrap justify-between gap-x-7 gap-y-2 leading-relaxed text-ice")}>
          {d ? (
            <>
              <p><span className="num normal-case tracking-normal text-white">{d.ticker} #{d.id}</span>. Halves every {halfLifeWords(d.halfLifeSec)}, next in <LiveText className="num text-white" value={() => halvingIn(d, live.at)} /></p>
              <p><LiveText value={() => `Read ${ago(elapsed(d, live.at))} from Stellar Testnet`} /></p>
            </>
          ) : <p>Reading the live series from Stellar Testnet</p>}
        </div>

        <div className="mt-20 grid gap-x-7 gap-y-12 border-t border-dotted border-white/25 pt-8 lg:mt-28 lg:grid-cols-3">
          <div data-reveal>
            <Image src={LOGO.dark} alt="Flint Protocol" width={1600} height={480} sizes="140px" className="-ml-[22px] h-10 w-auto" />
            <p className="mt-4 max-w-[19em] text-[17px] leading-snug text-ice">Perpetual options on Stellar that halve on a clock instead of expiring.</p>
          </div>
          <nav data-reveal aria-label="Terminal">
            <h2 className={cx(LABEL, "text-ice")}>Terminal</h2>
            <ul className="mt-5 grid gap-1.5 sm:grid-cols-2">
              {TERMINAL.map(([href, label]) => <li key={href}><Link href={href} className={FOOT}>{label}</Link></li>)}
            </ul>
          </nav>
          <div data-reveal className="flex items-start justify-between gap-5">
            <nav aria-label="Contracts and source">
              <h2 className={cx(LABEL, "text-ice")}>Contracts and source</h2>
              <ul className="mt-5 grid gap-1.5">
                {DEPLOYED.map(([name, id]) => (
                  <li key={name}><a href={contractUrl(id)} target="_blank" rel="noreferrer" className={cx(FOOT, "num inline-flex items-center gap-1.5 text-[15px]")}>{name}{OUT}</a></li>
                ))}
                <li><a href={REPO} target="_blank" rel="noreferrer" className={cx(FOOT, "inline-flex items-center gap-1.5")}>Source on GitHub{OUT}</a></li>
              </ul>
            </nav>
            {/* Where the column is too narrow for the label, the arrow square stands alone. */}
            <a href="#top" className="group -mt-2 inline-flex shrink-0 gap-px">
              <span className={cx(CHIP, GHOST.dark, "max-sm:sr-only lg:max-xl:sr-only")}>Back to top</span>
              <span aria-hidden="true" className={cx("grid size-8 place-items-center transition-colors duration-200 lg:size-[26px]", GHOST.dark)}>
                <Icon.arrowDown className="size-3.5 rotate-180 transition-transform duration-300 ease-expo group-hover:-translate-y-0.5" />
              </span>
            </a>
          </div>
        </div>
        <div className={cx(LABEL, "mt-12 grid gap-x-7 gap-y-3 border-t border-dotted border-white/25 pt-5 leading-relaxed text-ice lg:grid-cols-3")}>
          <p>Built for Stellar Hacks: Full Orbit</p>
          <p>Stellar Testnet only. Test tokens with no value.</p>
          <p>Unaudited contracts. Not financial advice.</p>
        </div>
      </div>
    </footer>
  );
}
