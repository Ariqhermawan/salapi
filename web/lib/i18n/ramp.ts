import type { RampCurrency, RampKind, RampProblem } from "@/lib/ramp";
import type { Locale } from "./config";

/** The partner's name as it is shown. A name, so it is the same in every language. */
export const RAMP_PARTNER = "Stellar test anchor";

// Add money and Withdraw with local money (lib/ramp.ts). The English key is the English output; each row is [Tagalog,
// Indonesian, Vietnamese]. Everything here says what it is: a simulation whose only real part is USDC on Stellar Testnet.
export const RAMP_COPY = {
  // Currencies
  "Indonesian rupiah": ["Rupiah ng Indonesia", "Rupiah Indonesia", "Rupiah Indonesia"],
  "Philippine peso": ["Piso ng Pilipinas", "Peso Filipina", "Peso Philippines"],
  "Vietnamese dong": ["Dong ng Vietnam", "Dong Vietnam", "Đồng Việt Nam"],
  "US dollar": ["US dollar", "Dolar AS", "Đô la Mỹ"],
  "Euro": ["Euro", "Euro", "Euro"],
  "Singapore dollar": ["Singapore dollar", "Dolar Singapura", "Đô la Singapore"],
  "Currency": ["Currency", "Mata uang", "Loại tiền"],
  "Change": ["Palitan", "Ganti", "Đổi"],
  // Ways to pay and to be paid
  "Bank transfer": ["Bank transfer", "Transfer bank", "Chuyển khoản"],
  "Card": ["Card", "Kartu", "Thẻ"],
  "SEPA transfer": ["SEPA transfer", "Transfer SEPA", "Chuyển khoản SEPA"],
  "Bank account": ["Bank account", "Rekening bank", "Tài khoản ngân hàng"],
  "E-wallet": ["E-wallet", "E-wallet", "Ví điện tử"],
  "SEPA account": ["SEPA account", "Rekening SEPA", "Tài khoản SEPA"],
  "Sample account •••• 0000": ["Sample account •••• 0000", "Rekening contoh •••• 0000", "Tài khoản mẫu •••• 0000"],

  // The lists
  "Add money": ["Mag-top up", "Isi saldo", "Nạp tiền"],
  "Withdraw": ["Mag-withdraw", "Tarik dana", "Rút tiền"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "Which currency will you pay with?": ["Anong currency ang ipambabayad mo?", "Mau bayar pakai mata uang apa?", "Bạn muốn trả bằng loại tiền nào?"],
  "Which currency do you want to get?": ["Anong currency ang gusto mo?", "Mau terima mata uang apa?", "Bạn muốn nhận loại tiền nào?"],
  "From another wallet or the Testnet faucet": ["Mula sa ibang wallet o sa Testnet faucet", "Dari wallet lain atau faucet Testnet", "Từ ví khác hoặc faucet Testnet"],
  "To another Stellar wallet": ["Sa ibang Stellar wallet", "Ke wallet Stellar lain", "Đến ví Stellar khác"],
  "Testnet simulation. No bank or e-wallet is charged. Only the Testnet USDC really moves.": [
    "Testnet simulation lang ito. Walang bank o e-wallet na sisingilin. Testnet USDC lang ang talagang gagalaw.",
    "Ini simulasi Testnet. Tidak ada bank atau e-wallet yang ditagih. Yang benar-benar berpindah hanya USDC Testnet.",
    "Đây là mô phỏng trên Testnet. Không ngân hàng hay ví điện tử nào bị trừ tiền. Chỉ USDC Testnet thật sự được chuyển."],
  "Testnet simulation. No bank or e-wallet is paid. Only the Testnet USDC really moves.": [
    "Testnet simulation lang ito. Walang bank o e-wallet na babayaran. Testnet USDC lang ang talagang gagalaw.",
    "Ini simulasi Testnet. Tidak ada uang yang masuk ke bank atau e-wallet. Yang benar-benar berpindah hanya USDC Testnet.",
    "Đây là mô phỏng trên Testnet. Không có tiền vào ngân hàng hay ví điện tử. Chỉ USDC Testnet thật sự được chuyển."],

  // Amount
  "Amount you pay": ["Babayaran mo", "Jumlah yang kamu bayar", "Số tiền bạn trả"],
  "Amount you withdraw": ["Iwi-withdraw mo", "Jumlah yang kamu tarik", "Số tiền bạn rút"],
  "Withdraw from {amount}": ["Mag-withdraw mula sa {amount}", "Tarik dari saldo {amount}", "Rút từ số dư {amount}"],
  "Quick amounts": ["Mabilisang amount", "Pilihan cepat", "Chọn nhanh"],
  "Max": ["Max", "Semua", "Tối đa"],
  "You get about {amount}": ["Makakakuha ka ng mga {amount}", "Kamu terima sekitar {amount}", "Bạn nhận khoảng {amount}"],
  "You need about {amount} more.": ["Kulang ka pa ng mga {amount}.", "Kamu masih kurang sekitar {amount}.", "Bạn còn thiếu khoảng {amount}."],
  "One order brings up to about {amount}.": ["Hanggang mga {amount} ang madadagdag ng isang order.", "Satu pesanan menambah paling banyak sekitar {amount}.", "Mỗi đơn nạp được tối đa khoảng {amount}."],
  "The least is $1.": ["$1 ang pinakamababa.", "Paling sedikit $1.", "Ít nhất là $1."],
  "The most is {amount} at a time.": ["Hanggang {amount} lang bawat beses.", "Paling banyak {amount} sekali jalan.", "Tối đa {amount} mỗi lần."],
  "Your balance is {amount}.": ["{amount} ang balance mo.", "Saldomu {amount}.", "Số dư của bạn là {amount}."],
  "Pay with": ["Magbayad gamit ang", "Bayar lewat", "Trả bằng"],
  "Send it to": ["Ipadala sa", "Kirim ke", "Gửi đến"],
  "Continue": ["Magpatuloy", "Lanjut", "Tiếp tục"],
  "Checking your balance…": ["Tinitingnan ang balance mo…", "Lagi cek saldomu…", "Đang kiểm tra số dư…"],
  "We could not read your balance.": ["Hindi namin mabasa ang balance mo.", "Saldomu belum bisa dibaca.", "Chưa đọc được số dư của bạn."],
  "Try again": ["Subukan ulit", "Coba lagi", "Thử lại"],
  "Nothing to withdraw": ["Walang mawi-withdraw", "Belum ada yang bisa ditarik", "Chưa có gì để rút"],
  "Withdrawals start at $1. Your balance is {amount}.": ["Nagsisimula sa $1 ang withdrawal. {amount} ang balance mo.", "Tarik dana mulai dari $1. Saldomu {amount}.", "Rút tiền từ $1. Số dư của bạn là {amount}."],

  // Review
  "Check it first": ["I-check muna", "Periksa dulu", "Kiểm tra trước"],
  "You pay": ["Babayaran mo", "Kamu bayar", "Bạn trả"],
  "You withdraw": ["Iwi-withdraw mo", "Kamu tarik", "Bạn rút"],
  "You get": ["Matatanggap mo", "Kamu terima", "Bạn nhận"],
  "through {partner}": ["sa {partner}", "lewat {partner}", "qua {partner}"],
  "In US dollars": ["Sa US dollar", "Dalam dolar AS", "Tính bằng đô la Mỹ"],
  "Partner fee, about 10%": ["Partner fee, mga 10%", "Biaya mitra, sekitar 10%", "Phí đối tác, khoảng 10%"],
  "Partner fee": ["Partner fee", "Biaya mitra", "Phí đối tác"],
  "Confirm": ["Kumpirmahin", "Konfirmasi", "Xác nhận"],
  "Approve and send": ["Aprubahan at ipadala", "Setujui dan kirim", "Duyệt và gửi"],
  "{amount} USDC leaves your balance and cannot be taken back.": ["{amount} USDC ang aalis sa balance mo at hindi na mababawi.", "{amount} USDC keluar dari saldomu dan tidak bisa ditarik kembali.", "{amount} USDC sẽ rời khỏi số dư và không thể lấy lại."],

  // The order
  "Order": ["Order", "Pesanan", "Đơn"],
  "Progress": ["Progress", "Tahap", "Tiến trình"],
  "done": ["tapos na", "selesai", "xong"],
  "next": ["susunod", "berikutnya", "tiếp theo"],
  "in progress": ["ginagawa pa", "sedang berjalan", "đang thực hiện"],
  "not finished": ["hindi natapos", "tidak selesai", "không hoàn tất"],
  "Created": ["Nagawa", "Dibuat", "Đã tạo"],
  "Processed": ["Napoproseso", "Diproses", "Xử lý"],
  "Arrived": ["Dumating", "Masuk", "Đã đến"],
  "Approve": ["Aprubahan", "Setujui", "Duyệt"],
  "Sent": ["Naipadala", "Dikirim", "Đã gửi"],
  "Paid out": ["Nabayaran", "Dibayar", "Đã chi"],
  "Details": ["Detalye", "Rincian", "Chi tiết"],
  "Order number": ["Order number", "Nomor pesanan", "Mã đơn"],
  "Copy the order number": ["Kopyahin ang order number", "Salin nomor pesanan", "Sao chép mã đơn"],
  "Copied": ["Nakopya", "Disalin", "Đã sao chép"],
  "Couldn’t copy": ["Hindi makopya", "Gagal menyalin", "Không thể sao chép"],
  "Proof on Stellar": ["Patunay sa Stellar", "Bukti di Stellar", "Bằng chứng trên Stellar"],
  "Open": ["Buksan", "Buka", "Mở"],
  "Your order is being processed": ["Pinoproseso ang order mo", "Pesananmu sedang diproses", "Đơn của bạn đang được xử lý"],
  "You can close this page. The order keeps going.": ["Puwede mong isara ito. Tuloy lang ang order.", "Boleh ditutup. Pesananmu tetap jalan.", "Bạn có thể đóng trang này. Đơn vẫn tiếp tục."],
  "Asking the partner": ["Kinakausap ang partner", "Menghubungi mitra", "Đang liên hệ đối tác"],
  "This usually takes a few seconds.": ["Karaniwan ilang segundo lang ito.", "Biasanya hanya beberapa detik.", "Thường chỉ mất vài giây."],
  "The partner is sending USDC": ["Ipinapadala ng partner ang USDC", "Mitra sedang mengirim USDC", "Đối tác đang gửi USDC"],
  "It counts once Stellar shows it in your balance.": ["Bibilangin ito kapag nakita na sa Stellar.", "Dihitung masuk setelah terlihat di Stellar.", "Tiền được tính khi Stellar hiển thị trong số dư."],
  "The money is in your balance": ["Nasa balance mo na ang pera", "Saldo sudah masuk", "Tiền đã vào số dư"],
  "Ready to donate or send.": ["Handa nang i-donate o ipadala.", "Siap dipakai untuk donasi atau dikirim.", "Sẵn sàng để quyên góp hoặc gửi."],
  "See balance": ["Tingnan ang balance", "Lihat saldo", "Xem số dư"],
  "Back to Home": ["Bumalik sa Home", "Kembali ke Beranda", "Về Trang chủ"],
  "Your withdrawal is being prepared": ["Inihahanda ang withdrawal mo", "Penarikanmu sedang disiapkan", "Yêu cầu rút tiền đang được chuẩn bị"],
  "Nothing has left your balance.": ["Wala pang umaalis sa balance mo.", "Belum ada yang keluar dari saldomu.", "Chưa có gì rời khỏi số dư của bạn."],
  "Approve this withdrawal?": ["Aprubahan ang withdrawal na ito?", "Setujui penarikan ini?", "Duyệt lần rút tiền này?"],
  "Approve it within {minutes} minutes, or it ends by itself.": ["Aprubahan sa loob ng {minutes} minuto, kung hindi kusa itong matatapos.", "Setujui dalam {minutes} menit. Setelah itu berakhir sendiri.", "Duyệt trong {minutes} phút, nếu không đơn sẽ tự kết thúc."],
  "Cancel withdrawal": ["Kanselahin", "Batalkan", "Hủy rút tiền"],
  "Your money is on its way": ["Papunta na ang pera mo", "Uangmu sedang dikirim", "Tiền của bạn đang được gửi"],
  "Waiting for Stellar": ["Hinihintay ang Stellar", "Menunggu Stellar", "Đang chờ Stellar"],
  "Do not send it again.": ["Huwag nang ipadala ulit.", "Jangan kirim lagi, ya.", "Đừng gửi lại nhé."],
  "The partner has your USDC": ["Nasa partner na ang USDC mo", "Mitra sudah menerima USDC-mu", "Đối tác đã nhận USDC của bạn"],
  "It is finishing the simulated payout.": ["Tinatapos nito ang simulated payout.", "Mitra sedang menyelesaikan pembayaran simulasinya.", "Đối tác đang hoàn tất khoản chi mô phỏng."],
  "Your withdrawal is done": ["Tapos na ang withdrawal mo", "Penarikanmu selesai", "Đã rút tiền xong"],
  "The USDC left your balance. No real bank was paid.": ["Umalis na ang USDC sa balance mo. Walang totoong bank na binayaran.", "USDC sudah keluar dari saldomu. Tidak ada bank sungguhan yang dibayar.", "USDC đã rời khỏi số dư. Không có ngân hàng thật nào nhận tiền."],
  "Testnet simulation: no real bank or e-wallet takes part.": ["Testnet simulation: walang totoong bank o e-wallet na kasali.", "Simulasi Testnet: tanpa bank atau e-wallet sungguhan.", "Mô phỏng Testnet: không có ngân hàng hay ví điện tử thật."],
  "This order was cancelled": ["Nakansela ang order na ito", "Pesanan ini dibatalkan", "Đơn này đã bị hủy"],
  "This order has expired": ["Nag-expire na ang order na ito", "Waktu pesanan ini habis", "Đơn này đã hết hạn"],
  "We are checking this withdrawal": ["Chine-check namin ang withdrawal na ito", "Penarikan ini sedang dicek", "Lần rút tiền này đang được kiểm tra"],
  "This order did not finish": ["Hindi natapos ang order na ito", "Pesanan ini gagal", "Đơn này không thành công"],
  "Your balance has not changed.": ["Hindi nagbago ang balance mo.", "Saldomu tidak berubah.", "Số dư của bạn không thay đổi."],
  "The USDC left your balance, but the partner did not finish the payout.": ["Umalis na ang USDC sa balance mo, pero hindi tinapos ng partner ang payout.", "USDC sudah keluar dari saldomu, tapi mitra gagal menyelesaikan pembayarannya.", "USDC đã rời khỏi số dư, nhưng đối tác không hoàn tất được khoản chi."],
  "The USDC left, but the payout is not confirmed.": ["Umalis na ang USDC. Hindi kumpirmado ang payout.", "USDC sudah keluar, tapi hasilnya tidak diketahui.", "USDC đã rời số dư. Khoản chi không được xác nhận."],
  "What now?": ["Ano ang susunod?", "Lalu bagaimana?", "Giờ thì sao?"],
  "You can start a new one. If USDC still arrives later, you will see it in Activity.": ["Puwede kang magsimula ng bago. Kung may dumating pang USDC, makikita mo ito sa Activity.", "Kamu bisa mulai lagi. Kalau USDC-nya menyusul masuk, kamu akan melihatnya di Aktivitas.", "Bạn có thể tạo đơn mới. Nếu USDC đến sau, bạn sẽ thấy trong Hoạt động."],
  "You can start a new one any time.": ["Puwede kang magsimula ng bago kahit kailan.", "Kamu bisa mulai lagi kapan saja.", "Bạn có thể tạo đơn mới bất cứ lúc nào."],
  "Salapi gets a daily report of orders like this. Keep the order number and write to us.": ["May daily report ang Salapi ng mga order na ganito. Itabi ang order number at sumulat sa amin.", "Salapi mendapat laporan harian pesanan seperti ini. Simpan nomor pesanannya dan hubungi kami.", "Salapi nhận báo cáo hằng ngày về các đơn như thế này. Hãy giữ mã đơn và viết cho chúng tôi."],
  "Your USDC came back": ["Bumalik ang USDC mo", "USDC-mu sudah kembali", "USDC của bạn đã quay lại"],
  "The partner could not pay it out and sent it back.": ["Hindi ito nabayaran ng partner kaya ibinalik nito.", "Mitra gagal mencairkannya dan sudah mengirimnya kembali.", "Đối tác không chi trả được và đã gửi lại."],
  "Only part of your USDC is back": ["Bahagi lang ang bumalik", "USDC-mu kembali sebagian", "USDC chỉ quay lại một phần"],
  "The partner sent back {back} of {sent} USDC.": ["{back} sa {sent} USDC ang ibinalik ng partner.", "Mitra mengembalikan {back} dari {sent} USDC.", "Đối tác đã trả lại {back} trong {sent} USDC."],
  "Did the USDC come back?": ["Bumalik ba ang USDC?", "Apakah USDC-nya kembali?", "USDC đã quay lại chưa?"],
  "We cannot tell yet. This page keeps checking, or you can write to us.": ["Hindi pa namin masabi. Patuloy itong tinitingnan ng page na ito, o sumulat sa amin.", "Belum diketahui. Halaman ini terus mengecek, atau kamu bisa hubungi kami.", "Hiện chưa rõ. Trang này vẫn tiếp tục kiểm tra, hoặc bạn có thể viết cho chúng tôi."],
  "Sent back to you": ["Ibinalik sa iyo", "Dikembalikan ke kamu", "Đã trả lại bạn"],
  "Contact support": ["Humingi ng tulong", "Hubungi support", "Liên hệ hỗ trợ"],
  "Start again": ["Magsimula ulit", "Mulai lagi", "Bắt đầu lại"],
  "Problem with a withdrawal": ["May problema sa withdrawal", "Ada penarikan bermasalah", "Một lần rút tiền gặp sự cố"],
  "Your last USDC withdrawal": ["Huling USDC withdrawal mo", "Penarikan USDC terakhirmu", "Lệnh rút USDC gần nhất của bạn"],
  "View status": ["Tingnan ang status", "Lihat status", "Xem trạng thái"],
  "Waiting for your approval": ["Hinihintay ang approval mo", "Menunggu persetujuanmu", "Đang chờ bạn duyệt"],
  "Loading your order…": ["Nilo-load ang order mo…", "Memuat pesananmu…", "Đang tải đơn của bạn…"],
  "We could not load this order": ["Hindi namin ma-load ang order na ito", "Pesanan ini belum bisa dimuat", "Chưa tải được đơn này"],
  "Your order is safe. Check your connection and try again.": ["Ligtas ang order mo. I-check ang connection at subukan ulit.", "Pesananmu aman. Cek koneksimu, lalu coba lagi.", "Đơn của bạn vẫn an toàn. Hãy kiểm tra kết nối rồi thử lại."],
  "We could not find this order": ["Hindi namin mahanap ang order na ito", "Pesanan ini tidak ditemukan", "Không tìm thấy đơn này"],
  "It may belong to another account.": ["Baka sa ibang account ito.", "Mungkin milik akun lain.", "Có thể đơn thuộc tài khoản khác."],
  "The connection is slow. We keep checking.": ["Mabagal ang connection. Patuloy kaming magche-check.", "Koneksinya lambat. Kami terus mengecek.", "Kết nối chậm. Chúng tôi vẫn đang kiểm tra."],

  // Problems: what happened and what to do next
  "This is not open for your account yet. You can still use USDC.": ["Hindi pa ito bukas para sa account mo. Puwede ka pa ring gumamit ng USDC.", "Ini belum dibuka untuk akunmu. Kamu tetap bisa pakai USDC.", "Tính năng này chưa mở cho tài khoản của bạn. Bạn vẫn có thể dùng USDC."],
  "You are signed out. Sign in and come back here.": ["Naka-sign out ka. Mag-sign in at bumalik dito.", "Kamu sudah keluar. Masuk dulu, lalu kembali ke sini.", "Bạn đã đăng xuất. Hãy đăng nhập rồi quay lại đây."],
  "Sign in": ["Mag-sign in", "Masuk", "Đăng nhập"],
  "The amount must be between $1 and $10. Change it and try again.": ["Dapat nasa $1 hanggang $10 ang amount. Palitan at subukan ulit.", "Jumlahnya harus antara $1 dan $10. Ubah lalu coba lagi.", "Số tiền phải từ $1 đến $10. Hãy sửa rồi thử lại."],
  "This way is not available for this currency. Choose another one.": ["Hindi available ang paraang ito para sa currency na ito. Pumili ng iba.", "Cara ini tidak tersedia untuk mata uang ini. Pilih yang lain, ya.", "Cách này không dùng được cho loại tiền này. Hãy chọn cách khác."],
  "Your account cannot hold USDC yet. Turn it on first.": ["Hindi pa makatanggap ng USDC ang account mo. I-on muna ito.", "Akunmu belum bisa menyimpan USDC. Aktifkan dulu, ya.", "Tài khoản của bạn chưa giữ được USDC. Hãy bật trước."],
  "Turn on USDC": ["I-on ang USDC", "Aktifkan USDC", "Bật USDC"],
  "Your balance is not enough for this amount. Try a smaller one.": ["Kulang ang balance mo para rito. Subukan ang mas maliit.", "Saldomu tidak cukup. Coba jumlah yang lebih kecil.", "Số dư không đủ. Hãy thử số tiền nhỏ hơn."],
  "The network fee could not be covered right now. Nothing was sent. Try again in a few minutes.": ["Hindi mabayaran ang network fee ngayon. Walang naipadala. Subukan ulit pagkalipas ng ilang minuto.", "Biaya jaringan belum bisa ditanggung sekarang. Belum ada yang dikirim. Coba lagi beberapa menit lagi.", "Hiện chưa trả được phí mạng. Chưa gửi gì cả. Hãy thử lại sau vài phút."],
  "This does not work with a passkey account yet. You can still use USDC.": ["Hindi pa ito gumagana sa passkey account. Puwede ka pa ring gumamit ng USDC.", "Ini belum bisa dipakai akun dengan passkey. Kamu tetap bisa pakai USDC.", "Tính năng này chưa dùng được với tài khoản passkey. Bạn vẫn có thể dùng USDC."],
  "Use USDC": ["Gumamit ng USDC", "Pakai USDC", "Dùng USDC"],
  "You still have an open order. Finish it first.": ["May bukas ka pang order. Tapusin muna iyon.", "Masih ada pesanan yang berjalan. Selesaikan dulu, ya.", "Bạn vẫn còn một đơn đang mở. Hãy hoàn tất đơn đó trước."],
  "You already approved this order, so it cannot be cancelled.": ["Inaprubahan mo na ang order na ito, kaya hindi na ito makakansela.", "Pesanan ini sudah kamu setujui, jadi tidak bisa dibatalkan.", "Bạn đã duyệt đơn này nên không thể hủy nữa."],
  "You have reached today’s limit. Try again tomorrow.": ["Naabot mo na ang limit ngayong araw. Subukan ulit bukas.", "Batas hari ini sudah tercapai. Coba lagi besok.", "Bạn đã đạt giới hạn hôm nay. Hãy thử lại vào ngày mai."],
  "The partner is not answering. Nothing was charged. Try again in a few minutes.": ["Hindi sumasagot ang partner. Walang nasingil. Subukan ulit pagkalipas ng ilang minuto.", "Mitra sedang tidak menjawab. Tidak ada yang ditagih. Coba lagi beberapa menit lagi.", "Đối tác chưa phản hồi. Không có khoản nào bị trừ. Hãy thử lại sau vài phút."],
  "The time to approve ran out. Nothing was sent. Start a new one.": ["Lumipas na ang oras para mag-approve. Walang naipadala. Magsimula ng bago.", "Waktu untuk menyetujui sudah habis. Belum ada yang dikirim. Mulai lagi, ya.", "Đã hết thời gian duyệt. Chưa gửi gì cả. Hãy bắt đầu lại."],
  "The amounts changed. Check the new ones before you approve.": ["Nagbago ang mga halaga. I-check muna ang bago bago mag-approve.", "Angkanya berubah. Periksa yang baru sebelum menyetujui.", "Số tiền đã thay đổi. Hãy kiểm tra số mới trước khi duyệt."],
  "We do not know the result yet. Do not try again; look at the status first.": ["Hindi pa namin alam ang resulta. Huwag munang umulit; tingnan ang status.", "Hasilnya belum diketahui. Jangan diulang dulu, lihat statusnya.", "Chưa biết kết quả. Đừng thử lại; hãy xem trạng thái trước."],
  "This is not available right now. Nothing was charged. Try again in a moment.": ["Hindi ito available ngayon. Walang nasingil. Subukan ulit mamaya.", "Lagi belum bisa dipakai. Tidak ada yang ditagih. Coba lagi sebentar lagi.", "Hiện chưa dùng được. Không có khoản nào bị trừ. Hãy thử lại sau giây lát."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type RampText = keyof typeof RAMP_COPY;

export const rampCopy = (locale: Locale | undefined) => (key: RampText, vars?: Record<string, string | number>): string => {
  const row = RAMP_COPY[key];
  const text: string = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : key;
  return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? String(vars[name]) : match) : text;
};

export const RAMP_CURRENCY_NAME: Record<RampCurrency, RampText> = { IDR: "Indonesian rupiah", PHP: "Philippine peso", VND: "Vietnamese dong",
  USD: "US dollar", EUR: "Euro", SGD: "Singapore dollar" };

const METHOD_NAMES: Record<RampKind, Record<string, RampText>> = {
  deposit: { bank: "Bank transfer", card: "Card", sepa: "SEPA transfer" },
  withdraw: { bank: "Bank account", ewallet: "E-wallet", sepa: "SEPA account" },
};
/** Names of their own, the same in every language. */
const METHOD_BRANDS: Record<string, string> = { qris: "QRIS", qrph: "QR Ph", vietqr: "VietQR", gcash: "GCash" };
export function rampMethodName(locale: Locale | undefined, kind: RampKind, method: string): string {
  const key = METHOD_NAMES[kind][method];
  return key ? rampCopy(locale)(key) : METHOD_BRANDS[method] ?? RAMP_PARTNER;
}

/** What happened and what to do next. */
export const RAMP_PROBLEM_TEXT: Record<RampProblem, RampText> = {
  off: "This is not open for your account yet. You can still use USDC.",
  signin: "You are signed out. Sign in and come back here.",
  amount: "The amount must be between $1 and $10. Change it and try again.",
  method: "This way is not available for this currency. Choose another one.",
  trustline: "Your account cannot hold USDC yet. Turn it on first.",
  balance: "Your balance is not enough for this amount. Try a smaller one.",
  fee: "The network fee could not be covered right now. Nothing was sent. Try again in a few minutes.",
  passkey: "This does not work with a passkey account yet. You can still use USDC.",
  open_order: "You still have an open order. Finish it first.",
  daily_limit: "You have reached today’s limit. Try again tomorrow.",
  partner: "The partner is not answering. Nothing was charged. Try again in a few minutes.",
  expired: "The time to approve ran out. Nothing was sent. Start a new one.",
  changed: "The amounts changed. Check the new ones before you approve.",
  unknown: "We do not know the result yet. Do not try again; look at the status first.",
  unavailable: "This is not available right now. Nothing was charged. Try again in a moment.",
};
