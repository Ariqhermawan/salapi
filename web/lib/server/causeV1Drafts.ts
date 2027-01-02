import "server-only";

import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { SUPABASE_URL, supabaseAdminConfigured, supabaseOrigin } from "@/lib/supabase/env";
import { getConfirmationWallet } from "@/lib/server/confirmationIntent";
import { causeDeploymentByContract, causeV2DeploymentByContract, pinnedCauseV2ContractIds } from "@/lib/server/causeDeployments";
import { causeCampaignV1Id } from "@/lib/server/stellar";
import { causeBudgetTotal, parseCauseBudget, type CauseBudgetLine } from "@/lib/cause-budget";
import { parseCausePartner, type CausePartner } from "@/lib/cause-partner";

const TABLE = "cause_campaign_v1_drafts";
const V2_TABLE = "cause_campaign_v2_drafts";
const PUBLIC_BUCKET = "cause-campaign-v1-media";
const PRIVATE_BUCKET = "cause-campaign-v1-beneficiary-proof";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_MEDIA_FILES = 7;
const MAX_PUBLIC_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_PROOF_FILES = 5;
const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const MAX_PROOF_TOTAL_BYTES = 25 * 1024 * 1024;
const PUBLIC_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"]);
// Owner decision 9 Dec 2026: a beneficiary proof may also be one video (MP4, WebM or QuickTime, 50 MB at most).
const PROOF_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"]);
/** What a proof is stored as: a photo re-encoded to JPEG, or a video without what the phone wrote about it (as cause videos are). */
const STORED_PROOF_TYPES = new Set(["image/jpeg", "video/mp4", "video/webm", "video/quicktime"]);
const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
};
const CATEGORIES = new Set(["Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals", "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"]);
const COLUMNS = "draft_id,owner_id,contract_id,creator_wallet,beneficiary_wallet,campaign_id,status,form_data,public_media,beneficiary_proofs,metadata_json,metadata_hash,transaction_hash,public_acknowledged,created_at,updated_at,published_at";
const PUBLIC_METADATA_COLUMNS = "draft_id,contract_id,campaign_id,status,metadata_json,metadata_hash";

type FileDescriptor = { type: string; size: number };
type UploadPlan = { path: string; type: string; size: number; token?: string; kind: "image" | "video" | "proof" };
export type StoredPublicMedia = { path: string; url: string; type: "image" | "video"; mimeType: string; sizeBytes: number; sha256: string; cover?: boolean; width?: number; height?: number };
type StoredProof = { path: string; privatePath: string; url: string; mimeType: string; sizeBytes: number; sha256: string };
type CauseV1DraftForm = {
  title: string; story: string; category: string; beneficiaryKind: string; beneficiaryName: string;
  location: string; about: string; links: string; payout: string; goalCents: number; fundingDeadline: string;
  organizerFeeBps: number; recurring: boolean;
  stages: Array<{ title: string; amountCents: number; dueAt: string }>;
  /** K13: optional; [] when the organizer set none. When set, its lines add up exactly to `goalCents`. */
  budget: CauseBudgetLine[];
  /** K7: optional; null when the organizer named none. Its logo is one uploadCauseV1PartnerLogo wrote. */
  partner: CausePartner | null;
};
type PartialCauseV1DraftForm = Omit<CauseV1DraftForm, "stages"> & { stages: CauseV1DraftForm["stages"] };
type DraftRow = {
  draft_id: unknown; owner_id: unknown; contract_id: unknown; creator_wallet: unknown; beneficiary_wallet: unknown;
  campaign_id: unknown; status: unknown; form_data: unknown; public_media: unknown; beneficiary_proofs: unknown;
  metadata_json: unknown; metadata_hash: unknown; transaction_hash: unknown; public_acknowledged: unknown; updated_at?: unknown;
};

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function cleanText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new Error(`Enter ${label}.`);
  const result = value.trim();
  if (result.length < min || result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result))
    throw new Error(`Check ${label}.`);
  return result;
}

function amountCents(value: unknown, label: string): number {
  const number = typeof value === "number" ? value : typeof value === "string" && /^\d{1,9}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < 100 || number > 100_000_000_00) throw new Error(`Enter a valid ${label} of at least $1.`);
  return number;
}

function isoDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new Error(`Set ${label}.`);
  return new Date(value).toISOString();
}

function parseDraftForm(value: unknown): CauseV1DraftForm {
  const raw = object(value);
  if (!raw) throw new Error("The cause draft is invalid.");
  const title = cleanText(raw.title, "a cause title", 3, 90);
  if (new TextEncoder().encode(title).length > 90) throw new Error("Cause title is too long.");
  const story = cleanText(raw.story, "the cause story", 40, 1500);
  const category = cleanText(raw.category, "a category", 1, 40);
  if (!CATEGORIES.has(category)) throw new Error("Choose a listed cause category.");
  const beneficiaryKind = cleanText(raw.beneficiaryKind, "who the cause helps", 2, 80);
  const beneficiaryName = cleanText(raw.beneficiaryName, "the beneficiary name", 2, 80);
  const location = cleanText(raw.location, "the beneficiary location", 2, 60);
  const about = cleanText(raw.about, "how you know the beneficiary", 0, 400);
  const links = cleanText(raw.links, "the beneficiary link", 0, 240);
  if (links) {
    let url: URL;
    try { url = new URL(links); } catch { throw new Error("Enter a valid beneficiary link."); }
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Beneficiary links must use HTTPS.");
  }
  const payout = cleanText(raw.payout, "a Salapi username for the payout", 3, 32).toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(payout)) throw new Error("Use a valid 3–32 character Salapi username for the payout.");
  const goalCents = amountCents(raw.goalCents, "goal");
  const fundingDeadline = isoDate(raw.fundingDeadline, "the funding deadline");
  const organizerFeeBps = typeof raw.organizerFeeBps === "number" ? raw.organizerFeeBps : NaN;
  if (!Number.isInteger(organizerFeeBps) || organizerFeeBps < 0 || organizerFeeBps > 500 || organizerFeeBps % 50 !== 0)
    throw new Error("Choose an organizer fee in 0.5% steps, up to 5%.");
  if (typeof raw.recurring !== "boolean") throw new Error("Choose one-time or recurring funding.");
  if (!Array.isArray(raw.stages) || raw.stages.length > 6 || raw.recurring && raw.stages.length < 2
    || !raw.recurring && raw.stages.length !== 1) throw new Error("Check the cause payout stages.");
  const stages = raw.stages.map((value, index) => {
    const item = object(value);
    if (!item) throw new Error("Check the cause payout stages.");
    const title = cleanText(item.title, `the title for stage ${index + 1}`, 2, 40);
    const stageAmountCents = amountCents(item.amountCents, `goal for stage ${index + 1}`);
    const dueAt = raw.recurring ? isoDate(item.dueAt, `the due date for stage ${index + 1}`) : "1970-01-01T00:00:00.000Z";
    return { title, amountCents: stageAmountCents, dueAt };
  });
  if (stages.reduce((sum, stage) => sum + stage.amountCents, 0) !== goalCents)
    throw new Error("Payout stages must add up exactly to the goal.");
  const budget = parseCauseBudget(raw.budget);
  if (!budget) throw new Error("Check the cause budget.");
  if (budget.length && causeBudgetTotal(budget) !== goalCents) throw new Error("The budget must add up exactly to the goal.");
  return { title, story, category, beneficiaryKind, beneficiaryName, location, about, links, payout,
    goalCents, fundingDeadline, organizerFeeBps, recurring: raw.recurring, stages, budget, partner: draftPartner(raw.partner) };
}

function sanitizeDraftForm(value: unknown): PartialCauseV1DraftForm {
  const raw = object(value);
  if (!raw) throw new Error("The cause draft is invalid.");
  const text = (field: unknown, max: number, fallback = "") => {
    if (field === undefined || field === null) return fallback;
    if (typeof field !== "string") throw new Error("The cause draft is invalid.");
    const result = field.trim();
    if (result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(result))
      throw new Error("One of the cause fields is too long or contains unsupported characters.");
    return result;
  };
  const goal = typeof raw.goalCents === "number" && Number.isSafeInteger(raw.goalCents)
    && raw.goalCents >= 0 && raw.goalCents <= 10_000_000_000 ? raw.goalCents : 0;
  const stageValues = Array.isArray(raw.stages) ? raw.stages : [];
  if (stageValues.length > 6) throw new Error("The cause draft has too many payout stages.");
  const stages = stageValues.map(value => {
    const stage = object(value);
    if (!stage) throw new Error("The cause payout stage is invalid.");
    const amount = typeof stage.amountCents === "number" && Number.isSafeInteger(stage.amountCents)
      && stage.amountCents >= 0 && stage.amountCents <= 10_000_000_000 ? stage.amountCents : 0;
    return { title: text(stage.title, 40), amountCents: amount,
      dueAt: typeof stage.dueAt === "string" && Number.isFinite(Date.parse(stage.dueAt)) ? new Date(stage.dueAt).toISOString() : "" };
  });
  const category = text(raw.category, 40);
  const fee = typeof raw.organizerFeeBps === "number" && Number.isInteger(raw.organizerFeeBps)
    && raw.organizerFeeBps >= 0 && raw.organizerFeeBps <= 500 && raw.organizerFeeBps % 50 === 0 ? raw.organizerFeeBps : 0;
  const deadline = typeof raw.fundingDeadline === "string" && Number.isFinite(Date.parse(raw.fundingDeadline))
    ? new Date(raw.fundingDeadline).toISOString() : "";
  const payout = text(raw.payout, 32).toLowerCase();
  return { title: text(raw.title, 90), story: text(raw.story, 1500), category: CATEGORIES.has(category) ? category : "",
    beneficiaryKind: text(raw.beneficiaryKind, 80), beneficiaryName: text(raw.beneficiaryName, 80),
    location: text(raw.location, 60), about: text(raw.about, 400), links: text(raw.links, 240),
    payout: /^[a-z0-9_]{3,32}$/.test(payout) ? payout : "", goalCents: goal, fundingDeadline: deadline,
    organizerFeeBps: fee, recurring: typeof raw.recurring === "boolean" ? raw.recurring : false, stages,
    budget: draftBudget(raw.budget), partner: draftPartner(raw.partner) };
}

/** K7: a partner NGO is all or nothing; its logo must be one Salapi wrote to its own storage. */
function draftPartner(value: unknown): CausePartner | null {
  const partner = parseCausePartner(value, storageOrigin());
  if (partner === undefined) throw new Error("Check the partner NGO.");
  return partner;
}

