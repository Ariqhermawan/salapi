import type { Locale } from "./config";

/** Home and the entry flows (Sign in, wallet setup, How did you hear, username, the cause peek), v4.2.
 *  English is the key; each row is [Tagalog, Indonesian, Vietnamese]. `{name}`, `{n}`, `{count}` and `{amount}`
 *  are filled by `entryCopy`. Words already in another dictionary are read from there, not copied here. */
export const ENTRY_COPY = {
  // Username (source `Username06.tsx`)
  "Choose a username": ["Pumili ng username", "Pilih username", "Chọn tên người dùng"],
  "People send you money by this name.": ["Ito ang name na gagamitin ng iba para padalhan ka ng pera.", "Orang lain kirim uang ke kamu pakai nama ini.", "Mọi người gửi tiền cho bạn bằng tên này."],
  "You need a username to receive money. People send to it by name.": ["Kailangan mo ng username para maka-receive ng pera. Dito ka nila papadalhan.", "Kamu perlu username untuk terima uang. Orang lain kirim ke kamu lewat nama ini.", "Bạn cần tên người dùng để nhận tiền. Mọi người sẽ chuyển cho bạn qua tên này."],
  "You can't change your username after you claim it.": ["Hindi mo na mapapalitan ang username kapag na-claim mo na.", "Username tidak bisa diganti setelah diklaim.", "Sau khi đăng ký, bạn không thể đổi tên người dùng."],
  "Username": ["Username", "Username", "Tên người dùng"],
  "username": ["username", "username", "tên người dùng"],
  "3 to 32 letters, numbers or underscores.": ["3 hanggang 32 letra, numero o underscore.", "3 sampai 32 huruf, angka, atau garis bawah.", "3 đến 32 chữ cái, chữ số hoặc dấu gạch dưới."],
  "Use 3–32 letters, numbers or underscores.": ["Gumamit ng 3–32 letra, numero o underscore.", "Gunakan 3–32 huruf, angka, atau garis bawah.", "Dùng 3–32 chữ cái, chữ số hoặc dấu gạch dưới."],
  "@{name} is your username.": ["@{name} ang username mo.", "@{name} jadi username kamu.", "@{name} là tên người dùng của bạn."],
  "@{name} is taken. Try another.": ["May gumagamit na ng @{name}. Subukan ang iba.", "@{name} sudah dipakai. Coba yang lain.", "@{name} đã có người dùng. Hãy thử tên khác nhé."],
  "@{name} is available": ["Available ang @{name}", "@{name} bisa dipakai", "Bạn có thể dùng @{name}"],
  "Checking @{name}…": ["Chine-check ang @{name}…", "Memeriksa @{name}…", "Đang kiểm tra @{name}…"],
  "Claim": ["I-claim", "Klaim", "Đăng ký"],
  // Home's popup (components/UsernameHomeSheet.tsx)
  "Not now": ["Hindi muna", "Nanti saja", "Để sau"],
  "@{name} is yours": ["Sa iyo na ang @{name}", "@{name} sekarang milik kamu", "@{name} là của bạn"],
  "Back": ["Bumalik", "Kembali", "Quay lại"],
  // Sign in (source `Arrive.tsx`)
  "@{name} invited you": ["In-invite ka ni @{name}", "@{name} mengundang kamu", "@{name} đã mời bạn"],
  "Signed in": ["Naka-sign in na", "Berhasil masuk", "Đã đăng nhập"],
  "Joined with @{name}'s link": ["Sumali gamit ang link ni @{name}", "Gabung lewat link @{name}", "Đã tham gia bằng liên kết của @{name}"],
  "Cancel": ["I-cancel", "Batal", "Hủy"],
  "Sign in to Salapi": ["Mag-sign in sa Salapi", "Masuk ke Salapi", "Đăng nhập vào Salapi"],
  "Help causes like these, with a receipt for every donation.": ["Tumulong sa mga cause na tulad nito, may resibo ang bawat donasyon.", "Bantu galang dana seperti ini, dengan struk untuk setiap donasi.", "Giúp những chiến dịch như thế này, mỗi khoản quyên góp đều có biên nhận."],
  "Help a cause, with a receipt for every donation.": ["Tumulong sa isang cause, may resibo ang bawat donasyon.", "Bantu galang dana, dengan struk untuk setiap donasi.", "Giúp một chiến dịch, mỗi khoản quyên góp đều có biên nhận."],
  "Terms": ["Terms", "Ketentuan", "Điều khoản"],
  "Privacy": ["Privacy", "Privasi", "Quyền riêng tư"],
  // Sign in with Google on this page (Google Identity Services); the redirect flow stays the fallback
  "Loading Google sign-in…": ["Nilo-load ang Google sign-in…", "Membuka login Google…", "Đang tải đăng nhập Google…"],
  "Signing you in…": ["Sina-sign in ka na…", "Sedang masuk…", "Đang đăng nhập cho bạn…"],
  "Other way to sign in with Google": ["Ibang paraan para mag-sign in sa Google", "Cara lain masuk dengan Google", "Cách khác để đăng nhập bằng Google"],
  "Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.": [
    "Hindi gumagana ang Google sign-in sa in-app browser na ito. Buksan ang Salapi sa Chrome o Safari.",
    "Login Google nggak jalan di browser aplikasi ini. Buka Salapi di Chrome atau Safari, ya.",
    "Đăng nhập Google không hoạt động trong trình duyệt của ứng dụng này. Hãy mở Salapi bằng Chrome hoặc Safari.",
  ],
  // Salapi's own Google button and its return page (/auth/google/callback)
  "Opening Google…": ["Binubuksan ang Google…", "Membuka Google…", "Đang mở Google…"],
  // Chrome's own account sheet behind that button (guide section 8b): closed once, then closed again or failed
  "Google's account list closed. Tap Continue with Google to choose an account again.": [
    "Nagsara ang listahan ng Google account. I-tap ang Tumuloy gamit ang Google para pumili ulit ng account.",
    "Pilihan akun Google tertutup. Ketuk Lanjutkan dengan Google untuk pilih akun lagi.",
    "Danh sách tài khoản Google đã đóng. Nhấn Tiếp tục với Google để chọn lại tài khoản.",
  ],
  "Google's account list closed or didn't finish. Tap Continue with Google again to continue on Google's page.": [
    "Nagsara o hindi natapos ang listahan ng Google account. I-tap ulit ang Tumuloy gamit ang Google para tumuloy sa page ng Google.",
    "Pilihan akun Google tertutup atau belum berhasil. Ketuk Lanjutkan dengan Google lagi untuk lanjut di halaman Google.",
    "Danh sách tài khoản Google đã đóng hoặc chưa hoàn tất. Nhấn Tiếp tục với Google lần nữa để tiếp tục trên trang của Google.",
  ],
  "Signed in — return to Salapi": ["Naka-sign in na — bumalik sa Salapi", "Berhasil masuk — kembali ke Salapi", "Đã đăng nhập — quay lại Salapi"],
  "Return to Salapi": ["Bumalik sa Salapi", "Kembali ke Salapi", "Quay lại Salapi"],
  "Sign-in cancelled": ["Na-cancel ang sign in", "Login dibatalkan", "Đã hủy đăng nhập"],
  "This sign-in request wasn't recognized. Start again from Salapi.": [
    "Hindi namin makilala ang sign-in request na ito. Magsimula ulit sa Salapi.",
    "Permintaan login ini tidak dikenali. Mulai lagi dari Salapi.",
    "Không nhận ra yêu cầu đăng nhập này. Hãy bắt đầu lại từ Salapi.",
  ],
  "Back to sign in": ["Bumalik sa sign in", "Kembali ke halaman masuk", "Quay lại trang đăng nhập"],
  "You can close this tab and return to Salapi.": [
    "Pwede mo nang isara ang tab na ito at bumalik sa Salapi.",
    "Kamu bisa menutup tab ini dan kembali ke Salapi.",
    "Bạn có thể đóng thẻ này và quay lại Salapi.",
  ],
  // Wallet setup (source `Arrive.tsx`, `WalletSetup07`)
  "Finish wallet setup": ["Tapusin ang setup ng wallet", "Selesaikan penyiapan wallet", "Hoàn tất thiết lập ví"],
  "Your account needs a confirmed Stellar wallet before you can transact.": ["Kailangan ng confirmed na Stellar wallet ang account mo bago ka makapag-transact.", "Akun kamu perlu wallet Stellar yang sudah terkonfirmasi sebelum bisa transaksi.", "Tài khoản của bạn cần một ví Stellar đã xác nhận trước khi giao dịch."],
  "Wallet setup is not confirmed yet": ["Hindi pa confirmed ang wallet setup", "Penyiapan wallet belum terkonfirmasi", "Thiết lập ví chưa được xác nhận"],
  "Check your connection and retry, or sign in again. Your saved wallet will not be replaced.": ["I-check ang connection mo at subukan ulit, o mag-sign in ulit. Hindi papalitan ang naka-save mong wallet.", "Cek koneksi kamu lalu coba lagi, atau masuk ulang. Wallet kamu yang tersimpan nggak akan diganti.", "Kiểm tra kết nối rồi thử lại, hoặc đăng nhập lại. Ví đã lưu của bạn sẽ không bị thay thế."],
  "Checking your wallet…": ["Chine-check ang wallet mo…", "Memeriksa wallet kamu…", "Đang kiểm tra ví…"],
  "Wallet ready": ["Handa na ang wallet", "Wallet sudah siap", "Ví đã sẵn sàng"],
  // How did you hear (source `Referral.tsx`, `Heard02`)
  "8 characters": ["8 karakter", "8 karakter", "8 ký tự"],
  "No one has this code. Check it and try again.": ["Walang may-ari ng code na ito. I-check at subukan ulit.", "Kode ini nggak ditemukan. Cek lagi, lalu coba ulang.", "Mã này không tồn tại. Vui lòng kiểm tra và thử lại."],
  "We couldn't load your answer. You can continue.": ["Hindi ma-load ang sagot mo. Pwede ka nang tumuloy.", "Jawabanmu belum bisa dimuat. Kamu bisa lanjut.", "Chưa tải được câu trả lời của bạn. Bạn vẫn có thể tiếp tục."],
  "Checking the code…": ["Chine-check ang code…", "Memeriksa kode…", "Đang kiểm tra mã…"],
  // Home (source `Home08.tsx`)
  "Add money to send or withdraw.": ["Mag-top up para makapag-send o maka-withdraw.", "Isi saldo dulu untuk kirim atau tarik dana.", "Nạp tiền để chuyển hoặc rút."],
  "Loading price…": ["Kinukuha ang price…", "Memuat harga…", "Đang tải giá…"],
  "Loading market price…": ["Kinukuha ang presyo sa merkado…", "Memuat harga pasar…", "Đang tải giá thị trường…"],
  "Market price unavailable": ["Hindi available ang presyo sa merkado", "Harga pasar tidak tersedia", "Chưa có giá thị trường"],
  "Balance hidden": ["Nakatago ang balance", "Saldo disembunyikan", "Đã ẩn số dư"],
  "Balance shown in {name}. Change": ["Ipinapakita ang balanse sa {name}. Palitan", "Saldo ditampilkan dalam {name}. Ganti", "Số dư hiển thị bằng {name}. Đổi"],
  "Your Testnet wallet": ["Ang Testnet wallet mo", "Wallet Testnet kamu", "Ví Testnet của bạn"],
  "Loading wallet balance": ["Kinukuha ang wallet balance", "Memuat saldo wallet", "Đang tải số dư ví"],
  // USDC on Home (USDC migration PR-12): the guest's pill while USDC rolls out [C25], a USDC wallet's second line,
  // and the USDC an XLM wallet also holds [C10]. `{amount}` is the figure as Home prints it ("12.50", "0.42").
  // Short enough for one line in the guest pill at 320 and 360 px, a system fallback font included (review of #222).
  "Sign in to get 100 Testnet USDC": ["Mag-sign in: 100 Testnet USDC", "Masuk untuk 100 USDC Testnet", "Đăng nhập: 100 USDC Testnet"],
  // A USDC wallet names no XLM (owner decision, 7 Dec 2026): the line is the asset, or, below 1 XLM for network fees, a
  // warning that sends the user to support, never to get XLM.
  "Testnet USDC · no real value": ["Testnet USDC · hindi totoong pera", "USDC Testnet · bukan uang sungguhan", "USDC Testnet · không phải tiền thật"],
  "Network fees are running low. Contact Salapi support.": ["Paubos na ang pambayad sa network fee. I-contact ang Salapi support.", "Dana untuk biaya jaringan hampir habis. Hubungi tim support Salapi.", "Quỹ trả phí mạng sắp hết. Vui lòng liên hệ bộ phận hỗ trợ Salapi."],
  "Also {amount} USDC": ["May {amount} USDC din", "Plus {amount} USDC", "Kèm {amount} USDC"],
  // The currency and Prices sheets (source `Home08.tsx`, `BottomSheet`)
  "Show balance in": ["Ipakita ang balance sa", "Tampilkan saldo dalam", "Hiển thị số dư bằng"],
  "Balance currency": ["Currency ng balance", "Mata uang saldo", "Đơn vị tiền của số dư"],
  "Prices": ["Mga presyo", "Harga", "Giá"],
  "Prices by": ["Presyo mula sa", "Harga dari", "Giá từ"],
  "Updated": ["Na-update", "Diperbarui", "Cập nhật"],
  "Unavailable": ["Hindi available", "Tidak tersedia", "Không khả dụng"],
  "Refresh prices": ["I-refresh ang presyo", "Refresh harga", "Làm mới giá"],
  "Refreshing prices…": ["Nire-refresh ang presyo…", "Lagi refresh harga…", "Đang làm mới giá…"],
  "Refreshing · showing last known prices": ["Nire-refresh · huling presyo muna ang nakikita", "Lagi refresh · ini harga terakhir yang ada", "Đang làm mới · hiển thị giá gần nhất"],
  "Loading market prices…": ["Kinukuha ang mga presyo sa merkado…", "Memuat harga pasar…", "Đang tải giá thị trường…"],
  "Market prices unavailable": ["Hindi available ang mga presyo sa merkado", "Harga pasar tidak tersedia", "Chưa có giá thị trường"],
  "Last known prices · stale": ["Huling presyo · luma na", "Harga terakhir · belum diperbarui", "Giá gần nhất · đã cũ"],
  "Current market prices": ["Kasalukuyang presyo sa merkado", "Harga pasar saat ini", "Giá thị trường hiện tại"],
  "Your balance is Circle-issued Testnet USDC, shown exactly. Local currency values are estimates. Testnet assets have no monetary value. Quotes refresh every 60 seconds while this app is visible.": [
    "Circle-issued Testnet USDC ang balance mo, at eksakto ang pinapakita. Tantiya lang ang halaga sa local currency. Hindi totoong pera ang Testnet assets. Nire-refresh ang presyo kada 60 segundo habang bukas ang app.",
    "Saldo kamu adalah USDC Testnet dari Circle dan ditampilkan persis. Nilai mata uang lokal cuma perkiraan. Aset Testnet bukan uang sungguhan. Harga diperbarui tiap 60 detik selama aplikasi terbuka.",
    "Số dư của bạn là USDC Testnet do Circle phát hành, hiển thị chính xác. Giá trị theo tiền địa phương chỉ là ước tính. Tài sản Testnet không phải tiền thật. Giá được cập nhật mỗi 60 giây khi bạn đang mở ứng dụng.",
  ],
  "The USDC this wallet holds is shown exactly. Other USDC and local currency values are estimates of its Testnet XLM. Testnet XLM and Testnet USDC have no monetary value. Quotes refresh every 60 seconds while this app is visible.": [
    "Eksakto ang pinapakitang USDC na laman ng wallet na ito. Tantiya lang mula sa Testnet XLM nito ang ibang halaga sa USDC at local currency. Hindi totoong pera ang Testnet XLM at Testnet USDC. Nire-refresh ang presyo kada 60 segundo habang bukas ang app.",
    "USDC di wallet ini ditampilkan persis. Nilai USDC lainnya dan mata uang lokal cuma perkiraan dari XLM Testnet-nya. XLM Testnet dan USDC Testnet bukan uang sungguhan. Harga diperbarui tiap 60 detik selama aplikasi terbuka.",
    "Số USDC trong ví này được hiển thị chính xác. Các giá trị USDC khác và tiền địa phương là ước tính từ XLM Testnet của ví. XLM Testnet và USDC Testnet không phải tiền thật. Giá được cập nhật mỗi 60 giây khi bạn đang mở ứng dụng.",
  ],
  "USDC and local currency values are estimates. This wallet holds Testnet XLM, not USDC; Testnet XLM has no monetary value. Quotes refresh every 60 seconds while this app is visible.": ["Tantiya lang ang halaga sa USDC at lokal na pera. Testnet XLM ang laman ng wallet na ito, hindi USDC; walang halagang pera ang Testnet XLM. Nire-refresh ang presyo kada 60 segundo habang nakabukas ang app.", "Nilai USDC dan mata uang lokal hanyalah perkiraan. Wallet ini berisi XLM Testnet, bukan USDC; XLM Testnet tidak punya nilai uang. Harga diperbarui setiap 60 detik selama aplikasi ini terlihat.", "Giá trị USDC và tiền địa phương chỉ là ước tính. Ví này giữ XLM Testnet, không phải USDC; XLM Testnet không có giá trị tiền tệ. Giá được làm mới mỗi 60 giây khi ứng dụng đang hiển thị."],
  // The cause peek (source `CausePeek.tsx`)
  // The cause's own Donate button: Tagalog says "Mag-donate" here, "Donate" on the tab bar (source `TabBar.tsx`).
  "Donate": ["Mag-donate", "Donasi", "Quyên góp"],
  "Full page": ["Buong page", "Halaman lengkap", "Trang đầy đủ"],
  "Close": ["Isara", "Tutup", "Đóng"],
  "{n} of {count}": ["{n} sa {count}", "{n} dari {count}", "{n} trên {count}"],
  "Next photo": ["Susunod na photo", "Foto berikutnya", "Ảnh tiếp theo"],
  "Photo {n} of {total}": ["Photo {n} sa {total}", "Foto {n} dari {total}", "Ảnh {n}/{total}"],
  "Video, {n} of {total}": ["Video, {n} sa {total}", "Video, {n} dari {total}", "Video, {n}/{total}"],
  "{amount} XLM raised": ["{amount} XLM ang nalikom", "{amount} XLM terkumpul", "Đã quyên góp {amount} XLM"],
  "Goal {amount} XLM": ["Target {amount} XLM", "Target {amount} XLM", "Mục tiêu {amount} XLM"],
  // A USDC cause, or an earlier XLM cause once public lists read in dollars: "$12.50 raised", "Goal $100.00".
  "{amount} raised": ["{amount} ang nalikom", "{amount} terkumpul", "Đã quyên góp {amount}"],
  "Goal {amount}": ["Target {amount}", "Target {amount}", "Mục tiêu {amount}"],
  "{count} donors this week": ["{count} donor ngayong linggo", "{count} donatur minggu ini", "{count} người ủng hộ tuần này"],
  "1 donor this week": ["1 donor ngayong linggo", "1 donatur minggu ini", "1 người ủng hộ tuần này"],
  "Ends today": ["Matatapos na ngayong araw", "Berakhir hari ini", "Kết thúc hôm nay"],
} as const;

export type EntryPhrase = keyof typeof ENTRY_COPY;

/** The phrase in `locale`, with `{name}`-style holes filled. English returns the key. */
export function entryCopy(locale: Locale | undefined, phrase: EntryPhrase, vars: Record<string, string | number> = {}): string {
  const row = ENTRY_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
