// Small shared controls for the terminal and the landing page.
import type { ComponentProps, ReactNode } from "react";

import type { OracleStatus, SeriesStatus } from "@/lib/types";

export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

// --- Icons: one family, 16 px grid, 1.5 px round stroke ---------------------------

type IconProps = Omit<ComponentProps<"svg">, "children">;
const svg = (path: ReactNode) =>
  function IconSvg({ className, ...props }: IconProps) {
    return (
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx("shrink-0", className)} {...props}>
        {path}
      </svg>
    );
  };

export const Icon = {
  arrowUpRight: svg(<path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" />),
  arrowRight: svg(<path d="M3 8h10M9 4l4 4-4 4" />),
  arrowDown: svg(<path d="M8 3v10M4 9l4 4 4-4" />),
  check: svg(<path d="m3.5 8.5 3 3 6-7" />),
  close: svg(<path d="m4 4 8 8M12 4l-8 8" />),
  chevron: svg(<path d="m4 6 4 4 4-4" />),
  copy: svg(<><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></>),
  wallet: svg(<><path d="M13.5 6V4.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V10" /><path d="M10 6h4v4h-4a2 2 0 0 1 0-4Z" /></>),
  alert: svg(<><path d="M8 2.5 14 13H2L8 2.5Z" /><path d="M8 6.5v3M8 11.25v.01" /></>),
  info: svg(<><circle cx="8" cy="8" r="5.75" /><path d="M8 7.5v3.25M8 5.25v.01" /></>),
  shield: svg(<><path d="M8 2 13 4v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4l5-2Z" /><path d="m5.75 8 1.6 1.6 3-3.2" /></>),
  spinner: svg(<path d="M8 2a6 6 0 1 0 6 6" />),
  external: svg(<><path d="M9 3h4v4M13 3 7.5 8.5" /><path d="M11 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.5" /></>),
};

// --- Button -----------------------------------------------------------------------

const BUTTON = {
  base: "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-sm font-semibold transition-[background-color,border-color,color,box-shadow,filter] duration-150 disabled:cursor-not-allowed",
  size: { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-12 px-5 text-[15px]" },
  variant: {
    // Deep Orbit on the spark gradient: 5.9:1.
    spark: "bg-spark text-orbit hover:brightness-105 active:brightness-95 disabled:bg-none disabled:bg-line disabled:text-muted disabled:shadow-none",
    solid: "bg-royal text-white hover:bg-orbit disabled:bg-line disabled:text-muted",
    outline: "border border-line bg-white text-orbit hover:border-peri hover:bg-mist disabled:bg-mist disabled:text-muted disabled:hover:border-line",
    ghost: "text-royal hover:bg-royal/8 disabled:text-muted disabled:hover:bg-transparent",
    // The main action on a Deep Orbit surface when the spark is already in use on the screen.
    white: "bg-white text-orbit hover:bg-ice disabled:bg-white/10 disabled:text-haze",
    // The secondary action on a Deep Orbit surface.
    glass: "bg-white/10 text-white hover:bg-white/20 disabled:text-haze disabled:hover:bg-white/10",
  },
};

type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof BUTTON.variant;
  size?: keyof typeof BUTTON.size;
  /** Shows a spinner and blocks clicks while a transaction is in flight. */
  busy?: boolean;
};

export function Button({ variant = "solid", size = "md", busy, disabled, className, children, ...props }: ButtonProps) {
  return (
    <button type="button" disabled={disabled || busy} aria-busy={busy || undefined}
      className={cx(BUTTON.base, BUTTON.size[size], BUTTON.variant[variant], className)} {...props}>
      {busy && <Icon.spinner className="animate-spin" />}
      {children}
    </button>
  );
}

/** Same look as `Button` for links. */
export const buttonClass = (variant: keyof typeof BUTTON.variant = "solid", size: keyof typeof BUTTON.size = "md") =>
  cx(BUTTON.base, BUTTON.size[size], BUTTON.variant[variant]);

// --- Badges -----------------------------------------------------------------------

const TONE = {
  ok: "border-[#bfe7e2] bg-[#e9f7f5] text-ok-ink",
  warn: "border-[#f7d58a] bg-[#fef5d7] text-warn-ink",
  alert: "border-[#fbb6c5] bg-[#ffe9ee] text-[#be123c]",
  neutral: "border-line bg-mist text-muted",
  indigo: "border-[#cfd3f7] bg-[#eef0ff] text-royal",
};
const DOT = { ok: "bg-ok", warn: "bg-warn", alert: "bg-alert", neutral: "bg-muted/60", indigo: "bg-peri" };

export function Badge({ tone = "neutral", children, className }: { tone?: keyof typeof TONE; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 items-center gap-1.5 whitespace-nowrap border px-2 font-sans text-xs font-medium", TONE[tone], className)}>
      <span className={cx("size-1.5", DOT[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}

const SERIES_STATUS: Record<SeriesStatus, { tone: keyof typeof TONE; label: string }> = {
  active: { tone: "ok", label: "Active" },
  settlement_only: { tone: "neutral", label: "Settlement only" },
  clawback_paused: { tone: "alert", label: "Paused" },
};
export const StatusBadge = ({ status }: { status: SeriesStatus }) => (
  <Badge tone={SERIES_STATUS[status].tone}>{SERIES_STATUS[status].label}</Badge>
);

const ORACLE_STATUS: Record<OracleStatus, { tone: keyof typeof TONE; label: string }> = {
  healthy: { tone: "ok", label: "Feeds agree" },
  stale: { tone: "warn", label: "Feeds stale" },
  deviation: { tone: "warn", label: "Feeds disagree" },
};
export const OracleBadge = ({ status }: { status: OracleStatus }) => (
  <Badge tone={ORACLE_STATUS[status].tone}>{ORACLE_STATUS[status].label}</Badge>
);

// --- Layout pieces ----------------------------------------------------------------

export function Panel({ className, children, ...props }: ComponentProps<"section">) {
  return (
    <section className={cx("min-w-0 border border-line bg-white", className)} {...props}>
      {children}
    </section>
  );
}

export function PanelHead({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.012em]">{title}</h2>
        {hint && <p className="mt-1.5 max-w-[72ch] text-pretty text-[13px] leading-snug text-muted">{hint}</p>}
      </div>
      {children}
    </header>
  );
}

/** A readout on a Deep Orbit surface: caps label over a mono figure. Goes inside a `<dl>`. A `swatch` ties it to a chart series. */
export function Stat({ label, children, big, swatch }: { label: ReactNode; children: ReactNode; big?: boolean; swatch?: string }) {
  return (
    <div className="min-w-0">
      <dt className="label-caps flex items-center gap-2 text-haze">
        {swatch && <span aria-hidden="true" className="size-[7px] shrink-0" style={{ background: swatch }} />}
        {label}
      </dt>
      <dd className={cx("num mt-2 leading-none text-white", big ? "text-[clamp(1.5rem,2vw,1.875rem)] font-medium" : "text-[22px]")}>{children}</dd>
    </div>
  );
}

/** Label / value row for detail lists. Values are right-aligned numerals. */
export function Row({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-2.5">
      <dt className="text-[13px] text-muted">
        {label}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </dt>
      <dd className="num whitespace-nowrap text-right text-sm">{children}</dd>
    </div>
  );
}

export function Notice({ tone, title, children, action }: { tone: "warn" | "alert" | "indigo" | "ok"; title: string; children?: ReactNode; action?: ReactNode }) {
  const TonedIcon = tone === "ok" ? Icon.shield : tone === "indigo" ? Icon.info : Icon.alert;
  return (
    <div role={tone === "alert" ? "alert" : "status"} className={cx("flex items-start gap-3 rounded-md border px-4 py-3", TONE[tone])}>
      <TonedIcon className="mt-0.5" />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-0.5 text-orbit/80">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-5 py-8">
      <p className="text-sm font-semibold">{title}</p>
      {children && <div className="max-w-[52ch] text-[13px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <span className={cx("skeleton inline-block", className)} aria-hidden="true">0</span>;

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={cx("inline-flex items-center gap-1 underline decoration-line hover:decoration-peri", className)}>
      {children}
      <Icon.external className="size-3.5 opacity-60" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

// --- Form field -------------------------------------------------------------------

type FieldProps = Omit<ComponentProps<"input">, "onChange"> & {
  label: string;
  unit?: string;
  hint?: ReactNode;
  error?: string | null;
  onChange: (value: string) => void;
  onMax?: () => void;
};

export function Field({ label, unit, hint, error, onChange, onMax, id, className, ...props }: FieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-[13px] font-medium">{label}</label>
        {onMax && (
          <button type="button" onClick={onMax} className="-m-1.5 p-1.5 text-xs font-semibold text-royal underline decoration-line hover:decoration-peri">
            Use max
          </button>
        )}
      </div>
      <div className={cx("flex h-11 items-center rounded-sm border bg-white transition-colors focus-within:border-peri focus-within:ring-2 focus-within:ring-peri/20",
        error ? "border-alert" : "border-line")}>
        <input id={id} inputMode="decimal" autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
          className="num h-full w-0 flex-1 bg-transparent px-3 text-right text-[15px] outline-none placeholder:text-muted" {...props} />
        {unit && <span className="border-l border-line px-3 text-[13px] font-medium text-muted">{unit}</span>}
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-[#be123c]">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

// --- Chart palette ----------------------------------------------------------------
// Brand coral and periwinkle snapped to steps that pass the dataviz validator on Deep Orbit.
export const CHART = { live: "#F4657C", unlocked: "#818CF8", surface: "#1E1B4B", grid: "#2E2B6E", text: "#A5B4FC", strong: "#E0E7FF" };

export function Legend({ items }: { items: { color: string; label: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ice">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <svg width="18" height="8" aria-hidden="true">
            <line x1="1" x2="17" y1="4" y2="4" stroke={item.color} strokeWidth="2" strokeLinecap="round" strokeDasharray={item.dashed ? "4 4" : undefined} />
          </svg>
          {item.label}
        </li>
      ))}
    </ul>
  );
}

// --- Drawings -----------------------------------------------------------------------

/**
 * One option and the vault behind it, at each step. The product's own code: coral is the live claim,
 * periwinkle is collateral that has unlocked, the outline is the vault.
 */
export const STAGES = {
  write: <><rect x="8.5" y="8.5" width="47" height="47" /><rect x="16" y="16" width="32" height="32" fill={CHART.live} stroke="none" /></>,
  sell: <><rect x="8.5" y="20.5" width="35" height="35" /><path d="M34 14.5h15.5v15" strokeDasharray="2 3" /><rect x="34" y="8" width="22" height="22" fill={CHART.live} stroke="none" /><path d="M20 38h12M26 32v12" /></>,
  halve: <><rect x="8.5" y="8.5" width="47" height="47" /><rect x="16" y="16" width="32" height="15" fill={CHART.unlocked} stroke="none" /><rect x="16" y="33" width="32" height="15" fill={CHART.live} stroke="none" /></>,
  release: <><path d="M24 8.5h31.5v47H8.5V32" /><rect x="0" y="8" width="20" height="20" fill={CHART.unlocked} stroke="none" /><rect x="24" y="33" width="24" height="15" fill={CHART.live} stroke="none" /></>,
};
export const Stage = ({ name, className }: { name: keyof typeof STAGES; className?: string }) => (
  <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true" className={cx("shrink-0", className)}>{STAGES[name]}</svg>
);
