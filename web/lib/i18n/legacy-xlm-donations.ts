import type { Locale } from "./config";

/**
 * [C17] The closed state of an earlier Testnet XLM cause (D4, D5, Cause v2) once USDC is the default (DESIGN.md PR-17b):
 * a status chip, one sentence, and where to give now, in place of Donate. Refunds, payouts, proof and history stay.
 * `create*` is the same block in place of the earlier D4 create form: new causes are made on the current Create flow.
 */
export type LegacyXlmClosedCopy = {
  chip: string; status: string; notice: string; browse: string;
  createChip: string; createNotice: string; createLink: string;
};

export const LEGACY_XLM_CLOSED_COPY: Record<Locale, LegacyXlmClosedCopy> = {
  en: {
    chip: "Earlier cause",
    status: "Closed to new donations",
    notice: "This earlier cause ran on Testnet XLM and takes no new donations. Refunds, payouts, proof and history stay available.",
    browse: "Browse current causes",
    createChip: "Closed to new causes",
    createNotice: "New causes are created on Salapi Causes. This earlier Testnet XLM form no longer creates them.",
    createLink: "Create a cause",
  },
  tl: {
    chip: "Naunang fundraiser",
    status: "Sarado sa bagong donasyon",
    notice: "Tumakbo sa Testnet XLM ang naunang fundraiser na ito at hindi na ito tumatanggap ng bagong donasyon. Available pa rin ang refund, payout, patunay at kasaysayan.",
    browse: "Mag-browse ng mga kasalukuyang fundraiser",
    createChip: "Sarado sa bagong fundraiser",
    createNotice: "Sa Salapi Causes na ginagawa ang mga bagong fundraiser. Hindi na gumagawa ng fundraiser ang naunang Testnet XLM form na ito.",
    createLink: "Gumawa ng fundraiser",
  },
  id: {
    chip: "Galang dana sebelumnya",
    status: "Donasi baru ditutup",
    notice: "Galang dana sebelumnya ini berjalan dengan Testnet XLM dan tidak lagi menerima donasi baru. Refund, pencairan, bukti, dan riwayat tetap tersedia.",
    browse: "Jelajahi galang dana saat ini",
    createChip: "Galang dana baru ditutup",
    createNotice: "Galang dana baru dibuat di Salapi Causes. Formulir Testnet XLM sebelumnya ini tidak lagi membuat galang dana.",
    createLink: "Buat galang dana",
  },
  vi: {
    chip: "Mục đích trước đây",
    status: "Đã đóng nhận quyên góp mới",
    notice: "Mục đích trước đây này chạy bằng Testnet XLM và không còn nhận quyên góp mới. Hoàn tiền, giải ngân, bằng chứng và lịch sử vẫn khả dụng.",
    browse: "Xem các mục đích hiện tại",
    createChip: "Đã đóng tạo mục đích mới",
    createNotice: "Mục đích mới được tạo trên Salapi Causes. Biểu mẫu Testnet XLM trước đây này không còn tạo mục đích nữa.",
    createLink: "Tạo mục đích",
  },
};

export function legacyXlmClosedCopy(locale: Locale): LegacyXlmClosedCopy {
  return LEGACY_XLM_CLOSED_COPY[locale] ?? LEGACY_XLM_CLOSED_COPY.en;
}
