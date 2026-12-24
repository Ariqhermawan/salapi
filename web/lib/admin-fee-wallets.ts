// The admin "Wallet fee" section (admin.salapi.app/?section=fee-wallets): what Salapi's own fee wallets collected and hold,
// and moving their Testnet USDC with the network fee paid by the fee sponsor. Pure: data in, HTML out.
// lib/server/adminFeeWallets.ts reads the figures, lib/server/feeWalletMoves.ts makes the moves.
import { html, type SafeHtml } from "./admin-html.ts";
import { sevenDecimals } from "./admin-receipts-view.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";
import { SALAPI_FORMER_FEE_WALLET, SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET } from "./usdc.ts";

export type FeeWallet = {
  address: string;
  name: string;
  /** What it receives, said on its card. */
  about: string;
  /** The server setting that holds its key. Null: a wallet Salapi only looks at, which can never be moved from here. */
  secretEnv: string | null;
};

/**
 * Every wallet that receives or received Salapi's fees. A new main or second wallet is changed in lib/usdc.ts; the one it
 * replaces gets its own entry here with `secretEnv: null`, so what it collected stays visible.
 */
export const FEE_WALLETS: readonly FeeWallet[] = [
  { address: USDC_WITHDRAWAL_FEE_WALLET, name: "Wallet fee utama", secretEnv: "SALAPI_FEE_WALLET_SECRET",
    about: "Menerima separuh fee tip dan seluruh biaya tarik sejak 25 Desember 2026." },
  { address: SALAPI_SECOND_FEE_WALLET, name: "Wallet fee kedua", secretEnv: "SALAPI_FEE_WALLET_SECOND_SECRET",
    about: "Menerima separuh fee Cause v5 dan separuh fee tip." },
  { address: SALAPI_FORMER_FEE_WALLET, name: "Wallet fee lama", secretEnv: null,
    about: "Wallet ini milik anggota tim (@jamamam) dan juga dipakai pribadi, jadi saldonya bukan milik Salapi semuanya dan tidak bisa dipindahkan dari sini. Wallet ini masih menerima separuh fee Cause v2 sampai v5, karena kontraknya tidak bisa diubah. Fee tip dan biaya tarik masuk ke sini hanya sampai 25 Desember 2026." },
];
const walletName = (address: string) => FEE_WALLETS.find(wallet => wallet.address === address)?.name ?? short(address);

export type FeeSource = "cause" | "tip" | "withdrawal";
export type FeeArrival = { hash: string; at: string; units: bigint; source: FeeSource };
/** Newest first. `truncated`: older transfers were not read, so the sum is not the total. `read`: transfers looked at. */
export type FeeWalletFees = { arrivals: readonly FeeArrival[]; truncated: boolean; read: number };
/** "ready": its own key is set. The others say why it cannot be moved; none of them ever carries the key. */
export type FeeWalletKey = "ready" | "view_only" | "missing" | "wrong" | "preview";
export type FeeWalletRow = {
  wallet: FeeWallet;
  key: FeeWalletKey;
  /** null: Horizon could not be read. */
  balance: { heldUnits: bigint; spendableUnits: bigint } | null;
  fees: FeeWalletFees | null;
};

export type FeeMoveStatus = "review" | "sending" | "done" | "failed";
export type FeeMove = {
  id: string; actorId: string; wallet: string; destination: string; destinationName: string | null; memo: string; units: bigint;
  status: FeeMoveStatus; failure: "fee" | "not_sent" | "not_landed" | null;
  /** When the reviewed payment stops being valid, in ms. */
  expiresAt: number;
  hash: string | null; createdAt: string; sentAt: string | null;
};
export type FeeMoveProblem =
  | "not_stellar" | "no_account" | "no_trustline" | "unauthorized" | "own_wallet" | "memo_required" | "memo_invalid"
  | "memo_leading_zero" | "memo_with_muxed" | "unavailable"
  | "no_username" | "amount" | "amount_or_all" | "balance" | "locked" | "sponsor" | "busy" | "missing" | "gone" | "expired" | "changed" | "invalid" | "unread";
