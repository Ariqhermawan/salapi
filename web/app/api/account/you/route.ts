import { youOverview } from "@/app/you-read-actions";
import { signedInUser } from "@/lib/server/youProfile";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * What Profile opens with (its card: name, email, wallet address, counts, giving), read ahead by Home so its first visit
 * starts whole. Not its tabs: they read Stellar, and fill in when Profile is open. The answer is the copy Profile itself
 * keeps (components/screens/SettingsScreen.tsx YouKept), and only when every part of it was read for one account.
 */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try {
    const user = await signedInUser(), email = user?.email?.trim();
    if (!user || !email) return Response.json({ ok: false, code: "signed_out" }, { headers });
    const read = await youOverview();
    const [handle, wallet, counts, profile] = await Promise.all([read.handle, read.wallet, read.counts, read.profile]);
    if (!handle.ok || !("address" in wallet) || counts.ownerId !== user.id || profile?.ownerId !== user.id) throw Error("Not all of it was read");
    return Response.json({ ok: true, ownerId: user.id, handle: handle.handle, address: wallet.address, email, joinedAt: user.created_at, counts, profile }, { headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
