// Passkey wallets (Turnkey) live on their own origin, wallet.salapi.app (docs/noncustodial-wallet/DESIGN.md §6.3): the
// passkey's relying party is that host, so no script on salapi.app can ask the passkey to sign. The wallet origin only
// serves its two pages (set up, approve) and their files; everything else there is 404, and those pages are 404 on
// every other host. Its pages talk to salapi.app's /api/passkey-wallet/* with the salapi.app session (same site).

import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, localeFromAcceptLanguage } from "./i18n/config.ts";
import { THEME_KEY } from "./ui/theme.ts";

export type PasskeyWalletHostRoute = "setup" | "sign" | "pass" | "not-found";

/** The two origins. Production defaults; a local or E2E run sets both (for example http://wallet.localhost:3000). */
export function passkeyWalletOrigins(env: Record<string, string | undefined> = {
  NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN: process.env.NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN,
  NEXT_PUBLIC_PASSKEY_APP_ORIGIN: process.env.NEXT_PUBLIC_PASSKEY_APP_ORIGIN,
}): { wallet: string; app: string } {
  const origin = (value: string | undefined, fallback: string) => {
    try { return value ? new URL(value).origin : fallback; } catch { return fallback; }
  };
  return { wallet: origin(env.NEXT_PUBLIC_PASSKEY_WALLET_ORIGIN, "https://wallet.salapi.app"),
    app: origin(env.NEXT_PUBLIC_PASSKEY_APP_ORIGIN, "https://salapi.app") };
}

/** Passkey wallets exist only where Turnkey is configured: without its organization, no wallet can have moved, so the
 *  app makes no custody read at all (the default for every deployment until the owner sets it). */
export function passkeyWalletsConfigured(organizationId = process.env.NEXT_PUBLIC_TURNKEY_ORGANIZATION_ID): boolean {
  return typeof organizationId === "string" && organizationId.trim().length > 0;
}

/** What a passkey wallet hears where Salapi would have to sign for it, and where its own signature is still missing.
 *  Translated in lib/i18n/sponsor-refusals.ts, whose keys these are. */
export const PASSKEY_WALLET_ONLY = "This isn't available for passkey wallets yet. Nothing was sent or changed.";
/** A wallet whose key is not its only signer cannot run a Cause v5 cause, whose withdrawals Salapi signs with that key
 *  alone. Create tells it (translated in lib/i18n/cause-organizer.ts), and trying again changes nothing. */
export const OWN_KEY_ONLY = "This wallet signs with a passkey or another key, so it can't run a cause yet.";
export const PASSKEY_SIGNATURE_NEEDED = "Approve this with your passkey first. No transaction was submitted.";
export type PasskeyRefusalCode = "passkey_wallet" | "passkey_signature_needed";
export const passkeyRefusal = (code: PasskeyRefusalCode) =>
  Object.assign(new Error(code === "passkey_wallet" ? PASSKEY_WALLET_ONLY : PASSKEY_SIGNATURE_NEEDED), { code });
/** For an action that answers every other failure with one general sentence: this one is told as it is. */
export function isPasskeyRefusal(error: unknown): error is Error & { code: PasskeyRefusalCode } {
  return error instanceof Error && (error.message === PASSKEY_WALLET_ONLY || error.message === PASSKEY_SIGNATURE_NEEDED);
}

export function isPasskeyWalletHost(hostname: string, walletOrigin = passkeyWalletOrigins().wallet): boolean {
  const host = hostname.toLowerCase();
  try { return host === new URL(walletOrigin).hostname; } catch { return false; }
}

// What the wallet host serves besides its pages: Vercel's own scripts and the pictures its pages use. Exact names only.
const WALLET_HOST_ALLOWED = /^\/(?:_vercel\/[^?#]+|landing\/assets\/[a-z0-9-]+\.woff2|illustrations\/page-pattern-(?:light|dark)\.webp|salapi-mark-prototype\.svg|icon-(?:192|512)\.png|icon\.svg|favicon\.ico|apple-icon\.png)$/;

export function passkeyWalletHostRoute(hostname: string, pathname: string, walletOrigin?: string): PasskeyWalletHostRoute {
  if (pathname === "/passkey-wallet" || pathname.startsWith("/passkey-wallet/")) return "not-found";
  if (!isPasskeyWalletHost(hostname, walletOrigin)) return "pass";
  if (pathname === "/") return "setup";
  if (pathname === "/sign") return "sign";
  return WALLET_HOST_ALLOWED.test(pathname) ? "pass" : "not-found";
}

/** The wallet origin has none of salapi.app's cookies, so a link to it names the language and look of the screen it is on:
 *  "/sign?lang=id&theme=dark". */
export function passkeyWalletUrl(path: "/" | "/sign", look: { lang?: string; theme?: string }): string {
  return `${passkeyWalletOrigins().wallet}${path}?${new URLSearchParams({ lang: look.lang ?? "", theme: look.theme ?? "" })}`;
}

/** The cookies the wallet origin's pages are drawn from: what the link named, else the browser's language and Light. */
export function passkeyWalletLook(query: URLSearchParams, acceptLanguage: string | null): string {
  const lang = query.get("lang");
  const locale = isLocale(lang) ? lang : localeFromAcceptLanguage(acceptLanguage) ?? DEFAULT_LOCALE;
  return `${LOCALE_COOKIE}=${locale}; ${THEME_KEY}=${query.get("theme") === "dark" ? "dark" : "light"}`;
}

/** The message a new passkey key signs to prove it belongs to this Salapi account and wallet (DESIGN.md §4). Its prefix
 *  keeps it from ever being a Stellar transaction hash; the server hashes it (sha256) and checks the signature. */
export function passkeyLinkMessage(input: { userId: string; walletAddress: string; nonce: string; expiresAt: string }): string {
  return ["salapi-wallet-link-v1", input.userId, input.walletAddress, input.nonce, input.expiresAt].join("\n");
}

/** Turnkey's signRawPayload gives an ed25519 signature as r and s in hex; Stellar wants the 64 bytes in base64. */
export function turnkeySignatureBase64(r: unknown, s: unknown): string | null {
  if (typeof r !== "string" || typeof s !== "string") return null;
  const half = (value: string) => value.replace(/^0x/i, "").padStart(64, "0");
  const hex = half(r) + half(s);
  if (!/^[0-9a-f]{128}$/i.test(hex)) return null;
  const bytes = new Uint8Array(64);
  for (let i = 0; i < 64; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
