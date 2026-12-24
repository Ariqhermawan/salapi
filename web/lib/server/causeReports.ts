import "server-only";

import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { StrKey } from "@stellar/stellar-sdk";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { campaignMediaSignatureAllowed } from "@/lib/campaign-media";
import {
  causeReportCampaignId, causeReportDeployment, causeReportReason, isCauseReportId, isCauseReportStatus, isCauseV2ReportId, isReportEntityType,
  isReportScopeId, isReportUuid, isVaultNgoReport, reportDetails, ownCauseReportsEnvelope, validCauseReportEvidencePath,
  purgeCauseReportCandidates, VAULT_REPORT_SCOPE, type CauseReportStatus,
} from "@/lib/cause-reports";
import { ledgerMs } from "@/lib/ledger-time";
import { isLocalPreview } from "@/lib/local-preview";
import { SUPABASE_URL, supabaseAdminConfigured, supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { publicCauseV1PublishedDetail } from "@/lib/server/causeCampaignV1";
import { publicCauseV2ReportTarget } from "@/lib/server/causeCampaignV2";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { alertTeamAbout } from "@/lib/server/telegram";
import { causeReportAlert } from "@/lib/ops-messages";

const TABLE = "cause_reports";
export const CAUSE_REPORT_EVIDENCE_BUCKET = "campaign-report-evidence";
const PHOTO_LIMIT = 2 * 1024 * 1024;
const TOTAL_PHOTO_LIMIT = 5 * 1024 * 1024;
const MAX_PHOTOS = 5;
const MAX_IMAGE_PIXELS = 16_777_216;
const MAX_IMAGE_DIMENSION = 2048;
const RETENTION_BATCH = 100;
const IMAGE_FORMATS: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CauseReportFailureCode =
  | "not_configured" | "unavailable" | "unauthenticated" | "invalid_input" | "cause_unavailable"
  | "rate_limited" | "not_found" | "conflict" | "invalid_transition";

export type CauseReportFailure = { ok: false; code: CauseReportFailureCode; error: string };
type Identity = { ok: true; reporterId: string } | CauseReportFailure;
type StoredReport = {
  id: unknown; reporter_id: unknown; cause_id: unknown; subject_type: unknown; subject_id: unknown;
  reason: unknown; details: unknown; status: unknown; evidence_paths: unknown; created_at: unknown;
  status_updated_at: unknown; status_updated_by?: unknown; closed_at: unknown;
  evidence_purge_after?: unknown; evidence_purged_at: unknown;
};

export function causeReportSetupMissing(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as { code?: unknown; status?: unknown; statusCode?: unknown; message?: unknown };
  return ["42P01", "PGRST202", "PGRST205", "PGRST204", "NoSuchBucket"].includes(String(value.code))
    || String(value.statusCode ?? value.status) === "404" || /function .* does not exist|relation .* does not exist|bucket not found/i.test(String(value.message ?? ""));
}

function unavailable(): CauseReportFailure {
  return { ok: false, code: "unavailable", error: "Cause reports are temporarily unavailable. Try again later." };
}

function notConfigured(): CauseReportFailure {
  return { ok: false, code: "not_configured", error: "Cause reports are not configured yet. Nothing was saved." };
}

function unauthenticated(): CauseReportFailure {
  return { ok: false, code: "unauthenticated", error: "Sign in with a personal account to send a report." };
}

/** Uses a verified Supabase user, never an anonymous session or caller-supplied ID. */
export async function causeReportIdentity(): Promise<Identity> {
  if (isLocalPreview || !supabaseConfigured()) return notConfigured();
  try {
    const { data, error } = await (await createSupabaseServer()).auth.getUser();
    if (error) {
      if (data.user === null && isAuthSessionMissingError(error)) return unauthenticated();
      return unavailable();
    }
    if (!data.user) return unauthenticated();
    if (data.user.is_anonymous !== false || !UUID.test(data.user.id)) return unauthenticated();
    return { ok: true, reporterId: data.user.id };
  } catch (error) {
    return isAuthSessionMissingError(error) ? unauthenticated() : unavailable();
  }
}

type BucketReady = "ready" | "not_configured" | "unavailable";
async function reportBucketReady(): Promise<BucketReady> {
  if (!supabaseAdminConfigured()) return "not_configured";
  try {
    const { data, error } = await createSupabaseAdmin().storage.getBucket(CAUSE_REPORT_EVIDENCE_BUCKET);
    if (error) return causeReportSetupMissing(error) ? "not_configured" : "unavailable";
    const types = data?.allowed_mime_types;
    return data?.id === CAUSE_REPORT_EVIDENCE_BUCKET && data.public === false && data.file_size_limit === PHOTO_LIMIT
      && Array.isArray(types) && types.length === 3 && ["image/jpeg", "image/png", "image/webp"].every(type => types.includes(type))
      ? "ready" : "not_configured";
  } catch { return "unavailable"; }
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function filesFrom(form: FormData): File[] | null {
  const values = form.getAll("evidence");
  if (values.length < 1 || values.length > MAX_PHOTOS || !values.every(value => value instanceof File)) return null;
  const files = values as File[];
  if (files.some(file => !Object.hasOwn(IMAGE_FORMATS, file.type) || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > PHOTO_LIMIT)
    || files.reduce((sum, file) => sum + file.size, 0) > TOTAL_PHOTO_LIMIT) return null;
  return files;
}

function subjectFor(form: FormData, causeId: string, metadata: unknown): { type: "cause" | "ngo" | "organizer"; id: string } | null {
  const types = form.getAll("subjectType"), ids = form.getAll("subjectId");
  if (types.length > 1 || ids.length > 1 || types.some(value => typeof value !== "string") || ids.some(value => typeof value !== "string")) return null;
  const typeValue = types.length ? types[0] : "cause";
  if (!isReportEntityType(typeValue)) return null;
  const published = object(metadata), organizer = object(published?.organizer), beneficiary = object(published?.beneficiary);
  const expected = typeValue === "cause" ? causeId : typeValue === "organizer" ? organizer?.wallet : beneficiary?.wallet;
  const idValue = ids.length ? ids[0] : expected;
  if (typeof expected !== "string" || typeof idValue !== "string" || idValue !== expected || idValue.length > 128) return null;
  return { type: typeValue, id: idValue };
}

/** A cause report's subject, checked against the published cause: the cause itself, its organizer or its beneficiary. */
async function causeSubject(form: FormData, causeId: string): Promise<{ type: "cause" | "ngo" | "organizer"; id: string } | "cause_unavailable" | null> {
  const campaignId = causeReportCampaignId(causeId);
  if (!campaignId) return null;
  let metadata: unknown;
  if (isCauseV2ReportId(causeId)) {
    // `v2-N` reports the XLM contract and `v3-N` the USDC one: the id's own deployment, never "current".
    const published = await publicCauseV2ReportTarget(campaignId, causeDeployment(causeReportDeployment(causeId)));
    if (!published.ok) return "cause_unavailable";
    metadata = { organizer: { wallet: published.organizerWallet }, beneficiary: { wallet: published.beneficiaryWallet } };
  } else if (causeReportDeployment(causeId) === "v5") {
    // Nobody but the organizer stands behind a v5 cause. While Cause v5 is off no such cause can be read, so none is reported.
    const cause = await readCauseV5(BigInt(campaignId)).catch(() => null);
    if (!cause) return "cause_unavailable";
    metadata = { organizer: { wallet: cause.campaign.creator } };
  } else {
    const published = await publicCauseV1PublishedDetail(campaignId);
    if (!published.ok) return "cause_unavailable";
    metadata = published.metadata;
  }
  return subjectFor(form, causeId, metadata);
}

/** A Disaster Vault NGO report names its wallet: subject `ngo` and a valid Stellar account, never a cause's wallets. */
function vaultNgoSubjectFor(form: FormData): { type: "ngo"; id: string } | null {
  const types = form.getAll("subjectType"), ids = form.getAll("subjectId");
  if (types.length !== 1 || ids.length !== 1 || types[0] !== "ngo" || typeof ids[0] !== "string"
    || !StrKey.isValidEd25519PublicKey(ids[0]) || !isVaultNgoReport(VAULT_REPORT_SCOPE, types[0], ids[0])) return null;
  return { type: "ngo", id: ids[0] };
}

async function normalizedEvidence(files: File[]): Promise<Buffer[] | null> {
  const output: Buffer[] = [];
  try {
    for (const file of files) {
      const input = Buffer.from(await file.arrayBuffer());
      if (input.length !== file.size || !campaignMediaSignatureAllowed(input)) return null;
      const image = sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "warning", animated: false });
      const metadata = await image.metadata();
      if (metadata.format !== IMAGE_FORMATS[file.type] || (metadata.pages ?? 1) !== 1) return null;
      // Re-encoding removes EXIF/GPS metadata, animation, filenames and appended payloads.
      const normalized = await image.rotate().resize(MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION, {
        fit: "inside", withoutEnlargement: true,
      }).jpeg({ quality: 84 }).toBuffer();
      if (!normalized.length || normalized.length > PHOTO_LIMIT) return null;
      output.push(normalized);
    }
    return output;
  } catch { return null; }
}

