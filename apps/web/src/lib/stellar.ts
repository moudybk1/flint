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
// The client waits forever by default. An answer that takes this long is not coming, and counts as lost below.
server.httpClient.defaults.timeout = 10_000;

/** JSON-RPC code of "preflight queue full; retry later". */
const RPC_BUSY = -32004;
const RPC_TRIES = 5;
/**
 * The public RPC turns requests away when many arrive at once. Every call of `server` goes through this
 * one function, so all of them wait and ask again here: about six seconds in total, then the refusal stands.
 */
const post = server.httpClient.post.bind(server.httpClient);
server.httpClient.post = async <T>(...request: Parameters<typeof post>) => {
  for (let tries = 1; ; tries++) {
    try {
      const res = await post<T>(...request);
      if ((res.data as { error?: { code?: number } })?.error?.code !== RPC_BUSY || tries === RPC_TRIES) return res;
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      const refused = status === 429 || status === 503;
      // No answer at all. A transaction may have been taken all the same, and sending it again once it
      // has landed reads as a bad sequence number, so only its refusals are retried.
      const lost = (!status || status >= 500) && request[1]?.method !== "sendTransaction";
      if (tries === RPC_TRIES || !(refused || lost)) throw err;
    }
    // 0.4, 0.8, 1.6 and 3.2 seconds, spread out so a crowd does not come back all at once.
    await new Promise((r) => setTimeout(r, 200 * 2 ** tries * (0.75 + Math.random() / 2)));
  }
};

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
/** The same for a new series: numbers it may still take if others open one first, and the size of one. */
const SPARE_SERIES = 5;
const SERIES_BYTES = 1_800;
/** Max inclusion fee per transaction, in stroops (0.01 XLM). */
const MAX_INCLUSION_FEE = "100000";
/** XLM left alone when a wallet uses all it can, for this call's fee and the ones after it. 5 XLM: a call takes 0.05 to 0.3, and Testnet's rent moves several-fold. */
const FEE_RESERVE = 50_000_000n;
/** What the network makes an account keep: two of these, and one for each trustline, offer, signer or data entry. */
const BASE_RESERVE = 5_000_000n;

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

const TOKEN_ERRORS: Record<number, string> = {
  2: "Not enough balance for that.",
  3: "Token allowance too low.",
  4: "The faucet only pays once every 5 minutes per address.",
};
/** Codes repeat between contracts, so each has its own table. */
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
    9: "The book for this series is full. Try a lower price, or try again in a moment.",
    10: "You hold fewer live options than that. They decay every second, so try a slightly smaller amount.",
  },
  [CONTRACTS.tJQQQ]: TOKEN_ERRORS,
  [CONTRACTS.tUSDC]: TOKEN_ERRORS,
  [CONTRACTS.tSAFO]: TOKEN_ERRORS,
  [CONTRACTS.XLM]: { 10: "Not enough XLM for that. Some has to stay in the wallet for network fees and the account's minimum balance." },
};

/**
 * The contract that refused a call. An error passes through every contract that was waiting for the answer,
 * so it is the first to report `code` in the run of errors that ends the trace.
 */
function refusedBy(events: xdr.DiagnosticEvent[], code: number): string | undefined {
  let id: string | undefined;
  for (const { event } of [...events].reverse()) {
    const [kind, err] = event.body.v0.topics;
    const name = kind && scValToNative(kind);
    if (name === "error" && event.contractId && err?.type === "scvError" && err.error.type === "sceContract" && err.error.contractCode === code) {
      id = Address.contract(event.contractId.value).toString();
    } else if (id && name !== "error" && name !== "log") break;
  }
  return id;
}

