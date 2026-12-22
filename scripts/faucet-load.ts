// Sends several new visitors to a running app's faucet at the same moment and
// checks on-chain that every one of them was paid in both tokens.
//
//   node scripts/faucet-load.ts [visitors=8] [url=http://localhost:3000]
import { Keypair } from "@stellar/stellar-sdk";

import { CONTRACTS } from "../apps/web/src/lib/deployment.ts";
import { flint } from "../apps/web/src/lib/stellar.ts";

const visitors = Number(process.argv[2] ?? 8);
const url = process.argv[3] ?? "http://localhost:3000";

const results = await Promise.all(
  Array.from({ length: visitors }, async (_, n) => {
    const address = Keypair.random().publicKey();
    const start = performance.now();
    const res = await fetch(`${url}/api/v1/faucet`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
    });
    const sec = (performance.now() - start) / 1000;
    const body = await res.text();
    const [base, quote] = await Promise.all([flint.balance(CONTRACTS.tJQQQ, address), flint.balance(CONTRACTS.tUSDC, address)]);
    const paid = base > 0n && quote > 0n;
    console.log(`${paid ? "paid  " : "FAILED"} visitor ${n + 1}: ${sec.toFixed(1)} s, HTTP ${res.status}${paid ? "" : ` ${body.slice(0, 220)}`}`);
    return { paid, sec };
  }),
);

const paid = results.filter((r) => r.paid).length;
console.log(`${paid} of ${visitors} paid; slowest ${Math.max(...results.map((r) => r.sec)).toFixed(1)} s`);
if (paid < visitors) process.exitCode = 1;
