"use client";

import { useEffect } from "react";
import { isLocale } from "@/lib/i18n/config";
import { passkeyAppCopy } from "@/lib/i18n/passkey-app";
import { passkeyWalletsConfigured, passkeyWalletUrl } from "@/lib/passkey-wallet";

// Confirm for a passkey wallet (custody 'turnkey', lib/server/passkeyWallet.ts): before the screen's own Confirm call,
// the owner approves the reviewed transaction with their passkey on wallet.salapi.app, in a window opened by the same
// tap (a window opened later is blocked). That page saves the signature on the review; this side waits until the review
// reads as signed, then the screen confirms as it always does. Every other wallet skips all of this.

export type PasskeyApprovalOutcome = "signed" | "closed" | "expired" | "blocked";
export type PasskeyApproval = { wait(): Promise<PasskeyApprovalOutcome> };

let custody: "server" | "turnkey" | "unknown" = "unknown";
let loading: Promise<void> | null = null;
/** This account may move its wallet, or has begun to. Everyone else's Confirm asks nothing more. */
let mayMove = false;
let watching = false;

/** Reads whether the signed-in wallet signs with a passkey. Until it is known, Confirm runs as before. The answer is
 *  kept, but "server" gets old: the wallet can move in another tab (never back), so `again` reads that one anew. */
export function primePasskeyCustody(again = false): Promise<void> {
  if (!passkeyWalletsConfigured()) { custody = "server"; return Promise.resolve(); }
  if (!watching) {
    watching = true;
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (mayMove || custody === "unknown")) void primePasskeyCustody(true); });
  }
  if (again && custody === "server") loading = null;
  loading ??= fetch("/api/passkey-wallet?step=status", { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(8_000) })
    .then(async response => {
      // Signed out: no wallet of theirs signs here. Any other failure is not an answer, and is asked again.
      if (response.status === 401) { custody = "server"; return; }
      const body = await response.json() as { ok?: boolean; custody?: string; allowed?: boolean; stage?: string };
      if (!response.ok || !body.ok) throw new Error("unread");
      mayMove = body.allowed === true || body.stage !== "none";
      // Two reads can answer out of order: a wallet that has moved stays moved.
      if (custody !== "turnkey") custody = body.custody === "turnkey" ? "turnkey" : "server";
    })
    .catch(() => { loading = null; });
  return loading;
}

/** Whether this tap needs the passkey. Not known yet (the read failed), or a wallet that may have moved in another
 *  window: asked again for the next tap. Meanwhile the server refuses a passkey wallet's Confirm without its signature
 *  and sends nothing (lib/server/confirmationIntent.ts); the screen then prepares a new review. */
function signsWithPasskey(): boolean {
  if (custody === "unknown" || (custody === "server" && mayMove)) void primePasskeyCustody(true);
  return custody === "turnkey";
}

/** For a screen with a Confirm: learns the custody as the screen opens, so the tap already knows. `when`: only once the
 *  screen shows that Confirm, for a page most people only read. */
export function usePasskeyCustody(when = true): void {
  useEffect(() => { if (when) void primePasskeyCustody(); }, [when]);
}

const reviewSigned = async (intentId: string): Promise<"signed" | "open" | "gone"> => {
  try {
    const response = await fetch(`/api/passkey-wallet?step=review&id=${encodeURIComponent(intentId)}`, { credentials: "same-origin", cache: "no-store" });
    if (response.status === 404) return "gone";
    const body = await response.json() as { ok?: boolean; review?: { signed?: boolean } };
    return body.ok && body.review?.signed ? "signed" : "open";
  } catch { return "open"; }
};

/** A page of the wallet origin in this screen's language and look (I18nProvider and the theme keep both on <html>). */
export function passkeyPageHref(path: "/" | "/sign"): string {
  const { lang, dataset } = document.documentElement;
  return passkeyWalletUrl(path, { lang, theme: dataset.theme });
}
const signTarget = (intentId: string) => `${passkeyPageHref("/sign")}#${encodeURIComponent(intentId)}`;

/** Call inside the tap, before any await. Null for a wallet that does not sign with a passkey. */
export function startPasskeyApproval(intentId: string): PasskeyApproval | null {
  if (!signsWithPasskey()) return null;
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
  if (!signsWithPasskey()) return null;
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

/** The sentence for an approval that did not happen, in the screen's language. Nothing was sent in any of these cases. */
export function passkeyApprovalMessage(outcome: Exclude<PasskeyApprovalOutcome, "signed">): string {
  const lang = document.documentElement.lang;
  return passkeyAppCopy(isLocale(lang) ? lang : "en")(outcome === "blocked" ? "blocked" : outcome === "expired" ? "approvalExpired" : "approvalClosed");
}