/** Turns a simulation or submission failure into a sentence a person can act on. `events` is the simulation's trace. */
export function explain(raw: unknown, events: xdr.DiagnosticEvent[] = []): string {
  // The SDK throws the RPC's own error object, which is not an Error.
  const text = String((raw as { message?: unknown } | null)?.message ?? raw);
  const code = /Error\(Contract, #(\d+)\)/.exec(text);
  if (code) {
    const n = Number(code[1]);
    return ERRORS[refusedBy(events, n) ?? ""]?.[n] ?? `The contract rejected this (code ${n}).`;
  }
  if (/Error\(Auth,/.test(text)) {
    return "The signature no longer matches the transaction. Please try again.";
  }
  if (/txBadSeq|tx_bad_seq/i.test(text)) return "Another transaction from this wallet just landed. Please try again.";
  if (/queue full|retry later|status code (429|503)/i.test(text)) return "Testnet is too busy to answer right now. Please try again in a moment.";
  if (/timeout of|timed out|fetch failed|failed to fetch|load failed|networkerror/i.test(text)) {
    return "The connection dropped before an answer came. Check your Portfolio before trying again: it may have gone through.";
  }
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
  const sim = await server.simulateTransaction(tx);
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

/**
 * Entries a call may touch by the time it executes, beyond those its simulation touched. A transaction
 * fails on any entry it did not name, and others move the series while it is in flight.
 */
type MayTouch = { read?: xdr.LedgerKey[]; write: xdr.LedgerKey[]; writeBytes: number; diskReadBytes?: number };

const entry = (contractId: string, key: xdr.ScVal, durability: "temporary" | "persistent" = "persistent") =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: Address.fromString(contractId).toScAddress(), key, durability: xdr.ContractDataDurability[durability] }),
  );

/** The order numbers after `orderId`, for a listing that is overtaken by others. */
const spareOrders = (orderId: bigint): MayTouch => ({
  write: Array.from({ length: SPARE_ORDERS }, (_, n) =>
    entry(CONTRACTS.book, xdr.ScVal.scvVec([arg.symbol("Order"), arg.u64(orderId + BigInt(n + 1))]), "temporary"),
  ),
  writeBytes: SPARE_ORDERS * ORDER_BYTES,
});

/** The series numbers after `seriesId`, for a new series that is overtaken by others. */
const spareSeries = (seriesId: bigint): MayTouch => ({
  write: Array.from({ length: SPARE_SERIES }, (_, n) => entry(CONTRACTS.market, xdr.ScVal.scvVec([arg.symbol("Series"), arg.u64(seriesId + BigInt(n + 1))]))),
  writeBytes: SPARE_SERIES * SERIES_BYTES,
});

let adapterReads: Promise<xdr.LedgerKey[]> | undefined;
/**
 * What reading the yield adapter touches. A call simulated in the same second as the series' last
 * settlement skips the adapter, and executes a ledger later, when it is read. Looked up once; without
 * an answer the call goes out as it was simulated.
 */
// ponytail: knows the deployed adapter only. A series opened with another one still fails in that second.
const readsOfAdapter = () =>
  (adapterReads ??= server.simulateTransaction(invocation(new Account(READ_SOURCE, "0"), CONTRACTS.yieldAdapter, "share_price", [])).then((sim) => {
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    return sim.transactionData.getReadOnly();
  })).catch(() => {
    adapterReads = undefined;
    return [];
  });

/**
 * What the market needs to pay `to` in each of `tokens`, whether or not anything is due yet: every entry
 * an empty payment touches (which ones depends on the token) plus the market's own reserve count.
 */
async function payouts(to: string, tokens: string[]): Promise<MayTouch> {
  const sims = await Promise.all(
    tokens.map((t) => server.simulateTransaction(invocation(new Account(READ_SOURCE, "0"), t, "transfer", [arg.address(CONTRACTS.market), arg.address(to), arg.i128(0n)]))),
  );
  const paid = sims.flatMap((sim) => (rpc.Api.isSimulationSuccess(sim) ? [sim.transactionData] : []));
  // The simulated payment signs for the market with a one-time nonce. The real one needs none.
  const lasting = (key: xdr.LedgerKey) => key.type !== "contractData" || key.contractData.key.type !== "scvLedgerKeyNonce";
  return {
    read: paid.flatMap((data) => data.getReadOnly()),
    write: [
      ...paid.flatMap((data) => data.getReadWrite().filter(lasting)),
      ...tokens.map((t) => entry(CONTRACTS.market, xdr.ScVal.scvVec([arg.symbol("Reserve"), arg.address(t)]))),
    ],
    writeBytes: paid.reduce((sum, data) => sum + data.build().resources.writeBytes, tokens.length * 200),
    diskReadBytes: paid.reduce((sum, data) => sum + data.build().resources.diskReadBytes, 0),
  };
}

