/**
 * The history of one cause's money: every withdrawal and every set of photos, newest first. One shape for the three
 * places that draw it (components/cause/CauseHistory.tsx): the cause page, the organizer's Money and history, and
 * the organizer's public profile. Pure and network free. It never holds an address, a memo or an exchange's name.
 */
import type { CauseV2Campaign } from "./cause-campaign-v2.ts";
import { causeApiNamespace, type CauseV2RouteKey } from "./cause-deployment.ts";
import { causeV2PayoutRows } from "./cause-v2-activity.ts";
import { withdrawalStands, type CauseV5PublicProof, type CauseV5PublicWithdrawal } from "./cause-v5-view.ts";
import { ledgerMs } from "./ledger-time.ts";
import { organizerActivityItems } from "./organizer-activity.ts";

export type CauseHistoryItem = {
  id: string;
  /** `out`: money for the work. `proof`: photos. `moved`: the organizer's own fee and tips, for the organizer only. */
  kind: "out" | "proof" | "moved";
  /** Milliseconds; null when Salapi has no record of when. */
  at: number | null;
  /** In the cause's seven-decimal units. */
  units?: string;
  /** What came out with an `out` row, on top of `units`: as recorded, in the same units. Salapi's two parts are one fee.
   *  `returned`: Salapi stopped the cause while the organizer's fee was still held, so that part goes back to donors. */
  fees?: { salapi: string; organizer: string; returned?: true };
  note?: string;
  /** The money left the cause and has not arrived yet. */
  underway?: true;
  /** Salapi stopped the cause before it arrived: its donors take it back. */
  returned?: true;
  /** The fee and tips went on from the Personal wallet to the organizer's exchange. */
  exchange?: true;
  /** Cause v2 to v4: a stage paid the organizer their fee. */
  fee?: true;
  /** Empty when Salapi can't show them now. */
  photos?: string[];
  /** Cause v2 to v4, from 1; none when the cause has one stage. */
  stage?: number;
  /** The public Stellar transaction the row is about. */
  hash?: string;
};

const feesOf = (vault: string, salapi: string, organizer: string) => ({ salapi: (BigInt(vault) + BigInt(salapi)).toString(), organizer });

export function causeV5History({ withdrawals, proofs }: { withdrawals: readonly CauseV5PublicWithdrawal[]; proofs: readonly CauseV5PublicProof[] }): CauseHistoryItem[] {
  return newestFirst([
    ...proofs.map(({ index, at, photos }) => ({ id: `proof:${index}`, kind: "proof" as const, at, photos })),
    ...withdrawals.map(out => ({ id: `out:${out.index}`, kind: "out" as const, at: out.at, units: out.arriveUnits, hash: out.hash,
      fees: { ...feesOf(out.vaultUnits, out.salapiUnits, out.organizerUnits), ...(out.feeReturned ? { returned: true as const } : {}) },
      ...(out.note ? { note: out.note } : {}), ...withdrawalStands(out) })),
  ]);
}

/** The fees of one stage of a Cause v2 to v4. They were worked out as each donation came in and leave with the stage's payout. */
export const stageFees = (stage: CauseV2Campaign["stages"][number]) => feesOf(stage.vaultFee, stage.salapiFee, stage.organizerFee);

/** Rows without a date come last. */
export const newestFirst = (items: CauseHistoryItem[]) => [...items].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

/** What anyone may read: only money that arrived, and photos. */
export const publicCauseHistory = (items: readonly CauseHistoryItem[]) => items.filter(item => item.kind !== "moved" && !item.underway && !item.returned);

/**
 * A Cause v2 to v4: the contract says which stages were paid and proven, so a row is never missing. Our records only add
 * the date and the receipt. `notes`: what the organizer wrote, by proof hash, for each proof whose record matches it.
 * The organizer's fee is in it too, for them only (`publicCauseHistory` leaves it out).
 */
export function causeStageHistory({ key, contractId, campaign, operations, notes }: { key: CauseV2RouteKey; contractId: string; campaign: CauseV2Campaign;
  operations: unknown; notes: ReadonlyMap<string, string> }): CauseHistoryItem[] {
  const { id, title, createdAt, stages, feeClaims } = campaign;
  const claims = causeV2PayoutRows(id, operations).filter(row => row.action === "claim_fee");
  const known = organizerActivityItems({ wallet: campaign.config.creator, contracts: new Map([[contractId, key]]), updates: null, operations, storageOrigin: "",
    causes: [{ version: key, id, title, createdAt, stageFunded: stages.map(stage => stage.funded) }] });
  const history = stages.flatMap((stage, index) => {
    const named = stages.length > 1 ? { stage: index + 1 } : {};
    const record = (kind: "proof" | "release") => known.find(item => item.kind === kind && item.stage === index + 1);
    const at = (iso?: string) => iso ? Date.parse(iso) : null;
    const items: CauseHistoryItem[] = [];
    if (stage.proofHash) {
      const note = notes.get(stage.proofHash);
      items.push({ id: `proof:${index}`, kind: "proof", at: at(record("proof")?.at), ...named,
        photos: note ? [`/api/public/${causeApiNamespace(key)}/${id}/proof/${index}/image`] : [], ...(note ? { note } : {}) });
    }
    if (stage.released && stage.funded !== "0") {
      const paid = record("release");
      items.push({ id: `out:${index}`, kind: "out", at: at(paid?.at), units: stage.funded, fees: stageFees(stage), ...named, ...(paid?.transactionHash ? { hash: paid.transactionHash } : {}) });
    }
    // Paid in the stage's own transaction, but Cause v4 holds it apart until the organizer claims it.
    const claimed = feeClaims?.[index];
    if (stage.released && stage.organizerFee !== "0" && (!feeClaims || claimed)) {
      const paid = record("release"), hash = feeClaims ? claims.find(row => row.stageIndex === index)?.transactionHash : paid?.transactionHash;
      items.push({ id: `fee:${index}`, kind: "moved", fee: true, at: claimed ? ledgerMs(BigInt(claimed)) : at(paid?.at), units: stage.organizerFee, ...named, ...(hash ? { hash } : {}) });
    }
    return items;
  }).reverse();
  // A fee may be claimed long after its stage. Without every date, the order of the stages is the best there is.
  return history.every(item => item.at !== null) ? newestFirst(history) : history;
}
