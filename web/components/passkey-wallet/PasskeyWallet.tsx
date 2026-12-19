"use client";

import "@turnkey/react-wallet-kit/styles.css";
import { useCallback, useEffect, useState } from "react";
import { AuthState, StamperType, TurnkeyProvider, useTurnkey, type CreateSubOrgParams } from "@turnkey/react-wallet-kit";
import { Address, Networks, StrKey, Transaction, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { passkeyLinkMessage, passkeyWalletOrigins, turnkeySignatureBase64 } from "@/lib/passkey-wallet";

// wallet.salapi.app (docs/noncustodial-wallet/DESIGN.md §6.3). Two pages:
//   setup  move the signed-in owner's Salapi wallet to a passkey: a Turnkey sub-organization whose only root is the
//          passkey, one Stellar key K in it; K proves itself on a link challenge, becomes the account's signer, then
//          switches Salapi's key off (lib/server/passkeyWallet.ts).
//   sign   approve one reviewed Salapi transaction: what it does is read from its XDR on this page, then the passkey
//          signs its hash and the signature is saved on the review; the Salapi screen confirms once it reads it.
// Every signature here asks the passkey itself (StamperType.Passkey), never Turnkey's session key.

const stellarWallet: CreateSubOrgParams = {
  customWallet: { walletName: "Salapi Stellar", walletAccounts: [
    { addressFormat: "ADDRESS_FORMAT_XLM", curve: "CURVE_ED25519", pathFormat: "PATH_FORMAT_BIP32", path: "m/44'/148'/0'/0'/0" },
  ] },
};

type Mode = "setup" | "sign";
type Props = { mode: Mode; organizationId: string; authProxyConfigId: string };

export default function PasskeyWallet({ mode, organizationId, authProxyConfigId }: Props) {
  if (!organizationId || !authProxyConfigId) {
    return <Frame title="Passkey wallet"><p>Passkey wallets are not configured here yet.</p></Frame>;
  }
  return (
    <TurnkeyProvider config={{
      organizationId, authProxyConfigId,
      auth: { createSuborgParams: { passkeyAuth: stellarWallet } },
      ui: { authModal: { methods: { passkeyAuthEnabled: true, emailOtpAuthEnabled: false, smsOtpAuthEnabled: false,
        walletAuthEnabled: false, googleOauthEnabled: false, appleOauthEnabled: false, xOauthEnabled: false,
        discordOauthEnabled: false, facebookOauthEnabled: false }, methodOrder: ["passkey"] }, darkMode: false },
    }}>
      {mode === "setup" ? <Setup /> : <Sign />}
    </TurnkeyProvider>
  );
}

const { app } = passkeyWalletOrigins();
const api = (step: string, init?: { body?: unknown; query?: string }) =>
  fetch(`${app}/api/passkey-wallet?step=${step}${init?.query ?? ""}`, {
    method: init?.body === undefined ? "GET" : "POST", credentials: "include", cache: "no-store",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  }).then(async response => {
    const body = await response.json().catch(() => null) as Record<string, unknown> | null;
    return body ?? { ok: false, error: "Salapi did not answer. Try again." };
  });

const hexOf = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

/** The passkey wallet's Stellar key and Turnkey sub-organization once signed in to Turnkey here. */
function useWalletKey() {
  const { authState, wallets, session, httpClient, handleLogin } = useTurnkey();
  const key = wallets.flatMap(wallet => wallet.accounts).find(account => account.addressFormat === "ADDRESS_FORMAT_XLM")?.address;
  const signHex = useCallback(async (hex: string) => {
    if (!httpClient || !key) throw new Error("Your passkey wallet is not ready. Sign in with your passkey again.");
    const { r, s } = await httpClient.signRawPayload({ signWith: key, payload: hex, encoding: "PAYLOAD_ENCODING_HEXADECIMAL",
      hashFunction: "HASH_FUNCTION_NOT_APPLICABLE" }, StamperType.Passkey);
    const signature = turnkeySignatureBase64(r, s);
    if (!signature) throw new Error("The passkey answer could not be read.");
    return signature;
  }, [httpClient, key]);
  return { signedIn: authState === AuthState.Authenticated, key: key && StrKey.isValidEd25519PublicKey(key) ? key : null,
    subOrgId: session?.organizationId ?? null, signHex, login: () => handleLogin() };
}

type Status = { ok: boolean; error?: string; allowed?: boolean; custody?: string; walletAddress?: string; stage?: string };

function Setup() {
  const wallet = useWalletKey();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(() => api("status").then(body => setStatus(body as Status)), []);
  useEffect(() => { void load(); }, [load]);

  async function move() {
    if (!wallet.key || !wallet.subOrgId) return;
    setBusy(true); setError("");
    try {
      setNote("Checking your Salapi account…");
      const start = await api("start", { body: {} }) as { ok: boolean; error?: string; userId?: string; walletAddress?: string; nonce?: string; expiresAt?: string; stage?: string };
      if (!start.ok || !start.userId || !start.walletAddress || !start.nonce || !start.expiresAt) throw new Error(start.error ?? "The setup could not start.");
      if (start.stage === "started") {
        setNote("Approve with your passkey to link it to your Salapi wallet…");
        const message = passkeyLinkMessage({ userId: start.userId, walletAddress: start.walletAddress, nonce: start.nonce, expiresAt: start.expiresAt });
        const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message)));
        const signature = await wallet.signHex(hexOf(digest));
        const linked = await api("link", { body: { signer: wallet.key, subOrgId: wallet.subOrgId, signature } });
        if (!linked.ok) throw new Error(String(linked.error ?? "Your passkey could not be linked."));
      }
      if (start.stage !== "signer_added") {
        setNote("Adding your passkey to your wallet on Testnet…");
        const added = await api("signer", { body: {} });
        if (!added.ok) throw new Error(String(added.error ?? "Your passkey could not be added."));
      }
      setNote("Approve with your passkey to switch Salapi's key off…");
      const prepared = await api("master-prepare", { body: {} }) as { ok: boolean; error?: string; transactionXdr?: string; signer?: string };
      if (!prepared.ok || !prepared.transactionXdr) throw new Error(prepared.error ?? "The last step could not be prepared.");
      if (prepared.signer !== wallet.key) throw new Error("This passkey is not the one linked to your wallet. Sign in with that passkey.");
      const transaction = TransactionBuilder.fromXDR(prepared.transactionXdr, Networks.TESTNET) as Transaction;
      const [operation] = transaction.operations;
      if (transaction.source !== start.walletAddress || transaction.operations.length !== 1 || operation?.type !== "setOptions"
        || operation.masterWeight !== 0 || operation.signer !== undefined)
        throw new Error("The last step is not what was expected. Nothing was signed.");
      const signature = await wallet.signHex(hexOf(transaction.hash()));
      const done = await api("master-submit", { body: { transactionXdr: prepared.transactionXdr, signature } });
      if (!done.ok) throw new Error(String(done.error ?? "The last step could not be sent."));
      setNote("");
      await load();
    } catch (failure) {
      setNote("");
      setError(failure instanceof Error ? failure.message : "Something went wrong. Nothing else was changed.");
      await load();
    } finally { setBusy(false); }
  }

  if (!status) return <Frame title="Passkey wallet"><p>Loading…</p></Frame>;
  if (!status.ok) return <Frame title="Passkey wallet"><p>{status.error ?? "Sign in to Salapi first."}</p><Back label="Open Salapi" path="/signin" /></Frame>;
  if (status.custody === "turnkey") {
    return <Frame title="Your wallet signs with your passkey">
      <p>Salapi can no longer move money from <Mono>{status.walletAddress}</Mono>. Every payment asks for your passkey.</p>
      <Back label="Back to Salapi" path="/app" />
    </Frame>;
  }
  if (!status.allowed) return <Frame title="Passkey wallet"><p>Passkey wallets are not available for this account yet.</p><Back label="Back to Salapi" path="/app" /></Frame>;
  return (
    <Frame title="Move your wallet to a passkey">
      <p>Your wallet <Mono>{status.walletAddress}</Mono> keeps its address, balance, @username and history. Afterwards only your passkey can move its money: Salapi cannot.</p>
      <ul style={list}>
        <li>Your passkey is saved by your phone or computer (iCloud Keychain, Google Password Manager or Windows Hello).</li>
        <li>If you lose every device with this passkey and have no copy, no one can recover this wallet, Salapi included.</li>
        <li>Testnet only. Each payment opens this page to approve it.</li>
      </ul>
      {!wallet.signedIn || !wallet.key
        ? <button type="button" style={button} onClick={() => wallet.login()}>Create or use a passkey</button>
        : <button type="button" style={button} disabled={busy} onClick={move}>{busy ? "Working…" : status.stage === "signer_added" ? "Finish moving my wallet" : "Move my wallet to this passkey"}</button>}
      {wallet.key && <p style={small}>Passkey key <Mono>{wallet.key}</Mono></p>}
      {note && <p role="status">{note}</p>}
      {error && <p role="alert" style={alert}>{error}</p>}
    </Frame>
  );
}