function storageOrigin(): string | undefined {
  try { return new URL(SUPABASE_URL).origin; } catch { return undefined; }
}

/** Create saves only finished budget lines; launch (parseDraftForm) also checks they add up to the goal. */
function draftBudget(value: unknown): CauseBudgetLine[] {
  const budget = parseCauseBudget(value);
  if (!budget) throw new Error("Check the cause budget.");
  return budget;
}

function normalizeFileDescriptors(value: unknown, kind: "public" | "proof"): FileDescriptor[] {
  if (!Array.isArray(value) || value.length > (kind === "public" ? MAX_MEDIA_FILES : MAX_PROOF_FILES))
    throw new Error("Choose fewer cause files.");
  const set = kind === "public" ? PUBLIC_TYPES : PROOF_TYPES;
  const files = value.map(item => {
    const file = object(item);
    if (!file || typeof file.type !== "string" || !set.has(file.type) || !Number.isSafeInteger(file.size) || Number(file.size) <= 0)
      throw new Error("One of the selected files is not supported.");
    const maxSize = file.type.startsWith("video/") ? MAX_VIDEO_BYTES : kind === "proof" ? MAX_PROOF_BYTES : MAX_PUBLIC_IMAGE_BYTES;
    if (Number(file.size) > maxSize) throw new Error(file.type.startsWith("video/") ? "A video can be 50 MB at most." : "A photo is too large.");
    return { type: file.type, size: Number(file.size) };
  });
  if (kind === "public") {
    const imageCount = files.filter(file => file.type.startsWith("image/")).length;
    if (imageCount < 3 || files.filter(file => file.type.startsWith("video/")).length > 1)
      throw new Error("Add at least three photos and at most one optional video.");
    if (files.reduce((sum, file) => sum + file.size, 0) > 80 * 1024 * 1024) throw new Error("The selected files are too large together.");
  } else if (files.filter(file => file.type.startsWith("video/")).length > 1) {
    throw new Error("Add at most one proof video.");
  } else if (files.filter(file => file.type.startsWith("image/")).reduce((sum, file) => sum + file.size, 0) > MAX_PROOF_TOTAL_BYTES) {
    throw new Error("Beneficiary proof files are too large together.");
  }
  return files;
}

function ownerPaths(value: unknown, ownerId: string, draftId: string, kind: "public" | "proof"): UploadPlan[] | null {
  if (!Array.isArray(value)) return null;
  const prefix = `drafts/${ownerId}/${draftId}/`;
  const bucketKind = kind === "public" ? "image" : "proof";
  const files: UploadPlan[] = [];
  for (const item of value) {
    const raw = object(item);
    if (!raw || typeof raw.path !== "string" || !raw.path.startsWith(prefix) || typeof raw.type !== "string"
      || !Number.isSafeInteger(raw.size) || typeof raw.kind !== "string") return null;
    const basename = raw.path.slice(prefix.length);
    if (!new RegExp(`^[0-9a-f-]{36}\\.${EXTENSION[raw.type] ?? "invalid"}$`, "i").test(basename)) return null;
    if (kind === "public" && !PUBLIC_TYPES.has(raw.type) || kind === "proof" && !PROOF_TYPES.has(raw.type)) return null;
    files.push({ path: raw.path, type: raw.type, size: Number(raw.size), kind: raw.kind === "video" ? "video" : bucketKind });
  }
  return files;
}

/** The verified files a draft row names: its public gallery (`path`) or its private proofs (`privatePath`). */
function storedPaths(value: unknown, key: "path" | "privatePath", prefix: string, types: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  const paths: string[] = [];
  for (const item of value) {
    const path = object(item)?.[key];
    if (typeof path !== "string" || !path.startsWith(prefix)) return [];
    const [fileId, extension, ...extra] = path.slice(prefix.length).split(".");
    if (!UUID.test(fileId) || extra.length || ![...types].some(type => EXTENSION[type] === extension)) return [];
    paths.push(path);
  }
  return paths;
}

function publicUrl(origin: string, path: string): string {
  const encoded = path.split("/").map(part => encodeURIComponent(part)).join("/");
  return `${origin}/storage/v1/object/public/${PUBLIC_BUCKET}/${encoded}`;
}

function validSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function publishedMedia(value: unknown, origin: string, draftId: string): StoredPublicMedia[] | null {
  if (!Array.isArray(value) || value.length < 3 || value.length > MAX_MEDIA_FILES) return null;
  const output: StoredPublicMedia[] = [];
  const prefix = `public/${draftId}/`;
  for (const item of value) {
    const raw = object(item);
    if (!raw || typeof raw.path !== "string" || !raw.path.startsWith(prefix)
      || typeof raw.url !== "string" || raw.url !== publicUrl(origin, raw.path)
      || (raw.type !== "image" && raw.type !== "video") || typeof raw.mimeType !== "string"
      || !PUBLIC_TYPES.has(raw.mimeType) || raw.type !== (raw.mimeType.startsWith("video/") ? "video" : "image")
      || !Number.isSafeInteger(raw.sizeBytes) || Number(raw.sizeBytes) <= 0 || !validSha256(raw.sha256)) return null;
    const [fileId, extension, ...extra] = raw.path.slice(prefix.length).split(".");
    if (!UUID.test(fileId) || extension !== EXTENSION[raw.mimeType] || extra.length) return null;
    output.push({ path: raw.path, url: raw.url, type: raw.type, mimeType: raw.mimeType,
      sizeBytes: Number(raw.sizeBytes), sha256: raw.sha256,
      ...(typeof raw.cover === "boolean" ? { cover: raw.cover } : {}),
      ...(Number.isSafeInteger(raw.width) ? { width: Number(raw.width) } : {}),
      ...(Number.isSafeInteger(raw.height) ? { height: Number(raw.height) } : {}) });
  }
  const photos = output.filter(item => item.type === "image");
  const covers = value.filter(item => object(item)?.cover === true);
  if (photos.length < 3 || output.filter(item => item.type === "video").length > 1 || covers.length !== 1
    || !photos.some(item => item.path === object(covers[0])?.path) || new Set(output.map(item => item.path)).size !== output.length) return null;
  return output;
}

function publishedProofs(value: unknown, origin: string, draftId: string): StoredProof[] | null {
  if (!Array.isArray(value) || value.length > MAX_PROOF_FILES) return null;
  const output: StoredProof[] = [];
  for (const item of value) {
    const raw = object(item);
    if (!raw || typeof raw.path !== "string" || !raw.path.startsWith(`proof/${draftId}/`)
      || typeof raw.privatePath !== "string" || !raw.privatePath.startsWith(`normalized/${draftId}/`)
      || typeof raw.url !== "string" || raw.url !== publicUrl(origin, raw.path)
      || typeof raw.mimeType !== "string" || !STORED_PROOF_TYPES.has(raw.mimeType)
      || !Number.isSafeInteger(raw.sizeBytes) || Number(raw.sizeBytes) <= 0 || !validSha256(raw.sha256)) return null;
    const extension = EXTENSION[raw.mimeType];
    const [publicId, publicExtension, ...publicExtra] = raw.path.slice(`proof/${draftId}/`.length).split(".");
    const [privateId, privateExtension, ...privateExtra] = raw.privatePath.slice(`normalized/${draftId}/`.length).split(".");
    if (!UUID.test(publicId) || publicExtension !== extension || publicExtra.length
      || !UUID.test(privateId) || privateExtension !== extension || privateExtra.length) return null;
    output.push({ path: raw.path, privatePath: raw.privatePath, url: raw.url, mimeType: raw.mimeType,
      sizeBytes: Number(raw.sizeBytes), sha256: raw.sha256 });
  }
  if (new Set(output.map(item => item.path)).size !== output.length
    || new Set(output.map(item => item.privatePath)).size !== output.length) return null;
  return output;
}

