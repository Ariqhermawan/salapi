import "server-only";

import { createHash } from "node:crypto";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { causeV2GoalCents } from "@/lib/cause-v2-edit";
import { CauseV5Refusal } from "@/lib/cause-v5-withdrawal";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { causeV2SummaryText, checkedCauseV2Text } from "@/lib/server/causeV2Edit";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { readOwnedPublishedCauseV1Metadata, readPublishedCausesByCampaign, saveLandedCauseMetadata, type StoredPublicMedia } from "@/lib/server/causeV1Drafts";
import { record } from "@/lib/server/causeV5Request";
import { sc } from "@/lib/server/stellar";

/*
 * Changing what donors read of a Cause v5 cause. The title, story and cover are one JSON the app keeps, and Stellar holds
 * its hash: a page whose JSON is not the one on Stellar shows no story, and the lists leave that cause out. So a change is
 * saved small (what changed, and the two hashes), and the new JSON is built from the old one the same way each time: at
 * Review, at Confirm, and when it is served once Stellar has it. The goal is the contract's alone, and every screen reads it
 * there; the JSON keeps the goal of the launch.
 */

/** What changes, as it is saved with the review and the step. `goal` is in USDC units. */
export type CauseV5WordsEdit = { title: string } | { story: string; summary: string } | { cover: StoredPublicMedia };
export type CauseV5Edit = { goal: string } | CauseV5WordsEdit;
/** An edit of the JSON as its step keeps it. */
export type CauseV5SavedWords = { edit: CauseV5WordsEdit; oldHash: string; newHash: string };
type Published = Extract<Awaited<ReturnType<typeof readOwnedPublishedCauseV1Metadata>>, { ok: true }>;

const MAX_METADATA_BYTES = 24_000;
export const coverOf = (edit: unknown): StoredPublicMedia | null => record(edit) && record(edit.cover) ? edit.cover as StoredPublicMedia : null;

/** The title, story or goal as typed, held to the limits of Create and of the older causes' Edit. */
export function typedEdit(input: unknown): CauseV5Edit {
  try {
    if (record(input) && Object.keys(input).length === 1) {
      // Each is checked beside a stand-in for the other, which is not kept.
      if ("title" in input) return { title: checkedCauseV2Text(input.title, "-".repeat(40)).title };
      if ("story" in input) { const { story } = checkedCauseV2Text("---", input.story); return { story, summary: causeV2SummaryText(story) }; }
      if ("goalUsd" in input) return { goal: usdCentsToUsdcUnits(BigInt(causeV2GoalCents(input.goalUsd))).toString() };
    }
  } catch { /* Outside its limits: refused below. */ }
  throw new CauseV5Refusal("invalid_edit");
}

/** The published JSON with this change in it, every other word and the order of its fields as they were. */
export function editedMetadata({ metadataJson, media }: Pick<Published, "metadataJson" | "media">, edit: CauseV5WordsEdit) {
  const raw = JSON.parse(metadataJson) as Record<string, unknown>;
  const changed = "cover" in edit ? { media: media.map(item => item.cover ? edit.cover : item).map(item => ({ url: item.url, type: item.type, mimeType: item.mimeType,
    sizeBytes: item.sizeBytes, sha256: item.sha256, cover: item.cover === true, ...(item.width ? { width: item.width } : {}), ...(item.height ? { height: item.height } : {}) })) } : edit;
  const json = JSON.stringify({ ...raw, ...changed });
  if (Buffer.byteLength(json, "utf8") > MAX_METADATA_BYTES) throw new CauseV5Refusal("invalid_edit");
  return { json, hash: createHash("sha256").update(json).digest("hex") };
}

/** The one contract call this change is. Refused when it would change nothing, or when the text cannot be read as it is on Stellar. */
export async function editCall({ ownerId, contractId, campaign }: { ownerId: string; contractId: string; campaign: CauseV5Campaign }, edit: CauseV5Edit) {
  const id = sc.u64(campaign.id);
  if ("goal" in edit) {
    const goal = BigInt(edit.goal);
    if (goal === campaign.goal) throw new CauseV5Refusal("expired");
    // The app's rule, as on the older causes: the contract would take a goal under what donors gave.
    if (goal < campaign.donated) throw new CauseV5Refusal("invalid_edit");
    return { method: "update_goal" as const, args: [id, sc.i128(goal)] };
  }
  const stored = await readOwnedPublishedCauseV1Metadata(ownerId, campaign.id.toString(), contractId);
  if (!stored.ok || stored.metadataHash !== campaign.metadataHash) throw new Error("The published cause details could not be read as they are on Stellar.");
  const { hash } = editedMetadata(stored, edit);
  if (hash === campaign.metadataHash) throw new CauseV5Refusal("expired");
  return { method: "edit_metadata" as const, words: { edit, oldHash: campaign.metadataHash, newHash: hash },
    args: [id, sc.str("title" in edit ? edit.title : campaign.title), sc.str(campaign.category), sc.str("summary" in edit ? edit.summary : campaign.summary),
      sc.str(campaign.metadataUri), sc.bytes(Buffer.from(hash, "hex")), sc.u32(campaign.photoCount)] };
}

/** Serves the text of an edit that landed on Stellar. False while that could not be done: it is tried again on the next look,
 *  and nothing is sent to Stellar for it. Nobody has to be signed in: the organizer's signature put `newHash` on Stellar, and only
 *  the text with that hash is saved, on the published row of the step's owner and of the wallet Stellar names as the creator. */
export async function serveLandedWords(ownerId: string, contractId: string, campaignId: bigint, { edit, oldHash, newHash }: CauseV5SavedWords): Promise<boolean> {
  try {
    const [read, [stored]] = await Promise.all([readCauseV5(campaignId), readPublishedCausesByCampaign(contractId, [campaignId.toString()])]);
    if (!stored) throw new Error("Published cause details could not be verified.");
    // Served by an earlier look, or a later edit is.
    if (stored.metadataHash !== oldHash) return true;
    // Any other hash is a node one or more edits behind: serving the new text now would drop the cause from the lists.
    if (read?.contractId !== contractId || read.campaign.metadataHash !== newHash) return false;
    const { json, hash } = editedMetadata(stored, edit);
    const saved = hash === newHash && (await saveLandedCauseMetadata({ ownerId, address: read.campaign.creator }, campaignId.toString(), oldHash, json, hash, coverOf(edit) ?? undefined, contractId)).ok;
    if (!saved) console.error("[cause-v5]", "An edit is on Stellar and its text could not be saved yet.");
    return saved;
  } catch (error) {
    console.error("[cause-v5]", error instanceof Error ? error.message : "The text of an edit could not be saved yet.");
    return false;
  }
}
