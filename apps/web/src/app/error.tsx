"use client";
import { useEffect } from "react";

import { loadAgain } from "@/components/boot";
import { DeadEnd, EXIT, EXIT_QUIET } from "@/components/dead-end";

/** Any screen that throws. Plain links below, so leaving it always starts from a fresh page. */
export default function ScreenError({ error }: { error: Error }) {
  // A screen whose file is gone: usually a new version was published while this tab was open.
  useEffect(() => { if (error.name === "ChunkLoadError") loadAgain(); }, [error]);
  return (
    <DeadEnd title="This screen stopped." body="Something on it failed to load or broke. Your wallet and positions are not affected: they live on Stellar, not on this page.">
      <button type="button" onClick={() => location.reload()} className={`${EXIT} bg-spark text-orbit`}>Load it again</button>
      <a href="/" className={EXIT_QUIET}>Back to the start</a>
    </DeadEnd>
  );
}
