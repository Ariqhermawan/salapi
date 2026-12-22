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
  "No release notes for this update.": ["Walang release notes ang update na ito.", "Update ini tidak membawa catatan rilis.", "Bản cập nhật này không có ghi chú phát hành."],
  "Installed {version}": ["Naka-install: {version}", "Terpasang {version}", "Đã cài {version}"],
  "A new version of Salapi": ["Bagong version ng Salapi", "Versi baru Salapi", "Phiên bản mới của Salapi"],
  "Hide details": ["Itago ang detalye", "Tutup rincian", "Ẩn chi tiết"],
  "Later": ["Mamaya na", "Nanti", "Để sau"],
  "Your money stays safe on-chain.": ["Ligtas pa rin ang pera mo on-chain.", "Uangmu tetap aman on-chain.", "Tiền của bạn vẫn an toàn on-chain."],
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
  // Install Salapi (Catatu's PWA guide §3, owner request 10 Dec 2026; not in source v4.2).
  "Install Salapi": ["I-install ang Salapi", "Install Salapi", "Cài đặt Salapi"],
  "Open it from your home screen": ["Buksan mula sa home screen", "Buka dari layar utama", "Mở từ màn hình chính"],
  "Salapi is installed": ["Naka-install na ang Salapi", "Salapi sudah terpasang", "Đã cài đặt Salapi"],
  "Install from Safari": ["I-install mula sa Safari", "Install dari Safari", "Cài đặt từ Safari"],
  "Open this page in Safari first.": ["Buksan muna ang page na ito sa Safari.", "Buka halaman ini di Safari dulu.", "Mở trang này bằng Safari trước."],
  "1. Tap Share in Safari (on newer iPhones it is in the ⋯ menu)": ["1. I-tap ang Share sa Safari (nasa ⋯ menu ito sa mga bagong iPhone)", "1. Ketuk Bagikan di Safari (di iPhone baru ada di menu ⋯)", "1. Chạm Chia sẻ trong Safari (trên iPhone mới, nút này nằm trong menu ⋯)"],
  "2. Choose Add to Home Screen": ["2. Piliin ang Add to Home Screen", "2. Pilih Tambahkan ke Layar Utama", "2. Chọn Thêm vào MH chính"],
  "3. Tap Add": ["3. I-tap ang Add", "3. Ketuk Tambah", "3. Chạm Thêm"],
  "Install on this device": ["I-install sa device na ito", "Install di perangkat ini", "Cài đặt trên thiết bị này"],
  "Open the browser menu (⋮ or ⋯) and choose Install app or Add to Home screen.": ["Buksan ang menu ng browser (⋮ o ⋯) at piliin ang Install app o Add to Home screen.", "Buka menu browser (⋮ atau ⋯), lalu pilih Instal aplikasi atau Tambahkan ke layar utama.", "Mở menu trình duyệt (⋮ hoặc ⋯) rồi chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính."],
  "If Salapi is already installed, open it from your home screen.": ["Kung naka-install na ang Salapi, buksan ito mula sa home screen.", "Kalau Salapi sudah terpasang, buka dari layar utama.", "Nếu đã cài Salapi, hãy mở từ màn hình chính."],
  "Open in your browser first": ["Buksan muna sa browser", "Buka di browser dulu", "Mở bằng trình duyệt trước"],
  "This page is open inside another app. Tap ⋮ and choose Open in Chrome (or Open in Safari on iPhone), then install from there.": ["Nakabukas ang page na ito sa loob ng ibang app. I-tap ang ⋮ at piliin ang Open in Chrome (o Open in Safari sa iPhone), saka mag-install doon.", "Halaman ini terbuka di dalam aplikasi lain. Ketuk ⋮ lalu pilih Buka di Chrome (atau Buka di Safari di iPhone), lalu install dari sana.", "Trang này đang mở bên trong một ứng dụng khác. Chạm ⋮ rồi chọn Mở bằng Chrome (hoặc Mở bằng Safari trên iPhone), sau đó cài đặt từ đó."],
  // What's new (owner decision 11 Dec 2026, after Catatu's update popup; not in source v4.2). The hint names the Profile
  // tab as each language's bar does (nav.profile: Profile, Profil, Hồ sơ) and the row by its own title.
  "What's new in Salapi": ["Ano'ng bago sa Salapi", "Yang baru di Salapi", "Có gì mới trong Salapi"],
  "What's new": ["Ano'ng bago", "Yang baru", "Có gì mới"],
  "See what changed in recent updates": ["Tingnan ang mga binago sa mga bagong update", "Lihat yang berubah di update terbaru", "Xem những thay đổi trong các bản cập nhật gần đây"],
  "You can read this again in Profile > What's new.": ["Mababasa mo ulit ito sa Profile > Ano'ng bago.", "Kamu bisa membacanya lagi di Profil > Yang baru.", "Bạn có thể đọc lại trong Hồ sơ > Có gì mới."],
  // The history in Settings > What's new (Ariq, 23 Dec 2026).
  "Last 30 days": ["Huling 30 araw", "30 hari terakhir", "30 ngày qua"],
  "Loading older notes…": ["Nilo-load ang mga mas lumang update…", "Memuat catatan lama…", "Đang tải các cập nhật cũ hơn…"],
  "Could not load older notes.": ["Hindi ma-load ang mga mas lumang update.", "Catatan lama gagal dimuat.", "Chưa tải được các cập nhật cũ hơn."],
  "No updates in the last 30 days.": ["Walang update sa huling 30 araw.", "Tidak ada update dalam 30 hari terakhir.", "Không có cập nhật nào trong 30 ngày qua."],
  "Pick a date": ["Pumili ng petsa", "Pilih tanggal", "Chọn ngày"],
  "Previous month": ["Nakaraang buwan", "Bulan sebelumnya", "Tháng trước"],
  "Next month": ["Susunod na buwan", "Bulan berikutnya", "Tháng sau"],
  "Show all {n}": ["Ipakita lahat ({n})", "Tampilkan semua ({n})", "Hiện tất cả ({n})"],
  "Got it": ["Sige", "Oke, mengerti", "Đã hiểu"],
  "Close": ["Isara", "Tutup", "Đóng"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type ShellPhrase = keyof typeof SHELL_COPY;

export function shellCopy(locale: Locale | string | undefined, phrase: ShellPhrase, vars: Record<string, string | number> = {}): string {
  const row = SHELL_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
