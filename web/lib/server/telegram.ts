import "server-only";
import { after } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** Messages to the team's Telegram chat (feedback, reports, the daily digest), after Catatu's monitoring guide.
 *  Production only: a Preview or local build never holds TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, and is refused even
 *  if it did. Never throws, so a Telegram outage can never fail the action that triggered the message. */
export type TelegramResult = { ok: boolean; configured: boolean };

const TIMEOUT_MS = 8_000;
/** Telegram's limit for one message is 4,096 characters. */
const MAX_TEXT = 4_000;

export function telegramConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "production") return false;
  return /^\d{5,16}:[\w-]{30,64}$/.test(env.TELEGRAM_BOT_TOKEN?.trim() ?? "") && /^-?\d{1,20}$/.test(env.TELEGRAM_CHAT_ID?.trim() ?? "");
}

export async function sendTelegram(html: string, env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): Promise<TelegramResult> {
  if (!telegramConfigured(env)) return { ok: false, configured: false };
  try {
    const response = await fetcher(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN!.trim()}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID!.trim(), text: html.slice(0, MAX_TEXT), parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // The response body is not read or logged: an error page could echo the token-bearing URL.
    return { ok: response.ok, configured: true };
  } catch {
    return { ok: false, configured: true };
  }
}


/** A message about something a person just did (feedback, a report): sent after the response, so it never slows or
 *  fails that action. Outside a request (a script) it is sent at once. */
export function alertTeam(build: () => Promise<string>): void {
  if (!telegramConfigured()) return;
  const send = async () => { try { await sendTelegram(await build()); } catch { /* best effort */ } };
  try { after(send); } catch { void send(); }
}

/** The same, worded with the account's Salapi username (public on-chain), never its email. */
export function alertTeamAbout(userId: string, format: (username: string | null) => string): void {
  alertTeam(async () => {
    const { data } = await createSupabaseAdmin().from("wallets").select("username").eq("user_id", userId).maybeSingle();
    return format(typeof data?.username === "string" && data.username ? data.username : null);
  });
}