type Review = { id: string; action: string; walletAddress: string; transactionXdr: string; expiresAt: string; signer: string; signed: boolean };

/** What the passkey is about to approve, read from the transaction itself (never from a label the server sent). */
function describe(transaction: Transaction): string[] {
  const lines: string[] = [];
  for (const operation of transaction.operations) {
    if (operation.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract") {
      const call = operation.func.invokeContract;
      const args: string[] = call.args.map(arg => { try { const value: unknown = scValToNative(arg); return typeof value === "bigint" ? value.toString() : String(value); } catch { return "…"; } });
      lines.push(`${call.functionName.toString()} on ${Address.fromScAddress(call.contractAddress).toString().slice(0, 8)}…`);
      lines.push(...args.map(arg => /^\d+$/.test(arg) && arg.length > 6 ? `amount ${(Number(arg) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 })} (7-decimal units)` : arg.length > 20 ? `${arg.slice(0, 6)}…${arg.slice(-4)}` : arg));
    } else lines.push(operation.type);
  }
  return lines;
}

function Sign() {
  const wallet = useWalletKey();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const id = typeof window === "undefined" ? "" : decodeURIComponent(window.location.hash.slice(1));
  useEffect(() => {
    if (!id) { setError("Open this page from Salapi's Confirm button."); return; }
    void api("review", { query: `&id=${encodeURIComponent(id)}` }).then(body => {
      if (body.ok) setReview(body.review as Review); else setError(String(body.error ?? "This review could not be read."));
    });
  }, [id]);
  let transaction: Transaction | null = null;
  try { transaction = review ? TransactionBuilder.fromXDR(review.transactionXdr, Networks.TESTNET) as Transaction : null; } catch { transaction = null; }

  async function approve() {
    if (!review || !transaction) return;
    setBusy(true); setError("");
    try {
      if (wallet.key !== review.signer) throw new Error("This passkey is not the one linked to this wallet. Sign in with that passkey.");
      if (transaction.source !== review.walletAddress) throw new Error("This transaction is not from your wallet. Nothing was signed.");
      const signature = await wallet.signHex(hexOf(transaction.hash()));
      const saved = await api("review", { body: { id: review.id, signature } });
      if (!saved.ok) throw new Error(String(saved.error ?? "The approval could not be saved."));
      setDone(true);
      // A window Salapi opened can close itself; otherwise the person switches back.
      window.setTimeout(() => window.close(), 800);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The passkey did not approve. Nothing was sent.");
    } finally { setBusy(false); }
  }

  if (done) return <Frame title="Approved"><p>Go back to Salapi: it sends the transaction now.</p></Frame>;
  return (
    <Frame title="Approve with your passkey">
      {review && transaction ? <>
        <p>From <Mono>{review.walletAddress}</Mono> on Stellar Testnet. Network fee paid by Salapi.</p>
        <ul style={list}>{describe(transaction).map((line, index) => <li key={index}>{line}</li>)}</ul>
        <p style={small}>Expires {new Date(review.expiresAt).toLocaleTimeString()}.</p>
        {!wallet.signedIn || !wallet.key
          ? <button type="button" style={button} onClick={() => wallet.login()}>Sign in with your passkey</button>
          : <button type="button" style={button} disabled={busy} onClick={approve}>{busy ? "Approving…" : "Approve"}</button>}
      </> : !error && <p>Loading…</p>}
      {error && <p role="alert" style={alert}>{error}</p>}
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return <main style={frame}><p style={brand}>Salapi · passkey wallet</p><h1 style={heading}>{title}</h1>{children}</main>;
}
function Back({ label, path }: { label: string; path: string }) {
  return <a style={link} href={`${app}${path}`}>{label}</a>;
}
function Mono({ children }: { children: React.ReactNode }) {
  return <code style={mono}>{children}</code>;
}

const frame = { maxWidth: 440, margin: "0 auto", padding: "32px 20px", display: "grid", gap: 14, fontSize: 15, lineHeight: 1.5 } as const;
const brand = { fontSize: 13, color: "#64748b", margin: 0 } as const;
const heading = { fontSize: 22, fontWeight: 700, margin: 0 } as const;
const list = { margin: 0, paddingLeft: 20, display: "grid", gap: 6 } as const;
const button = { padding: "12px 16px", borderRadius: 999, border: 0, background: "#0f172a", color: "white", fontSize: 15, fontWeight: 600, cursor: "pointer" } as const;
const link = { color: "#0f172a", fontWeight: 600 } as const;
const small = { fontSize: 13, color: "#64748b", margin: 0, wordBreak: "break-all" } as const;
const alert = { color: "#b91c1c", margin: 0 } as const;
const mono = { fontSize: 12, wordBreak: "break-all" } as const;
