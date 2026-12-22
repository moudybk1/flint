import Link from "next/link";

import { DeadEnd, EXIT, EXIT_QUIET } from "@/components/dead-end";

export default function NotFound() {
  return (
    <DeadEnd title="This page has fully decayed." body="There is nothing at this address. The market and your positions are where you left them.">
      <Link href="/app" className={`${EXIT} bg-spark text-orbit`}>Open the terminal</Link>
      <Link href="/" className={EXIT_QUIET}>Back to the start</Link>
    </DeadEnd>
  );
}
