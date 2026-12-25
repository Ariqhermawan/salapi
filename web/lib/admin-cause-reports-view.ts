import { CAUSE_REPORT_STATUSES, causeReportCampaignId, causeReportDeployment, type CauseReportStatus } from "./cause-reports.ts";
import { REPORT_HOLD_SECONDS } from "./cause-v2-manage.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

export type AdminCauseReport = {
  id: string; reporterId: string; causeId: string; subjectType: string; subjectId: string;
  reason: string; details: string; status: CauseReportStatus; submittedAt: string;
  statusUpdatedAt: string; closedAt: string | null; evidenceCount: number; evidencePurgeAfter: string | null;
};
/** The Cause v5 cause a report names (lib/server/causeReports.ts reportedCauseV5): the pinned contract, and what the chain shows
 *  of that cause now, times in ms. `chain` is null when it could not be read. */
export type ReportedCauseV5 = { contractId: string; chain: { launchedAt: number; stoppedAt: number | null } | null };

const STATUS_LABEL: Record<CauseReportStatus, string> = {
  received: "Received", under_review: "Under review", resolved: "Resolved", no_action: "No action",
};
const REASON_LABEL: Record<string, string> = {
  fraud: "Fraud", scam: "Scam", misleading_story: "Misleading story",
  money_not_used: "Money not used as promised", other: "Something else",
};
/** A Disaster Vault NGO report (cause id "vault") is about a partner wallet, not a cause. */
const scopeName = (causeId: string) => causeId === "vault" ? "Disaster Vault NGO" : `Cause ${causeId}`;
const DATE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (value: string | number) => DATE.format(new Date(value)) + " WIB";
const queueUrl = (status?: CauseReportStatus, offset = 0, reportId?: string) => {
  const params = new URLSearchParams({ section: "cause-reports" });
  if (status) params.set("status", status);
  if (offset > 0) params.set("offset", String(offset));
  if (reportId) params.set("report", reportId);
  return `/?${params}`;
};

export function renderCauseReportsInbox(viewer: AdminViewer, input: {
  reports?: readonly AdminCauseReport[]; report?: AdminCauseReport; files?: readonly string[];
  status?: CauseReportStatus; offset?: number; error?: string; notice?: string; more?: boolean;
  /** Null when the report names no Cause v5 cause. */
  cause?: ReportedCauseV5 | null;
}): SafeHtml {
  const notice: SafeHtml = input.notice === "updated" ? html`<p class="notice" role="status">Report status updated.</p>`
    : input.notice === "conflict" ? html`<p class="notice warn" role="status">The report changed. Reloaded status is shown below.</p>`
      : input.notice === "unavailable" ? html`<p class="notice warn" role="status">The update could not be confirmed. Check the report status before retrying.</p>` : html``;
  const main = input.report
    ? renderReport(viewer, input.report, input.files ?? [], notice, input.cause ?? null)
    : renderQueue({ ...input, notice });
  return renderShell(viewer, "cause-reports", main);
}

function renderQueue(input: {
  reports?: readonly AdminCauseReport[]; status?: CauseReportStatus; offset?: number; error?: string; notice: unknown; more?: boolean;
}): SafeHtml {
  const rows = input.reports ?? [];
  const offset = input.offset ?? 0;
  return html`
    <header class="head"><div><span class="eyebrow">MODERATION</span><h1>Cause reports</h1><p>Private reports submitted by signed-in users · oldest first</p></div>
      <a class="button ghost" href="/?section=cause-reports">Refresh queue</a></header>
    ${input.notice}
    <section class="panel" aria-labelledby="cause-report-queue-title">
      <div class="panel-title"><div><span class="eyebrow">INBOX</span><h2 id="cause-report-queue-title">Reports</h2></div>
        <span class="tag">${input.error ? "Unavailable" : `${rows.length} shown`}</span></div>
      <nav class="tabs report-tabs" aria-label="Filter reports">
        <a href="/?section=cause-reports"${!input.status ? html` aria-current="page"` : ""}>All</a>
        ${CAUSE_REPORT_STATUSES.map(status => html`<a href="${queueUrl(status)}"${input.status === status ? html` aria-current="page"` : ""}>${STATUS_LABEL[status]}</a>`)}
      </nav>
      ${input.error ? html`<p class="empty" role="status">Cause reports are unavailable. Nothing was changed.</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Submitted</th><th>Cause</th><th>Reason</th><th>Status</th><th>Evidence</th><th></th></tr></thead>
          <tbody>${rows.map(report => html`<tr>
            <td data-label="Submitted">${when(report.submittedAt)}</td>
            <td data-label="Cause"><strong>${scopeName(report.causeId)}</strong><small>${report.subjectType} · ${report.subjectId}</small></td>
            <td data-label="Reason">${REASON_LABEL[report.reason] ?? report.reason}</td>
            <td data-label="Status"><span class="pill report-status ${report.status}">${STATUS_LABEL[report.status]}</span></td>
            <td data-label="Evidence">${report.evidenceCount}</td>
            <td data-label="Review"><a class="button ghost small" href="${queueUrl(input.status, offset, report.id)}">Review</a></td>
          </tr>`)}</tbody></table></div>`
        : html`<p class="empty">No reports in this queue.</p>`}
      <div class="pager"><span>${input.more ? "More reports are available." : ""}</span><span>
        ${offset > 0 ? html`<a href="${queueUrl(input.status, Math.max(0, offset - 50))}">← Previous</a>` : ""}
        ${rows.length === 50 ? html`<a href="${queueUrl(input.status, offset + 50)}">Next →</a>` : ""}</span></div>
    </section>
    <footer class="foot">Private moderation queue · evidence links expire after 60 seconds · evidence is purged 90 days after closure</footer>`;
}

