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
  const token = env.TELEGRAM_BOT_TOKEN!.trim();
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID!.trim(), text: html.slice(0, MAX_TEXT), parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) console.error("[telegram] sendMessage rejected", response.status, await rejection(response, token));
    return { ok: response.ok, configured: true };
  } catch (error) {
    // The name only ("TimeoutError", "TypeError"): a fetch error's message could carry the token-bearing URL.
    console.error("[telegram] sendMessage failed", error instanceof Error ? error.name : "unknown error");
    return { ok: false, configured: true };
  }
}

/** Telegram's own reason ("Bad Request: chat not found"), so a failure can be diagnosed from the logs. Only the JSON
 *  `description`, capped, with the token cut out should it ever appear: never the URL, the chat id or the body. */
async function rejection(response: Response, token: string): Promise<string> {
  try {
    const body = await response.json() as { description?: unknown } | null;
    return typeof body?.description === "string" ? body.description.split(token).join("[token]").slice(0, 200) : "no description";
  } catch { return "unreadable response"; }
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