function imageSignature(bytes: Buffer): boolean {
  return bytes.length >= 12 && (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    || bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    || bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP");
}

function videoSignature(type: string, bytes: Buffer): boolean {
  if (type === "video/webm") return bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp";
}

const MP4_CONTAINERS = new Set(["moov", "trak"]);
const MP4_METADATA = new Set(["udta", "meta", "uuid"]);

/** An MP4 or MOV without the tags a phone writes into it (place, device, titles): those boxes become empty `free` boxes of
 *  the same size, so every offset in the file, and with it the picture and sound, stays as uploaded. */
function withoutVideoMetadata(input: Buffer): Buffer {
  const out = Buffer.from(input);
  const walk = (from: number, end: number) => {
    for (let at = from; at + 8 <= end;) {
      const type = out.toString("latin1", at + 4, at + 8);
      const long = out.readUInt32BE(at) === 1 && at + 16 <= end;
      const header = long ? 16 : 8;
      const size = long ? Number(out.readBigUInt64BE(at + 8)) : out.readUInt32BE(at) || end - at;
      if (size < header || at + size > end) return;
      if (MP4_METADATA.has(type)) {
        out.write("free", at + 4, "latin1");
        out.fill(0, at + header, at + size);
      } else if (MP4_CONTAINERS.has(type)) walk(at + header, at + size);
      at += size;
    }
  };
  walk(0, out.length);
  return out;
}

function proofSignature(type: string, bytes: Buffer): boolean {
  return type.startsWith("video/") ? videoSignature(type, bytes) : imageSignature(bytes);
}

async function walletFor(expectedOwnerId: unknown) {
  const wallet = await getConfirmationWallet();
  if (typeof expectedOwnerId !== "string" || expectedOwnerId !== wallet.ownerId)
    throw new Error("Your account changed. Refresh and try again.");
  return wallet;
}

function adminOrThrow() {
  if (!supabaseAdminConfigured()) throw new Error("Cause media storage is not configured.");
  const origin = supabaseOrigin(SUPABASE_URL);
  if (!origin) throw new Error("Cause media storage is unavailable.");
  return { admin: createSupabaseAdmin(), origin };
}

async function draftRow(draftId: string, ownerId: string, contractId: string): Promise<DraftRow> {
  const { admin } = adminOrThrow();
  const { data, error } = await admin.from(tableFor(contractId)).select(COLUMNS).eq("draft_id", draftId)
    .eq("owner_id", ownerId).eq("contract_id", contractId).maybeSingle();
  if (error || !data) throw new Error("The cause draft could not be found. Start again.");
  return data as DraftRow;
}

/** A pinned cause deployment's contract (registry, lib/server/causeDeployments.ts); Cause v1 when none is named. */
function draftContractId(value?: unknown) {
  const contractId = value === undefined ? causeCampaignV1Id() : value;
  if (typeof contractId !== "string" || !contractId || !causeDeploymentByContract(contractId))
    throw new Error("Cause deployment is not configured.");
  return contractId;
}

/** Every Cause v2-WASM deployment (v2, and v3 once pinned) shares the v2 tables; anything else is Cause v1's. */
function tableFor(contractId: string) {
  return causeDeploymentByContract(contractId)?.draftsTable === V2_TABLE ? V2_TABLE : TABLE;
}

/** The deployment a published cause edit belongs to: Cause v1 unless the caller names the Cause v2 contract. */
function publishedContractId(value?: unknown) {
  if (value !== undefined) return draftContractId(value);
  const contractId = causeCampaignV1Id();
  if (!contractId) throw new Error("Cause v1 is not configured.");
  return contractId;
}

/** New drafts one account may start in a day. Saving a draft that exists is never counted. */
const MAX_NEW_DRAFTS_PER_DAY = 30;

export async function saveCauseV1Draft(expectedOwnerId: unknown, draftIdValue: unknown, value: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    const contractId = draftContractId(contractIdValue);
    const formData = sanitizeDraftForm(value);
    const { admin } = adminOrThrow();
    let draftId: string;
    if (draftIdValue === null || draftIdValue === undefined || draftIdValue === "") {
      const { count } = await admin.from(tableFor(contractId)).select("draft_id", { count: "exact", head: true })
        .eq("owner_id", wallet.ownerId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
      if ((count ?? 0) >= MAX_NEW_DRAFTS_PER_DAY)
        throw new Error("You've started many new causes today. Continue a saved draft, or try again tomorrow.");
      const { data, error } = await admin.from(tableFor(contractId)).insert({ owner_id: wallet.ownerId, contract_id: contractId,
        creator_wallet: wallet.address, status: "draft", form_data: formData }).select("draft_id").single();
      if (error || typeof data?.draft_id !== "string" || !UUID.test(data.draft_id)) throw new Error("The cause draft could not be saved.");
      draftId = data.draft_id;
    } else {
      if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
      const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
      if (["published", "submitted"].includes(String(row.status))) throw new Error("A cause being launched or already published cannot be edited as a draft.");
      const { data, error } = await admin.from(tableFor(contractId)).update({ form_data: formData, updated_at: new Date().toISOString() })
        .eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
        .in("status", ["draft", "media_uploaded", "prepared", "failed"]).select("draft_id").maybeSingle();
      if (error || data?.draft_id !== draftIdValue) throw new Error("The cause draft could not be saved.");
      draftId = draftIdValue;
    }
    return { ok: true as const, draftId, ownerId: wallet.ownerId };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft could not be saved." };
  }
}

const PARTNER_LOGO_MAX_BYTES = 512 * 1024;

/** K7: the partner NGO's logo. The device shrinks it first (shrinkPhoto); here it becomes a 256 px square JPEG on white,
 *  so the cause page only ever shows a file Salapi wrote, with no metadata. It is public at once, as cause photos are
 *  once a cause launches: Create says so beside the picker. */
// ponytail: a replaced or abandoned logo stays in the bucket (a few KB); sweep public/<draft>/partner-* if it ever matters.
export async function uploadCauseV1PartnerLogo(expectedOwnerId: unknown, draftIdValue: unknown, data: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const file = data instanceof FormData ? data.get("logo") : null;
    if (!(file instanceof File) || !["image/jpeg", "image/png", "image/webp"].includes(file.type)
      || file.size < 1 || file.size > PARTNER_LOGO_MAX_BYTES) throw new Error("Choose a JPG, PNG or WebP logo.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || ["published", "submitted"].includes(String(row.status))) throw new Error("This account cannot upload to the cause draft.");
    const input = Buffer.from(await file.arrayBuffer());
    if (input.length !== file.size || !imageSignature(input)) throw new Error("Choose a JPG, PNG or WebP logo.");
    const logo = await sharp(input, { limitInputPixels: 40_000_000 }).rotate()
      .resize({ width: 256, height: 256, fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" })
      .jpeg({ quality: 86 }).toBuffer();
    const { admin, origin } = adminOrThrow();
    const path = `public/${draftIdValue}/partner-${randomUUID()}.jpg`;
    const uploaded = await admin.storage.from(PUBLIC_BUCKET).upload(path, logo,
      { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
    if (uploaded.error || uploaded.data?.path !== path) throw new Error("The logo could not be uploaded. Try again.");
    return { ok: true as const, logo: publicUrl(origin, path) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The logo could not be uploaded." };
  }
}

export async function createCauseV1UploadTickets(
  expectedOwnerId: unknown,
  draftIdValue: unknown,
  publicFilesValue: unknown,
  proofFilesValue: unknown,
  publicAcknowledged: unknown,
  contractIdValue?: unknown,
) {
  let ticketPaths: Array<{ bucket: string; path: string }> = [];
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    if (publicAcknowledged !== true) throw new Error("Confirm that cause photos and video will be public.");
    const publicFiles = normalizeFileDescriptors(publicFilesValue, "public");
    const proofFiles = normalizeFileDescriptors(proofFilesValue, "proof");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || ["published", "submitted"].includes(String(row.status))) throw new Error("This account cannot upload to the cause draft.");
    const { admin } = adminOrThrow();
    const previousPublic = ownerPaths(row.public_media, wallet.ownerId, draftIdValue, "public") ?? [];
    const previousProofs = ownerPaths(row.beneficiary_proofs, wallet.ownerId, draftIdValue, "proof") ?? [];
    const previousMedia = storedPaths(row.public_media, "path", `public/${draftIdValue}/`, PUBLIC_TYPES);
    const previousNormalizedProofs = storedPaths(row.beneficiary_proofs, "privatePath", `normalized/${draftIdValue}/`, STORED_PROOF_TYPES);

    const publicPlans: UploadPlan[] = publicFiles.map(file => {
      const kind = file.type.startsWith("video/") ? "video" : "image";
      return { path: `drafts/${wallet.ownerId}/${draftIdValue}/${randomUUID()}.${EXTENSION[file.type]}`, type: file.type, size: file.size, kind };
    });
    const proofPlans: UploadPlan[] = proofFiles.map(file => ({
      path: `drafts/${wallet.ownerId}/${draftIdValue}/${randomUUID()}.${EXTENSION[file.type]}`,
      type: file.type, size: file.size, kind: "proof",
    }));
    const ticket = async (bucket: string, plan: UploadPlan) => {
      const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(plan.path, { upsert: false });
      if (error || !data?.token || data.path !== plan.path) throw new Error("The cause file upload could not be prepared.");
      ticketPaths.push({ bucket, path: plan.path });
      return { path: plan.path, token: data.token, type: plan.type, size: plan.size };
    };
    const publicTickets = [];
    for (const plan of publicPlans) publicTickets.push(await ticket(PUBLIC_BUCKET, plan));
    const proofTickets = [];
    for (const plan of proofPlans) proofTickets.push(await ticket(PRIVATE_BUCKET, plan));
    const update = await admin.from(tableFor(contractId)).update({ public_media: publicPlans, beneficiary_proofs: proofPlans,
      public_acknowledged: true, status: "draft", updated_at: new Date().toISOString() })
      .eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
      // A launch that started meanwhile keeps its row and its files.
      .in("status", ["draft", "media_uploaded", "prepared", "failed"]).select("draft_id").maybeSingle();
    if (update.error || update.data?.draft_id !== draftIdValue) throw new Error("The cause files could not be attached to this draft.");
    // Delete the replaced files, staged or verified, only after their replacement
    // tickets are saved; a ticket failure must leave the previous draft usable.
    if (previousPublic.length || previousMedia.length) await admin.storage.from(PUBLIC_BUCKET)
      .remove([...previousPublic.map(file => file.path), ...previousMedia]);
    if (previousProofs.length || previousNormalizedProofs.length) await admin.storage.from(PRIVATE_BUCKET)
      .remove([...previousProofs.map(file => file.path), ...previousNormalizedProofs]);
    ticketPaths = [];
    return { ok: true as const, publicTickets, proofTickets };
  } catch (error) {
    if (ticketPaths.length) {
      const { admin } = adminOrThrow();
      await Promise.all([PUBLIC_BUCKET, PRIVATE_BUCKET].map(bucket => {
        const paths = ticketPaths.filter(item => item.bucket === bucket).map(item => item.path);
        return paths.length ? admin.storage.from(bucket).remove(paths) : Promise.resolve(null);
      }));
    }
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause files could not be prepared." };
  }
}

export async function finalizeCauseV1Media(expectedOwnerId: unknown, draftIdValue: unknown, coverIndex: unknown, contractIdValue?: unknown) {
  const createdPublicPaths: string[] = [];
  const createdPrivateProofPaths: string[] = [];
  let persistenceAttempted = false;
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue) || !Number.isInteger(coverIndex)) throw new Error("The cause upload is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || row.public_acknowledged !== true || ["published", "submitted"].includes(String(row.status)))
      throw new Error("This account cannot finalize the cause files.");
    const publicPlans = ownerPaths(row.public_media, wallet.ownerId, draftIdValue, "public");
    const proofPlans = ownerPaths(row.beneficiary_proofs, wallet.ownerId, draftIdValue, "proof");
    if (!publicPlans || !proofPlans || publicPlans.filter(file => file.kind === "image").length < 3
      || publicPlans.filter(file => file.kind === "video").length > 1 || Number(coverIndex) < 0
      || Number(coverIndex) >= publicPlans.filter(file => file.kind === "image").length)
      throw new Error("Add at least three photos and choose a cover photo.");
    const { admin, origin } = adminOrThrow();
    const outputMedia: StoredPublicMedia[] = [];
    const stagingPublicPaths: string[] = [];
    for (const plan of publicPlans) {
      const result = await admin.storage.from(PUBLIC_BUCKET).download(plan.path);
      if (result.error || !result.data || result.data.size !== plan.size || result.data.type !== plan.type)
        throw new Error("A cause photo or video could not be verified. Upload the files again.");
      const input = Buffer.from(await result.data.arrayBuffer());
      if (input.length !== plan.size) throw new Error("A cause photo or video could not be verified.");
      stagingPublicPaths.push(plan.path);
      if (plan.kind === "image") {
        if (!imageSignature(input)) throw new Error("A cause photo is not a supported image.");
        const normalized = await sharp(input, { limitInputPixels: 40_000_000 })
          .rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
        const path = `public/${draftIdValue}/${randomUUID()}.jpg`;
        const uploaded = await admin.storage.from(PUBLIC_BUCKET).upload(path, normalized.data,
          { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
        if (uploaded.error || uploaded.data?.path !== path) throw new Error("A cause photo could not be published.");
        createdPublicPaths.push(path);
        outputMedia.push({ path, url: publicUrl(origin, path), type: "image", mimeType: "image/jpeg",
          sizeBytes: normalized.data.byteLength, sha256: createHash("sha256").update(normalized.data).digest("hex"),
          width: normalized.info.width, height: normalized.info.height });
      } else {
        if (!videoSignature(plan.type, input)) throw new Error("A cause video is not a supported MP4, WebM, or QuickTime file.");
        const video = withoutVideoMetadata(input);
        const path = `public/${draftIdValue}/${randomUUID()}.${EXTENSION[plan.type]}`;
        const uploaded = await admin.storage.from(PUBLIC_BUCKET).upload(path, video,
          { contentType: plan.type, cacheControl: "31536000", upsert: false });
        if (uploaded.error || uploaded.data?.path !== path) throw new Error("A cause video could not be published.");
        createdPublicPaths.push(path);
        outputMedia.push({ path, url: publicUrl(origin, path), type: "video", mimeType: plan.type,
          sizeBytes: video.byteLength, sha256: createHash("sha256").update(video).digest("hex") });
      }
    }
    const outputProofs: StoredProof[] = [];
    const stagingProofPaths: string[] = [];
    for (const plan of proofPlans) {
      const result = await admin.storage.from(PRIVATE_BUCKET).download(plan.path);
      if (result.error || !result.data || result.data.size !== plan.size || result.data.type !== plan.type)
        throw new Error("A beneficiary proof could not be verified. Upload the files again.");
      const input = Buffer.from(await result.data.arrayBuffer());
      if (input.length !== plan.size || !PROOF_TYPES.has(plan.type) || !proofSignature(plan.type, input))
        throw new Error("A beneficiary proof file is not valid.");
      stagingProofPaths.push(plan.path);
      // A photo is re-encoded to JPEG, which drops its metadata. A video keeps its picture and sound as uploaded.
      const video = plan.type.startsWith("video/");
      const stored = video ? withoutVideoMetadata(input) : await sharp(input, { limitInputPixels: 40_000_000 })
        .rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82 }).toBuffer();
      const mimeType = video ? plan.type : "image/jpeg";
      const path = `proof/${draftIdValue}/${randomUUID()}.${EXTENSION[mimeType]}`;
      const privatePath = `normalized/${draftIdValue}/${randomUUID()}.${EXTENSION[mimeType]}`;
      const uploaded = await admin.storage.from(PRIVATE_BUCKET).upload(privatePath, stored,
        { contentType: mimeType, cacheControl: "0", upsert: false });
      if (uploaded.error || uploaded.data?.path !== privatePath) throw new Error("A beneficiary proof could not be saved privately.");
      createdPrivateProofPaths.push(privatePath);
      outputProofs.push({ path, privatePath, url: publicUrl(origin, path), mimeType, sizeBytes: stored.byteLength,
        sha256: createHash("sha256").update(stored).digest("hex") });
    }
    const photos = outputMedia.filter(item => item.type === "image");
    const media = outputMedia.map(item => ({ ...item, cover: item.type === "image" && photos.indexOf(item) === Number(coverIndex) }));
    persistenceAttempted = true;
    const { data, error } = await admin.from(tableFor(contractId)).update({ public_media: media, beneficiary_proofs: outputProofs,
      status: "media_uploaded", updated_at: new Date().toISOString() }).eq("draft_id", draftIdValue)
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
      // Checking the files takes a while: a launch that started meanwhile keeps its row and its files.
      .in("status", ["draft", "media_uploaded", "prepared", "failed"]).select("draft_id").maybeSingle();
    if (!error && !data) persistenceAttempted = false;
    if (error || data?.draft_id !== draftIdValue) throw new Error("Cause media verification could not be saved. Refresh the draft.");
    await Promise.all([
      stagingPublicPaths.length ? admin.storage.from(PUBLIC_BUCKET).remove(stagingPublicPaths) : Promise.resolve(null),
      stagingProofPaths.length ? admin.storage.from(PRIVATE_BUCKET).remove(stagingProofPaths) : Promise.resolve(null),
    ]);
    return { ok: true as const, media, photoCount: photos.length, proofCount: outputProofs.length };
  } catch (error) {
    // Preserve uploaded outputs after an ambiguous database response; retries can
    // reconcile the draft without risking public assets referenced by a row.
    if (!persistenceAttempted) {
      try {
        const { admin } = adminOrThrow();
        await Promise.all([
          createdPublicPaths.length ? admin.storage.from(PUBLIC_BUCKET).remove(createdPublicPaths) : Promise.resolve(null),
          createdPrivateProofPaths.length ? admin.storage.from(PRIVATE_BUCKET).remove(createdPrivateProofPaths) : Promise.resolve(null),
        ]);
      } catch { /* best-effort orphan cleanup */ }
    }
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause media could not be verified." };
  }
}

function proofBytesMatch(value: Blob | null | undefined, proof: StoredProof) {
  return !!value && value.type === proof.mimeType && value.size === proof.sizeBytes;
}

async function proofObjectMatches(bucket: { download(path: string): Promise<{ data: Blob | null; error: unknown }> },
  path: string, proof: StoredProof) {
  const { data, error } = await bucket.download(path);
  if (error || !data || !proofBytesMatch(data, proof)) return false;
  const bytes = Buffer.from(await data.arrayBuffer());
  return bytes.length === proof.sizeBytes && proofSignature(proof.mimeType, bytes)
    && createHash("sha256").update(bytes).digest("hex") === proof.sha256;
}

/** Publishes beneficiary proof only after the caller has verified the confirmed create transaction. */
export async function publishCauseV1BeneficiaryProofs(expectedOwnerId: unknown, draftIdValue: unknown,
  metadataHashValue: unknown, transactionHashValue: unknown, campaignIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue) || !validSha256(metadataHashValue)
      || !validSha256(transactionHashValue) || typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Cause proof publication is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || !["submitted", "published"].includes(String(row.status))
      || row.metadata_hash !== metadataHashValue || row.transaction_hash !== transactionHashValue
      || row.status === "published" && row.campaign_id !== campaignIdValue
      || typeof row.metadata_json !== "string"
      || createHash("sha256").update(row.metadata_json).digest("hex") !== metadataHashValue)
      throw new Error("The confirmed cause proof no longer matches its saved draft.");
    const { admin, origin } = adminOrThrow();
    const proofs = publishedProofs(row.beneficiary_proofs, origin, draftIdValue);
    if (!proofs) throw new Error("Beneficiary proof needs to be uploaded again.");
    const metadata = object(JSON.parse(row.metadata_json));
    const proofManifest = metadata?.beneficiaryProofs;
    if (!Array.isArray(proofManifest) || proofManifest.length !== proofs.length
      || proofs.some((proof, index) => {
        const item = object(proofManifest[index]);
        return !item || item.url !== proof.url || item.mimeType !== proof.mimeType
          || item.sizeBytes !== proof.sizeBytes || item.sha256 !== proof.sha256;
      })) throw new Error("The beneficiary proof manifest changed.");

    const privateBucket = admin.storage.from(PRIVATE_BUCKET);
    const publicBucket = admin.storage.from(PUBLIC_BUCKET);
    for (const proof of proofs) {
      const privateResult = await privateBucket.download(proof.privatePath);
      const privateBytes = privateResult.error || !proofBytesMatch(privateResult.data, proof)
        ? null : Buffer.from(await privateResult.data.arrayBuffer());
      const privateMatches = privateBytes !== null && privateBytes.length === proof.sizeBytes
        && proofSignature(proof.mimeType, privateBytes) && createHash("sha256").update(privateBytes).digest("hex") === proof.sha256;
      if (!privateMatches) throw new Error("A saved beneficiary proof could not be verified.");

      if (!await proofObjectMatches(publicBucket, proof.path, proof)) {
        const uploaded = await publicBucket.upload(proof.path, privateBytes,
          { contentType: proof.mimeType, cacheControl: "31536000", upsert: false });
        // Another confirmed retry may have created the same immutable object.
        if (uploaded.error || uploaded.data?.path !== proof.path) {
          if (!await proofObjectMatches(publicBucket, proof.path, proof))
            throw new Error("A beneficiary proof could not be published.");
        }
      }
      if (!await proofObjectMatches(publicBucket, proof.path, proof))
        throw new Error("A beneficiary proof could not be verified after publication.");
    }
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Beneficiary proof could not be published." };
  }
}