async function removeEvidence(paths: string[]) {
  if (!paths.length || !supabaseAdminConfigured()) return;
  try { await createSupabaseAdmin().storage.from(CAUSE_REPORT_EVIDENCE_BUCKET).remove(paths); }
  catch { /* A later retry or retention run can remove any private orphan. */ }
}

/** Reports one account may send: the database function's 3 in 10 minutes, asked here before any photo work, and a day's total. */
const REPORTS_PER_TEN_MINUTES = 3;
const REPORTS_PER_DAY = 10;
const REPORTS_RECENTLY = "You have sent a few reports recently. Try again in 10 minutes.";

/** Why this account must wait, from its own reports alone, or null. Unreadable counts leave it to submit_cause_report. */
async function reportWait(reporterId: string): Promise<string | null> {
  const now = Date.now();
  const { data } = await createSupabaseAdmin().from("cause_reports").select("created_at").eq("reporter_id", reporterId)
    .gte("created_at", new Date(now - 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(REPORTS_PER_DAY);
  const sent = (data ?? []).map(row => Date.parse(String(row.created_at)));
  if (sent.length >= REPORTS_PER_DAY) return "You have sent many reports today. Try again tomorrow.";
  return sent.filter(at => at > now - 600_000).length >= REPORTS_PER_TEN_MINUTES ? REPORTS_RECENTLY : null;
}

/** Accepts only a server-parsed bounded multipart form and the verified reporter ID. */
export async function submitCauseReport(reporterId: string, form: FormData) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  if (!isReportUuid(reporterId) || !(form instanceof FormData))
    return { ok: false as const, code: "invalid_input" as const, error: "Check the report details and try again." };
  if ([...form.keys()].some(key => !["causeId", "reason", "text", "evidence", "subjectType", "subjectId"].includes(key))
    || form.getAll("causeId").length !== 1 || form.getAll("reason").length !== 1 || form.getAll("text").length !== 1
    || form.getAll("causeId").some(value => typeof value !== "string") || form.getAll("reason").some(value => typeof value !== "string")
    || form.getAll("text").some(value => typeof value !== "string"))
    return { ok: false as const, code: "invalid_input" as const, error: "Check the report details and try again." };
  const causeId = form.get("causeId");
  const reason = causeReportReason(form.get("reason"));
  const details = reportDetails(form.get("text"));
  const files = filesFrom(form);
  if (!isReportScopeId(causeId) || !reason || !details || !files)
    return { ok: false as const, code: "invalid_input" as const, error: "Choose a reason, add 1–5 valid photos, and enter at least 10 characters." };

  const wait = await reportWait(reporterId).catch(() => null);
  if (wait) return { ok: false as const, code: "rate_limited" as const, error: wait };

  // A Vault NGO is a partner wallet with no cause: the scope "vault" and the wallet itself, checked as a Stellar account.
  // ponytail: any valid account is accepted, as /ngo/<G> opens for any; a wallet posing as a partner is worth a report too.
  const subject = causeId === VAULT_REPORT_SCOPE ? vaultNgoSubjectFor(form) : await causeSubject(form, causeId);
  if (subject === "cause_unavailable") return { ok: false as const, code: "cause_unavailable" as const, error: "This cause could not be verified. Nothing was saved." };
  if (!subject) return { ok: false as const, code: "invalid_input" as const, error: "The reported cause, NGO, or organizer could not be verified." };

  const ready = await reportBucketReady();
  if (ready !== "ready") return ready === "not_configured" ? notConfigured() : unavailable();
  const images = await normalizedEvidence(files);
  if (!images) return { ok: false as const, code: "invalid_input" as const, error: "One of the selected photos is invalid or too large." };

  const paths = images.map(() => `${reporterId}/${causeId}/${randomUUID()}.jpg`);
  const admin = createSupabaseAdmin();
  const bucket = admin.storage.from(CAUSE_REPORT_EVIDENCE_BUCKET);
  const attempted: string[] = [];
  try {
    for (let index = 0; index < images.length; index++) {
      attempted.push(paths[index]);
      const uploaded = await bucket.upload(paths[index], images[index], { contentType: "image/jpeg", cacheControl: "0", upsert: false });
      if (uploaded.error || uploaded.data?.path !== paths[index]) throw new Error("Evidence upload failed.");
    }
    const saved = await admin.rpc("submit_cause_report", {
      p_reporter_id: reporterId, p_cause_id: causeId, p_subject_type: subject.type, p_subject_id: subject.id,
      p_reason: reason, p_details: details, p_evidence_paths: paths,
    });
    if (saved.error) {
      await removeEvidence(attempted);
      return causeReportSetupMissing(saved.error) ? notConfigured() : unavailable();
    }
    const result = object(saved.data);
    if (result?.code === "rate_limited") {
      await removeEvidence(attempted);
      return { ok: false as const, code: "rate_limited" as const, error: REPORTS_RECENTLY };
    }
    if (result?.ok !== true || !isReportUuid(result.reportId) || result.status !== "received") {
      await removeEvidence(attempted);
      return unavailable();
    }
    const reportId = result.reportId;
    alertTeamAbout(reporterId, username => causeReportAlert({ reportId, causeId, subjectType: subject.type, subjectId: subject.id, reason, details, username, photos: paths.length, at: new Date() }));
    return { ok: true as const, reportId, status: "received" as const };
  } catch {
    await removeEvidence(attempted);
    return unavailable();
  }
}

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function reporterProjection(row: StoredReport) {
  if (!isReportUuid(row.id) || !(isCauseReportId(row.cause_id) || isVaultNgoReport(row.cause_id, row.subject_type, row.subject_id))
    || !isReportEntityType(row.subject_type)
    || typeof row.subject_id !== "string" || row.subject_id.length > 128 || typeof row.reason !== "string"
    || !["fraud", "scam", "misleading_story", "money_not_used", "other"].includes(row.reason)
    || !isCauseReportStatus(row.status) || !validTimestamp(row.created_at) || !validTimestamp(row.status_updated_at)
    || row.closed_at !== null && !validTimestamp(row.closed_at) || row.evidence_purged_at !== null && !validTimestamp(row.evidence_purged_at)) return null;
  return { id: row.id, causeId: row.cause_id, subjectType: row.subject_type, subjectId: row.subject_id,
    reason: row.reason, status: row.status, submittedAt: row.created_at, statusUpdatedAt: row.status_updated_at,
    closedAt: row.closed_at, evidencePurgedAt: row.evidence_purged_at };
}

/** Reporter visibility is limited to their own status/timeline metadata. */
export async function readCauseReportsForReporter(reporterId: string) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  if (!isReportUuid(reporterId)) return unauthenticated();
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE)
      .select("id,reporter_id,cause_id,subject_type,subject_id,reason,status,created_at,status_updated_at,closed_at,evidence_purged_at")
      .eq("reporter_id", reporterId).order("created_at", { ascending: false }).limit(50);
    if (error) return causeReportSetupMissing(error) ? notConfigured() : unavailable();
    const reports = (data ?? []).map(row => reporterProjection(row as StoredReport));
    if (!reports.every(Boolean)) return unavailable();
    return ownCauseReportsEnvelope(reporterId, reports);
  } catch { return unavailable(); }
}

