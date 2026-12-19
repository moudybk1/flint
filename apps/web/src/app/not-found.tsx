import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="on-indigo dots-indigo grid min-h-svh place-items-center bg-orbit px-6 text-white">
      <div className="max-w-md">
        <Image src="/brand/flint-logo-horizontal-dark-surface-transparent.png" alt="Flint Protocol" width={1600} height={480} className="h-10 w-auto" />
        <h1 className="mt-10 text-[clamp(2.25rem,4.3vw,3.5rem)] leading-[1.02] tracking-[-0.04em]">This page has fully decayed.</h1>
        <p className="mt-4 text-lg leading-relaxed text-ice">There is nothing at this address. The market and your positions are where you left them.</p>
        <div className="mt-8 flex flex-wrap gap-px">
          <Link href="/app" className="label-caps bg-spark inline-flex h-9 items-center px-3.5 text-orbit">Open the terminal</Link>
          <Link href="/" className="label-caps inline-flex h-9 items-center bg-white/10 px-3.5 text-white transition-colors duration-200 hover:bg-white/20">Back to the start</Link>
        </div>
      </div>
    </main>
  );
}
