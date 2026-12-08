import type { Locale } from "./config";

/** The app shell, v4.2: the offline screen (source `Offline17`), the update strip and the update check (source
 *  `UpdateStrip`, `You57`). English is the key; each row is [Tagalog, Indonesian, Vietnamese], from the source's
 *  `tl.ts` and `id.ts` where it has the line. `{version}` is filled by `shellCopy`. */
export const SHELL_COPY = {
  "You're offline": ["Offline ka", "Kamu offline", "Bạn đang offline"],
  "Reconnect to use Salapi. Your money is safe on-chain.": ["Kumonekta ulit para gamitin ang Salapi. Ligtas ang pera mo on-chain.", "Sambungkan lagi internetmu untuk pakai Salapi. Uangmu tetap aman on-chain.", "Kết nối mạng lại để dùng Salapi. Tiền của bạn vẫn an toàn on-chain."],
  "Try again": ["Subukan ulit", "Coba lagi", "Thử lại"],
  "Still offline. Check your connection.": ["Offline pa rin. I-check ang connection mo.", "Masih offline. Cek koneksimu, ya.", "Vẫn đang offline. Kiểm tra kết nối mạng nhé."],
  "Update ready": ["May update na", "Update tersedia", "Đã có bản cập nhật"],
  "Update": ["I-update", "Update", "Cập nhật"],
  "Dismiss": ["Isara", "Tutup", "Đóng"],
  "Updated to version {version}": ["Na-update sa version {version}", "Sudah update ke versi {version}", "Đã cập nhật lên phiên bản {version}"],
  "Checking…": ["Tine-check…", "Memeriksa…", "Đang kiểm tra…"],
  "Version {version} · Up to date": ["Version {version} · Updated", "Versi {version} · Versi terbaru", "Phiên bản {version} · Mới nhất"],
  "Version {version} · An update is ready": ["Version {version} · May update na", "Versi {version} · Update tersedia", "Phiên bản {version} · Đã có bản cập nhật"],
  "Salapi is up to date": ["Updated na ang Salapi", "Salapi sudah versi terbaru", "Salapi đã là phiên bản mới nhất"],
  "Could not check. Try again when you are online.": ["Hindi ma-check. Subukan ulit kapag online ka na.", "Gagal mengecek. Coba lagi saat kamu online.", "Chưa kiểm tra được. Thử lại khi bạn có mạng nhé."],
  "This page doesn't exist": ["Walang ganitong page", "Halaman tidak ditemukan", "Trang này không tồn tại"],
  "Check the link, or go back to Home.": ["I-check ang link, o bumalik sa Home.", "Cek lagi link-nya, atau kembali ke Beranda.", "Hãy kiểm tra liên kết hoặc quay về Trang chủ."],
  "Go to Home": ["Pumunta sa Home", "Ke Beranda", "Về Trang chủ"],
  "Done": ["Tapos na", "Selesai", "Xong"],
  "Skip to content": ["Pumunta sa content", "Langsung ke konten", "Chuyển đến nội dung"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type ShellPhrase = keyof typeof SHELL_COPY;

export function shellCopy(locale: Locale | string | undefined, phrase: ShellPhrase, vars: Record<string, string | number> = {}): string {
  const row = SHELL_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
