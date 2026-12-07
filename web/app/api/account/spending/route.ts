import { readAccountBalances } from "@/lib/server/accountSpending";
import { freshRequested } from "@/lib/server/shortReadCache";
export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  try { return Response.json(await readAccountBalances(undefined, { fresh: freshRequested(request) }), { headers }); }
  catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
