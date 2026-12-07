import type { Locale } from "./config";

/**
 * [C17] The closed state of an earlier Testnet XLM cause (D4, D5, Cause v2) once USDC is the default (DESIGN.md PR-17b):
 * a status chip and one sentence where the figures are, and "Browse current Causes" where Donate was (the Cause v1 legacy
 * block, CauseV1DetailScreen). Refunds, payouts, proof and history stay.
 * `create*` is the same block in place of the earlier D4 create form: new causes are made on the current Create flow.
 * The block is shown only once USDC is the default, so it names no XLM (owner decision, 7 Dec 2026: XLM appears only as
 * the network fee).
 */
export type LegacyXlmClosedCopy = {
  chip: string; status: string; notice: string; browse: string;
  createChip: string; createNotice: string; createLink: string;
  /** D5 guest line once closed: sign in to manage or claim a refund, never to contribute. */
  recurringGuest: string;
};

export const LEGACY_XLM_CLOSED_COPY: Record<Locale, LegacyXlmClosedCopy> = {
  en: {
    chip: "Legacy cause",
    status: "Closed to new donations",
    notice: "This earlier Testnet cause takes no new donations. Refunds, payouts, proof and history stay available.",
    browse: "Browse current Causes",
    createChip: "Closed to new causes",
    createNotice: "New causes are created on Salapi Causes. This earlier Testnet form no longer creates them.",
    createLink: "Create a cause",
    recurringGuest: "Sign in with a Salapi account to manage a recurring Testnet cause or claim a refund of unspent stages.",
  },
  tl: {
    chip: "Lumang fundraiser",
    status: "Hindi na tumatanggap ng donation",
    notice: "Hindi na tumatanggap ng bagong donation ang lumang Testnet fundraiser na ito. Available pa rin ang refund, payout, proof at history.",
    browse: "Tingnan ang mga aktibong fundraiser",
    createChip: "Sarado na sa bagong fundraiser",
    createNotice: "Sa Salapi Causes na ginagawa ang mga bagong fundraiser. Hindi na puwedeng gumawa ng fundraiser sa lumang Testnet form na ito.",
    createLink: "Gumawa ng fundraiser",
    recurringGuest: "Mag-sign in sa Salapi account mo para i-manage ang recurring Testnet fundraiser o mag-claim ng refund ng mga stage na hindi pa nagagamit.",
  },
  id: {
    chip: "Galang dana lama",
    status: "Donasi baru ditutup",
    notice: "Galang dana Testnet lama ini sudah tidak menerima donasi baru. Refund, pencairan, bukti, dan riwayat tetap bisa kamu akses.",
    browse: "Lihat galang dana yang aktif",
    createChip: "Galang dana baru ditutup",
    createNotice: "Galang dana baru sekarang dibuat di Salapi Causes. Formulir Testnet lama ini sudah tidak bisa dipakai.",
    createLink: "Buat galang dana",
    recurringGuest: "Masuk ke akun Salapi-mu untuk mengelola galang dana Testnet rutin atau klaim refund tahap yang belum cair.",
  },
  vi: {
    chip: "Mục đích cũ",
    status: "Ngừng nhận quyên góp",
    notice: "Mục đích Testnet cũ này không còn nhận quyên góp mới. Bạn vẫn xem được hoàn tiền, giải ngân, bằng chứng và lịch sử.",
    browse: "Xem các mục đích đang mở",
    createChip: "Ngừng tạo mục đích mới",
    createNotice: "Giờ đây mục đích mới được tạo trên Salapi Causes. Biểu mẫu Testnet cũ này không còn dùng được nữa.",
    createLink: "Tạo mục đích",
    recurringGuest: "Đăng nhập tài khoản Salapi để quản lý mục đích Testnet định kỳ hoặc nhận hoàn tiền cho các giai đoạn chưa giải ngân.",
  },
};

export function legacyXlmClosedCopy(locale: Locale): LegacyXlmClosedCopy {
  return LEGACY_XLM_CLOSED_COPY[locale] ?? LEGACY_XLM_CLOSED_COPY.en;
}
