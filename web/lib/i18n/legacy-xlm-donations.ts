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
    status: "Sarado sa bagong donasyon",
    notice: "Hindi na tumatanggap ng bagong donasyon ang naunang Testnet fundraiser na ito. Available pa rin ang refund, payout, patunay at kasaysayan.",
    browse: "Mag-browse ng mga kasalukuyang fundraiser",
    createChip: "Sarado sa bagong fundraiser",
    createNotice: "Sa Salapi Causes na ginagawa ang mga bagong fundraiser. Hindi na gumagawa ng fundraiser ang naunang Testnet form na ito.",
    createLink: "Gumawa ng fundraiser",
    recurringGuest: "Mag-sign in sa Salapi para pamahalaan ang paulit-ulit na Testnet fundraiser o mag-claim ng refund ng hindi nagastos na stage.",
  },
  id: {
    chip: "Galang dana lama",
    status: "Donasi baru ditutup",
    notice: "Galang dana Testnet sebelumnya ini tidak lagi menerima donasi baru. Refund, pencairan, bukti, dan riwayat tetap tersedia.",
    browse: "Jelajahi galang dana saat ini",
    createChip: "Galang dana baru ditutup",
    createNotice: "Galang dana baru dibuat di Salapi Causes. Formulir Testnet sebelumnya ini tidak lagi membuat galang dana.",
    createLink: "Buat galang dana",
    recurringGuest: "Masuk dengan akun Salapi untuk mengelola galang dana Testnet berulang atau mengklaim refund tahap yang belum cair.",
  },
  vi: {
    chip: "Mục đích cũ",
    status: "Đã đóng nhận quyên góp mới",
    notice: "Mục đích Testnet trước đây này không còn nhận quyên góp mới. Hoàn tiền, giải ngân, bằng chứng và lịch sử vẫn khả dụng.",
    browse: "Xem các mục đích hiện tại",
    createChip: "Đã đóng tạo mục đích mới",
    createNotice: "Mục đích mới được tạo trên Salapi Causes. Biểu mẫu Testnet trước đây này không còn tạo mục đích nữa.",
    createLink: "Tạo mục đích",
    recurringGuest: "Đăng nhập tài khoản Salapi để quản lý mục đích gây quỹ Testnet định kỳ hoặc nhận hoàn tiền các giai đoạn chưa chi.",
  },
};

export function legacyXlmClosedCopy(locale: Locale): LegacyXlmClosedCopy {
  return LEGACY_XLM_CLOSED_COPY[locale] ?? LEGACY_XLM_CLOSED_COPY.en;
}
