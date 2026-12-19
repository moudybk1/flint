import type { Metadata } from "next";

import { TerminalShell } from "./terminal";

export const metadata: Metadata = {
  title: { default: "Terminal", template: "%s · Flint Terminal" },
  description: "Write, buy, exercise and reclaim perpetual RWA options on Stellar Testnet.",
};

export default function TerminalLayout({ children }: { children: React.ReactNode }) {
  return <TerminalShell>{children}</TerminalShell>;
}
