// The admin panel lives on its own origin (admin.salapi.app) so a script bug
// anywhere in the main app can never read it: browsers block cross-origin
// reads, and Supabase session cookies are host-only, so admins sign in there
// separately. The panel's internal route (/admin) is reachable only through
// the proxy rewrite of the admin host's "/", never directly on any host.

export type AdminHostRoute = "admin" | "pass" | "not-found";

// What the admin host still serves: sign-in and its OAuth callback, the one
// API the shared layout fetches, Vercel's own scripts, and the exact static
// files sign-in uses. Exact names only: a generic "has a file extension" rule
// would let dynamic app routes such as /tx/a.b render on the admin origin.
// (/_next/static, /_next/image and a few icons never reach the proxy, but the
// picture /_next/image fetches does.)
const ADMIN_HOST_ALLOWED = /^\/(?:signin|auth\/callback|api\/(?:market-prices|admin\/receipts\/(?:export|summary)|admin\/cause-reports(?:\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?:\/evidence)?)?)|_vercel\/[^?#]+|icon-(?:192|512|1024|maskable-512)\.png|icon(?:-maskable)?\.svg|apple-icon\.png|favicon\.ico|stellar(?:-white)?\.png|admin-panel\.js|sw\.js|manifest\.webmanifest)$/;

// Sign in looks here as it does on the app (Ariq, 26 Dec 2026), so it needs what that look is made of: the mark, the
// font, the Stellar wordmark, the drawings, the causes' photos kept in public/, and the guest reads behind the welcome's
// causes (JSON, and a profile photo re-encoded as JPEG). None of these folders is an app route, none of the reads knows
// who asks. e2e/signin-admin.spec.ts fails on a new one this list does not have.
const ADMIN_SIGN_IN_ALLOWED = /^\/(?:salapi-mark-prototype\.svg|landing\/assets\/(?:outfit-latin\.woff2|stellar\.png)|illustrations\/[a-z-]+\.(?:png|webp)|prototype-(?:causes|ui)\/[a-z-]+\.(?:png|jpg)|disasters\/[a-z0-9-]+\/photo-\d+\.jpg|api\/public\/(?:account-photos|account-photo\/[A-Za-z0-9_]+|cause-organizers\/G[A-Z2-7]{55}|cause-campaign-v[1-5]\/(?:catalog|recent-donations)))$/;

/**
 * Hostname from the Host header (port dropped). Next's nextUrl.hostname can be
 * the server's own name rather than the requested host, so routing uses this.
 */
export function hostHeaderName(host: string | null): string {
  return (host ?? "").replace(/:\d+$/, "").toLowerCase();
}

export function isAdminHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "admin.salapi.app" || host === "admin.localhost";
}

export function adminHostRoute(hostname: string, pathname: string): AdminHostRoute {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "not-found";
  if (!isAdminHost(hostname)) return "pass";
  if (pathname === "/") return "admin";
  return ADMIN_HOST_ALLOWED.test(pathname) || ADMIN_SIGN_IN_ALLOWED.test(pathname) ? "pass" : "not-found";
}
