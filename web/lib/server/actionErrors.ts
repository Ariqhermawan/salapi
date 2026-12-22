import "server-only";
import { after } from "next/server";
import { actionErrorRow } from "@/lib/action-errors";
import { appBuild } from "@/lib/app-version";
import { failureBurstAlert } from "@/lib/ops-messages";
import { sendTelegram } from "@/lib/server/telegram";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

const BURST_WINDOW_MS = 10 * 60_000;
/** This many failures in the window is an outage worth a message now, not in tomorrow's digest. */
const BURST_AT = 5;
/** Past this many the outage is on record: more rows would only fill the table. */
const BURST_CAP = 50;
const ALERT_EVERY_MS = 30 * 60_000;
// ponytail: per server instance, so a busy day can send the same alert twice; a row in monitoring_digests if it does.
let alertedAt = 0;

/** Notes a money action that failed for the team (app_error_logs, counted by the daily digest), after the response, so it
 *  never slows or fails the action. Production only. No account, wallet, amount or hash is kept (lib/action-errors.ts). */
export function noteActionFailure(action: string, error: unknown): void {
  if (process.env.VERCEL_ENV !== "production" || !supabaseAdminConfigured()) return;
  const row = actionErrorRow(action, error, appBuild());
  if (!row) return;
  const save = async () => {
    try {
      const now = Date.now(), table = createSupabaseAdmin().from("app_error_logs");
      const { data } = await table.select("context").like("message", "[server] %")
        .gte("created_at", new Date(now - BURST_WINDOW_MS).toISOString()).limit(BURST_CAP);
      const recent = (data ?? []).map(item => String((item.context as { action?: unknown } | null)?.action ?? ""));
      if (recent.length >= BURST_CAP) return;
      await createSupabaseAdmin().from("app_error_logs").insert(row);
      if (recent.length + 1 < BURST_AT || now - alertedAt < ALERT_EVERY_MS) return;
      alertedAt = now;
      await sendTelegram(failureBurstAlert([...recent, action], BURST_WINDOW_MS / 60_000, new Date(now)));
    } catch { /* noting a failure must never become one */ }
  };
  try { after(save); } catch { void save(); }
}