function moderatorProjection(row: StoredReport) {
  const reporter = row.reporter_id;
  const evidence = row.evidence_paths;
  const own = reporterProjection(row);
  if (!own || !isReportUuid(reporter) || typeof row.details !== "string" || row.details.length > 3000
    || !Array.isArray(evidence) || evidence.length > MAX_PHOTOS || !evidence.every(path => validCauseReportEvidencePath(path, reporter, row.cause_id))) return null;
  return { ...own, reporterId: reporter, details: row.details, evidenceCount: evidence.length,
    evidencePurgeAfter: validTimestamp(row.evidence_purge_after) ? row.evidence_purge_after : null };
}

export async function listCauseReportsForModerators(input: { status?: CauseReportStatus; limit: number; offset: number }) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  const db = createSupabaseAdmin();
  try {
    let query = db.from(TABLE).select("id,reporter_id,cause_id,subject_type,subject_id,reason,details,status,evidence_paths,created_at,status_updated_at,closed_at,evidence_purge_after,evidence_purged_at");
    if (input.status) query = query.eq("status", input.status);
    const { data, error } = await query.order("created_at", { ascending: true }).range(input.offset, input.offset + input.limit - 1);
    if (error) return causeReportSetupMissing(error) ? notConfigured() : unavailable();
    const reports = (data ?? []).map(row => moderatorProjection(row as StoredReport));
    if (!reports.every(Boolean)) return unavailable();
    return { ok: true as const, reports };
  } catch { return unavailable(); }
}

