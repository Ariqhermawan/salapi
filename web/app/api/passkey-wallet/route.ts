import { passkeyWalletOrigins } from "@/lib/passkey-wallet";
import { attachPasskeySignature, readPendingPasskeyReview } from "@/lib/server/confirmationIntent";
import {
  addPasskeySigner, finishPasskeyMasterOff, linkPasskeySetup, passkeyWalletStatus, preparePasskeyMasterOff, startPasskeySetup,
} from "@/lib/server/passkeyWallet";
import { verifiesPreparedTransaction } from "@/lib/server/stellar";

// The salapi.app side of passkey wallets. wallet.salapi.app calls it with the salapi.app session (same site, so the
// browser sends the session cookie with credentials: "include"); the app calls `status` and `review` itself. Only those
// two origins are answered, every answer is private and uncached, and a write needs one of them as its Origin.
//   GET  ?step=status              allowed, custody, wallet address and setup stage of the signed-in owner
//   GET  ?step=review&id=<intent>  an open review of the owner's passkey wallet: its transaction, expiry and signer
//   POST ?step=start | link | signer | master-prepare | master-submit   moving the wallet (lib/server/passkeyWallet)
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
      return status ? json(request, { ok: true, ...status }) : json(request, { ok: false, error: "Sign in to Salapi first." }, 401);
    }
    if (step === "review") {
      const review = await readPendingPasskeyReview(url.searchParams.get("id"));
      return review ? json(request, { ok: true, review }) : json(request, { ok: false, error: "This review expired or was already used. Review it again in Salapi." }, 404);
    }
  } catch {
    return json(request, { ok: false, error: "The passkey wallet service is unavailable." }, 503);
  }
  return json(request, { ok: false, error: "Unknown step." }, 400);
}

export async function POST(request: Request) {
  // A write only from salapi.app or wallet.salapi.app (no other site can make the browser send the session here).
  if (!allowedOrigin(request)) return new Response(null, { status: 403, headers: base });
  const step = new URL(request.url).searchParams.get("step");
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.length > 16_000) return json(request, { ok: false, error: "Too large." }, 413);
    body = text ? JSON.parse(text) as Record<string, unknown> : {};
    if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  } catch { return json(request, { ok: false, error: "Invalid request." }, 400); }
  try {
    switch (step) {
      case "start": return json(request, await startPasskeySetup());
      case "link": return json(request, await linkPasskeySetup({ signer: body.signer, subOrgId: body.subOrgId, signature: body.signature }));
      case "signer": return json(request, await addPasskeySigner());
      case "master-prepare": return json(request, await preparePasskeyMasterOff());
      case "master-submit": return json(request, await finishPasskeyMasterOff({ transactionXdr: body.transactionXdr, signature: body.signature }));
      case "review": {
        const saved = await attachPasskeySignature(body.id, body.signature, verifiesPreparedTransaction);
        return saved ? json(request, { ok: true }) : json(request, { ok: false, error: "The passkey signature does not match this review. Review it again in Salapi." }, 409);
      }
      default: return json(request, { ok: false, error: "Unknown step." }, 400);
    }
  } catch {
    return json(request, { ok: false, error: "The passkey wallet service is unavailable." }, 503);
  }
}
