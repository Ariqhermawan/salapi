// Stores one uncaught page error (components/ErrorReporter.tsx) in app_error_logs for the daily digest. Production only,
// same-origin only, at most 8 KB. The account comes from the session on the server, never from the body, so nobody can
// file an error under another account. Always answers 204: a caller learns nothing, and the page never retries.
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";
import { CLIENT_ERROR_MAX_BYTES, parseClientError } from "@/lib/client-errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DONE = () => new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function sessionUserId(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  try {
    const { data } = await (await createSupabaseServer()).auth.getUser();
    return data.user && !data.user.is_anonymous && UUID.test(data.user.id) ? data.user.id : null;
  } catch { return null; }
}

export async function POST(request: Request): Promise<Response> {
  if (process.env.VERCEL_ENV !== "production" || !supabaseAdminConfigured()) return DONE();
  if (request.headers.get("origin") !== new URL(request.url).origin) return DONE();
  const bytes = await readRequestBodyUpTo(request, CLIENT_ERROR_MAX_BYTES).catch(() => null);
  if (!bytes) return DONE();
  let body: unknown;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return DONE(); }
  const row = parseClientError(body);
  if (!row) return DONE();
  try {
    await createSupabaseAdmin().from("app_error_logs").insert({ ...row, user_id: await sessionUserId() });
  } catch { /* the reporter must never become an error itself */ }
  return DONE();
}
