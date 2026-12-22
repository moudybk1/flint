"use client";
// The page is static HTML until its files arrive. When one of them is refused or never answers, the
// browser gives up on it for good: the screen looks finished, and no button works. This is the one
// piece that travels inside the HTML itself, so it can still act. It loads the page again, twice
// at most, and after that says so and leaves the choice to the visitor.
import { useEffect } from "react";

const RETRY = "flint:retry";
const NOTE = "flint-boot-note";
const SCRIPT = `(() => {
  const up = () => "up" in document.documentElement.dataset;
  let over = false, seen = 0;
  const retry = () => {
    if (over) return;
    over = true;
    clearInterval(watch);
    let past = [0, 0];
    try {
      past = JSON.parse(sessionStorage.getItem("flint.boot") || "[]").filter((t) => Date.now() - t < 120000);
      sessionStorage.setItem("flint.boot", JSON.stringify([...past, Date.now()]));
    } catch {}
    if (past.length < 2) return location.reload();
    stop(); // A stylesheet still being waited for would keep the note from being painted.
    const note = document.createElement("div");
    note.id = "${NOTE}";
    note.setAttribute("role", "alert");
    note.style.cssText = "position:fixed;inset:auto 0 0;z-index:99;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:center;padding:14px 16px;background:#1e1b4b;color:#fff;font:500 15px/1.4 system-ui,sans-serif";
    note.textContent = "Part of this page did not arrive, so its buttons may not work.";
    const again = document.createElement("button");
    again.textContent = "Load it again";
    again.style.cssText = "border:0;border-radius:2px;padding:9px 14px;background:#fff;color:#1e1b4b;font:inherit;font-weight:600;cursor:pointer";
    again.onclick = () => location.reload();
    note.append(again);
    document.body.append(note);
  };
  // Refused: the browser says so. Once the page runs, a script that fails belongs to whatever asked for it.
  addEventListener("error", ({ target: t }) => { if (t.rel === "stylesheet" || (t.localName === "script" && !up())) retry(); }, true);
  // Never answered: ten seconds in which nothing at all has finished loading.
  const watch = setInterval(() => {
    if (up()) return clearInterval(watch);
    const n = performance.getEntriesByType("resource").length;
    if (n === seen) retry();
    seen = n;
  }, 10000);
  addEventListener("${RETRY}", retry);
})()`;

export function Boot() {
  useEffect(() => {
    // A mark that stays, because the page may well be running before the script below is.
    document.documentElement.dataset.up = "";
    document.getElementById(NOTE)?.remove();
  }, []);
  // An async script by address, because an inline one would wait for the stylesheet it is there to watch.
  return <script async src={`data:text/javascript,${encodeURIComponent(SCRIPT)}`} />;
}

/** Loads the page again under the same limit, for a screen whose own file did not arrive. */
export const loadAgain = () => void dispatchEvent(new Event(RETRY));
