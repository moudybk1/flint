import path from "node:path";
import type { NextConfig } from "next";

// The app reads `deployments/testnet.json` from the monorepo root.
const root = path.join(import.meta.dirname, "../..");

const config: NextConfig = {
  outputFileTracingRoot: root,
  turbopack: { root },
  // Keeps the Stellar SDK out of the server bundle (it is loaded from node_modules).
  serverExternalPackages: ["@stellar/stellar-sdk"],
};

export default config;