export async function readOwnedCauseV1Draft(expectedOwnerId: unknown, draftIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address) throw new Error("This account cannot access the cause draft.");
    const { admin, origin } = adminOrThrow();
    const storedProofs = publishedProofs(row.beneficiary_proofs, origin, draftIdValue);
    const beneficiaryProofs = storedProofs ? await Promise.all(storedProofs.map(async proof => {
      const { data, error } = await admin.storage.from(PRIVATE_BUCKET).createSignedUrl(proof.privatePath, 300);
      if (error || !data?.signedUrl) throw new Error("The beneficiary proof preview is unavailable.");
      return { url: data.signedUrl, mimeType: proof.mimeType, sizeBytes: proof.sizeBytes, sha256: proof.sha256 };
    })) : row.beneficiary_proofs;
    return { ok: true as const, draftId: draftIdValue, formData: row.form_data, publicMedia: row.public_media,
      beneficiaryProofs,
      beneficiaryProofCount: Array.isArray(row.beneficiary_proofs) ? row.beneficiary_proofs.length : 0,
      status: row.status, campaignId: row.campaign_id,
      transactionHash: validSha256(row.transaction_hash) ? row.transaction_hash : null };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft is unavailable." };
  }
}

/** Published organizer metadata can only be edited by its original wallet. */
export async function readOwnedPublishedCauseV1Metadata(expectedOwnerId: unknown, campaignIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("The cause is unavailable.");
    const contractId = publishedContractId(contractIdValue);
    const { admin, origin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).select(`${PUBLIC_METADATA_COLUMNS},public_media,owner_id,creator_wallet`)
      .eq("contract_id", contractId).eq("campaign_id", campaignIdValue).eq("status", "published")
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).maybeSingle();
    const metadata = publishedMetadata(data, contractId);
    const media = data && publishedMedia((data as Record<string, unknown>).public_media, origin, metadata?.draftId ?? "");
    if (error || !metadata || metadata.campaignId !== campaignIdValue || !media)
      throw new Error("Published cause details could not be verified.");
    return { ok: true as const, ...metadata, media, ownerId: wallet.ownerId, walletAddress: wallet.address };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Published cause details are unavailable." };
  }
}

