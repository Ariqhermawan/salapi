// A money action that failed for a reason the person did not cause, as one row of app_error_logs (lib/server/actionErrors.ts).
// Pure, so the tests read exactly what is kept: the action and the reason, never a wallet, amount, hash or name.
import { rawStellarText, stellarBalanceFailure } from "./spend-check.ts";

export type ActionErrorRow = { message: string; context: { action: string; source: "server" }; app_build: string };

const MAX_REASON = 300;
/** Sentences that answer the person's own input, session or timing ("Enter $1 or more.", "… changed. Review again."). */
const EXPECTED = new RegExp([
  "^(?:Sign in|Local preview|Approve this with your passkey|This isn't available for passkey wallets|Enter |Choose |Add a |Only |Invalid |Review |Claim this |There is no |Three donor ratings are required |Donations can only |Donor refunds are not open|Proof photos must |Search visibility )",
  "\\b(?:changed|expired|already|still being confirmed|still syncing|not open|are open for this stage|opens 24 hours|no longer|closed|is archived|has no|confirmation is invalid|cause setting is unavailable|cannot manage|not ready|not available for the current|today's limit|rate your own)\\b",
  "read failed: (?:guest|wallet-changed)$",
].join("|"), "i");

/** Anything that could name a person, a wallet, a transaction or a sum. Contract codes ("Error(Contract, #13)") stay. */
const SCRUB: readonly (readonly [RegExp, string])[] = [
  [/"[^"]*"/g, "[text]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/@\w+/g, "[name]"],
  [/https?:\/\/\S+/gi, "[url]"],
  [/\b[GCSTMXP][A-Z2-7]{50,}\b/g, "[address]"],
  [/\b[GCM][A-Z2-7]{2,}(?:…|\.{2,3})[A-Z2-7]{2,}\b/g, "[address]"],
  [/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, "[id]"],
  [/\b[0-9a-f]{16,}\b/gi, "[hash]"],
  [/[A-Za-z0-9+/_-]{40,}={0,2}/g, "[data]"],
  [/[$₱₫]\s?\d[\d.,]*|\b\d+[.,]\d[\d.,]*|\b\d{5,}\b/g, "[number]"],
];

/** The row to keep, or null for a failure that is the person's own (input, session, balance, a review gone stale). */
export function actionErrorRow(action: string, error: unknown, build: string): ActionErrorRow | null {
  // An RPC error can be a plain { code, message } object, not an Error.
  const given = typeof error === "string" ? error : (error as { message?: unknown } | null | undefined)?.message;
  const text = (typeof given === "string" ? given : "").trim();
  if (stellarBalanceFailure(text)) return null;
  // Network text is always kept: "archived" or "expired" there is a contract's own storage, not a stale review.
  if (text && !rawStellarText(text) && EXPECTED.test(text)) return null;
  // A host error's later lines are its event log, which carries addresses and amounts: only the first line is read.
  const reason = SCRUB.reduce((line, [pattern, word]) => line.replace(pattern, word), text.split("\n", 1)[0]).slice(0, MAX_REASON).trim() || "no reason given";
  return { message: `[server] ${action}: ${reason}`, context: { action, source: "server" }, app_build: build };
}
