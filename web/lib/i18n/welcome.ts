import type { Locale } from "./config.ts";

/** The guest welcome (components/welcome) and the guest's amount in Quick donate: English is the key; each row is
 *  [Tagalog, Indonesian, Vietnamese]. `{name}`, `{amount}`, `{title}` and `{cause}` are filled by `welcomeCopy`. */
export const WELCOME_COPY = {
  "Welcome to Salapi": ["Maligayang pagdating sa Salapi", "Selamat datang di Salapi", "Chào mừng đến với Salapi"],
  "Community giving, traced on-chain.": [
    "Pagbibigay ng komunidad, nasusubaybayan on-chain.", "Donasi komunitas, terlacak on-chain.", "Quyên góp cộng đồng, minh bạch on-chain.",
  ],
  "Live on Stellar Testnet": ["Live sa Stellar Testnet", "Live di Stellar Testnet", "Đang chạy trên Stellar Testnet"],
  "Continue with Google": ["Magpatuloy gamit ang Google", "Lanjutkan dengan Google", "Tiếp tục với Google"],
  "Continue as guest": ["Magpatuloy bilang bisita", "Lanjut sebagai tamu", "Tiếp tục với tư cách khách"],
  "Powered by": ["Pinapagana ng", "Didukung oleh", "Vận hành bởi"],
  "Up next": ["Susunod", "Berikutnya", "Tiếp theo"],
  "Next campaign: {title}": ["Susunod na kampanya: {title}", "Kampanye berikutnya: {title}", "Chiến dịch tiếp theo: {title}"],
  "{name} just gave {amount}": ["{name} ay nagbigay ng {amount}", "{name} baru memberi {amount}", "{name} vừa tặng {amount}"],
  "to {cause}": ["para sa {cause}", "untuk {cause}", "cho {cause}"],
  "A donor": ["Isang donor", "Seorang donatur", "Một nhà hảo tâm"],
  "Trending causes": ["Mga trending na cause", "Cause yang sedang tren", "Chiến dịch nổi bật"],
  "Play": ["I-play", "Putar", "Phát"],
  "Pause": ["I-pause", "Jeda", "Tạm dừng"],
  "Photo {n} of {total}": ["Larawan {n} sa {total}", "Foto {n} dari {total}", "Ảnh {n} / {total}"],
  "Donate": ["Mag-donate", "Donasi", "Quyên góp"],
  "Amount · USD": ["Halaga · USD", "Nominal · USD", "Số tiền · USD"],
  "Pay from": ["Magbayad mula sa", "Bayar dari", "Thanh toán từ"],
  "Salapi balance · after sign-in": ["Balanse sa Salapi · pagka-sign in", "Saldo Salapi · setelah masuk", "Số dư Salapi · sau khi đăng nhập"],
  "Network fee · Paid by Salapi": ["Network fee · Sagot ng Salapi", "Biaya jaringan · Ditanggung Salapi", "Phí mạng · Salapi chi trả"],
  "Review donation": ["Suriin ang donasyon", "Cek donasi", "Xem lại quyên góp"],
  "Sign in to donate {amount}": ["Mag-sign in para mag-donate ng {amount}", "Masuk untuk berdonasi {amount}", "Đăng nhập để quyên góp {amount}"],
  "Your wallet is created when you sign in, with no seed phrase to write down.": [
    "Gagawin ang iyong wallet pagka-sign in mo, walang seed phrase na kailangang isulat.",
    "Dompetmu dibuat saat kamu masuk, tanpa seed phrase yang perlu dicatat.",
    "Ví của bạn được tạo khi bạn đăng nhập, không cần ghi lại cụm từ khôi phục.",
  ],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "Choose an amount": ["Pumili ng halaga", "Pilih nominal", "Chọn số tiền"],
  "Previous photo": ["Naunang larawan", "Foto sebelumnya", "Ảnh trước"],
  "Next photo": ["Susunod na larawan", "Foto berikutnya", "Ảnh tiếp theo"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type WelcomePhrase = keyof typeof WELCOME_COPY;

export function welcomeCopy(locale: Locale | undefined, phrase: WelcomePhrase, vars: Record<string, string | number> = {}): string {
  const row = WELCOME_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}

/**
 * The welcome's title in two lines, each with its one quiet word (the mockup's "Community" and "traced", drawn at 55%):
 * `[quiet, rest]` per line, so a translation keeps the same shape. Its full sentence (the aria label) is the row above.
 */
export const WELCOME_TITLE: Record<Locale, readonly [readonly [string, string], readonly [string, string]]> = {
  en: [["Community", " giving,"], ["traced", " on-chain."]],
  tl: [["Pagbibigay", " ng komunidad,"], ["nasusubaybayan", " on-chain."]],
  id: [["Donasi", " komunitas,"], ["terlacak", " on-chain."]],
  vi: [["Quyên góp", " cộng đồng,"], ["minh bạch", " on-chain."]],
};