export async function createCauseV1CoverEditTicket(expectedOwnerId: unknown, campaignIdValue: unknown,
  fileTypeValue: unknown, fileSizeValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n
      || (fileTypeValue !== "image/jpeg" && fileTypeValue !== "image/png")
      || !Number.isSafeInteger(fileSizeValue) || Number(fileSizeValue) < 1 || Number(fileSizeValue) > MAX_PUBLIC_IMAGE_BYTES)
      throw new Error("Choose a JPG or PNG photo up to 10 MB.");
    const contractId = publishedContractId(contractIdValue);
    const { admin, origin } = adminOrThrow();
    const row = await draftRowForCampaign(admin, campaignIdValue, wallet.ownerId, wallet.address, contractId);
    const metadata = publishedMetadata(row, contractId);
    if (!metadata || !publishedMedia(row.public_media, origin, metadata.draftId))
      throw new Error("Published cause details could not be verified.");
    const path = `edits/${wallet.ownerId}/${metadata.draftId}/${randomUUID()}.${EXTENSION[fileTypeValue]}`;
    const { data, error } = await admin.storage.from(PUBLIC_BUCKET).createSignedUploadUrl(path, { upsert: false });
    if (error || !data?.token || data.path !== path) throw new Error("The cause cover upload could not be prepared.");
    return { ok: true as const, path, token: data.token, type: fileTypeValue, size: Number(fileSizeValue) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause cover upload could not be prepared." };
  }
}

export async function finalizeCauseV1CoverEdit(expectedOwnerId: unknown, campaignIdValue: unknown,
  pathValue: unknown, fileTypeValue: unknown, fileSizeValue: unknown, contractIdValue?: unknown) {
  let publishedPath = "";
  let stagingPath = "";
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n || typeof pathValue !== "string"
      || (fileTypeValue !== "image/jpeg" && fileTypeValue !== "image/png")
      || !Number.isSafeInteger(fileSizeValue) || Number(fileSizeValue) < 1 || Number(fileSizeValue) > MAX_PUBLIC_IMAGE_BYTES)
      throw new Error("The cause cover upload is invalid.");
    const contractId = publishedContractId(contractIdValue);
    const { admin, origin } = adminOrThrow();
    const row = await draftRowForCampaign(admin, campaignIdValue, wallet.ownerId, wallet.address, contractId);
    const metadata = publishedMetadata(row, contractId);
    const current = metadata && publishedMedia(row.public_media, origin, metadata.draftId);
    if (!metadata || !current) throw new Error("Published cause details could not be verified.");
    const prefix = "edits/" + wallet.ownerId + "/" + metadata.draftId + "/";
    const filename = pathValue.startsWith(prefix) ? pathValue.slice(prefix.length) : "";
    const extension = fileTypeValue === "image/jpeg" ? "jpg" : "png";
    if (!new RegExp("^[0-9a-f-]{36}\\." + extension + "$", "i").test(filename))
      throw new Error("The cause cover upload is invalid.");
    stagingPath = pathValue;
    const staged = await admin.storage.from(PUBLIC_BUCKET).download(stagingPath);
    if (staged.error || !staged.data || staged.data.size !== fileSizeValue || staged.data.type !== fileTypeValue)
      throw new Error("The cause cover could not be verified. Select the photo again.");
    const input = Buffer.from(await staged.data.arrayBuffer());
    if (input.length !== fileSizeValue || !imageSignature(input)) throw new Error("The cause cover is not a supported image.");
    const normalized = await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
    publishedPath = "public/" + metadata.draftId + "/" + randomUUID() + ".jpg";
    const uploaded = await admin.storage.from(PUBLIC_BUCKET).upload(publishedPath, normalized.data,
      { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
    if (uploaded.error || uploaded.data?.path !== publishedPath) throw new Error("The new cause cover could not be published.");
    const replacement: StoredPublicMedia = { path: publishedPath, url: publicUrl(origin, publishedPath), type: "image",
      mimeType: "image/jpeg", sizeBytes: normalized.data.byteLength,
      sha256: createHash("sha256").update(normalized.data).digest("hex"), cover: true,
      width: normalized.info.width, height: normalized.info.height };
    const previousCover = current.find(item => item.cover);
    if (!previousCover) throw new Error("The current cause cover could not be verified.");
    const media = current.map(item => item.cover ? replacement : item);
    if (!publishedMedia(media, origin, metadata.draftId)) throw new Error("The new cause cover could not be verified.");
    await admin.storage.from(PUBLIC_BUCKET).remove([stagingPath]);
    return { ok: true as const, media, previousCoverPath: previousCover.path, newCoverPath: publishedPath };
  } catch (error) {
    try {
      const { admin } = adminOrThrow();
      if (stagingPath) await admin.storage.from(PUBLIC_BUCKET).remove([stagingPath]);
      if (publishedPath) await admin.storage.from(PUBLIC_BUCKET).remove([publishedPath]);
    } catch { /* best-effort cleanup of an unlinked upload */ }
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause cover could not be verified." };
  }
}

/** The same for a cover that came with a Server Action (Cause v5): staged by the server itself, then checked and published. */
export async function publishCauseV1CoverEdit(ownerId: string, campaignId: string, draftId: string, file: File, contractId: string) {
  const extension = file.type === "image/jpeg" || file.type === "image/png" ? EXTENSION[file.type] : null;
  if (!extension) return { ok: false as const, error: "Choose a JPG or PNG photo up to 10 MB." };
  const path = `edits/${ownerId}/${draftId}/${randomUUID()}.${extension}`;
  const { error } = await adminOrThrow().admin.storage.from(PUBLIC_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) return { ok: false as const, error: "The cause cover could not be uploaded. Try again." };
  return finalizeCauseV1CoverEdit(ownerId, campaignId, path, file.type, file.size, contractId);
}

export async function discardCauseV1CoverEditAsset(expectedOwnerId: unknown, campaignIdValue: unknown, pathValue: unknown, contractIdValue?: unknown) {
  return discardStepCover(walletFor(expectedOwnerId), campaignIdValue, pathValue, contractIdValue);
}

/** The same with nobody signed in, for the photo of a saved edit that never landed (lib/server/causeV5Operations.ts). It asks nobody
 *  who they are, so `owner` is only ever the owner and wallet on the saved step. */
export async function discardStepCover(owner: { ownerId: string; address: string } | ReturnType<typeof walletFor>, campaignIdValue: unknown, pathValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await owner;
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || typeof pathValue !== "string") throw new Error("Cause cover cleanup is invalid.");
    const contractId = publishedContractId(contractIdValue);
    const { admin, origin } = adminOrThrow();
    const row = await draftRowForCampaign(admin, campaignIdValue, wallet.ownerId, wallet.address, contractId);
    const metadata = publishedMetadata(row, contractId);
    if (!metadata) throw new Error("Cause cover cleanup is invalid.");
    const stagingPrefix = "edits/" + wallet.ownerId + "/" + metadata.draftId + "/";
    const publicPrefix = "public/" + metadata.draftId + "/";
    const stagingName = pathValue.startsWith(stagingPrefix) ? pathValue.slice(stagingPrefix.length) : "";
    const publicName = pathValue.startsWith(publicPrefix) ? pathValue.slice(publicPrefix.length) : "";
    const validStaging = /^[0-9a-f-]{36}\.(jpg|png)$/i.test(stagingName);
    const validPublic = /^[0-9a-f-]{36}\.jpg$/i.test(publicName)
      && !(publishedMedia(row.public_media, origin, metadata.draftId) ?? []).some(item => item.path === pathValue);
    if (!validStaging && !validPublic) throw new Error("Cause cover cleanup is invalid.");
    const { error } = await admin.storage.from(PUBLIC_BUCKET).remove([pathValue]);
    if (error) throw new Error("The unlinked cause photo could not be cleaned up.");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause cover cleanup failed." };
  }
}

/** Switch the served metadata only after the matching edit is confirmed on-chain. */
export async function saveEditedPublishedCauseV1Metadata(expectedOwnerId: unknown, campaignIdValue: unknown,
  expectedHash: unknown, metadataJsonValue: unknown, metadataHashValue: unknown, mediaValue?: unknown, contractIdValue?: unknown) {
  return saveLandedCauseMetadata(walletFor(expectedOwnerId), campaignIdValue, expectedHash, metadataJsonValue, metadataHashValue, mediaValue, contractIdValue);
}

/** The same with nobody signed in, for an edit its organizer already signed and Stellar already has (lib/server/causeV5Edit.ts).
 *  It asks nobody who they are, so never call it with anything a request sent: `owner` is the owner on the saved step and the
 *  cause's creator on Stellar, and the caller has just read `metadataHashValue` on Stellar as the cause's hash. */
export async function saveLandedCauseMetadata(owner: { ownerId: string; address: string } | ReturnType<typeof walletFor>, campaignIdValue: unknown,
  expectedHash: unknown, metadataJsonValue: unknown, metadataHashValue: unknown, mediaValue?: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await owner;
    if (typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n || !validSha256(expectedHash)
      || typeof metadataJsonValue !== "string" || Buffer.byteLength(metadataJsonValue, "utf8") > 24_000
      || !validSha256(metadataHashValue) || createHash("sha256").update(metadataJsonValue).digest("hex") !== metadataHashValue)
      throw new Error("Cause edit details could not be verified.");
    const contractId = publishedContractId(contractIdValue);
    const { admin, origin } = adminOrThrow();
    const current = await draftRowForCampaign(admin, campaignIdValue, wallet.ownerId, wallet.address, contractId);
    const rowMetadata = publishedMetadata(current, contractId);
    if (!rowMetadata) throw new Error("Published cause details could not be verified.");
    if (current.metadata_hash === metadataHashValue) return { ok: true as const };
    if (current.metadata_hash !== expectedHash) throw new Error("Cause details changed. Refresh and try again.");
    const currentMedia = publishedMedia(current.public_media, origin, rowMetadata.draftId);
    if (!currentMedia) throw new Error("Published cause photos could not be verified.");
    const newCover = mediaValue === undefined ? null : object(mediaValue);
    if (mediaValue !== undefined && (!newCover || newCover.type !== "image" || newCover.mimeType !== "image/jpeg" || newCover.cover !== true))
      throw new Error("The updated cause cover could not be verified.");
    const nextMedia = newCover ? publishedMedia(currentMedia.map(item => item.cover ? newCover : item), origin, rowMetadata.draftId) : null;
    if (mediaValue !== undefined && (!nextMedia || !metadataMediaMatches(metadataJsonValue, nextMedia)))
      throw new Error("The updated cause cover could not be verified.");
    const oldCover = currentMedia.find(item => item.cover);
    const { data, error } = await admin.from(tableFor(contractId)).update({ metadata_json: metadataJsonValue,
      metadata_hash: metadataHashValue, ...(nextMedia ? { public_media: nextMedia } : {}),
      updated_at: new Date().toISOString() })
      .eq("contract_id", contractId).eq("campaign_id", campaignIdValue).eq("owner_id", wallet.ownerId)
      .eq("creator_wallet", wallet.address).eq("status", "published").eq("metadata_hash", expectedHash)
      .select("draft_id").maybeSingle();
    if (error || !data?.draft_id) {
      const current = await admin.from(tableFor(contractId)).select("metadata_hash")
        .eq("contract_id", contractId).eq("campaign_id", campaignIdValue).eq("owner_id", wallet.ownerId)
        .eq("creator_wallet", wallet.address).eq("status", "published").maybeSingle();
      if (current.data?.metadata_hash !== metadataHashValue) throw new Error("Cause is updated on Stellar; its public page is still syncing.");
    }
    if (newCover && nextMedia && oldCover && oldCover.path !== nextMedia.find(item => item.cover)?.path)
      await admin.storage.from(PUBLIC_BUCKET).remove([oldCover.path]);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause edit could not be saved." };
  }
}

