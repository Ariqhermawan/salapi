import { causeV2ReviewProblem, causeV2ReviewText, donorChoices } from "./cause-v2-reviews.ts";
import { publicAccountPhotoUrl } from "./public-account-photo.ts";

/**
 * Donor comments on a cause (table `cause_donor_comments`, 20261217100000; owner request 17 Dec 2026). Only a donor
 * comments: one plain-text comment per confirmed donation to that cause, never edited. Everyone reads them. Pure and
 * network free, so the composer and the server check a comment with the same rules (the review comment rules of
 * lib/cause-v2-reviews.ts: 1-280 characters, no links, no HTML, nothing invisible), and the public rows are projected
 * with rules tested on their own:
 * - a public row is a stored comment that is neither removed by its author nor hidden by an admin, whose donation is a
 *   confirmed `donate` of this cause by the same account and wallet;
 * - the name follows the donor's display choice for that cause, exactly as reviews do (Privacy): @username (with their
 *   public photo) only when every confirmed donation of that account and wallet to the cause shows it and the cached
 *   username belongs to that wallet; otherwise Anonymous, with no name and no photo;
 * - a row's id is the comment's own opaque id; it also carries its donation's hash (Ariq, 17 Dec 2026, option C), because
 *   Donor activity shows each comment under that donation, whose hash, amount and name or Anonymous it already shows.
 *   No wallet or user id is ever in a row.
 */

export const CAUSE_DONOR_COMMENT_MAX = 280;
export const CAUSE_DONOR_COMMENTS_PAGE = 20;
/** Rate limit per account (stored comments, removed ones included): 3 in 10 minutes, 20 in 24 hours. */
export const CAUSE_DONOR_COMMENT_BURST = { count: 3, ms: 10 * 60 * 1000 } as const;
export const CAUSE_DONOR_COMMENT_DAILY = { count: 20, ms: 24 * 60 * 60 * 1000 } as const;

export type CauseDonorComment = {
  /** The comment's opaque id (cause_donor_comments.comment_id). */
  id: string;
  /** The donation it was written on: Donor activity shows the comment under that donation's row, whose hash is public there. */
  transactionHash: string;
  /** "@username", or null for Anonymous. */
  by: string | null;
  /** The named donor's public photo, or null (initials). Always null for Anonymous. */
  photoUrl: string | null;
  text: string;
  createdAt: string;
};
export type CauseDonorCommentsRead = { ok: true; comments: CauseDonorComment[]; more: boolean } | { ok: false };

/** Who the viewer is to this cause's comments: `open` may post (a confirmed donation of at least 1 USDC still without a
 *  comment); `small` gave only smaller donations (Ariq, 17 Dec 2026: "Minimal 1 USDC"). */
export type CauseDonorCommentStatus = "guest" | "not_donor" | "organizer" | "small" | "used" | "open";
/** `free`: on the cause page, the viewer's own donations that can still take a comment (their rows offer Add a comment). */
export type CauseDonorCommentState = { ok: true; status: CauseDonorCommentStatus; own: string[]; free?: string[] } | { ok: false };

export type CauseDonorCommentSaveCode = "invalid" | "guest" | "not_donor" | "organizer" | "small" | "used" | "limited" | "unavailable";
export type CauseDonorCommentSave = { ok: true; id: string } | { ok: false; code: CauseDonorCommentSaveCode; error: string };

/** English messages (the key of the cause page dictionary, lib/i18n/cause-v42.ts). */
export const CAUSE_DONOR_COMMENT_ERRORS: Record<CauseDonorCommentSaveCode | "empty" | "long" | "link" | "markup", string> = {
  empty: "Comments need visible text.",
  long: `Comments can be up to ${CAUSE_DONOR_COMMENT_MAX} characters.`,
  link: "Comments can't include links.",
  markup: "Comments can't include HTML.",
  invalid: "Comments need visible text.",
  guest: "Sign in with the account that donated to comment.",
  not_donor: "Only donors to this cause can comment.",
  organizer: "Organizers can't comment on their own cause.",
  small: "Comments are for donations of at least 1 USDC.",
  used: "You've commented on each of your donations to this cause.",
  limited: "You're commenting too fast. Try again in a few minutes.",
  unavailable: "Your comment could not be saved right now. Try again.",
};

