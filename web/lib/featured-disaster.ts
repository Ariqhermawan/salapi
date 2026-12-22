import { oncePerDisaster } from "./disaster-showcase.ts";
import { publicAccountPhotoUrl } from "./public-account-photo.ts";
/** One of the Disaster Vault's disasters as a public feed returns it (`/api/public/cause-campaign-v{2,3,4}/featured-disaster`). */
type FeedDisaster = {
  id: string;
  title: string;
  summary: string;
  story: string;
  location: string;
  coverSrc: string;
  media: Array<{ url: string; cover: boolean }>;
  goal: string;
  raised: string;
  createdAt: string;
  state: string;
  /** Unix seconds when funding closes; null from an answer that predates the field. */
  fundingDeadline: string | null;
  /** The organizer's registered @username (without the @), or null. */
  organizer: string | null;
  /** The organizer's public photo, only as `/api/public/account-photo/<handle or wallet>?v=…`; null: initials. */
  organizerPhoto: string | null;
  /** How many wallets have given to it; null from an answer that predates the field. */
  donors: number | null;
};
type FeedAnswer<T> = { ok: true; featured: T | null; disasters: T[] } | { ok: false; error: string };
/** A disaster with its cause's route id ("v3-6", "v4-6"): campaign numbers start again on each contract, so `id` alone
 *  does not name one. */
export type FeaturedDisaster = FeedDisaster & { routeId: string };
/** `featured` is the first of `disasters`: the ones that still take donations first, each group in catalog order. */
export type FeaturedDisasterResult = FeedAnswer<FeaturedDisaster>;

/** The cause contracts whose disasters a vault lists, by its `causeKey` (lib/vault-key.ts): every deployment whose 1%
 *  funds it. The USDC vault's are v3 and, since 20 Dec 2026, v4, where new causes are made. */
export const DISASTER_FEEDS = { v2: ["v2"], v3: ["v3", "v4"] } as const;

const DATE_LOCALES = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const;

/** "21 Dec": the day a cause's funding closes, or null from an answer without it. */
export function deadlineDay(disaster: FeedDisaster, locale: keyof typeof DATE_LOCALES) {
  return disaster.fundingDeadline
    ? new Date(Number(disaster.fundingDeadline) * 1000).toLocaleDateString(DATE_LOCALES[locale], { day: "numeric", month: "short" })
    : null;
}

/** "21 Dec" while a cause still takes donations (an active Funding cause's deadline is ahead); otherwise null. */
export function closingDay(disaster: FeedDisaster, locale: keyof typeof DATE_LOCALES) {
  return takesDonations(disaster) ? deadlineDay(disaster, locale) : null;
}

/** Whether the cause still takes donations; its page offers no Donate in any other state. */
export function takesDonations(disaster: FeedDisaster) {
  return disaster.state === "Funding";
}

/** Where the cause stands, in one short line (lib/i18n/disaster-vault.ts words): "Closes 21 Dec", "Donations closed" or
 *  "Closed · refunds open". No date once closed: a cause also closes the moment it reaches its goal. */
export function disasterStatus(disaster: FeedDisaster, locale: keyof typeof DATE_LOCALES, copy: (phrase: string) => string): string | null {
  if (!takesDonations(disaster)) return copy(disaster.state === "Refundable" ? "Closed · refunds open" : "Donations closed");
  const closes = closingDay(disaster, locale);
  return closes ? copy("Closes {date}").replace("{date}", closes) : null;
}

export const FEATURED_DISASTER_UNAVAILABLE = "The verified disaster response feed is temporarily unavailable. Try again.";
/** The server's MAX_FEATURED_DISASTERS (lib/server/causeCampaignV2.ts). */
const MAX_DISASTERS = 20;
const ID = /^[1-9]\d{0,19}$/;
const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;
const HANDLE = /^[a-z0-9_]{3,32}$/;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** An https URL, or a path on this origin (the e2e harness and local fixtures serve their photos from /public). */
function publicUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    if (value.startsWith("/")) {
      const origin = "https://salapi.invalid";
      return !value.startsWith("//") && new URL(value, origin).origin === origin;
    }
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

/** The photo URL of the exact public route shape (any wallet or handle key), else null: a stray value shows initials. */
function organizerPhoto(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = /^\/api\/public\/account-photo\/([A-Za-z0-9_]{3,56})\?v=/.exec(value)?.[1];
  return key ? publicAccountPhotoUrl(value, key) : null;
}

