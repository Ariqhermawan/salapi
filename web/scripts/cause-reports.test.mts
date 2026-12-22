import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canTransitionCauseReport, causeReportEvidencePurgeDue, causeReportReason, purgeCauseReportCandidates,
  causeReportCampaignId, causeReportDeployment, isCauseReportId, isCauseV2ReportId, ownCauseReportsEnvelope, validCauseReportEvidencePath,
} from "../lib/cause-reports.ts";
import { adminHostRoute, isAdminHost } from "../lib/admin-host.ts";
import { renderCauseReportsInbox, type AdminCauseReport } from "../lib/admin-cause-reports-view.ts";
import { reportResponse, reportSubmissionResponse } from "../app/api/cause-reports/http.ts";

const reporterId = "00000000-0000-4000-8000-000000000001";
const causeId = "42";
const evidencePath = reporterId + "/" + causeId + "/00000000-0000-4000-8000-000000000002.jpg";
const now = new Date("2026-11-30T00:00:00.000Z");

test("report reasons and cause IDs stay within the accepted report vocabulary", () => {
  assert.equal(causeReportReason("Fraud"), "fraud");
  assert.equal(causeReportReason("Money not used as promised"), "money_not_used");
  assert.equal(causeReportReason("not a reason"), null);
  assert.equal(isCauseReportId(causeId), true);
  assert.equal(isCauseReportId("v2-42"), true);
  assert.equal(isCauseV2ReportId("v2-42"), true);
  assert.equal(isCauseV2ReportId("42"), false);
  assert.equal(causeReportCampaignId("v2-42"), "42");
  assert.equal(causeReportCampaignId("42"), "42");
  assert.equal(isCauseReportId("0"), false);
  assert.equal(isCauseReportId("18446744073709551616"), false);
  assert.equal(isCauseReportId("v2-18446744073709551616"), false);
  // A USDC cause is reported as `v3-N` (migration 20261204120000 widens the database check); a bare id stays Cause v1 [C18].
  assert.equal(isCauseReportId("v3-42"), true);
  assert.equal(isCauseV2ReportId("v3-42"), true, "a Cause v2-WASM report, verified against its own deployment");
  assert.equal(causeReportCampaignId("v3-42"), "42");
  // K14 causes (route prefix v4) are reported the same way (migration 20261220120000).
  assert.equal(isCauseV2ReportId("v4-42"), true);
  assert.deepEqual(["42", "v2-42", "v3-42", "v4-42"].map(causeReportDeployment), ["v1", "v2", "v3", "v4"]);
  // Cause v5 (migration 20261222100000) is read by its own reader, and an open report stops its proofs (cause-v5-proof.test.mts).
  assert.equal(isCauseReportId("v5-42"), true);
  assert.equal(isCauseV2ReportId("v5-42"), false, "not a Cause v2-WASM cause");
  assert.deepEqual([causeReportCampaignId("v5-42"), causeReportDeployment("v5-42")], ["42", "v5"]);
  for (const bad of ["v1-42", "v6-42", "v5-0", "v3-0", "v3-042", "v3-18446744073709551616"]) assert.equal(isCauseReportId(bad), false, bad);
  assert.match(readFileSync(new URL("../lib/server/causeReports.ts", import.meta.url), "utf8"),
    /publicCauseV2ReportTarget\(campaignId, causeDeployment\(causeReportDeployment\(causeId\)\)\)/);
  assert.match(readFileSync(new URL("../lib/server/causeReports.ts", import.meta.url), "utf8"),
    /=== "v5"\) \{[^}]*readCauseV5\(BigInt\(campaignId\)\)[^}]*"cause_unavailable"[^}]*cause\.campaign\.creator/, "checked on the v5 contract itself");
});

test("moderation allows only the decided status lifecycle", () => {
  assert.equal(canTransitionCauseReport("received", "under_review"), true);
  assert.equal(canTransitionCauseReport("under_review", "resolved"), true);
  assert.equal(canTransitionCauseReport("under_review", "no_action"), true);
  for (const [from, to] of [
    ["received", "resolved"], ["received", "no_action"], ["resolved", "under_review"],
    ["no_action", "resolved"], ["under_review", "received"],
  ]) assert.equal(canTransitionCauseReport(from, to), false);
});

