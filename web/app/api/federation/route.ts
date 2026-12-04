import { StrKey } from "@stellar/stellar-sdk";
import { federationDomain, federationOptionsResponse, lookupFederationAccount } from "@/lib/stellar-federation";
import { recipientLookupFailure } from "@/lib/recipient-review";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";

function configuredDomain() {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app";
  return federationDomain(siteUrl, process.env.STELLAR_FEDERATION_DOMAIN);
}

export async function GET(request: Request) {
  return lookupFederationAccount(request, {
    domain: configuredDomain(),
    resolve: username => readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(username)], 4_000),
    isPublicKey: StrKey.isValidEd25519PublicKey,
    isNotFound: error => recipientLookupFailure(error) === "not_found",
  });
}

export function OPTIONS() {
  return federationOptionsResponse();
}
