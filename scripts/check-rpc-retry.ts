// Self-check for the RPC retries in lib/stellar.ts. Answers in place of the
// network, so it needs no connection and finishes in seconds.
//
//   node scripts/check-rpc-retry.ts
import assert from "node:assert/strict";

import { explain, server } from "../apps/web/src/lib/stellar.ts";

type Answer = () => Response;
const json = (body: object, status = 200): Answer => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const busy = json({ jsonrpc: "2.0", id: 1, error: { code: -32004, message: "preflight queue full; retry later" } });
const ok = json({ jsonrpc: "2.0", id: 1, result: { status: "healthy" } });
const lost: Answer = () => {
  throw new TypeError("fetch failed");
};

/** Calls `method` against a node that gives `answers` in order, the last one from then on. */
async function call(method: string, ...answers: Answer[]) {
  let requests = 0;
  globalThis.fetch = async () => answers[Math.min(requests++, answers.length - 1)]();
  const outcome = await server.httpClient.post(server.serverURL.toString(), { jsonrpc: "2.0", id: 1, method }).then(
    (r) => r.data,
    (error) => ({ error }),
  );
  return { requests, outcome };
}

const refusedTwice = await call("simulateTransaction", busy, busy, ok);
assert.equal(refusedTwice.requests, 3);
assert.ok(refusedTwice.outcome.result);

assert.equal((await call("getLedgerEntries", lost, json({}, 502), json({}, 429), ok)).requests, 4);

// A transaction that was refused goes out again; one whose answer got lost may have landed, so it does not.
assert.equal((await call("sendTransaction", busy, ok)).requests, 2);
assert.equal((await call("sendTransaction", lost, ok)).requests, 1);

// A node that takes the request and never answers counts as lost, not as something to wait for.
assert.ok(server.httpClient.defaults.timeout, "requests need a time limit");
server.httpClient.defaults.timeout = 50;
const answering = globalThis.fetch;
let asked = 0;
globalThis.fetch = (_, init) => asked++ ? Promise.resolve(ok()) : new Promise((_, no) => {
  const open = setTimeout(() => no(new Error("the time limit was ignored")), 2_000); // Holds the process open, as a socket would.
  init!.signal!.addEventListener("abort", () => (clearTimeout(open), no(init!.signal!.reason)));
});
await server.httpClient.post(server.serverURL.toString(), { jsonrpc: "2.0", id: 1, method: "getLedgerEntries" });
assert.equal(asked, 2);
globalThis.fetch = answering;

// Any other error is an answer, not a refusal.
assert.equal((await call("simulateTransaction", json({ jsonrpc: "2.0", id: 1, error: { code: -32602, message: "invalid" } }))).requests, 1);

const never = await call("simulateTransaction", busy);
assert.equal(never.requests, 5);
assert.match(explain(never.outcome.error), /too busy/);

console.log("rpc retry ok");
