import type { Locale } from "./config";

// Words of the passkey wallet's two pages on wallet.salapi.app (components/passkey-wallet). What the app itself says about
// it is in passkey-app.ts. Each row is [English, Tagalog, Indonesian, Vietnamese]; {name} is filled by passkeyCopy.
type Row = readonly [string, string, string, string];

/** What stopped a step, as the server (lib/server/passkeyWallet.ts) and the browser (lib/passkey-sign.ts) name it. */
const ISSUES = {
  signin: ["Sign in to Salapi first, then come back here.", "Mag-sign in muna sa Salapi, tapos bumalik dito.", "Masuk ke Salapi dulu, lalu kembali ke sini.", "Hãy đăng nhập Salapi trước rồi quay lại đây."],
  not_allowed: ["Passkey wallets aren't open for this account yet.", "Hindi pa bukas ang passkey wallet para sa account na ito.", "Wallet passkey belum dibuka untuk akun ini.", "Ví passkey chưa mở cho tài khoản này."],
  organizer: ["You run a cause with this wallet, so it can't move to a passkey yet. Nothing was changed.", "May fundraiser ka gamit ang wallet na ito, kaya hindi pa ito puwedeng ilipat sa passkey. Walang nabago.", "Kamu menjalankan galang dana dengan wallet ini, jadi belum bisa dipindah ke passkey. Tidak ada yang berubah.", "Bạn đang gây quỹ bằng ví này nên chưa thể chuyển sang passkey. Chưa có gì thay đổi."],
  savings: ["You still have money in a savings goal, and a passkey wallet can't take it out yet. Withdraw it in Salapi first. Nothing was changed.", "May pera ka pa sa savings goal, at hindi pa ito makukuha ng passkey wallet. I-withdraw muna ito sa Salapi. Walang nabago.", "Kamu masih punya uang di target tabungan, dan wallet passkey belum bisa mengambilnya. Tarik dulu di Salapi. Tidak ada yang berubah.", "Bạn vẫn còn tiền trong mục tiêu tiết kiệm và ví passkey chưa rút được. Hãy rút trong Salapi trước. Chưa có gì thay đổi."],
  arisan: ["You still have money in an Arisan room, and a passkey wallet can't take part yet. Finish or leave the room first. Nothing was changed.", "May pera ka pa sa isang Arisan room, at hindi pa puwede roon ang passkey wallet. Tapusin o iwan muna ang room. Walang nabago.", "Kamu masih punya uang di ruang Arisan, dan wallet passkey belum bisa ikut. Selesaikan atau keluar dari ruangnya dulu. Tidak ada yang berubah.", "Bạn vẫn còn tiền trong một phòng Arisan và ví passkey chưa tham gia được. Hãy hoàn tất hoặc rời phòng trước. Chưa có gì thay đổi."],
  old_campaign: ["An older campaign you run still holds donations, and a passkey wallet can't pay them out yet. Finish it first. Nothing was changed.", "May donasyon pa sa isang lumang campaign mo, at hindi pa ito mailalabas ng passkey wallet. Tapusin muna ito. Walang nabago.", "Kampanye lama yang kamu jalankan masih menyimpan donasi, dan wallet passkey belum bisa mencairkannya. Selesaikan dulu. Tidak ada yang berubah.", "Một chiến dịch cũ của bạn vẫn còn giữ tiền quyên góp và ví passkey chưa chi trả được. Hãy hoàn tất chiến dịch đó trước. Chưa có gì thay đổi."],
  local_order: ["An Add money or Withdraw order is still on its way or being checked. That can take up to a day. Try again later. Nothing was changed.", "May order ka pa sa Mag-top up o Mag-withdraw na hindi pa tapos o chine-check pa. Puwedeng umabot nang isang araw. Subukan ulit mamaya. Walang nabago.", "Masih ada pesanan Isi saldo atau Tarik dana yang sedang jalan atau dicek. Paling lama sehari. Coba lagi nanti. Tidak ada yang berubah.", "Bạn vẫn còn một đơn Nạp tiền hoặc Rút tiền đang chạy hoặc đang được kiểm tra. Có thể mất đến một ngày. Hãy thử lại sau. Chưa có gì thay đổi."],
  usdc_off: ["Turn on USDC in Salapi first. After the move, Salapi can't do it for you.", "I-on muna ang USDC sa Salapi. Pagkatapos ng paglipat, hindi na ito magagawa ng Salapi para sa iyo.", "Aktifkan USDC di Salapi dulu. Setelah pindah, Salapi tidak bisa melakukannya untukmu.", "Hãy bật USDC trong Salapi trước. Sau khi chuyển, Salapi không thể làm việc này thay bạn."],
  changed: ["This changed in another window. Here is where you are now.", "Nagbago ito sa ibang window. Ito ang kasalukuyang hakbang mo.", "Ini berubah di jendela lain. Ini posisimu sekarang.", "Việc này đã thay đổi ở cửa sổ khác. Đây là bước hiện tại của bạn."],
  expired: ["That took too long, so nothing was changed. Try again.", "Masyadong natagalan kaya walang nabago. Subukan ulit.", "Terlalu lama, jadi tidak ada yang berubah. Coba lagi.", "Mất quá nhiều thời gian nên chưa có gì thay đổi. Hãy thử lại."],
  wrong_passkey: ["That isn't the passkey for this wallet. Try again and pick the other one.", "Hindi iyon ang passkey ng wallet na ito. Subukan ulit at piliin ang isa pa.", "Itu bukan passkey untuk wallet ini. Coba lagi dan pilih yang lain.", "Đó không phải passkey của ví này. Hãy thử lại và chọn passkey khác."],
  pending: ["Stellar is still confirming this step. Try again in a minute; it won't be done twice.", "Kinukumpirma pa ng Stellar ang hakbang na ito. Subukan ulit pagkalipas ng isang minuto; hindi ito madodoble.", "Stellar masih mengonfirmasi langkah ini. Coba lagi sebentar; langkahnya tidak akan dobel.", "Stellar vẫn đang xác nhận bước này. Hãy thử lại sau một phút; bước này sẽ không bị làm hai lần."],
  account_unread: ["Your wallet couldn't be read from Stellar. Nothing was changed. Try again in a moment.", "Hindi mabasa ang wallet mo mula sa Stellar. Walang nabago. Subukan ulit mamaya.", "Wallet kamu tidak bisa dibaca dari Stellar. Tidak ada yang berubah. Coba lagi sebentar.", "Không đọc được ví của bạn từ Stellar. Chưa có gì thay đổi. Hãy thử lại sau giây lát."],
  other_signer: ["Another key can also approve payments from this wallet, so the move stopped. Tell us in Feedback.", "May iba pang key na puwedeng mag-approve ng bayad mula sa wallet na ito, kaya itinigil ang paglipat. Sabihin sa amin sa Feedback.", "Ada kunci lain yang juga bisa menyetujui pembayaran dari wallet ini, jadi pemindahannya berhenti. Beri tahu kami lewat Masukan.", "Có một khóa khác cũng duyệt được thanh toán từ ví này nên việc chuyển đã dừng. Hãy báo cho chúng tôi ở mục Phản hồi."],
  too_late: ["The move is already finished, so it can't be stopped.", "Tapos na ang paglipat, kaya hindi na ito maititigil.", "Pemindahannya sudah selesai, jadi tidak bisa dihentikan.", "Việc chuyển đã xong nên không thể dừng nữa."],
  failed: ["That step didn't go through. Your wallet still works as before. Try again.", "Hindi natuloy ang hakbang. Gumagana pa rin ang wallet mo gaya ng dati. Subukan ulit.", "Langkah itu gagal. Wallet kamu tetap jalan seperti biasa. Coba lagi.", "Bước đó không thành công. Ví của bạn vẫn hoạt động như trước. Hãy thử lại."],
  unavailable: ["Salapi didn't answer. Check your connection and try again.", "Hindi sumagot ang Salapi. Tingnan ang koneksyon mo at subukan ulit.", "Salapi tidak menjawab. Cek koneksimu dan coba lagi.", "Salapi không phản hồi. Hãy kiểm tra kết nối rồi thử lại."],
  review_gone: ["This review expired or was already used. Nothing was sent. Go back to Salapi and review it again.", "Nag-expire o nagamit na ang review na ito. Walang naipadala. Bumalik sa Salapi at i-review ulit.", "Tinjauan ini sudah kedaluwarsa atau sudah dipakai. Tidak ada yang terkirim. Kembali ke Salapi dan tinjau lagi.", "Bản xem lại này đã hết hạn hoặc đã dùng. Chưa gửi gì. Hãy quay lại Salapi và xem lại."],
  no_review: ["Open this page from the Confirm button in Salapi.", "Buksan ang page na ito mula sa Confirm button sa Salapi.", "Buka halaman ini dari tombol Konfirmasi di Salapi.", "Hãy mở trang này từ nút Xác nhận trong Salapi."],
  mismatch: ["This isn't a payment from your wallet, so nothing was approved.", "Hindi ito bayad mula sa wallet mo, kaya walang na-approve.", "Ini bukan pembayaran dari wallet kamu, jadi tidak ada yang disetujui.", "Đây không phải khoản thanh toán từ ví của bạn nên chưa duyệt gì."],
  passkey_cancelled: ["Your passkey didn't approve. Nothing was changed. Try again when you're ready.", "Hindi nag-approve ang passkey mo. Walang nabago. Subukan ulit kapag handa ka na.", "Passkey kamu belum menyetujui. Tidak ada yang berubah. Coba lagi kalau sudah siap.", "Passkey của bạn chưa duyệt. Chưa có gì thay đổi. Hãy thử lại khi bạn sẵn sàng."],
  passkey_unsupported: ["This browser can't use passkeys. Open this page in Chrome, Safari or Edge on a phone or computer with a screen lock.", "Hindi gumagana ang passkey sa browser na ito. Buksan ang page sa Chrome, Safari o Edge sa phone o computer na may screen lock.", "Browser ini tidak bisa memakai passkey. Buka halaman ini di Chrome, Safari, atau Edge di HP atau komputer yang punya kunci layar.", "Trình duyệt này không dùng được passkey. Hãy mở trang này bằng Chrome, Safari hoặc Edge trên điện thoại hay máy tính có khóa màn hình."],
  passkey_quota: ["Passkey approvals are used up for now. Nothing was sent. Tell us in Feedback.", "Ubos na muna ang passkey approvals. Walang naipadala. Sabihin sa amin sa Feedback.", "Jatah persetujuan passkey sedang habis. Tidak ada yang terkirim. Beri tahu kami lewat Masukan.", "Tạm thời đã hết lượt duyệt bằng passkey. Chưa gửi gì. Hãy báo cho chúng tôi ở mục Phản hồi."],
  passkey_unavailable: ["The passkey service didn't answer. Nothing was changed. Try again.", "Hindi sumagot ang passkey service. Walang nabago. Subukan ulit.", "Layanan passkey tidak menjawab. Tidak ada yang berubah. Coba lagi.", "Dịch vụ passkey không phản hồi. Chưa có gì thay đổi. Hãy thử lại."],
} as const satisfies Record<string, Row>;

