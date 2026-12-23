import { causeV5OwnedCauses } from "@/app/cause-v5-actions";
import { verifiedOwnerOrNull } from "@/lib/server/userWallet";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * An organizer's own causes for Home ("Money for your causes") as a GET: Server Actions run one at a time on the client,
 * so as one it waited for the wallet card's read, or held that read up. The answer carries the account the server
 * verified, so the browser keeps it for that account only.
 */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try {
    const [ownerId, own] = await Promise.all([verifiedOwnerOrNull(), causeV5OwnedCauses()]);
    if (!ownerId) return Response.json({ ok: false, code: "signed_out" }, { headers });
    return Response.json(own.ok ? { ok: true, ownerId, rows: own.rows } : own, { headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
