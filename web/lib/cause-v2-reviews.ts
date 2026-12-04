/**
 * Cause v2 written reviews (table `cause_v2_reviews`, 20261204170100). The stars are the donor's on-chain rating of a
 * payout stage; a review adds one optional plain-text comment to it. Pure and network free, so the rating sheet
 * (before anything is sent) and the server (before it stores) check a comment with the same rules, and the public
 * rows are projected with the rules tested on their own:
 * - a row is listed only from a confirmed `rate` operation of this cause whose saved payload names the same cause,
 *   stage and signing wallet;
 * - its comment is attached only from a review row of the same rating transaction, rater, wallet, cause and stage;
 *   a hidden review (an admin set hidden_at) removes the whole row, so its text never renders;
 * - the rater follows the donor display rule: named by @username only when one of their confirmed donations to this
 *   cause shows their @username (on by default for a donor with a username, unless they turned it off) and their
 *   cached username belongs to the wallet that rated. Otherwise the rater reads Anonymous (`by: null`), with no name
 *   or photo; a review never carries a photo.
 */

export const CAUSE_V2_REVIEW_MAX = 280;
/** A comment is accepted for 24 hours after its rating is confirmed (the sheet sends it right away; this covers a
 *  retry after a failed save or a rating that confirmed late). */
export const CAUSE_V2_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const CAUSE_V2_REVIEWS_LIMIT = 50;

export type CauseV2ReviewProblem = "empty" | "long" | "link" | "markup";
export type CauseV2Review = {
  /** The rating's transaction hash. */
  id: string;
  campaignId: string;
  /** "@username", or null for Anonymous. */
  by: string | null;
  stars: number;
  /** The comment, or "" for a rating without one. */
  text: string;
  /** 1-based payout stage. */
  stage: number;
  createdAt: string;
};
export type CauseV2ReviewsRead = { ok: true; reviews: CauseV2Review[] } | { ok: false };
export const CAUSE_V2_REVIEWS_UNAVAILABLE: CauseV2ReviewsRead = { ok: false };

export const CAUSE_V2_REVIEW_ERRORS: Record<CauseV2ReviewProblem, string> = {
  empty: "Write a comment before saving it.",
  long: `Comments can be up to ${CAUSE_V2_REVIEW_MAX} characters.`,
  link: "Comments can't include links.",
  markup: "Comments can't include HTML.",
};

const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET = /^G[A-Z2-7]{55}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;
// Control, zero-width, bidirectional and other invisible characters, removed from a comment.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
// A scheme, "www.", or a host on a top-level domain that is not also a common word after a missing space
// ("Thanks.To all" or "done.My" stays a comment); "x.co.id" and "x.com.ph" count too.
const LINK = /[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:mailto|javascript):|\b[a-z0-9-]+\.(?:com|net|org|io|app|ly|gg|xyz|biz|ph|vn|sg|dev|cc|ws)\b|\b[a-z0-9-]+\.(?:co|or|go|ac)\.[a-z]{2}\b/i;
const MARKUP = /<[/!a-z]/i;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const stageIndex = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 5;

/** A comment as it is stored: one line, every run of whitespace a single space, no control or invisible characters. */
export function causeV2ReviewText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").replace(CONTROL, "").replace(/\s+/g, " ").trim() : "";
}

/** Why a normalized comment cannot be stored, or null when it can. */
export function causeV2ReviewProblem(text: string): CauseV2ReviewProblem | null {
  if (!text) return "empty";
  if (text.length > CAUSE_V2_REVIEW_MAX) return "long";
  if (LINK.test(text)) return "link";
  if (MARKUP.test(text)) return "markup";
  return null;
}

type Rating = { hash: string; owner: string; wallet: string; campaignId: string; stage: number; stars: number; at: string };

function rating(row: unknown, campaigns: ReadonlySet<string>): Rating | null {
  if (!record(row) || row.action !== "rate" || row.status !== "confirmed") return null;
  const { transaction_hash: hash, owner_id: owner, wallet_address: wallet, campaign_id: campaignId, payload } = row;
  const at = isoTime(row.confirmed_at);
  if (typeof hash !== "string" || !HASH.test(hash) || typeof owner !== "string" || !UUID.test(owner)
    || typeof wallet !== "string" || !WALLET.test(wallet) || typeof campaignId !== "string" || !campaigns.has(campaignId)
    || !record(payload) || payload.kind !== "cause_v2_rate" || payload.campaignId !== campaignId || payload.donor !== wallet
    || !stageIndex(payload.stageIndex) || !Number.isInteger(payload.stars) || Number(payload.stars) < 1 || Number(payload.stars) > 5
    || !at) return null;
  return { hash, owner, wallet, campaignId, stage: Number(payload.stageIndex), stars: Number(payload.stars), at };
}

