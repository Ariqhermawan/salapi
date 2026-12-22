/**
 * Cause v2 written reviews (table `cause_v2_reviews`, 20261204170100). The stars are the donor's on-chain rating of a
 * payout stage; a review is the one optional plain-text comment a rater adds to it through the rating sheet. Pure and
 * network free, so the rating sheet (before anything is sent) and the server (before it stores) check a comment with
 * the same rules, and the public rows are projected with the rules tested on their own (lead decision, 4 Dec 2026):
 * - a public review row exists only for a comment written through this feature: a stored, not hidden review row of a
 *   confirmed `rate` operation of this cause with the same rater account, wallet, cause and stage. On the cause page a
 *   rating without a comment (and every rating made before comments existed) is never a review row; it is only counted
 *   in the totals ("N more donor ratings"). The organizer profile lists every app-confirmed rating, with or without a
 *   comment (`causeV2RatingRows`, owner request 17 Dec 2026), named by the same rule;
 * - the reviewer's name follows that donor's display choice for that cause: @username only when every confirmed Salapi
 *   donation of that account and wallet to that cause shows their @username (on by default for a donor with a
 *   username, unless they turned it off) and the cached username belongs to the wallet that rated. A donation to that
 *   cause given Anonymously (or by an account without a username), or none the app recorded, makes the review
 *   Anonymous (`by: null`): no name and no photo. Only a named rater on the organizer profile shows their public
 *   account photo;
 * - a row's id is the review's own opaque id, never the rating transaction hash, and an Anonymous row carries its day,
 *   not its time, so the row itself does not point to a transaction on Stellar.
 */

export const CAUSE_V2_REVIEW_MAX = 280;
/** A comment is accepted for 24 hours after its rating is confirmed (the sheet sends it right away; this covers a
 *  retry after a failed save, a rating that confirmed late, or coming back after a reload). */
export const CAUSE_V2_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const CAUSE_V2_REVIEWS_LIMIT = 50;

export type CauseV2ReviewProblem = "empty" | "long" | "link" | "markup";
export type CauseV2Review = {
  /** The review's opaque id (cause_v2_reviews.review_id), never a transaction hash. */
  id: string;
  campaignId: string;
  /** "@username", or null for Anonymous. */
  by: string | null;
  stars: number;
  /** The comment (never empty: a rating without one is not a review row). */
  text: string;
  /** 1-based payout stage. */
  stage: number;
  createdAt: string;
};
export type CauseV2ReviewsRead = { ok: true; reviews: CauseV2Review[] } | { ok: false };
export const CAUSE_V2_REVIEWS_UNAVAILABLE: CauseV2ReviewsRead = { ok: false };

export const CAUSE_V2_REVIEW_ERRORS: Record<CauseV2ReviewProblem, string> = {
  empty: "Comments need visible text.",
  long: `Comments can be up to ${CAUSE_V2_REVIEW_MAX} characters.`,
  link: "Comments can't include links.",
  markup: "Comments can't include HTML.",
};

const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET = /^G[A-Z2-7]{55}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;

/**
 * Characters that draw nothing or reorder text, removed from a comment: C0/C1 controls, soft hyphen, combining
 * grapheme joiner, Arabic letter mark, Hangul fillers (U+115F, U+1160, U+3164, U+FFA0), Khmer and Mongolian invisible
 * vowels and selectors, zero-width space and non-joiner, LRM/RLM, line/paragraph separators, bidi embeddings and
 * overrides, word joiner and invisible operators, bidi isolates, the Braille blank, BOM, interlinear annotation marks,
 * tag characters (U+E0000-E007F) and musical formatting controls. Emoji variation selectors stay.
 */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]|[\u{1d173}-\u{1d17a}]/gu;
/** A zero-width joiner stays only inside an emoji sequence (woman health worker, family); anywhere else it is removed. */
const STRAY_ZWJ = /(?<![\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})/gu;

