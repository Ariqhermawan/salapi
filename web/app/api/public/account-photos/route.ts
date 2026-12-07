import { parsePublicAccountPhotoWallets } from "@/lib/public-account-photo";
import { readNamedAccountPhotos } from "@/lib/server/publicAccountPhoto";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge answers from a copy up to 10 s old, and for up to 5 minutes after
// that it answers at once from the older copy while it reads a fresh one (a cold lookup reads the username registry and
// each account, 3–4 s). A photo changed in that window can name its old `v` for one more answer: the image route then
// says 404 and the card keeps its initials, never another account's face. The answer holds only public photo URLs (no
// email, user id or storage path), so one copy serves everyone. Only complete answers are kept.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=300" };

/** `?wallets=G…,G…` (1–24): which of these wallets' Salapi accounts have a profile photo, and its URL. Only wallets
 *  the username registry names (organizers, Send's people) are answered: a wallet alone, such as an Anonymous donor's
 *  read off the chain, never gets a face. Read after a screen's own data (cards draw with initials first), so it never
 *  delays the catalog. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const wallets = [...query.keys()].every(key => key === "wallets") && query.getAll("wallets").length === 1
    ? parsePublicAccountPhotoWallets(query.get("wallets")) : null;
  if (!wallets) return Response.json({ ok: false, error: "Invalid account photo request." }, { status: 400, headers });
  const { complete, photos } = await readNamedAccountPhotos(wallets);
  if (!complete) return Response.json({ ok: false, error: "Account photos are unavailable." }, { status: 503, headers });
  return Response.json({ ok: true, photos: Object.fromEntries(photos) }, { headers: edge });
}
