// Account detail page on the admin host (/?user=<id>). Pure: data in, HTML out.
import { html, type SafeHtml } from "./admin-html.ts";
import { SEGMENT_LABEL, accountMark, accountSegment, providerLabel, ruleSegment, type AdminAccountRow, type AdminAuthUser, type Lookup } from "./admin-users.ts";
import { renderShell, type AdminViewer } from "./admin-view.ts";
import { STAGE_LABEL, type AccountIdentity } from "./admin-identity.ts";
import { checkTable } from "./admin-verifications-view.ts";
import { DEVICE_KIND_LABEL, browserLabel, osLabel, parseUserAgent, type UserDevice } from "./admin-devices.ts";
import { formatStroops } from "./format-stroops.ts";
import { formatUsdcList } from "./usdc-money.ts";
import type { WalletActivityItem } from "./wallet-activity.ts";

/** One confirmed gift: to a cause (`campaignId` is its route id, "v3-14") or to a campaign from before the causes ("7").
 *  `asset` is null when its contract or amount could not be read; `anonymous` is known for the old campaigns only. */
export interface AdminDonation { campaignId: string; asset: "USDC" | "XLM" | null; amountStroops: string; createdAt: string; anonymous: boolean; hash: string }
export interface AdminDonations {
  count: number;
  usdcUnits: string;
  totalStroops: string;
  /** Gifts in `count` that are in neither sum. */
  unread: number;
  recent: AdminDonation[];
}
export interface AdminUserDetail {
  row: AdminAccountRow;
  balances: Lookup<{ asset: "XLM" | "USDC"; amount: string }[]>;
  activity: Lookup<WalletActivityItem[]>;
  donations: Lookup<AdminDonations>;
  campaigns: Lookup<{ campaignId: string; title: string; createdAt: string; archived: boolean }[]>;
  arisanRooms: Lookup<string[]>;
  /** The daily snapshots of this account, oldest first: `txSent` is the running total, the page shows the differences. */
  history: Lookup<{ capturedAt: string; txSent: number }[]>;
  /** Absent = not shown. */
  identity?: AccountIdentity;
  /** The username of the admin who marked the account; null or absent = not marked, or unread. */
  markedBy?: string | null;
}
export interface AdminDetailPage extends AdminViewer {
  detail: AdminUserDetail;
  isAdmin: boolean;
  /** Wallet → username from the latest snapshot, to name Salapi counterparties. */
  handles: ReadonlyMap<string, string>;
  /** This account's recorded devices, first seen first; null = the device table could not be read; absent = not shown. */
  devices?: readonly UserDevice[] | null;
  /** After the mark form: saved, or refused with nothing written. */
  notice?: "updated" | "unavailable";
}

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...options });
const DAY = fmt({ day: "numeric", month: "short", year: "numeric" });
const MARKED = fmt({ day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const STAMP = fmt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const number = (value: number) => value.toLocaleString("id-ID");
const date = (iso: string | null | undefined, format = DAY) => (Number.isFinite(Date.parse(iso ?? "")) ? format.format(new Date(iso as string)) : "Tidak diketahui");
const amount = (decimal: string) => decimal.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
const failed = html`<span class="warn">Gagal dimuat</span>`;
const CONTEXT_LABEL: Record<string, string> = {
  "campaign-donation": "Donasi kampanye", "campaign-refund": "Refund kampanye", "campaign-payout": "Pencairan kampanye",
  "arisan-funding": "Setoran arisan", "arisan-win": "Menang arisan", "arisan-refund": "Refund arisan",
  "paluwagan-funding": "Setoran paluwagan", "paluwagan-payout": "Pencairan paluwagan",
  "disaster-contribution": "Donasi Disaster Vault", "disaster-payout": "Pencairan Disaster Vault",
  "savings-deposit": "Setoran tabungan", "savings-withdrawal": "Penarikan tabungan",
};

function show<T>(value: Lookup<T>, ok: (value: T) => SafeHtml | string, none: string): SafeHtml | string {
  return value.status === "ok" ? ok(value.value) : value.status === "none" ? html`<span class="muted">${none}</span>` : failed;
}

const gift = (asset: AdminDonation["asset"], units: string) => asset === "USDC" ? `${formatUsdcList(units)} USDC` : asset === "XLM" ? `${formatStroops(units)} XLM` : "Jumlah tidak terbaca";
/** What an account gave, USDC and XLM apart, never added up or converted. */
function given({ usdcUnits, totalStroops, unread }: AdminDonations): string {
  const sums = [usdcUnits !== "0" || totalStroops === "0" ? gift("USDC", usdcUnits) : "", totalStroops !== "0" ? gift("XLM", totalStroops) : ""];
  return `${sums.filter(Boolean).join(" · ")} total${unread ? ` · ${number(unread)} jumlahnya tidak terbaca` : ""}`;
}

function fact(label: string, value: SafeHtml | string, sub: SafeHtml | string = ""): SafeHtml {
  return html`<div class="stat"><span class="eyebrow">${label}</span><strong>${value}</strong><small>${sub}</small></div>`;
}

const MARK_LABEL = { real: "Orang asli", team: "Akun tim", qa: "Akun tes" } as const;

/** Who counts as a real person is changed here, on the account, and holds for every page. An account that its own data or the
 *  server's settings decide shows that instead of a form. */
export function renderAccountMark(user: AdminAuthUser, name: string, markedBy?: string | null): SafeHtml {
  const rule = ruleSegment(user), mark = accountMark(user), current = mark?.as ?? "real";
  if (rule) return html`<p class="quiet">${name} adalah akun ${rule === "qa" ? "tes" : SEGMENT_LABEL[rule].toLowerCase()} ${rule === "team" ? "dari setelan server" : "menurut data akunnya"}, jadi tidak dihitung dan tidak bisa diubah di sini.</p>`;
  return html`<details class="mark"><summary>Dihitung sebagai <b>${MARK_LABEL[current]}</b>.${mark ? ` Ditandai ${markedBy ? `@${markedBy}` : mark.by.slice(0, 8)} pada ${date(mark.at, MARKED)} WIB.` : ""} <span>Ubah</span></summary>
    <form method="post" action="/?section=users"><input type="hidden" name="userId" value="${user.id}">
      <fieldset><legend>${name} adalah</legend>${(["real", "team", "qa"] as const).map(as => html`<label><input type="radio" name="as" value="${as}"${as === current ? html` checked` : ""}> ${MARK_LABEL[as]}</label>`)}</fieldset>
      <button class="button" type="submit">Simpan</button>
      <p>Akun tim dan akun tes keluar dari semua grafik dan total. Riwayatnya tetap ada. Akun tes juga keluar dari jumlah pendaftar di halaman depan salapi.app, akun tim tidak.</p></form></details>`;
}

/** An invalid or unknown ?user= id. */
export function renderAdminUserMissing(viewer: AdminViewer): SafeHtml {
  return renderShell(viewer, "users", html`<header class="head"><div><a class="back" href="/?section=users#users">← Pengguna</a><h1>Akun tidak ditemukan</h1>
    <p>User ID ini tidak ada di Supabase Auth. Mungkin akunnya sudah dihapus.</p></div></header>`);
}

export function renderAdminUserDetail(page: AdminDetailPage): SafeHtml {
  const { row, balances, activity, donations, campaigns, arisanRooms, history, identity } = page.detail;
  const { user } = row;
  const segment = accountSegment(user);
  const address = row.wallet.status === "ok" ? row.wallet.value : null;
  const who = (wallet: string | null) => {
    if (!wallet) return html`<span class="muted">Tidak ada</span>`;
    const handle = page.handles.get(wallet);
    return handle ? html`<span class="handle">@${handle}</span>` : html`<code>${wallet.slice(0, 6)}…${wallet.slice(-4)}</code>`;
  };
  return renderShell(page, "users", html`
    <header class="head"><div>
      <a class="back" href="/?section=users#users">← Pengguna</a>
      <h1 class="detail-email">${user.email || "Tanpa email"}</h1>
      <p><span class="pill ${segment}">${SEGMENT_LABEL[segment]}</span>${page.isAdmin ? html`<span class="pill admin">Admin</span>` : ""}${providerLabel(user)} · Daftar ${date(user.created_at, STAMP)} WIB · Masuk terakhir ${user.last_sign_in_at ? html`${date(user.last_sign_in_at, STAMP)} WIB` : "belum pernah"}</p>
      <p class="viewer-line">User ID <code>${user.id}</code></p>
    </div></header>
    ${page.notice ? html`<p class="notice${page.notice === "updated" ? "" : " warn"}" role="status">${page.notice === "updated" ? "Tersimpan. Semua angka di panel ini sudah memakainya." : "Tidak ada yang diubah. Akunnya mungkin sudah tidak ada, atau ditentukan oleh setelan server."}</p>` : ""}
    ${renderAccountMark(user, row.username.status === "ok" ? `@${row.username.value}` : "Akun ini", page.detail.markedBy)}
    <section class="ribbon facts" aria-label="Ringkasan akun">
      ${fact("Username", show(row.username, handle => html`<span class="handle">@${handle}</span>`, "Belum dibuat"))}
      ${fact("Saldo", show(balances, list => list.length ? list.map(item => `${amount(item.amount)} ${item.asset}`).join(" · ") : "0 XLM", "Tanpa wallet"), "Stellar Testnet")}
      ${fact("Tx terkirim", row.sentTx.status === "later" ? "Belum dihitung" : show(row.sentTx, count => number(count), "Belum aktif"), "Dari sequence number wallet")}
      ${fact("Donasi", show(donations, total => number(total.count), "Belum ada"), donations.status === "ok" ? given(donations.value) : "")}
    </section>
    <section class="panel" aria-labelledby="wallet-title">
      <div class="panel-title"><div><span class="eyebrow">${identity?.passkey ? "WALLET PASSKEY" : identity?.passkey === null ? "WALLET" : "WALLET CUSTODIAL"}</span><h2 id="wallet-title">Alamat wallet</h2></div>
        ${address ? html`<a class="button ghost small" href="https://stellar.expert/explorer/testnet/account/${address}" target="_blank" rel="noopener noreferrer">Stellar Expert ↗</a>` : ""}</div>
      ${show(row.wallet, wallet => html`<code class="id">${wallet}</code>${identity ? html`<p class="note"><b>Jenis wallet:</b> ${identity.passkey === null ? failed : identity.passkey ? "Passkey, kuncinya dipegang pemilik akun" : "Salapi, kuncinya disimpan Salapi"}</p>` : ""}`, "Belum dibuat")}
      ${identity?.setup === undefined ? identity ? html`<p class="note"><b>Pindah ke passkey:</b> ${failed}</p>` : "" : identity.setup ? html`<p class="note"><b>Pindah ke passkey:</b> ${STAGE_LABEL[identity.setup.stage]} · mulai ${date(identity.setup.startedAt, STAMP)} WIB · terakhir berubah ${date(identity.setup.changedAt, STAMP)} WIB</p>` : ""}
    </section>
    ${identity ? html`<section class="panel" aria-labelledby="identity-title">
      <div class="panel-title"><div><span class="eyebrow">IDENTITAS</span><h2 id="identity-title">Cek identitas</h2></div><a class="button ghost small" href="/?section=verifications">Semua verifikasi</a></div>
      ${!identity.checks ? failed : identity.checks.length ? checkTable(identity.checks) : html`<p class="empty">Akun ini belum pernah memulai cek identitas.</p>`}
    </section>` : ""}
    ${page.devices === undefined ? "" : renderDevices(page.devices)}
    <section class="panel" aria-labelledby="activity-title">
      <div class="panel-title"><div><span class="eyebrow">ON-CHAIN</span><h2 id="activity-title">Aktivitas terbaru</h2></div><span class="tag">Maks. 15 terakhir</span></div>
      ${show(activity, items => items.length ? html`<div class="table-wrap"><table class="users activity">
        <thead><tr><th>Waktu (WIB)</th><th>Arah</th><th class="num">Jumlah</th><th>Keterangan</th><th>Lawan</th><th>Tx</th></tr></thead>
        <tbody>${items.map(item => html`<tr>
          <td data-label="Waktu (WIB)">${date(item.createdAt, STAMP)}</td>
          <td data-label="Arah"><span class="dir-${item.direction}">${item.direction === "sent" ? "Kirim" : "Terima"}</span></td>
          <td class="num" data-label="Jumlah">${formatStroops(item.amountStroops)} ${item.asset.code}</td>
          <td data-label="Keterangan">${item.context ? html`${CONTEXT_LABEL[item.context.type] ?? item.context.type}${item.context.title ? html`<small>${item.context.title}</small>` : ""}` : item.kind === "account-created" ? "Pembuatan akun" : "Transfer"}</td>
          <td data-label="Lawan">${who(item.counterparty)}</td>
          <td data-label="Tx"><a class="addr" href="https://stellar.expert/explorer/testnet/tx/${item.hash}" target="_blank" rel="noopener noreferrer">${item.hash.slice(0, 10)}…</a></td>
        </tr>`)}</tbody></table></div>` : html`<p class="empty">Belum ada pergerakan aset.</p>`, "Belum ada wallet")}
    </section>
    <div class="detail-grid">
      <section class="panel" aria-labelledby="campaigns-title"><div class="panel-title"><div><span class="eyebrow">KAMPANYE</span><h2 id="campaigns-title">Dibuat</h2></div></div>
        ${show(campaigns, list => list.length ? html`<ul class="list">${list.map(item => html`<li><span>${item.title}${item.archived ? html` <small>(diarsipkan)</small>` : ""}</span><small>${date(item.createdAt)}</small></li>`)}</ul>` : html`<p class="muted">Belum membuat kampanye.</p>`, "Belum ada wallet")}</section>
      <section class="panel" aria-labelledby="arisan-title"><div class="panel-title"><div><span class="eyebrow">ARISAN</span><h2 id="arisan-title">Room</h2></div></div>
        ${show(arisanRooms, rooms => rooms.length ? html`<ul class="list">${rooms.map(room => html`<li><span>${room}</span></li>`)}</ul>` : html`<p class="muted">Belum ikut arisan.</p>`, "Belum ada wallet")}</section>
      <section class="panel" aria-labelledby="donations-title"><div class="panel-title"><div><span class="eyebrow">DONASI</span><h2 id="donations-title">Terbaru</h2></div></div>
        ${show(donations, total => total.recent.length ? html`<ul class="list">${total.recent.map(item => html`<li><span>Kampanye #${item.campaignId}${item.anonymous ? html` <small>(anonim)</small>` : ""}</span><span>${gift(item.asset, item.amountStroops)} <small>${date(item.createdAt)}</small></span></li>`)}</ul>` : html`<p class="muted">Belum berdonasi.</p>`, "Belum ada")}</section>
    </div>
    <section class="panel" aria-labelledby="history-title">
      <div class="panel-title"><div><span class="eyebrow">SELISIH ANTAR SNAPSHOT</span><h2 id="history-title">Tx terkirim per hari</h2></div></div>
      ${show(history, days => days.length > 1 ? html`<ul class="list">${days.slice(1).map((day, i) => html`<li><span>${date(days[i].capturedAt, STAMP)} sampai ${date(day.capturedAt, STAMP)} WIB</span><b>${sentBetween(days[i].txSent, day.txSent)}</b></li>`).reverse()}</ul>`
        : html`<p class="muted">${days.length ? `Baru ada satu snapshot (${date(days[0].capturedAt, STAMP)} WIB, ${number(days[0].txSent)} tx). Selisihnya muncul setelah snapshot berikutnya.` : "Belum ada snapshot untuk akun ini."}</p>`, "Belum ada")}
    </section>`);
}

/** Transactions between two snapshots. A lower total means the wallet changed or Testnet was reset, so there is nothing to compare. */
const sentBetween = (before: number, after: number) => after < before ? "dihitung ulang" : after === before ? "0" : `+${number(after - before)}`;

/** Every browser the account was seen on: type, OS, browser, first and last seen, and the raw agent. No IP address. */
function renderDevices(devices: readonly UserDevice[] | null): SafeHtml {
  return html`<section class="panel" aria-labelledby="devices-title">
    <div class="panel-title"><div><span class="eyebrow">PERANGKAT</span><h2 id="devices-title">Perangkat yang dipakai</h2></div>${devices ? html`<span class="tag">${number(devices.length)} perangkat</span>` : ""}</div>
    ${!devices ? html`<p class="notice warn">Data perangkat belum tersedia: tabel perangkat belum ada di database atau gagal dibaca.</p>`
      : !devices.length ? html`<p class="empty">Belum ada perangkat terekam. Perangkat tercatat saat akun ini masuk dengan Google, atau dari sesi Supabase Auth yang masih aktif.</p>`
      : html`<div class="table-wrap"><table class="users devices-table">
        <thead><tr><th>Perangkat</th><th>Sistem operasi</th><th>Browser</th><th>Pertama terlihat (WIB)</th><th>Terakhir terlihat (WIB)</th><th>Sumber</th></tr></thead>
        <tbody>${devices.map(device => {
          const parsed = parseUserAgent(device.userAgent);
          return html`<tr>
            <td data-label="Perangkat"><span class="strong${parsed.kind === "bot" ? " warn" : ""}">${DEVICE_KIND_LABEL[parsed.kind]}</span>${parsed.model ? html`<small>${parsed.model}</small>` : ""}<small><code class="agent">${device.userAgent}</code></small></td>
            <td data-label="Sistem operasi">${osLabel(parsed)}</td>
            <td data-label="Browser">${browserLabel(parsed)}</td>
            <td data-label="Pertama terlihat (WIB)">${date(device.firstSeenAt, STAMP)}</td>
            <td data-label="Terakhir terlihat (WIB)">${date(device.lastSeenAt, STAMP)}</td>
            <td data-label="Sumber">${device.source === "sign_in" ? "Saat masuk" : "Sesi Auth"}</td>
          </tr>`;
        })}</tbody></table></div>`}
  </section>`;
}
