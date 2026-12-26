import { CAUSE_REPORT_STATUSES, causeReportCampaignId, causeReportDeployment, type CauseReportStatus } from "./cause-reports.ts";
import { REPORT_HOLD_SECONDS } from "./cause-v2-manage.ts";
import { causeShell, notice, when } from "./admin-cause-frame.ts";
import { html, type SafeHtml } from "./admin-html.ts";
import { choices } from "./admin-kit.ts";
import type { AdminViewer } from "./admin-view.ts";

export type AdminCauseReport = {
  id: string; reporterId: string; causeId: string; subjectType: string; subjectId: string;
  reason: string; details: string; status: CauseReportStatus; submittedAt: string;
  statusUpdatedAt: string; closedAt: string | null; evidenceCount: number; evidencePurgeAfter: string | null;
};
/** The Cause v5 cause a report names (lib/server/causeReports.ts reportedCauseV5): the pinned contract, and what the chain shows
 *  of that cause now, times in ms. `chain` is null when it could not be read. */
export type ReportedCauseV5 = { contractId: string; chain: { launchedAt: number; stoppedAt: number | null } | null };

const STATUS_LABEL: Record<CauseReportStatus, string> = { received: "Masuk", under_review: "Sedang ditinjau", resolved: "Selesai", no_action: "Tidak ditindak" };
const REASON_LABEL: Record<string, string> = { fraud: "Penipuan", scam: "Scam", misleading_story: "Cerita menyesatkan", money_not_used: "Uang tidak dipakai sesuai janji", other: "Lainnya" };
/** A Disaster Vault NGO report (cause id "vault") is about a partner wallet, not a cause. */
const scopeName = (causeId: string) => causeId === "vault" ? "NGO Disaster Vault" : `Cause ${causeId}`;
const subject = ({ subjectType, subjectId }: AdminCauseReport) => `${subjectType === "ngo" ? "NGO" : subjectType} ${subjectId}`;
const pill = (status: CauseReportStatus) => html`<span class="pill report-status ${status}">${STATUS_LABEL[status]}</span>`;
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
  const said = input.notice === "updated" ? notice("Status laporan tersimpan.")
    : input.notice === "conflict" ? notice("Laporan ini sudah berubah lebih dulu. Status terbarunya ada di bawah.", true)
      : input.notice === "unavailable" ? notice("Belum pasti tersimpan. Cek status laporannya sebelum mencoba lagi.", true) : "";
  return causeShell(viewer, "cause-reports", "Laporan cause", "Laporan dari pengguna, yang paling lama menunggu di atas. Hanya tim yang bisa melihatnya.",
    html`${said}${input.report ? renderReport(input.report, input.files ?? [], input.cause ?? null) : renderQueue(input)}`);
}

function renderQueue({ reports: rows = [], status, offset = 0, error, more }: { reports?: readonly AdminCauseReport[]; status?: CauseReportStatus; offset?: number; error?: string; more?: boolean }): SafeHtml {
  return html`<section class="cf" aria-label="Saringan">${choices("Status laporan", [{ label: "Semua", href: queueUrl(), on: !status }, ...CAUSE_REPORT_STATUSES.map(item => ({ label: STATUS_LABEL[item], href: queueUrl(item), on: item === status }))])}</section>
    ${error ? html`<p class="empty" role="status">Laporan belum terbaca. Tidak ada yang diubah.</p>`
      : rows.length ? html`<ul class="cz qz" aria-label="Daftar laporan">${rows.map((report, i) => html`<li style="--i:${Math.min(i, 8)}"><div class="id1"><p class="pl">${pill(report.status)}</p>
          <p class="ti">${REASON_LABEL[report.reason] ?? report.reason}, ${scopeName(report.causeId)}</p><p class="clip">${report.details}</p>
          <p>${report.subjectType !== "cause" && html`${subject(report)} · `}<span class="nb">${when(report.submittedAt)}</span> · ${report.evidenceCount ? `${report.evidenceCount} foto bukti` : "tanpa foto"}</p></div>
        <div class="do"><a class="button ghost small" href="${queueUrl(status, offset, report.id)}" aria-label="Tinjau laporan ${scopeName(report.causeId)}">Tinjau</a></div></li>`)}</ul>`
      : html`<p class="empty">Tidak ada laporan ${status ? "dengan status ini" : "yang masuk"}.</p>`}
    ${(offset > 0 || more) && html`<div class="pager"><span></span><span>${offset > 0 && html`<a href="${queueUrl(status, Math.max(0, offset - 50))}">← Sebelumnya</a>`}${more && html`<a href="${queueUrl(status, offset + 50)}">Berikutnya →</a>`}</span></div>`}
    <footer class="foot">Link foto bukti berlaku 60 detik. Fotonya dihapus 90 hari setelah laporan ditutup.</footer>`;
}