export type FeeWalletsData = {
  wallets: readonly FeeWalletRow[];
  /** "missing": the database has no such table yet. "unavailable": it could not be read. Neither offers a move. */
  moves: readonly FeeMove[] | "missing" | "unavailable";
  /** The network fee can be paid by the sponsor. A move never falls back to the wallet's own XLM. */
  sponsored: boolean;
  now: Date;
};
export type FeeMoveForm = { wallet: string; destination: string; memo: string; amount: string; all: boolean };

const PROBLEM: Record<FeeMoveProblem, string> = {
  not_stellar: "Tujuan harus alamat wallet Stellar (G… atau M…) atau @username Salapi. Alamat kontrak (C…) tidak bisa.",
  no_account: "Wallet tujuan belum ada di Stellar Testnet.",
  no_trustline: "Wallet tujuan belum mengaktifkan USDC, jadi belum bisa menerima.",
  unauthorized: "Wallet tujuan tidak bisa menerima USDC sebanyak ini.",
  own_wallet: "Tujuan ini wallet fee Salapi sendiri. Pilih wallet lain.",
  memo_required: "Wallet tujuan mewajibkan memo. Isi memonya dulu.",
  memo_invalid: "Memo tidak bisa dipakai: paling banyak 28 karakter, atau angka yang tidak terlalu besar.",
  memo_leading_zero: "Memo angka tidak boleh diawali 0.",
  memo_with_muxed: "Alamat M… sudah memuat tujuannya, jadi memo harus kosong.",
  unavailable: "Stellar atau database sedang tidak bisa dibaca. Tidak ada yang dikirim. Coba lagi sebentar lagi.",
  no_username: "Tidak ada wallet Salapi dengan @username itu.",
  amount: "Jumlah harus lebih dari 0, pakai titik untuk desimal, paling banyak 7 angka di belakang titik. Contoh: 12.5",
  amount_or_all: "Isi jumlah atau centang semua saldo, salah satu saja.",
  balance: "Saldo wallet ini tidak cukup untuk jumlah itu.",
  locked: "Wallet ini tidak bisa dipindahkan dari panel.",
  sponsor: "Sponsor fee sedang tidak bisa membayar fee jaringan. Tidak ada yang dikirim, dan XLM wallet ini tidak pernah dipakai sebagai gantinya.",
  busy: "Pemindahan sebelumnya dari wallet ini belum jelas hasilnya. Tunggu sampai selesai dulu.",
  missing: "Tabel pemindahan belum ada di database ini.",
  gone: "Pemindahan itu tidak ditemukan, atau disiapkan admin lain.",
  expired: "Waktu konfirmasi sudah habis. Tidak ada yang dikirim. Siapkan lagi.",
  changed: "Keadaan wallet atau tujuannya berubah sejak ditinjau. Tidak ada yang dikirim. Siapkan lagi.",
  invalid: "Data pemindahan ini tidak cocok dengan yang ditinjau. Tidak ada yang dikirim.",
  unread: "Catatan pemindahan ini tidak bisa dibaca, jadi belum diketahui apakah sudah terkirim. Buka lagi halamannya sebelum menyiapkan yang baru.",
};
export const isFeeMoveProblem = (value: string | null): value is FeeMoveProblem => value !== null && Object.hasOwn(PROBLEM, value);

export function adminFeeWalletsUrl(move?: string, notice?: FeeMoveProblem): string {
  return `/?section=fee-wallets${move ? `&move=${encodeURIComponent(move)}` : ""}${notice ? `&notice=${notice}` : ""}`;
}

