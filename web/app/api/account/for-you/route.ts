import { readForYouSignals } from "@/lib/server/forYou";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** The signed-in account's own gifts and follows, for its For you picks on Donate (never anyone else's). A GET, so Home
 *  reads it ahead of the first tap without holding up a Server Action. */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  return Response.json(await readForYouSignals(), { headers });
}
