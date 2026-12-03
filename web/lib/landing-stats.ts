/** The landing hero's four figures, counted from Stellar Testnet (owner decision, 2 Dec 2026: real Testnet counts
 *  replace the sample figures, and the "Sample figures" note goes). A figure with no reliable source is null, and the
 *  landing leaves it out rather than show a stand-in. */
export type LandingStats = {
  /** Distinct organizer wallets behind the public causes. */
  organizers: number | null;
  /** Public causes: what the Causes catalog lists (Cause v1 and Cause v2; unlisted causes are left out). */
  causes: number | null;
  /** Testnet XLM donated to those causes, in stroops (an integer string). */
  raisedStroops: string | null;
  /** Distinct donor wallets: confirmed Salapi donations to those causes, never fewer than one cause's own count. */
  donors: number | null;
};

export type LandingStatsCause = { contractId: string; id: string; creatorWallet: string; total: string; donorCount: number };
export type LandingDonation = { contractId: string; campaignId: string; wallet: string };

const STROOPS = /^(?:0|[1-9]\d{0,38})$/;
const WALLET = /^G[A-Z2-7]{55}$/;

/** Count the public causes. Throws on a malformed row so a bad read never turns into a wrong figure. */
export function summarizeLandingCauses(causes: LandingStatsCause[]): Omit<LandingStats, "donors"> & { causeDonorFloor: number } {
  const keys = new Set<string>();
  const organizers = new Set<string>();
  let raised = 0n;
  let floor = 0;
  for (const cause of causes) {
    if (!WALLET.test(cause.creatorWallet) || !STROOPS.test(cause.total)
      || !Number.isSafeInteger(cause.donorCount) || cause.donorCount < 0) throw new Error("Invalid public cause.");
    const key = `${cause.contractId}:${cause.id}`;
    if (keys.has(key)) continue;
    keys.add(key);
    organizers.add(cause.creatorWallet);
    raised += BigInt(cause.total);
    floor = Math.max(floor, cause.donorCount);
  }
  return { organizers: organizers.size, causes: keys.size, raisedStroops: raised.toString(), causeDonorFloor: floor };
}

/** Distinct donor wallets among confirmed donations to the public causes. A wallet counts once, whatever it gave to. */
export function countLandingDonors(causes: LandingStatsCause[], donations: LandingDonation[], causeDonorFloor: number): number {
  const visible = new Set(causes.map(cause => `${cause.contractId}:${cause.id}`));
  const wallets = new Set<string>();
  for (const donation of donations) {
    if (WALLET.test(donation.wallet) && visible.has(`${donation.contractId}:${donation.campaignId}`)) wallets.add(donation.wallet);
  }
  return Math.max(wallets.size, causeDonorFloor);
}
