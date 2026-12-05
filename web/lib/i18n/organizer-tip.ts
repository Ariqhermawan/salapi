import type { Locale } from "./config";

// Copy for the Tip flow (owner request, 5 Dec 2026: "Tip" on an organizer profile sends straight to the organizer's own
// wallet). English is the key; each row is [Tagalog, Indonesian, Vietnamese].
export const ORGANIZER_TIP_COPY = {
  // The header names no one: a long @username clipped it at 393 px (id, vi). The card under it names the organizer.
  "Tip": ["Tip", "Beri tip", "Tặng tip"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "Amount · USD": ["Halaga · USD", "Jumlah · USD", "Số tiền · USD"],
  "Amount": ["Halaga", "Jumlah", "Số tiền"],
  "Quick amounts": ["Mabilis na halaga", "Jumlah cepat", "Số tiền nhanh"],
  "Goes straight to @{handle}’s own wallet. It is a thank-you to the organizer, not a donation to a cause.": ["Diretso ito sa sariling wallet ni @{handle}. Pasasalamat ito sa organizer, hindi donasyon sa isang fundraiser.", "Langsung masuk ke dompet pribadi @{handle}. Ini ucapan terima kasih untuk penggalang, bukan donasi ke galang dana.", "Đi thẳng vào ví riêng của @{handle}. Đây là lời cảm ơn người tổ chức, không phải quyên góp cho mục đích."],
  "Testnet XLM has no real value. The amount is sent at today’s CoinGecko quote.": ["Walang tunay na halaga ang Testnet XLM. Ipapadala ang halaga sa presyo ngayon ng CoinGecko.", "Testnet XLM tidak bernilai nyata. Jumlahnya dikirim dengan kurs CoinGecko hari ini.", "Testnet XLM không có giá trị thực. Số tiền được gửi theo tỷ giá CoinGecko hôm nay."],
  "Testnet USDC has no real value. The Stellar network fee is paid in XLM.": ["Walang tunay na halaga ang Testnet USDC. Binabayaran sa XLM ang network fee ng Stellar.", "Testnet USDC tidak bernilai nyata. Biaya jaringan Stellar dibayar dengan XLM.", "Testnet USDC không có giá trị thực. Phí mạng Stellar được trả bằng XLM."],
  "Available {amount}": ["Available {amount}", "Tersedia {amount}", "Khả dụng {amount}"],
  "Enter $1 or more.": ["Maglagay ng $1 o higit pa.", "Masukkan $1 atau lebih.", "Nhập từ $1 trở lên."],
  "More than your balance of {amount}.": ["Higit sa balanse mong {amount}.", "Melebihi saldomu sebesar {amount}.", "Vượt quá số dư {amount} của bạn."],
  "Add money": ["Magdagdag ng pera", "Tambah saldo", "Nạp tiền"],
  "Your wallet is empty": ["Walang laman ang wallet mo", "Wallet kamu kosong", "Ví của bạn trống"],
  "Add money to tip.": ["Magdagdag ng pera para makapag-tip.", "Tambah saldo untuk memberi tip.", "Nạp tiền để tặng tip."],
  "Loading the CoinGecko quote…": ["Nilo-load ang presyo mula sa CoinGecko…", "Memuat kurs CoinGecko…", "Đang tải tỷ giá CoinGecko…"],
  "A fresh CoinGecko quote is unavailable.": ["Walang bagong presyo mula sa CoinGecko.", "Kurs CoinGecko terbaru tidak tersedia.", "Không có tỷ giá CoinGecko mới."],
  "Refresh quote": ["I-refresh ang presyo", "Muat ulang kurs", "Làm mới tỷ giá"],
  "Review tip": ["Suriin ang tip", "Tinjau tip", "Xem lại tiền tip"],
  "From": ["Mula", "Dari", "Từ"],
  "To": ["Para kay", "Kepada", "Đến"],
  "You": ["Ikaw", "Kamu", "Bạn"],
  "Your wallet": ["Ang wallet mo", "Dompetmu", "Ví của bạn"],
  "Network fee": ["Network fee", "Biaya jaringan", "Phí mạng"],
  "Up to {fee} XLM": ["Hanggang {fee} XLM", "Maksimal {fee} XLM", "Tối đa {fee} XLM"],
  "Salapi fee": ["Fee ng Salapi", "Biaya Salapi", "Phí Salapi"],
  "Free": ["Libre", "Gratis", "Miễn phí"],
  "You send": ["Ipapadala mo", "Kamu kirim", "Bạn gửi"],
  "Show @{name} on this tip": ["Ipakita ang @{name} sa tip na ito", "Tampilkan @{name} di tip ini", "Hiện @{name} trên lượt tip này"],
  "Show my @username on this tip": ["Ipakita ang @username ko sa tip na ito", "Tampilkan @username-ku di tip ini", "Hiện @username của tôi trên lượt tip này"],
  "On: your @username and profile photo show in @{handle}’s public tips.": ["Kapag naka-on: makikita ang @username at larawan ng profile mo sa mga pampublikong tip ni @{handle}.", "Jika dicentang: @username dan foto profilmu tampil di daftar tip publik @{handle}.", "Khi bật: @username và ảnh hồ sơ của bạn hiện trong danh sách tip công khai của @{handle}."],
  // Honest about what Anonymous means: Salapi names nobody, but the transfer itself is public on Stellar.
  "Shown as Anonymous in Salapi. Stellar transactions are public.": ["Ipinapakita bilang Anonimo sa Salapi. Pampubliko ang mga transaksyon sa Stellar.", "Ditampilkan sebagai Anonim di Salapi. Transaksi Stellar bersifat publik.", "Hiển thị là Ẩn danh trong Salapi. Giao dịch trên Stellar là công khai."],
  "Tips are unavailable right now. Try again later.": ["Hindi available ang mga tip ngayon. Subukan muli mamaya.", "Tip sedang tidak tersedia. Coba lagi nanti.", "Hiện chưa thể tặng tip. Hãy thử lại sau."],
  "I checked my wallet history. Clear this notice": ["Nasuri ko na ang history ng wallet ko. Alisin ang paalalang ito", "Saya sudah memeriksa riwayat dompet. Hapus pemberitahuan ini", "Tôi đã kiểm tra lịch sử ví. Xóa thông báo này"],
  "Claim a username to show it.": ["Kumuha ng username para maipakita ito.", "Klaim username untuk menampilkannya.", "Hãy nhận tên người dùng để hiển thị."],
  "Checking your username…": ["Sinusuri ang username mo…", "Memeriksa username-mu…", "Đang kiểm tra tên người dùng của bạn…"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "Confirm tip": ["Kumpirmahin ang tip", "Konfirmasi tip", "Xác nhận tiền tip"],
  "This review expires in 2 minutes. If it expires, review the tip again.": ["Mag-e-expire ang review na ito sa loob ng 2 minuto. Kung mag-expire, suriin muli ang tip.", "Tinjauan ini berakhir dalam 2 menit. Jika berakhir, tinjau tip lagi.", "Bản xem lại này hết hạn sau 2 phút. Nếu hết hạn, hãy xem lại tiền tip."],
  "Sending {amount} to @{handle}": ["Ipinapadala ang {amount} kay @{handle}", "Mengirim {amount} ke @{handle}", "Đang gửi {amount} cho @{handle}"],
  "Keep this page open.": ["Huwag isara ang page na ito.", "Biarkan halaman ini tetap terbuka.", "Giữ trang này mở."],
  "You tipped @{handle}": ["Nag-tip ka kay @{handle}", "Kamu memberi tip ke @{handle}", "Bạn đã tặng tip cho @{handle}"],
  "You tipped @{handle} {amount}": ["Nag-tip ka kay @{handle} ng {amount}", "Kamu memberi tip {amount} ke @{handle}", "Bạn đã tặng @{handle} {amount} tiền tip"],
  "Thank you. It is on @{handle}’s profile now.": ["Salamat. Nasa profile na ito ni @{handle}.", "Terima kasih. Tip ini sudah tampil di profil @{handle}.", "Cảm ơn bạn. Lượt tip đã hiện trên hồ sơ của @{handle}."],
  "Thank you. It moved on Stellar; the profile list could not be updated yet.": ["Salamat. Naipadala ito sa Stellar; hindi pa ma-update ang listahan sa profile.", "Terima kasih. Tip sudah terkirim di Stellar; daftar di profil belum dapat diperbarui.", "Cảm ơn bạn. Tiền đã chuyển trên Stellar; danh sách trên hồ sơ chưa cập nhật được."],
  "Tip receipt details": ["Detalye ng resibo ng tip", "Detail bukti tip", "Chi tiết biên lai tiền tip"],
  "Date": ["Petsa", "Tanggal", "Ngày"],
  "Shown as": ["Ipinakita bilang", "Ditampilkan sebagai", "Hiển thị là"],
  "Anonymous": ["Anonimo", "Anonim", "Ẩn danh"],
  "Receipt ID": ["Receipt ID", "ID bukti", "Mã biên lai"],
  "View on Stellar": ["Tingnan sa Stellar", "Lihat di Stellar", "Xem trên Stellar"],
  "Share": ["Ibahagi", "Bagikan", "Chia sẻ"],
  // Send's label: one naming the @username overflowed its half of the receipt bar.
  "Done": ["Tapos na", "Selesai", "Xong"],
  "This tip may already have been accepted. Check only this hash; do not tip again.": ["Maaaring natanggap na ang tip na ito. Suriin lang ang hash na ito; huwag mag-tip ulit.", "Tip ini mungkin sudah diterima. Periksa hash ini saja; jangan memberi tip lagi.", "Lượt tip này có thể đã được chấp nhận. Chỉ kiểm tra mã này; đừng tặng tip lại."],
  "Check submitted tip": ["Suriin ang naisumiteng tip", "Periksa tip terkirim", "Kiểm tra lượt tip đã gửi"],
  "Checking the original transaction…": ["Sinusuri ang orihinal na transaksyon…", "Memeriksa transaksi asli…", "Đang kiểm tra giao dịch gốc…"],
  "The response was lost. Do not tip again. Check your wallet history first.": ["Nawala ang sagot. Huwag mag-tip ulit. Suriin muna ang history ng wallet mo.", "Respons hilang. Jangan memberi tip lagi. Periksa riwayat dompetmu dulu.", "Phản hồi bị mất. Đừng tặng tip lại. Hãy kiểm tra lịch sử ví trước."],
  "Open wallet history": ["Buksan ang history ng wallet", "Buka riwayat dompet", "Mở lịch sử ví"],
  "You can't tip yourself.": ["Hindi mo puwedeng i-tip ang sarili mo.", "Kamu tidak bisa memberi tip ke diri sendiri.", "Bạn không thể tự tặng tip cho mình."],
  "The CoinGecko quote expired. Review the tip again.": ["Nag-expire ang presyo ng CoinGecko. Suriin muli ang tip.", "Kurs CoinGecko kedaluwarsa. Tinjau tip lagi.", "Tỷ giá CoinGecko đã hết hạn. Hãy xem lại tiền tip."],
  "The prepared tip does not match your review. Nothing was sent.": ["Hindi tugma ang inihandang tip sa review mo. Walang naipadala.", "Tip yang disiapkan tidak sesuai tinjauanmu. Tidak ada yang terkirim.", "Lượt tip đã chuẩn bị không khớp với bản xem lại. Chưa gửi gì."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type OrganizerTipPhrase = keyof typeof ORGANIZER_TIP_COPY;
export type OrganizerTipCopy = (phrase: OrganizerTipPhrase, vars?: Record<string, string | number>) => string;

const column = (locale: Locale | undefined) => locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? Object.entries(vars).reduce((out, [key, value]) => out.replaceAll(`{${key}}`, String(value)), text) : text;

export function organizerTipCopy(locale: Locale | undefined): OrganizerTipCopy {
  const index = column(locale);
  return (phrase, vars) => fill(index === -1 ? phrase : ORGANIZER_TIP_COPY[phrase][index], vars);
}

/** "just now", "5 min ago", "yesterday", "3 days ago", or the date: a tip's age in the reader's language. */
export function tipRelativeDate(iso: string, locale: Locale | undefined, now = Date.now()): string {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const intl = locale === "tl" ? "fil" : locale ?? "en";
  const seconds = Math.round((at - now) / 1000);
  const relative = new Intl.RelativeTimeFormat(intl, { numeric: "auto" });
  const abs = Math.abs(seconds);
  if (abs < 60) return relative.format(0, "second");
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
  if (abs < 30 * 86_400) return relative.format(Math.round(seconds / 86_400), "day");
  return new Intl.DateTimeFormat(intl, { dateStyle: "medium" }).format(at);
}
