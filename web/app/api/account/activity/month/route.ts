import { currentWalletActivityMonth } from "@/lib/server/walletActivityMonth";
import { freshRequested } from "@/lib/server/shortReadCache";

export const dynamic = "force-dynamic";
// Up to 10 history pages one after another; past this the read fails and the card keeps the loaded rows' month.
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const DAY = 86_400_000;

/** `?from=<ms>&to=<ms>`: the signed-in wallet's totals for one calendar month in the viewer's time zone (27 to 32 days). */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const from = query.getAll("from");
  const to = query.getAll("to");
  const start = Number(from[0]);
  const end = Number(to[0]);
  if (![...query.keys()].every(key => key === "from" || key === "to") || from.length !== 1 || to.length !== 1
    || ![from[0], to[0]].every(value => /^\d{1,13}$/.test(value)) || end - start < 27 * DAY || end - start > 32 * DAY || start > Date.now() + DAY)
    return Response.json({ ok: false, code: "invalid-month" }, { status: 400, headers });
  try {
    const answer = await currentWalletActivityMonth(start, end, { fresh: freshRequested(request) });
    return Response.json(answer, { status: answer.ok ? 200 : answer.code === "unauthenticated" ? 401 : 503, headers });
  } catch { return Response.json({ ok: false, code: "unavailable" }, { status: 503, headers }); }
}
