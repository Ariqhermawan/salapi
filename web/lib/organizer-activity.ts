/**
 * The organizer profile's Activity · Organizer feed (owner pick, POV 7 board G8, 13 Dec 2026): what the organizer did
 * across their causes, newest first. Pure and network free, so its rules are tested on their own:
 * - an update is listed only while it is published by the organizer on one of their verified Cause v2/v3 causes
 *   (causeV2UpdateRows keeps the cause page's own checks);
 * - a proof or a payout is listed only from a confirmed `submit_proof` or `release` operation signed by the organizer's
 *   wallet on one of those causes; a payout's amount is the stage's on-chain funded amount, as the cause page counts it;
 * - every verified cause adds when it started;
 * - Cause v5 has no stages: its withdrawals and proofs are the ones its own page lists (causeV5ActivityItems).
 */
import { causeV2UpdateRows, type CauseV2ActivityMedia } from "./cause-v2-activity.ts";
import type { OrganizerCause } from "./cause-organizer.ts";
import { withdrawalStands, type CauseV5PublicProof, type CauseV5PublicWithdrawal } from "./cause-v5-view.ts";

export type OrganizerActivityItem = {
  id: string;
  kind: "update" | "proof" | "release" | "started";
  /** ISO time. */
  at: string;
  cause: { version: OrganizerCause["version"]; id: string; title: string; asset: "XLM" | "USDC" };
  /** An update's own title, body and media. */
  title?: string; body?: string; media?: CauseV2ActivityMedia[];
  /** A proof's or payout's stage, from 1. None on Cause v5. */
  stage?: number;
  /** A payout's amount in its cause's seven-decimal units (stroops or USDC units). */
  amountUnits?: string;
  /** Cause v5: what the organizer wrote for donors with a withdrawal. */
  note?: string;
  /** Cause v5: the money left the cause and is not with the organizer yet, so it is never said to be withdrawn. */
  underway?: true;
  /** Cause v5: Salapi stopped the cause before that, and its donors take the money back. */
  returned?: true;
  transactionHash?: string;
};

export const ORGANIZER_ACTIVITY_LIMIT = 20;
/** What the feed reads of a cause: the organizer profile passes its OrganizerCause, You's News a cause it checked. */
export type ActivityCause = Pick<OrganizerCause, "version" | "id" | "title" | "asset" | "createdAt" | "stageFunded">;
const HASH = /^[a-f0-9]{64}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isoTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

/** Newest first, each once, at most ORGANIZER_ACTIVITY_LIMIT. */
export function newestActivity(items: readonly OrganizerActivityItem[]): OrganizerActivityItem[] {
  const seen = new Set<string>();
  return items.filter(item => !seen.has(item.id) && !!seen.add(item.id))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, ORGANIZER_ACTIVITY_LIMIT);
}

/** A Cause v5's withdrawals and proofs, from the lists its own page shows: the amount that arrived or will, and no address. */
export function causeV5ActivityItems({ id, title }: { id: string; title: string },
  { withdrawals, proofs }: { withdrawals: readonly CauseV5PublicWithdrawal[]; proofs: readonly CauseV5PublicProof[] }): OrganizerActivityItem[] {
  const cause = { version: "v5" as const, id, title, asset: "USDC" as const };
  return [
    ...withdrawals.map(out => ({ id: `release:v5-${id}:${out.index}`, kind: "release" as const, at: new Date(out.at).toISOString(), cause,
      amountUnits: out.arriveUnits, note: out.note, transactionHash: out.hash, ...withdrawalStands(out) })),
    ...proofs.map(proof => ({ id: `proof:v5-${id}:${proof.index}`, kind: "proof" as const, at: new Date(proof.at).toISOString(), cause })),
  ];
}

export function organizerActivityItems({ wallet, causes, contracts, updates, operations, storageOrigin }: {
  wallet: string; causes: ActivityCause[];
  /** Contract id → the route key of the Cause v2-WASM deployment it is (v2 XLM, v3 USDC). */
  contracts: ReadonlyMap<string, OrganizerCause["version"]>;
  updates: unknown; operations: unknown; storageOrigin: string;
}): OrganizerActivityItem[] {
  const byKey = new Map(causes.map(cause => [`${cause.version}:${cause.id}`, cause]));
  const causeOf = (contract: unknown, campaign: unknown) => typeof contract === "string" && typeof campaign === "string"
    ? byKey.get(`${contracts.get(contract)}:${campaign}`) : undefined;
  const about = (cause: ActivityCause) => ({ version: cause.version, id: cause.id, title: cause.title, asset: cause.asset ?? "XLM" });
  const items: OrganizerActivityItem[] = [];

  for (const cause of causes) {
    const seconds = Number(cause.createdAt);
    if (Number.isSafeInteger(seconds) && seconds > 0)
      items.push({ id: `started:${cause.version}-${cause.id}`, kind: "started", at: new Date(seconds * 1000).toISOString(), cause: about(cause) });
  }

  // Updates, read for the organizer's wallet, are checked one cause at a time by the cause page's own rules.
  const groups = new Map<string, unknown[]>();
  for (const row of Array.isArray(updates) ? updates : []) {
    if (!record(row) || !causeOf(row.contract_id, row.campaign_id)) continue;
    const key = `${row.contract_id}:${row.campaign_id}`;
    groups.set(key, [...groups.get(key) ?? [], row]);
  }
  for (const rows of groups.values()) {
    const first = rows[0] as Record<string, unknown>;
    const cause = causeOf(first.contract_id, first.campaign_id)!;
    for (const update of causeV2UpdateRows(cause.id, wallet, rows, storageOrigin))
      items.push({ id: `update:${update.id}`, kind: "update", at: update.createdAt, cause: about(cause), title: update.title, body: update.body, media: update.media });
  }

  for (const row of Array.isArray(operations) ? operations : []) {
    if (!record(row) || row.status !== "confirmed" || row.wallet_address !== wallet || (row.action !== "submit_proof" && row.action !== "release")) continue;
    const cause = causeOf(row.contract_id, row.campaign_id);
    const at = isoTime(row.confirmed_at);
    const receipt = row.receipt;
    if (!cause || !at || typeof row.transaction_hash !== "string" || !HASH.test(row.transaction_hash) || !record(receipt)
      || receipt.campaignId !== cause.id || !Number.isSafeInteger(receipt.stageIndex)) continue;
    const index = receipt.stageIndex as number;
    const funded = cause.stageFunded?.[index];
    if (index < 0 || funded === undefined) continue;
    if (row.action === "release" && !/^[1-9]\d*$/.test(funded)) continue;
    items.push({ id: `${row.action === "release" ? "release" : "proof"}:${row.transaction_hash}`, kind: row.action === "release" ? "release" : "proof",
      at, cause: about(cause), stage: index + 1, transactionHash: row.transaction_hash, ...(row.action === "release" ? { amountUnits: funded } : {}) });
  }

  return newestActivity(items);
}
