"use client";
// Browser-side plumbing for the terminal: the wallet, the one-at-a-time
// transaction runner with its toasts, polling, and numerals that tick every frame.
import { Keypair } from "@stellar/stellar-sdk";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { cx, Icon } from "@/components/ui";

import { NETWORK_PASSPHRASE, txUrl } from "./deployment";
import { usePoll, type Loaded } from "./live";
import { explain, keypairSigner, type Receipt, type Signer } from "./stellar";

// --- Wallet -----------------------------------------------------------------------

export type Wallet = { address: string; kind: "demo" | "external"; signer: Signer };

type WalletContext = {
  wallet: Wallet | null;
  /** False until the stored demo wallet has been looked up after mount. */
  ready: boolean;
  hasStoredDemo: boolean;
  /** Creates (or restores) a Testnet-only key kept in this browser. */
  openDemo: () => Wallet;
  connectExternal: () => Promise<Wallet>;
  disconnect: () => void;
};

const WalletCtx = createContext<WalletContext | null>(null);
// A throwaway Testnet key. It never holds anything of value and never leaves the browser.
const DEMO_KEY = "flint.demo-wallet.testnet";
/** Set while the demo wallet is stored but not in use, so that a reload does not connect it again. */
const DEMO_CLOSED = "flint.demo-wallet.closed";

const demoWallet = (keypair: Keypair): Wallet => ({ address: keypair.publicKey(), kind: "demo", signer: keypairSigner(keypair) });

async function connectKit(): Promise<Wallet> {
  // Loaded on demand: the wallet kit is large and most visitors use the demo wallet.
  const [{ StellarWalletsKit, Networks }, varial, xbull, albedo, lobstr, rabet, hana] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit"),
    import("@creit.tech/stellar-wallets-kit/modules/varial"),
    import("@creit.tech/stellar-wallets-kit/modules/xbull"),
    import("@creit.tech/stellar-wallets-kit/modules/albedo"),
    import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
    import("@creit.tech/stellar-wallets-kit/modules/rabet"),
    import("@creit.tech/stellar-wallets-kit/modules/hana"),
  ]);
  StellarWalletsKit.init({
    network: Networks.TESTNET,
    modules: [
      new varial.VarialModule(), new xbull.xBullModule(), new albedo.AlbedoModule(),
      new lobstr.LobstrModule(), new rabet.RabetModule(), new hana.HanaModule(),
    ],
  });
  const { address } = await StellarWalletsKit.authModal();
  return {
    address,
    kind: "external",
    signer: {
      address,
      sign: async (xdr) => (await StellarWalletsKit.signTransaction(xdr, { networkPassphrase: NETWORK_PASSPHRASE, address })).signedTxXdr,
    },
  };
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [ready, setReady] = useState(false);
  const [hasStoredDemo, setHasStoredDemo] = useState(false);

  useEffect(() => {
    const secret = localStorage.getItem(DEMO_KEY);
    if (secret) {
      try {
        const stored = demoWallet(Keypair.fromSecret(secret));
        if (!localStorage.getItem(DEMO_CLOSED)) setWallet(stored);
        setHasStoredDemo(true);
      } catch {
        localStorage.removeItem(DEMO_KEY);
      }
    }
    setReady(true);
  }, []);

  const value = useMemo<WalletContext>(
    () => ({
      wallet,
      ready,
      hasStoredDemo,
      openDemo: () => {
        const stored = localStorage.getItem(DEMO_KEY);
        const keypair = stored ? Keypair.fromSecret(stored) : Keypair.random();
        if (!stored) localStorage.setItem(DEMO_KEY, keypair.secret());
        localStorage.removeItem(DEMO_CLOSED);
        const next = demoWallet(keypair);
        setHasStoredDemo(true);
        setWallet(next);
        return next;
      },
      connectExternal: async () => {
        const next = await connectKit();
        localStorage.setItem(DEMO_CLOSED, "1");
        setWallet(next);
        return next;
      },
      disconnect: () => {
        localStorage.setItem(DEMO_CLOSED, "1");
        setWallet(null);
      },
    }),
    [wallet, ready, hasStoredDemo],
  );
  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletCtx);
  if (!ctx) throw new Error("useWallet needs <WalletProvider>");
  return ctx;
}