/** The comment as it is stored, or why it cannot be: the review comment rules, unchanged. */
export function causeDonorCommentCheck(value: unknown): { text: string } | { problem: "empty" | "long" | "link" | "markup" } {
  const text = causeV2ReviewText(value);
  const problem = causeV2ReviewProblem(text);
  return problem ? { problem } : { text };
}

const HASH = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALLET = /^G[A-Z2-7]{55}$/;
const USERNAME = /^[a-z0-9_]{3,32}$/;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

/** "owner|wallet" of every confirmed donation of this cause, by its transaction hash. */
function confirmedDonations(donations: unknown, campaignId: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const row of Array.isArray(donations) ? donations : []) {
    if (record(row) && row.action === "donate" && row.status === "confirmed" && row.campaign_id === campaignId
      && typeof row.transaction_hash === "string" && HASH.test(row.transaction_hash) && typeof row.owner_id === "string"
      && typeof row.wallet_address === "string" && WALLET.test(row.wallet_address))
      found.set(row.transaction_hash, `${row.owner_id}|${row.wallet_address}`);
  }
  return found;
}

/**
 * The public comment rows of one cause, newest first. Rows that do not check out are dropped. `photos` maps a shown
 * @username (without "@") to its public photo URL.
 */
export function causeDonorCommentRows(input: {
  campaignId: string; comments: unknown; donations?: unknown; displays?: unknown; wallets?: unknown; photos?: ReadonlyMap<string, string>;
}): CauseDonorComment[] {
  const given = confirmedDonations(input.donations, input.campaignId);
  const choices = donorChoices(input.donations, input.displays);
  const names = new Map<string, { wallet: string; username: string }>();
  for (const row of Array.isArray(input.wallets) ? input.wallets : []) {
    if (record(row) && typeof row.user_id === "string" && typeof row.public_key === "string" && WALLET.test(row.public_key)
      && typeof row.username === "string" && USERNAME.test(row.username))
      names.set(row.user_id, { wallet: row.public_key, username: row.username });
  }
  const seen = new Set<string>();
  const rows: CauseDonorComment[] = [];
  for (const row of Array.isArray(input.comments) ? input.comments : []) {
    if (!record(row) || typeof row.comment_id !== "string" || !UUID.test(row.comment_id) || seen.has(row.comment_id)
      || typeof row.transaction_hash !== "string" || typeof row.owner_id !== "string" || typeof row.donor_wallet !== "string"
      || row.campaign_id !== input.campaignId || (row.removed_at ?? null) !== null || (row.hidden_at ?? null) !== null) continue;
    if (given.get(row.transaction_hash) !== `${row.owner_id}|${row.donor_wallet}`) continue;
    const checked = causeDonorCommentCheck(row.body);
    const createdAt = isoTime(row.created_at);
    if (!("text" in checked) || !createdAt) continue;
    seen.add(row.comment_id);
    const name = choices.get(`${row.owner_id}|${row.donor_wallet}|${input.campaignId}`) === true ? names.get(row.owner_id) : undefined;
    const username = name && name.wallet === row.donor_wallet ? name.username : null;
    rows.push({ id: row.comment_id, by: username ? `@${username}` : null, photoUrl: username ? publicAccountPhotoUrl(input.photos?.get(username), username) : null,
      text: checked.text, createdAt, transactionHash: row.transaction_hash });
  }
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A server read of comments, checked once more on the client: anything unexpected reads as unavailable. */
export function parseCauseDonorCommentsRead(value: unknown): CauseDonorCommentsRead {
  if (!record(value) || value.ok !== true || !Array.isArray(value.comments)) return { ok: false };
  const comments = value.comments.filter((row): row is CauseDonorComment => record(row) && typeof row.id === "string" && UUID.test(row.id)
    && (row.by === null || typeof row.by === "string" && /^@[a-z0-9_]{3,32}$/.test(row.by))
    && (row.photoUrl === null || typeof row.by === "string" && publicAccountPhotoUrl(row.photoUrl, row.by.slice(1)) !== null)
    && typeof row.transactionHash === "string" && /^[a-f0-9]{64}$/.test(row.transactionHash)
    && typeof row.text === "string" && row.text.length > 0 && row.text.length <= CAUSE_DONOR_COMMENT_MAX && isoTime(row.createdAt) !== null);
  return { ok: true, comments, more: value.more === true };
}
