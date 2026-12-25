export const SPRINT2_CAMPAIGN_VERSION = 1;
export const MAX_ORGANIZER_BPS = 1000;
export const MAX_COMBINED_BPS = 1200;

export function validSettlementFees(platformBps: number, capBps: number) {
  return Number.isInteger(platformBps) && Number.isInteger(capBps)
    && platformBps > 0 && platformBps <= capBps && capBps <= MAX_COMBINED_BPS;
}

/** The most an organizer can take on this deployment: what its combined cap leaves after Salapi's share. */
export function maxOrganizerBps(platformBps: number, capBps: number): number {
  return Math.min(MAX_ORGANIZER_BPS, capBps - platformBps);
}

export function settlementSplit(gross: bigint, organizerBps: number, platformBps: number, capBps: number) {
  if (gross < 0n || !validSettlementFees(platformBps, capBps)
    || !Number.isInteger(organizerBps) || organizerBps < 0 || organizerBps > maxOrganizerBps(platformBps, capBps))
    throw new Error("Invalid settlement amounts or shares.");
  const organizer = gross * BigInt(organizerBps) / 10_000n;
  const platform = gross * BigInt(platformBps) / 10_000n;
  return { organizer, platform, beneficiary: gross - organizer - platform };
}

/** Who may use the pilot: everyone signed in on a Vercel Preview or in local development; on Production only the owner
 *  ids in SPRINT2_SETTLEMENT_OWNERS (comma separated). An empty list, or any other environment, is closed. */
export function settlementOwners(env: Record<string, string | undefined>): "everyone" | string[] {
  if (env.VERCEL_ENV === "production")
    return (env.SPRINT2_SETTLEMENT_OWNERS ?? "").split(",").map(value => value.trim()).filter(Boolean);
  return env.VERCEL_ENV === "preview" || (!env.VERCEL_ENV && env.NODE_ENV === "development") ? "everyone" : [];
}

/** A ledger time in seconds as people read it, always in UTC: the server does not know the reader's zone. */
export function settlementTime(seconds: bigint): string {
  const iso = new Date(Number(seconds) * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export type SettlementAction = "create" | "donate" | "submit_proof" | "approve" | "release" | "refund";

/** Where a campaign stands at this ledger time, by the contract's own rules, and the one action that moves it on. */
export function settlementStep(c: {
  state: [string]; escrow: bigint; approvals: string[]; config: { funding_deadline: bigint; review_deadline: bigint };
}, clock: bigint): { action: SettlementAction | null; text: string } {
  const [state] = c.state;
  const funding = settlementTime(c.config.funding_deadline), review = settlementTime(c.config.review_deadline);
  if (state === "Released") return { action: null, text: "The funds were released." };
  if (state === "Closed") return { action: null, text: "This campaign is closed and holds no funds." };
  if (c.approvals.length >= 2) return c.escrow > 0n
    ? { action: "release", text: "Two approvals are in. The funds can be released now, also after the review ends." }
    : { action: null, text: "Two approvals are in, but nothing was donated, so there is nothing to release." };
  if (clock >= c.config.review_deadline) return c.escrow > 0n
    ? { action: "refund", text: "The review ended without two approvals. Each donor can claim a full refund." }
    : { action: null, text: "The review ended and nothing was donated." };
  if (state === "PendingProof") return { action: "approve",
    text: `Two of the three approvers must approve the proof before ${review}. Otherwise refunds open then.` };
  if (clock >= c.config.funding_deadline) return { action: "submit_proof",
    text: `Funding has ended. The organizer can submit proof until ${review}. Otherwise refunds open then.` };
  return { action: "donate", text: `Funding is open until ${funding}. Proof comes after that, and refunds open at ${review}.` };
}
