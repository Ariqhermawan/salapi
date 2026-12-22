export const CAUSE_REPORT_STATUSES = ["received", "under_review", "resolved", "no_action"] as const;
export type CauseReportStatus = typeof CAUSE_REPORT_STATUSES[number];

export const CAUSE_REPORT_REASONS = {
  Fraud: "fraud",
  Scam: "scam",
  "Misleading story": "misleading_story",
  "Money not used as promised": "money_not_used",
  "Something else": "other",
} as const;
export type CauseReportReasonLabel = keyof typeof CAUSE_REPORT_REASONS;
export type CauseReportReason = typeof CAUSE_REPORT_REASONS[CauseReportReasonLabel];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CAUSE_ID = /^[1-9][0-9]{0,19}$/;
const REPORT_ENTITY_TYPES = ["cause", "ngo", "organizer"] as const;

export function isCauseReportStatus(value: unknown): value is CauseReportStatus {
  return typeof value === "string" && CAUSE_REPORT_STATUSES.includes(value as CauseReportStatus);
}

export function causeReportReason(value: unknown): CauseReportReason | null {
  return typeof value === "string" && Object.hasOwn(CAUSE_REPORT_REASONS, value)
    ? CAUSE_REPORT_REASONS[value as CauseReportReasonLabel]
    : null;
}

export function isCauseReportId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const campaignId = causeReportCampaignId(value);
  return campaignId !== null;
}

/** A report on a Cause v2-WASM cause: `v2-N` (XLM) or `v3-N` / `v4-N` (USDC). A bare id is Cause v1 [C18]. */
export function isCauseV2ReportId(value: unknown): value is string {
  return typeof value === "string" && ["v2", "v3", "v4"].includes(causeReportDeployment(value)) && isCauseReportId(value);
}

/** The deployment a report id names: `vN-…` → vN (v2 to v5), a bare id → v1 (its meaning in reports). */
export function causeReportDeployment(value: string): "v1" | "v2" | "v3" | "v4" | "v5" {
  const key = /^(v[2345])-/.exec(value)?.[1];
  return key === "v2" || key === "v3" || key === "v4" || key === "v5" ? key : "v1";
}

export function causeReportCampaignId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const campaignId = /^v[2345]-/.test(value) ? value.slice(3) : value;
  return CAUSE_ID.test(campaignId) && BigInt(campaignId) <= (1n << 64n) - 1n ? campaignId : null;
}

/** A Disaster Vault NGO report (source `Ngo.tsx` ReportSheet): a partner wallet, not a cause. It is stored with this scope
 *  in place of a cause id, subject `ngo` and the wallet as the subject (migration 20261214120000). */
export const VAULT_REPORT_SCOPE = "vault";
const STELLAR_ACCOUNT = /^G[A-Z2-7]{55}$/;

/** A report's scope: a cause id, or the vault scope of an NGO wallet report. */
export function isReportScopeId(value: unknown): value is string {
  return value === VAULT_REPORT_SCOPE || isCauseReportId(value);
}

/** The vault scope holds only an NGO wallet: subject `ngo` and a Stellar account address (the server checks its checksum). */
export function isVaultNgoReport(scope: unknown, subjectType: unknown, subjectId: unknown): boolean {
  return scope === VAULT_REPORT_SCOPE && subjectType === "ngo" && typeof subjectId === "string" && STELLAR_ACCOUNT.test(subjectId);
}

export function isReportEntityType(value: unknown): value is typeof REPORT_ENTITY_TYPES[number] {
  return typeof value === "string" && REPORT_ENTITY_TYPES.includes(value as typeof REPORT_ENTITY_TYPES[number]);
}

export function isReportUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function reportDetails(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const details = value.trim();
  return details.length >= 10 && details.length <= 3000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(details)
    ? details
    : null;
}

export function ownCauseReportsEnvelope<T>(ownerId: string, reports: T[]) {
  return { ok: true as const, ownerId, reports };
}

export function canTransitionCauseReport(from: unknown, to: unknown): to is CauseReportStatus {
  if (!isCauseReportStatus(from) || !isCauseReportStatus(to)) return false;
  return from === "received" && to === "under_review"
    || from === "under_review" && (to === "resolved" || to === "no_action");
}

export function causeReportEvidencePurgeDue(input: {
  status: unknown; purgeAfter: unknown; purgedAt: unknown; evidenceCount: unknown; now?: Date;
}): boolean {
  if ((input.status !== "resolved" && input.status !== "no_action") || input.purgedAt !== null
    || !Number.isInteger(input.evidenceCount) || Number(input.evidenceCount) < 1 || Number(input.evidenceCount) > 5
    || typeof input.purgeAfter !== "string" || !Number.isFinite(Date.parse(input.purgeAfter))) return false;
  return Date.parse(input.purgeAfter) <= (input.now ?? new Date()).getTime();
}

export type CauseReportRetentionCandidate = {
  id: unknown; reporter_id: unknown; cause_id: unknown; status: unknown;
  evidence_paths: unknown; evidence_purge_after: unknown;
};

/** Removes private objects before marking the row, so a retry can finish a partial purge. */
export async function purgeCauseReportCandidates(
  candidates: readonly CauseReportRetentionCandidate[],
  now: Date,
  remove: (paths: string[]) => Promise<boolean>,
  markPurged: (id: string, paths: string[]) => Promise<boolean>,
) {
  let purged = 0, failed = 0;
  for (const row of candidates) {
    const paths = row.evidence_paths;
    if (!isReportUuid(row.id) || !isReportUuid(row.reporter_id) || !isReportScopeId(row.cause_id)
      || !Array.isArray(paths) || !causeReportEvidencePurgeDue({ status: row.status, purgeAfter: row.evidence_purge_after,
        purgedAt: null, evidenceCount: paths.length, now })
      || !paths.every(path => validCauseReportEvidencePath(path, row.reporter_id, row.cause_id))) {
      failed++;
      continue;
    }
    try {
      if (!await remove(paths)) { failed++; continue; }
      if (await markPurged(row.id, paths)) purged++;
    } catch { failed++; }
  }
  return { scanned: candidates.length, purged, failed };
}

export function validCauseReportEvidencePath(path: unknown, reporterId: unknown, causeId: unknown): path is string {
  if (!isReportUuid(reporterId) || !isReportScopeId(causeId) || typeof path !== "string") return false;
  const prefix = `${reporterId}/${causeId}/`;
  return path.startsWith(prefix) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/i.test(path.slice(prefix.length));
}
