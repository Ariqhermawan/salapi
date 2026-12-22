// The admin "Gas fee" section (admin.salapi.app/?section=gas-fee): the network-fee sponsor's balance and who its XLM
// paid for (docs/usdc-migration/FEE-SPONSORSHIP.md). Pure: data in, HTML out. lib/server/adminGasFee.ts loads the data.
import { html, type SafeHtml } from "./admin-html.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";
import { wibDay } from "./admin-users.ts";
import { formatXlmDisplay } from "./format-stroops-display.ts";

export type GasFeeKind = "fee_bump" | "account" | "trustline" | "other";

/** One ledger transaction whose fee the sponsor paid (Horizon `fee_account` = sponsor). */
export type GasFeeTx = {
  hash: string;
  /** ISO time the ledger closed. */
  at: string;
  ok: boolean;
  /** `fee_charged`: what the ledger actually took from the sponsor, in stroops. */
  feeStroops: bigint;
  /** The user's wallet (the fee-bump's inner source, or the new account); null when the sponsor acted for itself. */
  wallet: string | null;
  kind: GasFeeKind;
};

export type GasFeeAccount = {
  nativeStroops: bigint;
  /** Native less the account's reserve (which counts every reserve it sponsors) and liabilities. */
  availableStroops: bigint;
  /** Entries whose base reserve the sponsor carries (a new wallet counts 2, a trustline 1). */
  sponsoring: number;
  baseReserveStroops: bigint;
};

export type GasFeeHandle = { userId: string; username: string | null };

export type GasFeeData = {
  mode: "on" | "off" | "unavailable";
  sponsor: string | null;
  /** The highest fee the sponsor offers per envelope; null when the sponsor key cannot be used, so the cap is unknown. */
  capStroops: bigint | null;
  dailyLimit: number;
  floorStroops: bigint;
  /** Sign-ups stop here, above that floor. */
  signupFloorStroops: bigint;
  /** null: Horizon could not be read. "missing": Horizon has no such account (never funded, or wiped by a Testnet reset). */
  account: GasFeeAccount | "missing" | null;
  /** Newest first. null: Horizon could not be read. `truncated`: the page cap stopped the read inside the window. */
  history: { txs: readonly GasFeeTx[]; truncated: boolean } | null;
  handles: ReadonlyMap<string, GasFeeHandle>;
  /** false: the app's records (network_fee_sponsorships) could not be read, so the kind and wallet of a transaction the
   *  sponsor sent itself (a new wallet, a trustline) are unknown. */
  recordedRead: boolean;
  /** Envelopes the app recorded in the window that never reached the ledger; null when it cannot be told. */
  unlanded: number | null;
  now: Date;
  offset: number;
};

export const GAS_FEE_WINDOW_DAYS = 30;
export const GAS_FEE_PAGE = 50;
const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3_600_000;

/** The instant the 30-day window opens: 00:00 WIB, 29 days before today (WIB). The loader reads from here too. */
export function gasFeeWindowStart(now: Date): number {
  return Date.parse(`${wibDay(now.toISOString())}T00:00:00Z`) - (GAS_FEE_WINDOW_DAYS - 1) * DAY_MS - WIB_OFFSET_MS;
}

type Tally = { feeStroops: bigint; count: number };
export type GasFeeSummary = {
  days: ({ day: string } & Tally)[];
  total: Tally & { wallets: number };
  last24h: Tally;
  /** `reserves`: base reserves the sponsor took on in successful transactions (a new wallet 2, a trustline 1). */
  last7d: Tally & { reserves: number };
  top: ({ wallet: string } & Tally)[];
};
const NEW_RESERVES: Record<GasFeeKind, number> = { account: 2, trustline: 1, fee_bump: 0, other: 0 };

