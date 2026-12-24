/**
 * The history of one cause's money: every withdrawal and every set of photos, newest first. One shape for the three
 * places that draw it (components/cause/CauseHistory.tsx): the cause page, the organizer's Money and history, and
 * the organizer's public profile. Pure and network free. It never holds an address, a memo or an exchange's name.
 */
import type { CauseV2Campaign } from "./cause-campaign-v2.ts";
import { causeApiNamespace, type CauseV2RouteKey } from "./cause-deployment.ts";
import { withdrawalStands, type CauseV5PublicProof, type CauseV5PublicWithdrawal } from "./cause-v5-view.ts";
import { organizerActivityItems } from "./organizer-activity.ts";

export type CauseHistoryItem = {
  id: string;
  /** `out`: money for the work. `proof`: photos. `moved`: the organizer's own fee and tips, for the organizer only. */
  kind: "out" | "proof" | "moved";
  /** Milliseconds; null when Salapi has no record of when. */
  at: number | null;
  /** In the cause's seven-decimal units. */
  units?: string;
  note?: string;
  /** The money left the cause and has not arrived yet. */
  underway?: true;
  /** Salapi stopped the cause before it arrived: its donors take it back. */
  returned?: true;
  /** The fee and tips went on from the Personal wallet to the organizer's exchange. */
  exchange?: true;
  /** Empty when Salapi can't show them now. */
  photos?: string[];
  /** Cause v2 to v4, from 1; none when the cause has one stage. */
  stage?: number;
  /** The public Stellar transaction the row is about. */
  hash?: string;
};

export function causeV5History({ withdrawals, proofs }: { withdrawals: readonly CauseV5PublicWithdrawal[]; proofs: readonly CauseV5PublicProof[] }): CauseHistoryItem[] {
  return newestFirst([
    ...proofs.map(({ index, at, photos }) => ({ id: `proof:${index}`, kind: "proof" as const, at, photos })),
    ...withdrawals.map(out => ({ id: `out:${out.index}`, kind: "out" as const, at: out.at, units: out.arriveUnits, hash: out.hash,
      ...(out.note ? { note: out.note } : {}), ...withdrawalStands(out) })),
  ]);
}

/** Rows without a date come last. */
export const newestFirst = (items: CauseHistoryItem[]) => [...items].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

/** What anyone may read: only money that arrived, and photos. */
export const publicCauseHistory = (items: readonly CauseHistoryItem[]) => items.filter(item => item.kind !== "moved" && !item.underway && !item.returned);

/**
 * A Cause v2 to v4: the contract says which stages were paid and proven, so a row is never missing. Our records only add
 * the date and the receipt. `notes`: what the organizer wrote, by proof hash, for each proof whose record matches it.
 */
export function causeStageHistory({ key, contractId, campaign, operations, notes }: { key: CauseV2RouteKey; contractId: string; campaign: CauseV2Campaign;
  operations: unknown; notes: ReadonlyMap<string, string> }): CauseHistoryItem[] {
  const { id, title, createdAt, stages } = campaign;
  const known = organizerActivityItems({ wallet: campaign.config.creator, contracts: new Map([[contractId, key]]), updates: null, operations, storageOrigin: "",
    causes: [{ version: key, id, title, createdAt, stageFunded: stages.map(stage => stage.funded) }] });
  return stages.flatMap((stage, index) => {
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
      items.push({ id: `out:${index}`, kind: "out", at: at(paid?.at), units: stage.funded, ...named, ...(paid?.transactionHash ? { hash: paid.transactionHash } : {}) });
    }
    return items;
  }).reverse();
}