// --- Transactions and toasts ------------------------------------------------------

type Toast = { id: number; tone: "ok" | "error" | "info"; title: string; body?: string; hash?: string };
type TxContext = {
  /** Label of the action in flight, if any. One at a time: a wallet has one sequence number. */
  pending: string | null;
  /** Bumped after every confirmed action so polled data reloads at once. */
  version: number;
  /** Runs any async action with pending state, a result toast and a data refresh. */
  task: <T>(label: string, job: () => Promise<T>, done?: (result: T) => Omit<Toast, "id" | "tone"> | void) => Promise<T | null>;
  /** Runs a signed contract call. */
  run: <T>(label: string, job: (signer: Signer) => Promise<Receipt<T>>) => Promise<Receipt<T> | null>;
  notify: (toast: Omit<Toast, "id">) => void;
};

const TxCtx = createContext<TxContext | null>(null);

export function TxProvider({ children }: { children: ReactNode }) {
  const { wallet } = useWallet();
  const [pending, setPending] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const busy = useRef(false);

  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const notify = useCallback<TxContext["notify"]>(
    (toast) => {
      const id = nextId.current++;
      setToasts((all) => [...all.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), toast.tone === "error" ? 14_000 : 8_000);
    },
    [dismiss],
  );

  const task = useCallback<TxContext["task"]>(
    async (label, job, done) => {
      if (busy.current) return null;
      busy.current = true;
      setPending(label);
      try {
        const result = await job();
        notify({ tone: "ok", title: `${label}: done`, ...(done?.(result) ?? {}) });
        setVersion((v) => v + 1);
        return result;
      } catch (err) {
        notify({ tone: "error", title: `${label} did not go through`, body: explain(err) });
        return null;
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [notify],
  );

  const run = useCallback<TxContext["run"]>(
    (label, job) => {
      if (!wallet) {
        notify({ tone: "info", title: "Connect a wallet first", body: "Use the wallet button at the top right. A demo wallet takes one click." });
        return Promise.resolve(null);
      }
      return task(label, () => job(wallet.signer), (receipt) => ({ title: `${label}: confirmed on Testnet`, hash: receipt.hash }));
    },
    [wallet, task, notify],
  );

  const value = useMemo(() => ({ pending, version, task, run, notify }), [pending, version, task, run, notify]);
  return (
    <TxCtx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:w-[380px]">
        {toasts.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"}
            className="pointer-events-auto flex w-full items-start gap-3 rounded-md border border-line bg-white px-4 py-3 shadow-lift [animation:toast-in_320ms_var(--ease-expo)]">
            <span className={cx("mt-0.5 grid size-5 place-items-center text-white",
              t.tone === "ok" ? "bg-ok" : t.tone === "error" ? "bg-alert" : "bg-peri")}>
              {t.tone === "ok" ? <Icon.check className="size-3.5" /> : t.tone === "error" ? <Icon.close className="size-3.5" /> : <Icon.info className="size-3.5" />}
            </span>
            <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
              <p className="font-semibold">{t.title}</p>
              {t.body && <p className="mt-0.5 text-muted">{t.body}</p>}
              {t.hash && (
                <a href={txUrl(t.hash)} target="_blank" rel="noreferrer" className="num mt-1 inline-flex items-center gap-1 text-xs text-royal underline decoration-line hover:decoration-peri">
                  {t.hash.slice(0, 10)}…{t.hash.slice(-6)} <Icon.external className="size-3.5" />
                  <span className="sr-only">View transaction on Stellar Expert (opens in a new tab)</span>
                </a>
              )}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-m-1 rounded p-1 text-muted hover:bg-mist hover:text-orbit">
              <Icon.close />
            </button>
          </div>
        ))}
      </div>
    </TxCtx.Provider>
  );
}

export function useTx() {
  const ctx = useContext(TxCtx);
  if (!ctx) throw new Error("useTx needs <TxProvider>");
  return ctx;
}

/** Polls a JSON endpoint and reloads immediately after any confirmed transaction. */
export function useApi<T>(path: string | null, intervalMs = 5_000): Loaded<T> {
  return usePoll<T>(path, intervalMs, useContext(TxCtx)?.version ?? 0);
}

export { elapsed, LiveNum, onFrame, useStored, useTick, type Loaded } from "./live";
