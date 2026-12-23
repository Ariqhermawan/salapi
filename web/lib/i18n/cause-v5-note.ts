import type { Locale } from "./config.ts";

/** The note the server writes for the first small withdrawal (lib/cause-v5-withdrawal.ts FIRST_WITHDRAWAL_NOTE, held to
 *  this one by a test). On its own, so the Inbox does not carry a v5 screen's whole dictionary. */
const FIRST_NOTE: Record<Locale, string> = {
  en: "First small withdrawal to check the address",
  tl: "Unang maliit na withdrawal, para i-check ang address",
  id: "Penarikan kecil pertama, untuk mengecek alamat",
  vi: "Lần rút nhỏ đầu tiên, để kiểm tra địa chỉ",
};

/** A withdrawal's note as this reader sees it: Salapi's own in their language, an organizer's as it was written. */
export const withdrawalNoteText = (note: string, locale: string): string =>
  note === FIRST_NOTE.en ? FIRST_NOTE[locale as Locale] ?? note : note;