test("evidence paths are bound to the reporter and cause", () => {
  assert.equal(validCauseReportEvidencePath(evidencePath, reporterId, causeId), true);
  assert.equal(validCauseReportEvidencePath(reporterId + "/v2-" + causeId + "/00000000-0000-4000-8000-000000000002.jpg", reporterId, "v2-" + causeId), true);
  assert.equal(validCauseReportEvidencePath(evidencePath, "00000000-0000-4000-8000-000000000003", causeId), false);
  assert.equal(validCauseReportEvidencePath(evidencePath, reporterId, "43"), false);
  assert.equal(validCauseReportEvidencePath(reporterId + "/v3-" + causeId + "/00000000-0000-4000-8000-000000000002.jpg", reporterId, "v3-" + causeId), true);
  assert.equal(validCauseReportEvidencePath(reporterId + "/v2-" + causeId + "/00000000-0000-4000-8000-000000000002.jpg", reporterId, "v3-" + causeId), false);
  assert.equal(validCauseReportEvidencePath(reporterId + "/" + causeId + "/../private.jpg", reporterId, causeId), false);
});

test("reporter status responses carry the verified owner ID with only their own report projections", () => {
  const reports = [{ id: "report-1", status: "received" }];
  assert.deepEqual(ownCauseReportsEnvelope(reporterId, reports), { ok: true, ownerId: reporterId, reports });
});