function metadataMediaMatches(metadataJson: string, media: StoredPublicMedia[]) {
  try {
    const manifest = object(JSON.parse(metadataJson))?.media;
    return Array.isArray(manifest) && manifest.length === media.length && media.every((file, index) => {
      const item = object(manifest[index]);
      return !!item && item.url === file.url && item.type === file.type && item.mimeType === file.mimeType
        && item.sizeBytes === file.sizeBytes && item.sha256 === file.sha256 && item.cover === (file.cover === true)
        && item.width === file.width && item.height === file.height;
    });
  } catch { return false; }
}

async function draftRowForCampaign(admin: ReturnType<typeof createSupabaseAdmin>, campaignId: string,
  ownerId: string, walletAddress: string, contractId: string) {
  const { data, error } = await admin.from(tableFor(contractId)).select(COLUMNS).eq("campaign_id", campaignId)
    .eq("owner_id", ownerId).eq("creator_wallet", walletAddress).eq("contract_id", contractId)
    .eq("status", "published").maybeSingle();
  if (error || !data) throw new Error("Published cause details could not be verified.");
  return data as DraftRow;
}

export async function readLatestOwnedCauseV1Draft(expectedOwnerId: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).select("draft_id")
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).eq("contract_id", contractId)
      .in("status", ["draft", "media_uploaded", "prepared", "submitted", "failed"])
      .order("updated_at", { ascending: false }).limit(1);
    if (error || !Array.isArray(data)) throw new Error("The cause draft could not be found.");
    if (!data.length) return { ok: true as const, draft: null };
    const latest = data[0] as Record<string, unknown>;
    if (typeof latest.draft_id !== "string") throw new Error("The cause draft could not be found.");
    const draft = await readOwnedCauseV1Draft(wallet.ownerId, latest.draft_id, contractId);
    if (!draft.ok) throw new Error(draft.error);
    return { ok: true as const, draft };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft is unavailable." };
  }
}

/** Newest drafts Create looks through when it opens (ponytail: an unfinished draft older than these is not offered). */
const CREATE_DRAFT_SCAN = 20;
const DRAFT_TEXT_FIELDS = ["title", "story", "beneficiaryName", "location", "about", "links"] as const;

/** True once the organizer has put something of their own in the draft: text, a goal, files, or a launch step.
 *  The defaults the form fills in by itself (category, end date, fee, payout, recurring) do not count. */
function draftStarted(row: Record<string, unknown>) {
  const form = row.form_data && typeof row.form_data === "object" ? row.form_data as Record<string, unknown> : {};
  return row.status !== "draft"
    || DRAFT_TEXT_FIELDS.some(key => typeof form[key] === "string" && (form[key] as string).trim() !== "")
    || (typeof form.goalCents === "number" && form.goalCents > 0)
    || (Array.isArray(row.public_media) && row.public_media.length > 0)
    || (Array.isArray(row.beneficiary_proofs) && row.beneficiary_proofs.length > 0);
}

/**
 * What Create opens on (owner decision 9 Dec 2026, option A: Create always opens empty). The newest draft nobody has
 * started yet, so the new cause is written into it instead of a new row on every visit, and the newest one with the
 * organizer's own words or files in it, offered as "Continue". A submitted draft is neither: a launch in flight is
 * opened by the latest-draft read, so its transaction is reconciled first.
 */
export async function readCauseCreateDrafts(expectedOwnerId: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).select("draft_id, status, form_data, public_media, beneficiary_proofs")
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).eq("contract_id", contractId)
      .in("status", ["draft", "media_uploaded", "prepared", "failed"])
      .order("updated_at", { ascending: false }).limit(CREATE_DRAFT_SCAN);
    if (error || !Array.isArray(data)) throw new Error("The cause draft could not be found.");
    const rows = (data as Record<string, unknown>[]).filter(row => typeof row.draft_id === "string" && UUID.test(row.draft_id));
    const empty = rows.find(row => !draftStarted(row));
    const started = rows.find(draftStarted);
    const form = started?.form_data && typeof started.form_data === "object" ? started.form_data as Record<string, unknown> : {};
    return { ok: true as const, emptyDraftId: empty ? empty.draft_id as string : null,
      unfinished: started ? { draftId: started.draft_id as string, title: typeof form.title === "string" ? form.title.trim() : "" } : null };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft is unavailable." };
  }
}

/**
 * [C1] The pinned Cause v2-WASM contract (v2 or v3) that holds this owner's draft, so a launch is reconciled on the
 * contract its own row names, never "current". Both deployments share the v2 drafts table, keyed by draft id.
 */
export async function findOwnedCauseV2DraftContract(expectedOwnerId: unknown, draftIdValue: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const contractIds = pinnedCauseV2ContractIds();
    if (!contractIds.length) throw new Error("Cause deployment is not configured.");
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(V2_TABLE).select("draft_id,contract_id").eq("draft_id", draftIdValue)
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).in("contract_id", contractIds).maybeSingle();
    const row = object(data);
    if (error || !row || typeof row.contract_id !== "string" || !causeV2DeploymentByContract(row.contract_id))
      throw new Error("There is no pending cause launch to check.");
    return { ok: true as const, contractId: row.contract_id };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause launch status is unavailable." };
  }
}

/** A file's name under its draft folder (`<uuid>.<ext>`), checked before it is copied to another draft's folder. */
function draftFileName(path: string, prefix: string) {
  const name = path.startsWith(prefix) ? path.slice(prefix.length) : "";
  return /^[0-9a-f-]{36}\.[a-z0-9]{3,4}$/i.test(name) ? name : null;
}

/**
 * [C23] The draft id the copy of `sourceDraftId` gets on `toContractId`: derived from both (a UUIDv8 of their SHA-256),
 * so a source has at most one copy per deployment, ever. It is the record of the copy: no column marks the old row, and
 * the primary key refuses a second copy even when two resumes race.
 */
