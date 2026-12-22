import "server-only";

import { createHash } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import type { CauseV5Campaign } from "@/lib/cause-campaign-v5";
import { parseCauseV5Campaign } from "@/lib/cause-campaign-v5";
import { usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { requireCauseDeployment } from "@/lib/server/causeDeployments";
import type { CreateTerms } from "@/lib/server/causeV5Attestation";
import { record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { callOutcome } from "@/lib/server/causeV5Withdrawals";
import { markCauseV1Failed, markCauseV1Published, publishCauseV1BeneficiaryProofs, type readCauseV1PublishDraft } from "@/lib/server/causeV1Drafts";
import { CONFIRMATION_INTENT_TTL_SECONDS } from "@/lib/confirmation-intent";
import { HORIZON, readContract, sc, txLink } from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * Launching a Cause v5 cause, behind app/cause-v5-create-actions.ts. It uses the same drafts and photos as every cause
 * before it (lib/server/causeV1Drafts.ts). What is new: the cause names its own cause wallet, the server signs a create
 * permit, and there are no payout stages. The metadata JSON is the one source of the launch's terms: its hash goes on
 * Stellar, and Confirm builds the call from that same saved text.
 */

type PublishDraft = Extract<Awaited<ReturnType<typeof readCauseV1PublishDraft>>, { ok: true }>;

/** A sentence the organizer may read. Anything else is logged and answered with a general one. */
export class LaunchRefusal extends Error {}

/** What Confirm and "check again" answer, in the shape the Create wizard already reads. */
export type CauseV5LaunchResult =
  | { ok: true; campaignId: string; routeId: string; hash: string; link: string; draftId: string; pending?: undefined }
  | { ok: false; pending: true; hash: string; link: string; error: string }
  | { ok: false; pending?: undefined; error: string };

const DAY = 86_400n;
const MAX_I64 = (1n << 63n) - 1n;
/** The review is confirmed within its own two minutes and lands within its envelope's: a day exactly could be refused. */
const DEADLINE_MARGIN_SECONDS = 600n;
export const LAUNCH_PENDING = "Cause launch is still being confirmed. Do not submit it again.";
const DRAFTS = "cause_campaign_v2_drafts";

const siteUrl = (path: string) => new URL(path, new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://salapi.app").origin).href;
const bytes = (value: string) => Buffer.byteLength(value, "utf8");
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** The start of the story, cut between characters, for the contract's 280 bytes. */
function summaryOf(story: string): string {
  let cut = "";
  for (const character of story) { if (bytes(cut + character) > 280) break; cut += character; }
  const trimmed = cut.trim();
  return bytes(trimmed) < 40 ? cut : trimmed;
}

/** When this cause stops taking gifts, or why it cannot launch. Asked before a cause wallet is made for it. */
export function launchDeadline(form: PublishDraft["formData"], now: bigint): bigint {
  if (form.recurring) throw new LaunchRefusal("Recurring causes are not available here yet. Choose one time.");
  const deadline = BigInt(Date.parse(form.fundingDeadline)) / 1000n;
  if (deadline < now + DAY + DEADLINE_MARGIN_SECONDS || deadline > now + 365n * DAY)
    throw new LaunchRefusal("The funding end time must be 1–365 days from now. Choose a later date.");
  return deadline;
}

/**
 * The public JSON of one launch. \`now\` is the contract's clock. Who the cause helps stays part of its story, but the
 * contract pays nobody by name: the money leaves through the cause's own wallet to the organizer's exchange.
 */
export function launchMetadata(draft: PublishDraft, causeWallet: string, now: bigint): { json: string; hash: string } {
  const form = draft.formData, deadline = launchDeadline(form, now);
  const json = JSON.stringify({
    version: 5, draftId: draft.draftId, contractId: draft.contractId,
    metadataUri: siteUrl(`/api/public/${requireCauseDeployment("v5").apiNamespace}/metadata/${draft.draftId}`),
    title: form.title, category: form.category, summary: summaryOf(form.story), story: form.story,
    organizer: { wallet: draft.creatorWallet, username: form.payout }, causeWallet,
    beneficiary: { kind: form.beneficiaryKind, name: form.beneficiaryName, location: form.location, about: form.about, links: form.links },
    goal: { asset: "USDC", units: usdCentsToUsdcUnits(BigInt(form.goalCents)).toString(), usdCents: form.goalCents },
    fundingDeadline: deadline.toString(), organizerFeeBps: form.organizerFeeBps,
    media: draft.media.map(item => ({ url: item.url, type: item.type, mimeType: item.mimeType, sizeBytes: item.sizeBytes, sha256: item.sha256,
      cover: item.cover === true, ...(item.width ? { width: item.width } : {}), ...(item.height ? { height: item.height } : {}) })),
    beneficiaryProofs: draft.proofs.map(item => ({ url: item.url, mimeType: item.mimeType, sizeBytes: item.sizeBytes, sha256: item.sha256 })),
    ...(form.budget.length ? { budget: form.budget } : {}), ...(form.partner ? { partner: form.partner } : {}),
    publicContentNotice: "Cause photos, beneficiary details, and beneficiary proof files are public.",
  });
  return { json, hash: sha256(json) };
}

/** The contract call a saved metadata JSON stands for, held to the contract's own limits. Throws when any of it is off. */
export function launchTerms(json: string, hash: string, contractId: string, testnetWaiver: boolean): CreateTerms {
  const raw: unknown = sha256(json) === hash ? JSON.parse(json) : null;
  if (!record(raw) || raw.version !== 5 || raw.contractId !== contractId || !record(raw.organizer) || !record(raw.goal) || !Array.isArray(raw.media))
    throw new Error("The saved Cause v5 metadata is invalid.");
  const text = (value: unknown, min: number, max: number): string => {
    if (typeof value !== "string" || bytes(value) < min || bytes(value) > max) throw new Error("The saved Cause v5 metadata is invalid.");
    return value;
  };
  const whole = (value: unknown): bigint => BigInt(/^[1-9]\d{0,18}$/.test(text(value, 1, 19)) ? value as string : "0");
  const account = (value: unknown): string => {
    if (!StrKey.isValidEd25519PublicKey(text(value, 56, 56))) throw new Error("The saved Cause v5 metadata is invalid.");
    return value as string;
  };
  const photoCount = raw.media.filter(item => record(item) && item.type === "image").length;
  const terms: CreateTerms = { contractId, creator: account(raw.organizer.wallet), causeWallet: account(raw.causeWallet), token: requireCauseDeployment("v5").tokenSac,
    organizerFeeBps: typeof raw.organizerFeeBps === "number" ? raw.organizerFeeBps : -1, goal: whole(raw.goal.units), deadline: whole(raw.fundingDeadline),
    title: text(raw.title, 3, 90), category: text(raw.category, 1, 40), summary: text(raw.summary, 40, 280), metadataUri: text(raw.metadataUri, 1, 512),
    metadataHash: hash, photoCount, testnetWaiver };
  if (terms.creator === terms.causeWallet || terms.goal < 1n || terms.goal > MAX_I64 || terms.deadline < 1n || photoCount < 3 || photoCount > 7
    || terms.organizerFeeBps < 0 || terms.organizerFeeBps > 500 || terms.organizerFeeBps % 50 !== 0) throw new Error("The saved Cause v5 metadata is invalid.");
  return terms;
}

/**
 * Whether the account answers to its own key alone. The server signs every withdrawal, proof and claim of this cause
 * with that key, so a second signer could act on the cause behind the app's back. Null when Horizon could not say.
 */
export async function onlyOwnKey(address: string): Promise<boolean | null> {
  try {
    const response = await fetch(`${HORIZON}/accounts/${address}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6_000) });
    const account: unknown = response.ok ? await response.json() : null;
    if (!record(account) || account.account_id !== address || !Array.isArray(account.signers) || !record(account.thresholds)) return null;
    const [signer] = account.signers as unknown[], { thresholds } = account;
    const weight = record(signer) && signer.key === address && typeof signer.weight === "number" ? signer.weight : 0;
    return account.signers.length === 1 && weight > 0
      && ["low_threshold", "med_threshold", "high_threshold"].every(name => typeof thresholds[name] === "number" && thresholds[name] <= weight);
  } catch { return null; }
}

export type LaunchRow = { ownerId: string; draftId: string; contractId: string; wallet: string; status: string; hash: string | null;
  metadataHash: string | null; campaignId: string | null; createdAt: bigint; updatedAt: bigint };

/** This owner's Cause v5 draft as the launch sees it. Null when there is none. */
export async function readLaunch(ownerId: string, draftId: unknown): Promise<LaunchRow | null> {
  const { contractId } = requireCauseDeployment("v5");
  if (!contractId || typeof draftId !== "string" || !/^[0-9a-f-]{36}$/i.test(draftId)) return null;
  const { data, error } = await createSupabaseAdmin().from(DRAFTS)
    .select("creator_wallet,status,transaction_hash,metadata_hash,campaign_id,created_at,updated_at")
    .eq("draft_id", draftId).eq("owner_id", ownerId).eq("contract_id", contractId).abortSignal(AbortSignal.timeout(4_000)).maybeSingle();
  if (error) throw new Error("The cause draft could not be read.");
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const text = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value) ? value : null;
  const seconds = (value: unknown) => BigInt(Date.parse(String(value))) / 1000n;
  return { ownerId, draftId, contractId, wallet: String(row.creator_wallet), status: String(row.status), hash: text(row.transaction_hash, /^[a-f0-9]{64}$/),
    metadataHash: text(row.metadata_hash, /^[a-f0-9]{64}$/), campaignId: text(row.campaign_id, /^[1-9]\d{0,19}$/),
    createdAt: seconds(row.created_at), updatedAt: seconds(row.updated_at) };
}

/**
 * Whether this owner has a Cause v5 cause that is live or on its way. The server signs its withdrawals, proofs and claims
 * with the wallet's own key, so that wallet must not move to a passkey. Throws when it could not be read.
 */
export async function hasLaunchedCauseV5(ownerId: string): Promise<boolean> {
  const { contractId } = requireCauseDeployment("v5");
  // Asked whatever the switch says: a cause launched before it moved back still holds donors' money.
  if (!contractId) return false;
  // ponytail: a cause that is closed and paid out blocks the move too; ask the contract for its state if that ever matters.
  const { data, error } = await createSupabaseAdmin().from(DRAFTS).select("status,transaction_hash").eq("owner_id", ownerId)
    .eq("contract_id", contractId).abortSignal(AbortSignal.timeout(4_000));
  if (error || !Array.isArray(data)) throw new Error("The organizer's causes could not be read.");
  return data.some(row => typeof row.transaction_hash === "string" && row.status !== "failed");
}

/** Whether Home lists this account's own causes. Nobody's while the switch is off, and then nothing is read. */
export async function homeListsOwnCauses(ownerId: string | null): Promise<boolean> {
  if (!ownerId || causeV5Phase() === "off") return false;
  return hasLaunchedCauseV5(ownerId).catch(() => false);
}

const PAGE = 20, MAX_PAGES = 10;

/**
 * The cause this draft became, looked for on the contract itself: newest first, back to when the draft was made. A cause
 * wallet belongs to one draft, and no cause exists without the server's permit for it, so its address says which one.
 */
async function launchedCause(contractId: string, causeWallet: string, since: bigint): Promise<CauseV5Campaign | null> {
  // ponytail: reads at most 200 causes. Newer ones than that since the draft was made leave the launch "checking".
  for (let before = 0n, page = 0; page < MAX_PAGES; page++) {
    const rows = await readContract(contractId, "campaigns", [sc.u64(before), sc.u32(PAGE)]);
    if (!Array.isArray(rows)) throw new Error("The Cause v5 list is unavailable.");
    const causes = rows.map(parseCauseV5Campaign), found = causes.find(cause => cause.causeWallet === causeWallet), last = causes.at(-1);
    if (found) return found;
    if (!last || causes.length < PAGE || last.createdAt < since) return null;
    before = last.id;
  }
  throw new Error("The Cause v5 list is too long to search.");
}

const checking = (hash: string, error = LAUNCH_PENDING): CauseV5LaunchResult => ({ ok: false, pending: true, hash, link: txLink(hash), error });

const launched = (row: LaunchRow, hash: string, campaignId: string): CauseV5LaunchResult =>
  ({ ok: true, campaignId, routeId: `v5-${campaignId}`, hash, link: txLink(hash), draftId: row.draftId });

/** The cause is on Stellar: publish its files and its page. Until both are saved the launch stays "checking", never failed. */
export async function publishLaunch(row: LaunchRow, hash: string, cause: CauseV5Campaign): Promise<CauseV5LaunchResult> {
  if (cause.creator !== row.wallet || cause.metadataHash !== row.metadataHash)
    return checking(hash, "Cause was submitted, but its public chain record did not match the saved review.");
  const id = cause.id.toString();
  const files = await publishCauseV1BeneficiaryProofs(row.ownerId, row.draftId, row.metadataHash, hash, id, row.contractId);
  const saved = files.ok ? await markCauseV1Published(row.ownerId, row.draftId, row.metadataHash, hash, id, row.contractId) : files;
  return saved.ok ? launched(row, hash, id) : checking(hash, saved.error);
}

export const LAUNCH_FAILED = "This launch did not go through, so nothing was published. Review it and launch again.";

/** What became of a launch that was sent. It asks Stellar and records the answer. It never sends anything. */
export async function settleLaunch(row: LaunchRow, causeWallet: string): Promise<CauseV5LaunchResult> {
  if (!row.hash) throw new LaunchRefusal("There is no pending cause launch to check.");
  if (row.status === "published" && row.campaignId) return launched(row, row.hash, row.campaignId);
  if (row.status === "failed") return { ok: false, error: LAUNCH_FAILED };
  // An envelope is valid for two minutes from its review, and the row was saved just before it was sent.
  const maxTime = row.updatedAt + BigInt(CONFIRMATION_INTENT_TTL_SECONDS);
  const find = () => launchedCause(row.contractId, causeWallet, row.createdAt);
  let cause = await find().catch(() => null);
  const outcome = cause ? null : await callOutcome(row.hash, maxTime, async () => (cause = await find()) !== null);
  if (cause) return publishLaunch(row, row.hash, cause);
  if (!outcome || outcome.landed) return checking(row.hash);
  await markCauseV1Failed(row.ownerId, row.draftId, row.hash, row.contractId);
  return { ok: false, error: LAUNCH_FAILED };
}