const COPY = {
  ...ISSUES,
  back: ["Back to Salapi", "Bumalik sa Salapi", "Kembali ke Salapi", "Về Salapi"],
  signIn: ["Sign in to Salapi", "Mag-sign in sa Salapi", "Masuk ke Salapi", "Đăng nhập Salapi"],
  again: ["Try again", "Subukan ulit", "Coba lagi", "Thử lại"],
  loading: ["Loading…", "Naglo-load…", "Memuat…", "Đang tải…"],
  working: ["Working…", "Sandali lang…", "Sebentar…", "Đang xử lý…"],

  // Set up
  setupTitle: ["Move your wallet to a passkey", "Ilipat ang wallet mo sa passkey", "Pindahkan wallet ke passkey", "Chuyển ví của bạn sang passkey"],
  setupLead: ["A passkey is the fingerprint, face or screen lock you already use, saved by your phone or computer. After the move, only your passkey can send money from this wallet. Salapi can't.",
    "Ang passkey ay ang fingerprint, mukha o screen lock na ginagamit mo na, naka-save sa phone o computer mo. Pagkatapos ng paglipat, ang passkey mo lang ang makakapagpadala ng pera mula sa wallet na ito. Hindi na kaya ng Salapi.",
    "Passkey adalah sidik jari, wajah, atau kunci layar yang sudah kamu pakai, disimpan oleh HP atau komputermu. Setelah pindah, hanya passkey kamu yang bisa mengirim uang dari wallet ini. Salapi tidak bisa.",
    "Passkey là vân tay, khuôn mặt hoặc khóa màn hình bạn vẫn dùng, được điện thoại hay máy tính lưu giữ. Sau khi chuyển, chỉ passkey của bạn gửi được tiền từ ví này. Salapi thì không."],
  sameTitle: ["Stays the same", "Hindi magbabago", "Yang tetap sama", "Giữ nguyên"],
  sameText: ["Your address, balance, @username and history.", "Ang address, balance, @username at history mo.", "Alamat, saldo, @username, dan riwayatmu.", "Địa chỉ, số dư, @username và lịch sử của bạn."],
  changesTitle: ["What changes", "Magbabago", "Yang berubah", "Thay đổi"],
  changesText: ["Each payment opens a small window that asks for your passkey.", "Bawat bayad ay magbubukas ng maliit na window na hihingi ng passkey mo.", "Setiap pembayaran membuka jendela kecil yang meminta passkey kamu.", "Mỗi khoản thanh toán sẽ mở một cửa sổ nhỏ để hỏi passkey của bạn."],
  notYetTitle: ["Doesn't work yet", "Hindi pa gumagana", "Belum bisa", "Chưa dùng được"],
  notYetText: ["With a passkey wallet you can't yet start a cause, use savings or Arisan, top up or cash out in a local currency, rate or take a refund from an old campaign, claim a username or delete your account.",
    "Sa passkey wallet, hindi ka pa puwedeng gumawa ng fundraiser, gumamit ng savings o Arisan, mag-top up o mag-cash out sa lokal na currency, mag-rate o kumuha ng refund sa lumang campaign, mag-claim ng username o mag-delete ng account.",
    "Dengan wallet passkey kamu belum bisa membuat galang dana, memakai tabungan atau Arisan, isi saldo atau tarik dana dalam mata uang lokal, memberi rating atau mengambil refund di kampanye lama, membuat username, atau menghapus akun.",
    "Với ví passkey, bạn chưa thể tạo mục đích gây quỹ, dùng tiết kiệm hay Arisan, nạp hoặc rút bằng tiền địa phương, đánh giá hoặc nhận tiền hoàn ở chiến dịch cũ, đăng ký username hoặc xóa tài khoản."],
  riskTitle: ["Keep your passkey safe", "Ingatan ang passkey mo", "Jaga passkey kamu", "Giữ passkey an toàn"],
  riskText: ["If you lose every device that has it, nobody can open this wallet again, not even Salapi. Keep passkey sync on in iCloud Keychain, Google Password Manager or Windows.",
    "Kapag nawala ang lahat ng device na may passkey mo, wala nang makakabukas ng wallet na ito, kahit ang Salapi. Panatilihing naka-on ang passkey sync sa iCloud Keychain, Google Password Manager o Windows.",
    "Kalau semua perangkat yang menyimpannya hilang, tidak ada yang bisa membuka wallet ini lagi, termasuk Salapi. Biarkan sinkronisasi passkey aktif di iCloud Keychain, Google Password Manager, atau Windows.",
    "Nếu bạn mất mọi thiết bị có passkey này, không ai mở lại được ví, kể cả Salapi. Hãy bật đồng bộ passkey trong iCloud Keychain, Google Password Manager hoặc Windows."],
  testnet: ["This is Stellar Testnet. No real money is involved.", "Stellar Testnet ito. Walang totoong pera rito.", "Ini Stellar Testnet. Tidak ada uang sungguhan.", "Đây là Stellar Testnet. Không có tiền thật."],
  stepsLabel: ["Steps", "Mga hakbang", "Langkah", "Các bước"],
  stepOf: ["Step {n} of 3", "Hakbang {n} ng 3", "Langkah {n} dari 3", "Bước {n}/3"],
  stepDone: ["Done", "Tapos na", "Selesai", "Xong"],
  step1: ["Create your passkey", "Gumawa ng passkey", "Buat passkey", "Tạo passkey"],
  step1Text: ["Your device asks for your fingerprint, face or screen lock and saves the passkey.", "Hihingin ng device mo ang fingerprint, mukha o screen lock mo at ise-save ang passkey.", "Perangkatmu meminta sidik jari, wajah, atau kunci layar, lalu menyimpan passkey.", "Thiết bị sẽ hỏi vân tay, khuôn mặt hoặc khóa màn hình rồi lưu passkey."],
  step2: ["Link it to your wallet", "I-link sa wallet mo", "Hubungkan ke wallet", "Liên kết với ví"],
  step2Text: ["Approve once with your passkey. Your wallet keeps working as before.", "Mag-approve nang isang beses gamit ang passkey mo. Gagana pa rin ang wallet mo gaya ng dati.", "Setujui sekali dengan passkey. Wallet kamu tetap jalan seperti biasa.", "Duyệt một lần bằng passkey. Ví của bạn vẫn hoạt động như trước."],
  step3: ["Turn off Salapi's key", "I-off ang key ng Salapi", "Matikan kunci Salapi", "Tắt khóa của Salapi"],
  step3Text: ["Approve once more. From then on, only your passkey can send money. This can't be undone.", "Mag-approve ulit nang isang beses. Mula noon, ang passkey mo lang ang makakapagpadala ng pera. Hindi na ito mababawi.", "Setujui sekali lagi. Sejak itu, hanya passkey kamu yang bisa mengirim uang. Ini tidak bisa dibatalkan.", "Duyệt thêm một lần. Từ đó chỉ passkey của bạn gửi được tiền. Không thể hoàn tác."],
  create: ["Create a passkey", "Gumawa ng passkey", "Buat passkey", "Tạo passkey"],
  have: ["I already made one here", "Nakagawa na ako rito", "Saya sudah pernah buat di sini", "Tôi đã tạo ở đây rồi"],
  link: ["Link this passkey", "I-link ang passkey na ito", "Hubungkan passkey ini", "Liên kết passkey này"],
  linkContinue: ["Continue linking", "Ituloy ang pag-link", "Lanjut menghubungkan", "Tiếp tục liên kết"],
  otherPasskey: ["Use another passkey", "Gumamit ng ibang passkey", "Pakai passkey lain", "Dùng passkey khác"],
  understand: ["I understand that nobody can recover this wallet if I lose my passkey.", "Naiintindihan kong walang makaka-recover ng wallet na ito kapag nawala ang passkey ko.", "Saya paham tidak ada yang bisa memulihkan wallet ini kalau passkey saya hilang.", "Tôi hiểu rằng không ai khôi phục được ví này nếu tôi mất passkey."],
  finish: ["Finish the move", "Tapusin ang paglipat", "Selesaikan pemindahan", "Hoàn tất việc chuyển"],
  undo: ["Stop and keep my wallet as it was", "Itigil at iwan ang wallet ko gaya ng dati", "Batalkan, biarkan wallet seperti semula", "Dừng lại và giữ ví như cũ"],
  undone: ["The move was stopped. Your wallet works as before.", "Itinigil ang paglipat. Gumagana ang wallet mo gaya ng dati.", "Pemindahan dibatalkan. Wallet kamu jalan seperti semula.", "Đã dừng việc chuyển. Ví của bạn hoạt động như trước."],
  walletIs: ["Your wallet", "Wallet mo", "Wallet kamu", "Ví của bạn"],
  movedTitle: ["Your wallet uses your passkey", "Passkey mo na ang gamit ng wallet mo", "Wallet kamu sudah pakai passkey", "Ví của bạn đã dùng passkey"],
  movedText: ["Only your passkey can send money from it. Salapi asks for it each time you confirm a payment.", "Ang passkey mo lang ang makakapagpadala ng pera mula rito. Hihingin ito ng Salapi tuwing magkukumpirma ka ng bayad.", "Hanya passkey kamu yang bisa mengirim uang dari wallet ini. Salapi memintanya setiap kali kamu mengonfirmasi pembayaran.", "Chỉ passkey của bạn gửi được tiền từ ví này. Salapi sẽ hỏi mỗi khi bạn xác nhận thanh toán."],

  // Approve
  signTitle: ["Approve with your passkey", "I-approve gamit ang passkey mo", "Setujui dengan passkey kamu", "Duyệt bằng passkey của bạn"],
  approve: ["Approve", "I-approve", "Setujui", "Duyệt"],
  cancel: ["Cancel", "Kanselahin", "Batal", "Hủy"],
  approvedTitle: ["Approved", "Na-approve na", "Disetujui", "Đã duyệt"],
  approvedText: ["Go back to Salapi. It sends this now.", "Bumalik sa Salapi. Ipapadala na nito ngayon.", "Kembali ke Salapi. Salapi langsung mengirimnya.", "Hãy quay lại Salapi. Salapi đang gửi ngay."],
  from: ["From", "Mula sa", "Dari", "Từ"],
  to: ["To", "Para sa", "Ke", "Đến"],
  fee: ["Network fee", "Network fee", "Biaya jaringan", "Phí mạng"],
  feePaid: ["Paid by Salapi", "Sagot ng Salapi", "Ditanggung Salapi", "Salapi trả"],
  timeLeft: ["Time left", "Natitirang oras", "Sisa waktu", "Thời gian còn lại"],
  doSend: ["Send {amount}", "Magpadala ng {amount}", "Kirim {amount}", "Gửi {amount}"],
  doTip: ["Tip {amount}", "Mag-tip ng {amount}", "Beri tip {amount}", "Gửi tip {amount}"],
  doWithdraw: ["Withdraw {amount}", "Mag-withdraw ng {amount}", "Tarik {amount}", "Rút {amount}"],
  doDonate: ["Donate {amount}", "Mag-donate ng {amount}", "Donasi {amount}", "Quyên góp {amount}"],
  doRefund: ["Take back your refund", "Kunin ang refund mo", "Ambil refund kamu", "Nhận lại tiền hoàn"],
  doRate: ["Rate this organizer {stars} of 5", "Bigyan ang organizer ng {stars} sa 5", "Beri penggalang dana nilai {stars} dari 5", "Đánh giá người tổ chức {stars}/5"],
  memo: ["Memo", "Memo", "Memo", "Memo"],
  withdrawalFee: ["Salapi withdrawal fee", "Salapi withdrawal fee", "Biaya penarikan Salapi", "Phí rút của Salapi"],
  arrives: ["They receive", "Matatanggap nila", "Penerima mendapat", "Bên nhận được"],
  cause: ["Cause", "Fundraiser", "Galang dana", "Mục đích"],
  organizerGets: ["Organizer gets", "Matatanggap ng organizer", "Diterima penggalang dana", "Người tổ chức nhận"],
  organizerTip: ["Tip to the organizer", "Tip sa organizer", "Tip untuk penggalang dana", "Tip cho người tổ chức"],
  noTip: ["None", "Wala", "Tidak ada", "Không có"],
  refundAmount: ["Amount", "Halaga", "Jumlah", "Số tiền"],
  refundWorked: ["Worked out by the cause's contract", "Kinukuwenta ng contract ng fundraiser", "Dihitung oleh kontrak galang dana", "Do hợp đồng của mục đích tính"],
  rawTitle: ["Check this before you approve", "Tingnan muna ito bago mag-approve", "Periksa dulu sebelum menyetujui", "Kiểm tra trước khi duyệt"],
  rawText: ["This page can't put this request into words. Approve only if you know what it is.", "Hindi maipaliwanag ng page na ito ang request na ito. I-approve lang kung alam mo kung ano ito.", "Halaman ini tidak bisa menjelaskan permintaan ini. Setujui hanya kalau kamu tahu isinya.", "Trang này không diễn giải được yêu cầu này. Chỉ duyệt nếu bạn biết đó là gì."],
} as const satisfies Record<string, Row>;

export type PasskeyIssue = keyof typeof ISSUES;
export type PasskeyCopyKey = keyof typeof COPY;
export type PasskeyWords = (key: PasskeyCopyKey, vars?: Record<string, string | number>) => string;

const COLUMN: Record<Locale, 0 | 1 | 2 | 3> = { en: 0, tl: 1, id: 2, vi: 3 };

export const isPasskeyIssue = (value: unknown): value is PasskeyIssue =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(ISSUES, value);

export const passkeyCopy = (locale: Locale): PasskeyWords => (key, vars) =>
  COPY[key][COLUMN[locale]].replace(/\{(\w+)\}/g, (whole, name: string) => vars && name in vars ? String(vars[name]) : whole);