/** Totals over the last 30 WIB days (today included), the last 24 h and 7 days, and the wallets that cost the most. */
export function summarizeGasFees(txs: readonly GasFeeTx[], now: Date, topN = 10): GasFeeSummary {
  const today = Date.parse(`${wibDay(now.toISOString())}T00:00:00Z`);
  const days = new Map<string, { day: string } & Tally>();
  for (let i = GAS_FEE_WINDOW_DAYS - 1; i >= 0; i--) {
    const day = new Date(today - i * DAY_MS).toISOString().slice(0, 10);
    days.set(day, { day, feeStroops: 0n, count: 0 });
  }
  const wallets = new Map<string, { wallet: string } & Tally>();
  const total: Tally = { feeStroops: 0n, count: 0 }, last24h: Tally = { feeStroops: 0n, count: 0 };
  const last7d = { feeStroops: 0n, count: 0, reserves: 0 };
  const add = (tally: Tally, fee: bigint) => { tally.feeStroops += fee; tally.count++; };
  for (const tx of txs) {
    const at = Date.parse(tx.at);
    const bucket = Number.isFinite(at) ? days.get(wibDay(tx.at)) : undefined;
    if (!bucket) continue;
    add(bucket, tx.feeStroops);
    add(total, tx.feeStroops);
    if (now.getTime() - at <= DAY_MS) add(last24h, tx.feeStroops);
    if (now.getTime() - at <= 7 * DAY_MS) {
      add(last7d, tx.feeStroops);
      if (tx.ok) last7d.reserves += NEW_RESERVES[tx.kind];
    }
    if (tx.wallet) {
      const row = wallets.get(tx.wallet) ?? { wallet: tx.wallet, feeStroops: 0n, count: 0 };
      wallets.set(tx.wallet, { wallet: tx.wallet, feeStroops: row.feeStroops + tx.feeStroops, count: row.count + 1 });
    }
  }
  const top = [...wallets.values()]
    .sort((a, b) => (b.feeStroops > a.feeStroops ? 1 : b.feeStroops < a.feeStroops ? -1 : b.count - a.count))
    .slice(0, topN);
  return { days: [...days.values()], total: { ...total, wallets: wallets.size }, last24h, last7d, top };
}

/** Whole days the sponsor's headroom above its floor lasts at the last 7 days' average spend (fees plus reserves taken
 *  on); null when nothing was spent. */
export function runwayDays(headroomStroops: bigint, last7dStroops: bigint): bigint | null {
  if (last7dStroops <= 0n) return null;
  return headroomStroops <= 0n ? 0n : headroomStroops * 7n / last7dStroops;
}

const DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const DAY_SHORT = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const when = (iso: string) => Number.isFinite(Date.parse(iso)) ? `${DATE.format(new Date(iso))} WIB` : "";
const number = (value: number | bigint) => value.toLocaleString("id-ID");
const short = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
/** XLM for a person to read. Seven digits keep every stroop of a single fee (trailing zeros dropped); fewer round a summary. */
export function gasXlm(stroops: bigint, digits = 7): string {
  const text = formatXlmDisplay(stroops, digits, "id-ID");
  return digits === 7 ? text.replace(/,?0+$/, "") || "0" : text;
}
const KIND_LABEL: Record<GasFeeKind, string> = { fee_bump: "Fee transaksi", account: "Buat wallet", trustline: "Trustline USDC", other: "Lainnya" };
const MODE_LABEL: Record<GasFeeData["mode"], string> = { on: "aktif", off: "mati", unavailable: "tidak tersedia" };
const EXPLORER = "https://stellar.expert/explorer/testnet";

export function adminGasFeeUrl(offset = 0): string {
  return offset > 0 ? `/?section=gas-fee&offset=${offset}` : "/?section=gas-fee";
}

/** `recordedRead` false: a transaction with no user wallet may still have been a new wallet or a trustline. */
function who(wallet: string | null, handles: ReadonlyMap<string, GasFeeHandle>, recordedRead: boolean): SafeHtml {
  if (!wallet) return html`<span class="muted">${recordedRead ? "Akun sponsor" : "Tidak diketahui"}</span>`;
  const handle = handles.get(wallet);
  if (!handle) return html`<a href="${EXPLORER}/account/${wallet}" target="_blank" rel="noopener noreferrer"><code>${short(wallet)}</code></a>`;
  return html`<a href="/?user=${encodeURIComponent(handle.userId)}"><strong>${handle.username ? `@${handle.username}` : short(wallet)}</strong></a> <small>${short(wallet)}</small>`;
}

