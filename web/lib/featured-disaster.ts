/** The Disaster Vault's running disaster as the public feed returns it (`/api/public/cause-campaign-v{2,3}/featured-disaster`). */
export type FeaturedDisaster = {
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
};
export type FeaturedDisasterResult = { ok: true; featured: FeaturedDisaster | null } | { ok: false; error: string };

export const FEATURED_DISASTER_UNAVAILABLE = "The verified disaster response feed is temporarily unavailable. Try again.";
const ID = /^[1-9]\d{0,19}$/;
const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;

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

/** Accepts only the shape the server projects from a verified on-chain cause; anything else reads as unavailable. */
export function validFeaturedDisaster(value: unknown): FeaturedDisasterResult {
  const unavailable = { ok: false as const, error: FEATURED_DISASTER_UNAVAILABLE };
  if (!record(value)) return unavailable;
  if (value.ok === false) return typeof value.error === "string" && value.error.length <= 300 ? { ok: false, error: value.error } : unavailable;
  if (value.ok !== true) return unavailable;
  if (value.featured === null) return { ok: true, featured: null };
  const item = value.featured;
  if (!record(item) || typeof item.id !== "string" || !ID.test(item.id) || !text(item.title, 200) || !item.title.trim()
    || !text(item.summary, 2000) || !text(item.story, 20_000) || !text(item.location, 60) || !publicUrl(item.coverSrc)
    || !Array.isArray(item.media) || item.media.length === 0 || item.media.length > 20
    || !item.media.every(photo => record(photo) && publicUrl(photo.url) && typeof photo.cover === "boolean")
    || typeof item.goal !== "string" || !AMOUNT.test(item.goal) || typeof item.raised !== "string" || !AMOUNT.test(item.raised)
    || typeof item.createdAt !== "string" || !AMOUNT.test(item.createdAt) || !text(item.state, 40)) return unavailable;
  return { ok: true, featured: {
    id: item.id, title: item.title, summary: item.summary, story: item.story, location: item.location, coverSrc: item.coverSrc,
    media: item.media.map(photo => ({ url: (photo as { url: string }).url, cover: (photo as { cover: boolean }).cover })),
    goal: item.goal, raised: item.raised, createdAt: item.createdAt, state: item.state,
  } };
}

/**
 * One public GET, so the feed loads beside the pool's Server Action instead of queueing behind it. [C19] `causeKey` is
 * the cause deployment whose fees fund the vault on screen: the XLM vault features Cause v2 (`v2`, the default), the
 * USDC vault features the USDC deployment (`v3`).
 */
export async function readFeaturedDisaster(causeKey: "v2" | "v3" = "v2", signal?: AbortSignal): Promise<FeaturedDisasterResult> {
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
