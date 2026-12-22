// Everything that talks to Stellar: reads (simulation only), transaction
// building, signing hand-off and submission. Runs unchanged in the browser,
// in Next.js route handlers and in the Node scripts under `scripts/`.
import {
  Account,
  Address,
  Contract,
  Keypair,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

import { CONTRACTS, FRIENDBOT_URL, NETWORK_PASSPHRASE, RPC_URL } from "./deployment.ts";

export const server = new rpc.Server(RPC_URL);

/** Any valid address works as the source of a read-only simulation. */
const READ_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
/**
 * Extra CPU budget on top of what simulation measured. A transaction executes
 * one or more ledgers after it was simulated; by then more decay and yield
 * have to be accrued, which costs instructions simulation never saw.
 */
const INSTRUCTION_LEEWAY = 3_000_000;
/**
 * Order numbers a listing may still take if others list first. The book numbers orders in sequence and a
 * transaction only touches the entries it named when it was simulated, so naming just the next number
 * lets one listing through per ledger and fails the rest. Twenty is what still fits: Testnet writes 297 KB
 * per ledger, and a listing with this much room reserves about 14 KB of it.
 */
const SPARE_ORDERS = 20;
/** Bytes one earlier listing adds to what this one writes: its order (named here, so counted) and its place in the series' list. */
const ORDER_BYTES = 480;
/** Max inclusion fee per transaction, in stroops (0.01 XLM). */
const MAX_INCLUSION_FEE = "100000";

// --- ScVal encoding ---------------------------------------------------------

export const arg = {
  address: (a: string) => Address.fromString(a).toScVal(),
  i128: (v: bigint) => nativeToScVal(v, { type: "i128" }),
  u64: (v: bigint | number) => nativeToScVal(BigInt(v), { type: "u64" }),
  u32: (v: number) => xdr.ScVal.scvU32(v),
  bool: (v: boolean) => xdr.ScVal.scvBool(v),
  symbol: (v: string) => xdr.ScVal.scvSymbol(v),
  none: () => xdr.ScVal.scvVoid(),
};

// --- Errors -----------------------------------------------------------------

const ERRORS: Record<string, Record<number, string>> = {
  [CONTRACTS.market]: {
    1: "Not authorized for this action.",
    2: "That series does not exist.",
    3: "Those parameters are not valid for this series.",
    4: "This series no longer accepts new mints. Existing positions can still be exercised and reclaimed.",
    5: "That amount is too small to register on-chain.",
    6: "You hold fewer live options than that. They decay every second, so try a slightly smaller amount.",
    7: "The allowance for this transfer is too low.",
    8: "That expiry is already in the past.",
    9: "The token moved a different amount than requested.",
    10: "An issuer clawback hit this asset and has not been absorbed yet. Run the haircut sync on the Audit screen.",
    11: "The yield venue cannot return collateral right now. Try again shortly.",
    12: "That number is too large for the contract's fixed-point math.",
    13: "These options have fully decayed.",
  },
  [CONTRACTS.book]: {
    1: "Check the quantity, price and time-to-live.",
    2: "That ask is gone. It was filled, cancelled or expired.",
    3: "That ask has expired.",
    4: "Only the seller can cancel this ask.",
    5: "This series is paused and cannot be traded.",
    6: "Orders must be worth at least 1 tUSDC.",
    7: "The price moved past your limit. Nothing was spent.",
    8: "Nothing left to fill on that ask.",
    9: "The book for this series is full. Try again in a moment.",
  },
};
const TOKEN_ERRORS: Record<number, string> = {
  2: "Not enough balance for that.",
  3: "Token allowance too low.",
  4: "The faucet only pays once every 5 minutes per address.",
};

/** Turns a simulation or submission failure into a sentence a person can act on. */
export function explain(raw: unknown): string {
  const text = raw instanceof Error ? raw.message : String(raw);
  const code = /Error\(Contract, #(\d+)\)/.exec(text);
  if (code) {
    const n = Number(code[1]);
    // The failing contract is the last one named before the error in the trace.
    const culprit = Object.keys(ERRORS).find((id) => text.includes(id) && ERRORS[id][n]);
    const failedIn = /failed.*?(C[A-Z2-7]{55})/s.exec(text)?.[1];
    const table = (failedIn && ERRORS[failedIn]) || (culprit && ERRORS[culprit]);
    return table?.[n] ?? TOKEN_ERRORS[n] ?? `The contract rejected this (code ${n}).`;
  }
  if (/Error\(Auth,/.test(text)) {
    return "The signature no longer matches the transaction. Please try again.";
  }
  if (/txBadSeq|tx_bad_seq/i.test(text)) return "Another transaction from this wallet just landed. Please try again.";
  if (/txInsufficient|underfunded/i.test(text)) return "Not enough XLM to pay the network fee.";
  if (/Account not found|404/.test(text)) return "This wallet has no Testnet account yet. Get test funds first.";
  return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

// --- Reads ------------------------------------------------------------------

function invocation(source: Account, contractId: string, method: string, args: xdr.ScVal[]) {
  return new TransactionBuilder(source, { fee: MAX_INCLUSION_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(180)
    .build();
}

/** Calls a view function through simulation. Costs nothing and signs nothing. */
export async function read<T>(contractId: string, method: string, ...args: xdr.ScVal[]): Promise<T> {
  const tx = invocation(new Account(READ_SOURCE, "0"), contractId, method, args);
  // One retry: the public RPC occasionally drops a request under load.
  const sim = await server.simulateTransaction(tx).catch(async () => {
    await new Promise((r) => setTimeout(r, 400));
    return server.simulateTransaction(tx);
  });
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method}: ${sim.error}`);
  if (!sim.result) throw new Error(`${method}: no result`);
  return scValToNative(sim.result.retval) as T;
}

/** Like `read`, but `fallback` instead of throwing (missing account, dead feed). */
export async function readOr<T>(fallback: T, contractId: string, method: string, ...args: xdr.ScVal[]): Promise<T> {
  try {
    return await read<T>(contractId, method, ...args);
  } catch {
    return fallback;
  }
}

// --- Writes -----------------------------------------------------------------

export type Signer = { address: string; sign: (xdrBase64: string) => Promise<string> };
export type Receipt<T = unknown> = { hash: string; value: T };

export function keypairSigner(keypair: Keypair): Signer {
  return {
    address: keypair.publicKey(),
    sign: async (envelope) => {
      const tx = TransactionBuilder.fromXDR(envelope, NETWORK_PASSPHRASE);
      tx.sign(keypair);
      return tx.toXDR();
    },
  };
}

/** Lets a simulated listing land on any of the next `SPARE_ORDERS` order numbers as well as on `orderId`. */
function withSpareOrders(data: SorobanDataBuilder, orderId: bigint): SorobanDataBuilder {
  const spare = Array.from({ length: SPARE_ORDERS }, (_, n) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: Address.fromString(CONTRACTS.book).toScAddress(),
        key: xdr.ScVal.scvVec([arg.symbol("Order"), arg.u64(orderId + BigInt(n + 1))]),
        durability: xdr.ContractDataDurability.temporary,
      }),
    ),
  );
  const { resources, resourceFee } = data.build();
  return data
    .appendFootprint([], spare)
    .setResources(resources.instructions, resources.diskReadBytes, resources.writeBytes + SPARE_ORDERS * ORDER_BYTES)
    // Pays for naming the extra entries (about 0.01 XLM); what is not used is refunded.
    .setResourceFee(BigInt(resourceFee) + 200_000n);
}

/** Simulates, budgets, signs, submits and waits for one contract call. `listed` reads the new order's number from the result of a call that lists. */
export async function invoke<T = unknown>(
  signer: Signer,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  listed?: (value: T) => bigint,
): Promise<Receipt<T>> {
  const account = await server.getAccount(signer.address);
  const raw = invocation(account, contractId, method, args);
  const sim = await server.simulateTransaction(raw, { cpuInstructions: INSTRUCTION_LEEWAY });
  if (rpc.Api.isSimulationError(sim)) throw new Error(explain(sim.error));
  if (listed && sim.result) withSpareOrders(sim.transactionData, listed(scValToNative(sim.result.retval) as T));
  const prepared = rpc.assembleTransaction(raw, sim).build();

  const signed = TransactionBuilder.fromXDR(await signer.sign(prepared.toXDR()), NETWORK_PASSPHRASE) as Transaction;
  let sent = await server.sendTransaction(signed);
  // The node did not queue it (it is busy). The same envelope can be sent again: it lands at most once.
  for (let tries = 0; sent.status === "TRY_AGAIN_LATER" && tries < 8; tries++) {
    await new Promise((r) => setTimeout(r, 1_000));
    sent = await server.sendTransaction(signed);
  }
  if (sent.status === "TRY_AGAIN_LATER") throw new Error("Testnet is too busy to take the transaction right now. Nothing was sent. Please try again.");
  if (sent.status === "ERROR") {
    // e.g. txBadSeq when another transaction from this wallet landed first.
    const detail = JSON.stringify(sent.errorResult?.toXdrObject() ?? "", bigintSafe);
    throw new Error(explain(/txBadSeq|txInsufficient/i.test(detail) ? detail : "The network rejected the transaction. Please try again."));
  }
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1_000 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    // Simulation catches contract errors before anything is sent, so reaching
    // this means chain state moved between preparing and executing.
    throw new Error(
      done.status === rpc.Api.GetTransactionStatus.FAILED
        ? "The transaction failed on-chain because the series moved on while it was in flight. Nothing was taken beyond the network fee. Please try again."
        : "The network did not confirm the transaction in time. Check your wallet's history before retrying.",
    );
  }
  return { hash: sent.hash, value: (done.returnValue ? scValToNative(done.returnValue) : undefined) as T };
}

export const bigintSafe = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

/** Creates and funds a Testnet account through Friendbot if it does not exist. */
export async function ensureFunded(address: string): Promise<boolean> {
  const exists = () => server.getAccount(address).then(() => true, () => false);
  if (await exists()) return false;
  // Friendbot turns some requests away when several accounts ask at once. 400 means the account exists by now.
  for (let tries = 1; ; tries++) {
    const res = await fetch(`${FRIENDBOT_URL}?addr=${address}`).catch(() => undefined);
    if (res?.ok || res?.status === 400) break;
    if (tries === 4) throw new Error("Friendbot could not fund this wallet. Try again in a minute.");
    await new Promise((r) => setTimeout(r, tries * 1_000));
  }
  // The RPC node can trail Friendbot by a ledger.
  for (let tries = 0; tries < 10 && !(await exists()); tries++) await new Promise((r) => setTimeout(r, 1_000));
  return true;
}

// --- Chain shapes (as `scValToNative` returns them) -----------------------------

export type SeriesState = {
  config: {
    series_id: bigint;
    base_asset: string;
    quote_asset: string;
    strike_price: bigint;
    is_call: boolean;
    half_life_sec: bigint;
    yield_adapter: string | null;
    liquid_buffer_bps: number;
  };
  creator: string;
  status: number;
  base_unit: bigint;
  created_ts: bigint;
  decay_factor: bigint;
  last_update_ts: bigint;
  total_scaled_long: bigint;
  total_minted: bigint;
  total_exercised: bigint;
  epoch: number;
  scale: number;
};

export type SolvencyReport = {
  status: number;
  vault_balance: bigint;
  liquid_collateral: bigint;
  adapter_value: bigint;
  active_long_claims: bigint;
  unclaimed_short_collateral: bigint;
  accrued_yield: bigint;
  surplus_dust: bigint;
  proceeds_vault: bigint;
  proceeds_claimable: bigint;
  solvency_ratio_ppm: bigint;
  is_solvent: boolean;
  reserve_tracked: bigint;
  reserve_actual: bigint;
  collateral_factor: bigint;
  proceeds_factor: bigint;
};

export type AskView = {
  order: {
    order_id: bigint;
    series_id: bigint;
    seller: string;
    initial_scaled: bigint;
    remaining_scaled: bigint;
    price_per_active_unit: bigint;
    expiry_ts: bigint;
    allowance_left: bigint;
  };
  active_qty_now: bigint;
  total_quote_now: bigint;
};

export type GuardReport = {
  asset: string;
  status: number;
  price: bigint;
  fresh_count: number;
  spread_bps: number;
  max_staleness_sec: bigint;
  max_deviation_bps: number;
  now: bigint;
  feeds: { source: number; ok: boolean; price: bigint; timestamp: bigint; age_sec: bigint; fresh: boolean }[];
};

export type AccountView = {
  active_long: bigint;
  short_units: bigint;
  locked_collateral: bigint;
  deposited: bigint;
  claimable: { collateral: bigint; yield_amount: bigint; proceeds: bigint };
};

// --- Flint reads ----------------------------------------------------------------

const { market, book, oracleGuard } = CONTRACTS;

export const flint = {
  seriesCount: async () => Number((await read<{ next_series_id: bigint }>(market, "get_config")).next_series_id) - 1,
  series: (id: number) => read<SeriesState>(market, "get_series", arg.u64(id)),
  audit: (id: number) => read<SolvencyReport>(market, "get_solvency_audit", arg.u64(id)),
  asks: (id: number) => read<AskView[]>(book, "get_orders", arg.u64(id)),
  account: (address: string, id: number) =>
    read<AccountView>(market, "get_account_view", arg.address(address), arg.u64(id)),
  guardAssets: () => read<string[]>(oracleGuard, "list_assets"),
  guard: (symbol: string) => read<GuardReport>(oracleGuard, "get_report", arg.symbol(symbol)),
  balance: (tokenId: string, address: string) => readOr<bigint>(0n, tokenId, "balance", arg.address(address)),
};

// --- Flint actions ----------------------------------------------------------------

export const actions = {
  faucet: (s: Signer, tokenId: string, to: string) => invoke<bigint>(s, tokenId, "faucet", [arg.address(to)]),
  createSeries: (s: Signer, base: string, quote: string, strike: bigint, isCall: boolean, halfLifeSec: number) =>
    invoke<bigint>(s, market, "create_series", [
      arg.address(s.address),
      arg.address(base),
      arg.address(quote),
      arg.i128(strike),
      arg.bool(isCall),
      arg.u64(halfLifeSec),
      arg.none(),
    ]),
  /** Lock collateral and keep the options (no listing). */
  mint: (s: Signer, seriesId: number, collateral: bigint) =>
    invoke<[bigint, bigint]>(s, market, "mint_option", [arg.address(s.address), arg.u64(seriesId), arg.i128(collateral)]),
  /** Write & Earn: lock collateral and list every option minted, in one signature. */
  mintAndAsk: (s: Signer, seriesId: number, collateral: bigint, price: bigint, ttlSec: number) =>
    invoke<[bigint, bigint]>(s, book, "mint_and_ask", [
      arg.address(s.address),
      arg.u64(seriesId),
      arg.i128(collateral),
      arg.i128(price),
      arg.u64(ttlSec),
    ], ([orderId]) => orderId),
  placeAsk: (s: Signer, seriesId: number, activeQty: bigint, price: bigint, ttlSec: number) =>
    invoke<bigint>(s, book, "place_ask", [
      arg.address(s.address),
      arg.u64(seriesId),
      arg.i128(activeQty),
      arg.i128(price),
      arg.u64(ttlSec),
    ], (orderId) => orderId),
  fillAsk: (s: Signer, orderId: bigint, activeQty: bigint, maxQuote: bigint) =>
    invoke<[bigint, bigint]>(s, book, "fill_ask", [
      arg.address(s.address),
      arg.u64(orderId),
      arg.i128(activeQty),
      arg.i128(maxQuote),
    ]),
  cancelAsk: (s: Signer, orderId: bigint) =>
    invoke<null>(s, book, "cancel_ask", [arg.address(s.address), arg.u64(orderId)]),
  exercise: (s: Signer, seriesId: number, activeQty: bigint) =>
    invoke<bigint>(s, market, "exercise", [arg.address(s.address), arg.u64(seriesId), arg.i128(activeQty)]),
  /**
   * A reclaim simulated in the ledger that last settled the position pays nothing, so its footprint
   * holds no token transfer; a ledger later something has decayed and the call fails on-chain.
   * So wait until the chain itself shows a payout before simulating.
   */
  reclaim: async (s: Signer, seriesId: number) => {
    for (let tries = 0; tries < 8; tries++) {
      const due = (await flint.account(s.address, seriesId)).claimable;
      if (due.collateral + due.yield_amount + due.proceeds > 0n) break;
      await new Promise((r) => setTimeout(r, 1_000));
    }
    // Still nothing after eight seconds: nothing is accruing, so simulation and execution agree.
    return invoke<AccountView["claimable"]>(s, market, "reclaim_decayed", [arg.address(s.address), arg.u64(seriesId)]);
  },
  accrue: (s: Signer, seriesId: number) => invoke<bigint>(s, market, "accrue_decay", [arg.u64(seriesId)]),
  syncClawback: (s: Signer, seriesId: number) =>
    invoke<bigint>(s, market, "sync_clawback_haircut", [arg.u64(seriesId)]),
};