function widen(data: SorobanDataBuilder, extra: MayTouch) {
  const id = (key: xdr.LedgerKey) => key.toXdr("base64");
  // An entry may be named once, in one list: writable wins.
  const write = new Map([...data.getReadWrite(), ...extra.write].map((key) => [id(key), key]));
  const read = new Map([...data.getReadOnly(), ...(extra.read ?? [])].filter((key) => !write.has(id(key))).map((key) => [id(key), key]));
  const { resources, resourceFee } = data.build();
  data
    .setFootprint([...read.values()], [...write.values()])
    .setResources(resources.instructions + INSTRUCTION_LEEWAY, resources.diskReadBytes + (extra.diskReadBytes ?? 0), resources.writeBytes + extra.writeBytes)
    // Pays for naming them (about 0.01 XLM); what is not used is refunded.
    .setResourceFee(BigInt(resourceFee) + 200_000n);
}

/** The call certainly changed nothing: it was refused in simulation, or it failed on-chain. Only then is it safe to try something else. */
export class NothingTaken extends Error {}

/** Simulates, budgets, signs, submits and waits for one contract call. `mayTouch` gets the simulated result. */
export async function invoke<T = unknown>(
  signer: Signer,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  mayTouch?: (simulated: T) => MayTouch | void,
): Promise<Receipt<T>> {
  const account = await server.getAccount(signer.address);
  const raw = invocation(account, contractId, method, args);
  const settles = contractId === CONTRACTS.market || contractId === CONTRACTS.book;
  const [sim, adapter] = await Promise.all([server.simulateTransaction(raw, { cpuInstructions: INSTRUCTION_LEEWAY }), settles ? readsOfAdapter() : []]);
  if (rpc.Api.isSimulationError(sim)) throw new NothingTaken(explain(sim.error, sim.events));
  const extra = (mayTouch && sim.result && mayTouch(scValToNative(sim.result.retval) as T)) || { write: [], writeBytes: 0 };
  if (settles) widen(sim.transactionData, { ...extra, read: [...(extra.read ?? []), ...adapter] });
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
  // It has been sent by now, so a node that stops answering means "not confirmed", never "try again".
  const done = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1_000 }).catch(() => undefined);
  // Simulation catches contract errors before anything is sent, so failing here
  // means chain state moved between preparing and executing.
  if (done?.status === rpc.Api.GetTransactionStatus.FAILED) {
    throw new NothingTaken("The transaction failed on-chain because the series moved on while it was in flight. Nothing was taken beyond the network fee. Please try again.");
  }
  if (done?.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error("The network did not confirm the transaction in time. Check your wallet's history before retrying.");
  }
  return { hash: sent.hash, value: (done.returnValue ? scValToNative(done.returnValue) : undefined) as T };
}

