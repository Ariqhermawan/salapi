import type { Locale } from "./config";

// Copy for the Tip flow (owner request, 5 Dec 2026: "Tip" on an organizer profile sends straight to the organizer's own
// wallet). English is the key; each row is [Tagalog, Indonesian, Vietnamese].
export const ORGANIZER_TIP_COPY = {
  // The header names no one: a long @username clipped it at 393 px (id, vi). The card under it names the organizer.
  "Tip": ["Tip", "Beri tip", "Tặng tip"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "Amount · USD": ["Halaga · USD", "Jumlah · USD", "Số tiền · USD"],
  "Amount": ["Halaga", "Jumlah", "Số tiền"],
  "Quick amounts": ["Quick amount", "Jumlah cepat", "Số tiền nhanh"],
  // A USDC tip through the tip router (owner decision, 13 Dec 2026): 98% to the organizer, 1% Vault, 1% Salapi.
  "98% goes to @{handle}’s own wallet, 1% to the Disaster Vault and 1% to Salapi. It is a thank-you to the organizer, not a donation to a cause.": ["98% ang diretso sa sariling wallet ni @{handle}, 1% sa Disaster Vault at 1% sa Salapi. Pa-thank you ito sa organizer, hindi donation sa fundraiser.", "98% masuk ke dompet pribadi @{handle}, 1% ke Disaster Vault, dan 1% ke Salapi. Ini tanda terima kasih untuk penggalang dana, bukan donasi ke galang dana.", "98% vào ví riêng của @{handle}, 1% vào Disaster Vault và 1% cho Salapi. Đây là lời cảm ơn gửi người tổ chức, không phải tiền quyên góp cho mục đích."],
  "Organizer": ["Organizer", "Penggalang dana", "Người tổ chức"],
  "Disaster Vault": ["Disaster Vault", "Disaster Vault", "Disaster Vault"],
  "Goes straight to @{handle}’s own wallet. It is a thank-you to the organizer, not a donation to a cause.": ["Diretso ito sa sariling wallet ni @{handle}. Pa-thank you ito sa organizer, hindi donation sa fundraiser.", "Langsung masuk ke dompet pribadi @{handle}. Ini tanda terima kasih untuk penggalang dana, bukan donasi ke galang dana.", "Chuyển thẳng vào ví riêng của @{handle}. Đây là lời cảm ơn gửi người tổ chức, không phải tiền quyên góp cho mục đích."],
  "Testnet XLM has no real value. The amount is sent at today’s CoinGecko quote.": ["Walang totoong value ang Testnet XLM. Ise-send ang halaga gamit ang presyo ngayon sa CoinGecko.", "Testnet XLM tidak punya nilai nyata. Jumlahnya dikirim pakai kurs CoinGecko hari ini.", "Testnet XLM không có giá trị thực. Số tiền được gửi theo tỷ giá CoinGecko hôm nay."],
  "Testnet USDC has no real value.": ["Walang totoong value ang Testnet USDC.", "Testnet USDC tidak punya nilai nyata.", "Testnet USDC không có giá trị thực."],
  "Available {amount}": ["Available {amount}", "Tersedia {amount}", "Khả dụng {amount}"],
  "Enter $1 or more.": ["Maglagay ng $1 o higit pa.", "Masukkan $1 atau lebih.", "Nhập từ $1 trở lên."],
  "More than your balance of {amount}.": ["Lampas sa balance mong {amount}.", "Melebihi saldomu sebesar {amount}.", "Vượt quá số dư {amount} của bạn."],
  "Add money": ["Mag-add money", "Tambah saldo", "Nạp tiền"],
  "Your wallet is empty": ["Walang laman ang wallet mo", "Dompetmu kosong", "Ví của bạn trống"],
  "Add money to tip.": ["Mag-add money para makapag-tip.", "Tambah saldo untuk memberi tip.", "Nạp tiền để tặng tip."],
  "Loading the CoinGecko quote…": ["Kinukuha ang presyo sa CoinGecko…", "Memuat kurs CoinGecko…", "Đang tải tỷ giá CoinGecko…"],
  "A fresh CoinGecko quote is unavailable.": ["Walang bagong presyo mula sa CoinGecko.", "Kurs CoinGecko terbaru belum tersedia.", "Không có tỷ giá CoinGecko mới."],
  "Refresh quote": ["I-refresh ang presyo", "Muat ulang kurs", "Làm mới tỷ giá"],
  "Review tip": ["I-review ang tip", "Cek tip", "Xem lại tip"],
  "From": ["Mula", "Dari", "Từ"],
  "To": ["Para kay", "Kepada", "Đến"],
  "You": ["Ikaw", "Kamu", "Bạn"],
  "Your wallet": ["Ang wallet mo", "Dompetmu", "Ví của bạn"],
  "Network fee": ["Network fee", "Biaya jaringan", "Phí mạng"],
  "Up to {fee} XLM": ["Hanggang {fee} XLM", "Maksimal {fee} XLM", "Tối đa {fee} XLM"],
  "Salapi fee": ["Fee ng Salapi", "Biaya Salapi", "Phí Salapi"],
  "Free": ["Libre", "Gratis", "Miễn phí"],
  "You send": ["Ipapadala mo", "Kamu kirim", "Bạn gửi"],
  // "Tip anonymously" starts unticked, so a tipper with a @username is shown (owner decision, 7 Dec 2026).
  "Tip anonymously": ["Mag-tip bilang anonymous", "Tip sebagai anonim", "Tặng tip ẩn danh"],
  "@{name} and your profile photo show in @{handle}’s public tips.": ["Makikita ang @{name} at profile photo mo sa public tips ni @{handle}.", "@{name} dan foto profilmu muncul di daftar tip publik @{handle}.", "@{name} và ảnh hồ sơ của bạn hiện trong danh sách tip công khai của @{handle}."],
  "Your @username is hidden in @{handle}’s public tips. Stellar transactions are public.": ["Nakatago ang @username mo sa public tips ni @{handle}. Public pa rin ang mga transaction sa Stellar.", "@username-mu disembunyikan di daftar tip publik @{handle}. Transaksi di Stellar tetap publik.", "@username của bạn được ẩn trong danh sách tip công khai của @{handle}. Giao dịch trên Stellar vẫn công khai."],
  // Honest about what Anonymous means: Salapi names nobody, but the transfer itself is public on Stellar.
  "Shown as Anonymous in Salapi. Stellar transactions are public.": ["Lalabas na Anonimo sa Salapi. Public ang mga transaction sa Stellar.", "Muncul sebagai Anonim di Salapi. Transaksi di Stellar tetap publik.", "Hiển thị là Ẩn danh trong Salapi. Giao dịch trên Stellar là công khai."],
  "Tips are unavailable right now. Try again later.": ["Hindi available ang tip ngayon. Subukan ulit mamaya.", "Tip sedang tidak tersedia. Coba lagi nanti.", "Hiện chưa thể tặng tip. Vui lòng thử lại sau."],
  "I checked my wallet history. Clear this notice": ["Na-check ko na ang wallet history ko. Alisin ang paalalang ito", "Aku sudah cek riwayat dompet. Tutup pemberitahuan ini", "Tôi đã kiểm tra lịch sử ví. Xóa thông báo này"],
  "Claim a username to show it.": ["Mag-claim ng username para maipakita ito.", "Klaim username dulu supaya bisa tampil.", "Hãy đăng ký tên người dùng để hiển thị."],
  "Checking your username…": ["Chine-check ang username mo…", "Memeriksa username-mu…", "Đang kiểm tra tên người dùng của bạn…"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "Confirm tip": ["I-confirm ang tip", "Konfirmasi tip", "Xác nhận tip"],
  "This review expires in 2 minutes. If it expires, review the tip again.": ["Mag-e-expire ang review na ito sa loob ng 2 minuto. Kapag nag-expire, i-review ulit ang tip.", "Ringkasan ini berlaku 2 menit. Kalau sudah lewat, cek ulang tip-nya.", "Màn hình xác nhận này hết hạn sau 2 phút. Nếu hết hạn, hãy xem lại tip."],
  "Sending {amount} to @{handle}": ["Sine-send ang {amount} kay @{handle}", "Mengirim {amount} ke @{handle}", "Đang gửi {amount} cho @{handle}"],
  "Keep this page open.": ["Huwag isara ang page na ito.", "Jangan tutup halaman ini dulu.", "Vui lòng không đóng trang này."],
  "Thank you. It moved on Stellar; the profile list could not be updated yet.": ["Salamat. Na-send na ito sa Stellar, pero hindi pa na-update ang listahan sa profile.", "Terima kasih. Tip sudah terkirim di Stellar, tapi daftar di profil belum bisa diperbarui.", "Cảm ơn bạn. Tiền đã chuyển trên Stellar, nhưng danh sách trên hồ sơ chưa cập nhật được."],
  // Thank you after a tip (owner pick, POV 7 board G4, 13 Dec 2026): the donation's Thank you template, worded for a tip.
  "Thank you, @{name}": ["Salamat, @{name}", "Makasih, @{name}", "Cảm ơn @{name}"],
  "Thank you": ["Salamat", "Terima kasih", "Cảm ơn bạn"],
  "Your tip helps @{handle} keep running causes and posting proof.": ["Tinutulungan ng tip mo si @{handle} na ituloy ang mga fundraiser at mag-post ng proof.", "Tip-mu membantu @{handle} terus menjalankan galang dana dan mengunggah bukti.", "Tip của bạn giúp @{handle} tiếp tục điều hành các mục đích và đăng bằng chứng."],
  "tipped {amount}": ["nag-tip ng {amount}", "memberi tip {amount}", "đã tặng tip {amount}"],
  "to @{handle} as a thank-you": ["kay @{handle} bilang pasasalamat", "ke @{handle} sebagai tanda terima kasih", "cho @{handle} để cảm ơn"],
  // An XLM tip (only while the USDC rollout is off) still goes whole; a USDC tip goes through the tip router.
  "Organizer · 100%": ["Organizer · 100%", "Penggalang · 100%", "Người tổ chức · 100%"],
  "Organizer · 98%": ["Organizer · 98%", "Penggalang · 98%", "Người tổ chức · 98%"],
  "Gets 1% of this tip": ["Tatanggap ng 1% ng tip na ito", "Mendapat 1% dari tip ini", "Nhận 1% lượt tip này"],
  "Gets {amount}": ["Tatanggap ng {amount}", "Menerima {amount}", "Nhận {amount}"],
  "View transaction on Stellar": ["Tingnan ang transaction sa Stellar", "Lihat transaksi di Stellar", "Xem giao dịch trên Stellar"],
  "Anonymous": ["Anonimo", "Anonim", "Ẩn danh"],
  "Share": ["I-share", "Bagikan", "Chia sẻ"],
  // Send's label: one naming the @username overflowed its half of the receipt bar.
  "Done": ["Tapos na", "Selesai", "Xong"],
  "This tip may already have been accepted. Check only this hash; do not tip again.": ["Baka natanggap na ang tip na ito. I-check lang ang hash na ito; huwag nang mag-tip ulit.", "Tip ini mungkin sudah diterima. Cek hash ini saja, jangan kirim tip lagi.", "Tip này có thể đã được ghi nhận. Chỉ kiểm tra mã này, đừng tặng tip lại."],
  "Check submitted tip": ["I-check ang na-send na tip", "Cek tip yang terkirim", "Kiểm tra lượt tip đã gửi"],
  "Checking the original transaction…": ["Chine-check ang original na transaction…", "Mengecek transaksi awal…", "Đang kiểm tra giao dịch gốc…"],
  "The response was lost. Do not tip again. Check your wallet history first.": ["Nawala ang response. Huwag mag-tip ulit. I-check muna ang wallet history mo.", "Respons terputus. Jangan kirim tip lagi. Cek riwayat dompetmu dulu.", "Phản hồi bị mất. Đừng tặng tip lại. Hãy kiểm tra lịch sử ví trước."],
  "Open wallet history": ["Buksan ang wallet history", "Buka riwayat dompet", "Mở lịch sử ví"],
  "You can't tip yourself.": ["Hindi mo puwedeng i-tip ang sarili mo.", "Kamu tidak bisa memberi tip ke diri sendiri.", "Bạn không thể tự tặng tip cho mình."],
  "The CoinGecko quote expired. Review the tip again.": ["Nag-expire ang presyo ng CoinGecko. I-review ulit ang tip.", "Kurs CoinGecko sudah kedaluwarsa. Cek ulang tip-nya.", "Tỷ giá CoinGecko đã hết hạn. Hãy xem lại tip."],
  "The prepared tip does not match your review. Nothing was sent.": ["Hindi tugma ang inihandang tip sa review mo. Walang naipadala.", "Tip yang disiapkan tidak sama dengan ringkasanmu. Belum ada yang terkirim.", "Tip đã chuẩn bị không khớp với thông tin bạn xem lại. Chưa có gì được gửi."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type OrganizerTipPhrase = keyof typeof ORGANIZER_TIP_COPY;
export type OrganizerTipCopy = (phrase: OrganizerTipPhrase, vars?: Record<string, string | number>) => string;

const column = (locale: Locale | undefined) => locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? Object.entries(vars).reduce((out, [key, value]) => out.replaceAll(`{${key}}`, () => String(value)), text) : text;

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
