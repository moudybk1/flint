// End-to-end check against the live Testnet deployment. Two fresh
// Friendbot accounts run the whole lifecycle (write, list, buy, decay,
// reclaim, exercise) and every step is asserted against chain state. It ends
// with what each transaction consumed, held to the 35M CPU instruction budget.
//
//   pnpm verify:testnet
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";

import { sizeForExecution } from "../apps/web/src/lib/decay-math.ts";
import { CONTRACTS, RPC_URL, txUrl } from "../apps/web/src/lib/deployment.ts";
import { toNumber, UNIT } from "../apps/web/src/lib/format.ts";
import { actions, ensureFunded, flint, keypairSigner } from "../apps/web/src/lib/stellar.ts";

const { tJQQQ, tUSDC } = CONTRACTS;
const STRIKE = 500n * UNIT;
const PRICE = 20n * UNIT; // tUSDC per live option
const WAIT_SEC = 30;
const CPU_BUDGET = 35_000_000; // instructions per call

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const show = (v: bigint) => toNumber(v).toFixed(7);
let n = 0;
const sent: string[] = [];
const step = (what: string, hash?: string) => {
  if (hash) sent.push(hash);
  console.log(`${String(++n).padStart(2)}. ${what}${hash ? `\n    ${txUrl(hash)}` : ""}`);
};

/** What one confirmed transaction consumed, from the `core_metrics` diagnostic events the RPC keeps for it. */
async function used(hash: string) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash, xdrFormat: "json" } }),
  }).then((r) => r.json());
  const metric: Record<string, number> = {};
  for (const e of res.result?.diagnosticEventsJson ?? []) {
    const [kind, name] = e.event?.body?.v0?.topics ?? [];
    if (kind?.symbol === "core_metrics") metric[name.symbol] = Number(e.event.body.v0.data.u64);
  }
  const call = res.result?.envelopeJson?.tx?.tx?.operations?.[0]?.body?.invoke_host_function?.host_function?.invoke_contract;
  assert.ok(metric.cpu_insn > 0 && metric.mem_byte > 0, `the RPC returned no resource metrics for ${hash}`);
  return { fn: String(call?.function_name), cpu: metric.cpu_insn, mem: metric.mem_byte };
}

const writer = keypairSigner(Keypair.random());
const buyer = keypairSigner(Keypair.random());
console.log(`writer ${writer.address}\nbuyer  ${buyer.address}\n`);

await Promise.all([ensureFunded(writer.address), ensureFunded(buyer.address)]);
const [w0, b0] = await Promise.all([actions.faucet(writer, tJQQQ, writer.address), actions.faucet(buyer, tUSDC, buyer.address)]);
step(`Friendbot funded both accounts; faucet sent ${show(w0.value)} tJQQQ to the writer`, w0.hash);
step(`Faucet sent ${show(b0.value)} tUSDC to the buyer`, b0.hash);

// Use the newest five-minute tJQQQ call if it is still young, otherwise open one.
let seriesId = 0;
for (let id = await flint.seriesCount(); id >= 1 && !seriesId; id--) {
  const s = await flint.series(id);
  const young = Number(s.last_update_ts - s.created_ts) < 600;
  if (s.status === 0 && s.config.is_call && s.config.half_life_sec === 300n && s.config.base_asset === tJQQQ && s.config.strike_price === STRIKE && young) seriesId = id;
  if (Number(s.last_update_ts - s.created_ts) > 3_600 && s.config.half_life_sec === 300n) break;
}
if (seriesId) step(`Using five-minute series #${seriesId}`);
else {
  const made = await actions.createSeries(writer, tJQQQ, tUSDC, STRIKE, true, 300);
  seriesId = Number(made.value);
  step(`Created five-minute series #${seriesId}`, made.hash);
}

// Write: lock 2 tJQQQ and list every option minted.
const written = await actions.mintAndAsk(writer, seriesId, 2n * UNIT, PRICE, 3_600);
let w = await flint.account(writer.address, seriesId);
assert.ok(w.locked_collateral > (19n * UNIT) / 10n, "about 2 tJQQQ should be locked for the writer");
const ask = (await flint.asks(seriesId)).find((a) => a.order.seller === writer.address);
assert.ok(ask, "the writer's ask should be resting on the book");
step(`Writer locked ${show(w.locked_collateral)} tJQQQ and listed ${show(ask.active_qty_now)} options at 20 tUSDC`, written.hash);