/** What one wallet collected, per source, in exact base units. */
export function sumFees(arrivals: readonly FeeArrival[]): Record<FeeSource | "total", bigint> {
  const sum = { cause: 0n, tip: 0n, withdrawal: 0n, total: 0n };
  for (const { source, units } of arrivals) { sum[source] += units; sum.total += units; }
  return sum;
}

const DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const CLOCK = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const when = (iso: string) => Number.isFinite(Date.parse(iso)) ? `${DATE.format(new Date(iso))} WIB` : "";
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
const usdc = (units: bigint) => `${sevenDecimals(units.toString())} USDC`;
const EXPLORER = "https://stellar.expert/explorer/testnet";
const LATEST = 5;
const SOURCE: Record<FeeSource, string> = { cause: "Cause (penarikan dan donasi)", tip: "Tip", withdrawal: "Biaya tarik" };
const KEY: Record<Exclude<FeeWalletKey, "ready">, (env: string) => SafeHtml> = {
  view_only: () => html`Hanya lihat.`,
  missing: env => html`Hanya lihat: setelan <code>${env}</code> belum diisi di Vercel Production.`,
  wrong: env => html`Hanya lihat: isi setelan <code>${env}</code> bukan kunci untuk alamat ini.`,
  preview: env => html`Hanya lihat: deployment Preview tidak pernah memakai <code>${env}</code>.`,
};
const accountLink = (address: string) =>
  html`<a href="${EXPLORER}/account/${address}" target="_blank" rel="noopener noreferrer"><code>${short(address)}</code> ↗</a>`;
const txLink = (hash: string) => html`<a href="${EXPLORER}/tx/${hash}" target="_blank" rel="noopener noreferrer"><code>${short(hash)}</code> ↗</a>`;
const notice = (text: string | SafeHtml) => html`<p class="notice warn" role="alert">${text}</p>`;

/** Expired only as far as this panel goes: a review nobody confirmed in time never leaves. */
const expired = (move: FeeMove, now: Date) => move.status === "review" && move.expiresAt <= now.getTime();
function statusPill(move: FeeMove, now: Date): SafeHtml {
  const [tone, label] = move.status === "done" ? ["ok", "Berhasil"] : move.status === "sending" ? ["fail", "Belum jelas"]
    : move.status === "failed" ? ["fail", "Gagal"] : expired(move, now) ? ["fail", "Kedaluwarsa"] : ["", "Menunggu konfirmasi"];
  return html`<span class="pill ${tone}">${label}</span>`;
}
const FAILURE: Record<NonNullable<FeeMove["failure"]>, string> = {
  fee: "Sponsor fee menolak membayar fee jaringan, jadi uang tidak berpindah.",
  not_sent: "Pembayaran tidak pernah terkirim, jadi uang tidak berpindah.",
  not_landed: "Pembayaran tidak masuk ke Stellar, jadi uang tidak berpindah.",
};
const destination = (move: FeeMove) => html`${move.destinationName ? html`<strong>@${move.destinationName}</strong> ` : ""}${
  // An M address is a sub-account of a G one; the explorer has no page for it.
  move.destination.startsWith("G") ? accountLink(move.destination) : html`<code>${short(move.destination)}</code>`}`;

function moveForm(row: FeeWalletRow, form?: FeeMoveForm): SafeHtml {
  const typed = form?.wallet === row.wallet.address ? form : undefined;
  return html`<form class="filters" method="post" action="${adminFeeWalletsUrl()}" autocomplete="off">
    <input type="hidden" name="step" value="prepare"><input type="hidden" name="wallet" value="${row.wallet.address}">
    <label class="field grow"><span>Tujuan</span><input name="destination" required maxlength="80" spellcheck="false" autocapitalize="off" placeholder="G… atau @username" value="${typed?.destination ?? ""}"></label>
    <label class="field"><span>Memo (opsional)</span><input name="memo" maxlength="40" value="${typed?.memo ?? ""}"></label>
    <label class="field"><span>Jumlah USDC</span><input name="amount" inputmode="decimal" maxlength="24" placeholder="12.5" value="${typed?.amount ?? ""}"></label>
    <label><input type="checkbox" name="all" value="1"${typed?.all ? html` checked` : ""}> Semua saldo</label>
    <div class="filter-actions"><button class="button" type="submit">Tinjau pemindahan</button></div></form>`;
}

