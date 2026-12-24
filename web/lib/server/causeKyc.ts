import "server-only";

import { CAUSE_KYC_APPLICANT_TYPES, causeKycFromStatuses, type CauseKycView } from "@/lib/cause-v2-manage";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { diditKycReady, readApprovedDiditPassForWallet, readDiditKycStatus } from "@/lib/server/diditKyc";

/** True where the identity check (Didit) is connected: only there can it be started, and only there does it lock a launch. */
export const kycReady = (): boolean => diditKycReady();

/** The `{ walletAddress, verifiedAt }` pass a payout attests on chain, or null. */
export const readApprovedKycPassForWallet = (walletAddress: string) => readApprovedDiditPassForWallet(walletAddress);

export const KYC_BEFORE_LAUNCH = "Finish the identity check (KYC) in step 2 before you launch.";

/** The furthest-along check across both applicant types, by the status route's rules; `unavailable` if unreadable. */
async function readCauseKycFor(wallet: { ownerId: string; address: string }, ask: "saved" | "confirm"): Promise<CauseKycView> {
  const results = await Promise.all(CAUSE_KYC_APPLICANT_TYPES.map(applicantType =>
    readDiditKycStatus({ ownerId: wallet.ownerId, walletAddress: wallet.address, applicantType }, { ask })));
  return causeKycFromStatuses(results.map(result => result.ok ? result.status : null)) ?? "unavailable";
}

/**
 * Create's identity check for its first paint, by the status route's own rules (`/api/verification/didit/status`):
 * a verified account, the canonical wallet the page already read for it, both applicant types. Salapi's own row only, so
 * the page never waits for Didit; the screen asks for the fresh one in the browser. Anything else is `unavailable`.
 */
export async function readCauseKycOnServer(wallet: { ownerId: string; address: string }): Promise<CauseKycView> {
  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified" || identity.ownerId !== wallet.ownerId) return "unavailable";
  return readCauseKycFor(wallet, "saved");
}

/**
 * KYC before a cause starts (owner decision 13 Dec 2026): once Didit is connected, a launch from an account whose check
 * has not passed is refused before any transaction is prepared. Didit is asked here, also about an approval it may have
 * taken back since. Step 2's locked Continue is only the screen's side of it.
 */
export async function refuseLaunchWithoutKyc(wallet: { ownerId: string; address: string }) {
  if (kycReady() && await readCauseKycFor(wallet, "confirm") !== "approved") throw new Error(KYC_BEFORE_LAUNCH);
}
