import type { Locale } from "./config";

/** The web version on a computer (components/web): English is the key; each row is [Tagalog, Indonesian, Vietnamese].
 *  `{n}`, `{name}` and `{amount}` are filled by `webCopy`. Words already in another dictionary are read from there. */
export const WEB_COPY = {
  "This week on Salapi": ["Ngayong linggo sa Salapi", "Minggu ini di Salapi", "Tuần này trên Salapi"],
  "More causes": ["Iba pang fundraiser", "Galang dana lainnya", "Các mục đích khác"],
  "Need help for something near you?": ["May kailangan ba ng tulong malapit sa iyo?", "Ada yang perlu dibantu di sekitarmu?", "Có việc gần bạn cần giúp đỡ?"],
  "A photo and your story are enough to begin.": ["Sapat na ang isang litrato at ang kuwento mo para magsimula.", "Satu foto dan ceritamu sudah cukup untuk mulai.", "Một bức ảnh và câu chuyện của bạn là đủ để bắt đầu."],
  "Read story": ["Basahin ang kuwento", "Baca cerita", "Đọc câu chuyện"],
  "Read full story": ["Basahin ang buong kuwento", "Baca cerita lengkap", "Đọc toàn bộ câu chuyện"],
  "Quick donate": ["Mabilis na donasyon", "Donasi cepat", "Quyên góp nhanh"],
  "Quick donate: {name}": ["Mabilis na donasyon: {name}", "Donasi cepat: {name}", "Quyên góp nhanh: {name}"],
  "Steps": ["Mga hakbang", "Langkah", "Các bước"],
  "Amount": ["Halaga", "Jumlah", "Số tiền"],
  "Donate": ["Mag-donate", "Donasi", "Quyên góp"],
  "Review": ["Suriin", "Cek", "Xem lại"],
  "Done": ["Tapos", "Selesai", "Xong"],
  "Organizer": ["Organizer", "Penggalang", "Người gây quỹ"],
  "No ratings yet": ["Wala pang rating", "Belum ada rating", "Chưa có đánh giá"],
  "View profile": ["Tingnan ang profile", "Lihat profil", "Xem hồ sơ"],
  "Loading donation…": ["Nilo-load ang donasyon…", "Memuat donasi…", "Đang tải quyên góp…"],
  "Loading contribution…": ["Nilo-load ang ambag…", "Memuat kontribusi…", "Đang tải đóng góp…"],
  "Sign in to donate": ["Mag-sign in para mag-donate", "Masuk untuk berdonasi", "Đăng nhập để quyên góp"],
  "Donate to {name}": ["Mag-donate sa {name}", "Donasi ke {name}", "Quyên góp cho {name}"],
  "{n}% of goal": ["{n}% ng target", "{n}% dari target", "{n}% mục tiêu"],
  "{n} days left": ["{n} araw na lang", "{n} hari lagi", "Còn {n} ngày"],
  "Ends today": ["Matatapos ngayon", "Berakhir hari ini", "Kết thúc hôm nay"],
  "{n} cause": ["{n} cause", "{n} galang dana", "{n} chiến dịch"],
  "{n} causes": ["{n} cause", "{n} galang dana", "{n} chiến dịch"],
  "Details": ["Mga detalye", "Detail", "Chi tiết"],
  "Your share card": ["Ang iyong share card", "Kartu bagikanmu", "Thẻ chia sẻ của bạn"],
  "Your share card · updates as you type": ["Ang iyong share card · nag-a-update habang nagta-type ka", "Kartu bagikanmu · berubah saat kamu mengetik", "Thẻ chia sẻ của bạn · cập nhật khi bạn nhập"],
  "Your share card · ready when it arrives": ["Ang iyong share card · handa pagdating ng pera", "Kartu bagikanmu · siap begitu uangnya sampai", "Thẻ chia sẻ của bạn · sẵn sàng khi tiền đến nơi"],
  "Sending": ["Ipinapadala", "Mengirim", "Đang gửi"],
  "In progress": ["Isinasagawa", "Diproses", "Đang xử lý"],
  "Your order": ["Ang order mo", "Pesananmu", "Đơn của bạn"],
  "Your order · updates as you type": ["Ang order mo · nag-a-update habang nagta-type ka", "Pesananmu · berubah saat kamu mengetik", "Đơn của bạn · cập nhật khi bạn nhập"],
  "Loading…": ["Nilo-load…", "Memuat…", "Đang tải…"],
  "Money in": ["Pumasok", "Uang masuk", "Tiền vào"],
  "Money out": ["Lumabas", "Uang keluar", "Tiền ra"],
  "Where money out went": ["Saan napunta ang lumabas", "Ke mana uang keluar", "Tiền ra đã đi đâu"],
  "Balance": ["Balanse", "Saldo", "Số dư"],
  "Tips": ["Mga tip", "Tip", "Tiền tip"],
  "Other": ["Iba pa", "Lainnya", "Khác"],
  "History": ["Kasaysayan", "Riwayat", "Lịch sử"],
  "Time": ["Oras", "Waktu", "Giờ"],
  "Kind": ["Uri", "Tipe", "Loại"],
  "To or from": ["Para kanino o mula kanino", "Ke atau dari", "Đến hoặc từ"],
  "1 transfer": ["1 transfer", "1 transaksi", "1 giao dịch"],
  "{n} transfers": ["{n} transfer", "{n} transaksi", "{n} giao dịch"],
  "Totals count USDC only.": ["USDC lang ang binibilang sa mga total.", "Total hanya menghitung USDC.", "Tổng chỉ tính USDC."],
  "{n} earlier XLM transfers this month show their value at the time and are not in these totals.": [
    "Ang {n} naunang XLM transfer ngayong buwan ay may halaga noong panahong iyon at wala sa mga total na ito.",
    "{n} transaksi XLM sebelumnya bulan ini menampilkan nilainya saat itu dan tidak masuk total ini.",
    "{n} giao dịch XLM trước đó trong tháng này hiển thị giá trị tại thời điểm đó và không nằm trong các tổng này.",
  ],
  "Totals cover this month's latest {n} transfers.": [
    "Saklaw ng kabuuan ang pinakabagong {n} na transfer ngayong buwan.",
    "Total mencakup {n} transfer terbaru bulan ini.",
    "Tổng chỉ tính {n} giao dịch chuyển gần nhất trong tháng này.",
  ],
  "Totals cover the transfers loaded so far. Load earlier transfers for the whole month.": [
    "Sakop ng mga total ang mga transfer na na-load pa lang. Mag-load ng mas naunang transfer para sa buong buwan.",
    "Total mencakup transaksi yang sudah dimuat. Muat transaksi sebelumnya untuk sebulan penuh.",
    "Các tổng chỉ gồm giao dịch đã tải. Tải các giao dịch trước đó để xem cả tháng.",
  ],
  "Values at the time from": ["Halaga noong panahong iyon mula sa", "Nilai saat itu dari", "Giá trị tại thời điểm đó từ"],
  "Previous cause": ["Naunang fundraiser", "Galang dana sebelumnya", "Mục đích trước"],
  "Next cause": ["Susunod na fundraiser", "Galang dana berikutnya", "Mục đích tiếp theo"],
  // Two of the three tabs of the web Activity's 300 px panel, like the headings Time and Kind above: longer words are cut there (e2e/web-activity-title-fit.spec.ts).
  "Your gifts": ["Regalo mo", "Donasimu", "Quà tặng"],
  "Proof & news": ["Patunay at balita", "Bukti & kabar", "Bằng chứng & tin"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type WebPhrase = keyof typeof WEB_COPY;

export function webCopy(locale: Locale | undefined, phrase: WebPhrase, vars: Record<string, string | number> = {}): string {
  const row = WEB_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
