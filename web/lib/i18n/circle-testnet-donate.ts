import type { Locale } from "./config";

// Copy only. No conversion, signing, receipt or authorization behavior here.
const messages = {
  "1 · Amount": { id: "1 · Jumlah", tl: "1 · Halaga", vi: "1 · Số tiền" },
  "2 · Review": { id: "2 · Cek", tl: "2 · I-review", vi: "2 · Xem lại" },
  "3 · Receipt": { id: "3 · Bukti transaksi", tl: "3 · Resibo", vi: "3 · Biên nhận" },
  "Privacy and comment (optional)": { id: "Privasi dan komentar (opsional)", tl: "Privacy at comment (optional)", vi: "Quyền riêng tư và bình luận (tùy chọn)" },
  "Cause details": { id: "Detail galang dana", tl: "Mga detalye ng fundraiser", vi: "Chi tiết mục đích" },
  "After reload, a recovered donor record defaults to anonymous with no comment or profile permission. Existing saved records are not changed. Recovery never resends funds.": {
    id: "Setelah dimuat ulang, catatan donatur yang dipulihkan otomatis jadi anonim, tanpa komentar atau izin profil. Catatan yang sudah tersimpan tidak berubah. Pemulihan tidak pernah mengirim ulang dana.",
    tl: "Pagka-reload, magiging anonymous ang na-recover na donor record, walang comment o permiso sa profile. Hindi mababago ang mga naka-save nang record. Hindi kailanman ise-send ulit ang pondo.",
    vi: "Sau khi tải lại, bản ghi được khôi phục sẽ mặc định ẩn danh, không kèm bình luận hay quyền hiện hồ sơ. Bản ghi đã lưu giữ nguyên. Việc khôi phục không bao giờ gửi lại tiền." },
  "Testnet reports a failed transaction. No donor badge was created. Check submission status before another attempt.": { id: "Testnet melaporkan transaksi gagal. Lencana donatur tidak dibuat. Cek status pengiriman dulu sebelum coba lagi.", tl: "Failed ang transaction ayon sa Testnet. Walang donor badge na nagawa. I-check muna ang status bago subukan ulit.", vi: "Testnet báo giao dịch thất bại. Chưa tạo huy hiệu người quyên góp. Hãy kiểm tra trạng thái trước khi thử lại." },
  "This receipt or account could not be verified. Inspect Activity and check your account. Do not send again.": { id: "Bukti atau akun belum bisa diverifikasi. Cek Aktivitas dan akunmu. Jangan kirim lagi.", tl: "Hindi ma-verify ang receipt o account. I-check ang Activity at account mo. Huwag nang mag-send ulit.", vi: "Chưa xác minh được biên nhận hoặc tài khoản. Hãy kiểm tra Hoạt động và tài khoản. Đừng gửi lại." },
  "Back": { id: "Kembali", tl: "Bumalik", vi: "Quay lại" },
  "Test a donation": { id: "Coba donasi", tl: "Subukang mag-donate", vi: "Thử quyên góp" },
  "Fictional cause, real Testnet transaction": { id: "Galang dana fiktif, transaksi Testnet sungguhan", tl: "Fictional na fundraiser, totoong Testnet transaction", vi: "Mục đích hư cấu, giao dịch Testnet thật" },
  "Testnet demo wallets receive test tokens, not the pictured organizer or NGO. Testnet XLM has no monetary value. This D4 contract does not send USDC.": {
    id: "Token uji masuk ke wallet demo Testnet, bukan ke penggalang dana atau NGO di gambar. XLM Testnet tidak punya nilai uang. Kontrak D4 ini tidak mengirim USDC.",
    tl: "Testnet demo wallets ang tumatanggap ng test tokens, hindi ang organizer o NGO sa photo. Walang totoong value ang Testnet XLM. Hindi nagse-send ng USDC ang D4 contract na ito.",
    vi: "Token thử nghiệm được chuyển vào ví demo Testnet, không phải cho người tổ chức hay NGO trong ảnh. Testnet XLM không có giá trị tiền tệ. Hợp đồng D4 này không gửi USDC." },
  "Sign in with Google": { id: "Masuk dengan Google", tl: "Mag-sign in gamit ang Google", vi: "Đăng nhập bằng Google" },
  "Your account must be verified before donating.": { id: "Verifikasi akunmu dulu sebelum berdonasi.", tl: "Kailangang verified ang account mo bago mag-donate.", vi: "Bạn cần xác minh tài khoản trước khi quyên góp." },
  "Check account": { id: "Cek akun", tl: "I-check ang account", vi: "Kiểm tra tài khoản" },
  "Testnet donation confirmed": { id: "Donasi Testnet berhasil", tl: "Confirmed na ang Testnet donation", vi: "Đã xác nhận quyên góp Testnet" },
  "Confirmed Testnet donor. Not a fiat donation or proof of delivery.": { id: "Donatur Testnet terkonfirmasi. Ini bukan donasi uang sungguhan atau bukti penyaluran.", tl: "Confirmed na Testnet donor. Hindi ito fiat donation o proof ng delivery.", vi: "Đã xác nhận người quyên góp Testnet. Đây không phải quyên góp bằng tiền thật hay bằng chứng đã trao hỗ trợ." },
  "A hash was returned. Confirmation is not established yet.": { id: "Hash sudah ada, tapi transaksinya belum bisa dipastikan berhasil.", tl: "May hash na, pero hindi pa sigurado kung confirmed na.", vi: "Đã có mã hash nhưng chưa xác nhận được giao dịch." },
  "View Testnet receipt": { id: "Lihat bukti Testnet", tl: "Tingnan ang Testnet receipt", vi: "Xem biên nhận Testnet" },
  "Your donor record is saved.": { id: "Catatan donaturmu sudah tersimpan.", tl: "Naka-save na ang donor record mo.", vi: "Đã lưu thông tin người quyên góp của bạn." },
  "Verify and retry donor record only": { id: "Verifikasi & ulangi catatan donatur saja", tl: "I-verify at ulitin ang donor record lang", vi: "Xác minh và chỉ thử lại thông tin người quyên góp" },
  "Back to cause": { id: "Kembali ke galang dana", tl: "Bumalik sa fundraiser", vi: "Quay lại mục đích" },
  "Go to Home": { id: "Ke Beranda", tl: "Pumunta sa Home", vi: "Về trang chủ" },
  "Review Testnet donation": { id: "Cek donasi Testnet", tl: "I-review ang Testnet donation", vi: "Xem lại quyên góp Testnet" },
  "Review before sending": { id: "Cek dulu sebelum kirim", tl: "I-review bago i-send", vi: "Xem lại trước khi gửi" },
  "Transaction details": { id: "Detail transaksi", tl: "Detalye ng transaction", vi: "Chi tiết giao dịch" },
  "Your wallet also pays a Stellar network fee in XLM. The actual fee is on the receipt.": {
    id: "Wallet-mu juga membayar biaya jaringan Stellar dalam XLM. Biaya sebenarnya tertera di bukti transaksi.",
    tl: "Magbabayad din ang wallet mo ng Stellar network fee sa XLM. Nasa receipt ang eksaktong fee.",
    vi: "Ví của bạn cũng trả phí mạng Stellar bằng XLM. Phí thực tế có trên biên nhận." },
  "Test tokens go to a Testnet demo wallet. Fictional cause, no real money.": {
    id: "Token uji masuk ke wallet demo Testnet. Galang dana fiktif, bukan uang sungguhan.",
    tl: "Sa Testnet demo wallet mapupunta ang test tokens. Fictional ang fundraiser at hindi totoong pera.",
    vi: "Token thử nghiệm chuyển vào ví demo Testnet. Mục đích hư cấu, không phải tiền thật." },
  "Native Testnet XLM moves into this cause's escrow. Your wallet also pays the Stellar network fee in XLM; the actual fee is on the receipt.": {
    id: "XLM Testnet asli masuk ke escrow galang dana ini. Wallet-mu juga membayar biaya jaringan Stellar dalam XLM; biaya sebenarnya tertera di bukti transaksi.",
    tl: "Papasok ang native Testnet XLM sa escrow ng fundraiser na ito. Magbabayad din ang wallet mo ng Stellar network fee sa XLM; nasa receipt ang eksaktong fee.",
    vi: "Testnet XLM gốc chuyển vào escrow của mục đích này. Ví của bạn cũng trả phí mạng Stellar bằng XLM; phí thực tế có trên biên nhận." },
  "Cause": { id: "Galang dana", tl: "Fundraiser", vi: "Mục đích" },
  "Beneficiary wallet": { id: "Wallet penerima", tl: "Beneficiary wallet", vi: "Ví người nhận" },
  "Creator share": { id: "Bagian kreator", tl: "Share ng creator", vi: "Phần của người tạo" },
  "Public display": { id: "Tampilan publik", tl: "Public display", vi: "Hiển thị công khai" },
  "Public: wallet, @username and permitted photo. You can choose anonymous below.": {
    id: "Publik: wallet, @username, dan foto yang diizinkan. Kamu bisa pilih anonim di bawah.",
    tl: "Public: wallet, @username at photo na pinayagan mo. Puwede kang pumili ng anonymous sa ibaba.",
    vi: "Công khai: ví, @username và ảnh được cho phép. Bạn có thể chọn ẩn danh bên dưới." },
  "Public: wallet and receipt only. Name and photo stay hidden.": {
    id: "Publik: hanya wallet dan bukti transaksi. Nama dan foto tetap disembunyikan.",
    tl: "Public: wallet at receipt lang. Nakatago ang pangalan at photo.",
    vi: "Công khai: chỉ ví và biên nhận. Tên và ảnh vẫn được ẩn." },
  "Anonymous": { id: "Anonim", tl: "Hindi nagpapakilala", vi: "Ẩn danh" },
  "Wallet, @username and permitted photo": { id: "Wallet, @username, dan foto yang diizinkan", tl: "Wallet, @username at photo na pinayagan", vi: "Ví, @username và ảnh được cho phép" },
  "Wallet only": { id: "Wallet saja", tl: "Wallet lang", vi: "Chỉ ví" },
  "Your wallet, available @username and permitted profile photo will be public. Choose anonymous below to hide them from this feed.": {
    id: "Wallet, @username, dan foto profil yang kamu izinkan akan tampil publik. Pilih anonim di bawah untuk menyembunyikannya dari daftar donatur.",
    tl: "Magiging public ang wallet, @username at profile photo na pinayagan mo. Piliin ang anonymous sa ibaba para itago ang mga ito sa feed na ito.",
    vi: "Ví, @username và ảnh hồ sơ bạn cho phép sẽ hiển thị công khai. Chọn ẩn danh bên dưới để ẩn khỏi danh sách này." },
  "Your donor entry will be anonymous. Stellar transactions remain public.": {
    id: "Kamu akan tampil anonim di daftar donatur. Transaksi Stellar tetap publik.",
    tl: "Anonymous ang donor entry mo. Public pa rin ang Stellar transactions.",
    vi: "Bạn sẽ hiện ẩn danh trong danh sách quyên góp. Giao dịch Stellar vẫn công khai." },
  "Only your wallet and receipt link will appear in this feed. Your name and photo will not be published.": {
    id: "Hanya wallet dan tautan bukti transaksi yang tampil di daftar donatur. Nama dan fotomu tidak ditampilkan.",
    tl: "Wallet at receipt link mo lang ang makikita sa feed na ito. Hindi ipapakita ang pangalan at photo mo.",
    vi: "Danh sách này chỉ hiện ví và liên kết biên nhận của bạn. Tên và ảnh của bạn sẽ không được công khai." },
  "Two configured reviewers must approve the exact proof before release. No timely approval means the contract's refund rules apply. No real-world delivery is guaranteed.": {
    id: "Dua reviewer yang ditetapkan harus menyetujui bukti yang sama sebelum dana dicairkan. Kalau tidak disetujui tepat waktu, aturan refund kontrak berlaku. Penyaluran di dunia nyata tidak dijamin.",
    tl: "Kailangang i-approve ng dalawang naka-set na reviewer ang eksaktong proof bago ang release. Kapag walang approval sa tamang oras, refund rules ng contract ang masusunod. Walang garantiya ng totoong delivery.",
    vi: "Hai người duyệt được chỉ định phải phê duyệt đúng bằng chứng trước khi giải ngân. Nếu không được duyệt đúng hạn, quy tắc hoàn tiền của hợp đồng sẽ áp dụng. Không đảm bảo việc trao hỗ trợ ngoài đời thực." },
  "Waiting for Testnet…": { id: "Menunggu Testnet…", tl: "Naghihintay sa Testnet…", vi: "Đang chờ Testnet…" },
  "Confirm Testnet donation": { id: "Konfirmasi donasi Testnet", tl: "I-confirm ang Testnet donation", vi: "Xác nhận quyên góp Testnet" },
  "Change amount": { id: "Ubah nominal", tl: "Palitan ang halaga", vi: "Đổi số tiền" },
  "Donation amount in USD": { id: "Jumlah donasi dalam USD", tl: "Halaga ng donation sa USD", vi: "Số tiền quyên góp bằng USD" },
  "Token amount": { id: "Jumlah token", tl: "Halaga ng token", vi: "Số lượng token" },
  "Enter a positive USD amount. The fixed Testnet conversion must produce at least one stroop.": { id: "Masukkan nominal USD lebih dari nol. Hasil konversi tetap Testnet minimal satu stroop.", tl: "Maglagay ng USD amount na higit sa zero. Dapat hindi bababa sa isang stroop ang resulta ng fixed Testnet conversion.", vi: "Nhập số USD lớn hơn 0. Quy đổi Testnet cố định phải ra ít nhất một stroop." },
  "Fixed Testnet conversion, not a live price. Only valueless XLM moves; no USD or USDC payment occurs.": { id: "Konversi tetap Testnet, bukan harga live. Yang berpindah hanya XLM tanpa nilai uang; tidak ada pembayaran USD atau USDC.", tl: "Fixed na Testnet conversion, hindi live na presyo. XLM na walang totoong value lang ang nalilipat; walang USD o USDC na bayad.", vi: "Quy đổi Testnet cố định, không phải giá thời gian thực. Chỉ chuyển XLM không có giá trị tiền tệ; không có thanh toán USD hay USDC." },
  "Beneficiary share": { id: "Bagian penerima", tl: "Share ng beneficiary", vi: "Phần của người nhận" },
  "Display anonymously in the donor feed": { id: "Tampil anonim di daftar donatur", tl: "Ipakita bilang anonymous sa donor feed", vi: "Hiện ẩn danh trong danh sách quyên góp" },
  "Anonymous hides your wallet, name, photo and receipt link here. Transactions remain public on Stellar and timing or amounts can still identify you.": {
    id: "Mode anonim menyembunyikan wallet, nama, foto, dan tautan bukti di sini. Transaksi di Stellar tetap publik; waktu atau nominal masih bisa mengungkap identitasmu.",
    tl: "Itinatago ng anonymous ang wallet, pangalan, photo at receipt link mo rito. Public pa rin ang Stellar transactions; puwede ka pa ring makilala sa oras o halaga.",
    vi: "Chế độ ẩn danh che ví, tên, ảnh và liên kết biên nhận tại đây. Giao dịch trên Stellar vẫn công khai; thời điểm hoặc số tiền vẫn có thể giúp người khác nhận ra bạn." },
  "Also publish my available @username and permitted profile photo for this donation": {
    id: "Tampilkan juga @username dan foto profil yang kuizinkan untuk donasi ini",
    tl: "Ipakita rin ang @username at profile photo na pinayagan ko para sa donation na ito",
    vi: "Công khai cả @username và ảnh hồ sơ tôi cho phép cho lần quyên góp này" },
  "Optional public comment": { id: "Komentar publik (opsional)", tl: "Public comment (optional)", vi: "Bình luận công khai (không bắt buộc)" },
  "Maximum 500 UTF-8 bytes. Do not include private information; anonymous comments are still public.": {
    id: "Maksimal 500 byte UTF-8. Jangan tulis info pribadi; komentar anonim tetap tampil publik.",
    tl: "Hanggang 500 UTF-8 bytes. Huwag maglagay ng personal info; public pa rin ang anonymous comments.",
    vi: "Tối đa 500 byte UTF-8. Đừng ghi thông tin cá nhân; bình luận ẩn danh vẫn công khai." },
  "Check cause availability": { id: "Cek ketersediaan galang dana", tl: "I-check kung available ang fundraiser", vi: "Kiểm tra tình trạng mục đích" },
  "The donor record is not saved yet. Check the receipt, then retry metadata only. Do not send again.": {
    id: "Catatan donatur belum tersimpan. Cek bukti transaksi, lalu ulangi metadata saja. Jangan kirim lagi.",
    tl: "Hindi pa naka-save ang donor record. I-check ang receipt, saka ulitin ang metadata lang. Huwag nang mag-send ulit.",
    vi: "Chưa lưu được thông tin người quyên góp. Hãy kiểm tra biên nhận, rồi chỉ thử lại metadata. Đừng gửi lại." },
  "Donor metadata could not be confirmed. No extra donation was sent.": {
    id: "Metadata donatur belum bisa dipastikan. Tidak ada donasi tambahan yang terkirim.",
    tl: "Hindi ma-confirm ang donor metadata. Walang dagdag na donation na na-send.",
    vi: "Chưa xác nhận được metadata người quyên góp. Không có khoản quyên góp nào được gửi thêm." },
  "Submission status is unknown. Inspect Activity without sending again.": {
    id: "Status pengiriman belum pasti. Cek Aktivitas, jangan kirim ulang.",
    tl: "Hindi pa sigurado ang submission status. I-check ang Activity nang hindi nagse-send ulit.",
    vi: "Chưa rõ trạng thái gửi. Hãy kiểm tra Hoạt động, đừng gửi lại." },
} as const;

export type CircleTestnetDonateMessage = keyof typeof messages;
export function circleTestnetDonateCopy(locale: Locale) {
  return (message: CircleTestnetDonateMessage): string => locale === "en" ? message : messages[message][locale];
}
