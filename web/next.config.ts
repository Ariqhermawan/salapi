import type { NextConfig } from "next";

// Public flags are baked into the client bundle. A local-review build must not
// become the live app, while localhost production-mode audits and explicitly
// labelled Vercel Preview demos remain supported.
if (
  process.env.VERCEL_ENV === "production" &&
  process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1"
) {
  throw new Error(
    "Local preview is not allowed in Vercel production. Rebuild with NEXT_PUBLIC_LOCAL_PREVIEW unset or 0."
  );
}

// The Salapi APP's Content-Security-Policy is set per-request in `proxy.ts`, so
// script-src can use a fresh nonce instead of 'unsafe-inline'. This file keeps
// two things:
//   1. the non-CSP security headers, applied to every route, and
//   2. a static CSP for the /landing marketing page and production root.
//
// /landing is a static file in public/ with a separate policy. Next cannot
// stamp a per-request nonce into that file. App documents use the stricter
// nonce policy in proxy.ts, including the dynamically rendered /offline page.
// The matcher excludes /landing; this does not exempt app or auth routes.
const landingCsp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "frame-src 'self'",
  "form-action 'self'",
  "script-src 'self' 'unsafe-inline'",
  // fonts.googleapis.com + fonts.gstatic.com allow Geist via Google Fonts on the
  // /landing marketing page (static). The app itself uses self-hosted next/font.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.stellar.org https://stellar.expert",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  // The app is framed only by its same-origin landing page; external framing
  // remains blocked by CSP.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

// Cause photos in the configured Supabase project's public Storage go through Next's image optimizer (resized WebP
// instead of the ~1500 px upload). Only that origin and path; lib/ui/optimized-media.ts decides the same way.
function publicMediaPattern(): NonNullable<NonNullable<NextConfig["images"]>["remotePatterns"]> {
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (url.protocol !== "https:" || url.username || url.password) return [];
    return [{ protocol: "https", hostname: url.hostname, port: url.port, pathname: "/storage/v1/object/public/**", search: "" }];
  } catch { return []; }
}

/** Pictures of our own: kept on the device for a day, then shown once more while a newer copy is fetched. */
const KEPT_PICTURE = [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }];

const nextConfig: NextConfig = {
  images: { remotePatterns: publicMediaPattern() },
  // CI's browser parts each build the same commit whose types "web type-check" checks (.github/workflows/ci.yml). A build
  // on Vercel always checks them itself, whatever this says.
  typescript: { ignoreBuildErrors: process.env.SALAPI_BUILD_SKIPS_TYPES === "1" && !process.env.VERCEL_ENV },
  experimental: {
    // Restored Turbopack build artifacts shipped stale CSS in production.
    turbopackFileSystemCacheForBuild: false,
  },
  devIndicators: false,
  async rewrites() {
    const beforeFiles = [
      ...(process.env.VERCEL_ENV === "production"
        ? [{ source: "/", destination: "/landing/index.html" }]
        : []),
      { source: "/landing", destination: "/landing/index.html" },
    ];
    return { beforeFiles, afterFiles: [], fallback: [] };
  },
  async headers() {
    return [
      // Non-CSP security headers on every route (incl. static assets + /landing).
      { source: "/:path*", headers: securityHeaders },
      // The static landing page keeps its own inline-script CSP. The app's CSP
      // (including /offline) is owned by proxy.ts, so it is NOT set here.
      {
        source: "/landing",
        headers: [{ key: "Content-Security-Policy", value: landingCsp }],
      },
      {
        source: "/landing/:path*",
        headers: [{ key: "Content-Security-Policy", value: landingCsp }],
      },
      // The landing's drawings and typeface stay on the device for a day, then show once more while a newer copy is
      // fetched; without this every visit asked the server about each of them again. A redrawn picture gets a new name to
      // be seen at once. The page, its scripts and its styles are still asked for each time: they must match each other.
      {
        source: "/landing/:folder(comic|assets)/:file*",
        headers: KEPT_PICTURE,
      },
      // The app's own drawings and logos the same: without it a phone asked about each of them again on every tab change,
      // and category signs were missing for a moment. Here too a redrawn picture gets a new name to be seen at once.
      {
        source: "/:folder(prototype-[a-z-]+|illustrations|disasters|home-money|you-doodles|activity-art|aid-groups|flags|brands|news-outlets)/:file+",
        headers: KEPT_PICTURE,
      },
      { source: "/:file(salapi-mark-prototype\\.svg|stellar\\.png|stellar-white\\.png)", headers: KEPT_PICTURE },
      ...(process.env.VERCEL_ENV === "production"
        ? [{ source: "/", headers: [{ key: "Content-Security-Policy", value: landingCsp }] }]
        : []),
    ];
  },
};

export default nextConfig;