export async function getCauseReportForModerators(reportId: unknown) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  if (!isReportUuid(reportId)) return { ok: false as const, code: "not_found" as const, error: "Report not found." };
  try {
    const { data, error } = await createSupabaseAdmin().from(TABLE)
      .select("id,reporter_id,cause_id,subject_type,subject_id,reason,details,status,evidence_paths,created_at,status_updated_at,closed_at,evidence_purge_after,evidence_purged_at")
      .eq("id", reportId).maybeSingle();
    if (error) return causeReportSetupMissing(error) ? notConfigured() : unavailable();
    if (!data) return { ok: false as const, code: "not_found" as const, error: "Report not found." };
    const report = moderatorProjection(data as StoredReport);
    return report ? { ok: true as const, report } : unavailable();
  } catch { return unavailable(); }
}

/** The Cause v5 cause a report names: its pinned contract, and when the chain says it was launched and stopped, in ms. A report
 *  from before the launch is about another cause (lib/server/causeV5Views.ts readCauseV5Reports). `chain` is null when the
 *  cause cannot be read now; the answer is null when the report names no Cause v5 cause. */
export async function reportedCauseV5(causeId: string) {
  const id = causeReportDeployment(causeId) === "v5" ? causeReportCampaignId(causeId) : null;
  const contractId = causeDeployment("v5")?.contractId;
  if (id === null || !contractId) return null;
  const read = await readCauseV5(BigInt(id)).catch(() => null);
  return { contractId, chain: read && { launchedAt: ledgerMs(read.campaign.createdAt),
    stoppedAt: read.campaign.frozenAt === null ? null : ledgerMs(read.campaign.frozenAt) } };
}

