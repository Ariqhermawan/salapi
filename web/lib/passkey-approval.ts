"use client";

import { useEffect } from "react";
import { passkeyWalletOrigins, passkeyWalletsConfigured } from "@/lib/passkey-wallet";

// Confirm for a passkey wallet (custody 'turnkey', lib/server/passkeyWallet.ts): before the screen's own Confirm call,
// the owner approves the reviewed transaction with their passkey on wallet.salapi.app, in a window opened by the same
// tap (a window opened later is blocked). That page saves the signature on the review; this side waits until the review
// reads as signed, then the screen confirms as it always does. Every other wallet skips all of this.

export type PasskeyApprovalOutcome = "signed" | "closed" | "expired" | "blocked";
export type PasskeyApproval = { wait(): Promise<PasskeyApprovalOutcome> };

let custody: "server" | "turnkey" | "unknown" = "unknown";
let loading: Promise<void> | null = null;

/** Reads once per page whether the signed-in wallet signs with a passkey. Until it is known, Confirm runs as before. */
export function primePasskeyCustody(): Promise<void> {
  if (!passkeyWalletsConfigured()) { custody = "server"; return Promise.resolve(); }
  loading ??= fetch("/api/passkey-wallet?step=status", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8_000) })
    .then(response => response.ok ? response.json() as Promise<{ ok?: boolean; custody?: string }> : null)
    .then(body => { custody = body?.ok && body.custody === "turnkey" ? "turnkey" : "server"; })
    .catch(() => { loading = null; });
  return loading;
}

/** For a screen with a Confirm: learns the custody as the screen opens, so the tap already knows. */
export function usePasskeyCustody(): void {
  useEffect(() => { void primePasskeyCustody(); }, []);
}

const reviewSigned = async (intentId: string): Promise<"signed" | "open" | "gone"> => {
  try {
    const response = await fetch(`/api/passkey-wallet?step=review&id=${encodeURIComponent(intentId)}`, { credentials: "same-origin", cache: "no-store" });
    if (response.status === 404) return "gone";
    const body = await response.json() as { ok?: boolean; review?: { signed?: boolean } };
    return body.ok && body.review?.signed ? "signed" : "open";
  } catch { return "open"; }
};

const signTarget = (intentId: string) => `${passkeyWalletOrigins().wallet}/sign#${encodeURIComponent(intentId)}`;

/** Call inside the tap, before any await. Null for a wallet that does not sign with a passkey. */
export function startPasskeyApproval(intentId: string): PasskeyApproval | null {
  if (custody !== "turnkey") return null;
  const target = signTarget(intentId);
  const opened = window.open(target, "salapi-passkey", "popup=yes,width=440,height=760");
  return watchApproval(opened, intentId);
}

/** The approval window of a tap that prepares its review itself (Donate since K2, 19 Dec 2026: one tap prepares and
 *  confirms). close() is for a tap that ends with nothing prepared. */
export type PasskeyWindow = { approve(intentId: string): PasskeyApproval; close(): void };

/** Call inside the tap, before any await: the window opens blank and is pointed at the review once it exists. Null for a
 *  wallet that does not sign with a passkey. */
export function openPasskeyApproval(): PasskeyWindow | null {
  if (custody !== "turnkey") return null;
  const opened = window.open("about:blank", "salapi-passkey", "popup=yes,width=440,height=760");
  return {
    approve(intentId) {
      // A window this page opened may be sent on to the wallet's origin; if it cannot, wait() ends when it is closed.
      try { opened?.location.replace(signTarget(intentId)); } catch { /* wait() reads the review and the window */ }
      return watchApproval(opened, intentId);
    },
    close() { try { opened?.close(); } catch { /* already gone */ } },
  };
}

function watchApproval(opened: Window | null, intentId: string): PasskeyApproval {
  return {
    async wait() {
      if (!opened) return "blocked";
      // Until the review reads as signed, the window is closed unsigned, or the review is gone (expired or used).
      for (;;) {
        await new Promise(resolve => setTimeout(resolve, 1_200));
        const state = await reviewSigned(intentId);
        if (state === "signed") return "signed";
        if (state === "gone") return "expired";
        if (opened.closed) return (await reviewSigned(intentId)) === "signed" ? "signed" : "closed";
      }
    },
  };
}

/** The sentence for an approval that did not happen. Nothing was sent in any of these cases. */
export function passkeyApprovalMessage(outcome: Exclude<PasskeyApprovalOutcome, "signed">): string {
  switch (outcome) {
    case "blocked": return "Allow pop-ups for salapi.app to approve with your passkey. Nothing was sent.";
    case "expired": return "This review expired before your passkey approved it. Nothing was sent. Review it again.";
    default: return "The passkey window closed before you approved. Nothing was sent.";
  }
}
