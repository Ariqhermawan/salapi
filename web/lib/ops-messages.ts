// The team's Telegram messages (feedback, cause reports, the daily digest), after Catatu's monitoring guide. Pure, so
// the tests read exactly what the team receives. Rules: every value from a user or from data is escaped (parse_mode
// HTML); data that could not be read says "belum tersedia", never 0; the digest carries counts and error messages
// only, never an email or what a user wrote.

const USDC_DECIMALS = 7;

export function escapeTelegram(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function wibTime(date: Date): string {
  return `${new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(date)} WIB`;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const who = (username: string | null) => (username ? `@${escapeTelegram(username)}` : "akun tanpa username");

const FEEDBACK_TITLE: Record<string, string> = {
  bug: "🐛 LAPOR BUG", suggestion: "💡 SARAN", question: "❓ PERTANYAAN",
};

export type FeedbackAlert = {
  kind: "app_feedback" | "campaign_feedback" | "campaign_report";
  category: string;
  message: string;
  username: string | null;
  campaignId?: string;
  photos: number;
  at: Date;
};

export function feedbackAlert(input: FeedbackAlert): string {
  const rating = /^Rating: ([1-5])\/5\b/.exec(input.message)?.[1];
  const title = input.kind === "campaign_report" ? "🚩 LAPORAN CAUSE (D4)"
    : input.kind === "campaign_feedback" ? "💬 FEEDBACK CAUSE (D4)"
    : rating ? "⭐ RATING SALAPI" : FEEDBACK_TITLE[input.category] ?? "💬 FEEDBACK";
  return [
    `<b>${title}</b>`,
    "",
    `Dari: ${who(input.username)}`,
    rating ? `Rating: ${"★".repeat(Number(rating))}${"☆".repeat(5 - Number(rating))} (${rating}/5)` : `Kategori: ${escapeTelegram(input.category)}`,
    ...(input.campaignId ? [`Cause: #${escapeTelegram(input.campaignId)}`] : []),
    ...(input.photos ? [`Foto bukti: ${input.photos} (privat, buka dari Supabase)`] : []),
    "",
    `"${escapeTelegram(clip(input.message.trim(), 700))}"`,
    "",
    `🕒 ${wibTime(input.at)} · tabel app_feedback`,
  ].join("\n");
}

/** Several money actions failed within minutes: which ones and how often. No reason text, person or amount. */
export function failureBurstAlert(actions: readonly string[], minutes: number, at: Date): string {
  const counts = new Map<string, number>();
  for (const action of actions) counts.set(action, (counts.get(action) ?? 0) + 1);
  return [
    "<b>🚨 BANYAK AKSI UANG GAGAL</b>",
    "",
    `${actions.length} kegagalan dalam ${minutes} menit terakhir:`,
    ...[...counts].sort((a, b) => b[1] - a[1]).map(([action, count]) => `• ${escapeTelegram(action || "tidak dikenal")}: ${count}`),
    "",
    `🕒 ${wibTime(at)} · tabel app_error_logs (pesan berawalan [server])`,
  ].join("\n");
}

/** Didit refused to open an identity check for want of credit: nobody can start one until it is topped up. */
export function identityCreditAlert(at: Date): string {
  return [
    "<b>🪪 KREDIT CEK IDENTITAS HABIS</b>",
    "",
    "Didit menolak membuka cek identitas baru karena saldo atau kontraknya tidak cukup. Penyelenggara baru belum bisa memulai cek sampai saldonya diisi.",
    "",
    `🕒 ${wibTime(at)}`,
  ].join("\n");
}

export type CauseReportAlert = {
  reportId: string;
  causeId: string;
  subjectType: string;
  /** The reported wallet; a Disaster Vault NGO report (cause id "vault") names it, as it has no cause. */
  subjectId?: string;
  reason: string;
  details: string;
  username: string | null;
  photos: number;
  at: Date;
};

export function causeReportAlert(input: CauseReportAlert): string {
  return [
    "<b>🚩 LAPORAN CAUSE BARU</b>",
    "",
    `Dari: ${who(input.username)}`,
    input.causeId === "vault" && input.subjectId ? `NGO Disaster Vault: ${escapeTelegram(input.subjectId)}`
      : `Cause: ${escapeTelegram(input.causeId)} · ${escapeTelegram(input.subjectType)}`,
    `Alasan: ${escapeTelegram(input.reason)}`,
    `Foto bukti: ${input.photos}`,
    "",
    `"${escapeTelegram(clip(input.details.trim(), 700))}"`,
    "",
    `🆔 ${escapeTelegram(input.reportId)}`,
    `🕒 ${wibTime(input.at)} · admin.salapi.app (Laporan cause)`,
  ].join("\n");
}

export type FeeWalletMoveAlert = {
  id: string;
  wallet: string;
  /** Exact USDC, as text. */
  amount: string;
  destination: string;
  username: string | null;
  actorId: string;
  status: string;
  hash: string | null;
  at: Date;
};

/** A move out of a Salapi fee wallet that left the admin panel: landed, not landed, or nobody can say yet. */
export function feeWalletMoveAlert(input: FeeWalletMoveAlert): string {
  return [
    `<b>${input.status === "done" ? "💸 WALLET FEE DIPINDAHKAN" : input.status === "failed" ? "⚠️ PEMINDAHAN WALLET FEE GAGAL" : "❓ PEMINDAHAN WALLET FEE BELUM JELAS"}</b>`,
    "",
    `Jumlah: ${escapeTelegram(input.amount)} USDC`,
    `Dari: ${escapeTelegram(input.wallet)}`,
    `Ke: ${input.username ? `@${escapeTelegram(input.username)} · ` : ""}<code>${escapeTelegram(input.destination)}</code>`,
    `Admin: <code>${escapeTelegram(input.actorId)}</code>`,
    ...(input.status === "failed" ? ["Uang tidak berpindah."] : input.status === "done" ? [] : ["Statusnya diperiksa lagi dari hash yang sama. Jangan kirim pengganti."]),
    ...(input.hash ? ["", `https://stellar.expert/explorer/testnet/tx/${escapeTelegram(input.hash)}`] : []),
    "",
    `🕒 ${wibTime(input.at)} · https://admin.salapi.app/?section=fee-wallets&amp;move=${escapeTelegram(input.id)}`,
  ].join("\n");
}

/** A cause whose money an open report holds, and the days left until day 23. Null days: that cause could not be read; below
 *  zero: past day 23, so nothing is held although the report is still open. The rest is only set on a Cause v5 cause, where a
 *  report holds the proof that unlocks the fee and tips. `stopped`: the team's review also stops its withdrawals, on no day
 *  limit; "none" days: it stops only those, as no fee or tip waits for a proof. `claimable`: an earlier proof unlocked some
 *  fee and tips, and no report holds those. */
export type HeldPayout = { causeId: string; days: number | "none" | null; stopped?: boolean; claimable?: boolean };

export type DigestStats = {
  /** Since the digest before this one: 24 on a normal day, less for one by hand, more after one that failed. */
  windowHours: number;
  signups: { real: number; team: number; totalReal: number; totalTeam: number; signedIn48h: number } | null;
  /** Landing "Donation & send volume" in USDC units, and the figure the previous digest recorded. */
  volume: { totalUnits: string; previousUnits: string | null } | null;
  causes: number | null;
  donors: number | null;
  /** Confirmed Cause gifts (v1 to v5) in the window, from Salapi's own donate records. USDC and XLM apart, never
   *  converted; `split` is null when the accounts could not be read. `unread`: gifts whose contract or amount the app
   *  can't read, in no other figure. */
  donations: { count: number; donors: number; usdcUnits: string; xlmStroops: string; unread: number; split: { real: number; team: number; other: number } | null } | null;
  gas: { availableStroops: string; paidStroops: string; paidTx: number; unlanded: number | null } | "missing" | "off" | null;
  /** USDC grants recorded as paid in the window; `grants` is what waits now. */
  grantsPaid: number | null;
  grants: { open: number; failed: number } | null;
  treasury: "readable" | "unreadable" | "not configured" | null;
  /** `money`: the rows a money action left (lib/action-errors.ts), named apart so page errors never hide them. */
  errors: { total: number; identities: number; top: string | null; topCount: number; money: { total: number; top: string | null; topCount: number } } | null;
  feedback: { total: number; byKind: Record<string, number> } | null;
  /** Feedback with status 'open', all time (admin panel: Tandai selesai). */
  openFeedback: number | null;
  reports: { received: number; open: number; held: HeldPayout[] | null } | null;
  /** Identity checks: passed and sent back in the window, and under review for more than 24 hours now. Counts only. */
  verifications: { approved: number; retry: number; waiting: number } | null;
  /** Orders of Add money and Withdraw (lib/server/adminRamp.ts): open for more than 30 minutes now, failed in the window, and
   *  how many of those failed after their USDC left. Left out while there is no such table. */
  ramp?: { stuck: number; failed: number; paidOut: number } | null;
  /** The causes an admin holds whose money the contract opens to refunds within a week, and the days left (null: unread). */
  holds?: { causeId: string; days: number | null }[] | null;
};

const NA = "belum tersedia";
const FEEDBACK_URL = "https://admin.salapi.app/?section=feedback&amp;state=open";
const num = (n: number) => n.toLocaleString("id-ID");

/** USDC or XLM units (7 decimals) as "1.234,56", exact: BigInt, never a float. */
export function units(value: string | bigint, digits = 2): string {
  const n = BigInt(value), negative = n < 0n, abs = negative ? -n : n;
  const scale = 10n ** BigInt(USDC_DECIMALS - digits);
  const rounded = (abs + scale / 2n) / scale;
  const whole = rounded / 10n ** BigInt(digits), fraction = rounded % 10n ** BigInt(digits);
  const text = `${num(Number(whole))}${digits ? `,${fraction.toString().padStart(digits, "0")}` : ""}`;
  return negative ? `-${text}` : text;
}

const KIND_LABEL: Record<string, string> = {
  bug: "bug", suggestion: "saran/rating", question: "pertanyaan", campaign_feedback: "feedback cause", campaign_report: "laporan cause D4",
};

function attention(stats: DigestStats): string[] {
  const lines: string[] = [];
  if (stats.gas === "missing") lines.push("🔴 Akun sponsor gas tidak ada di Testnet: transaksi pengguna tidak bisa dibayari.");
  if (stats.gas && typeof stats.gas === "object" && BigInt(stats.gas.availableStroops) < 20_000_000_000n)
    lines.push("🟠 Saldo sponsor gas di bawah 2.000 XLM. Pendaftaran baru berhenti di 1.000 XLM: isi ulang akunnya.");
  if (stats.grants && stats.grants.failed > 0) lines.push(`🔴 ${num(stats.grants.failed)} grant USDC gagal dan perlu dicek (runbook grant).`);
  if (stats.treasury === "unreadable") lines.push("🔴 Treasury USDC tidak terbaca.");
  if (stats.holds === null) lines.push(`⚪ Cause yang ditahan: ${NA}.`);
  else if (stats.holds?.length) lines.push(`🔴 <a href="https://admin.salapi.app/?section=causes&amp;status=ditahan">Cause ditahan</a> yang uangnya segera jadi refund: ${
    stats.holds.map(({ causeId, days }) => `${escapeTelegram(causeId)} (${days === null ? NA : days === 0 ? "kurang dari 1 hari lagi" : `${num(days)} hari lagi`})`).join(", ")}.`);
  const ramp = stats.ramp;
  if (ramp === null) lines.push(`⚪ Isi saldo &amp; Tarik dana: ${NA}.`);
  else if (ramp && (ramp.stuck || ramp.failed)) lines.push(`${ramp.paidOut ? "🔴" : "🟠"} <a href="https://admin.salapi.app/?section=ramp">Isi saldo &amp; Tarik dana</a>: ${
    num(ramp.stuck)} macet lebih dari 30 menit · ${num(ramp.failed)} gagal${ramp.paidOut ? ` (${num(ramp.paidOut)} sesudah USDC keluar)` : ""}.`);
  return lines;
}

function heldFor({ days, stopped, claimable }: HeldPayout): string {
  if (days === null) return NA;
  const parts = stopped ? ["penarikan dihentikan"] : [];
  if (days !== "none") {
    const left = days === 0 ? "kurang dari 1 hari lagi" : `${num(days)} hari lagi`;
    if (stopped === undefined) return days < 0 ? "lewat hari ke-23, sudah bisa cair" : left;
    parts.push(days < 0 ? "lewat hari ke-23, bukti sudah bisa diposting" : `fee dan tip tertahan ${left}`);
  }
  if (claimable) parts.push("fee dan tip yang sudah dibuka bukti tetap bisa diklaim ke Personal");
  return parts.join(", ");
}

/** Which payouts wait for an open report, the most urgent first; one with no day count comes before those. Cause ids only: never what a report says or who sent it. */
function heldPayouts(held: HeldPayout[] | null): string {
  if (held === null) return `   Pencairan yang tertahan laporan: ${NA}`;
  if (!held.length) return "   Pencairan yang tertahan laporan: tidak ada";
  const left = ({ days }: HeldPayout) => typeof days === "number" ? days : -Infinity;
  const sorted = [...held].sort((a, b) => left(a) === left(b) ? 0 : left(a) - left(b)), shown = sorted.slice(0, 10);
  return `   Pencairan yang tertahan laporan: ${shown.map(cause => `${escapeTelegram(cause.causeId)} (${heldFor(cause)})`).join(", ")}${
    sorted.length > shown.length ? `, dan ${num(sorted.length - shown.length)} lagi` : ""}`;
}

/** One line, and none on a day without news: identity checks are rare. */
function identityChecks(checks: DigestStats["verifications"]): string | null {
  if (!checks) return `   Verifikasi identitas, semua akun: ${NA}`;
  const parts = [checks.approved && `${num(checks.approved)} baru lolos`, checks.retry && `${num(checks.retry)} perlu diulang`,
    checks.waiting && `${num(checks.waiting)} menunggu lebih dari 24 jam`].filter(Boolean);
  return parts.length ? `   Verifikasi identitas, semua akun: ${parts.join(" · ")}` : null;
}

/** Browser-supplied text: one line in code style, so Telegram never turns part of it into a link. */
const logged = (text: string, count: number) => `<code>${escapeTelegram(clip(text.replace(/\s+/g, " "), 160))}</code> ×${num(count)}`;

export function formatDigest(stats: DigestStats, at: Date): string {
  const day = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "short", year: "numeric" }).format(at);
  const s = stats.signups, v = stats.volume, d = stats.donations, g = stats.gas, e = stats.errors, f = stats.feedback, r = stats.reports;
  const delta = v && v.previousUnits !== null ? BigInt(v.totalUnits) - BigInt(v.previousUnits) : null;
  const feedbackKinds = f ? Object.entries(f.byKind).map(([kind, count]) => `${KIND_LABEL[kind] ?? escapeTelegram(kind)} ${num(count)}`).join(", ") : "";
  const lines: (string | null)[] = [
    ...attention(stats),
    `<b>📊 SALAPI DAILY DIGEST · ${escapeTelegram(day)}</b>`,
    `Window: ${stats.windowHours} jam terakhir · Stellar Testnet`,
    e === null ? `⚪ Log error aplikasi ${NA}.`
      : e.total === 0 ? "🟢 Tidak ada error aplikasi tercatat pada window ini."
      : "🟡 Ada log error yang perlu ditinjau; bukan ukuran tingkat kegagalan.",
    "",
    "<b>👥 PENGGUNA</b>",
    s ? `   Pendaftar baru: ${num(s.real)} asli · ${num(s.team)} tim` : `   Pendaftar: ${NA}`,
    s ? `   Total akun: ${num(s.totalReal + s.totalTeam)} (${num(s.totalReal)} asli · ${num(s.totalTeam)} tim)` : null,
    s ? `   Login 48 jam: ${num(s.signedIn48h)} akun` : null,
    identityChecks(stats.verifications),
    "   Tim termasuk admin. Akun simulasi, load test, dan tes tidak dihitung.",
    "",
    "<b>💸 VOLUME (donasi, Send, Disaster Vault)</b>",
    v ? `   Total: $${units(v.totalUnits)}${delta === null ? "" : ` · ${delta < 0n ? "-" : "+"}$${units(delta < 0n ? -delta : delta)} sejak digest sebelumnya`}` : `   Total: ${NA}`,
    `   Donatur: ${stats.donors ?? NA} · Cause: ${stats.causes ?? NA}`,
    d ? `   Donasi ${stats.windowHours} jam: ${num(d.count)} donasi · $${units(d.usdcUnits)} USDC${BigInt(d.xlmStroops) > 0n ? ` · ${units(d.xlmStroops)} XLM` : ""} · ${num(d.donors)} donatur`
      : `   Donasi ${stats.windowHours} jam: ${NA}`,
    d?.count ? `   Dari akun: ${d.split ? `${num(d.split.real)} asli · ${num(d.split.team)} tim` : `${NA}, jadi akun tes ikut terhitung`}` : null,
    d?.split?.other ? `   Tidak dihitung: ${num(d.split.other)} donasi dari akun tes atau akun yang sudah dihapus.` : null,
    d?.unread ? `   ${num(d.unread)} donasi tidak terbaca, tidak masuk hitungan di atas.` : null,
    "   Total, donatur, dan cause sama dengan halaman depan salapi.app: semua akun.",
    "   Donasi: hanya Cause terkonfirmasi; kontribusi langsung ke Vault tidak termasuk.",
    "",
    "<b>⛽ GAS SPONSOR</b>",
    g === "off" ? "   Sponsor gas tidak aktif."
      : g === "missing" ? "   Akun sponsor tidak ada di Testnet."
      : g ? `   Saldo di luar reserve: ${units(g.availableStroops)} XLM\n   Dibayar untuk semua akun, termasuk tes: ${units(g.paidStroops, 4)} XLM · ${num(g.paidTx)} transaksi${g.unlanded ? `\n   Belum masuk ledger: ${num(g.unlanded)}` : ""}`
      : `   ${NA}`,
    "",
    "<b>🎁 GRANT USDC</b>",
    `   Dibayar ${stats.windowHours} jam: ${stats.grantsPaid === null ? NA : num(stats.grantsPaid)}${stats.grants ? ` · antre: ${num(stats.grants.open)} · gagal: ${num(stats.grants.failed)}` : ` · antrean: ${NA}`}`,
    `   Treasury: ${stats.treasury === "readable" ? "terbaca" : stats.treasury === "unreadable" ? "tidak terbaca" : stats.treasury === "not configured" ? "belum dikonfigurasi" : NA}`,
    "",
    "<b>⚠ LOG ERROR APLIKASI</b>",
    e ? `   Total: ${num(e.total)} · ${num(e.identities)} identitas pengguna/perangkat` : `   ${NA}`,
    e?.top ? `   Top: ${logged(e.top, e.topCount)}` : null,
    e?.money.top ? `   Aksi uang gagal: ${num(e.money.total)} · Top: ${logged(e.money.top, e.money.topCount)}` : null,
    e && e.total ? "   Satu log tidak selalu berarti satu transaksi gagal." : null,
    "",
    "<b>💬 FEEDBACK &amp; LAPORAN</b>",
    f ? `   Feedback baru: ${num(f.total)}${feedbackKinds ? ` (${feedbackKinds})` : ""}` : `   Feedback: ${NA}`,
    `   Belum ditangani: ${stats.openFeedback === null ? NA : num(stats.openFeedback)}`,
    r ? `   Laporan cause baru: ${num(r.received)} · masih terbuka: ${num(r.open)}` : `   Laporan cause: ${NA}`,
    r?.open ? heldPayouts(r.held) : null,
    "",
    `🔗 admin.salapi.app · <a href="${FEEDBACK_URL}">Feedback belum ditangani</a>`,
  ];
  return lines.filter((line): line is string => line !== null).join("\n");
}
