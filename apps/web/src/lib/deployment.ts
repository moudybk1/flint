// Single source of truth for where Flint lives: written by
// `scripts/deploy-testnet.sh`. Everything in it is public on-chain data.
import deployment from "../../../../deployments/testnet.json" with { type: "json" };

export const DEPLOYMENT = deployment;
export const CONTRACTS = deployment.contracts;
export const NETWORK_PASSPHRASE = deployment.networkPassphrase;
export const EXPLORER = deployment.explorer;
/** Public Testnet RPC unless overridden (see `.env.example`). */
export const RPC_URL = process.env.NEXT_PUBLIC_FLINT_RPC_URL || deployment.rpcUrl;
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

export type Token = { id: string; symbol: string; decimals: number; name: string };

/** Tokens the terminal knows by name. Every one has 7 decimals. */
export const TOKENS: Record<string, Token> = Object.fromEntries(
  (
    [
      [CONTRACTS.tJQQQ, "tJQQQ", "Test JQQQ (mock RWA)"],
      [CONTRACTS.tUSDC, "tUSDC", "Test USDC"],
      [CONTRACTS.tSAFO, "tSAFO", "Test SAFO (clawback drill)"],
      [CONTRACTS.XLM, "XLM", "Stellar Lumens"],
    ] as const
  ).map(([id, symbol, name]) => [id, { id, symbol, name, decimals: 7 }]),
);

export function token(id: string): Token {
  return TOKENS[id] ?? { id, symbol: `${id.slice(0, 4)}…${id.slice(-4)}`, name: "Unknown token", decimals: 7 };
}

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const contractUrl = (id: string) => `${EXPLORER}/contract/${id}`;
export const accountUrl = (id: string) => `${EXPLORER}/account/${id}`;
