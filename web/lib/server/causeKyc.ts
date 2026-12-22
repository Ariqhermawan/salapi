import "server-only";

import { CAUSE_KYC_APPLICANT_TYPES, causeKycFromSumsub, type CauseKycView } from "@/lib/cause-v2-manage";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { kycProvider } from "@/lib/kyc-provider";
import { diditKycReady, readApprovedDiditPassForWallet, readDiditKycStatus } from "@/lib/server/diditKyc";
import { readApprovedSumsubPassForWallet, readSumsubStatus, sumsubReady } from "@/lib/server/sumsub";

/**
 * The KYC provider this environment uses (`NEXT_PUBLIC_KYC_PROVIDER`, Sumsub by default). Didit runs only where the flag
 * is set; both write the same five statuses and give the payout path the same `{ walletAddress, verifiedAt }` pass.
 */
export function kycReady(): boolean {
  return kycProvider() === "didit" ? diditKycReady() : sumsubReady();
}

export function readKycStatus(input: { ownerId: string; walletAddress: string; applicantType: "individual" | "company" }) {
  return kycProvider() === "didit" ? readDiditKycStatus(input) : readSumsubStatus(input);
}

export function readApprovedKycPassForWallet(walletAddress: string) {
  return kycProvider() === "didit" ? readApprovedDiditPassForWallet(walletAddress) : readApprovedSumsubPassForWallet(walletAddress);
}

export const KYC_BEFORE_LAUNCH = "Finish the identity check (KYC) in step 2 before you launch.";

/** The furthest-along check across both applicant types, by the status route's rules; `unavailable` if unreadable. */
async function readCauseKycFor(wallet: { ownerId: string; address: string }): Promise<CauseKycView> {
  const results = await Promise.all(CAUSE_KYC_APPLICANT_TYPES.map(applicantType =>
    readKycStatus({ ownerId: wallet.ownerId, walletAddress: wallet.address, applicantType })));
  return causeKycFromSumsub(results.map(result => result.ok ? result.status : null)) ?? "unavailable";
}

/**
 * Create's identity check for its first paint, by the status route's own rules (`/api/verification/sumsub/status`):
 * a verified account, the canonical wallet the page already read for it, both applicant types. Anything else is
 * `unavailable`, which the screen reads again in the browser as it did before.
 */
export async function readCauseKycOnServer(wallet: { ownerId: string; address: string }): Promise<CauseKycView> {
  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified" || identity.ownerId !== wallet.ownerId) return "unavailable";
  return readCauseKycFor(wallet);
}

/**
 * KYC before a cause starts (owner decision 13 Dec 2026): once Sumsub is connected, a launch from an account whose check
 * has not passed is refused before any transaction is prepared. Step 2's locked Continue is only the screen's side of it.
 */
export async function refuseLaunchWithoutKyc(wallet: { ownerId: string; address: string }) {
  if (kycReady() && await readCauseKycFor(wallet) !== "approved") throw new Error(KYC_BEFORE_LAUNCH);
}