/** The public review rows of one or more causes, newest first. Rows that do not check out are dropped. */
export function causeV2ReviewRows(input: {
  campaignIds: readonly string[]; ratings: unknown; reviews: unknown; donations?: unknown; displays?: unknown; wallets?: unknown;
}): CauseV2Review[] {
  const campaigns = new Set(input.campaignIds);
  const comments = new Map<string, { owner: unknown; wallet: unknown; campaignId: unknown; stage: unknown; body: unknown; hidden: boolean }>();
  for (const row of Array.isArray(input.reviews) ? input.reviews : []) {
    if (!record(row) || typeof row.transaction_hash !== "string") continue;
    comments.set(row.transaction_hash, { owner: row.owner_id, wallet: row.rater_wallet, campaignId: row.campaign_id,
      stage: row.stage_index, body: row.body, hidden: row.hidden_at !== null && row.hidden_at !== undefined });
  }
  const shown = new Map<string, string>();
  for (const row of Array.isArray(input.displays) ? input.displays : []) {
    if (record(row) && row.show_username === true && typeof row.transaction_hash === "string" && typeof row.owner_id === "string")
      shown.set(row.transaction_hash, row.owner_id);
  }
  // Owner, wallet and cause of every confirmed donation that shows its donor's @username.
  const named = new Set<string>();
  for (const row of Array.isArray(input.donations) ? input.donations : []) {
    if (!record(row) || row.action !== "donate" || row.status !== "confirmed" || typeof row.transaction_hash !== "string"
      || typeof row.owner_id !== "string" || shown.get(row.transaction_hash) !== row.owner_id) continue;
    named.add(`${row.owner_id}|${row.wallet_address}|${row.campaign_id}`);
  }
  const names = new Map<string, { wallet: string; username: string }>();
  for (const row of Array.isArray(input.wallets) ? input.wallets : []) {
    if (record(row) && typeof row.user_id === "string" && typeof row.public_key === "string" && WALLET.test(row.public_key)
      && typeof row.username === "string" && USERNAME.test(row.username))
      names.set(row.user_id, { wallet: row.public_key, username: row.username });
  }
  const seen = new Set<string>();
  const rows: CauseV2Review[] = [];
  for (const value of Array.isArray(input.ratings) ? input.ratings : []) {
    const item = rating(value, campaigns);
    const once = item && `${item.campaignId}|${item.stage}|${item.wallet}`;
    if (!item || !once || seen.has(once) || seen.has(item.hash)) continue;
    seen.add(once);
    seen.add(item.hash);
    const comment = comments.get(item.hash);
    const attached = comment && comment.owner === item.owner && comment.wallet === item.wallet
      && comment.campaignId === item.campaignId && comment.stage === item.stage;
    if (attached && comment.hidden) continue;
    const body = attached ? causeV2ReviewText(comment.body) : "";
    const name = named.has(`${item.owner}|${item.wallet}|${item.campaignId}`) ? names.get(item.owner) : undefined;
    rows.push({
      id: item.hash, campaignId: item.campaignId, stars: item.stars, stage: item.stage + 1, createdAt: item.at,
      text: body && !causeV2ReviewProblem(body) ? body : "",
      by: name && name.wallet === item.wallet ? `@${name.username}` : null,
    });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A server read of reviews, checked once more on the client: anything unexpected falls back to the rating totals. */
export function parseCauseV2ReviewsRead(value: unknown): CauseV2ReviewsRead {
  if (!record(value) || value.ok !== true || !Array.isArray(value.reviews)) return CAUSE_V2_REVIEWS_UNAVAILABLE;
  const reviews = value.reviews.filter((row): row is CauseV2Review => record(row) && typeof row.id === "string" && HASH.test(row.id)
    && typeof row.campaignId === "string" && (row.by === null || typeof row.by === "string" && /^@[a-z0-9_]{3,32}$/.test(row.by))
    && Number.isInteger(row.stars) && Number(row.stars) >= 1 && Number(row.stars) <= 5
    && typeof row.text === "string" && row.text.length <= CAUSE_V2_REVIEW_MAX
    && Number.isInteger(row.stage) && Number(row.stage) >= 1 && Number(row.stage) <= 6 && isoTime(row.createdAt) !== null);
  return { ok: true, reviews };
}
