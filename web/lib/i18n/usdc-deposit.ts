import type { Locale } from "./config";

const en = {
  methods: "Choose how to add funds", provider: "Payment provider", faucet: "USDC Testnet faucet", deposit: "Receive USDC", paymentMethods: "Payment methods",
  eyebrow: "FROM AN EXTERNAL WALLET", title: "Your wallet. Your address.", intro: "Receive Circle-issued USDC directly into your Stellar Testnet wallet.",
  warning: "Stellar Testnet only. Receive Circle-issued USDC on Testnet. Testnet tokens have no monetary value.",
  previewTitle: "Preview, not a deposit address", previewBody: "This is an example wallet, not your personal wallet. Do not send assets here. Your address and USDC payment QR are available after sign-in.",
  sampleAddress: "Example address", address: "Your public wallet address", scan: "USDC payment request for Stellar Testnet", qrHint: "The QR requests Circle-issued USDC on Stellar Testnet. Check the asset and network in the sending wallet.",
  copy: "Copy address", copied: "Address copied", copyError: "Could not copy. Select and copy the full address above manually.",
  unavailable: "Your wallet address is unavailable", unavailableBody: "Sign in with the account that owns the wallet, then retry. No shared demo wallet is used for deposits.",
  loadError: "Could not load your wallet. Retry before sending anything.", loading: "Loading your wallet...", retry: "Refresh wallet", signin: "Sign in", history: "View transaction history", explorer: "Check on Stellar Explorer",
  network: "Network", asset: "Asset", codeTitle: "What the code holds", addressTab: "Address", memo: "Memo", memoNotRequired: "Not required", memoValue: "No memo · your address identifies your wallet", memoHint: "This address belongs to your account alone, so no memo is needed to match your transfer.",
  stepsTitle: "Before you send", step1: "Choose Stellar Testnet in the sending wallet. Only XLM and USDC on Stellar Testnet arrive here.", step2: "Copy the full address or scan the QR. Compare the address before confirming.", step3: "After the transaction is confirmed on-chain, check Activity. Opening this page does not credit your balance.",
  inactive: "USDC arrives only after you enable it for this wallet. Enabling it makes no transfer. XLM needs no setup.",
  // A USDC viewer sees no XLM (owner decision, 7 Dec 2026).
  step1Usdc: "Choose Stellar Testnet in the sending wallet and send only USDC.", inactiveUsdc: "USDC arrives only after you enable it for this wallet. Enabling it makes no transfer.", authorizationBlocked: "Circle has not authorized this wallet’s USDC trustline. This wallet cannot send or receive Circle USDC on Testnet. Use another wallet or contact support.", gotIt: "Got it", enable: "Enable USDC", enabling: "Enabling USDC…", enabled: "USDC is enabled for this wallet.",
};