// Buy half an option. No fee on the book: the buyer pays price x quantity.
const qty = UNIT / 2n;
const cost = (qty * PRICE) / UNIT;
const usdcBefore = await flint.balance(tUSDC, writer.address);
const filled = await actions.fillAsk(buyer, ask.order.order_id, qty, cost + 1n);
let b = await flint.account(buyer.address, seriesId);
assert.ok(b.active_long > (49n * UNIT) / 100n && b.active_long <= qty, "the buyer should hold just under 0.5 options");
const premium = (await flint.balance(tUSDC, writer.address)) - usdcBefore;
assert.ok(premium >= cost - 1n && premium <= cost + 1n, "the writer should have received the premium in full");
step(`Buyer bought ${show(b.active_long)} options; writer received ${show(premium)} tUSDC of premium`, filled.hash);

// Let it decay, then take back what unlocked.
console.log(`    waiting ${WAIT_SEC}s for decay...`);
await sleep(WAIT_SEC * 1000);
const accrued = await actions.accrue(buyer, seriesId);
step(`Anyone can checkpoint the decay factor: now ${(Number(accrued.value) / 1e12).toFixed(6)}`, accrued.hash);
const jqqqBefore = await flint.balance(tJQQQ, writer.address);
const reclaimed = await actions.reclaim(writer, seriesId);
const back = (await flint.balance(tJQQQ, writer.address)) - jqqqBefore;
assert.ok(back > 0n, "decayed collateral should be reclaimable");
assert.equal(back, reclaimed.value.collateral + reclaimed.value.yield_amount, "the transfer should match what the contract reported");
step(`Writer reclaimed ${show(back)} tJQQQ of decayed collateral without closing the position`, reclaimed.hash);

// Exercise physically: pay the strike, receive the asset. No oracle involved.
b = await flint.account(buyer.address, seriesId);
const exerciseQty = sizeForExecution(b.active_long, 300);
const [bj, bu] = await Promise.all([flint.balance(tJQQQ, buyer.address), flint.balance(tUSDC, buyer.address)]);
const exercised = await actions.exercise(buyer, seriesId, exerciseQty);
const [aj, au] = await Promise.all([flint.balance(tJQQQ, buyer.address), flint.balance(tUSDC, buyer.address)]);
assert.equal(aj - bj, exerciseQty, "the buyer should receive exactly the collateral exercised");
const paid = bu - au;
const strikeDue = (exerciseQty * STRIKE) / UNIT;
assert.ok(paid >= strikeDue && paid <= strikeDue + 1n, "the buyer should pay exactly strike x quantity");
step(`Buyer exercised ${show(exerciseQty)} options: paid ${show(paid)} tUSDC, received ${show(aj - bj)} tJQQQ`, exercised.hash);

// The strike payment, less the 5 bps protocol fee, belongs to the series' writers pro rata.
const proceeds = await actions.reclaim(writer, seriesId);
assert.ok(proceeds.value.proceeds > 0n, "exercise proceeds should reach the writer");
step(`Writer collected ${show(proceeds.value.proceeds)} tUSDC of exercise proceeds`, proceeds.hash);

const cancelled = await actions.cancelAsk(writer, ask.order.order_id);
step("Writer cancelled the rest of the ask", cancelled.hash);

const audit = await flint.audit(seriesId);
assert.ok(audit.is_solvent, "the series must still cover every claim");
assert.ok(audit.reserve_actual >= audit.reserve_tracked, "the token balance must cover the tracked reserve");
w = await flint.account(writer.address, seriesId);
step(`Series #${seriesId} is solvent at ${(Number(audit.solvency_ratio_ppm) / 1e4).toFixed(2)}% coverage; the vault holds ${show(audit.vault_balance)} tJQQQ`);

console.log(`\nResources used per call (budget: ${CPU_BUDGET.toLocaleString("en-US")} CPU instructions)`);
for (const hash of sent) {
  const { fn, cpu, mem } = await used(hash);
  console.log(`    ${fn.padEnd(16)} ${cpu.toLocaleString("en-US").padStart(10)} CPU  ${(mem / 1024).toFixed(0).padStart(6)} KB  ${hash.slice(0, 8)}`);
  assert.ok(cpu < CPU_BUDGET, `${fn} used ${cpu} CPU instructions, over the budget`);
}

console.log("\nverify:testnet passed");