/** One disaster in the shape the server projects from a verified on-chain cause, or null. */
function validDisaster(item: unknown): FeedDisaster | null {
  if (!record(item) || typeof item.id !== "string" || !ID.test(item.id) || !text(item.title, 200) || !item.title.trim()
    || !text(item.summary, 2000) || !text(item.story, 20_000) || !text(item.location, 60) || !publicUrl(item.coverSrc)
    || !Array.isArray(item.media) || item.media.length === 0 || item.media.length > 20
    || !item.media.every(photo => record(photo) && publicUrl(photo.url) && typeof photo.cover === "boolean")
    || typeof item.goal !== "string" || !AMOUNT.test(item.goal) || typeof item.raised !== "string" || !AMOUNT.test(item.raised)
    || typeof item.createdAt !== "string" || !AMOUNT.test(item.createdAt) || !text(item.state, 40)
    || !(item.fundingDeadline === undefined || item.fundingDeadline === null || (typeof item.fundingDeadline === "string" && AMOUNT.test(item.fundingDeadline)))
    || !(item.organizer === undefined || item.organizer === null || (typeof item.organizer === "string" && HANDLE.test(item.organizer)))
    || !(item.donors === undefined || item.donors === null || (Number.isSafeInteger(item.donors) && (item.donors as number) >= 0))) return null;
  return {
    id: item.id, title: item.title, summary: item.summary, story: item.story, location: item.location, coverSrc: item.coverSrc,
    media: item.media.map(photo => ({ url: (photo as { url: string }).url, cover: (photo as { cover: boolean }).cover })),
    goal: item.goal, raised: item.raised, createdAt: item.createdAt, state: item.state,
    fundingDeadline: typeof item.fundingDeadline === "string" ? item.fundingDeadline : null,
    organizer: typeof item.organizer === "string" ? item.organizer : null,
    organizerPhoto: organizerPhoto(item.organizerPhoto),
    donors: typeof item.donors === "number" ? item.donors : null,
  };
}

/** Accepts only the shape the server projects from verified on-chain causes; anything else reads as unavailable. An
 *  answer without `disasters` (an edge copy from before the list) reads as its one featured disaster. */
export function validFeaturedDisaster(value: unknown): FeedAnswer<FeedDisaster> {
  const unavailable = { ok: false as const, error: FEATURED_DISASTER_UNAVAILABLE };
  if (!record(value)) return unavailable;
  if (value.ok === false) return typeof value.error === "string" && value.error.length <= 300 ? { ok: false, error: value.error } : unavailable;
  if (value.ok !== true) return unavailable;
  const featured = value.featured === null ? null : validDisaster(value.featured);
  if (value.featured !== null && !featured) return unavailable;
  if (value.disasters === undefined) return { ok: true, featured, disasters: featured ? [featured] : [] };
  if (!Array.isArray(value.disasters) || value.disasters.length > MAX_DISASTERS) return unavailable;
  const disasters = value.disasters.map(validDisaster);
  if (!disasters.every((item): item is FeedDisaster => item !== null) || (disasters[0]?.id ?? null) !== (featured?.id ?? null)) return unavailable;
  return { ok: true, featured, disasters };
}

/** One vault's list from its feeds' answers: open disasters first, and a disaster that has two causes once. A feed that failed drops only its own disasters; the
 *  list is unavailable only when nothing was read and a feed failed. */
export function joinDisasterFeeds(answers: ReadonlyArray<{ key: string; answer: FeedAnswer<FeedDisaster> }>): FeaturedDisasterResult {
  const read = oncePerDisaster(answers.flatMap(({ key, answer }) => answer.ok ? answer.disasters.map(item => ({ ...item, routeId: `${key}-${item.id}` })) : []));
  const failed = answers.flatMap(({ answer }) => answer.ok ? [] : [answer]);
  if (!read.length && failed.length) return failed[0];
  const disasters = [...read.filter(takesDonations), ...read.filter(item => !takesDonations(item))];
  return { ok: true, featured: disasters[0] ?? null, disasters };
}

// The last good answer per cause deployment, for this page's life: a soft navigation back to the vault draws its news at
// once (public data, read again on every open), and its loading frame knows how many news cards to hold a place for.
const lastAnswer = new Map<string, Extract<FeaturedDisasterResult, { ok: true }>>();
export function lastFeaturedDisaster(causeKey: "v2" | "v3"): Extract<FeaturedDisasterResult, { ok: true }> | null {
  return lastAnswer.get(causeKey) ?? null;
}

/**
 * Public GETs, so the feed loads beside the pool's Server Action instead of queueing behind it. [C19] `causeKey` is the
 * vault's own cause line: the XLM vault features Cause v2 (`v2`, the default), the USDC vault every USDC cause
 * contract (`v3`: DISASTER_FEEDS), read side by side.
 */
export async function readFeaturedDisaster(causeKey: "v2" | "v3" = "v2", signal?: AbortSignal): Promise<FeaturedDisasterResult> {
  const result = joinDisasterFeeds(await Promise.all(DISASTER_FEEDS[causeKey].map(async key => ({ key, answer: await readFeed(key, signal) }))));
  if (result.ok) lastAnswer.set(causeKey, result);
  return result;
}

async function readFeed(causeKey: "v2" | "v3" | "v4", signal?: AbortSignal): Promise<FeedAnswer<FeedDisaster>> {
  try {
    const response = await fetch(`/api/public/cause-campaign-${causeKey}/featured-disaster`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", headers: { Accept: "application/json" },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    });
    if (!response.ok && response.status !== 503) return { ok: false, error: FEATURED_DISASTER_UNAVAILABLE };
    return validFeaturedDisaster(await response.json());
  } catch {
    return { ok: false, error: FEATURED_DISASTER_UNAVAILABLE };
  }
}
