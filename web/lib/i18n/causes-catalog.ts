import type { Locale } from "./config";
import { homeCopy } from "./revamp-home.ts";

// The Causes catalog, category pages and Saved causes. Tagalog, Indonesian, Vietnamese.
// Wording follows the v4.2 prototype tables (src/i18n/tl.ts, id.ts) where they have the string.
export const CAUSES_CATALOG_COPY = {
  "View earlier Testnet campaigns": ["Tingnan ang mga lumang Testnet fundraiser", "Lihat galang dana Testnet sebelumnya", "Xem các mục đích Testnet cũ"],
  "View earlier saved Testnet causes": ["Tingnan ang mga lumang Testnet fundraiser na na-save mo", "Lihat galang dana Testnet lama yang kamu simpan", "Xem các mục đích Testnet cũ đã lưu"],
  "Saved causes": ["Naka-save na fundraiser", "Galang dana tersimpan", "Mục đích đã lưu"],
  "No saved causes": ["Wala pang naka-save na fundraiser", "Belum ada galang dana tersimpan", "Chưa có mục đích nào được lưu"],
  "Tap the bookmark on a cause to keep it here.": ["I-tap ang bookmark sa fundraiser para ma-save ito rito.", "Ketuk ikon simpan di galang dana supaya muncul di sini.", "Nhấn biểu tượng lưu trên một mục đích để xem lại tại đây."],
  "Saved. It is in Profile, Saved causes": ["Na-save! Makikita ito sa Profile › Naka-save na fundraiser", "Tersimpan! Cek di Profil › Galang dana tersimpan", "Đã lưu! Xem trong Hồ sơ › Mục đích đã lưu"],
  "Removed from saved": ["Inalis na sa naka-save", "Dihapus dari daftar simpanan", "Đã bỏ lưu"],
  "Save {title}": ["I-save ang {title}", "Simpan {title}", "Lưu {title}"],
  "Remove {title} from saved causes": ["Alisin ang {title} sa naka-save", "Hapus {title} dari daftar simpanan", "Bỏ lưu {title}"],
  "Saved causes could not be updated. Try again.": ["Hindi ma-update ang mga naka-save na fundraiser. Subukan ulit.", "Galang dana tersimpan gagal diperbarui. Coba lagi, ya.", "Chưa cập nhật được mục đích đã lưu. Vui lòng thử lại."],
  "Saved causes could not load. Try again.": ["Hindi ma-load ang mga naka-save na fundraiser. Subukan ulit.", "Galang dana tersimpan gagal dimuat. Coba lagi, ya.", "Chưa tải được mục đích đã lưu. Vui lòng thử lại."],
  "Verify your account email to save causes.": ["I-verify ang email ng account mo para makapag-save ng fundraiser.", "Verifikasi email akunmu dulu untuk menyimpan galang dana.", "Hãy xác minh email tài khoản để lưu mục đích."],
  "Loading saved causes…": ["Nilo-load ang mga naka-save na fundraiser…", "Memuat galang dana tersimpan…", "Đang tải các mục đích đã lưu…"],
  "This cause is no longer listed": ["Hindi na nakalista ang fundraiser na ito", "Galang dana ini sudah tidak tampil di katalog", "Mục đích này không còn hiển thị"],
  "Open it to follow its proof and payout.": ["Buksan ito para i-follow ang proof at payout.", "Buka untuk memantau bukti dan pencairannya.", "Mở để theo dõi bằng chứng và giải ngân."],
  "No results for \"{query}\"": ["Walang resulta para sa \"{query}\"", "Tidak ada hasil untuk \"{query}\"", "Không có kết quả cho \"{query}\""],
  "No {category} causes": ["Walang fundraiser sa {category}", "Tidak ada galang dana {category}", "Không có mục đích {category}"],
  "No causes match": ["Walang tugmang fundraiser", "Tidak ada galang dana yang cocok", "Không có mục đích phù hợp"],
  "No causes yet": ["Wala pang fundraiser", "Belum ada galang dana", "Chưa có mục đích nào"],
  "Nothing in these filters matches. Try all causes.": ["Walang tugma sa mga filter na ito. Tingnan ang lahat ng fundraiser.", "Tidak ada yang cocok dengan filter ini. Coba lihat semua galang dana.", "Không có kết quả phù hợp với bộ lọc. Hãy xem tất cả mục đích."],
  "Try another status or category.": ["Subukan ang ibang status o category.", "Coba status atau kategori lain.", "Thử trạng thái hoặc danh mục khác."],
  "Try another word or category.": ["Subukan ang ibang keyword o category.", "Coba kata atau kategori lain.", "Thử từ khóa hoặc danh mục khác."],
  "Causes could not load": ["Hindi ma-load ang mga fundraiser", "Galang dana tidak dapat dimuat", "Không thể tải các mục đích"],
  "The Causes catalog is unavailable. Refresh and try again.": ["Hindi available ang listahan ng fundraiser. I-refresh at subukan ulit.", "Katalog galang dana belum bisa dibuka. Muat ulang dan coba lagi.", "Chưa mở được danh sách mục đích. Hãy tải lại và thử lại."],
  "Market estimate unavailable": ["Walang market estimate", "Estimasi pasar belum tersedia", "Chưa có ước tính thị trường"],
  "Picked causes": ["Mga piniling fundraiser", "Galang dana pilihan", "Mục đích chọn lọc"],
  "Go to cause": ["Buksan ang fundraiser", "Buka galang dana", "Đến mục đích"],
  "{index} of {count}": ["{index} sa {count}", "{index} dari {count}", "{index} trên {count}"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "No donors yet": ["Wala pang donor", "Belum ada donatur", "Chưa có người quyên góp"],
  "Last day": ["Huling araw", "Hari terakhir", "Ngày cuối"],
  "market estimate": ["tantiya sa merkado", "estimasi pasar", "ước tính thị trường"],
  // The card line is 140px wide on a phone: id uses its short form, as Home does (revamp-home.ts); the prototype's
  // "terkumpul dari 1,450.00" was cut there.
  // vi writes the goal after a slash, as the cause page does: "trên $1,500" also reads "over $1,500".
  "raised of {goal}": ["nalikom sa {goal}", "dari {goal}", "/ {goal}"],
  "of {goal}": ["sa {goal}", "dari {goal}", "/ {goal}"],
  // A full bar on a cause that still takes gifts (lib/cause-deployment.ts causeGoalMetStillOpen): in place of the goal.
  "Goal met, still open": ["Abot na ang goal, bukas pa", "Target tercapai, masih buka", "Đủ mục tiêu, vẫn nhận"],
  // An earlier XLM cause's card once lists read in dollars and no quote is at hand: the goal alone, after "Value unavailable".
  "Goal {goal}": ["Target {goal}", "Target {goal}", "Mục tiêu {goal}"],
  // For you on Causes (owner decision 14 Dec 2026): the tab, and why each card is there.
  "For you": ["Para sa'yo", "Untukmu", "Dành cho bạn"],
  "Because you helped {title}": ["Dahil tinulungan mo ang {title}", "Karena kamu bantu {title}", "Vì bạn đã giúp {title}"],
  "You follow {name}": ["Fina-follow mo si {name}", "Kamu mengikuti {name}", "Bạn đang theo dõi {name}"],
  "Popular this week": ["Patok ngayong linggo", "Lagi ramai minggu ini", "Được quan tâm tuần này"],
  "Few have helped yet": ["Kaunti pa lang ang tumulong", "Belum banyak yang bantu", "Chưa nhiều người giúp"],
  "Rated {figure}": ["Rating {figure}", "Rating {figure}", "Đánh giá {figure}"],
  "Rated {figure} by {count} donor": ["Rating {figure} mula sa {count} donor", "Rating {figure} dari {count} donatur", "Đánh giá {figure} từ {count} người quyên góp"],
  "Rated {figure} by {count} donors": ["Rating {figure} mula sa {count} donor", "Rating {figure} dari {count} donatur", "Đánh giá {figure} từ {count} người quyên góp"],
} as const;

export type CausesCatalogPhrase = keyof typeof CAUSES_CATALOG_COPY;

/** Catalog copy first, then the shared Home/Causes table, then the English phrase. */
export function causesCopy(locale: Locale | undefined, phrase: string): string {
  const row = CAUSES_CATALOG_COPY[phrase as CausesCatalogPhrase];
  if (!row) return homeCopy(locale, phrase);
  return locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
}