function walletCard(row: FeeWalletRow, data: FeeWalletsData, form?: FeeMoveForm): SafeHtml {
  const { wallet, balance, fees } = row, sums = fees && sumFees(fees.arrivals);
  const total = !fees || !sums ? html`<strong>Gagal dimuat</strong><span>Horizon tidak bisa dibaca</span>`
    : fees.truncated ? html`<strong>Belum lengkap</strong><span>Sedikitnya ${usdc(sums.total)}, dari ${fees.read.toLocaleString("id-ID")} transfer terbaru saja</span>`
    : html`<strong>${usdc(sums.total)}</strong><span>Fee terkumpul</span>`;
  const busy = Array.isArray(data.moves) && data.moves.some(move => move.wallet === wallet.address && move.status === "sending");
  return html`<section class="panel" aria-label="${wallet.name}">
    <div class="panel-title"><div><span class="eyebrow">${row.key === "ready" ? "BISA DIPINDAHKAN" : "HANYA LIHAT"}</span><h2>${wallet.name}</h2></div>
      <a class="addr" href="${EXPLORER}/account/${wallet.address}" target="_blank" rel="noopener noreferrer">${wallet.address} ↗</a></div>
    <p class="muted">${wallet.about}</p>
    <div class="active-grid">
      <div>${total}</div>
      <div>${balance ? html`<strong>${usdc(balance.heldUnits)}</strong>` : html`<strong>Gagal dimuat</strong>`}<span>${wallet.secretEnv ? "Saldo USDC sekarang" : "Saldo USDC, termasuk uang yang bukan milik Salapi"}</span></div>
      ${wallet.secretEnv ? html`<div><strong>XLM</strong><span>Tidak diperlukan untuk memindahkan: fee jaringan dibayar sponsor Salapi</span></div>` : ""}
    </div>
    ${fees && sums ? html`<table class="mini"><thead><tr><th>Sumber fee</th><th>${fees.truncated ? "Yang sudah terbaca" : "Jumlah"}</th></tr></thead>
      <tbody>${(Object.keys(SOURCE) as FeeSource[]).map(source => html`<tr><td>${SOURCE[source]}</td><td>${usdc(sums[source])}</td></tr>`)}</tbody></table>` : ""}
    ${fees?.arrivals.length ? html`<div class="scroll-x"><table class="mini"><caption class="eyebrow">Fee terbaru</caption>
      <thead><tr><th>Waktu</th><th>Sumber</th><th>Jumlah</th><th>Transaksi</th></tr></thead>
      <tbody>${fees.arrivals.slice(0, LATEST).map(fee => html`<tr><td>${when(fee.at)}</td><td>${SOURCE[fee.source]}</td><td>${usdc(fee.units)}</td><td>${txLink(fee.hash)}</td></tr>`)}</tbody></table></div>`
      : fees ? html`<p class="muted">Belum ada fee yang masuk.</p>` : ""}
    ${row.key !== "ready" ? html`<p class="note">${KEY[row.key](wallet.secretEnv ?? "")}</p>`
      : !Array.isArray(data.moves) || !data.sponsored ? ""
      : busy ? html`<p class="note">${PROBLEM.busy}</p>`
      : balance && balance.spendableUnits === 0n ? html`<p class="note">Belum ada USDC untuk dipindahkan.</p>` : moveForm(row, form)}
  </section>`;
}

