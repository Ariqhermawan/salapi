import {
  homeCausePickLists, openHomeCauses, type HomeCause, type HomeCauseCatalog, type HomePublicDonation,
  type HomeRecentDonations,
} from "./home-campaigns.ts";

/**
 * The guest welcome (Welcome A v2, Ariq 18 Dec 2026; docs/product/plan-v42.md): shown to a guest at Home's door (`/` and
 * `/app`), before Home, until they choose Continue as guest. A first-party cookie marks that choice, read by the root
 * layout before the first paint, so a guest who already chose never gets a flash of it and Home never moves.
 */
export const WELCOME_COOKIE = "salapi_welcome";
/** One year, as the handoff asks. */
export const WELCOME_MAX_AGE = 60 * 60 * 24 * 365;
/** How long a live gift's toast stays (the mockup's 2.8 s). */
export const WELCOME_TOAST_MS = 2800;

/** Home's door, where the welcome may show: a page load there, or a guest tapping Home from any other screen. A direct
 *  link (a cause, an organizer, the Vault, /signin, /r/CODE) never shows it, and never marks it seen. */
export function isWelcomeEntry(pathname: string | null | undefined): boolean {
  return pathname === "/" || pathname === "/app";
}

/**
 * Whether this request may open on the welcome: a guest (no Supabase auth cookie) who has not seen it, in the landing's
 * "Try the App" frame too (Ariq, 25 Dec 2026: nobody sees Home before Sign in or Continue as guest). `enabled` is false
 * where no sign-in exists at all (a build without Supabase, CI's E2E server), unless a harness spec asks.
 */
export function welcomeDue({ seen, signedIn, enabled }: { seen: string | undefined; signedIn: boolean; enabled: boolean }): boolean {
  return enabled && seen !== "1" && !signedIn;
}

/** The cookie that marks the welcome seen, for `document.cookie`. */
export function welcomeSeenCookie(secure: boolean): string {
  return `${WELCOME_COOKIE}=1; Path=/; Max-Age=${WELCOME_MAX_AGE}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Forgets Continue as guest once somebody signs in, so signing out leads to the welcome again and not to Home. */
export const WELCOME_FORGET_COOKIE = `${WELCOME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;

/** The most causes the welcome tells (Welcome B, Ariq 20 Dec 2026). */
export const WELCOME_CAUSES = 5;

/**
 * The causes the welcome tells as a story (Welcome B, Ariq 20 Dec 2026): Home's Trending causes first, in Trending's
 * order, then the other open causes in the Causes list's order (newest first, as Home's catalog reads them), up to
 * WELCOME_CAUSES in all. So one Trending cause never loops on itself, and Up next shows on its last photo. Open causes
 * only, as Home shows; when Trending already fills the story nothing is added.
 */
export function welcomeCauses(catalog: HomeCauseCatalog): HomeCause[] {
  const open = openHomeCauses(catalog);
  const trending = homeCausePickLists(open, catalog.now).trending;
  const told = new Set(trending.map(cause => cause.id));
  return [...trending, ...open.filter(cause => !told.has(cause.id))].slice(0, WELCOME_CAUSES);
}

export type WelcomeGift = { donation: HomePublicDonation; cause: HomeCause };

/** A gift's id is only unique within its cause (each cause counts its own donations), so the welcome keys it by both. */
export function welcomeGiftKey(causeId: string, donationId: string): string {
  return `${causeId}:${donationId}`;
}

/**
 * Gifts in a fresh read of the causes' recent donations that the welcome has not seen, oldest first (the order they
 * toast in). Only confirmed Testnet gifts come from that read; nothing is made up, so with no gift nothing moves.
 */
export function freshWelcomeGifts(seen: ReadonlySet<string>, found: HomeRecentDonations, causes: readonly HomeCause[]): WelcomeGift[] {
  const gifts: WelcomeGift[] = [];
  for (const cause of causes) {
    for (const donation of found.get(cause.id) ?? []) if (!seen.has(welcomeGiftKey(cause.id, donation.id))) gifts.push({ donation, cause });
  }
  return gifts.sort((a, b) => Number(a.donation.createdAt) - Number(b.donation.createdAt));
}

/** Every gift in a read, keyed as welcomeGiftKey, so the first read only seeds what is already there (no toast for an
 *  old gift). */
export function welcomeGiftIds(found: HomeRecentDonations): Set<string> {
  return new Set([...found].flatMap(([causeId, donations]) => donations.map(donation => welcomeGiftKey(causeId, donation.id))));
}

/** The guest's amount chips (handoff §7), in dollars. */
export const WELCOME_AMOUNTS = [2, 5, 10, 20] as const;
