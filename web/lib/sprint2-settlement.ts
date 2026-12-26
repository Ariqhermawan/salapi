import { formatUsdcExact } from "./usdc-money.ts";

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

export const SETTLEMENT_PATH = "/sprint-2/settlement";

/** "25 Dec, 21:20 WIB": a ledger time in the reader's own zone, always named. */
export function settlementWhen(seconds: number, timeZone: string, year = false): string {
  const date = new Date(seconds * 1000);
  const text = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: year ? "numeric" : undefined, hour: "2-digit", minute: "2-digit" }).format(date);
  // Indonesian names its own zones (WIB) and keeps the usual names elsewhere; English writes GMT+7.
  const zone = new Intl.DateTimeFormat("id", { timeZone, timeZoneName: "short" }).formatToParts(date).find(part => part.type === "timeZoneName");
  return zone ? `${text} ${zone.value}` : text;
}

/** "2.00 USDC", every unit kept. */
export const settlementUsdc = (units: bigint) => `${formatUsdcExact(units).slice(1)} USDC`;

/** A confirmed action of one campaign and the Testnet transaction that did it. `at` is that ledger's time in seconds. */
export type SettlementEvent = { action: string; hash: string; at: number };
/** One line of a campaign's story. `at`: when it happened. `until`: when it closes. */
export type SettlementLine = { state: "done" | "now" | "todo" | "missed"; title: string; note: string; at?: number; until?: number; hash?: string };

/** The campaign from its start to its payout, for whoever reads the page. What is done comes from the contract alone;
 *  `events` only add when, and which transaction. */
export function settlementStory(c: Parameters<typeof settlementStep>[0] & {
  total: bigint; proof_hash: Uint8Array | null; config: { creator_cut_bps: number };
}, clock: bigint, events: readonly SettlementEvent[]) {
  const [state] = c.state, given = c.total > 0n, approved = c.approvals.length;
  const { action } = settlementStep(c, clock);
  const funding = Number(c.config.funding_deadline), review = Number(c.config.review_deadline);
  const of = (name: SettlementAction) => events.filter(event => event.action === name);
  const gifts = of("donate"), released = of("release")[0], refunded = of("refund").at(-1);
  const done = (title: string, note: string, event?: SettlementEvent): SettlementLine => ({ state: "done", title, note, at: event?.at, hash: event?.hash });
  const now = (title: string, note: string, until?: number): SettlementLine => ({ state: "now", title, note, until });
  // What has not happened: it can still come, or the campaign ended without it.
  const open = (title: string, note: string, missed: string): SettlementLine => action === "refund" || action === null
    ? { state: "missed", title: missed, note: "the campaign ended before it" } : { state: "todo", title, note };
  const lines = [
    done("Campaign made", "organizer", of("create")[0]),
    action === "donate" ? now(given ? `${settlementUsdc(c.total)} donated so far` : "Open for donations", "held by the contract", funding)
      : given ? done(`${settlementUsdc(c.total)} donated`, gifts.length > 1 ? `${gifts.length} donations, held by the contract` : "held by the contract", gifts.at(-1))
      : { state: "missed", title: "Nothing was donated", note: "donations have closed" } as SettlementLine,
    c.proof_hash ? done("Proof added", "organizer", of("submit_proof")[0])
      : action === "submit_proof" ? now("Waiting for the proof", "the organizer adds it", review)
      : open("Add the proof", "after donations close", "No proof was added"),
    approved >= 2 ? done(`Approved by ${approved} of 3`, approved === 2 ? "two accounts" : "three accounts", of("approve")[1])
      : action === "approve" ? now(approved ? "Approved by 1 of 3" : "Waiting for two approvals", approved ? "one more approval opens the release" : "any two of the three approvers", review)
      : open("Two of three approve", "after the proof", approved ? "Approved by 1 of 3" : "No approval"),
    state === "Released" ? done("Funds released", c.config.creator_cut_bps ? "to all three at once" : "to both at once", released)
      : action === "release" ? now("Release the funds", "two approvals are in")
      : action === "refund" ? now("Full refunds are open", "each donor claims everything back")
      : state === "Closed" && given ? done("Refunded in full", "every donor has everything back", refunded)
      : open("Release the funds", "opens after the second approval", "Nothing to release"),
  ];
  const status: { tone: "done" | "wait" | "back"; text: string; note?: string; at?: number; until?: number } =
    state === "Released" ? { tone: "done", text: "Released", at: released?.at }
    : action === "donate" ? { tone: "wait", text: "Open for donations", until: funding }
    : action === "submit_proof" ? { tone: "wait", text: "Waiting for the proof", until: review }
    : action === "approve" ? { tone: "wait", text: approved ? "Waiting for one more approval" : "Waiting for two approvals", note: "2 needed" }
    : action === "release" ? { tone: "wait", text: "Ready to release" }
    : action === "refund" ? { tone: "back", text: "Refunds are open" }
    : given ? { tone: "back", text: "Refunded in full", at: refunded?.at }
    : { tone: "back", text: "Ended", note: "nothing was donated" };
  return { action, status, lines };
}
