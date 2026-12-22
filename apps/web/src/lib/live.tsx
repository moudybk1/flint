"use client";
// Polling and per-frame numerals. Kept free of the Stellar SDK so the landing
// page can use them without loading it.
import { useCallback, useEffect, useRef, useState } from "react";

import { cx } from "@/components/ui";

// --- Polling ----------------------------------------------------------------------

export type Loaded<T> = {
  data?: T;
  error?: string;
  /** `performance.now()` when `data` arrived: the zero point for projecting decay forward. */
  at: number;
};

/** Polls a JSON endpoint. A change of `version` reloads at once and skips the server cache. */
export function usePoll<T>(path: string | null, intervalMs = 5_000, version = 0): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { path?: string | null }>({ at: 0 });
  const seenVersion = useRef(0);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    // Right after a transaction, skip the server cache once.
    let fresh = version !== seenVersion.current;
    seenVersion.current = version;

    const load = async () => {
      try {
        // With a limit: a request that is never answered would otherwise end the polling for good.
        const res = await fetch(fresh ? `${path}${path.includes("?") ? "&" : "?"}fresh=1` : path, { signal: AbortSignal.timeout(20_000) });
        fresh = false;
        const json = await res.json();
        if (!alive) return;
        if (res.ok) setState({ data: json as T, at: performance.now(), path });
        else setState((s) => ({ ...(s.path === path ? s : { at: 0 }), error: json.error ?? "The request failed.", path }));
      } catch {
        if (alive) setState((s) => ({ ...(s.path === path ? s : { at: 0 }), error: "Cannot reach the Flint API. Retrying.", path }));
      }
      if (alive) timer = setTimeout(load, document.hidden ? intervalMs * 4 : intervalMs);
    };
    load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [path, version, intervalMs]);

  // Never show one series' numbers under another series' heading.
  return state.path === path ? state : { at: 0 };
}

/** Seconds since the chain timestamp a view was read at. */
export const elapsed = (view: { ageSec: number }, at: number) => view.ageSec + (performance.now() - at) / 1000;

// --- Frame ticker -----------------------------------------------------------------

const frameSubs = new Set<() => void>();
let frame = 0;
/** The visitor asked for reduced motion: figures step once a second instead of streaming. */
let calm = false;
const schedule = () => (frame = calm ? window.setTimeout(loop, 1_000) : requestAnimationFrame(loop));
function loop() {
  frameSubs.forEach((fn) => fn());
  schedule();
}
/** One shared loop for every ticking numeral on the page. Callers paint once themselves first. */
export function onFrame(fn: () => void): () => void {
  frameSubs.add(fn);
  if (frameSubs.size === 1) {
    calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    schedule();
  }
  return () => {
    frameSubs.delete(fn);
    if (frameSubs.size === 0) (calm ? clearTimeout : cancelAnimationFrame)(frame);
  };
}

const fixed = (n: number, dp: number) => n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/**
 * A numeral that is recomputed every frame without re-rendering React.
 * Digits that change more than once a second are set in a lighter tint,
 * so what is moving reads differently from what is settled.
 */
export function LiveNum({ value, dp = 4, className, movingClass = "text-muted", suffix }: {
  /** Returns the current value; called every frame. */
  value: () => number;
  dp?: number;
  className?: string;
  movingClass?: string;
  suffix?: string;
}) {
  const settled = useRef<HTMLSpanElement>(null);
  const moving = useRef<HTMLSpanElement>(null);
  const fn = useRef(value);
  fn.current = value;

  useEffect(() => {
    let last = "";
    let prev = fn.current();
    let prevAt = performance.now();
    let split = 0;
    const paint = () => {
      const now = performance.now();
      const v = fn.current();
      const text = Number.isFinite(v) ? fixed(v, dp) : "—";
      if (text === last) return;
      // Re-estimate once a second how many trailing decimals are in motion.
      if (now - prevAt > 1_000) {
        const perSecond = (Math.abs(v - prev) * 1_000) / (now - prevAt);
        const still = perSecond > 0 ? Math.floor(-Math.log10(perSecond)) : dp;
        split = Math.max(0, Math.min(dp, dp - still));
        prev = v;
        prevAt = now;
      }
      last = text;
      if (settled.current) settled.current.textContent = split ? text.slice(0, -split) : text;
      if (moving.current) moving.current.textContent = split ? text.slice(-split) : "";
    };
    paint();
    return onFrame(paint);
  }, [dp]);

  return (
    <span className={cx("num", className)}>
      <span ref={settled} />
      <span ref={moving} className={movingClass} />
      {suffix}
    </span>
  );
}

/** Text recomputed every frame without re-rendering React: countdowns and "read 4s ago" stamps. */
export function LiveText({ value, className }: { value: () => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fn = useRef(value);
  fn.current = value;
  useEffect(() => {
    let last = "";
    const paint = () => {
      const text = fn.current();
      if (text !== last && ref.current) ref.current.textContent = last = text;
    };
    paint();
    return onFrame(paint);
  }, []);
  return <span ref={ref} className={className} />;
}

/** Re-renders the caller every `ms`. For countdowns and chart markers that need React state. */
export function useTick(ms = 1_000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** `useState` backed by localStorage. The third value is false until the stored value has been read. */
export function useStored<T>(key: string | null, initial: T): [T, (next: T) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loadedKey, setLoadedKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    try {
      const raw = key ? localStorage.getItem(key) : null;
      setValue(raw ? (JSON.parse(raw) as T) : initial);
    } catch {
      setValue(initial);
    }
    setLoadedKey(key);
    // `initial` is a literal at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      if (key) localStorage.setItem(key, JSON.stringify(next));
    },
    [key],
  );
  return [value, set, loadedKey === key];
}
