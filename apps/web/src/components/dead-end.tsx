import Image from "next/image";
import type { ReactNode } from "react";

export const EXIT = "label-caps inline-flex h-9 items-center px-3.5";
export const EXIT_QUIET = `${EXIT} bg-white/10 text-white transition-colors duration-200 hover:bg-white/20`;

/** A whole page that has nothing to show but the way out: no such address, or a screen that stopped. */
export function DeadEnd({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <main className="on-indigo dots-indigo grid min-h-svh place-items-center bg-orbit px-6 text-white">
      <div className="max-w-md">
        <Image src="/brand/flint-logo-horizontal-dark-surface-transparent.png" alt="Flint Protocol" width={1600} height={480} className="-ml-[22px] h-10 w-auto" />
        <h1 className="mt-10 text-[clamp(2.25rem,4.3vw,3.5rem)] leading-[1.02] tracking-[-0.04em]">{title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-ice">{body}</p>
        <div className="mt-8 flex flex-wrap gap-px">{children}</div>
      </div>
    </main>
  );
}
