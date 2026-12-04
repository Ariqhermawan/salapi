import { federationDomain, stellarToml } from "@/lib/stellar-federation";

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app";
const headers = () => new Headers({
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept",
  "Cache-Control": "no-store",
});

export function GET() {
  const url = new URL(siteUrl());
  const domain = federationDomain(url.origin, process.env.STELLAR_FEDERATION_DOMAIN);
  const responseHeaders = headers();
  responseHeaders.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(stellarToml(domain, url.protocol), {
    headers: responseHeaders,
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: headers() });
}
