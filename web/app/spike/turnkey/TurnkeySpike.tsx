"use client";

import "@turnkey/react-wallet-kit/styles.css";
import { useState } from "react";
import { AuthState, StamperType, TurnkeyProvider, useTurnkey, type CreateSubOrgParams } from "@turnkey/react-wallet-kit";
import { Address, Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { prepareSpikeStep, submitSpikeStep, type SpikeStep } from "./actions";

// Spike only (docs/noncustodial-wallet/DESIGN.md §10), after Turnkey's examples/chain-integrations/with-stellar:
// a passkey-only sub-organization per user with one Stellar (ed25519) account. Every signature is a passkey prompt.
const stellarWallet: CreateSubOrgParams = {
  customWallet: { walletName: "Salapi Stellar", walletAccounts: [
    { addressFormat: "ADDRESS_FORMAT_XLM", curve: "CURVE_ED25519", pathFormat: "PATH_FORMAT_BIP32", path: "m/44'/148'/0'/0'/0" },
  ] },
};

type Props = { organizationId: string; authProxyConfigId: string };

export default function TurnkeySpike({ organizationId, authProxyConfigId }: Props) {
  if (!organizationId || !authProxyConfigId) {
    return <main style={box}><h1>Turnkey spike</h1>
      <p>Blocked: set NEXT_PUBLIC_ORGANIZATION_ID and NEXT_PUBLIC_AUTH_PROXY_ID in web/.env.local (owner only), then restart.</p></main>;
  }
  return (
    <TurnkeyProvider config={{
      organizationId, authProxyConfigId,
      auth: { createSuborgParams: { passkeyAuth: stellarWallet } },
      ui: { authModal: { methods: { passkeyAuthEnabled: true, emailOtpAuthEnabled: false, smsOtpAuthEnabled: false,
        walletAuthEnabled: false, googleOauthEnabled: false, appleOauthEnabled: false, xOauthEnabled: false,
        discordOauthEnabled: false, facebookOauthEnabled: false }, methodOrder: ["passkey"] }, darkMode: false },
    }}>
      <Spike />
    </TurnkeyProvider>
  );
}

const hexOf = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

/** What the passkey is about to approve, read from the XDR itself on this page: never from the server's word. */
function describe(transaction: Transaction): string[] {
  const lines = [`source ${transaction.source}`, `fee ${transaction.fee} stroops (paid by the sponsor's fee-bump)`];
  for (const operation of transaction.operations) {
    if (operation.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract") {
      const call = operation.func.invokeContract;
      lines.push(`call ${Address.fromScAddress(call.contractAddress).toString()}.${call.functionName.toString()}`
        + ` (${call.args.length} arguments)`);
    } else lines.push(`${operation.type}${operation.source ? ` by ${operation.source}` : ""}`);
  }
  return lines;
}

type Log = { step: string; lines: string[]; result?: string };

function Spike() {
  const { authState, handleLogin, logout, wallets, httpClient, session } = useTurnkey();
  const [username, setUsername] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [usd, setUsd] = useState("1");
  const [log, setLog] = useState<Log[]>([]);
  const [busy, setBusy] = useState(false);
  const address = wallets.flatMap(wallet => wallet.accounts).find(account => account.addressFormat === "ADDRESS_FORMAT_XLM")?.address;
  const add = (entry: Log) => setLog(current => [entry, ...current]);

  if (authState !== AuthState.Authenticated) {
    return <main style={box}><h1>Turnkey spike</h1><p>Testnet only. Sign up or log in with a passkey.</p>
      <button type="button" onClick={() => handleLogin()}>Continue with passkey</button></main>;
  }

  async function run(step: SpikeStep) {
    if (!address || !httpClient) {
      add({ step: step.kind, lines: [], result: `not ready: ${address ? "Turnkey client not loaded, log out and log in again" : "no wallet address"}` });
      return;
    }
    setBusy(true);
    try {
      const prepared = await prepareSpikeStep(address, step);
      if (!prepared.ok) { add({ step: step.kind, lines: [], result: prepared.error }); return; }
      const transaction = TransactionBuilder.fromXDR(prepared.transactionXdr, Networks.TESTNET) as Transaction;
      const lines = describe(transaction);
      // Passkey stamper: a fresh WebAuthn approval for this hash, not the session key (DESIGN.md §6).
      const { r, s } = await httpClient.signRawPayload({ signWith: address, payload: hexOf(transaction.hash()),
        encoding: "PAYLOAD_ENCODING_HEXADECIMAL", hashFunction: "HASH_FUNCTION_NOT_APPLICABLE" }, StamperType.Passkey);
      const sent = await submitSpikeStep(address, step, prepared.transactionXdr, prepared.feeStroops, r, s);
      add({ step: step.kind, lines, result: sent.ok ? `sent ${sent.hash ?? hexOf(transaction.hash())}` : `${sent.pending ? "unknown" : "refused"}: ${sent.error}` });
    } catch (error) {
      add({ step: step.kind, lines: [], result: error instanceof Error ? error.message : "Failed." });
    } finally { setBusy(false); }
  }

  /** Proof the parent organization cannot sign: the sub-org's root quorum, its users, their passkeys and API keys. */
  async function custody() {
    if (!httpClient || !session) return;
    const organizationId = session.organizationId;
    const [{ configs }, { users }] = await Promise.all([
      httpClient.getOrganizationConfigs({ organizationId }), httpClient.getUsers({ organizationId })]);
    add({ step: "custody", lines: [
      `sub-organization ${organizationId}`,
      `root quorum ${configs.quorum?.threshold} of [${configs.quorum?.userIds.join(", ")}]`,
      ...users.map(user => `user ${user.userId}: ${user.authenticators.length} passkey(s), API keys [${
        user.apiKeys.map(key => `${key.apiKeyName}${key.expirationSeconds ? ` expires ${key.expirationSeconds}s` : ""}`).join(", ")}]`),
    ] });
  }

  async function balances() {
    if (!address) return;
    const response = await fetch(`https://horizon-testnet.stellar.org/accounts/${address}`);
    const body = response.ok ? await response.json() as { balances: Array<{ asset_code?: string; asset_type: string; balance: string }> } : null;
    add({ step: "balances", lines: body ? body.balances.map(line => `${line.asset_code ?? "XLM"} ${line.balance}`) : [`account not found (${response.status})`] });
  }

  return (
    <main style={box}>
      <h1>Turnkey spike</h1>
      <p>Address <code>{address ?? "none"}</code>{address && <> · <a href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noopener noreferrer">stellar.expert</a></>}</p>
      <div style={row}>
        <button type="button" disabled={busy} onClick={custody}>Check custody</button>
        <button type="button" disabled={busy} onClick={balances}>Balances</button>
        <button type="button" onClick={() => logout()}>Log out</button>
      </div>
      <div style={row}>
        <button type="button" disabled={busy || !address} onClick={() => run({ kind: "account" })}>1. Create account (sponsored)</button>
        <button type="button" disabled={busy || !address} onClick={() => run({ kind: "trustline" })}>2. Enable USDC (sponsored)</button>
      </div>
      <label>USD <input value={usd} onChange={event => setUsd(event.target.value)} inputMode="decimal" /></label>
      <div style={row}>
        <input placeholder="@username" value={username} onChange={event => setUsername(event.target.value)} />
        <button type="button" disabled={busy || !address} onClick={() => run({ kind: "send", username, usd })}>3. Send USDC</button>
      </div>
      <div style={row}>
        <input placeholder="cause v3 campaign id" value={campaignId} onChange={event => setCampaignId(event.target.value)} inputMode="numeric" />
        <button type="button" disabled={busy || !address} onClick={() => run({ kind: "donate", campaignId, usd })}>4. Donate</button>
      </div>
      {log.map((entry, index) => (
        <pre key={log.length - index} style={pre}>{[`[${entry.step}]`, ...entry.lines, entry.result ?? ""].join("\n")}</pre>
      ))}
    </main>
  );
}

const box = { padding: 16, display: "grid", gap: 12, maxWidth: 640, fontSize: 14 } as const;
const row = { display: "flex", gap: 8, flexWrap: "wrap" } as const;
const pre = { whiteSpace: "pre-wrap", wordBreak: "break-all", background: "rgba(127,127,127,.12)", padding: 8, borderRadius: 6 } as const;
