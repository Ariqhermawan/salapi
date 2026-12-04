import { CAUSE_V2_ACTIVITY_DONATIONS, type CauseV2Activity, type CauseV2ActivityDonation } from "./cause-v2-activity.ts";

/**
 * The Cause v2 donation this tab just made, handed from the donate flow to the cause page that opens after it.
 *
 * The cause page shown after Done (or Back) can be the copy Next's client router kept from before the donation, so its
 * Activity read "No donations yet" although the donation was confirmed (owner report, 4 Dec 2026, cause v2-53). The
 * flow writes this record when Confirm hands over a transaction hash, Success marks it confirmed only after it read the
 * confirmed receipt for that hash, and the cause page takes it once: it lists that confirmed donation at once (as the
 * donor chose to appear: @username or Anonymous) and re-reads the page from the server, whose rows then replace it.
 * Nothing unconfirmed is ever listed, and a record older than `JUST_DONATED_MAX_AGE_MS` is dropped.
 */
export type CauseV2JustDonated = {
  campaignId: string; transactionHash: string; donor: string | null; grossStroops: string; amountUsd: string | null;
  /** When Success read the confirmed receipt (ISO). Empty until then. */
  confirmedAt: string;
};
type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const JUST_DONATED_KEY = "salapi.cause-v2-just-donated.v1";
export const JUST_DONATED_MAX_AGE_MS = 15 * 60_000;
const CAMPAIGN_ID = /^[1-9]\d{0,19}$/;
const HASH = /^[a-f0-9]{64}$/;
const DONOR = /^@[a-z0-9_]{3,32}$/;
const STROOPS = /^[1-9]\d{0,38}$/;
const USD = /^\d{1,9}(?:\.\d{1,2})?$/;

function parse(value: string | null): CauseV2JustDonated | null {
  if (!value) return null;
  try {
    const row: unknown = JSON.parse(value);
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    const { campaignId, transactionHash, donor, grossStroops, amountUsd, confirmedAt } = row as Record<string, unknown>;
    if (typeof campaignId !== "string" || !CAMPAIGN_ID.test(campaignId) || typeof transactionHash !== "string" || !HASH.test(transactionHash)
      || !(donor === null || (typeof donor === "string" && DONOR.test(donor))) || typeof grossStroops !== "string" || !STROOPS.test(grossStroops)
      || !(amountUsd === null || (typeof amountUsd === "string" && USD.test(amountUsd)))
      || typeof confirmedAt !== "string" || (confirmedAt !== "" && !Number.isFinite(Date.parse(confirmedAt)))) return null;
    return { campaignId, transactionHash, donor, grossStroops, amountUsd, confirmedAt };
  } catch { return null; }
}

/** Confirm handed over `transactionHash`: keep how the donor chose to appear, not yet as a donation. */
export function rememberCauseV2Donation(storage: SessionStore, entry: Omit<CauseV2JustDonated, "confirmedAt">) {
  const row = parse(JSON.stringify({ ...entry, confirmedAt: "" }));
  try { if (row) storage.setItem(JUST_DONATED_KEY, JSON.stringify(row)); } catch { /* Optional: the server read still lists it. */ }
}

/** Success read the confirmed receipt for this hash: the record becomes a donation the cause page may list. */
export function confirmCauseV2Donation(storage: SessionStore, campaignId: string, transactionHash: string,
  receipt: { grossStroops: string; amountUsd: string | null }, at: Date) {
  try {
    const row = parse(storage.getItem(JUST_DONATED_KEY));
    if (!row || row.campaignId !== campaignId || row.transactionHash !== transactionHash) return;
    const next = parse(JSON.stringify({ ...row, grossStroops: receipt.grossStroops, amountUsd: receipt.amountUsd, confirmedAt: at.toISOString() }));
    if (next) storage.setItem(JUST_DONATED_KEY, JSON.stringify(next));
  } catch { /* Optional. */ }
}

/** The cause page takes this cause's confirmed record once, as an Activity row. Another cause's record is left alone. */
export function takeCauseV2Donation(storage: SessionStore, campaignId: string, now: number): CauseV2ActivityDonation | null {
  try {
    const row = parse(storage.getItem(JUST_DONATED_KEY));
    if (!row || row.campaignId !== campaignId) return null;
    if (!row.confirmedAt) return null;
    storage.removeItem(JUST_DONATED_KEY);
    const age = now - Date.parse(row.confirmedAt);
    if (age < 0 || age > JUST_DONATED_MAX_AGE_MS) return null;
    return { id: row.transactionHash, transactionHash: row.transactionHash, donor: row.donor, grossStroops: row.grossStroops,
      amountUsd: row.amountUsd, confirmedAt: new Date(row.confirmedAt).toISOString() };
  } catch { return null; }
}

/** The page's Activity with the just-confirmed donation on top, unless the server's rows already have it. */
export function withJustDonated(activity: CauseV2Activity, row: CauseV2ActivityDonation | null): CauseV2Activity {
  if (!row || activity.donations.some(donation => donation.transactionHash === row.transactionHash)) return activity;
  const donations = [row, ...activity.donations].sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt)).slice(0, CAUSE_V2_ACTIVITY_DONATIONS);
  return { ...activity, donations };
}