export async function transitionCauseReport(input: {
  reportId: unknown; expectedStatus: unknown; status: unknown; actorId: unknown;
}) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  if (!isReportUuid(input.reportId) || !isCauseReportStatus(input.expectedStatus) || !isCauseReportStatus(input.status)
    || !isReportUuid(input.actorId)) return { ok: false as const, code: "invalid_input" as const, error: "Check the report status update." };
  try {
    const { data, error } = await createSupabaseAdmin().rpc("transition_cause_report", {
      p_report_id: input.reportId, p_expected_status: input.expectedStatus, p_new_status: input.status, p_actor_id: input.actorId,
    });
    if (error) return causeReportSetupMissing(error) ? notConfigured() : unavailable();
    const result = object(data);
    if (!result || typeof result.code !== "string") return unavailable();
    if (result.ok === true && (result.code === "updated" || result.code === "already_set") && isCauseReportStatus(result.status))
      return { ok: true as const, status: result.status, alreadySet: result.code === "already_set" };
    if (result.code === "not_found") return { ok: false as const, code: "not_found" as const, error: "Report not found." };
    if (result.code === "conflict" || result.code === "invalid_transition")
      return { ok: false as const, code: result.code, error: "That status change is not available. Reload the moderation queue." };
    return { ok: false as const, code: "invalid_input" as const, error: "Check the report status update." };
  } catch { return unavailable(); }
}