/** Every contract counts its causes from 1 again, so a report from before the launch is about another cause. */
const beforeLaunch = (report: AdminCauseReport, chain: ReportedCauseV5["chain"]) => chain !== null && Date.parse(report.submittedAt) < chain.launchedAt;

/** What a report's status does to the money of the Cause v5 cause it names. The server leaves out a report from before the
 *  cause's launch (lib/server/causeV5Views.ts readCauseV5Reports): that one is about another cause, so it holds nothing. */
function holdsNote(report: AdminCauseReport, chain: ReportedCauseV5["chain"]): string {
  if (beforeLaunch(report, chain))
    return "Laporan ini dikirim sebelum cause yang sekarang memakai nomor ini dibuka. Apa pun statusnya, laporan ini tidak menahan uang.";
  if (chain && chain.stoppedAt !== null)
    return "Cause ini sudah dibekukan permanen. Apa pun status laporan ini, tidak ada yang bisa ditarik, dibuktikan, atau dikirim ke exchange. Fee dan tip yang sudah terbuka karena bukti masih bisa dipindahkan ke wallet Personal penggalang.";
  return `${chain === null ? "Cause ini belum terbaca saat ini. Kalau laporan ini dikirim sebelum cause-nya dibuka, laporan ini tidak menahan uang. Kalau bukan: " : ""}${
    report.status === "received" ? "Status Sedang ditinjau langsung menghentikan semua penarikan cause ini." : "Penarikan cause ini sedang berhenti."
  } Berhentinya tidak punya batas hari: penarikan jalan lagi setelah semua laporan yang sedang ditinjau untuk cause ini ditutup. Selama ada laporan terbuka, bukti dari penggalang juga menunggu, dan bersamanya fee dan tip, paling lama ${
    String(REPORT_HOLD_SECONDS / 86_400n)} hari sejak laporan terbuka yang paling lama. Fee dan tip yang sudah terbuka karena bukti masih bisa dipindahkan ke wallet Personal penggalang, tetapi selama ditinjau tidak bisa ke exchange.`;
}

/** Only the contract's admin key can stop a Cause v5 cause, and no server code reads or uses it (docs/operations/cause-v5-money-rules.md,
 *  "Stopping a cause for good"). So this says what the chain shows and writes the two commands out; the owner runs them. */
function stopPart(report: AdminCauseReport, cause: ReportedCauseV5 | null): SafeHtml | null {
  const id = causeReportDeployment(report.causeId) === "v5" ? causeReportCampaignId(report.causeId) : null;
  if (id === null || !cause) return null;
  const { contractId, chain } = cause, open = report.status === "received" || report.status === "under_review";
  const title = html`<h3 id="bekukan">Bekukan permanen di kontrak</h3>`;
  if (beforeLaunch(report, chain)) return html`${title}
      <p class="muted">Laporan ini dikirim sebelum cause yang sekarang memakai nomor ini dibuka, jadi isinya tentang cause lain. Tidak ada yang perlu dibekukan di sini.</p>`;
  if (chain && chain.stoppedAt !== null) return html`${title}
      <p class="notice" role="status">Di kontrak, cause ini sudah dibekukan sejak ${when(chain.stoppedAt)}.</p>
      <p class="muted">Donasi, penarikan, dan bukti berhenti sejak itu, dan setiap donatur bisa mengambil kembali bagiannya di halaman cause selama satu tahun dari hari itu. Ini tidak bisa dibatalkan${open ? ", jadi menutup laporan ini tidak membuka penarikan lagi" : ""}.</p>`;
  const command = `stellar contract invoke --network testnet --id ${contractId} --source salapi-cause-v5-admin-20261220`;
  return html`${title}
      ${chain ? html`<p class="muted">Di kontrak, cause ini belum dibekukan.</p>`
        : html`<p class="notice warn" role="status">Kontraknya belum terbaca saat ini, jadi halaman ini belum tahu apakah cause ini sudah dibekukan. Perintah pertama menunjukkannya.</p>`}
      <p class="muted">Membekukan langsung menghentikan donasi, penarikan, dan bukti, dan setiap donatur bisa mengambil kembali bagiannya di halaman cause selama satu tahun. Ini tidak bisa dibatalkan.${
        open ? " Tutup laporan ini hanya sesudahnya, karena menutupnya bisa membuat penggalang menarik uang lagi." : ""}</p>
      <p class="muted">Tidak ada tombolnya: hanya pemilik yang bisa, di WSL pada laptop yang menyimpan kunci admin. Klik sebuah perintah untuk memilih semuanya, lalu salin.</p>
      <p class="muted">1. Lihat dulu. Ini tidak mengubah apa pun. Cek judulnya, <b>creator</b>, dan bahwa <b>frozen_at</b> masih null.${chain ? "" : html` Cek juga bahwa <b>created_at</b> tidak lebih dari ${
        String(Math.floor(Date.parse(report.submittedAt) / 1000))}: kalau lebih, laporan ini tentang cause sebelumnya dengan nomor yang sama, dan cause yang ini tidak boleh dibekukan karenanya.`}</p>
      <code class="id">${command} --send=no -- campaign --id ${id}</code>
      <p class="muted">2. Lalu bekukan, untuk selamanya.</p>
      <code class="id">${command} -- freeze --id ${id}</code>`;
}

