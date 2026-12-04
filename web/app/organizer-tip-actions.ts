"use server";

import { checkSubmittedTransaction, confirmUsernameSend, myHandle, prepareUsernameSend } from "./actions";
import { getConfirmationWallet, readConsumedConfirmationIntent } from "@/lib/server/confirmationIntent";
import { preparedTransactionHash, recordOrganizerTip } from "@/lib/server/organizerTips";
import { parseSendContext, tipContext, tipHash, tipWallet, type TipAsset } from "@/lib/organizer-tip";

/*
 * Tip the organizer (lib/organizer-tip.ts). A tip is a username Send to the organizer's personal wallet: the same server
 * path, asset rule ([C9]: Testnet XLM at today's quote while the USDC rollout is off, exact USDC for a preview owner),
 * balance checks and single-use review. The tip context (organizer wallet, display choice) is bound into the saved
 * intent payload, and a row in organizer_tips is written only once the transfer is confirmed on chain: here after
 * Confirm, or by the read-only reconcile of a pending hash. Nothing in this file signs anything itself.
 */

const invalid = { ok: false as const, error: "The tip details are invalid. Review the tip again." };

/**
 * Review a tip. `showUsername` is the tipper's choice (on by default on the screen); an account without a verified
 * @username is Anonymous whatever was asked, and the answer says which the review saved.
 */
export async function prepareOrganizerTip(handle: string, amount: unknown, organizerWallet: string, showUsername: unknown) {
  if (typeof handle !== "string" || !tipWallet(organizerWallet) || typeof showUsername !== "boolean") return invalid;
  const shown = showUsername && typeof await myHandle().catch(() => null) === "string";
  const prepared = await prepareUsernameSend(handle, amount, organizerWallet, tipContext(organizerWallet, shown));
  return prepared.ok ? { ...prepared, showUsername: shown } : prepared;
}

/** Record a confirmed tip for the signed-in tipper. Never throws: a tip that moved stays moved if the record fails. */
async function recordConfirmed(input: { organizerWallet: string; showUsername: boolean; asset: TipAsset; amountUnits: string; hash: string }) {
  try {
    const wallet = await getConfirmationWallet();
    return await recordOrganizerTip({ ownerId: wallet.ownerId, tipperWallet: wallet.address, organizerWallet: input.organizerWallet,
      asset: input.asset, amountUnits: input.amountUnits, showUsername: input.showUsername, transactionHash: input.hash });
  } catch { return null; }
}

/**
 * Confirm the reviewed tip. The saved review must be this tip (same organizer, same display choice, same asset) or
 * nothing is signed. A confirmed transfer is recorded once (by hash); a pending one is recorded by the reconcile below.
 */
export async function confirmOrganizerTip(intentId: string, asset: unknown, organizerWallet: string, showUsername: unknown) {
  if ((asset !== "XLM" && asset !== "USDC") || !tipWallet(organizerWallet) || typeof showUsername !== "boolean") return invalid;
  const result = await confirmUsernameSend(intentId, asset, tipContext(organizerWallet, showUsername));
  if (!result.ok) return result;
  if (result.to !== organizerWallet) return { ...result, tipId: null };
  const amountUnits = "amountUnits" in result ? result.amountUnits : result.amountStroops;
  const recorded = await recordConfirmed({ organizerWallet, showUsername, asset: "amountUnits" in result ? "USDC" : "XLM", amountUnits, hash: result.hash });
  return { ...result, tipId: recorded?.id ?? null };
}

/**
 * The read-only status check of a tip whose Confirm answered "pending". Only when Stellar reports this hash succeeded,
 * and the hash is exactly the one the saved (consumed) tip review produces, is the tip recorded. Never resubmits.
 */
export async function checkSubmittedOrganizerTip(intentId: string, hash: string) {
  if (!tipHash(hash)) return { ok: false as const, error: "Invalid transaction hash" };
  const status = await checkSubmittedTransaction(hash);
  if (!status.ok) return status;
  let tipId: string | null = null;
  try {
    const intent = await readConsumedConfirmationIntent(intentId, "username_send");
    const payload = intent?.payload as Record<string, unknown> | undefined;
    const context = parseSendContext(payload?.context);
    const asset: TipAsset | null = payload?.asset === "USDC" ? "USDC" : payload?.asset === undefined ? "XLM" : null;
    const amountUnits = asset === "USDC" ? payload?.amountUnits : payload?.amountStroops;
    if (intent && context && asset && typeof amountUnits === "string" && payload?.sender === intent.walletAddress
      && payload?.recipient === context.organizerWallet && preparedTransactionHash(intent.transactionXdr) === hash) {
      const recorded = await recordOrganizerTip({ ownerId: intent.ownerId, tipperWallet: intent.walletAddress,
        organizerWallet: context.organizerWallet, asset, amountUnits, showUsername: context.showUsername, transactionHash: hash });
      tipId = recorded?.id ?? null;
    }
  } catch { /* The transfer is confirmed either way; only the tip record is missing. */ }
  return { ...status, tipId };
}
