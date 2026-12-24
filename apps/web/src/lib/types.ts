// JSON shapes served by `/api/v1/*`. Amounts are plain numbers in whole
// tokens for display; `raw` fields carry exact on-chain integers as strings
// for building transactions.

export type TokenInfo = { id: string; symbol: string; name: string; decimals: number };

export type SeriesStatus = "active" | "settlement_only" | "clawback_paused";
export type OracleStatus = "healthy" | "stale" | "deviation";

/** Chain time the numbers were read at, and how old they were when served. */
export type Stamp = { asOf: number; ageSec: number };

export type SeriesView = Stamp & {
  id: number;
  ticker: string;
  base: TokenInfo;
  quote: TokenInfo;
  /** What writers lock: the base asset for calls, the quote asset for puts. */
  collateral: TokenInfo;
  isCall: boolean;
  /** Quote tokens per whole base token. */
  strike: number;
  halfLifeSec: number;
  status: SeriesStatus;
  createdTs: number;
  seriesAgeSec: number;
  /** Share of an option minted at creation that is still alive, 0..1. */
  decayFactor: number;
  /** Live option claims outstanding. */
  liveSupply: number;
  vaultBalance: number;
  unclaimedCollateral: number;
  totalMinted: number;
  totalExercised: number;
  hasYield: boolean;
  bestAsk: number | null;
  askDepth: number;
  askCount: number;
  solvent: boolean;
  solvencyRatio: number;
  collateralFactor: number;
  /** Advisory only: never used for settlement. */
  refPrice: number | null;
  oracleStatus: OracleStatus | null;
  /** The five-minute series the guided demo runs on. */
  demo: boolean;
  /** A short-lived demo series that has fully decayed. */
  retired: boolean;
  raw: { strike: string; baseUnit: string };
};

export type AskRow = {
  orderId: string;
  seller: string;
  /** Quote tokens per whole live option. */
  price: number;
  qty: number;
  total: number;
  expiryTs: number;
  raw: { price: string; qty: string };
};

export type OrderbookView = Stamp & { seriesId: number; halfLifeSec: number; asks: AskRow[] };

export type SolvencyView = Stamp & {
  seriesId: number;
  status: SeriesStatus;
  solvent: boolean;
  solvencyRatio: number;
  vaultBalance: number;
  liquidCollateral: number;
  adapterValue: number;
  activeLongClaims: number;
  unclaimedShortCollateral: number;
  accruedYield: number;
  surplusDust: number;
  proceedsVault: number;
  proceedsClaimable: number;
  reserveTracked: number;
  reserveActual: number;
  collateralFactor: number;
  proceedsFactor: number;
  history: { ts: number; vault: number; claims: number; unclaimed: number; decay: number }[];
};

export type GuardFeed = {
  source: "Reflector" | "RedStone" | "Chainlink";
  ok: boolean;
  fresh: boolean;
  price: number | null;
  ageSec: number | null;
};

export type GuardAsset = {
  asset: string;
  status: OracleStatus;
  price: number | null;
  freshCount: number;
  spreadBps: number;
  maxStalenessSec: number;
  maxDeviationBps: number;
  /** True when all three sources are the repo's mock feed. */
  mock: boolean;
  feeds: GuardFeed[];
};

export type GuardView = Stamp & { assets: GuardAsset[] };

export type Position = {
  seriesId: number;
  ticker: string;
  halfLifeSec: number;
  status: SeriesStatus;
  activeLong: number;
  shortUnits: number;
  lockedCollateral: number;
  deposited: number;
  claimable: { collateral: number; yield: number; proceeds: number };
  raw: { activeLong: string };
};

export type PortfolioView = Stamp & {
  address: string;
  exists: boolean;
  /** `spendable` is less than `amount` for XLM only: some of it has to stay in the account. */
  balances: { token: TokenInfo; amount: number; spendable: number }[];
  positions: Position[];
  asks: (AskRow & { seriesId: number; ticker: string; halfLifeSec: number })[];
};

export type ProtocolEvent = {
  id: string;
  ledger: number;
  ts: number;
  contract: "market" | "book";
  type: string;
  seriesId: number | null;
  account: string | null;
  txHash: string;
  data: Record<string, unknown>;
};

export type FaucetResult = {
  address: string;
  accountCreated: boolean;
  drips: { symbol: string; amount?: number; hash?: string; error?: string }[];
};
