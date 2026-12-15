"use server";

// Spike only (docs/noncustodial-wallet/DESIGN.md §10): a Turnkey passkey wallet signs; the server never holds its key.
// Local only: refused on every Vercel deployment and unless TURNKEY_SPIKE=1. It reads no Supabase wallet row and keeps
// no intent: the client holds the unsigned XDR, and submit re-derives every expected value before checking it.
// ponytail: no confirmation_intents here; the real flow binds the XDR server-side (DESIGN.md §9) before any rollout.

import { StrKey } from "@stellar/stellar-sdk";
import { CONTRACTS, prepareContractCallAs, prepareSponsoredAccount, prepareSponsoredTrustline, sc,
  submitPreparedContractCallAs, submitSponsoredAccount, submitSponsoredTrustline } from "@/lib/server/stellar";
import { resolveUsernameWallet } from "@/lib/server/walletUsername";
import { usdcSendUnits } from "@/lib/send-asset";
import { USDC_TESTNET_SAC } from "@/lib/usdc";
import { turnkeySignatureBase64 } from "@/lib/wallet/turnkeySignature";

export type SpikeStep =
  | { kind: "account" }
  | { kind: "trustline" }
  | { kind: "send"; username: string; usd: string }
  | { kind: "donate"; campaignId: string; usd: string };
type Prepared = { ok: true; transactionXdr: string; feeStroops?: string } | { ok: false; error: string };
type Submitted = { ok: boolean; hash?: string; innerHash?: string; pending?: boolean; error?: string };

const OFF = "The Turnkey spike runs only locally with TURNKEY_SPIKE=1.";
const enabled = () => process.env.TURNKEY_SPIKE === "1" && !process.env.VERCEL;

/** The contract call a step makes for `wallet`, re-derived on every call; null when its input is invalid. */
async function contractCall(step: SpikeStep, wallet: string) {
  if (step.kind === "send") {
    const units = usdcSendUnits(step.usd);
    const username = typeof step.username === "string" ? step.username.trim().replace(/^@/, "").toLowerCase() : "";
    if (units === null || !/^[a-z0-9_]{3,20}$/.test(username)) return null;
    const recipient = await resolveUsernameWallet(username);
    if (typeof recipient !== "string" || !StrKey.isValidEd25519PublicKey(recipient) || recipient === wallet) return null;
    return { contractId: USDC_TESTNET_SAC, method: "transfer", args: [sc.addr(wallet), sc.addr(recipient), sc.i128(units)] };
  }
  if (step.kind === "donate") {
    const units = usdcSendUnits(step.usd);
    if (units === null || typeof step.campaignId !== "string" || !/^\d{1,19}$/.test(step.campaignId)) return null;
    return { contractId: CONTRACTS.causeCampaignV3Usdc, method: "donate",
      args: [sc.u64(BigInt(step.campaignId)), sc.addr(wallet), sc.i128(units)] };
  }
  return null;
}

export async function prepareSpikeStep(wallet: string, step: SpikeStep): Promise<Prepared> {
  if (!enabled()) return { ok: false, error: OFF };
  if (typeof wallet !== "string" || !StrKey.isValidEd25519PublicKey(wallet)) return { ok: false, error: "The wallet address is invalid." };
  if (step?.kind === "account") return prepareSponsoredAccount(wallet);
  if (step?.kind === "trustline") return prepareSponsoredTrustline(wallet);
  try {
    const call = await contractCall(step, wallet);
    if (!call) return { ok: false, error: "Check the username, cause and amount." };
    const prepared = await prepareContractCallAs(wallet, call.contractId, call.method, call.args);
    return { ok: true, transactionXdr: prepared.transactionXdr, feeStroops: prepared.feeStroops };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The transaction could not be prepared." };
  }
}

/** `r` and `s` are what Turnkey's signRawPayload returned for this transaction's hash. */
export async function submitSpikeStep(wallet: string, step: SpikeStep, transactionXdr: string, feeStroops: string | undefined,
  r: string, s: string): Promise<Submitted> {
  if (!enabled()) return { ok: false, error: OFF };
  const signature = turnkeySignatureBase64(r, s);
  if (typeof wallet !== "string" || !StrKey.isValidEd25519PublicKey(wallet) || !signature)
    return { ok: false, error: "The wallet signature is invalid. Nothing was sent." };
  const signing = { publicKey: wallet, signature };
  if (step?.kind === "account") {
    const state = await submitSponsoredAccount(transactionXdr, signing);
    return state === "accepted" ? { ok: true } : { ok: false, pending: state === "unknown", error: `Account creation ${state}.` };
  }
  if (step?.kind === "trustline") return submitSponsoredTrustline(transactionXdr, signing);
  try {
    const call = await contractCall(step, wallet);
    if (!call || typeof feeStroops !== "string") return { ok: false, error: "Check the username, cause and amount." };
    return await submitPreparedContractCallAs(signing, transactionXdr, { source: wallet, ...call, feeStroops });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "The transaction could not be sent." };
  }
}
