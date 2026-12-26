import "server-only";

import { createHash } from "node:crypto";
import { CAUSE_V2_STORY_MAX, CAUSE_V2_STORY_MIN, CAUSE_V2_TITLE_MAX } from "@/lib/cause-v2-edit";

const MAX_METADATA_BYTES = 24_000;

/** The on-chain summary: the story's first 280 bytes on a character boundary (same rule as publish). */
export function causeV2SummaryText(story: string) {
  let value = Buffer.from(story, "utf8").subarray(0, 280).toString("utf8").replace(/\uFFFD+$/g, "").trim();
  if (Buffer.byteLength(value, "utf8") < 40) value = story;
  if (Buffer.byteLength(value, "utf8") > 280) throw new Error("The cause story cannot be shortened safely for the on-chain summary.");
  return value;
}

/** A title and story as typed, checked to the limits Create uses. Only the title goes to the contract, which counts bytes;
 *  the story is counted in characters, like in Create, so a published story in any language can be corrected. */
export function checkedCauseV2Text(titleValue: unknown, storyValue: unknown) {
  if (typeof titleValue !== "string" || typeof storyValue !== "string") throw new Error("Cause edit details are invalid.");
  const title = titleValue.trim(), story = storyValue.trim();
  // Create refuses these too (lib/server/causeV1Drafts.ts cleanText).
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(title + story)) throw new Error("Cause edit details are invalid.");
  if (title.length < 3 || Buffer.byteLength(title, "utf8") > CAUSE_V2_TITLE_MAX) throw new Error("Use a title between 3 and 90 characters.");
  if (story.length < CAUSE_V2_STORY_MIN || story.length > CAUSE_V2_STORY_MAX)
    throw new Error("Use a story between 40 and 1,500 characters.");
  return { title, story };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const ID = /^[1-9]\d{0,19}$/;
const HASH = /^[a-f0-9]{64}$/;

function checkedCommon(value: unknown, kind: "cause_v2_edit_metadata" | "cause_v2_update_goal", isAddress: (value: string) => boolean) {
  if (!record(value)) throw new Error("The saved cause edit is invalid.");
  const p = value;
  if (p.kind !== kind || typeof p.campaignId !== "string" || !ID.test(p.campaignId) || BigInt(p.campaignId) > (1n << 64n) - 1n
    || typeof p.creator !== "string" || !isAddress(p.creator)
    || typeof p.oldHash !== "string" || !HASH.test(p.oldHash)
    || typeof p.metadataHash !== "string" || !HASH.test(p.metadataHash)
    || typeof p.metadataJson !== "string" || Buffer.byteLength(p.metadataJson, "utf8") > MAX_METADATA_BYTES
    || createHash("sha256").update(p.metadataJson).digest("hex") !== p.metadataHash
    || !record(p.snapshot)
    || typeof p.title !== "string" || Buffer.byteLength(p.title, "utf8") < 3 || Buffer.byteLength(p.title, "utf8") > 90
    || typeof p.category !== "string" || Buffer.byteLength(p.category, "utf8") < 1 || Buffer.byteLength(p.category, "utf8") > 40
    || typeof p.summary !== "string" || Buffer.byteLength(p.summary, "utf8") < 40 || Buffer.byteLength(p.summary, "utf8") > 280
    || typeof p.metadataUri !== "string" || typeof p.photoCount !== "number" || !Number.isInteger(p.photoCount)
    || p.photoCount < 3 || p.photoCount > 7)
    throw new Error("The saved cause edit is invalid.");
  const metadata = JSON.parse(p.metadataJson) as unknown;
  if (!record(metadata)) throw new Error("The saved cause edit does not match its metadata.");
  return { p: p as Record<string, unknown> & { campaignId: string; creator: string; oldHash: string; metadataHash: string;
    metadataJson: string; title: string; category: string; summary: string; metadataUri: string; photoCount: number;
    snapshot: Record<string, unknown> }, metadata };
}

/** The saved `edit_metadata` review, re-checked against its own hashed metadata before it is signed or reconciled. */
export function checkedCauseV2MetadataEdit(value: unknown, contractId: string, isAddress: (value: string) => boolean) {
  const { p, metadata } = checkedCommon(value, "cause_v2_edit_metadata", isAddress);
  if (metadata.version !== 1 || metadata.contractId !== contractId || typeof metadata.draftId !== "string"
    || metadata.title !== p.title || metadata.summary !== p.summary || metadata.category !== p.category
    || metadata.metadataUri !== p.metadataUri)
    throw new Error("The saved cause edit does not match its metadata.");
  const newCover = p.newCover === undefined ? undefined : record(p.newCover) ? p.newCover : null;
  if (newCover === null || newCover && (typeof newCover.path !== "string" || typeof newCover.url !== "string"
    || newCover.type !== "image" || newCover.mimeType !== "image/jpeg" || newCover.cover !== true
    || !Number.isSafeInteger(newCover.sizeBytes) || Number(newCover.sizeBytes) <= 0
    || typeof newCover.sha256 !== "string" || !HASH.test(newCover.sha256)
    || !Array.isArray(metadata.media) || !metadata.media.some(item => record(item) && item.url === newCover.url && item.cover === true)))
    throw new Error("The saved cause cover does not match its metadata.");
  return { ...p, newCover };
}

/**
 * The saved `update_goal` review: the new net goal is the only stage, in the metadata and in the call. `asset` is the
 * deployment's: an XLM goal publishes `netStroops` and `amountStroops`; a USDC goal publishes `{ asset: "USDC", units }`
 * and `amountUnits`, with units exactly `goalUsdCents × 100,000` (PR-08). A review of the other asset is refused.
 */
export function checkedCauseV2GoalEdit(value: unknown, contractId: string, isAddress: (value: string) => boolean,
  asset: "XLM" | "USDC" = "XLM") {
  const { p, metadata } = checkedCommon(value, "cause_v2_update_goal", isAddress);
  const goal = record(metadata.goal) ? metadata.goal : null;
  const stages = Array.isArray(metadata.stages) ? metadata.stages : [];
  const usdc = asset === "USDC";
  if (typeof p.goalStroops !== "string" || !/^[1-9]\d{0,18}$/.test(p.goalStroops)
    || typeof p.goalUsdCents !== "number" || !Number.isSafeInteger(p.goalUsdCents) || p.goalUsdCents < 100
    || (usdc ? p.asset !== "USDC" : p.asset !== undefined)
    || metadata.version !== 1 || metadata.contractId !== contractId || metadata.recurring !== false
    || metadata.title !== p.title || metadata.category !== p.category || metadata.summary !== p.summary
    || metadata.metadataUri !== p.metadataUri || goal?.usdCents !== p.goalUsdCents
    || (usdc ? goal?.asset !== "USDC" || goal.units !== p.goalStroops || BigInt(p.goalUsdCents) * 100_000n !== BigInt(p.goalStroops)
      : goal?.netStroops !== p.goalStroops)
    || stages.length !== 1 || !record(stages[0]) || stages[0][usdc ? "amountUnits" : "amountStroops"] !== p.goalStroops)
    throw new Error("The saved goal does not match its metadata.");
  return p as typeof p & { goalStroops: string; goalUsdCents: number };
}
