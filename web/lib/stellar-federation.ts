export const STELLAR_TOML_VERSION = "2.7.0";
export const TESTNET_NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const FEDERATION_USERNAME_PATTERN = /^[a-z0-9_]{3,32}$/;

const MAX_RESPONSE_AGE = "no-store";

export function federationDomain(siteUrl: string, configuredDomain?: string): string {
  const site = new URL(siteUrl);
  const host = configuredDomain?.trim() || site.host;
  if (!host || /[\s/@?#]/.test(host)) throw new Error("Invalid Stellar federation domain");
  const configured = new URL(`${site.protocol}//${host}`);
  if (configured.username || configured.password || configured.pathname !== "/" || configured.search || configured.hash) {
    throw new Error("Invalid Stellar federation domain");
  }
  return configured.host.toLowerCase();
}

export function stellarToml(domain: string, protocol = "https:"): string {
  const federationUrl = new URL("/api/federation", `${protocol}//${domain}`).toString();
  return [
    `VERSION = "${STELLAR_TOML_VERSION}"`,
    `NETWORK_PASSPHRASE = "${TESTNET_NETWORK_PASSPHRASE}"`,
    `FEDERATION_SERVER = "${federationUrl}"`,
    "",
  ].join("\n");
}

function responseHeaders(contentType: string): Headers {
  return new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept",
    "Cache-Control": MAX_RESPONSE_AGE,
    "Content-Type": contentType,
  });
}

function errorResponse(status: number, detail: string): Response {
  return new Response(JSON.stringify({ detail }), {
    status,
    headers: responseHeaders("application/json; charset=utf-8"),
  });
}

export function federationOptionsResponse(): Response {
  return new Response(null, { status: 204, headers: responseHeaders("text/plain; charset=utf-8") });
}

export type FederationLookupDependencies = {
  domain: string;
  resolve: (username: string) => Promise<unknown>;
  isPublicKey: (value: string) => boolean;
  isNotFound: (error: unknown) => boolean;
};

/** SEP-2 `type=name` lookup. It deliberately exposes only the configured
 * domain's public registry and never consults a signer or wallet session. */
export async function lookupFederationAccount(request: Request, dependencies: FederationLookupDependencies): Promise<Response> {
  const params = new URL(request.url).searchParams;
  if (params.size !== 2 || params.getAll("type").length !== 1 || params.getAll("q").length !== 1) {
    return errorResponse(400, "Expected one type and one q parameter.");
  }
  if (params.get("type") !== "name") return errorResponse(400, "Only type=name is supported.");

  const query = params.get("q") ?? "";
  const separator = query.indexOf("*");
  if (separator < 1 || separator !== query.lastIndexOf("*") || separator === query.length - 1) {
    return errorResponse(400, "Use username*domain for a federation lookup.");
  }
  const username = query.slice(0, separator).toLowerCase();
  const queryDomain = query.slice(separator + 1).toLowerCase();
  if (!FEDERATION_USERNAME_PATTERN.test(username)) return errorResponse(400, "Invalid username.");
  if (queryDomain !== dependencies.domain.toLowerCase()) return errorResponse(400, "This domain is not served here.");

  try {
    const accountId = await dependencies.resolve(username);
    if (accountId == null) return errorResponse(404, "No account is registered for this username.");
    if (typeof accountId !== "string" || !dependencies.isPublicKey(accountId)) {
      return errorResponse(503, "The username registry returned an invalid account.");
    }
    return new Response(JSON.stringify({
      stellar_address: `${username}*${dependencies.domain}`,
      account_id: accountId,
    }), { status: 200, headers: responseHeaders("application/json; charset=utf-8") });
  } catch (error) {
    if (dependencies.isNotFound(error)) return errorResponse(404, "No account is registered for this username.");
    return errorResponse(503, "The username registry is temporarily unavailable.");
  }
}