export function causeV2DraftCopyId(sourceDraftId: string, toContractId: string) {
  const bytes = createHash("sha256").update(`salapi:cause-draft-copy:1:${sourceDraftId.toLowerCase()}:${toContractId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * The draft Create goes on with from a deployment this account created on before, or null. `contractIds` is newest first:
 * where the account creates now, then the earlier ones. Without a draft id: a launch that was sent first, however long ago
 * (its transaction is checked before anything else), then a draft whose copy is still without its photos, else, while
 * nothing is started where the account creates now, the newest started draft. With one (a link): that draft, in any
 * status. A draft that was already continued on a later deployment is never picked again: its copy is, so one cause never
 * becomes two.
 */
export async function readEarlierCauseDraft(expectedOwnerId: unknown, contractIds: string[], draftIdValue: string | null) {
  const wallet = await walletFor(expectedOwnerId);
  const { admin } = adminOrThrow();
  const read = async (draftIds: string[] | null) => {
    const own = admin.from(V2_TABLE).select("draft_id, contract_id, status, updated_at, form_data, public_media, beneficiary_proofs")
      .eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address).in("contract_id", contractIds);
    const { data, error } = await (draftIds ? own.in("draft_id", draftIds)
      : own.in("status", ["draft", "media_uploaded", "prepared", "submitted", "failed"]).order("updated_at", { ascending: false }).limit(CREATE_DRAFT_SCAN));
    if (error || !Array.isArray(data)) throw new Error("The cause draft could not be found.");
    return (data as Record<string, unknown>[]).map(row => ({ draftId: String(row.draft_id), contractId: String(row.contract_id),
      status: String(row.status), started: draftStarted(row), at: Date.parse(String(row.updated_at)),
      files: Array.isArray(row.public_media) && row.public_media.length > 0 }));
  };
  type Found = Awaited<ReturnType<typeof read>>[number];
  /** The ids its copies on the later deployments have, newest deployment first. */
  const copyIds = (draft: Found) => contractIds.slice(0, contractIds.indexOf(draft.contractId)).map(to => causeV2DraftCopyId(draft.draftId, to));
  if (draftIdValue !== null) {
    if (!UUID.test(draftIdValue)) return null;
    let draft: Found | undefined = (await read([draftIdValue]))[0];
    // Each copy sits on a later deployment than the draft before it, so this ends.
    for (let copy = draft; copy; ) {
      draft = copy;
      const ids = copyIds(copy), copies = ids.length ? await read(ids) : [];
      copy = ids.flatMap(id => copies.filter(row => row.draftId === id))[0];
    }
    return draft ?? null;
  }
  const drafts = await read(null);
  const here = drafts.filter(draft => draft.contractId === contractIds[0]), before = drafts.filter(draft => draft.contractId !== contractIds[0]);
  const sent = before.find(draft => draft.status === "submitted");
  if (sent) return sent;
  const waiting = before.filter(draft => draft.started);
  const bare = waiting.find(draft => draft.status !== "draft" && here.some(copy => copy.draftId === causeV2DraftCopyId(draft.draftId, contractIds[0])
    && copy.status === "draft" && !copy.files));
  if (bare) return bare;
  if (here.some(draft => draft.started)) return null;
  const continued = new Set(waiting.length ? (await read(waiting.flatMap(copyIds))).map(copy => copy.draftId) : []);
  return waiting.find(draft => !copyIds(draft).some(id => continued.has(id))) ?? null;
}

/** The copy of a source draft on `toContractId`, when it exists (any status, including launched). */
async function existingDraftCopy(admin: ReturnType<typeof createSupabaseAdmin>, copyId: string, ownerId: string, toContractId: string) {
  const { data, error } = await admin.from(V2_TABLE).select("draft_id,status,public_media").eq("draft_id", copyId).eq("owner_id", ownerId)
    .eq("contract_id", toContractId).maybeSingle();
  if (error) throw new Error("The cause draft could not be read.");
  const row = object(data);
  return row && row.draft_id === copyId && typeof row.status === "string" ? { draftId: copyId, status: row.status,
    files: Array.isArray(row.public_media) && row.public_media.length > 0 } : null;
}

/**
 * [C23] Copy an unpublished draft of a Cause v2-WASM deployment to a draft of a later one (USDC, K14, or Cause v5) when its
 * owner resumes after the switch. Nothing is deleted: the old row and its files stay exactly as they are. `draft`,
 * `media_uploaded`, `prepared` and `failed` rows are copied (a Cause v2 review or failed launch can no longer confirm
 * there, [C1]); a `submitted` row is in flight and is reconciled on its own contract instead, never copied.
 *
 * Copied once: the copy's id is `causeV2DraftCopyId(source, target)`. When it already exists, in any status, it is
 * returned with `existing: true` and nothing is inserted or copied again, so a launched copy can never be followed by a
 * second copy of the same source (a duplicate cause). Only a copy still without the photos its source has gets those.
 *
 * The form is copied as saved; Cause v5 pays in no stages, so a staged draft becomes one-time there, with the same goal. Verified photos and private proofs (any status past `draft`) are copied into the new
 * draft's own folders (paths are bound to the draft id), byte for byte, so their hashes still hold, and the copy starts
 * at `media_uploaded`; launch metadata is never copied (Create prepares it again for the new deployment). If any file
 * copy fails, the files copied so far are removed and the new draft keeps the form only, until the next time Create opens
 * copies them again (or the organizer adds photos).
 */
export async function copyCauseV2DraftToDeployment(expectedOwnerId: unknown, draftIdValue: unknown,
  fromContractIdValue: unknown, toContractIdValue: unknown) {
  const copiedPublic: string[] = [];
  const copiedPrivate: string[] = [];
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const from = causeV2DeploymentByContract(fromContractIdValue);
    const to = causeDeploymentByContract(toContractIdValue);
    if (!from?.contractId || !to?.contractId || to.draftsTable !== V2_TABLE || from.contractId === to.contractId) throw new Error("Cause deployment is not configured.");
    const row = await draftRow(draftIdValue, wallet.ownerId, from.contractId);
    if (row.creator_wallet !== wallet.address || !["draft", "media_uploaded", "prepared", "failed"].includes(String(row.status)))
      throw new Error("This cause draft cannot be continued here.");
    const { admin, origin } = adminOrThrow();
    const copyId = causeV2DraftCopyId(draftIdValue, to.contractId);
    const earlier = await existingDraftCopy(admin, copyId, wallet.ownerId, to.contractId);
    if (earlier && (earlier.status !== "draft" || earlier.files || row.status === "draft"))
      return { ok: true as const, draftId: copyId, media: false, existing: true as const, status: earlier.status };
    if (!earlier) {
      const saved = sanitizeDraftForm(row.form_data);
      const formData = to.wasm === 5 && saved.recurring
        ? { ...saved, recurring: false, stages: [{ title: "One-time payout", amountCents: saved.goalCents, dueAt: "" }] } : saved;
      const { data, error } = await admin.from(V2_TABLE).insert({ draft_id: copyId, owner_id: wallet.ownerId, contract_id: to.contractId,
        creator_wallet: wallet.address, status: "draft", form_data: formData }).select("draft_id").single();
      if (error) {
        // Another resume made the copy first (primary key): use it, never a second one.
        const raced = (error as { code?: unknown }).code === "23505" ? await existingDraftCopy(admin, copyId, wallet.ownerId, to.contractId) : null;
        if (raced) return { ok: true as const, draftId: copyId, media: false, existing: true as const, status: raced.status };
        throw new Error("The cause draft could not be saved.");
      }
      if (data?.draft_id !== copyId) throw new Error("The cause draft could not be saved.");
    }
    const draftId = copyId;
    if (row.status === "draft") return { ok: true as const, draftId, media: false, existing: false as const, status: "draft" };
    try {
      const media = publishedMedia(row.public_media, origin, draftIdValue);
      const proofs = publishedProofs(row.beneficiary_proofs, origin, draftIdValue);
      if (!media || !proofs) throw new Error("The saved cause files could not be verified.");
      const publicBucket = admin.storage.from(PUBLIC_BUCKET);
      const privateBucket = admin.storage.from(PRIVATE_BUCKET);
      const nextMedia: StoredPublicMedia[] = [];
      for (const item of media) {
        const name = draftFileName(item.path, `public/${draftIdValue}/`);
        if (!name) throw new Error("The saved cause files could not be verified.");
        const path = `public/${draftId}/${name}`;
        const copied = await publicBucket.copy(item.path, path);
        if (copied.error) throw new Error("A cause photo could not be copied.");
        copiedPublic.push(path);
        nextMedia.push({ ...item, path, url: publicUrl(origin, path) });
      }
      const nextProofs: StoredProof[] = [];
      for (const proof of proofs) {
        const publicName = draftFileName(proof.path, `proof/${draftIdValue}/`);
        const privateName = draftFileName(proof.privatePath, `normalized/${draftIdValue}/`);
        if (!publicName || !privateName) throw new Error("The saved beneficiary proof could not be verified.");
        const privatePath = `normalized/${draftId}/${privateName}`;
        const copied = await privateBucket.copy(proof.privatePath, privatePath);
        if (copied.error) throw new Error("A beneficiary proof could not be copied.");
        copiedPrivate.push(privatePath);
        const path = `proof/${draftId}/${publicName}`;
        nextProofs.push({ ...proof, path, privatePath, url: publicUrl(origin, path) });
      }
      if (!publishedMedia(nextMedia, origin, draftId) || !publishedProofs(nextProofs, origin, draftId))
        throw new Error("The copied cause files could not be verified.");
      const updated = await admin.from(V2_TABLE).update({ public_media: nextMedia, beneficiary_proofs: nextProofs,
        public_acknowledged: true, status: "media_uploaded", updated_at: new Date().toISOString() })
        .eq("draft_id", draftId).eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
        .eq("contract_id", to.contractId).eq("status", "draft").select("draft_id").maybeSingle();
      if (updated.error || updated.data?.draft_id !== draftId) throw new Error("The copied cause files could not be saved.");
      copiedPublic.length = 0;
      copiedPrivate.length = 0;
      return { ok: true as const, draftId, media: true, existing: false as const, status: "media_uploaded" };
    } catch {
      // The new draft keeps the form; its photos are asked for again. Copies no row references are removed.
      await Promise.all([
        copiedPublic.length ? admin.storage.from(PUBLIC_BUCKET).remove(copiedPublic) : Promise.resolve(null),
        copiedPrivate.length ? admin.storage.from(PRIVATE_BUCKET).remove(copiedPrivate) : Promise.resolve(null),
      ]).catch(() => undefined);
      return { ok: true as const, draftId, media: false, existing: false as const, status: "draft" };
    }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft could not be continued." };
  }
}

/** Server-only validated inputs for preparing the immutable on-chain publish terms. */
export async function readCauseV1PublishDraft(expectedOwnerId: unknown, draftIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.status === "submitted") throw new Error("Cause launch is still being checked. Do not launch it again.");
    if (row.creator_wallet !== wallet.address || row.public_acknowledged !== true
      || !["media_uploaded", "prepared", "failed"].includes(String(row.status)))
      throw new Error("Finish the cause details and photos before launch.");
    const { origin } = adminOrThrow();
    const media = publishedMedia(row.public_media, origin, draftIdValue);
    const proofs = publishedProofs(row.beneficiary_proofs, origin, draftIdValue);
    if (!media || !proofs) throw new Error("Cause photos or beneficiary proof need to be uploaded again.");
    return { ok: true as const, draftId: draftIdValue, ownerId: wallet.ownerId, creatorWallet: wallet.address,
      contractId, formData: parseDraftForm(row.form_data), media, proofs,
      metadataJson: typeof row.metadata_json === "string" ? row.metadata_json : null,
      metadataHash: validSha256(row.metadata_hash) ? row.metadata_hash : null,
      beneficiaryWallet: typeof row.beneficiary_wallet === "string" ? row.beneficiary_wallet : null,
      status: String(row.status) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "The cause draft is unavailable." };
  }
}

export async function savePreparedCauseV1Metadata(
  expectedOwnerId: unknown,
  draftIdValue: unknown,
  beneficiaryWallet: unknown,
  metadataJsonValue: unknown,
  metadataHashValue: unknown,
  contractIdValue?: unknown,
) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)
      || typeof beneficiaryWallet !== "string" || !/^G[A-Z2-7]{55}$/.test(beneficiaryWallet)
      || typeof metadataJsonValue !== "string" || Buffer.byteLength(metadataJsonValue, "utf8") > 24_000
      || !validSha256(metadataHashValue)
      || createHash("sha256").update(metadataJsonValue).digest("hex") !== metadataHashValue)
      throw new Error("Cause launch metadata is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || !["media_uploaded", "prepared", "failed"].includes(String(row.status)))
      throw new Error("This cause draft cannot be prepared for launch.");
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).update({ beneficiary_wallet: beneficiaryWallet,
      metadata_json: metadataJsonValue, metadata_hash: metadataHashValue, status: "prepared",
      transaction_hash: null, campaign_id: null, updated_at: new Date().toISOString() })
      .eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
      .in("status", ["media_uploaded", "prepared", "failed"]).select("draft_id").maybeSingle();
    if (error || data?.draft_id !== draftIdValue) throw new Error("Cause launch details could not be saved. Review them again.");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause launch details could not be saved." };
  }
}

export async function markCauseV1Submitted(expectedOwnerId: unknown, draftIdValue: unknown, metadataHashValue: unknown, transactionHash: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue) || !validSha256(metadataHashValue)
      || !validSha256(transactionHash)) throw new Error("Cause launch confirmation is invalid.");
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).update({ status: "submitted", transaction_hash: transactionHash,
      updated_at: new Date().toISOString() }).eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId)
      .eq("creator_wallet", wallet.address).eq("contract_id", contractId).eq("metadata_hash", metadataHashValue)
      .eq("status", "prepared").select("draft_id").maybeSingle();
    if (error || data?.draft_id !== draftIdValue) throw new Error("Cause launch is already being checked. Refresh before continuing.");
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause launch status could not be saved." };
  }
}

export async function markCauseV1Published(expectedOwnerId: unknown, draftIdValue: unknown, metadataHashValue: unknown,
  transactionHash: unknown, campaignIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue) || !validSha256(metadataHashValue)
      || !validSha256(transactionHash) || typeof campaignIdValue !== "string" || !/^[1-9]\d{0,19}$/.test(campaignIdValue)
      || BigInt(campaignIdValue) > (1n << 64n) - 1n) throw new Error("Cause launch result is invalid.");
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const current = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (current.status === "published" && current.creator_wallet === wallet.address && current.metadata_hash === metadataHashValue
      && current.transaction_hash === transactionHash && current.campaign_id === campaignIdValue)
      return { ok: true as const };
    const { data, error } = await admin.from(tableFor(contractId)).update({ status: "published", campaign_id: campaignIdValue,
      transaction_hash: transactionHash, published_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId).eq("creator_wallet", wallet.address)
      .eq("contract_id", contractId).eq("metadata_hash", metadataHashValue).eq("status", "submitted")
      .select("draft_id").maybeSingle();
    if (error || data?.draft_id !== draftIdValue) {
      try {
        const saved = await draftRow(draftIdValue, wallet.ownerId, contractId);
        if (saved.status === "published" && saved.creator_wallet === wallet.address && saved.metadata_hash === metadataHashValue
          && saved.transaction_hash === transactionHash && saved.campaign_id === campaignIdValue)
          return { ok: true as const };
      } catch { /* Preserve the pending result when storage cannot confirm the write. */ }
      throw new Error("Cause is live on Stellar; its public page is still syncing.");
    }
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause publication could not be saved." };
  }
}

export async function markCauseV1Failed(expectedOwnerId: unknown, draftIdValue: unknown, transactionHash: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue) || !validSha256(transactionHash)) return false;
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const { error } = await admin.from(tableFor(contractId)).update({ status: "failed", transaction_hash: transactionHash,
      updated_at: new Date().toISOString() }).eq("draft_id", draftIdValue).eq("owner_id", wallet.ownerId)
      .eq("creator_wallet", wallet.address).eq("contract_id", contractId).eq("status", "submitted")
      .eq("transaction_hash", transactionHash);
    return !error;
  } catch { return false; }
}

export async function readSubmittedCauseV1Draft(expectedOwnerId: unknown, draftIdValue: unknown, contractIdValue?: unknown) {
  try {
    const wallet = await walletFor(expectedOwnerId);
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause draft is invalid.");
    const contractId = draftContractId(contractIdValue);
    const row = await draftRow(draftIdValue, wallet.ownerId, contractId);
    if (row.creator_wallet !== wallet.address || !validSha256(row.metadata_hash)
      || !validSha256(row.transaction_hash) || !["submitted", "published"].includes(String(row.status))
      || row.status === "published" && (typeof row.campaign_id !== "string" || !/^[1-9]\d{0,19}$/.test(row.campaign_id)))
      throw new Error("There is no pending cause launch to check.");
    return { ok: true as const, draftId: draftIdValue, ownerId: wallet.ownerId, creatorWallet: wallet.address,
      contractId, metadataHash: row.metadata_hash, metadataJson: row.metadata_json,
      beneficiaryWallet: row.beneficiary_wallet, transactionHash: row.transaction_hash,
      // The row was saved just before its transaction was sent. In seconds, like a ledger's close time.
      sentAt: Date.parse(String(row.updated_at)) / 1000 };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : "Cause launch status is unavailable." };
  }
}

function publishedMetadata(value: unknown, contractId: string) {
  const row = object(value);
  if (!row || row.contract_id !== contractId || row.status !== "published" || typeof row.draft_id !== "string"
    || !UUID.test(row.draft_id) || typeof row.campaign_id !== "string" || typeof row.metadata_json !== "string"
    || Buffer.byteLength(row.metadata_json) > 24_000 || !validSha256(row.metadata_hash)
    || createHash("sha256").update(row.metadata_json).digest("hex") !== row.metadata_hash) return null;
  return { draftId: row.draft_id, contractId, campaignId: row.campaign_id,
    metadataJson: row.metadata_json, metadataHash: row.metadata_hash };
}

export async function readPublishedCauseV1CatalogMetadata(contractId: string, campaignIds: string[]) {
  if (contractId !== causeCampaignV1Id() || !campaignIds.length || campaignIds.length > 20)
    throw new Error("Invalid Cause catalog scope.");
  const { admin, origin } = adminOrThrow();
  const { data, error } = await admin.from(TABLE).select(`${PUBLIC_METADATA_COLUMNS},public_media`)
    .eq("contract_id", contractId).eq("status", "published").in("campaign_id", campaignIds)
    .limit(campaignIds.length).abortSignal(AbortSignal.timeout(3_000));
  if (error || !Array.isArray(data)) throw new Error("Published Cause data is unavailable.");
  const requested = new Set(campaignIds);
  return data.flatMap(row => {
    const metadata = publishedMetadata(row, contractId);
    if (!metadata || !requested.has(metadata.campaignId)) return [];
    const media = publishedMedia(row.public_media, origin, metadata.draftId);
    return media ? [{ ...metadata, media }] : [];
  });
}

/** Read bounded pages from the indexed v2 publication catalog; callers still verify each row on-chain. */
export async function readPublishedCauseV2CatalogMetadata(contractId: string, offset = 0, limit = 40) {
  if (tableFor(contractId) !== V2_TABLE || !Number.isSafeInteger(offset) || offset < 0
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw new Error("Invalid Cause v2 catalog scope.");
  const { admin, origin } = adminOrThrow();
  const { data, error } = await admin.from(V2_TABLE).select(`${PUBLIC_METADATA_COLUMNS},public_media`)
    .eq("contract_id", contractId).eq("status", "published")
    .order("published_at", { ascending: false }).range(offset, offset + limit - 1)
    .abortSignal(AbortSignal.timeout(3_000));
  if (error || !Array.isArray(data)) throw new Error("Published Cause v2 data is unavailable.");
  const rows = data.flatMap(row => {
    const metadata = publishedMetadata(row, contractId);
    if (!metadata) return [];
    const media = publishedMedia(row.public_media, origin, metadata.draftId);
    return media ? [{ ...metadata, media }] : [];
  });
  return { rows, hasMore: data.length === limit };
}

function publicCatalogPublication(row: unknown, contractId: string, origin: string) {
  const metadata = publishedMetadata(row, contractId);
  if (!metadata) return null;
  const media = publishedMedia(object(row)?.public_media, origin, metadata.draftId);
  return media ? { ...metadata, media } : null;
}

/** The published rows of a few campaigns of one Cause deployment (v1, v2 or v3), by campaign id. Activity reads them
 *  to put a donation's verified cover behind its row; callers still verify each row against the campaign on-chain. */
export async function readPublishedCausesByCampaign(contractId: string, campaignIds: string[]) {
  if (!causeDeploymentByContract(contractId) || !campaignIds.length || campaignIds.length > 20
    || campaignIds.some(id => !/^[1-9]\d{0,19}$/.test(id))) throw new Error("Invalid Cause publication scope.");
  const { admin, origin } = adminOrThrow();
  const { data, error } = await admin.from(tableFor(contractId)).select(`${PUBLIC_METADATA_COLUMNS},public_media`)
    .eq("contract_id", contractId).eq("status", "published").in("campaign_id", campaignIds)
    .limit(campaignIds.length).abortSignal(AbortSignal.timeout(3_000));
  if (error || !Array.isArray(data)) throw new Error("Published Cause data is unavailable.");
  const requested = new Set(campaignIds);
  return data.flatMap(row => {
    const publication = publicCatalogPublication(row, contractId, origin);
    return publication && requested.has(publication.campaignId) ? [publication] : [];
  });
}

export async function readPublishedOrganizerCauses(contractId: string, creatorWallet: string, limit: number) {
  const { admin, origin } = adminOrThrow();
  const { data, error } = await admin.from(tableFor(contractId)).select(`${PUBLIC_METADATA_COLUMNS},public_media,published_at`)
    .eq("contract_id", contractId).eq("status", "published").eq("creator_wallet", creatorWallet)
    .order("published_at", { ascending: false }).order("draft_id").limit(limit).abortSignal(AbortSignal.timeout(3_000));
  if (error || !Array.isArray(data) || data.length > limit) throw new Error("Organizer cause history is unavailable.");
  const rows = data.flatMap(row => {
    const publication = publicCatalogPublication(row, contractId, origin);
    const publishedAt = typeof row.published_at === "string" ? Date.parse(row.published_at) : NaN;
    return publication ? [{ ...publication, publishedAt: Number.isFinite(publishedAt) ? publishedAt : 0 }] : [];
  });
  return { count: data.length, rows };
}

export async function readPublishedCatalogCause(contractId: string, draftId: string) {
  const { admin, origin } = adminOrThrow();
  const { data, error } = await admin.from(tableFor(contractId)).select(`${PUBLIC_METADATA_COLUMNS},public_media,beneficiary_proofs`)
    .eq("draft_id", draftId).eq("contract_id", contractId).eq("status", "published")
    .abortSignal(AbortSignal.timeout(3_000)).maybeSingle();
  const publication = error ? null : publicCatalogPublication(data, contractId, origin);
  // A published row's proofs were copied to the public bucket before it was marked published (publishCauseV1BeneficiaryProofs).
  // A row whose proof list fails the check still shows the cause, without proofs. No private path leaves this function.
  const proofs = publication ? publishedProofs(object(data)?.beneficiary_proofs, origin, publication.draftId) ?? [] : [];
  return publication && { ...publication, proofs: proofs.map(({ url, mimeType, sha256 }) => ({ url, mimeType, sha256 })) };
}

export async function readPublishedCauseV1Metadata(draftIdValue: unknown, contractIdValue?: unknown) {
  try {
    if (typeof draftIdValue !== "string" || !UUID.test(draftIdValue)) throw new Error("The cause page is not available.");
    const contractId = draftContractId(contractIdValue);
    const { admin } = adminOrThrow();
    const { data, error } = await admin.from(tableFor(contractId)).select(PUBLIC_METADATA_COLUMNS)
      .eq("draft_id", draftIdValue).eq("contract_id", contractId).eq("status", "published").maybeSingle();
    const metadata = publishedMetadata(data, contractId);
    if (error || !metadata || metadata.draftId !== draftIdValue) throw new Error("The cause page is not available.");
    return { ok: true as const, ...metadata };
  } catch {
    return { ok: false as const, error: "The cause page is not available." };
  }
}
