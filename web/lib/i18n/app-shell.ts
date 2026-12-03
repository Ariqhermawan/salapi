import type { Locale } from "./config";

/** The app shell, v4.2: the offline screen (source `Offline17`), the update strip and the update check (source
 *  `UpdateStrip`, `You57`). English is the key; each row is [Tagalog, Indonesian, Vietnamese], from the source's
 *  `tl.ts` and `id.ts` where it has the line. `{version}` is filled by `shellCopy`. */
export const SHELL_COPY = {
  "You're offline": ["Offline ka", "Kamu offline", "Bạn đang ngoại tuyến"],
  "Reconnect to use Salapi. Your money is safe on-chain.": ["Kumonekta ulit para gamitin ang Salapi. Ligtas ang pera mo on-chain.", "Sambungkan lagi untuk pakai Salapi. Uang kamu aman di on-chain.", "Kết nối lại để dùng Salapi. Tiền của bạn an toàn trên chuỗi."],
  "Try again": ["Subukan ulit", "Coba lagi", "Thử lại"],
  "Still offline. Check your connection.": ["Offline pa rin. Suriin ang koneksyon mo.", "Masih offline. Periksa koneksimu.", "Vẫn ngoại tuyến. Hãy kiểm tra kết nối."],
  "Update ready": ["May update na", "Pembaruan siap", "Đã có bản cập nhật"],
  "Update": ["I-update", "Perbarui", "Cập nhật"],
  "Dismiss": ["Isara", "Tutup", "Đóng"],
  "Updated to version {version}": ["Na-update sa bersyon {version}", "Diperbarui ke versi {version}", "Đã cập nhật lên phiên bản {version}"],
  "Checking…": ["Tine-check…", "Memeriksa…", "Đang kiểm tra…"],
  "Version {version} · Up to date": ["Bersyon {version} · Updated", "Versi {version} · Versi terbaru", "Phiên bản {version} · Đã cập nhật"],
  "Version {version} · An update is ready": ["Bersyon {version} · May update na", "Versi {version} · Pembaruan siap", "Phiên bản {version} · Đã có bản cập nhật"],
  "Salapi is up to date": ["Updated na ang Salapi", "Salapi sudah versi terbaru", "Salapi đã là phiên bản mới nhất"],
  "Could not check. Try again when you are online.": ["Hindi ma-check. Subukan ulit kapag online ka na.", "Tidak bisa memeriksa. Coba lagi saat kamu online.", "Không thể kiểm tra. Hãy thử lại khi bạn trực tuyến."],
  "This page doesn't exist": ["Walang ganitong page", "Halaman ini tidak ada", "Trang này không tồn tại"],
  "Check the link, or go back to Home.": ["Tingnan ang link, o bumalik sa Home.", "Periksa tautannya, atau kembali ke Beranda.", "Hãy kiểm tra liên kết hoặc quay về Trang chủ."],
  "Go to Home": ["Pumunta sa Home", "Ke Beranda", "Về Trang chủ"],
  "Done": ["Tapos na", "Selesai", "Xong"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type ShellPhrase = keyof typeof SHELL_COPY;

export function shellCopy(locale: Locale | string | undefined, phrase: ShellPhrase, vars: Record<string, string | number> = {}): string {
  const row = SHELL_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