export async function signedCauseReportEvidence(reportId: unknown) {
  if (isLocalPreview || !supabaseAdminConfigured()) return notConfigured();
  if (!isReportUuid(reportId)) return { ok: false as const, code: "not_found" as const, error: "Report not found." };
  const ready = await reportBucketReady();
  if (ready !== "ready") return ready === "not_configured" ? notConfigured() : unavailable();
  try {
    const admin = createSupabaseAdmin();
    const { data: report, error } = await admin.from(TABLE).select("id,reporter_id,cause_id,status,evidence_paths,evidence_purged_at")
      .eq("id", reportId).maybeSingle();
    if (error) return causeReportSetupMissing(error) ? notConfigured() : unavailable();
    if (!report) return { ok: false as const, code: "not_found" as const, error: "Report not found." };
    const paths = report.evidence_paths;
    if (!isReportUuid(report.reporter_id) || !isReportScopeId(report.cause_id) || !Array.isArray(paths)
      || paths.length > MAX_PHOTOS || !paths.every(path => validCauseReportEvidencePath(path, report.reporter_id, report.cause_id))) return unavailable();
    if (report.evidence_purged_at !== null || paths.length === 0) return { ok: true as const, files: [] };
    const baseOrigin = new URL(SUPABASE_URL).origin;
    const files: Array<{ url: string; expiresIn: 60 }> = [];
    for (const path of paths) {
      const { data, error: signError } = await admin.storage.from(CAUSE_REPORT_EVIDENCE_BUCKET).createSignedUrl(path, 60);
      if (signError || typeof data?.signedUrl !== "string") return unavailable();
      const signed = new URL(data.signedUrl, baseOrigin);
      if (signed.origin !== baseOrigin || !signed.pathname.includes(`/storage/v1/object/sign/${CAUSE_REPORT_EVIDENCE_BUCKET}/`)) return unavailable();
      files.push({ url: signed.href, expiresIn: 60 });
    }
    return { ok: true as const, files };
  } catch { return unavailable(); }
}

type RetentionCandidate = { id: unknown; reporter_id: unknown; cause_id: unknown; status: unknown; evidence_paths: unknown; evidence_purge_after: unknown };
export type CauseReportRetentionRun = { ok: true; scanned: number; purged: number; failed: number; more: boolean };

/** Storage deletes may be retried safely; DB evidence paths are cleared only after removal succeeds. */
export async function purgeCauseReportEvidence(now = new Date()): Promise<CauseReportRetentionRun> {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error("Cause report retention is not configured.");
  const ready = await reportBucketReady();
  if (ready !== "ready") throw new Error("Cause report evidence storage is not configured as private.");
  const admin = createSupabaseAdmin();
  const { data, error } = await admin.from(TABLE)
    .select("id,reporter_id,cause_id,status,evidence_paths,evidence_purge_after")
    .in("status", ["resolved", "no_action"]).lte("evidence_purge_after", now.toISOString())
    .is("evidence_purged_at", null).order("evidence_purge_after", { ascending: true }).limit(RETENTION_BATCH);
  if (error) throw new Error(causeReportSetupMissing(error) ? "Cause report retention migration is not applied." : "Cause report retention lookup failed.");
  const candidates = (data ?? []) as RetentionCandidate[];
  const result = await purgeCauseReportCandidates(candidates, now,
    async paths => !(await admin.storage.from(CAUSE_REPORT_EVIDENCE_BUCKET).remove(paths)).error,
    async (id, paths) => {
      const saved = await admin.rpc("purge_cause_report_evidence", { p_report_id: id, p_expected_paths: paths });
      if (saved.error) throw saved.error;
      return saved.data === true;
    });
  return { ok: true, ...result, more: candidates.length === RETENTION_BATCH };
}