/** The section. `problem` and `form`: what stopped the last Prepare, with what was typed. */
export function renderFeeWalletsPanel(viewer: AdminViewer, data: FeeWalletsData, asked: { problem?: FeeMoveProblem; form?: FeeMoveForm } = {}): SafeHtml {
  const whole = data.wallets.every(row => row.fees && !row.fees.truncated);
  const sums = sumFees(data.wallets.flatMap(row => row.fees?.arrivals ?? []));
  const figure = (units: bigint) => whole ? html`<strong>${usdc(units)}</strong>` : html`<strong>Belum lengkap</strong>`;
  const rows = Array.isArray(data.moves) ? (data.moves as readonly FeeMove[]).filter(move => move.status !== "review") : [];
  return renderShell(viewer, "/", html`
    <header class="head"><div><span class="eyebrow">STELLAR TESTNET</span><h1>Wallet fee</h1>
      <p>Fee yang dikumpulkan Salapi, dan memindahkan USDC-nya tanpa XLM · ${when(data.now.toISOString())}</p></div>
      <a class="button" href="${adminFeeWalletsUrl()}">↻ Perbarui data</a></header>
    ${asked.problem ? notice(PROBLEM[asked.problem]) : ""}
    ${data.moves === "missing" ? notice("Tabel pemindahan (fee_wallet_moves) belum ada di database ini. Saldo dan fee tetap tampil, tetapi belum ada yang bisa dipindahkan.")
      : data.moves === "unavailable" ? notice("Catatan pemindahan tidak bisa dibaca, jadi untuk sementara tidak ada yang bisa dipindahkan. Muat ulang sebentar lagi.") : ""}
    ${data.sponsored ? "" : notice("Sponsor fee sedang mati atau tidak bisa dipakai, jadi untuk sementara tidak ada yang bisa dipindahkan.")}
    <section class="ribbon facts" aria-label="Fee semua wallet">
      <div class="stat blue"><span class="eyebrow">Fee terkumpul</span>${figure(sums.total)}<small>${whole ? `${data.wallets.length} wallet, sejak awal` : "Ada wallet yang belum terbaca semuanya, jadi jumlahnya tidak ditampilkan"}</small></div>
      <div class="stat"><span class="eyebrow">Dari cause</span>${figure(sums.cause)}<small>Penarikan dan donasi</small></div>
      <div class="stat"><span class="eyebrow">Dari tip</span>${figure(sums.tip)}<small>Bagian Salapi dari tiap tip</small></div>
      <div class="stat"><span class="eyebrow">Biaya tarik</span>${figure(sums.withdrawal)}<small>0.25 USDC per penarikan</small></div>
    </section>
    ${data.wallets.map(row => walletCard(row, data, asked.form))}
    <section class="panel" aria-labelledby="fee-moves-title">
      <div class="panel-title"><div><span class="eyebrow">RIWAYAT</span><h2 id="fee-moves-title">Pemindahan dari panel ini</h2></div></div>
      ${rows.length ? html`<div class="table-wrap"><table class="users">
        <thead><tr><th>Waktu</th><th>Dari</th><th>Ke</th><th>Jumlah</th><th>Status</th><th>Admin</th><th>Transaksi</th></tr></thead>
        <tbody>${rows.map(move => html`<tr>
          <td data-label="Waktu"><a href="${adminFeeWalletsUrl(move.id)}">${when(move.sentAt ?? move.createdAt)}</a></td>
          <td data-label="Dari">${walletName(move.wallet)}</td>
          <td data-label="Ke">${destination(move)}</td>
          <td data-label="Jumlah">${usdc(move.units)}</td>
          <td data-label="Status">${statusPill(move, data.now)}</td>
          <td data-label="Admin"><code title="${move.actorId}">${move.actorId.slice(0, 8)}</code></td>
          <td data-label="Transaksi">${move.status === "done" && move.hash ? txLink(move.hash) : html`<span class="muted">${move.status === "failed" ? "Tidak ada" : "Belum jelas"}</span>`}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="empty">${Array.isArray(data.moves) ? "Belum ada pemindahan." : "Tidak tersedia."}</p>`}
    </section>
    <footer class="foot">Saldo dan fee dibaca langsung dari Horizon (Stellar Testnet). Yang dihitung fee hanya bagian Salapi dari kontrak cause dan tip, dan biaya tarik 0.25 USDC. Transfer lain, termasuk transfer pribadi, tidak dihitung.</footer>`);
}

/** One move: its review with Konfirmasi, or what became of it. */
export function renderFeeMove(viewer: AdminViewer, move: FeeMove | null, now: Date, problem?: FeeMoveProblem): SafeHtml {
  const page = (title: string, body: SafeHtml) => renderShell(viewer, "/", html`
    <header class="head"><div><a class="back" href="${adminFeeWalletsUrl()}">← Wallet fee</a><h1>${title}</h1></div></header>
    ${problem ? notice(PROBLEM[problem]) : ""}${body}`);
  if (!move) return page("Pemindahan", problem ? html`` : notice(PROBLEM.gone));
  const open = move.status === "review" && !expired(move, now), mine = move.actorId === viewer.viewerId;
  return page(open ? "Tinjau pemindahan" : "Pemindahan", html`<section class="panel report-detail">
    <div class="panel-title"><h2>${usdc(move.units)}</h2>${statusPill(move, now)}</div>
    <dl class="report-facts">
      <div><dt>Dari</dt><dd>${walletName(move.wallet)}<br><code>${move.wallet}</code></dd></div>
      <div><dt>Ke</dt><dd>${move.destinationName ? html`<strong>@${move.destinationName}</strong><br>` : ""}<code>${move.destination}</code></dd></div>
      <div><dt>Jumlah</dt><dd>${usdc(move.units)}</dd></div>
      <div><dt>Memo</dt><dd>${move.memo || "Tanpa memo"}</dd></div>
      <div><dt>Fee jaringan</dt><dd>Dibayar sponsor Salapi, tidak dipotong dari wallet ini</dd></div>
      ${move.status === "review" ? html`<div><dt>Berlaku sampai</dt><dd>${CLOCK.format(new Date(move.expiresAt))} WIB</dd></div>`
        : html`<div><dt>Dikirim</dt><dd>${when(move.sentAt ?? "")}</dd></div>`}
      <div><dt>Disiapkan admin</dt><dd><code>${move.actorId}</code></dd></div>
      ${move.status === "done" && move.hash ? html`<div><dt>Transaksi</dt><dd>${txLink(move.hash)}</dd></div>` : ""}
    </dl>
    <div class="report-actions">${open && mine ? html`<p class="muted">Yang sudah terkirim tidak bisa ditarik kembali. Cocokkan alamat tujuan dan memonya dulu.</p>
        <div class="report-buttons"><form method="post" action="${adminFeeWalletsUrl()}"><input type="hidden" name="step" value="confirm"><input type="hidden" name="move" value="${move.id}"><button class="button" type="submit">Konfirmasi, pindahkan ${usdc(move.units)}</button></form>
        <a class="button ghost" href="${adminFeeWalletsUrl()}">Batal</a></div>`
      : open ? html`<p class="muted">Hanya admin yang menyiapkannya yang bisa mengonfirmasi.</p>`
      : move.status === "review" ? html`<p class="muted">${PROBLEM.expired}</p>`
      : move.status === "failed" ? html`<p class="warn">${FAILURE[move.failure ?? "not_landed"]}</p>`
      : move.status === "done" ? html`<p class="muted">USDC sudah sampai di wallet tujuan.</p>`
      : html`<p class="warn">Statusnya belum jelas: pembayaran sudah dikirim, tetapi Stellar belum memberi jawaban. Jangan siapkan pemindahan pengganti. Panel memeriksanya lagi dari hash yang sama setiap kali dibuka, dan tidak pernah mengirim ulang.</p>
        <a class="button" href="${adminFeeWalletsUrl(move.id)}">Periksa lagi</a>`}</div>
  </section>`);
}
