import { readOwnedCauseCount } from "@/lib/server/ownedCauseCount";
import { readSavedCauses } from "@/lib/server/savedCauses";
import { freshRequested } from "@/lib/server/shortReadCache";
import { storedWalletPublicKey } from "@/lib/server/userWallet";
import { walletHandle } from "@/lib/server/walletUsername";
import { readYouProfile, signedInUser } from "@/lib/server/youProfile";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * What Profile opens with (its card: name, email, wallet address, counts, giving), read ahead by Home so its first visit
 * starts whole. Not its tabs: they read Stellar, and fill in when Profile is open. The answer is the copy Profile itself
 * keeps (components/screens/SettingsScreen.tsx YouKept), and only when every part of it was read for one account that has a
 * wallet: nothing here creates one.
 */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try {
    const user = await signedInUser(), email = user?.email?.trim();
    if (!user || !email) return Response.json({ ok: false, code: "signed_out" }, { headers });
    const address = await storedWalletPublicKey(user.id);
    if (!address) throw Error("No wallet yet");
    const [handle, causes, saved, profile] = await Promise.all([walletHandle(address, freshRequested(request)), readOwnedCauseCount(user.id, address),
      readSavedCauses(user.id), readYouProfile()]);
    if (profile?.ownerId !== user.id) throw Error("Not all of it was read");
    const counts = { ownerId: user.id, causes, saved: saved.ok ? saved.causeIds.length : null };
    return Response.json({ ok: true, ownerId: user.id, handle, address, email, joinedAt: user.created_at, counts, profile }, { headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
