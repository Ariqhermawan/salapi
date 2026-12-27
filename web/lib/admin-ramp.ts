// The admin "Isi saldo & Tarik dana" section (admin.salapi.app/?section=ramp): every order of Add money and Withdraw in a
// local currency (lib/ramp.ts), read-only. Pure: data in, HTML out. lib/server/adminRamp.ts loads the data.
import { html, type SafeHtml } from "./admin-html.ts";
import { sevenDecimals } from "./admin-receipts-view.ts";
import { onlyCounted, SEGMENT_LABEL, type AdminSegment } from "./admin-users.ts";
import { leftOutLine, renderShell, type AdminViewer } from "./admin-view.ts";
import { rampMethodName } from "./i18n/ramp.ts";
import { RAMP_OPEN_STAGES, RAMP_PARTNER_NAME, type RampKind, type RampOrder, type RampStage } from "./ramp.ts";

/** `stage` is the stored one: an approval that ran out still reads as waiting until the scheduled look closes it. `segment`: null
 *  when the account is gone. */
export type AdminRampRow = RampOrder & { ownerId: string; username: string | null; segment: AdminSegment | null; wallet: string; sentAt: string | null };
/** "missing": the database has no such table yet. "unavailable": it could not be read. */
export type AdminRampData = { rows: readonly AdminRampRow[]; error?: undefined } | { error: "missing" | "unavailable" };

const PAGE = 50;
/** An order open for longer than this needs a look: every step has its own shorter time limit (lib/server/rampOrders.ts). */
export const RAMP_STUCK_MS = 30 * 60_000;
export const rampStuck = (row: Pick<AdminRampRow, "stage" | "createdAt">, now: Date): boolean =>
  RAMP_OPEN_STAGES.includes(row.stage) && now.getTime() - Date.parse(row.createdAt) > RAMP_STUCK_MS;

const DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const when = (iso: string) => Number.isFinite(Date.parse(iso)) ? `${DATE.format(new Date(iso))} WIB` : "";
const number = (value: number) => value.toLocaleString("id-ID");
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
const EXPLORER = "https://stellar.expert/explorer/testnet";

const KIND: Record<RampKind, string> = { deposit: "Isi saldo", withdraw: "Tarik dana" };
const STAGE: Record<RampStage, string> = {
  started: "Menghubungi mitra", processing: "Diproses mitra", review: "Menunggu persetujuan pengguna", sending: "Dikirim, menunggu Stellar",
  sent: "USDC di mitra, menunggu pencairan", done: "Selesai", cancelled: "Dibatalkan", expired: "Kedaluwarsa", failed: "Gagal",
};
/** A withdrawal that failed after its USDC left: the person's money is with the partner. */
const paidOut = (row: AdminRampRow) => row.kind === "withdraw" && row.stage === "failed" && row.sentAt !== null;

export function adminRampUrl(offset = 0): string {
  return offset > 0 ? `/?section=ramp&offset=${offset}` : "/?section=ramp";
}

function amount(row: AdminRampRow): string {
  const [pays, gets] = row.kind === "deposit" ? ["USD", "USDC"] : ["USDC", "USD"];
  return `${sevenDecimals(row.payUnits)} ${pays} → ${row.getUnits === null ? "belum ada" : `${sevenDecimals(row.getUnits)} ${gets}`}`;
}

/** Totals of all time, of whoever counts, and every order, the stuck ones first, 50 a page. What needs someone (stuck, or
 *  failed after the USDC left) counts everybody's: it is work to do, not a result. */
