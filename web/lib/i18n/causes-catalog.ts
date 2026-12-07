import type { Locale } from "./config";
import { homeCopy } from "./revamp-home.ts";

// The Causes catalog, category pages and Saved causes. Tagalog, Indonesian, Vietnamese.
// Wording follows the v4.2 prototype tables (src/i18n/tl.ts, id.ts) where they have the string.
export const CAUSES_CATALOG_COPY = {
  "View earlier Testnet campaigns": ["Tingnan ang mga naunang fundraiser sa Testnet", "Lihat galang dana Testnet sebelumnya", "Xem các mục đích Testnet trước đây"],
  "View earlier saved Testnet causes": ["Tingnan ang mga naunang naka-save na fundraiser sa Testnet", "Lihat galang dana Testnet tersimpan sebelumnya", "Xem các mục đích Testnet đã lưu trước đây"],
  "Saved causes": ["Mga naka-save na fundraiser", "Galang dana tersimpan", "Mục đích đã lưu"],
  "No saved causes": ["Wala pang naka-save na fundraiser", "Belum ada galang dana tersimpan", "Chưa có mục đích nào được lưu"],
  "Tap the bookmark on a cause to keep it here.": ["I-tap ang bookmark sa isang fundraiser para ma-save ito rito.", "Ketuk penanda di sebuah galang dana untuk menyimpannya di sini.", "Nhấn dấu trang trên một mục đích để lưu tại đây."],
  "Saved. It is in You, Saved causes": ["Na-save. Nasa Ikaw, Mga naka-save na fundraiser", "Tersimpan. Ada di Akun, Galang dana tersimpan", "Đã lưu. Xem trong Bạn, Mục đích đã lưu"],
  "Removed from saved": ["Inalis sa naka-save", "Dihapus dari tersimpan", "Đã bỏ khỏi mục đã lưu"],
  "Save {title}": ["I-save ang {title}", "Simpan {title}", "Lưu {title}"],
  "Remove {title} from saved causes": ["Alisin ang {title} sa naka-save", "Hapus {title} dari tersimpan", "Bỏ {title} khỏi mục đã lưu"],
  "Saved causes could not be updated. Try again.": ["Hindi ma-update ang mga naka-save na fundraiser. Subukan muli.", "Galang dana tersimpan tidak dapat diperbarui. Coba lagi.", "Không thể cập nhật các mục đích đã lưu. Hãy thử lại."],
  "Saved causes could not load. Try again.": ["Hindi ma-load ang mga naka-save na fundraiser. Subukan muli.", "Galang dana tersimpan tidak dapat dimuat. Coba lagi.", "Không thể tải các mục đích đã lưu. Hãy thử lại."],
  "Verify your account email to save causes.": ["I-verify ang email ng account mo para makapag-save ng fundraiser.", "Verifikasi email akunmu untuk menyimpan galang dana.", "Xác minh email tài khoản để lưu mục đích."],
  "Loading saved causes…": ["Nilo-load ang mga naka-save na fundraiser…", "Memuat galang dana tersimpan…", "Đang tải các mục đích đã lưu…"],
  "This cause is no longer listed": ["Hindi na nakalista ang fundraiser na ito", "Galang dana ini tidak lagi tercantum", "Mục đích này không còn được niêm yết"],
  "Open it to follow its proof and payout.": ["Buksan ito para sundan ang patunay at payout.", "Buka untuk mengikuti bukti dan pencairannya.", "Mở để theo dõi minh chứng và giải ngân."],
  "No results for \"{query}\"": ["Walang resulta para sa \"{query}\"", "Tidak ada hasil untuk \"{query}\"", "Không có kết quả cho \"{query}\""],
  "No {category} causes": ["Walang fundraiser sa {category}", "Tidak ada galang dana {category}", "Không có mục đích {category}"],
  "No causes match": ["Walang tumugmang fundraiser", "Tidak ada galang dana yang cocok", "Không có mục đích phù hợp"],
  "No causes yet": ["Wala pang fundraiser", "Belum ada galang dana", "Chưa có mục đích nào"],
  "Nothing in these filters matches. Try all causes.": ["Walang tumugma sa mga filter na ito. Subukan ang lahat ng fundraiser.", "Tidak ada yang cocok dengan filter ini. Coba semua galang dana.", "Không có kết quả trong các bộ lọc này. Hãy thử tất cả mục đích."],
  "Try another status or category.": ["Sumubok ng ibang status o kategorya.", "Coba status atau kategori lain.", "Thử trạng thái hoặc danh mục khác."],
  "Try another word or category.": ["Sumubok ng ibang salita o kategorya.", "Coba kata atau kategori lain.", "Thử từ khóa hoặc danh mục khác."],
  "Try another word.": ["Sumubok ng ibang salita.", "Coba kata lain.", "Thử từ khóa khác."],
  "Causes could not load": ["Hindi ma-load ang mga fundraiser", "Galang dana tidak dapat dimuat", "Không thể tải các mục đích"],
  "The Causes catalog is unavailable. Refresh and try again.": ["Hindi available ang listahan ng fundraiser. I-refresh at subukan muli.", "Katalog galang dana belum tersedia. Muat ulang dan coba lagi.", "Danh mục mục đích chưa khả dụng. Hãy làm mới và thử lại."],
  "Market estimate unavailable": ["Walang market estimate", "Estimasi pasar belum tersedia", "Chưa có ước tính thị trường"],
  "Picked causes": ["Mga piling fundraiser", "Galang dana pilihan", "Mục đích nổi bật"],
  "Go to cause": ["Pumunta sa fundraiser", "Buka galang dana", "Đến mục đích"],
  "{index} of {count}": ["{index} sa {count}", "{index} dari {count}", "{index} trên {count}"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "No donors yet": ["Wala pang donor", "Belum ada donatur", "Chưa có người ủng hộ"],
  "Last day": ["Huling araw", "Hari terakhir", "Ngày cuối"],
  "market estimate": ["tantiya sa merkado", "estimasi pasar", "ước tính thị trường"],
  // The prototype's card line (translate.ts: "raised of 1,540.00" → "terkumpul dari 1,540.00", "nalikom sa 1,540.00").
  "raised of {goal}": ["nalikom sa {goal}", "terkumpul dari {goal}", "trên {goal}"],
  // An earlier XLM cause's card once lists read in dollars and no quote is at hand: the goal alone, after "Value unavailable".
  "Goal {goal}": ["Target {goal}", "Target {goal}", "Mục tiêu {goal}"],
  "Rated {figure}": ["Rating {figure}", "Rating {figure}", "Đánh giá {figure}"],
  "Rated {figure} by {count} donor": ["Rating {figure} mula sa {count} donor", "Rating {figure} dari {count} donatur", "Đánh giá {figure} từ {count} người ủng hộ"],
  "Rated {figure} by {count} donors": ["Rating {figure} mula sa {count} donor", "Rating {figure} dari {count} donatur", "Đánh giá {figure} từ {count} người ủng hộ"],
} as const;

export type CausesCatalogPhrase = keyof typeof CAUSES_CATALOG_COPY;

/** Catalog copy first, then the shared Home/Causes table, then the English phrase. */
export function causesCopy(locale: Locale | undefined, phrase: string): string {
  const row = CAUSES_CATALOG_COPY[phrase as CausesCatalogPhrase];
  if (!row) return homeCopy(locale, phrase);
  return locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
}
