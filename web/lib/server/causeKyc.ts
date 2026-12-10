import "server-only";

import { CAUSE_KYC_APPLICANT_TYPES, causeKycFromSumsub, type CauseKycView } from "@/lib/cause-v2-manage";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { readSumsubStatus } from "@/lib/server/sumsub";

/**
 * Create's identity check for its first paint, by the status route's own rules (`/api/verification/sumsub/status`):
 * a verified account, the canonical wallet the page already read for it, both applicant types. Anything else is
 * `unavailable`, which the screen reads again in the browser as it did before.
 */
export async function readCauseKycOnServer(wallet: { ownerId: string; address: string }): Promise<CauseKycView> {
  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified" || identity.ownerId !== wallet.ownerId) return "unavailable";
  const results = await Promise.all(CAUSE_KYC_APPLICANT_TYPES.map(applicantType =>
    readSumsubStatus({ ownerId: wallet.ownerId, walletAddress: wallet.address, applicantType })));
  return causeKycFromSumsub(results.map(result => result.ok ? result.status : null)) ?? "unavailable";
}
