import { readSendRecipientSuggestions } from "@/lib/server/sendRecipientSuggestions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie", "X-Content-Type-Options": "nosniff" };

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  if (query.getAll("prefix").length !== 1 || [...query.keys()].some(key => key !== "prefix"))
    return Response.json({ ok: false, code: "unavailable" }, { status: 400, headers });
  const result = await readSendRecipientSuggestions(query.get("prefix"));
  const status = result.ok ? 200 : result.code === "unauthenticated" ? 401 : 503;
  return Response.json(result, { status, headers });
}
