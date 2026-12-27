import type { Locale } from "./config";

/** The phone's Settings tiles (owner, 27 Dec 2026: all of Settings on one screen). A tile that also shows a value has one
 *  line of about 80 px on the narrowest phone for its title, so these say it shorter; a screen reader still gets the whole title. */
const COPY = {
  en: { updates: "Updates", details: "Account info", saved: "Saved causes", support: "Support" },
  tl: { updates: "Updates", details: "Account info", saved: "Naka-save", support: "Support" },
  id: { updates: "Pembaruan", details: "Detail akun", saved: "Tersimpan", support: "Support" },
  vi: { updates: "Cập nhật", details: "Tài khoản", saved: "Đã lưu", support: "Hỗ trợ" },
} as const satisfies Record<Locale, Record<string, string>>;

export const settingsTileCopy = (locale: Locale) => COPY[locale];