export function renderRampPanel(viewer: AdminViewer, data: AdminRampData, now: Date, wanted = 0): SafeHtml {
  const head = (action: SafeHtml | string) => html`<header class="head"><div><span class="eyebrow">${RAMP_PARTNER_NAME.toUpperCase()}</span><h1>Isi saldo &amp; Tarik dana</h1>
      <p>Pesanan dengan mata uang lokal di Testnet: USDC benar-benar berpindah, sisi bank hanya simulasi · hanya baca</p></div>${action}</header>`;
  if (data.error) return renderShell(viewer, "ramp", html`${head("")}
    <section class="panel"><p class="empty" role="status">${data.error === "missing" ? "Tabel pesanan belum ada di database ini. Tidak ada yang diubah." : "Pesanan tidak bisa dibaca. Muat ulang dan coba lagi."}</p></section>`);

  const stuck = data.rows.filter(row => rampStuck(row, now)), rows = [...stuck, ...data.rows.filter(row => !rampStuck(row, now))];
  const failed = rows.filter(row => row.stage === "failed").length, lost = rows.filter(paidOut).length;
  const counted = onlyCounted(rows, row => row.segment ?? ""), open = counted.filter(row => RAMP_OPEN_STAGES.includes(row.stage)).length;
  const finished = (kind: RampKind) => {
    const done = counted.filter(row => row.kind === kind && row.stage === "done");
    // The USDC side of a finished order: what Stellar credited, or what the person sent.
    const units = done.reduce((sum, row) => sum + BigInt((kind === "deposit" ? row.getUnits : row.payUnits) ?? "0"), 0n);
    return html`<strong>${sevenDecimals(units.toString())}</strong><small>USDC dari ${number(done.length)} pesanan selesai</small>`;
  };
  // An offset past the end (a stale link) shows the last page, never an empty list.
  const offset = rows.length ? Math.min(wanted, Math.floor((rows.length - 1) / PAGE) * PAGE) : 0, page = rows.slice(offset, offset + PAGE);
  return renderShell(viewer, "ramp", html`
    ${head(html`<a class="button" href="${adminRampUrl(offset)}">↻ Baca ulang</a>`)}
    ${stuck.length ? html`<p class="notice warn" role="status">${number(stuck.length)} pesanan masih terbuka lebih dari 30 menit. Cek status mitra dan cron transaction-receipts.</p>` : ""}
    ${lost ? html`<p class="notice warn" role="status">${number(lost)} penarikan gagal sesudah USDC-nya sampai di mitra. Cocokkan nomor pesanan mitra dan transaksi Stellar sebelum menghubungi pengguna.</p>` : ""}
    <section class="ribbon" aria-label="Angka utama Isi saldo dan Tarik dana">
      <div class="stat blue"><span class="eyebrow">Semua pesanan</span><strong>${number(counted.length)}</strong><small>${number(new Set(counted.map(row => row.ownerId)).size)} orang · ${number(open)} masih terbuka</small></div>
      <div class="stat green"><span class="eyebrow">Isi saldo</span>${finished("deposit")}</div>
      <div class="stat violet"><span class="eyebrow">Tarik dana</span>${finished("withdraw")}</div>
      <div class="stat"><span class="eyebrow">Macet</span><strong>${number(stuck.length)}</strong><small>Semua akun, lebih dari 30 menit · ${number(failed)} gagal sepanjang waktu</small></div>
    </section>
    ${leftOutLine(rows.map(row => row.segment), "pesanan")}
    <section class="panel" aria-labelledby="ramp-title">
      <div class="panel-title"><div><span class="eyebrow">PESANAN</span><h2 id="ramp-title">Yang macet dulu, lalu yang terbaru</h2></div><span class="tag">${number(rows.length)} pesanan</span></div>
      ${page.length ? html`<div class="table-wrap"><table class="users">
        <thead><tr><th>Dibuat</th><th>Akun</th><th>Pesanan</th><th>Jumlah</th><th>Status</th><th>Stellar</th></tr></thead>
        <tbody>${page.map(row => html`<tr>
          <td data-label="Dibuat">${when(row.createdAt)}<small>${row.partnerOrderId ? html`Nomor di mitra <code>${row.partnerOrderId}</code>` : "Belum ada nomor dari mitra"}</small></td>
          <td data-label="Akun"><a href="/?user=${encodeURIComponent(row.ownerId)}">${row.username ? `@${row.username}` : short(row.wallet)}</a><small>${row.segment && row.segment !== "real" ? html`<span class="pill ${row.segment}">${SEGMENT_LABEL[row.segment]}</span>` : ""}${short(row.wallet)}</small></td>
          <td data-label="Pesanan"><strong>${KIND[row.kind]}</strong><small>${row.currency} · ${rampMethodName("id", row.kind, row.method)}</small></td>
          <td data-label="Jumlah">${amount(row)}<small>${row.feeUnits === null ? "Biaya mitra belum ada" : `Biaya mitra ${sevenDecimals(row.feeUnits)}`}</small></td>
          <td data-label="Status">${rampStuck(row, now) ? html`<span class="pill fail">Macet</span>` : ""}<span class="pill ${row.stage === "done" ? "ok" : row.stage === "failed" ? "fail" : ""}">${paidOut(row) ? "Gagal sesudah USDC keluar" : STAGE[row.stage]}</span>
            <small>${row.completedAt ? `Selesai ${when(row.completedAt)}` : row.sentAt ? `USDC keluar ${when(row.sentAt)}` : row.payBy && row.stage === "review" ? `Batas setuju ${when(row.payBy)}` : ""}</small></td>
          <td data-label="Stellar">${row.transactionHash ? html`<a href="${EXPLORER}/tx/${row.transactionHash}" target="_blank" rel="noopener noreferrer"><code>${short(row.transactionHash)}</code> ↗</a>` : "Belum ada"}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="empty">Belum ada pesanan.</p>`}
      <div class="pager"><span>${rows.length > PAGE ? `${number(offset + 1)} sampai ${number(offset + page.length)} dari ${number(rows.length)}` : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminRampUrl(offset - PAGE)}">← Sebelumnya</a>` : ""}
        ${offset + PAGE < rows.length ? html`<a href="${adminRampUrl(offset + PAGE)}">Berikutnya →</a>` : ""}</span></div>
    </section>
    <footer class="foot">Hanya baca: panel ini tidak bisa mengubah, membayar, atau membatalkan pesanan. Waktu dalam WIB.</footer>`);
}