function renderReport(report: AdminCauseReport, files: readonly string[], cause: ReportedCauseV5 | null): SafeHtml {
  const nextStatuses = report.status === "received" ? ["under_review"] as const
    : report.status === "under_review" ? ["resolved", "no_action"] as const : [];
  // Only on Cause v5 does the status itself stop money (lib/cause-v5-view-model.ts sendBlock and proofBlock).
  const version = causeReportDeployment(report.causeId), number = causeReportCampaignId(report.causeId), holds = nextStatuses.length > 0 && version === "v5";
  return html`<section class="panel report-detail" aria-labelledby="report-detail-title">
      <a class="back" href="/?section=cause-reports">← Semua laporan</a>
      <div class="panel-title"><h2 id="report-detail-title">${scopeName(report.causeId)}</h2>${pill(report.status)}</div>
      <dl class="report-facts"><div><dt>Alasan</dt><dd>${REASON_LABEL[report.reason] ?? report.reason}</dd></div>
        <div><dt>Yang dilaporkan</dt><dd>${subject(report)}</dd></div>
        <div><dt>Dikirim</dt><dd>${when(report.submittedAt)}</dd></div>
        <div><dt>Status terakhir berubah</dt><dd>${when(report.statusUpdatedAt)}</dd></div>
        <div><dt>ID pelapor</dt><dd><a href="/?user=${report.reporterId}">${report.reporterId}</a></dd></div>
        ${report.evidencePurgeAfter && html`<div><dt>Foto bukti dihapus</dt><dd>${when(report.evidencePurgeAfter)}</dd></div>`}
      </dl>
      <h3>Isi laporan</h3><p class="report-details">${report.details}</p>
      <h3>Foto bukti (${report.evidenceCount})</h3>
      ${files.length ? html`<div class="report-photos">${files.map((url, index) => html`<a href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="Foto bukti ${index + 1}" loading="lazy"></a>`)}</div>`
        : html`<p class="muted">${report.evidenceCount ? "Foto bukti belum bisa dimuat." : "Tidak ada foto, atau fotonya sudah dihapus."}</p>`}
      ${number && html`<h3>Tahan sementara</h3><p class="muted">Menahan cause bisa dibuka lagi kapan saja dan tidak mengubah apa pun di Stellar. <a href="/?section=causes&amp;status=semua&amp;q=${version}-${number}">Buka cause ini di daftar</a></p>`}
      ${stopPart(report, cause)}
      ${nextStatuses.length ? html`<div class="report-actions"><h3>Ubah status</h3><p class="muted">Status hanya bisa maju: Masuk, Sedang ditinjau, lalu Selesai atau Tidak ditindak.</p>
        ${holds ? html`<p class="note" id="report-holds">${holdsNote(report, cause?.chain ?? null)}</p>` : ""}
        <div class="report-buttons">${nextStatuses.map(status => html`<form method="post" action="/?section=cause-reports">
          <input type="hidden" name="reportId" value="${report.id}"><input type="hidden" name="expectedStatus" value="${report.status}">
          <button class="button${status === "no_action" ? " ghost" : ""}" name="status" value="${status}"${holds ? html` aria-describedby="report-holds"` : ""}>${STATUS_LABEL[status]}</button>
        </form>`)}</div></div>` : html`<p class="note">Laporan ini sudah ditutup. Foto buktinya dihapus 90 hari setelah ditutup.</p>`}
    </section>
    <footer class="foot">Laporan ${report.id}. Link foto bukti berlaku 60 detik.</footer>`;
}
