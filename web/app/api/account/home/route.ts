import { homeWalletOverview } from "@/app/home-read-actions";
import { freshRequested } from "@/lib/server/shortReadCache";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/**
 * Home's wallet card as a GET, for the read behind another screen (lib/ui/private-read.ts warmPrivateReads): Server Actions
 * run one at a time on the client, so as one it would hold up the screen in front. The answer carries the account the
 * server verified, so the browser keeps it for that account only.
 */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try { return Response.json(await homeWalletOverview(freshRequested(request)), { headers }); }
  catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
