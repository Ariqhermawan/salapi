"use server";

import { checkSendReceipt, checkSubmittedTransaction, confirmUsernameSend, myHandle, prepareUsernameSend } from "./actions";
import { readConsumedConfirmationIntent } from "@/lib/server/confirmationIntent";
import { isSavedTransaction, organizerTipsReady, recordOrganizerTip } from "@/lib/server/organizerTips";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { parseSendContext, tipContext, tipHash, tipOrganizerUnits, tipWallet, type TipAsset } from "@/lib/organizer-tip";

/*
 * Tip the organizer (lib/organizer-tip.ts). A tip is a username Send to the organizer's personal wallet: the same server
 * path, balance checks and single-use review, in USDC only, through the tip router (CONTRACTS.tipRouterUsdc: 2% to
 * Salapi, the rest to the organizer; owner decision 25 Dec 2026). The tip context (organizer wallet, display choice) is bound into the saved
 * intent payload. Confirm (app/actions.ts) records a confirmed tip on the server; a pending one is recorded by the
 * reconcile below or by the next Activity read of either side (lib/server/organizerTips.ts). Nothing here signs anything.
 */

const invalid = { ok: false as const, error: "The tip details are invalid. Review the tip again." };
const unavailable = { ok: false as const, code: "tips_unavailable" as const, error: "Tips are unavailable right now. Nothing was prepared." };

/**
 * Review a tip. `showUsername` is the tipper's choice (on by default on the screen); an account without a verified
 * @username is Anonymous whatever was asked, and the answer says which the review saved. While tips cannot be told apart
 * (the tips table or the saved reviews unreadable), no tip is prepared, so an Anonymous choice is never at risk.
 */
export async function prepareOrganizerTip(handle: string, amount: unknown, organizerWallet: string, showUsername: unknown) {
  if (typeof handle !== "string" || !tipWallet(organizerWallet) || typeof showUsername !== "boolean") return invalid;
  if (!await organizerTipsReady()) { noteActionFailure("tip.prepare", unavailable.error); return unavailable; }
  const shown = showUsername && typeof await myHandle().catch(() => null) === "string";
  const prepared = await prepareUsernameSend(handle, amount, organizerWallet, tipContext(organizerWallet, shown));
  return prepared.ok ? { ...prepared, showUsername: shown } : prepared;
}

/**
 * Confirm the reviewed tip. The saved review must be this tip (same organizer, same display choice, same asset) or
 * nothing is signed; Confirm records the confirmed tip itself, under the review's id.
 */
export async function confirmOrganizerTip(intentId: string, asset: unknown, organizerWallet: string, showUsername: unknown) {
  if ((asset !== "XLM" && asset !== "USDC") || !tipWallet(organizerWallet) || typeof showUsername !== "boolean") return invalid;
  const result = await confirmUsernameSend(intentId, asset, tipContext(organizerWallet, showUsername));
  if (!result.ok) return result;
  return { ...result, tipId: result.to === organizerWallet ? result.tipId ?? null : null };
}

/**
 * The read-only status check of a tip whose Confirm answered "pending". Only when Stellar reports it succeeded,
 * and that transaction is exactly the saved (consumed) tip review's own (or, while fees are sponsored, the fee-bump
 * around it), is the tip recorded, under the hash the network knows it by, as Confirm does. Never resubmits.
 */
export async function checkSubmittedOrganizerTip(intentId: string, hash: string) {
  if (!tipHash(hash)) return { ok: false as const, error: "Invalid transaction hash" };
  const read = await checkSubmittedTransaction(hash), receipt = await checkSendReceipt(intentId);
  // Its receipt learns the answer too, or the next tip to this organizer would still wait for it (heldByEarlierSend). Only the
  // receipt knows the tip's last valid second, so what it settled (expired, confirmed, failed) ends a hash read that finds
  // nothing. A receipt that is not here (another account signed in, none saved) says nothing about this tip.
  const settled = !("pending" in receipt || "foreign" in receipt || "unsent" in receipt);
  const status = "pending" in read && settled ? receipt : read;
  if (!status.ok) return status;
  let tipId: string | null = null;
  try {
    const intent = await readConsumedConfirmationIntent(intentId, "username_send");
    const payload = intent?.payload as Record<string, unknown> | undefined;
    const context = parseSendContext(payload?.context);
    const asset: TipAsset | null = payload?.asset === "USDC" ? "USDC" : payload?.asset === undefined ? "XLM" : null;
    const amountUnits = asset === "USDC" ? payload?.amountUnits : payload?.amountStroops;
    if (intent && context && asset && typeof amountUnits === "string" && payload?.sender === intent.walletAddress
      && payload?.recipient === context.organizerWallet && await isSavedTransaction(intent.transactionXdr, status.hash)) {
      const recorded = await recordOrganizerTip({ intentId: intent.id, ownerId: intent.ownerId, tipperWallet: intent.walletAddress,
        organizerWallet: context.organizerWallet, asset, amountUnits, organizerUnits: tipOrganizerUnits(asset, amountUnits, payload?.tipRouter),
        showUsername: context.showUsername, transactionHash: status.hash });
      tipId = recorded?.id ?? null;
    }
  } catch { /* The transfer is confirmed either way; Activity's reconcile writes the record later. */ }
  return { ...status, tipId };
}

/** Whether the Tip button and flow may be offered now (both the tips table and the saved reviews are readable). */
export async function organizerTipsAvailable(): Promise<boolean> {
  return organizerTipsReady();
}
