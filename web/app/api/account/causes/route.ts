import { causeV5OwnedCauses } from "@/app/cause-v5-actions";
import { readOwnedCauseCount } from "@/lib/server/ownedCauseCount";
import { storedWalletPublicKey, verifiedOwnerOrNull } from "@/lib/server/userWallet";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** How many causes the account launched on every contract, the earlier kinds too. Null when unknown: the rows still answer. */
async function launched(owner: Promise<string | null>): Promise<number | null> {
  try {
    const ownerId = await owner, wallet = ownerId && await storedWalletPublicKey(ownerId);
    return ownerId && wallet ? await readOwnedCauseCount(ownerId, wallet) : null;
  } catch { return null; }
}

/**
 * An organizer's own causes for Home ("Money for your causes") as a GET: Server Actions run one at a time on the client,
 * so as one it waited for the wallet card's read, or held that read up. The answer carries the account the server
 * verified, so the browser keeps it for that account only.
 */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try {
    const owner = verifiedOwnerOrNull();
    const [ownerId, own, total] = await Promise.all([owner, causeV5OwnedCauses(), launched(owner)]);
    if (!ownerId) return Response.json({ ok: false, code: "signed_out" }, { headers });
    // Fewer than the rows beside it is a count from another moment: not one to show.
    return Response.json(own.ok ? { ok: true, ownerId, rows: own.rows, total: total !== null && total >= own.rows.length ? total : null } : own, { headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
