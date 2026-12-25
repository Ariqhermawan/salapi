/**
 * Public account photos (owner decision, 4 Dec 2026): a Salapi account's photo is always shown wherever that person
 * appears to others, including public pages a guest can open (organizer profile, cause cards, the cause organizer row,
 * Home's peek, and a donor shown by @username in the LIVE strip or a cause's Activity), and in receipts, Send and
 * Arisan. The photo is the account's custom photo, else its Google photo, else initials. There is no setting that hides
 * it. An Anonymous donor never gets a photo.
 *
 * Other people never get a storage path, a signed Storage URL, an email or a user id: the photo is served by Salapi's
 * own route, `/api/public/account-photo/<wallet or @username>?v=<version>`, as a re-encoded 256 px JPEG
 * (128 px with `&s=128`, for small circles). `v` is an opaque digest of the photo (lib/server/accountPhotoVersion.ts)
 * that changes when the photo changes, cannot be guessed and reveals nothing about the stored file. The route serves only the current `v`, so a URL is something the
 * server hands out where the person is shown, never something anyone can build from a wallet. A donor reached through
 * the LIVE strip is addressed by @username, never by wallet, so the strip still carries no wallet address. Shared by
 * the server and the browser; network free.
 */

export const PUBLIC_ACCOUNT_PHOTO_ROUTE = "/api/public/account-photo";
/** Wallets one `/api/public/account-photos?wallets=` request may ask about. */
export const PUBLIC_ACCOUNT_PHOTO_BATCH = 24;

const WALLET = /^G[A-Z2-7]{55}$/;
const HANDLE = /^[a-z0-9_]{3,32}$/;
const VERSION = /^[A-Za-z0-9_-]{16}$/;

/** A `v` of the exact public shape (16 URL-safe characters). */
export function publicAccountPhotoVersion(value: unknown): value is string {
  return typeof value === "string" && VERSION.test(value);
}

export function publicAccountPhotoWallet(value: unknown): value is string {
  return typeof value === "string" && WALLET.test(value);
}

/** A route key: a Stellar wallet (G…) or a registered @username (lowercase, never a wallet). */
export function publicAccountPhotoKey(value: unknown): value is string {
  return typeof value === "string" && (WALLET.test(value) || HANDLE.test(value));
}

export function publicAccountPhotoPath(key: string, version: string): string {
  if (!publicAccountPhotoKey(key) || !VERSION.test(version)) throw new Error("Invalid public account photo.");
  return `${PUBLIC_ACCOUNT_PHOTO_ROUTE}/${key}?v=${version}`;
}

/** The address to draw a photo from in a circle of `size` px: a public photo's 128 px copy (`&s=128`) up to 48 px, where
 *  the 256 px one is four times what the screen shows. Any other address is given back as it is. */
export function accountPhotoSrc(url: string, size: number): string {
  return size <= 48 && url.startsWith(`${PUBLIC_ACCOUNT_PHOTO_ROUTE}/`) && /^[^?]+\?v=[A-Za-z0-9_-]{16}$/.test(url) ? `${url}&s=128` : url;
}

/** The exact URL the server gives for `key`, or null: anything else a response carries is never shown. */
export function publicAccountPhotoUrl(value: unknown, key: string): string | null {
  if (typeof value !== "string" || !publicAccountPhotoKey(key)) return null;
  const prefix = `${PUBLIC_ACCOUNT_PHOTO_ROUTE}/${key}?v=`;
  return value.startsWith(prefix) && VERSION.test(value.slice(prefix.length)) ? value : null;
}

/** `?wallets=G…,G…`: one to 24 distinct wallets. Anything else is refused (null). */
export function parsePublicAccountPhotoWallets(value: string | null): string[] | null {
  if (value === null || value.length > PUBLIC_ACCOUNT_PHOTO_BATCH * 57) return null;
  const wallets = value.split(",");
  return wallets.length >= 1 && wallets.length <= PUBLIC_ACCOUNT_PHOTO_BATCH && new Set(wallets).size === wallets.length
    && wallets.every(wallet => WALLET.test(wallet)) ? wallets : null;
}

/** Reads a batch response strictly: only the wallets asked about, only URLs of the exact public shape. */
export function parsePublicAccountPhotos(result: unknown, wallets: readonly string[]): Map<string, string> {
  const photos = new Map<string, string>();
  if (!result || typeof result !== "object" || Array.isArray(result) || (result as { ok?: unknown }).ok !== true) return photos;
  const body = (result as { photos?: unknown }).photos;
  if (!body || typeof body !== "object" || Array.isArray(body)) return photos;
  for (const wallet of wallets) {
    if (!Object.hasOwn(body, wallet)) continue;
    const url = publicAccountPhotoUrl((body as Record<string, unknown>)[wallet], wallet);
    if (url) photos.set(wallet, url);
  }
  return photos;
}