export const bigintSafe = (_: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

/** Asks Friendbot for 10,000 Testnet XLM. It creates a missing account and tops up one that holds less than that. */
export async function friendbot(address: string): Promise<void> {
  // It turns some requests away when several accounts ask at once. 400 means the account has its XLM by now.
  for (let tries = 1; ; tries++) {
    const res = await fetch(`${FRIENDBOT_URL}?addr=${address}`, { signal: AbortSignal.timeout(20_000) }).catch(() => undefined);
    if (res?.ok || res?.status === 400) return;
    if (tries === 4) throw new Error("Friendbot could not fund this wallet. Try again in a minute.");
    await new Promise((r) => setTimeout(r, tries * 1_000));
  }
}

/** Creates and funds a Testnet account through Friendbot if it does not exist. */
export async function ensureFunded(address: string): Promise<boolean> {
  const exists = () => server.getAccount(address).then(() => true, () => false);
  if (await exists()) return false;
  await friendbot(address);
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
  collateral_nominal: bigint;
  proceeds_nominal: bigint;
  yield_unpaid: bigint;
  liquid_collateral: bigint;
  liquid_proceeds: bigint;
  adapter_shares: bigint;
  collateral_factor: bigint;
  proceeds_factor: bigint;
  collateral_haircut: AssetHaircut;
  proceeds_haircut: AssetHaircut;
};

/** What issuer clawbacks have left of the market's holdings of an asset. */
export type AssetHaircut = { factor: bigint; epoch: number };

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

/** What one request for ledger entries may name. */
const KEYS_PER_READ = 200;
/** What the market stored under each of `keys`, 200 to a request where a simulation reads one. Archived entries are found too. */
async function stored<T>(keys: xdr.ScVal[]): Promise<(T | undefined)[]> {
  const wanted = keys.map((key) => entry(market, key));
  const pages = Array.from({ length: Math.ceil(keys.length / KEYS_PER_READ) }, (_, i) => server.getLedgerEntries(...wanted.slice(i * KEYS_PER_READ, (i + 1) * KEYS_PER_READ)));
  const found = new Map((await Promise.all(pages)).flatMap((page) => page.entries).map((e) => [e.key.toXdr("base64"), e.val]));
  return wanted.map((key) => {
    const data = found.get(key.toXdr("base64"));
    return data?.type === "contractData" ? (scValToNative(data.contractData.val) as T) : undefined;
  });
}
const positionKey = (kind: "LongPos" | "ShortPos", id: number, address: string) => xdr.ScVal.scvVec([arg.symbol(kind), arg.u64(id), arg.address(address)]);

export const flint = {
  seriesCount: async () => Number((await read<{ next_series_id: bigint }>(market, "get_config")).next_series_id) - 1,
  series: (id: number) => read<SeriesState>(market, "get_series", arg.u64(id)),
  audit: (id: number) => read<SolvencyReport>(market, "get_solvency_audit", arg.u64(id)),
  /** Every series as it was last written: without the decay, yield and clawbacks since, which `series` works in. */
  storedSeries: (count: number) => stored<SeriesState>(Array.from({ length: count }, (_, i) => xdr.ScVal.scvVec([arg.symbol("Series"), arg.u64(i + 1)]))),
  haircuts: async (assets: string[]) => {
    const found = await stored<AssetHaircut>(assets.map((a) => xdr.ScVal.scvVec([arg.symbol("Haircut"), arg.address(a)])));
    return new Map(assets.map((a, i) => [a, found[i] ?? { factor: 10n ** 18n, epoch: 0 }]));
  },
  /** Which of these series an address has ever held or written, and not closed for good. */
  heldAmong: async (address: string, ids: number[]) => {
    const [long, short] = await Promise.all((["LongPos", "ShortPos"] as const).map((kind) => stored(ids.map((id) => positionKey(kind, id, address)))));
    return new Set(ids.filter((_, i) => long[i] !== undefined || short[i] !== undefined));
  },
  /**
   * The open asks of a series, cheapest first. The book remembers what was listed, but an ask can only deliver what
   * its seller still holds, and exercising spends listed options too. So each is cut to what is left to back it.
   */
  asks: async (id: number): Promise<AskView[]> => {
    const asks = await read<AskView[]>(book, "get_orders", arg.u64(id));
    if (!asks.length) return asks;
    const sellers = [...new Set(asks.map((a) => a.order.seller))];
    const long = await stored<bigint>(sellers.map((s) => positionKey("LongPos", id, s)));
    const held = new Map(sellers.map((s, i) => [s, long[i] ?? 0n]));
    return asks
      .sort((a, b) => Number(a.order.price_per_active_unit - b.order.price_per_active_unit) || Number(a.order.order_id - b.order.order_id))
      .map((a) => {
        const { seller, remaining_scaled: listed } = a.order;
        const left = held.get(seller)!;
        const backed = left < listed ? left : listed;
        held.set(seller, left - backed);
        return backed === listed ? a : { ...a, active_qty_now: (a.active_qty_now * backed) / listed, total_quote_now: (a.total_quote_now * backed) / listed };
      });
  },
  account: (address: string, id: number) =>
    read<AccountView>(market, "get_account_view", arg.address(address), arg.u64(id)),
  guardAssets: () => read<string[]>(oracleGuard, "list_assets"),
  guard: (symbol: string) => read<GuardReport>(oracleGuard, "get_report", arg.symbol(symbol)),
  balance: (tokenId: string, address: string) => readOr<bigint>(0n, tokenId, "balance", arg.address(address)),
  /** The XLM a wallet can part with: never the whole balance. Throws when there is no such account. */
  spendableXlm: async (address: string) => {
    const { balance, numSubEntries, ext } = await server.getAccountEntry(address);
    const v1 = ext.type === "v1" ? ext.v1 : undefined;
    const sponsor = v1?.ext.type === "v2" ? v1.ext.v2 : undefined;
    const entries = 2 + numSubEntries + (sponsor?.numSponsoring ?? 0) - (sponsor?.numSponsored ?? 0);
    const left = balance - (v1?.liabilities.selling ?? 0n) - BigInt(entries) * BASE_RESERVE - FEE_RESERVE;
    return left > 0n ? left : 0n;
  },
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
    ], spareSeries),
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
    ], ([orderId]) => spareOrders(orderId)),
  placeAsk: (s: Signer, seriesId: number, activeQty: bigint, price: bigint, ttlSec: number) =>
    invoke<bigint>(s, book, "place_ask", [
      arg.address(s.address),
      arg.u64(seriesId),
      arg.i128(activeQty),
      arg.i128(price),
      arg.u64(ttlSec),
    ], spareOrders),
  fillAsk: (s: Signer, orderId: bigint, activeQty: bigint, maxQuote: bigint) =>
    invoke<[bigint, bigint]>(s, book, "fill_ask", [
      arg.address(s.address),
      arg.u64(orderId),
      arg.i128(activeQty),
      arg.i128(maxQuote),
    ], ([filled]) => {
      // The book fills what it can. What is left keeps decaying, so its cost would not match the signature by the time it lands.
      if (filled < activeQty) throw new NothingTaken("Less is left on this offer than you asked for: someone else was first. Nothing was taken. Please try again.");
    }),
  /** Buys from the first of these offers that still has it: another buyer can empty one while this purchase is in flight. */
  fillFirst: async (s: Signer, offers: { orderId: bigint; qty: bigint; maxQuote: bigint }[]) => {
    for (const [i, o] of offers.entries()) {
      try {
        return await actions.fillAsk(s, o.orderId, o.qty, o.maxQuote);
      } catch (err) {
        // Anything less certain than "nothing was taken" must not lead to a second purchase.
        if (!(err instanceof NothingTaken) || i === offers.length - 1) throw err;
      }
    }
    throw new Error("Nothing is for sale right now.");
  },
  cancelAsk: (s: Signer, orderId: bigint) =>
    invoke<null>(s, book, "cancel_ask", [arg.address(s.address), arg.u64(orderId)]),
  exercise: (s: Signer, seriesId: number, activeQty: bigint) =>
    invoke<bigint>(s, market, "exercise", [arg.address(s.address), arg.u64(seriesId), arg.i128(activeQty)]),
  /**
   * What is due changes between simulation and execution: more decays every ledger, and someone else's
   * exercise adds proceeds in the other token. So a reclaim is ready to be paid in both.
   */
  reclaim: async (s: Signer, seriesId: number) => {
    const { base_asset, quote_asset } = (await flint.series(seriesId)).config;
    const both = await payouts(s.address, [base_asset, quote_asset]);
    return invoke<AccountView["claimable"]>(s, market, "reclaim_decayed", [arg.address(s.address), arg.u64(seriesId)], () => both);
  },
  accrue: (s: Signer, seriesId: number) => invoke<bigint>(s, market, "accrue_decay", [arg.u64(seriesId)]),
  syncClawback: (s: Signer, seriesId: number) =>
    invoke<bigint>(s, market, "sync_clawback_haircut", [arg.u64(seriesId)]),
};