/** The section: balance ribbon, 30-day chart, top wallets and the paged history. */
export function renderGasFeePanel(viewer: AdminViewer, data: GasFeeData): SafeHtml {
  const txs = data.history?.txs ?? [];
  const summary = summarizeGasFees(txs, data.now);
  const missing = data.account === "missing";
  const account = data.account === "missing" ? null : data.account;
  // A missing account holds nothing: every sponsored write is refused until it is funded.
  const headroom = account ? account.availableStroops - data.floorStroops : missing ? 0n : null;
  // A truncated read holds only the newest days, so an average over 7 days would understate the spend: no runway then.
  // Without the app's records the reserves taken on are unknown, so a fee-only runway would read far too long: none then.
  const runway = account && data.history && !data.history.truncated && data.recordedRead
    ? runwayDays(account.availableStroops - data.floorStroops, summary.last7d.feeStroops + BigInt(summary.last7d.reserves) * account.baseReserveStroops)
    : null;
  const locked = account ? BigInt(account.sponsoring) * account.baseReserveStroops : missing ? 0n : null;
  // An offset past the end (a stale link) shows the last page, never an empty history.
  const offset = txs.length ? Math.min(data.offset, Math.floor((txs.length - 1) / GAS_FEE_PAGE) * GAS_FEE_PAGE) : 0;
  const page = txs.slice(offset, offset + GAS_FEE_PAGE);
  const max = summary.days.reduce((top, day) => (day.feeStroops > top ? day.feeStroops : top), 1n);
  const label = (day: string) => DAY_SHORT.format(new Date(`${day}T00:00:00Z`));
  // Bar height only: a display ratio, never an amount.
  const height = (fee: bigint) => (Number(fee * 10_000n / max) / 100).toFixed(2);
  const unread = html`<strong>Gagal dimuat</strong>`;
  const low = headroom !== null && headroom <= 0n;
  // The sponsor refuses an envelope when its headroom is below the fee offered plus the reserves it takes on
  // (networkFeeSponsor.ts): a new wallet needs 2 base reserves, and one envelope may offer up to the cap.
  const signupFloor = data.signupFloorStroops > data.floorStroops ? data.signupFloorStroops : data.floorStroops;
  const tight = account !== null && !low && account.availableStroops < signupFloor + 2n * account.baseReserveStroops + (data.capStroops ?? 0n);
  const unreadWhy = !data.sponsor ? "Alamat sponsor belum diatur" : "Horizon tidak bisa dibaca";
  return renderShell(viewer, "/", html`
    <header class="head"><div><span class="eyebrow">STELLAR TESTNET</span><h1>Gas fee</h1>
      <p>Saldo XLM yang dipakai Salapi untuk membayar fee jaringan pengguna · ${when(data.now.toISOString())}</p></div>
      <a class="button" href="${adminGasFeeUrl(offset)}">↻ Perbarui data</a></header>
    ${data.mode === "off" ? html`<p class="notice warn" role="status">Sponsor fee sedang mati: pengguna membayar fee dari XLM mereka sendiri.</p>`
      : data.mode === "unavailable" ? html`<p class="notice warn" role="status">Sponsor fee menyala tetapi tidak bisa dipakai (kunci sponsor hilang atau salah): transaksi pengguna ditolak.</p>` : ""}
    ${data.mode !== "on" && (missing || low || tight) ? html`<p class="notice warn" role="status">${missing ? "Akun sponsor tidak ada di Testnet" : "Saldo sponsor tipis atau di bawah batas aman"}: isi ulang dulu sebelum sponsor fee dinyalakan lagi.</p>`
      // Refusals happen only while the sponsor is on: with it off, users pay their own fee and nothing is refused.
      : missing ? html`<p class="notice warn" role="status">Akun sponsor tidak ada di Testnet (belum didanai, atau terhapus saat Testnet di-reset): semua transaksi bersponsor ditolak sampai akun itu didanai.</p>`
      : low ? html`<p class="notice warn" role="status">Saldo sponsor sudah di batas aman. Transaksi pengguna ditolak sampai akun sponsor diisi ulang.</p>`
      : tight ? html`<p class="notice warn" role="status">Saldo sponsor menipis: pendaftaran baru berhenti saat sisanya ${gasXlm(signupFloor, 0)} XLM (tiap wallet baru mengunci ${gasXlm(2n * (account?.baseReserveStroops ?? 0n))} XLM). Transaksi pengguna yang sudah punya wallet tetap dibayari sampai batas aman ${gasXlm(data.floorStroops, 0)} XLM. Isi ulang akun sponsor.</p>` : ""}
    ${data.recordedRead ? "" : html`<p class="notice warn" role="status">Catatan Salapi (tabel network_fee_sponsorships) gagal dimuat: jenis dan pemilik transaksi yang dikirim akun sponsor sendiri (wallet baru, trustline) tidak diketahui, jadi perkiraan berapa hari saldo cukup tidak ditampilkan.</p>`}
    <section class="ribbon" aria-label="Angka utama gas fee">
      <div class="stat blue"><span class="eyebrow">Saldo sponsor</span>${account ? html`<strong>${gasXlm(account.nativeStroops, 2)} XLM</strong>` : missing ? html`<strong>0 XLM</strong>` : unread}
        <small>${account ? `${gasXlm(account.availableStroops, 2)} XLM di luar reserve` : missing ? "Akun tidak ada di Testnet" : unreadWhy}</small></div>
      <div class="stat ${low || tight ? "warn" : "green"}"><span class="eyebrow">Bisa dipakai untuk fee</span>${headroom === null ? unread : html`<strong>${gasXlm(headroom > 0n ? headroom : 0n, 2)} XLM</strong>`}
        <small>Di atas batas aman ${gasXlm(data.floorStroops, 0)} XLM${runway === null ? "" : ` · cukup ${runway > 365n ? "lebih dari setahun" : `±${number(runway)} hari`} dengan rata-rata 7 hari terakhir (fee dan reserve)`}</small></div>
      <div class="stat"><span class="eyebrow">Fee dibayar · 30 hari</span>${data.history ? html`<strong>${gasXlm(summary.total.feeStroops, 4)} XLM</strong>` : unread}
        <small>${data.history ? `${number(summary.total.count)} transaksi · ${number(summary.total.wallets)} wallet · 24 jam: ${gasXlm(summary.last24h.feeStroops, 4)} XLM` : ""}</small></div>
      <div class="stat violet"><span class="eyebrow">Reserve terkunci</span>${locked === null ? unread : html`<strong>${gasXlm(locked, 2)} XLM</strong>`}
        <small>${missing ? "Akun tidak ada di Testnet" : account ? `${number(account.sponsoring)} entri (wallet baru 2, trustline 1) · kembali saat ditutup` : ""}</small></div>
    </section>
    <section class="panel" aria-labelledby="gas-chart-title">
      <div class="panel-title"><div><span class="eyebrow">PEMAKAIAN</span><h2 id="gas-chart-title">Fee per hari · 30 hari terakhir</h2></div>
        <span class="tag">Sponsor ${MODE_LABEL[data.mode]} · ${data.capStroops === null ? "" : `maks ${gasXlm(data.capStroops, 2)} XLM per transaksi · `}${number(data.dailyLimit)} transaksi per wallet per 24 jam</span></div>
      ${data.history ? html`<div class="daily">
        <div class="daily-head"><span class="eyebrow">Fee dibayar sponsor</span>
          <span class="chips"><span class="chip-stat"><b>${gasXlm(summary.last7d.feeStroops, 4)} XLM</b> 7 hari</span><span class="chip-stat real"><b>${number(summary.last7d.count)}</b> transaksi 7 hari</span></span></div>
        <div class="day-bars" role="img" aria-label="Fee harian 30 hari terakhir: ${gasXlm(summary.total.feeStroops, 4)} XLM dari ${number(summary.total.count)} transaksi">
          ${summary.days.map((day, i) => html`<span class="day${day.count ? "" : " quiet"}${i === summary.days.length - 1 ? " today" : ""}" title="${label(day.day)}: ${gasXlm(day.feeStroops)} XLM, ${number(day.count)} transaksi"><i class="day-real" style="height:${height(day.feeStroops)}%"></i></span>`)}
        </div>
        <div class="day-axis" aria-hidden="true"><span>${label(summary.days[0].day)}</span><span>${label(summary.days[Math.floor(summary.days.length / 2)].day)}</span><span>Hari ini</span></div></div>`
        : html`<p class="empty" role="status">${data.sponsor ? "Riwayat transaksi sponsor tidak bisa dibaca dari Horizon." : "Alamat sponsor belum diatur."}</p>`}
      ${summary.top.length ? html`<div class="scroll-x"><table class="mini"><caption class="eyebrow">Pemakai terbesar · 30 hari</caption>
        <thead><tr><th>Pengguna</th><th>Transaksi</th><th>Fee dibayar</th><th>Porsi</th></tr></thead><tbody>
        ${summary.top.map(row => html`<tr><td>${who(row.wallet, data.handles, data.recordedRead)}</td><td>${number(row.count)}</td><td>${gasXlm(row.feeStroops)} XLM</td>
          <td>${summary.total.feeStroops > 0n ? `${number(row.feeStroops * 100n / summary.total.feeStroops)}%` : ""}</td></tr>`)}
        </tbody></table></div>` : ""}
    </section>
    <section class="panel" aria-labelledby="gas-history-title">
      <div class="panel-title"><div><span class="eyebrow">RIWAYAT</span><h2 id="gas-history-title">Dipakai oleh siapa</h2></div>
        <span class="tag">${data.history ? `${number(txs.length)} transaksi` : "Tidak tersedia"}</span></div>
      ${page.length ? html`<div class="table-wrap"><table class="users">
        <thead><tr><th>Waktu</th><th>Pengguna</th><th>Jenis</th><th>Fee dibayar</th><th>Status</th><th>Transaksi</th></tr></thead>
        <tbody>${page.map(tx => html`<tr>
          <td data-label="Waktu">${when(tx.at)}</td>
          <td data-label="Pengguna">${who(tx.wallet, data.handles, data.recordedRead)}</td>
          <td data-label="Jenis">${KIND_LABEL[tx.kind]}</td>
          <td data-label="Fee dibayar">${gasXlm(tx.feeStroops)} XLM</td>
          <td data-label="Status"><span class="pill ${tx.ok ? "ok" : "fail"}">${tx.ok ? "Sukses" : "Gagal"}</span></td>
          <td data-label="Transaksi"><a href="${EXPLORER}/tx/${tx.hash}" target="_blank" rel="noopener noreferrer"><code>${short(tx.hash)}</code> ↗</a></td>
        </tr>`)}</tbody></table></div>`
        : html`<p class="empty">${data.history ? "Belum ada transaksi yang fee-nya dibayar sponsor." : data.sponsor ? "Riwayat tidak bisa dibaca dari Horizon. Muat ulang sebentar lagi." : "Alamat sponsor belum diatur."}</p>`}
      <div class="pager"><span>${txs.length > GAS_FEE_PAGE && page.length ? `${number(offset + 1)}–${number(offset + page.length)} dari ${number(txs.length)}` : ""}</span><span>
        ${offset > 0 ? html`<a href="${adminGasFeeUrl(Math.max(0, offset - GAS_FEE_PAGE))}">← Lebih baru</a>` : ""}
        ${offset + GAS_FEE_PAGE < txs.length ? html`<a href="${adminGasFeeUrl(offset + GAS_FEE_PAGE)}">Lebih lama →</a>` : ""}</span></div>
      ${data.history?.truncated ? html`<p class="note">Hanya ${number(txs.length)} transaksi terbaru yang dibaca, jadi angka 30 hari, 7 hari dan 24 jam bisa lebih kecil dari sebenarnya, dan perkiraan berapa hari saldo cukup tidak ditampilkan.</p>` : ""}
      ${data.unlanded ? html`<p class="note"><b>${number(data.unlanded)}</b> transaksi tercatat di Salapi dalam 30 hari tetapi tidak ada di riwayat akun sponsor ini: gagal dikirim, ditolak jaringan, dibayar akun sponsor sebelumnya, atau terkirim sebelum Testnet di-reset. Yang tidak sampai ke ledger tidak memakai fee, tetapi tetap dihitung ke batas harian wallet.</p>` : ""}
    </section>
    <footer class="foot">Sponsor ${data.sponsor ? html`<a href="${EXPLORER}/account/${data.sponsor}" target="_blank" rel="noopener noreferrer"><code>${short(data.sponsor)}</code> ↗</a>` : "belum diatur"} · Fee dan saldo dari Horizon (Stellar Testnet), jenis transaksi dari tabel network_fee_sponsorships · Isi ulang saldo sponsor tidak tampil di riwayat ini</footer>`);
}