/** Every contract counts its causes from 1 again, so a report from before the launch is about another cause. */
const beforeLaunch = (report: AdminCauseReport, chain: ReportedCauseV5["chain"]) => chain !== null && Date.parse(report.submittedAt) < chain.launchedAt;

/** What a report's status does to the money of the Cause v5 cause it names. The server leaves out a report from before the
 *  cause's launch (lib/server/causeV5Views.ts readCauseV5Reports): that one is about another cause, so it holds nothing. */
function holdsNote(report: AdminCauseReport, chain: ReportedCauseV5["chain"]): string {
  if (beforeLaunch(report, chain))
    return "This report is from before the cause that has this number now was launched. It holds no money, whatever its status.";
  if (chain && chain.stoppedAt !== null)
    return "This cause is stopped for good, so nothing can be withdrawn, proven or sent to an exchange, whatever the status of this report. Fee and tips a proof already unlocked can still be moved to the organizer's Personal wallet.";
  return `${chain === null ? "This cause could not be read just now. If this report is from before its launch, it holds no money. If not: " : ""}${
    report.status === "received" ? "Under review stops every withdrawal of this cause at once." : "Withdrawals of this cause are stopped."
  } The stop has no day limit: it ends when every report under review on this cause is closed. While a report is open, the organizer's proof waits too, and with it the fee and tips, for at most ${
    String(REPORT_HOLD_SECONDS / 86_400n)} days from the oldest open report. Fee and tips a proof already unlocked can still be moved to the organizer's Personal wallet, but during a review not to an exchange.`;
}

/** Only the contract's admin key can stop a Cause v5 cause, and no server code reads or uses it (docs/operations/cause-v5-money-rules.md,
 *  "Stopping a cause for good"). So this says what the chain shows and writes the two commands out; the owner runs them. */
