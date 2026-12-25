// The admin "Receipts" section (admin.salapi.app/?section=receipts): the D4 Send receipts (wallet_send_receipts) and
// their audit trail, read-only, to cross-check a Send against Stellar Testnet when someone asks where their money is.
// Pure: data in, HTML out. lib/server/adminReceipts.ts loads the data; the admin route checks the gate before either.
import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";

export type AdminReceiptStatus = "submitting" | "pending" | "confirmed" | "failed" | "expired";
export const ADMIN_RECEIPT_STATUSES: readonly AdminReceiptStatus[] = ["submitting", "pending", "confirmed", "failed", "expired"];
/** Statuses that need a look: not settled yet, or settled without moving money. */
export const ATTENTION_STATUSES: readonly AdminReceiptStatus[] = ["submitting", "pending", "failed", "expired"];

export type AdminReceiptRow = {
  id: string;
  ownerId: string;
  username: string | null;
  wallet: string;
  asset: "XLM" | "USDC";
  method: "transfer" | "tip";
  recipient: string;
  recipientUsername: string | null;
  amountUnits: string;
  /** The fee ceiling the wallet reviewed. */
  maxFeeStroops: string;
  /** What the chain charged, and to whom; blank until the receipt is settled on chain. */
  feeChargedStroops: string;
  feePayer: string;
  hash: string;
  innerHash: string | null;
  ledger: number | null;
  status: AdminReceiptStatus;
  maxTime: string;
  createdAt: string;
  updatedAt: string;
};

export type AdminReceiptEvent = {
  from: string | null; to: string; rpcStatus: string | null; ledger: number | null; reason: string | null; at: string;
};

export type AdminReceiptState = "attention" | "confirmed";
export type AdminReceiptFilter = { state?: AdminReceiptState; q?: string; offset?: number };
export type AdminReceiptSearch =
  | { kind: "hash"; value: string } | { kind: "wallet"; value: string }
  | { kind: "username"; value: string } | { kind: "receipt"; value: string };

