import type { PasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { passkeyWalletOrigins } from "@/lib/passkey-wallet";
import { attachPasskeySignature, readPendingPasskeyReview } from "@/lib/server/confirmationIntent";
import {
  addPasskeySigner, finishPasskeyMasterOff, linkPasskeySetup, passkeyPageReachable, passkeyWalletStatus, preparePasskeyMasterOff,
  startPasskeySetup, undoPasskeySetup,
} from "@/lib/server/passkeyWallet";
import { verifiesPreparedTransaction } from "@/lib/server/stellar";

// The salapi.app side of passkey wallets. wallet.salapi.app calls it with the salapi.app session (same site, so the
// browser sends the session cookie with credentials: "include"); the app calls `status` and `review` itself. Only those
// two origins are answered, every answer is private and uncached, and a write needs one of them as its Origin. A refusal is
// { ok: false, issue }, a code from lib/i18n/passkey-wallet.ts that the page puts in the reader's language.
//   GET  ?step=status              allowed, custody, wallet address and setup stage of the signed-in owner; with &reach=1
//                                  (Security) also whether wallet.salapi.app answers, for an account that may use it
//   GET  ?step=review&id=<intent>  an open review of the owner's passkey wallet: its transaction, expiry and signer
//   POST ?step=start | link | signer | master-prepare | master-submit | undo   moving the wallet (lib/server/passkeyWallet)
//   POST ?step=review              { id, signature }: the passkey's signature, saved on that review before Confirm

const base = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", Vary: "Origin, Cookie" };

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  const { wallet, app } = passkeyWalletOrigins();
  return origin === wallet || origin === app ? origin : null;
}

function headersFor(request: Request): Record<string, string> {
  const origin = allowedOrigin(request);
  const { wallet } = passkeyWalletOrigins();
  return origin === wallet
    ? { ...base, "Access-Control-Allow-Origin": wallet, "Access-Control-Allow-Credentials": "true" }
    : base;
}

const json = (request: Request, body: unknown, status = 200) => Response.json(body, { status, headers: headersFor(request) });
const refused = (request: Request, issue: PasskeyIssue, status: number) => json(request, { ok: false, issue }, status);
/** A guest (or a session that ended while the page was open) is asked to sign in; anything else is a server problem. */
function broken(request: Request, error: unknown) {
  if ((error as { code?: unknown } | null)?.code === "guest") return refused(request, "signin", 401);
  console.error("[passkey-wallet]", error instanceof Error ? error.message : "unknown error");
  return refused(request, "unavailable", 503);
}

export function OPTIONS(request: Request) {
  const headers = headersFor(request);
  if (!headers["Access-Control-Allow-Origin"]) return new Response(null, { status: 403, headers: base });
  return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET, POST",
    "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" } });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const step = url.searchParams.get("step");
  try {
    if (step === "status") {
      const status = await passkeyWalletStatus();
      if (!status.ok) return refused(request, status.issue, status.issue === "signin" ? 401 : 503);
      const uses = status.allowed || status.stage !== "none";
      return json(request, url.searchParams.get("reach") === "1" ? { ...status, reachable: uses && await passkeyPageReachable() } : status);
    }
    if (step === "review") {
      const review = await readPendingPasskeyReview(url.searchParams.get("id"));
      // Seconds, not only the time: the approve page counts down without trusting the device's clock.
      return review ? json(request, { ok: true, review: { ...review, secondsLeft: Math.max(0, Math.floor((Date.parse(review.expiresAt) - Date.now()) / 1000)) } })
        : refused(request, "review_gone", 404);
    }
  } catch (error) { return broken(request, error); }
  return refused(request, "unavailable", 400);
}

export async function POST(request: Request) {
  // A write only from salapi.app or wallet.salapi.app (no other site can make the browser send the session here).
  if (!allowedOrigin(request)) return new Response(null, { status: 403, headers: base });
  const step = new URL(request.url).searchParams.get("step");
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.length > 16_000) return refused(request, "unavailable", 413);
    body = text ? JSON.parse(text) as Record<string, unknown> : {};
    if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  } catch { return refused(request, "unavailable", 400); }
  try {
    switch (step) {
      case "start": return json(request, await startPasskeySetup());
      case "link": return json(request, await linkPasskeySetup({ signer: body.signer, subOrgId: body.subOrgId, signature: body.signature }));
      case "signer": return json(request, await addPasskeySigner());
      case "master-prepare": return json(request, await preparePasskeyMasterOff());
      case "master-submit": return json(request, await finishPasskeyMasterOff({ transactionXdr: body.transactionXdr, signature: body.signature }));
      case "undo": return json(request, await undoPasskeySetup());
      case "review": {
        const saved = await attachPasskeySignature(body.id, body.signature, verifiesPreparedTransaction);
        return saved ? json(request, { ok: true }) : refused(request, "review_gone", 409);
      }
      default: return refused(request, "unavailable", 400);
    }
  } catch (error) { return broken(request, error); }
}
