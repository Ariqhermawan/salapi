import type { Locale } from "./config";

/** Home and the entry flows (Sign in, wallet setup, How did you hear, username, the cause peek), v4.2.
 *  English is the key; each row is [Tagalog, Indonesian, Vietnamese]. `{name}`, `{n}`, `{count}` and `{amount}`
 *  are filled by `entryCopy`. Words already in another dictionary are read from there, not copied here. */
export const ENTRY_COPY = {
  // Username (source `Username06.tsx`)
  "Choose a username": ["Pumili ng username", "Pilih username", "Chọn tên người dùng"],
  "People send you money by this name.": ["Ito ang pangalang gagamitin para padalhan ka ng pera.", "Orang mengirim uang kepadamu lewat nama ini.", "Mọi người gửi tiền cho bạn bằng tên này."],
  "You need a username to receive money. People send to it by name.": ["Kailangan mo ng username para makatanggap ng pera. Ipinapadala ito sa pangalan.", "Kamu perlu username untuk menerima uang. Orang mengirim lewat nama.", "Bạn cần tên người dùng để nhận tiền. Mọi người gửi theo tên."],
  "You can't change your username after you claim it.": ["Hindi mo na mapapalitan ang username kapag na-claim mo na.", "Username tidak bisa diganti setelah kamu klaim.", "Bạn không thể đổi tên người dùng sau khi nhận."],
  "Username": ["Username", "Username", "Tên người dùng"],
  "username": ["username", "username", "tên người dùng"],
  "3 to 32 letters, numbers or underscores.": ["3 hanggang 32 letra, numero o underscore.", "3 sampai 32 huruf, angka, atau garis bawah.", "3 đến 32 chữ cái, chữ số hoặc dấu gạch dưới."],
  "Use 3–32 letters, numbers or underscores.": ["Gumamit ng 3–32 letra, numero o underscore.", "Gunakan 3–32 huruf, angka, atau garis bawah.", "Dùng 3–32 chữ cái, chữ số hoặc dấu gạch dưới."],
  "@{name} is your username.": ["@{name} ang username mo.", "@{name} adalah username kamu.", "@{name} là tên người dùng của bạn."],
  "@{name} is taken. Try another.": ["Kinuha na ang @{name}. Sumubok ng iba.", "@{name} sudah dipakai. Coba yang lain.", "@{name} đã có người dùng. Hãy thử tên khác."],
  "@{name} is available": ["Available ang @{name}", "@{name} tersedia", "@{name} có thể dùng"],
  "Checking @{name}…": ["Sinusuri ang @{name}…", "Memeriksa @{name}…", "Đang kiểm tra @{name}…"],
  "Claim": ["I-claim", "Klaim", "Nhận"],
  "@{name} is yours": ["Sa iyo na ang @{name}", "@{name} milikmu", "@{name} là của bạn"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  // Sign in (source `Arrive.tsx`)
  "@{name} invited you": ["Inimbitahan ka ni @{name}", "@{name} mengundangmu", "@{name} đã mời bạn"],
  "Signed in": ["Naka-sign in na", "Berhasil masuk", "Đã đăng nhập"],
  "Joined with @{name}'s link": ["Sumali gamit ang link ni @{name}", "Bergabung lewat tautan @{name}", "Đã tham gia bằng liên kết của @{name}"],
  "Cancel": ["Kanselahin", "Batal", "Hủy"],
  "Explore Salapi on Stellar. Read the": ["Tuklasin ang Salapi sa Stellar. Basahin ang", "Jelajahi Salapi di Stellar. Baca", "Khám phá Salapi trên Stellar. Đọc"],
  "terms": ["terms", "ketentuan", "điều khoản"],
  "and": ["at", "dan", "và"],
  "privacy": ["privacy", "privasi", "quyền riêng tư"],
  "information before using an account.": ["bago gumamit ng account.", "sebelum memakai akun.", "trước khi dùng tài khoản."],
  // Sign in with Google on this page (Google Identity Services); the redirect flow stays the fallback
  "Loading Google sign-in…": ["Nilo-load ang Google sign-in…", "Memuat login Google…", "Đang tải đăng nhập Google…"],
  "Signing you in…": ["Sina-sign in ka…", "Sedang memasukkan akunmu…", "Đang đăng nhập cho bạn…"],
  "Other way to sign in with Google": ["Ibang paraan ng pag-sign in gamit ang Google", "Cara lain masuk dengan Google", "Cách khác để đăng nhập bằng Google"],
  "Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.": [
    "Hindi gumagana ang Google sign-in sa browser ng app na ito. Buksan ang Salapi sa Chrome o Safari.",
    "Login Google tidak berfungsi di browser aplikasi ini. Buka Salapi di Chrome atau Safari.",
    "Đăng nhập Google không hoạt động trong trình duyệt của ứng dụng này. Hãy mở Salapi bằng Chrome hoặc Safari.",
  ],
  // Salapi's own Google button and its return page (/auth/google/callback)
  "Opening Google…": ["Binubuksan ang Google…", "Membuka Google…", "Đang mở Google…"],
  "Signed in — return to Salapi": ["Naka-sign in na — bumalik sa Salapi", "Berhasil masuk — kembali ke Salapi", "Đã đăng nhập — quay lại Salapi"],
  "Return to Salapi": ["Bumalik sa Salapi", "Kembali ke Salapi", "Quay lại Salapi"],
  "Sign-in cancelled": ["Kinansela ang pag-sign in", "Login dibatalkan", "Đã hủy đăng nhập"],
  "This sign-in request wasn't recognized. Start again from Salapi.": [
    "Hindi nakilala ang kahilingang ito na mag-sign in. Magsimula muli mula sa Salapi.",
    "Permintaan login ini tidak dikenali. Mulai lagi dari Salapi.",
    "Không nhận ra yêu cầu đăng nhập này. Hãy bắt đầu lại từ Salapi.",
  ],
  "Back to sign in": ["Bumalik sa pag-sign in", "Kembali ke halaman masuk", "Quay lại trang đăng nhập"],
  "You can close this tab and return to Salapi.": [
    "Maaari mo nang isara ang tab na ito at bumalik sa Salapi.",
    "Kamu bisa menutup tab ini dan kembali ke Salapi.",
    "Bạn có thể đóng thẻ này và quay lại Salapi.",
  ],
  // Wallet setup (source `Arrive.tsx`, `WalletSetup07`)
  "Finish wallet setup": ["Tapusin ang setup ng wallet", "Selesaikan penyiapan wallet", "Hoàn tất thiết lập ví"],
  "Your account needs a confirmed Stellar wallet before you can transact.": ["Kailangan ng account mo ng kumpirmadong Stellar wallet bago mag-transaksyon.", "Akunmu perlu wallet Stellar yang terkonfirmasi sebelum bisa bertransaksi.", "Tài khoản cần một ví Stellar đã xác nhận trước khi giao dịch."],
  "Wallet setup is not confirmed yet": ["Hindi pa kumpirmado ang setup ng wallet", "Penyiapan wallet belum terkonfirmasi", "Thiết lập ví chưa được xác nhận"],
  "Check your connection and retry, or sign in again. Your saved wallet will not be replaced.": ["Suriin ang koneksyon at subukan muli, o mag-sign in muli. Hindi papalitan ang naka-save mong wallet.", "Periksa koneksi lalu coba lagi, atau masuk kembali. Wallet tersimpanmu tidak akan diganti.", "Kiểm tra kết nối rồi thử lại, hoặc đăng nhập lại. Ví đã lưu của bạn sẽ không bị thay thế."],
  "Checking your wallet…": ["Sinusuri ang wallet mo…", "Memeriksa wallet kamu…", "Đang kiểm tra ví…"],
  "Wallet ready": ["Handa na ang wallet", "Wallet siap", "Ví đã sẵn sàng"],
  // How did you hear (source `Referral.tsx`, `Heard02`)
  "8 characters": ["8 karakter", "8 karakter", "8 ký tự"],
  "No one has this code. Check it and try again.": ["Walang may-ari ng code na ito. Suriin at subukan muli.", "Tidak ada yang punya kode ini. Periksa lalu coba lagi.", "Không ai có mã này. Hãy kiểm tra và thử lại."],
  "We couldn't load your answer. You can continue.": ["Hindi ma-load ang sagot mo. Puwede kang magpatuloy.", "Jawabanmu belum bisa dimuat. Kamu bisa lanjut.", "Không thể tải câu trả lời của bạn. Bạn có thể tiếp tục."],
  "Checking the code…": ["Sinusuri ang code…", "Memeriksa kode…", "Đang kiểm tra mã…"],
  // Home (source `Home08.tsx`)
  "Add money to send or withdraw.": ["Magdagdag ng pera para makapagpadala o maka-withdraw.", "Tambah uang untuk mengirim atau menarik.", "Nạp tiền để gửi hoặc rút."],
  "Loading price…": ["Kinukuha ang presyo…", "Memuat harga…", "Đang tải giá…"],
  "Loading market price…": ["Kinukuha ang presyo sa merkado…", "Memuat harga pasar…", "Đang tải giá thị trường…"],
  "Market price unavailable": ["Hindi available ang presyo sa merkado", "Harga pasar tidak tersedia", "Chưa có giá thị trường"],
  "Balance hidden": ["Nakatago ang balanse", "Saldo disembunyikan", "Đã ẩn số dư"],
  "Balance shown in {name}. Change": ["Ipinapakita ang balanse sa {name}. Palitan", "Saldo ditampilkan dalam {name}. Ganti", "Số dư hiển thị bằng {name}. Đổi"],
  "Your Testnet wallet": ["Ang Testnet wallet mo", "Wallet Testnet kamu", "Ví Testnet của bạn"],
  "Loading wallet balance": ["Kinukuha ang balanse ng wallet", "Memuat saldo wallet", "Đang tải số dư ví"],
  "Loading vault balance": ["Kinukuha ang balanse ng vault", "Memuat saldo vault", "Đang tải số dư quỹ"],
  // USDC on Home (USDC migration PR-12): the guest's pill while USDC rolls out [C25], a USDC wallet's network-fee line,
  // and the USDC an XLM wallet also holds [C10]. `{amount}` is the figure as Home prints it ("12.50", "0.42").
  // Short enough for one line in the guest pill at 320 and 360 px, a system fallback font included (review of #222).
  "Sign in to get 100 Testnet USDC": ["Mag-sign in: 100 Testnet USDC", "Masuk untuk 100 USDC Testnet", "Đăng nhập: 100 USDC Testnet"],
  "{amount} XLM for network fees": ["{amount} XLM para sa network fee", "{amount} XLM untuk biaya jaringan", "{amount} XLM cho phí mạng"],
  "Low: {amount} XLM for network fees": ["Mababa: {amount} XLM para sa network fee", "Rendah: {amount} XLM untuk biaya jaringan", "Sắp hết: {amount} XLM cho phí mạng"],
  "Network fee balance unavailable": ["Hindi makuha ang pambayad sa network fee", "Saldo biaya jaringan tidak tersedia", "Chưa đọc được số dư phí mạng"],
  "Network fee balance": ["Pambayad sa network fee", "Saldo biaya jaringan", "Số dư phí mạng"],
  "Also {amount} USDC": ["May {amount} USDC din", "Juga {amount} USDC", "Kèm {amount} USDC"],
  // The currency and Prices sheets (source `Home08.tsx`, `BottomSheet`)
  "Show balance in": ["Ipakita ang balance sa", "Tampilkan saldo dalam", "Hiển thị số dư bằng"],
  "Balance currency": ["Currency ng balance", "Mata uang saldo", "Đơn vị tiền của số dư"],
  "Prices": ["Mga presyo", "Harga", "Giá"],
  "Prices by": ["Presyo mula sa", "Harga dari", "Giá từ"],
  "Updated": ["Na-update", "Diperbarui", "Cập nhật"],
  "Unavailable": ["Hindi available", "Tidak tersedia", "Không khả dụng"],
  "Refresh prices": ["I-refresh ang presyo", "Segarkan harga", "Làm mới giá"],
  "Refreshing prices…": ["Nire-refresh ang presyo…", "Menyegarkan harga…", "Đang làm mới giá…"],
  "Refreshing · showing last known prices": ["Nire-refresh · huling alam na presyo ang ipinapakita", "Menyegarkan · menampilkan harga terakhir yang diketahui", "Đang làm mới · hiển thị giá gần nhất"],
  "Loading market prices…": ["Kinukuha ang mga presyo sa merkado…", "Memuat harga pasar…", "Đang tải giá thị trường…"],
  "Market prices unavailable": ["Hindi available ang mga presyo sa merkado", "Harga pasar tidak tersedia", "Chưa có giá thị trường"],
  "Last known prices · stale": ["Huling alam na presyo · luma na", "Harga terakhir yang diketahui · usang", "Giá gần nhất · đã cũ"],
  "Current market prices": ["Kasalukuyang presyo sa merkado", "Harga pasar saat ini", "Giá thị trường hiện tại"],
  "Your balance is Circle-issued Testnet USDC, shown exactly. Local currency values are estimates. Stellar network fees are paid in XLM. Testnet assets have no monetary value. Quotes refresh every 60 seconds while this app is visible.": [
    "Testnet USDC na inisyu ng Circle ang balanse mo, eksaktong ipinapakita. Tantiya lang ang halaga sa lokal na pera. XLM ang pambayad sa network fee ng Stellar. Walang halagang pera ang mga Testnet asset. Nire-refresh ang presyo kada 60 segundo habang nakabukas ang app.",
    "Saldomu adalah USDC Testnet terbitan Circle, ditampilkan persis. Nilai mata uang lokal hanyalah perkiraan. Biaya jaringan Stellar dibayar dengan XLM. Aset Testnet tidak punya nilai uang. Harga diperbarui setiap 60 detik selama aplikasi ini terlihat.",
    "Số dư của bạn là USDC Testnet do Circle phát hành, hiển thị chính xác. Giá trị tiền địa phương chỉ là ước tính. Phí mạng Stellar được trả bằng XLM. Tài sản Testnet không có giá trị tiền tệ. Giá được làm mới mỗi 60 giây khi ứng dụng đang hiển thị.",
  ],
  "The USDC this wallet holds is shown exactly. Other USDC and local currency values are estimates of its Testnet XLM. Testnet XLM and Testnet USDC have no monetary value. Quotes refresh every 60 seconds while this app is visible.": [
    "Eksaktong ipinapakita ang USDC na laman ng wallet na ito. Tantiya ng Testnet XLM nito ang ibang halaga sa USDC at lokal na pera. Walang halagang pera ang Testnet XLM at Testnet USDC. Nire-refresh ang presyo kada 60 segundo habang nakabukas ang app.",
    "USDC yang ada di wallet ini ditampilkan persis. Nilai USDC lain dan mata uang lokal adalah perkiraan dari XLM Testnet-nya. XLM Testnet dan USDC Testnet tidak punya nilai uang. Harga diperbarui setiap 60 detik selama aplikasi ini terlihat.",
    "USDC mà ví này đang giữ được hiển thị chính xác. Các giá trị USDC khác và tiền địa phương là ước tính từ XLM Testnet của ví. XLM Testnet và USDC Testnet không có giá trị tiền tệ. Giá được làm mới mỗi 60 giây khi ứng dụng đang hiển thị.",
  ],
  "USDC and local currency values are estimates. This wallet holds Testnet XLM, not USDC; Testnet XLM has no monetary value. Quotes refresh every 60 seconds while this app is visible.": ["Tantiya lang ang halaga sa USDC at lokal na pera. Testnet XLM ang laman ng wallet na ito, hindi USDC; walang halagang pera ang Testnet XLM. Nire-refresh ang presyo kada 60 segundo habang nakabukas ang app.", "Nilai USDC dan mata uang lokal hanyalah perkiraan. Wallet ini berisi XLM Testnet, bukan USDC; XLM Testnet tidak punya nilai uang. Harga diperbarui setiap 60 detik selama aplikasi ini terlihat.", "Giá trị USDC và tiền địa phương chỉ là ước tính. Ví này giữ XLM Testnet, không phải USDC; XLM Testnet không có giá trị tiền tệ. Giá được làm mới mỗi 60 giây khi ứng dụng đang hiển thị."],
  // The cause peek (source `CausePeek.tsx`)
  // The cause's own Donate button: Tagalog says "Mag-donate" here, "Donate" on the tab bar (source `TabBar.tsx`).
  "Donate": ["Mag-donate", "Donasi", "Quyên góp"],
  "Full page": ["Buong pahina", "Halaman penuh", "Toàn trang"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "{n} of {count}": ["{n} sa {count}", "{n} dari {count}", "{n} trên {count}"],
  "{amount} XLM raised": ["{amount} XLM ang nalikom", "{amount} XLM terkumpul", "Đã quyên góp {amount} XLM"],
  "Goal {amount} XLM": ["Target {amount} XLM", "Target {amount} XLM", "Mục tiêu {amount} XLM"],
  // A USDC cause, or an earlier XLM cause once public lists read in dollars: "$12.50 raised", "Goal $100.00".
  "{amount} raised": ["{amount} ang nalikom", "{amount} terkumpul", "Đã quyên góp {amount}"],
  "Goal {amount}": ["Target {amount}", "Target {amount}", "Mục tiêu {amount}"],
  "{count} donors this week": ["{count} donor ngayong linggo", "{count} donatur minggu ini", "{count} người ủng hộ tuần này"],
  "1 donor this week": ["1 donor ngayong linggo", "1 donatur minggu ini", "1 người ủng hộ tuần này"],
  "Ends today": ["Magtatapos ngayong araw", "Berakhir hari ini", "Kết thúc hôm nay"],
  "The story, activity and proof are on the cause's full page.": ["Nasa buong pahina ng fundraiser ang kuwento, aktibidad at patunay.", "Cerita, aktivitas, dan bukti ada di halaman penuh galang dana.", "Câu chuyện, hoạt động và bằng chứng nằm trên trang đầy đủ của mục đích."],
} as const;

export type EntryPhrase = keyof typeof ENTRY_COPY;

/** The phrase in `locale`, with `{name}`-style holes filled. English returns the key. */
export function entryCopy(locale: Locale | undefined, phrase: EntryPhrase, vars: Record<string, string | number> = {}): string {
  const row = ENTRY_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