const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const when = (value: string) => Number.isFinite(Date.parse(value)) ? `${DATE.format(new Date(value))} WIB` : "";
const short = (value: string) => value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;
const explorer = (kind: "tx" | "account", id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;

const STATUS_LABEL: Record<AdminReceiptStatus, string> = {
  submitting: "Sedang dikirim", pending: "Menunggu", confirmed: "Terkonfirmasi", failed: "Gagal", expired: "Kedaluwarsa",
};
const STATUS_TONE: Record<AdminReceiptStatus, string> = {
  submitting: "report-status under_review", pending: "report-status under_review", confirmed: "report-status resolved", failed: "fail", expired: "fail",
};
const EVENT_LABEL: Record<string, string> = { ...STATUS_LABEL, review: "Review", cancelled: "Dibatalkan" };
const REASON_LABEL: Record<string, string> = {
  rpc_unreachable: "RPC tidak bisa dihubungi",
  not_found_within_time_bounds: "Belum ditemukan, masih dalam batas waktu",
  rpc_history_gone: "Terlalu lama, RPC sudah tidak menyimpan ledger waktu itu",
  read_on_horizon: "RPC sudah tidak menyimpannya, hasil dibaca dari Horizon",
  not_confirmed: "Belum terkonfirmasi",
  hash_mismatch: "Hash tidak cocok",
  network_or_hash_mismatch: "Jaringan atau hash tidak cocok",
  fee_bump_mismatch: "Fee bump tidak cocok",
  actor_mismatch: "Pengirim tidak cocok",
  action_mismatch: "Kontrak atau method tidak cocok",
  amount_mismatch: "Jumlah tidak cocok",
  unexpected_transfer: "Ada transfer lain dari pengirim",
  invalid_events: "Event transfer tidak terbaca",
  invalid_review: "Review tersimpan tidak terbaca",
  invalid_result: "Hasil transaksi tidak terbaca",
  not_successful: "Transaksi tidak sukses",
};

/** An integer amount with 7 decimals (USDC units or XLM stroops) as id-ID text, never through a float. */
export function sevenDecimals(value: string): string {
  if (!/^\d{1,39}$/.test(value)) return "";
  const units = BigInt(value), whole = units / 10_000_000n;
  const fraction = (units % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${whole.toLocaleString("id-ID")},${fraction}`;
}

/** What a search box value names: a transaction or inner hash, a wallet, an @username or a receipt id. Null otherwise. */
export function parseReceiptSearch(text: string): AdminReceiptSearch | null {
  const value = text.trim();
  if (/^[a-f0-9]{64}$/i.test(value)) return { kind: "hash", value: value.toLowerCase() };
  if (/^G[A-Z2-7]{55}$/.test(value.toUpperCase()) && value.length === 56) return { kind: "wallet", value: value.toUpperCase() };
  if (UUID.test(value.toLowerCase())) return { kind: "receipt", value: value.toLowerCase() };
  const name = value.replace(/^@/, "").toLowerCase();
  if (/^[a-z0-9_]{3,32}$/.test(name)) return { kind: "username", value: name };
  return null;
}

/** The section's own address with a filter and a page. */
export function adminReceiptsUrl(filter: AdminReceiptFilter = {}): string {
  const params = new URLSearchParams({ section: "receipts" });
  if (filter.state) params.set("state", filter.state);
  if (filter.q) params.set("q", filter.q);
  if (filter.offset && filter.offset > 0) params.set("offset", String(filter.offset));
  return `/?${params}`;
}

export function adminReceiptUrl(id: string): string {
  return `/?${new URLSearchParams({ section: "receipts", receipt: id })}`;
}

/** The filter from a query: a malformed state or offset is dropped; the search text is kept (trimmed, 100 at most). */
export function adminReceiptsFilter(params: URLSearchParams): AdminReceiptFilter {
  const state = params.get("state"), offset = params.get("offset") ?? "", q = (params.get("q") ?? "").trim().slice(0, 100);
  return {
    ...(state === "attention" || state === "confirmed" ? { state } : {}),
    ...(q ? { q } : {}),
    ...(/^\d{1,5}$/.test(offset) && Number(offset) <= 10_000 ? { offset: Number(offset) } : {}),
  };
}

function head(): SafeHtml {
  return html`<header class="head"><div><span class="eyebrow">PANTAU</span><h1>Receipts</h1>
      <p>Struk Send yang dicatat sebelum dikirim dan dicocokkan dengan Stellar Testnet · hanya baca · CSV dan Ringkasan juga memuat donasi, penarikan, klaim, dan refund cause</p></div>
    <span><a class="button ghost" href="/api/admin/receipts/export">Unduh CSV</a> <a class="button ghost" href="/api/admin/receipts/summary">Ringkasan JSON</a></span></header>`;
}

function who(username: string | null, address: string, userId?: string): SafeHtml {
  const name = username ? `@${username}` : short(address);
  return html`${userId ? html`<a href="/?user=${userId}">${name}</a>` : name} <small><a href="${explorer("account", address)}" target="_blank" rel="noopener noreferrer">${short(address)} ↗</a></small>`;
}

const amount = (row: AdminReceiptRow) => `${sevenDecimals(row.amountUnits)} ${row.asset}`;
const pill = (status: AdminReceiptStatus) => html`<span class="pill ${STATUS_TONE[status]}">${STATUS_LABEL[status]}</span>`;

const FOOT = html`<footer class="foot">Hanya baca: panel ini tidak bisa mengubah, mengirim ulang, atau menghapus receipt. Status berubah hanya dari hasil Stellar Testnet.</footer>`;

/** Newest first, 50 a page, with counts per status, a filter for the ones that need a look, and a search. */
export function renderReceiptsPanel(viewer: AdminViewer, input: {
  rows?: readonly AdminReceiptRow[]; counts?: Partial<Record<AdminReceiptStatus, number>> | null; more?: boolean;
  filter?: AdminReceiptFilter; error?: "missing" | "unavailable" | "invalid_search";
}): SafeHtml {
  const rows = input.rows ?? [];
  const filter = input.filter ?? {};
  const offset = filter.offset ?? 0;
  const counts = input.counts ?? null;
  const count = (statuses: readonly AdminReceiptStatus[]) => counts ? statuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0) : null;
  const tab = (state: AdminReceiptState | undefined, label: string, total: number | null) =>
    html`<a href="${adminReceiptsUrl({ state, q: filter.q })}"${filter.state === state ? html` aria-current="page"` : ""}>${label}${total === null ? "" : html` <span>${total}</span>`}</a>`;
  const title = filter.state === "attention" ? "Perlu dicek" : filter.state === "confirmed" ? "Terkonfirmasi" : "Semua receipt";
  const message = input.error === "missing" ? "Tabel receipt belum ada di database ini. Tidak ada yang diubah."
    : input.error === "unavailable" ? "Receipt tidak tersedia. Muat ulang dan coba lagi."
    : input.error === "invalid_search" ? "Pencarian tidak dikenali. Pakai tx hash, alamat wallet G…, @username, atau ID receipt." : "";
  return renderShell(viewer, "receipts", html`
    ${head()}
    <section class="panel" aria-labelledby="receipts-title">
      <div class="panel-title"><div><span class="eyebrow">RECEIPTS</span><h2 id="receipts-title">${title}</h2></div>
        <span class="tag">${input.error ? "Tidak tersedia" : `${rows.length} ditampilkan`}</span></div>
      <nav class="tabs report-tabs" aria-label="Filter receipt">
        ${tab("attention", "Perlu dicek", count(ATTENTION_STATUSES))}${tab("confirmed", "Terkonfirmasi", count(["confirmed"]))}${tab(undefined, "Semua", count(ADMIN_RECEIPT_STATUSES))}
      </nav>
      <form class="filters" method="get" action="/" role="search" aria-label="Cari receipt">
        <input type="hidden" name="section" value="receipts">${filter.state ? html`<input type="hidden" name="state" value="${filter.state}">` : ""}
        <label class="field grow"><span>Cari</span><input type="search" name="q" value="${filter.q ?? ""}" maxlength="100" placeholder="Tx hash, wallet G…, @username, atau ID receipt" autocomplete="off"></label>
        <button class="button" type="submit">Cari</button>${filter.q ? html` <a class="button ghost" href="${adminReceiptsUrl({ state: filter.state })}">Hapus</a>` : ""}
      </form>
      ${message ? html`<p class="empty" role="status">${message}</p>`
        : rows.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Dicatat</th><th>Kirim</th><th>Penerima</th><th>Status</th><th>Transaksi</th></tr></thead>
          <tbody>${rows.map(row => html`<tr>
            <td data-label="Dicatat">${when(row.createdAt)}<small>${who(row.username, row.wallet, row.ownerId)}</small></td>
            <td data-label="Kirim"><strong>${amount(row)}</strong><small>${row.method === "tip" ? "Tip ke penggalang" : "Send"}</small></td>
            <td data-label="Penerima">${who(row.recipientUsername, row.recipient)}</td>
            <td data-label="Status">${pill(row.status)}<small>${when(row.updatedAt)}</small></td>
            <td data-label="Transaksi"><a href="${adminReceiptUrl(row.id)}">Detail</a><small><a href="${explorer("tx", row.hash)}" target="_blank" rel="noopener noreferrer">${short(row.hash)} ↗</a></small></td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="empty">${filter.q ? "Tidak ada receipt yang cocok." : filter.state === "attention" ? "Tidak ada receipt yang perlu dicek." : "Belum ada receipt."}</p>`}
      <div class="pager"><span>${input.more ? "Masih ada receipt lain." : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminReceiptsUrl({ ...filter, offset: Math.max(0, offset - PAGE) })}">← Lebih baru</a>` : ""}
        ${input.more ? html`<a href="${adminReceiptsUrl({ ...filter, offset: offset + PAGE })}">Lebih lama →</a>` : ""}</span></div>
    </section>
    ${FOOT}`);
}

/** One receipt: what was reviewed, what the chain did, and every status change in order. */
export function renderReceiptDetail(viewer: AdminViewer, input: {
  row?: AdminReceiptRow; events?: readonly AdminReceiptEvent[] | null; error?: "missing" | "unavailable" | "not_found";
}): SafeHtml {
  const back = html`<a class="back" href="${adminReceiptsUrl({ state: "attention" })}">← Kembali ke Receipts</a>`;
  if (!input.row) {
    const message = input.error === "not_found" ? "Receipt ini tidak ada." : input.error === "missing" ? "Tabel receipt belum ada di database ini."
      : "Receipt tidak tersedia. Muat ulang dan coba lagi.";
    return renderShell(viewer, "receipts", html`<header class="head"><div>${back}<h1>Receipt</h1></div></header>
      <section class="panel"><p class="empty" role="status">${message}</p></section>${FOOT}`);
  }
  const row = input.row;
  const events = input.events ?? null;
  const fee = row.feeChargedStroops ? `${sevenDecimals(row.feeChargedStroops)} XLM` : "Belum ada (belum selesai di chain)";
  const payer = row.feeChargedStroops
    ? row.feePayer ? html`${row.feePayer === row.wallet ? "Wallet pengirim" : "Sponsor"} · <a href="${explorer("account", row.feePayer)}" target="_blank" rel="noopener noreferrer">${short(row.feePayer)} ↗</a>`
      : html`Tidak tercatat (receipt lama dengan fee bump)` : html`tidak ada`;
  return renderShell(viewer, "receipts", html`
    <header class="head"><div>${back}<h1>${amount(row)} · ${row.method === "tip" ? "Tip" : "Send"}</h1>
      <p>${STATUS_LABEL[row.status]} · dicatat ${when(row.createdAt)}</p></div>
      <a class="button ghost" href="${explorer("tx", row.hash)}" target="_blank" rel="noopener noreferrer">Buka di Stellar Expert ↗</a></header>
    <section class="panel report-detail" aria-labelledby="receipt-title">
      <div class="panel-title"><div><span class="eyebrow">RECEIPT</span><h2 id="receipt-title">${row.id}</h2></div>${pill(row.status)}</div>
      <dl class="report-facts">
        <div><dt>Pengirim</dt><dd>${who(row.username, row.wallet, row.ownerId)}</dd></div>
        <div><dt>Penerima</dt><dd>${who(row.recipientUsername, row.recipient)}</dd></div>
        <div><dt>Jumlah</dt><dd>${amount(row)} <small>(${row.amountUnits} unit)</small></dd></div>
        <div><dt>Jenis</dt><dd>${row.method === "tip" ? "Tip ke penggalang (tip router)" : "Send @username"}</dd></div>
        <div><dt>Tx hash</dt><dd><a href="${explorer("tx", row.hash)}" target="_blank" rel="noopener noreferrer"><code>${row.hash}</code></a></dd></div>
        <div><dt>Inner hash</dt><dd>${row.innerHash ? html`<code>${row.innerHash}</code>` : "tidak ada (tanpa fee bump)"}</dd></div>
        <div><dt>Ledger</dt><dd>${row.ledger ?? "tidak ada"}</dd></div>
        <div><dt>Batas waktu kirim</dt><dd>${when(row.maxTime)}</dd></div>
        <div><dt>Fee maksimal (review)</dt><dd>${sevenDecimals(row.maxFeeStroops)} XLM</dd></div>
        <div><dt>Fee dipotong</dt><dd>${fee}</dd></div>
        <div><dt>Pembayar fee</dt><dd>${payer}</dd></div>
        <div><dt>Terakhir diubah</dt><dd>${when(row.updatedAt)}</dd></div>
      </dl>
      <h3>Riwayat status</h3>
      ${events === null ? html`<p class="muted">Riwayat tidak tersedia.</p>`
        : events.length ? html`<div class="table-wrap"><table class="users report-table">
          <thead><tr><th>Waktu</th><th>Perubahan</th><th>RPC</th><th>Ledger</th><th>Keterangan</th></tr></thead>
          <tbody>${events.map(event => html`<tr>
            <td data-label="Waktu">${when(event.at)}</td>
            <td data-label="Perubahan">${event.from ? `${EVENT_LABEL[event.from] ?? event.from} → ` : ""}<strong>${EVENT_LABEL[event.to] ?? event.to}</strong></td>
            <td data-label="RPC">${event.rpcStatus ?? "tidak ada"}</td>
            <td data-label="Ledger">${event.ledger ?? "tidak ada"}</td>
            <td data-label="Keterangan">${event.reason ? REASON_LABEL[event.reason] ?? event.reason : "tidak ada"}</td>
          </tr>`)}</tbody></table></div>`
          : html`<p class="muted">Belum ada riwayat.</p>`}
    </section>
    ${FOOT}`);
}
