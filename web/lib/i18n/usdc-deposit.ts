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
  network: "Network", asset: "Asset", codeTitle: "What the code holds", addressTab: "Address", memo: "Memo", memoNotRequired: "Not required", memoValue: "No memo · your address identifies your wallet", memoHint: "This is a dedicated wallet address for your account, so a memo is not required to identify your USDC transfer.",
  stepsTitle: "Before you send", step1: "Choose Stellar Testnet and Circle-issued USDC in the sending wallet.", step2: "Copy the full address or scan the USDC QR. Compare the asset, network, and address before confirming.", step3: "After the transaction is confirmed on-chain, refresh your USDC balance and check Activity.",
  inactive: "Your wallet needs a Circle USDC trustline before it can receive USDC. Enabling it makes no transfer.", authorizationBlocked: "Circle has not authorized this wallet’s USDC trustline. This wallet cannot send or receive Circle USDC on Testnet. Use another wallet or contact support.", gotIt: "Got it", enable: "Enable USDC", enabling: "Enabling USDC…", enabled: "USDC is enabled for this wallet.",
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
    network: "Jaringan", asset: "Aset", codeTitle: "Isi kode", addressTab: "Alamat", memo: "Memo", memoNotRequired: "Tidak wajib", memoValue: "Tanpa memo · alamat ini mengenali wallet Anda", memoHint: "Alamat ini khusus untuk akun Anda, jadi memo tidak diperlukan untuk mengenali transfer USDC Anda.",
    stepsTitle: "Sebelum mengirim", step1: "Pilih Stellar Testnet dan USDC Circle di wallet pengirim.", step2: "Salin alamat lengkap atau pindai QR USDC. Cocokkan aset, jaringan, dan alamat sebelum konfirmasi.", step3: "Setelah transaksi terkonfirmasi on-chain, perbarui saldo USDC dan periksa Aktivitas.",
    inactive: "Wallet Anda memerlukan trustline Circle USDC sebelum menerima USDC. Mengaktifkannya tidak mengirim dana.", authorizationBlocked: "Circle belum mengizinkan trustline USDC di wallet ini. Wallet ini tidak dapat mengirim atau menerima USDC Circle di Testnet. Gunakan wallet lain atau hubungi dukungan.", gotIt: "Mengerti", enable: "Aktifkan USDC", enabling: "Mengaktifkan USDC…", enabled: "USDC diaktifkan untuk wallet ini.",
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
    network: "Network", asset: "Asset", codeTitle: "Ano ang laman ng code", addressTab: "Address", memo: "Memo", memoNotRequired: "Hindi kailangan", memoValue: "Walang memo · kinikilala ng address mo ang wallet mo", memoHint: "Nakalaan sa account mo ang wallet address na ito, kaya hindi kailangan ng memo para makilala ang USDC transfer mo.",
    stepsTitle: "Bago magpadala", step1: "Piliin ang Stellar Testnet at Circle-issued USDC sa wallet na magpapadala.", step2: "Kopyahin ang buong address o i-scan ang USDC QR. Itugma ang asset, network, at address bago kumpirmahin.", step3: "Kapag confirmed na on-chain, i-refresh ang USDC balance at tingnan ang Activity.",
    inactive: "Kailangan ng Circle USDC trustline ang wallet mo para makatanggap ng USDC. Walang ililipat kapag in-enable ito.", authorizationBlocked: "Hindi pinahintulutan ng Circle ang USDC trustline ng wallet na ito. Hindi makakapagpadala o makakatanggap ang wallet na ito ng Circle USDC sa Testnet. Gumamit ng ibang wallet o makipag-ugnayan sa support.", gotIt: "Naiintindihan ko", enable: "I-enable ang USDC", enabling: "Ini-enable ang USDC…", enabled: "Enabled na ang USDC para sa wallet na ito.",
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
    network: "Mạng", asset: "Tài sản", codeTitle: "Mã QR chứa gì", addressTab: "Địa chỉ", memo: "Memo", memoNotRequired: "Không bắt buộc", memoValue: "Không có memo · địa chỉ xác định ví của bạn", memoHint: "Địa chỉ ví này dành riêng cho tài khoản của bạn, vì vậy không cần memo để nhận diện giao dịch USDC.",
    stepsTitle: "Trước khi gửi", step1: "Chọn Stellar Testnet và USDC do Circle phát hành trong ví gửi.", step2: "Sao chép toàn bộ địa chỉ hoặc quét mã QR USDC. Đối chiếu tài sản, mạng và địa chỉ trước khi xác nhận.", step3: "Sau khi giao dịch được xác nhận trên chuỗi, làm mới số dư USDC và kiểm tra Hoạt động.",
    inactive: "Ví cần trustline USDC của Circle để nhận USDC. Bật trustline không chuyển tiền.", authorizationBlocked: "Circle chưa cấp quyền trustline USDC cho ví này. Ví không thể gửi hoặc nhận USDC của Circle trên Testnet. Hãy dùng ví khác hoặc liên hệ bộ phận hỗ trợ.", gotIt: "Đã hiểu", enable: "Bật USDC", enabling: "Đang bật USDC…", enabled: "USDC đã được bật cho ví này.",
  },
};

export function usdcDepositCopy(locale: Locale): DepositCopy { return USDC_DEPOSIT_COPY[locale] ?? en; }