function stopPart(report: AdminCauseReport, cause: ReportedCauseV5 | null): SafeHtml | null {
  const id = causeReportDeployment(report.causeId) === "v5" ? causeReportCampaignId(report.causeId) : null;
  if (id === null || !cause) return null;
  const { contractId, chain } = cause, open = report.status === "received" || report.status === "under_review";
  const title = html`<h3>Stop this cause for good</h3>`;
  if (beforeLaunch(report, chain)) return html`${title}
      <p class="muted">This report is from before the cause that has this number now was launched, so it is about another cause. There is nothing to stop here.</p>`;
  if (chain && chain.stoppedAt !== null) return html`${title}
      <p class="notice" role="status">The contract shows this cause as stopped since ${when(chain.stoppedAt)}.</p>
      <p class="muted">Donations, withdrawals and proofs ended then, and every donor can take their part back on the cause's page for one year from that day. It can't be undone${open ? ", so closing this report opens no withdrawal again" : ""}.</p>`;
  const command = `stellar contract invoke --network testnet --id ${contractId} --source salapi-cause-v5-admin-20261220`;
  return html`${title}
      ${chain ? html`<p class="muted">The contract shows this cause as not stopped.</p>`
        : html`<p class="notice warn" role="status">The contract could not be read just now, so this page can't say whether the cause is already stopped. The first command shows it.</p>`}
      <p class="muted">Stopping ends donations, withdrawals and proofs at once, and every donor can take their part back on the cause's page for one year. It can't be undone.${
        open ? " Close this report only after it, because closing it can let the organizer withdraw again." : ""}</p>
      <p class="muted">There is no button: only the owner can do it, in WSL on the laptop that holds the admin key. Click a command to select all of it, then copy it.</p>
      <p class="muted">1. Look first. This changes nothing. Check the title, the <b>creator</b>, and that <b>frozen_at</b> is null.${chain ? "" : html` Check too that <b>created_at</b> is not above ${
        String(Math.floor(Date.parse(report.submittedAt) / 1000))}: if it is, this report is about an earlier cause with the same number, and this one must not be stopped for it.`}</p>
      <code class="id">${command} --send=no -- campaign --id ${id}</code>
      <p class="muted">2. Then stop it, for good.</p>
      <code class="id">${command} -- freeze --id ${id}</code>`;
}

function renderReport(viewer: AdminViewer, report: AdminCauseReport, files: readonly string[], notice: SafeHtml, cause: ReportedCauseV5 | null): SafeHtml {
  const nextStatuses = report.status === "received" ? ["under_review"] as const
    : report.status === "under_review" ? ["resolved", "no_action"] as const : [];
  // Only on Cause v5 does the status itself stop money (lib/cause-v5-view-model.ts sendBlock and proofBlock).
  const holds = nextStatuses.length > 0 && causeReportDeployment(report.causeId) === "v5";
  return html`
    <header class="head"><div><a class="back" href="/?section=cause-reports">← Back to reports</a><h1>Review report</h1>
      <p>${STATUS_LABEL[report.status]} · submitted ${when(report.submittedAt)}</p></div></header>
    ${notice}
    <section class="panel report-detail" aria-labelledby="report-detail-title">
      <div class="panel-title"><div><span class="eyebrow">${report.subjectType.toUpperCase()}</span><h2 id="report-detail-title">${scopeName(report.causeId)}</h2></div>
        <span class="pill report-status ${report.status}">${STATUS_LABEL[report.status]}</span></div>
      <dl class="report-facts"><div><dt>Reported entity</dt><dd>${report.subjectId}</dd></div>
        <div><dt>Reason</dt><dd>${REASON_LABEL[report.reason] ?? report.reason}</dd></div>
        <div><dt>Reporter ID</dt><dd><code>${report.reporterId}</code></dd></div>
        <div><dt>Last status update</dt><dd>${when(report.statusUpdatedAt)}</dd></div>
        ${report.evidencePurgeAfter ? html`<div><dt>Evidence purge date</dt><dd>${when(report.evidencePurgeAfter)}</dd></div>` : ""}
      </dl>
      <h3>What happened</h3><p class="report-details">${report.details}</p>
      <h3>Evidence · ${report.evidenceCount} ${report.evidenceCount === 1 ? "photo" : "photos"}</h3>
      ${files.length ? html`<div class="report-photos">${files.map((url, index) => html`<a href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="Evidence photo ${index + 1}" loading="lazy"></a>`)}</div>`
        : html`<p class="muted">${report.evidenceCount ? "Evidence could not be loaded." : "Evidence has been purged."}</p>`}
      ${stopPart(report, cause)}
      ${nextStatuses.length ? html`<div class="report-actions"><h3>Update status</h3><p class="muted">The status can move forward once: Received → Under review → Resolved or No action.</p>
        ${holds ? html`<p class="note" id="report-holds">${holdsNote(report, cause?.chain ?? null)}</p>` : ""}
        <div class="report-buttons">${nextStatuses.map(status => html`<form method="post" action="/?section=cause-reports">
          <input type="hidden" name="reportId" value="${report.id}"><input type="hidden" name="expectedStatus" value="${report.status}">
          <button class="button${status === "no_action" ? " ghost" : ""}" name="status" value="${status}"${holds ? html` aria-describedby="report-holds"` : ""}>${STATUS_LABEL[status]}</button>
        </form>`)}</div></div>` : html`<p class="note">This report is closed. Its private evidence will be deleted 90 days after closure.</p>`}
    </section>
    <footer class="foot">Report ${report.id} · signed evidence URLs are valid for 60 seconds</footer>`;
}
