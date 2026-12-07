import { receiveWalletState } from "@/app/usdc-wallet-actions";
import { freshRequested } from "@/lib/server/shortReadCache";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Receive's read as a GET (the same `receiveWalletState` the screen called as a Server Action), so Home can warm it and
 * the screen never waits behind another Server Action. The browser names the owner it expects in `x-salapi-owner`
 * (never in the URL); the account read answers `account_changed` when the cookie's owner differs. The answer carries
 * `ownerId` so the browser keeps it for that account only.
 */
export async function GET(request: Request) {
  const owner = request.headers.get("x-salapi-owner");
  if (new URL(request.url).search || !owner || !OWNER_ID.test(owner))
    return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try {
    const { details, usdc } = await receiveWalletState(owner, freshRequested(request));
    if (!details.ok) return Response.json({ ok: false, code: details.code }, { headers });
    return Response.json({ ok: true, ownerId: details.account.ownerId, details, usdc }, { headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