type DepositCopy = typeof en;
export const USDC_DEPOSIT_COPY: Record<Locale, DepositCopy> = {
  en,
  id: {
    methods: "Pilih cara menambah dana", provider: "Provider pembayaran", faucet: "Faucet USDC Testnet", deposit: "Terima USDC", paymentMethods: "Metode pembayaran",
    eyebrow: "DARI WALLET EKSTERNAL", title: "Wallet Anda. Alamat Anda.", intro: "Terima USDC yang diterbitkan Circle langsung ke wallet Stellar Testnet Anda.",
    warning: "Khusus Stellar Testnet. Terima USDC yang diterbitkan Circle di Testnet. Token Testnet tidak memiliki nilai uang.",
    previewTitle: "Preview, bukan alamat deposit", previewBody: "Ini wallet contoh, bukan wallet pribadi Anda. Jangan kirim aset ke sini. Alamat dan QR pembayaran USDC tersedia setelah masuk.",
    sampleAddress: "Alamat contoh", address: "Alamat publik wallet Anda", scan: "Permintaan pembayaran USDC untuk Stellar Testnet", qrHint: "QR meminta USDC Circle di Stellar Testnet. Periksa aset dan jaringan di wallet pengirim.",
    copy: "Salin alamat", copied: "Alamat disalin", copyError: "Tidak bisa menyalin. Pilih dan salin alamat lengkap di atas secara manual.",
    unavailable: "Alamat wallet Anda belum tersedia", unavailableBody: "Masuk dengan akun pemilik wallet lalu coba lagi. Deposit tidak menggunakan wallet demo bersama.",
    loadError: "Wallet tidak berhasil dimuat. Coba lagi sebelum mengirim apa pun.", loading: "Memuat wallet...", retry: "Muat ulang wallet", signin: "Masuk", history: "Lihat riwayat transaksi", explorer: "Periksa di Stellar Explorer",
    network: "Jaringan", asset: "Aset", codeTitle: "Isi kode", addressTab: "Alamat", memo: "Memo", memoNotRequired: "Tidak wajib", memoValue: "Tanpa memo · alamat ini mengenali wallet Anda", memoHint: "Alamat ini hanya milik akun Anda, jadi memo tidak diperlukan untuk mencocokkan transfer Anda.",
    stepsTitle: "Sebelum mengirim", step1: "Pilih Stellar Testnet di wallet pengirim. Hanya XLM dan USDC di Stellar Testnet yang masuk ke sini.", step2: "Salin alamat lengkap atau pindai QR. Cocokkan alamat sebelum konfirmasi.", step3: "Setelah transaksi terkonfirmasi on-chain, periksa Aktivitas. Membuka halaman ini tidak menambah saldo Anda.",
    inactive: "USDC baru bisa masuk setelah Anda mengaktifkannya untuk wallet ini. Mengaktifkannya tidak mengirim dana. XLM tidak perlu diatur.",
    step1Usdc: "Pilih Stellar Testnet di wallet pengirim dan kirim hanya USDC.", inactiveUsdc: "USDC baru bisa masuk setelah Anda mengaktifkannya untuk wallet ini. Mengaktifkannya tidak mengirim dana.", authorizationBlocked: "Circle belum mengizinkan trustline USDC di wallet ini. Wallet ini tidak dapat mengirim atau menerima USDC Circle di Testnet. Gunakan wallet lain atau hubungi dukungan.", gotIt: "Mengerti", enable: "Aktifkan USDC", enabling: "Mengaktifkan USDC…", enabled: "USDC diaktifkan untuk wallet ini.",
  },
  tl: {
    methods: "Pumili kung paano magdagdag", provider: "Payment provider", faucet: "USDC Testnet faucet", deposit: "Tumanggap ng USDC", paymentMethods: "Mga paraan ng pagbabayad",
    eyebrow: "MULA SA EXTERNAL WALLET", title: "Wallet mo. Address mo.", intro: "Tumanggap ng Circle-issued USDC direkta sa iyong Stellar Testnet wallet.",
    warning: "Stellar Testnet lang. Tumanggap lamang ng Circle-issued USDC sa Testnet. Walang halagang pera ang mga Testnet token.",
    previewTitle: "Preview, hindi deposit address", previewBody: "Halimbawang wallet ito, hindi ang personal mong wallet. Huwag magpadala rito. Makikita ang address at USDC payment QR pagkatapos mag-sign in.",
    sampleAddress: "Halimbawang address", address: "Public wallet address mo", scan: "USDC payment request para sa Stellar Testnet", qrHint: "Humihingi ang QR ng Circle-issued USDC sa Stellar Testnet. Suriin ang asset at network sa wallet na magpapadala.",
    copy: "Kopyahin ang address", copied: "Nakopya ang address", copyError: "Hindi makopya. Piliin at kopyahin nang manu-mano ang buong address sa itaas.",
    unavailable: "Hindi available ang wallet address mo", unavailableBody: "Mag-sign in sa account na may-ari ng wallet at subukan muli. Hindi ginagamit ang shared demo wallet para sa deposit.",
    loadError: "Hindi ma-load ang wallet mo. Subukan muli bago magpadala.", loading: "Nilo-load ang wallet mo...", retry: "I-refresh ang wallet", signin: "Mag-sign in", history: "Tingnan ang transaction history", explorer: "Suriin sa Stellar Explorer",
    network: "Network", asset: "Asset", codeTitle: "Ano ang laman ng code", addressTab: "Address", memo: "Memo", memoNotRequired: "Hindi kailangan", memoValue: "Walang memo · kinikilala ng address mo ang wallet mo", memoHint: "Sa account mo lang ang address na ito, kaya hindi kailangan ng memo para maitugma ang transfer mo.",
    stepsTitle: "Bago ka magpadala", step1: "Piliin ang Stellar Testnet sa wallet na magpapadala. XLM at USDC lang sa Stellar Testnet ang dumarating dito.", step2: "Kopyahin ang buong address o i-scan ang QR. Itugma ang address bago kumpirmahin.", step3: "Kapag confirmed na on-chain, tingnan ang Activity. Hindi nadadagdagan ang balanse mo sa pagbukas ng page na ito.",
    inactive: "Dumarating lang ang USDC kapag in-enable mo ito para sa wallet na ito. Walang ililipat kapag in-enable ito. Walang setup ang XLM.",
    step1Usdc: "Piliin ang Stellar Testnet sa wallet na magpapadala at USDC lang ang ipadala.", inactiveUsdc: "Dumarating lang ang USDC kapag in-enable mo ito para sa wallet na ito. Walang ililipat kapag in-enable ito.", authorizationBlocked: "Hindi pinahintulutan ng Circle ang USDC trustline ng wallet na ito. Hindi makakapagpadala o makakatanggap ang wallet na ito ng Circle USDC sa Testnet. Gumamit ng ibang wallet o makipag-ugnayan sa support.", gotIt: "Naiintindihan ko", enable: "I-enable ang USDC", enabling: "Ini-enable ang USDC…", enabled: "Enabled na ang USDC para sa wallet na ito.",
  },
  vi: {
    methods: "Chọn cách thêm tiền", provider: "Nhà cung cấp thanh toán", faucet: "Faucet USDC Testnet", deposit: "Nhận USDC", paymentMethods: "Phương thức thanh toán",
    eyebrow: "TỪ VÍ BÊN NGOÀI", title: "Ví của bạn. Địa chỉ của bạn.", intro: "Nhận USDC do Circle phát hành trực tiếp vào ví Stellar Testnet của bạn.",
    warning: "Chỉ dùng Stellar Testnet. Chỉ nhận USDC do Circle phát hành trên Testnet. Token Testnet không có giá trị tiền tệ.",
    previewTitle: "Bản xem trước, không phải địa chỉ nạp", previewBody: "Đây là ví ví dụ, không phải ví cá nhân của bạn. Không gửi tài sản đến đây. Địa chỉ và mã QR thanh toán USDC sẽ có sau khi đăng nhập.",
    sampleAddress: "Địa chỉ ví dụ", address: "Địa chỉ ví công khai của bạn", scan: "Yêu cầu thanh toán USDC trên Stellar Testnet", qrHint: "Mã QR yêu cầu USDC do Circle phát hành trên Stellar Testnet. Kiểm tra tài sản và mạng trong ví gửi.",
    copy: "Sao chép địa chỉ", copied: "Đã sao chép địa chỉ", copyError: "Không thể sao chép. Chọn và sao chép thủ công toàn bộ địa chỉ bên trên.",
    unavailable: "Địa chỉ ví của bạn chưa khả dụng", unavailableBody: "Đăng nhập bằng tài khoản sở hữu ví rồi thử lại. Không dùng ví demo chung để nạp.",
    loadError: "Không tải được ví. Thử lại trước khi gửi.", loading: "Đang tải ví...", retry: "Làm mới ví", signin: "Đăng nhập", history: "Xem lịch sử giao dịch", explorer: "Kiểm tra trên Stellar Explorer",
    network: "Mạng", asset: "Tài sản", codeTitle: "Mã QR chứa gì", addressTab: "Địa chỉ", memo: "Memo", memoNotRequired: "Không bắt buộc", memoValue: "Không có memo · địa chỉ xác định ví của bạn", memoHint: "Địa chỉ này chỉ thuộc tài khoản của bạn, vì vậy không cần memo để khớp giao dịch.",
    stepsTitle: "Trước khi gửi", step1: "Chọn Stellar Testnet trong ví gửi. Chỉ XLM và USDC trên Stellar Testnet đến được đây.", step2: "Sao chép toàn bộ địa chỉ hoặc quét mã QR. Đối chiếu địa chỉ trước khi xác nhận.", step3: "Sau khi giao dịch được xác nhận trên chuỗi, kiểm tra Hoạt động. Mở trang này không cộng tiền vào số dư.",
    inactive: "USDC chỉ đến sau khi bạn bật nó cho ví này. Bật không chuyển tiền. XLM không cần thiết lập.",
    step1Usdc: "Chọn Stellar Testnet trong ví gửi và chỉ gửi USDC.", inactiveUsdc: "USDC chỉ đến sau khi bạn bật nó cho ví này. Bật không chuyển tiền.", authorizationBlocked: "Circle chưa cấp quyền trustline USDC cho ví này. Ví không thể gửi hoặc nhận USDC của Circle trên Testnet. Hãy dùng ví khác hoặc liên hệ bộ phận hỗ trợ.", gotIt: "Đã hiểu", enable: "Bật USDC", enabling: "Đang bật USDC…", enabled: "USDC đã được bật cho ví này.",
  },
};

// A viewer whose money is USDC (useXlmDollarsOnly): the same copy, with the lines that name XLM in their USDC words.
const USDC_VIEWER_COPY = Object.fromEntries(Object.entries(USDC_DEPOSIT_COPY).map(([locale, copy]) =>
  [locale, { ...copy, step1: copy.step1Usdc, inactive: copy.inactiveUsdc }])) as Record<Locale, DepositCopy>;
export function usdcDepositCopy(locale: Locale, usdcViewer = false): DepositCopy {
  return (usdcViewer ? USDC_VIEWER_COPY : USDC_DEPOSIT_COPY)[locale] ?? (usdcViewer ? USDC_VIEWER_COPY.en : en);
}