/** Full-width, ideographic and look-alike full stops, read as "." when looking for a link. */
const LOOKALIKE_DOTS = /[\u3002\uff0e\uff61\u2024\ufe52]/g;
const SCHEME = /\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:mailto|javascript):/i;
/** Short-link and chat-link hosts, with or without a path. */
const SHORT_LINK = /(?<![a-z0-9.-])(?:t\.me|wa\.me|wa\.link|s\.id|bit\.ly|bit\.do|tinyurl\.com|goo\.gl|cutt\.ly|linktr\.ee|ow\.ly|is\.gd|v\.gd|rb\.gy|t\.ly|shorturl\.at|lnkd\.in|tiny\.cc|t\.co|youtu\.be|fb\.me|lynk\.id)(?![a-z0-9-])/i;
/** A host label followed by a dot and a top-level domain (checked one label at a time, so subdomains count). */
const DOMAIN = /(?<![a-z0-9-])([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.([a-z]{2,24})(?![a-z0-9-])/gi;
/** Top-level domains that read as a link on their own ("promo.xyz", "shop.co.id", "contact.me"). */
const TLDS = new Set(["com", "net", "org", "info", "xyz", "link", "biz", "io", "app", "dev", "ly", "gg", "ph", "vn", "sg", "id", "co",
  "me", "site", "online", "icu", "buzz", "vip", "tk", "ml", "ga", "cf", "gq", "ru", "cn", "uk", "au", "tv", "cc", "ws", "asia", "shop",
  "store", "club", "top", "live", "my"]);
/** Top-level domains that are also everyday words after a missing space ("great.to see", "done.so happy"): a link
 *  only with a path after them ("promo.to/x"). */
const WORD_TLDS = new Set(["to", "in", "us", "it", "is", "be", "at", "so", "no", "do", "by", "am", "as", "one", "news", "email",
  "space", "page", "fun", "click", "pro", "blog", "tech", "website"]);
const MARKUP = /<[/!a-z]/i;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const stageIndex = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 5;

/** A comment as it is stored: one line, every run of whitespace a single space, nothing invisible. Blank when only
 *  invisible characters were typed (then it is refused as "empty"). */
export function causeV2ReviewText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").replace(INVISIBLE, "").replace(STRAY_ZWJ, "").replace(/\s+/g, " ").trim();
}

/** The text as a link would be written to get past a filter: "example[.]com", "example。com", "example dot com". */
function linkForm(text: string): string {
  return text.replace(LOOKALIKE_DOTS, ".")
    .replace(/\s*[[({<]\s*(?:\.|dot)\s*[\])}>]\s*/gi, ".")
    .replace(/([a-z0-9])\s+dot\s+(?=[a-z]{2,24}(?![a-z0-9-]))/gi, "$1.");
}

/** Whether the text holds a link: a scheme, "www.", a short or chat link, or a host on a link-like top-level domain.
 *  A domain needs a plausible shape: the top-level part in one case ("Good job.Net result" and "Thanks.To all" stay
 *  comments, "EXAMPLE.COM" and "scam.com" do not). */
export function causeV2ReviewHasLink(text: string): boolean {
  const form = linkForm(text);
  if (SCHEME.test(form) || SHORT_LINK.test(form)) return true;
  DOMAIN.lastIndex = 0;
  for (let match = DOMAIN.exec(form); match; match = DOMAIN.exec(form)) {
    const [, label, tld] = match;
    const lower = tld.toLowerCase();
    const shaped = tld === lower || (tld === tld.toUpperCase() && label === label.toUpperCase());
    const next = form[match.index + match[0].length];
    if (shaped && (TLDS.has(lower) || (WORD_TLDS.has(lower) && next === "/"))) return true;
    DOMAIN.lastIndex = match.index + label.length + 1;
  }
  return false;
}

/** Why a normalized comment cannot be stored, or null when it can. */
export function causeV2ReviewProblem(text: string): CauseV2ReviewProblem | null {
  if (!text) return "empty";
  if (text.length > CAUSE_V2_REVIEW_MAX) return "long";
  if (causeV2ReviewHasLink(text)) return "link";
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

/**
 * The display choice of each donor for each cause, from their confirmed Salapi donations: true when every one of them
 * shows their @username, false when any was given Anonymously. Keyed "owner|wallet|campaign".
 */
export function donorChoices(donations: unknown, displays: unknown): Map<string, boolean> {
  const shown = new Map<string, string>();
  for (const row of Array.isArray(displays) ? displays : []) {
    if (record(row) && row.show_username === true && typeof row.transaction_hash === "string" && typeof row.owner_id === "string")
      shown.set(row.transaction_hash, row.owner_id);
  }
  const choices = new Map<string, boolean>();
  for (const row of Array.isArray(donations) ? donations : []) {
    if (!record(row) || row.action !== "donate" || row.status !== "confirmed" || typeof row.transaction_hash !== "string"
      || typeof row.owner_id !== "string" || typeof row.wallet_address !== "string" || typeof row.campaign_id !== "string") continue;
    const key = `${row.owner_id}|${row.wallet_address}|${row.campaign_id}`;
    const named = shown.get(row.transaction_hash) === row.owner_id;
    choices.set(key, (choices.get(key) ?? true) && named);
  }
  return choices;
}

type RaterInput = { campaignIds: readonly string[]; ratings: unknown; reviews: unknown; donations?: unknown; displays?: unknown; wallets?: unknown };

/** The confirmed ratings of these causes by transaction hash (the first row of a hash wins). */
function ratingsByHash(values: unknown, campaigns: ReadonlySet<string>): Map<string, Rating & { op: string | null }> {
  const ratings = new Map<string, Rating & { op: string | null }>();
  for (const value of Array.isArray(values) ? values : []) {
    const item = rating(value, campaigns);
    const op = record(value) && typeof value.operation_id === "string" && UUID.test(value.operation_id) ? value.operation_id : null;
    if (item && !ratings.has(item.hash)) ratings.set(item.hash, { ...item, op });
  }
  return ratings;
}

/** The rater's public name for one rating: @username only when the donor's display choice for that cause shows it and
 *  the cached username belongs to the wallet that rated; null (Anonymous) otherwise. */
function raterName(input: RaterInput): (item: Rating) => string | null {
  const choices = donorChoices(input.donations, input.displays);
  const names = new Map<string, { wallet: string; username: string }>();
  for (const row of Array.isArray(input.wallets) ? input.wallets : []) {
    if (record(row) && typeof row.user_id === "string" && typeof row.public_key === "string" && WALLET.test(row.public_key)
      && typeof row.username === "string" && USERNAME.test(row.username))
      names.set(row.user_id, { wallet: row.public_key, username: row.username });
  }
  return item => {
    const name = choices.get(`${item.owner}|${item.wallet}|${item.campaignId}`) === true ? names.get(item.owner) : undefined;
    return name && name.wallet === item.wallet ? `@${name.username}` : null;
  };
}

/** A stored comment row that belongs to this confirmed rating (same rater account, wallet, cause and stage), not
 *  hidden, with text that still passes the rules; null otherwise. */
function commentOf(row: unknown, item: Rating | undefined): { id: string; text: string; createdAt: string } | null {
  if (!item || !record(row) || typeof row.review_id !== "string" || !UUID.test(row.review_id) || row.transaction_hash !== item.hash
    || row.hidden_at !== null && row.hidden_at !== undefined || row.owner_id !== item.owner || row.rater_wallet !== item.wallet
    || row.campaign_id !== item.campaignId || row.stage_index !== item.stage) return null;
  const text = causeV2ReviewText(row.body);
  return causeV2ReviewProblem(text) ? null : { id: row.review_id, text, createdAt: isoTime(row.created_at) ?? item.at };
}

/** Newest first by the real time; an Anonymous row then keeps only its day. */
function publicOrder<T extends { createdAt: string; by: string | null }>(rows: T[]): T[] {
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(row => row.by === null ? { ...row, createdAt: `${row.createdAt.slice(0, 10)}T00:00:00.000Z` } : row);
}

/** The public review rows of one or more causes, newest first. Rows that do not check out are dropped. */
export function causeV2ReviewRows(input: RaterInput): CauseV2Review[] {
  const ratings = ratingsByHash(input.ratings, new Set(input.campaignIds));
  const nameOf = raterName(input);
  const seen = new Set<string>();
  const rows: CauseV2Review[] = [];
  for (const row of Array.isArray(input.reviews) ? input.reviews : []) {
    const item = record(row) && typeof row.transaction_hash === "string" ? ratings.get(row.transaction_hash) : undefined;
    const comment = commentOf(row, item);
    if (!item || !comment) continue;
    const once = `${item.campaignId}|${item.stage}|${item.wallet}`;
    if (seen.has(once) || seen.has(comment.id)) continue;
    seen.add(once);
    seen.add(comment.id);
    rows.push({ id: comment.id, campaignId: item.campaignId, stars: item.stars, stage: item.stage + 1, text: comment.text,
      createdAt: comment.createdAt, by: nameOf(item) });
  }
  return publicOrder(rows);
}

/** One confirmed rating on the organizer profile: its stars, the comment written on it ("" when there is none or it was
 *  hidden), and the rater named by the same rule as a comment. */
export type CauseV2Rating = Omit<CauseV2Review, "text"> & {
  text: string;
  /** The named rater's wallet, for their photo; null when Anonymous. Server side only: never sent to a page as is. */
  wallet: string | null;
};

/**
 * Every confirmed rating of these causes, newest rating first (owner request, 17 Dec 2026: the organizer profile shows
 * who rated, with the stars and the comment). The name follows the same rule as a comment, so a donor who gave to that
 * cause Anonymously stays Anonymous. A row's id is its comment's id, else the rating operation's own id, never the
 * transaction hash; a rating row without a valid operation id is dropped.
 */
export function causeV2RatingRows(input: RaterInput): CauseV2Rating[] {
  const ratings = ratingsByHash(input.ratings, new Set(input.campaignIds));
  const nameOf = raterName(input);
  const comments = new Map<string, { id: string; text: string }>();
  for (const row of Array.isArray(input.reviews) ? input.reviews : []) {
    const item = record(row) && typeof row.transaction_hash === "string" ? ratings.get(row.transaction_hash) : undefined;
    const comment = commentOf(row, item);
    if (item && comment && !comments.has(item.hash)) comments.set(item.hash, comment);
  }
  const seen = new Set<string>();
  const rows: CauseV2Rating[] = [];
  for (const item of ratings.values()) {
    const once = `${item.campaignId}|${item.stage}|${item.wallet}`;
    const comment = comments.get(item.hash);
    const id = comment?.id ?? item.op;
    if (!id || seen.has(once)) continue;
    seen.add(once);
    const by = nameOf(item);
    rows.push({ id, campaignId: item.campaignId, by, stars: item.stars, text: comment?.text ?? "", stage: item.stage + 1,
      createdAt: item.at, wallet: by ? item.wallet : null });
  }
  return publicOrder(rows);
}

/** A server read of reviews, checked once more on the client: anything unexpected falls back to the rating totals. */
export function parseCauseV2ReviewsRead(value: unknown): CauseV2ReviewsRead {
  if (!record(value) || value.ok !== true || !Array.isArray(value.reviews)) return CAUSE_V2_REVIEWS_UNAVAILABLE;
  const reviews = value.reviews.filter((row): row is CauseV2Review => record(row) && typeof row.id === "string" && UUID.test(row.id)
    && typeof row.campaignId === "string" && (row.by === null || typeof row.by === "string" && /^@[a-z0-9_]{3,32}$/.test(row.by))
    && Number.isInteger(row.stars) && Number(row.stars) >= 1 && Number(row.stars) <= 5
    && typeof row.text === "string" && row.text.length > 0 && row.text.length <= CAUSE_V2_REVIEW_MAX
    && Number.isInteger(row.stage) && Number(row.stage) >= 1 && Number(row.stage) <= 6 && isoTime(row.createdAt) !== null);
  return { ok: true, reviews };
}

/** The signed-in rater's own rating on a cause that can still take a comment (lib/server/causeV2Reviews.ts). */
export type CauseV2ReviewOpening = { ok: true; opening: { transactionHash: string; stage: number; expiresAt: string } | null } | { ok: false };

/** Save outcomes after which trying again cannot help: the sheet says so and stops offering a retry. */
export const CAUSE_V2_REVIEW_FINAL = ["not_rater", "expired", "exists", "guest"] as const;
export function causeV2ReviewFinal(code: string): boolean {
  return (CAUSE_V2_REVIEW_FINAL as readonly string[]).includes(code);
}