test("moderator inbox renders private detail safely and exposes only valid next status actions", () => {
  const report: AdminCauseReport = {
    id: "00000000-0000-4000-8000-000000000003", reporterId, causeId, subjectType: "cause", subjectId: causeId,
    reason: "fraud", details: `<script>alert("x")</script> but the message is long enough`, status: "under_review",
    submittedAt: now.toISOString(), statusUpdatedAt: now.toISOString(), closedAt: null,
    evidenceCount: 1, evidencePurgeAfter: null,
  };
  const page = renderCauseReportsInbox({ viewerId: reporterId, viewerEmail: null, appUrl: "https://salapi.app" }, {
    report, files: ["https://supabase.example/storage/v1/object/sign/campaign-report-evidence/private.jpg?token=secret"],
    notice: "updated",
  }).value;
  assert.match(page, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(page, /<script>alert/);
  assert.match(page, /Report status updated/);
  assert.match(page, /Evidence photo 1/);
  assert.match(page, /name="status" value="resolved"/);
  assert.match(page, /name="status" value="no_action"/);
  assert.doesNotMatch(page, /name="status" value="received"/);
  assert.match(page, /href="\/\?section=cause-reports/);
});

test("retention only purges due terminal evidence and is inert after purge", () => {
  const due = { status: "resolved", purgeAfter: "2026-11-29T00:00:00.000Z", purgedAt: null, evidenceCount: 5, now };
  assert.equal(causeReportEvidencePurgeDue(due), true);
  assert.equal(causeReportEvidencePurgeDue({ ...due, status: "no_action" }), true);
  assert.equal(causeReportEvidencePurgeDue({ ...due, purgeAfter: "2026-12-01T00:00:00.000Z" }), false);
  assert.equal(causeReportEvidencePurgeDue({ ...due, status: "under_review" }), false);
  assert.equal(causeReportEvidencePurgeDue({ ...due, purgedAt: now.toISOString(), evidenceCount: 0 }), false);
  assert.equal(causeReportEvidencePurgeDue({ ...due, evidenceCount: 0 }), false);
});

test("retention retries after a storage deletion succeeds but its database marker fails", async () => {
  const candidate = {
    id: "00000000-0000-4000-8000-000000000003", reporter_id: reporterId, cause_id: causeId,
    status: "resolved", evidence_paths: [evidencePath], evidence_purge_after: "2026-11-29T00:00:00.000Z",
  };
  const order: string[] = [];
  const failed = await purgeCauseReportCandidates([candidate], now, async () => {
    order.push("remove"); return true;
  }, async () => {
    order.push("mark"); throw new Error("temporary database failure");
  });
  assert.deepEqual(failed, { scanned: 1, purged: 0, failed: 1 });
  const retried = await purgeCauseReportCandidates([candidate], now, async paths => {
    order.push("remove"); assert.deepEqual(paths, [evidencePath]); return true;
  }, async id => {
    order.push("mark"); assert.equal(id, candidate.id); return true;
  });
  assert.deepEqual(retried, { scanned: 1, purged: 1, failed: 0 });
  assert.deepEqual(order, ["remove", "mark", "remove", "mark"]);

  let removed = false;
  const future = await purgeCauseReportCandidates([{ ...candidate, evidence_purge_after: "2026-12-01T00:00:00.000Z" }], now,
    async () => { removed = true; return true; }, async () => true);
  assert.equal(removed, false);
  assert.equal(future.purged, 0);
});

test("report POST returns 201 only for confirmed submissions", async () => {
  const cases = [
    [{ ok: false, code: "unauthenticated", error: "Sign in" }, 401],
    [{ ok: false, code: "invalid_input", error: "Invalid" }, 400],
    [{ ok: false, code: "rate_limited", error: "Slow down" }, 429],
    [{ ok: false, code: "not_configured", error: "Unavailable" }, 503],
    [{ ok: true, reportId: "00000000-0000-4000-8000-000000000003", status: "received" }, 201],
  ] as const;
  for (const [result, expected] of cases) {
    const response = reportSubmissionResponse(result);
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(reportResponse({ ok: true }).status, 200);
  assert.equal(reportSubmissionResponse({ ok: true } as never).status, 503);
});

test("admin host permits only the moderation API shapes added for reports", () => {
  assert.equal(isAdminHost("ADMIN.salapi.app"), true);
  assert.equal(isAdminHost("admin.localhost"), true);
  assert.equal(isAdminHost("admin.example.com"), false);
  assert.equal(adminHostRoute("admin.salapi.app", "/api/admin/cause-reports"), "pass");
  assert.equal(adminHostRoute("admin.salapi.app", "/api/admin/cause-reports/00000000-0000-4000-8000-000000000003/evidence"), "pass");
  assert.equal(adminHostRoute("admin.salapi.app", "/api/admin/cause-reports/public"), "not-found");
  assert.equal(adminHostRoute("admin.example.com", "/"), "pass");
});

test("database purge clears only evidence paths and marks them purged atomically", () => {
  const migration = readFileSync(new URL("../supabase/migrations/20261130120000_cause_reports.sql", import.meta.url), "utf8");
  assert.match(migration, /evidence_purged_at is null and cardinality\(evidence_paths\) between 1 and 5/i);
  assert.match(migration, /evidence_purged_at is not null and cardinality\(evidence_paths\) = 0/i);
  assert.match(migration, /set evidence_paths = '\{\}', evidence_purged_at = clock_timestamp\(\), updated_at = clock_timestamp\(\)/i);
  assert.match(migration, /status in \('resolved', 'no_action'\) and evidence_purge_after <= clock_timestamp\(\)/i);
  assert.match(migration, /evidence_purge_after = closed_at \+ interval '90 days'/i);
  assert.match(migration, /v_now \+ interval '90 days'/i);
  assert.doesNotMatch(migration, /delete from public\.cause_reports/i);
  assert.doesNotMatch(migration, /(?:insert into|update|delete from) public\.app_feedback\b/i);
  const v2Migration = readFileSync(new URL("../supabase/migrations/20261202120000_cause_report_v2_ids.sql", import.meta.url), "utf8");
  assert.match(v2Migration, /\^\(v2-\)\?\[1-9\]\[0-9\]/);
  assert.match(v2Migration, /create or replace function public\.submit_cause_report/i);
  assert.match(v2Migration, /p_subject_type = 'cause' and p_subject_id <> p_cause_id/i);
  const workflow = readFileSync(new URL("../../.github/workflows/cause-report-retention.yml", import.meta.url), "utf8");
  assert.match(workflow, /while true; do[\s\S]+?\.more/);
});
