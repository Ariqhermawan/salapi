import "server-only";
import { after } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { normalizeUserAgent, type UserDevice } from "@/lib/admin-devices";

/*
 * public.user_devices (migration 20261217150000_user_devices.sql): the browsers each account was seen on, for the
 * admin panel's device report. Two ways in, both server-side with the service role:
 * - recordSignInDevice: the User-Agent of the request that finished a Google sign-in (/auth/callback and the
 *   ID-token action), so a new account's sign-up device is known at once.
 * - capture_session_devices(): copies browser agents from Supabase Auth's live sessions (accounts that signed up
 *   before this table, and the email sign-in), run after the admin panel answered and by the daily admin-snapshot cron.
 * No IP address is stored. Until the migration is applied every read here reports "unavailable" and the panel
 * says so; sign-in never waits for or fails on any of this.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 1000; // PostgREST's default row cap per request
const MAX_ROWS = 20_000;
/** New browsers recorded for one account in a day; more than that is not a person's own devices. */
const MAX_NEW_PER_DAY = 10;

/** Record the signed-in browser after the response. True when scheduled. Never throws. */
export function recordSignInDevice(userId: unknown, userAgent: unknown): boolean {
  try {
    const agent = normalizeUserAgent(userAgent);
    if (!agent || typeof userId !== "string" || !UUID.test(userId)) return false;
    after(async () => {
      const { count } = await createSupabaseAdmin().from("user_devices").select("device_key", { count: "exact", head: true })
        .eq("user_id", userId.toLowerCase()).gte("first_seen_at", new Date(Date.now() - 86_400_000).toISOString());
      if ((count ?? 0) >= MAX_NEW_PER_DAY) return;
      const { error } = await createSupabaseAdmin().rpc("record_user_device", { p_user_id: userId.toLowerCase(), p_user_agent: agent });
      if (error) console.error("[user-devices] record failed", error.code ?? "unknown");
    });
    return true;
  } catch { return false; }
}

/** Copy browser agents from live Auth sessions into user_devices. Rows touched, or null when unavailable. Never throws. */
export async function captureSessionDevices(): Promise<number | null> {
  try {
    const { data, error } = await createSupabaseAdmin().rpc("capture_session_devices");
    return error || typeof data !== "number" ? null : data;
  } catch { return null; }
}

/**
 * Every recorded device. The capture from live sessions runs after the page was sent, so what it finds shows on the next one.
 * null when the table cannot be read (for instance before the migration): the panel then says device data is unavailable.
 */
export async function loadUserDevices(): Promise<UserDevice[] | null> {
  try {
    after(captureSessionDevices);
    const db = createSupabaseAdmin();
    const rows: UserDevice[] = [];
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const { data, error } = await db.from("user_devices").select("user_id, device_key, user_agent, first_seen_at, last_seen_at, source")
        .order("user_id").order("device_key").range(from, from + PAGE - 1);
      if (error) return null;
      for (const row of data ?? []) {
        const agent = normalizeUserAgent(row.user_agent);
        if (typeof row.user_id !== "string" || typeof row.device_key !== "string" || !agent) continue;
        rows.push({
          userId: row.user_id, deviceKey: row.device_key, userAgent: agent,
          firstSeenAt: String(row.first_seen_at), lastSeenAt: String(row.last_seen_at),
          source: row.source === "sign_in" ? "sign_in" : "auth_session",
        });
      }
      if ((data ?? []).length < PAGE) break;
    }
    return rows;
  } catch { return null; }
}
