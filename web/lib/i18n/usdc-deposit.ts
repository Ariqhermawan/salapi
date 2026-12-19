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
  network: "Network", asset: "Asset", codeTitle: "What the code holds", addressTab: "Wallet address", memo: "Memo", memoNotRequired: "Not required", memoHint: "This address belongs to your account alone, so no memo is needed to match your transfer.",
  stepsTitle: "Before you send", step1: "Choose Stellar Testnet in the sending wallet. Only XLM and USDC on Stellar Testnet arrive here.", step2: "Copy the full address or scan the QR. Compare the address before confirming.", step3: "After the transaction is confirmed on-chain, check Activity. Opening this page does not credit your balance.",
  inactive: "USDC arrives only after you enable it for this wallet. Enabling it makes no transfer. XLM needs no setup.",
  // A USDC viewer sees no XLM (owner decision, 7 Dec 2026).
  step1Usdc: "Choose Stellar Testnet in the sending wallet and send only USDC.", inactiveUsdc: "USDC arrives only after you enable it for this wallet. Enabling it makes no transfer.", authorizationBlocked: "Circle has not authorized this wallet’s USDC trustline. This wallet cannot send or receive Circle USDC on Testnet. Use another wallet or contact support.", gotIt: "Got it", enable: "Enable USDC", enabling: "Enabling USDC…", enabled: "USDC is enabled for this wallet.",
  // Receive C4 (owner decision 12 Dec 2026): the blue card, its Memo tab and the "From another wallet" steps.
  walletSub: "Your Salapi crypto wallet", testnetPill: "Testnet", memoTab: "Memo · optional",
  addressCaption: "Your address · another wallet pastes it to send you USDC", memoCaption: "Memo · a note some wallet apps ask for. Salapi doesn’t need one", memoQr: "QR code of your memo", copyMemo: "Copy memo",
  fromWallet: "From another wallet", blockchain: "blockchain", coin: "Coin", stepScan: "Sender scans this QR or pastes the address", stepMemo: "Leave Memo empty: this address is yours alone",
  warnBody: "Not from an exchange or another network. Real money sent here won’t show in Salapi.", onSalapi: "On Salapi? Just send to",
};

type DepositCopy = typeof en;
export const USDC_DEPOSIT_COPY: Record<Locale, DepositCopy> = {
  en,
  id: {
    methods: "Pilih cara isi saldo", provider: "Provider pembayaran", faucet: "Faucet USDC Testnet", deposit: "Terima USDC", paymentMethods: "Metode pembayaran",
    eyebrow: "DARI WALLET EKSTERNAL", title: "Wallet kamu. Alamat kamu.", intro: "Terima USDC dari Circle langsung ke wallet Stellar Testnet kamu.",
    warning: "Khusus Stellar Testnet. Terima USDC dari Circle di Testnet. Token Testnet bukan uang sungguhan.",
    previewTitle: "Preview, bukan alamat deposit", previewBody: "Ini wallet contoh, bukan wallet pribadi kamu. Jangan kirim aset ke sini. Alamat dan QR pembayaran USDC kamu muncul setelah masuk.",
    sampleAddress: "Alamat contoh", address: "Alamat publik wallet kamu", scan: "Permintaan bayar USDC di Stellar Testnet", qrHint: "QR ini meminta USDC dari Circle di Stellar Testnet. Cek aset dan jaringannya di wallet pengirim.",
    copy: "Salin alamat", copied: "Alamat disalin", copyError: "Gagal menyalin. Salin manual alamat lengkap di atas, ya.",
    unavailable: "Alamat wallet kamu belum tersedia", unavailableBody: "Masuk pakai akun pemilik wallet, lalu coba lagi. Isi saldo tidak pakai wallet demo bersama.",
    loadError: "Wallet gagal dimuat. Coba lagi sebelum kirim apa pun.", loading: "Memuat wallet...", retry: "Muat ulang wallet", signin: "Masuk", history: "Lihat riwayat transaksi", explorer: "Cek di Stellar Explorer",
    network: "Jaringan", asset: "Aset", codeTitle: "Isi kode QR", addressTab: "Alamat wallet", memo: "Memo", memoNotRequired: "Tidak wajib", memoHint: "Alamat ini khusus untuk akun kamu, jadi transfer kamu tetap cocok tanpa memo.",
    stepsTitle: "Sebelum kirim", step1: "Pilih Stellar Testnet di wallet pengirim. Yang bisa masuk ke sini cuma XLM dan USDC di Stellar Testnet.", step2: "Salin alamat lengkap atau scan QR. Cocokkan alamatnya sebelum konfirmasi.", step3: "Setelah transaksi terkonfirmasi on-chain, cek Aktivitas. Membuka halaman ini tidak menambah saldo kamu.",
    inactive: "USDC baru bisa masuk setelah kamu mengaktifkannya untuk wallet ini. Mengaktifkan tidak mengirim dana apa pun. XLM tidak perlu diatur.",
    step1Usdc: "Pilih Stellar Testnet di wallet pengirim, lalu kirim USDC aja.", inactiveUsdc: "USDC baru bisa masuk setelah kamu mengaktifkannya untuk wallet ini. Mengaktifkan tidak mengirim dana apa pun.", authorizationBlocked: "Circle belum mengizinkan trustline USDC di wallet ini. Wallet ini tidak bisa kirim atau terima USDC Circle di Testnet. Pakai wallet lain atau hubungi tim support.", gotIt: "Oke, paham", enable: "Aktifkan USDC", enabling: "Mengaktifkan USDC…", enabled: "USDC sudah aktif di wallet ini.",
    walletSub: "Wallet crypto Salapi kamu", testnetPill: "Testnet", memoTab: "Memo · opsional",
    addressCaption: "Alamatmu · tempel di wallet lain untuk mengirimimu USDC", memoCaption: "Memo · catatan yang diminta sebagian aplikasi wallet. Salapi tidak butuh", memoQr: "Kode QR memo kamu", copyMemo: "Salin memo",
    fromWallet: "Dari wallet lain", blockchain: "blockchain", coin: "Koin", stepScan: "Pengirim scan QR ini atau tempel alamatnya", stepMemo: "Kosongkan Memo: alamat ini khusus untukmu",
    warnBody: "Jangan dari exchange atau jaringan lain. Uang asli tidak akan muncul di Salapi.", onSalapi: "Pakai Salapi? Cukup kirim ke",
  },
  tl: {
    methods: "Paano ka magta-top up?", provider: "Payment provider", faucet: "USDC Testnet faucet", deposit: "Mag-receive ng USDC", paymentMethods: "Mga paraan ng pagbabayad",
    eyebrow: "MULA SA EXTERNAL WALLET", title: "Wallet mo. Address mo.", intro: "Mag-receive ng Circle-issued USDC diretso sa Stellar Testnet wallet mo.",
    warning: "Stellar Testnet lang. Circle-issued USDC sa Testnet lang ang i-receive. Hindi totoong pera ang Testnet tokens.",
    previewTitle: "Preview, hindi deposit address", previewBody: "Sample wallet ito, hindi ang personal wallet mo. Huwag mag-send dito. Makikita mo ang address at USDC payment QR mo pagka-sign in.",
    sampleAddress: "Sample address", address: "Public wallet address mo", scan: "USDC payment request para sa Stellar Testnet", qrHint: "Circle-issued USDC sa Stellar Testnet ang hinihingi ng QR. I-check ang asset at network sa wallet na magse-send.",
    copy: "I-copy ang address", copied: "Na-copy ang address", copyError: "Hindi ma-copy. I-select at i-copy nang manual ang buong address sa itaas.",
    unavailable: "Hindi available ang wallet address mo", unavailableBody: "Mag-sign in sa account na may-ari ng wallet, tapos subukan ulit. Walang shared demo wallet na ginagamit para sa deposit.",
    loadError: "Hindi ma-load ang wallet mo. Subukan ulit bago mag-send ng kahit ano.", loading: "Nilo-load ang wallet mo...", retry: "I-refresh ang wallet", signin: "Mag-sign in", history: "Tingnan ang transaction history", explorer: "I-check sa Stellar Explorer",
    network: "Network", asset: "Asset", codeTitle: "Ano ang laman ng code", addressTab: "Wallet address", memo: "Memo", memoNotRequired: "Hindi kailangan", memoHint: "Sa account mo lang ang address na ito, kaya hindi kailangan ng memo para ma-match ang transfer mo.",
    stepsTitle: "Bago ka mag-send", step1: "Piliin ang Stellar Testnet sa wallet na magse-send. XLM at USDC sa Stellar Testnet lang ang papasok dito.", step2: "I-copy ang buong address o i-scan ang QR. I-compare ang address bago mag-confirm.", step3: "Kapag confirmed na on-chain, i-check ang Activity. Hindi nadadagdagan ang balance mo dahil lang binuksan mo ang page na ito.",
    inactive: "Papasok lang ang USDC kapag na-enable mo ito sa wallet na ito. Walang ililipat na pera kapag in-enable. Walang kailangang i-setup sa XLM.",
    step1Usdc: "Piliin ang Stellar Testnet sa wallet na magse-send, at USDC lang ang i-send.", inactiveUsdc: "Papasok lang ang USDC kapag na-enable mo ito sa wallet na ito. Walang ililipat na pera kapag in-enable.", authorizationBlocked: "Hindi pa ina-authorize ng Circle ang USDC trustline ng wallet na ito. Hindi ito makakapag-send o maka-receive ng Circle USDC sa Testnet. Gumamit ng ibang wallet o i-contact ang support.", gotIt: "Sige, gets ko", enable: "I-enable ang USDC", enabling: "Ini-enable ang USDC…", enabled: "Enabled na ang USDC para sa wallet na ito.",
    walletSub: "Ang Salapi crypto wallet mo", testnetPill: "Testnet", memoTab: "Memo · optional",
    addressCaption: "Address mo · i-paste sa ibang wallet para padalhan ka ng USDC", memoCaption: "Memo · tala na hinihingi ng ilang wallet app. Hindi ito kailangan ng Salapi", memoQr: "QR code ng memo mo", copyMemo: "I-copy ang memo",
    fromWallet: "Mula sa ibang wallet", blockchain: "blockchain", coin: "Coin", stepScan: "I-scan ng sender ang QR o i-paste ang address", stepMemo: "Iwanang blangko ang Memo: sa iyo lang ang address na ito",
    warnBody: "Huwag mula sa exchange o ibang network. Hindi lalabas sa Salapi ang totoong pera.", onSalapi: "Nasa Salapi? I-send lang sa",
  },
  vi: {
    methods: "Chọn cách nạp tiền", provider: "Nhà cung cấp thanh toán", faucet: "Faucet USDC Testnet", deposit: "Nhận USDC", paymentMethods: "Phương thức thanh toán",
    eyebrow: "TỪ VÍ BÊN NGOÀI", title: "Ví của bạn. Địa chỉ của bạn.", intro: "Nhận USDC do Circle phát hành thẳng vào ví Stellar Testnet của bạn.",
    warning: "Chỉ dùng Stellar Testnet. Chỉ nhận USDC do Circle phát hành trên Testnet. Token Testnet không phải tiền thật.",
    previewTitle: "Bản xem trước, không phải địa chỉ nạp", previewBody: "Đây là ví mẫu, không phải ví cá nhân của bạn. Đừng gửi tài sản vào đây. Đăng nhập để xem địa chỉ và mã QR nhận USDC của bạn.",
    sampleAddress: "Địa chỉ mẫu", address: "Địa chỉ ví công khai của bạn", scan: "Yêu cầu thanh toán USDC trên Stellar Testnet", qrHint: "Mã QR này yêu cầu USDC do Circle phát hành trên Stellar Testnet. Hãy kiểm tra tài sản và mạng trong ví gửi.",
    copy: "Sao chép địa chỉ", copied: "Đã sao chép địa chỉ", copyError: "Chưa sao chép được. Hãy chọn và sao chép thủ công toàn bộ địa chỉ ở trên.",
    unavailable: "Chưa có địa chỉ ví của bạn", unavailableBody: "Đăng nhập bằng tài khoản sở hữu ví rồi thử lại. Salapi không dùng ví demo chung để nạp tiền.",
    loadError: "Chưa tải được ví. Vui lòng thử lại trước khi gửi.", loading: "Đang tải ví...", retry: "Làm mới ví", signin: "Đăng nhập", history: "Xem lịch sử giao dịch", explorer: "Kiểm tra trên Stellar Explorer",
    network: "Mạng", asset: "Tài sản", codeTitle: "Mã QR chứa gì", addressTab: "Địa chỉ ví", memo: "Memo", memoNotRequired: "Không bắt buộc", memoHint: "Địa chỉ này chỉ thuộc về tài khoản của bạn, nên không cần memo để đối chiếu giao dịch.",
    stepsTitle: "Trước khi gửi", step1: "Chọn mạng Stellar Testnet trong ví gửi. Chỉ XLM và USDC trên Stellar Testnet mới về được đây.", step2: "Sao chép toàn bộ địa chỉ hoặc quét mã QR. Đối chiếu địa chỉ trước khi xác nhận.", step3: "Sau khi giao dịch được xác nhận on-chain, hãy kiểm tra Hoạt động. Mở trang này không cộng tiền vào số dư.",
    inactive: "Bạn cần bật USDC cho ví này thì mới nhận được USDC. Thao tác bật không chuyển tiền. XLM không cần thiết lập.",
    step1Usdc: "Chọn mạng Stellar Testnet trong ví gửi và chỉ gửi USDC.", inactiveUsdc: "Bạn cần bật USDC cho ví này thì mới nhận được USDC. Thao tác bật không chuyển tiền.", authorizationBlocked: "Circle chưa cấp quyền trustline USDC cho ví này. Ví này không thể gửi hoặc nhận USDC của Circle trên Testnet. Hãy dùng ví khác hoặc liên hệ hỗ trợ.", gotIt: "Đã hiểu", enable: "Bật USDC", enabling: "Đang bật USDC…", enabled: "USDC đã được bật cho ví này.",
    walletSub: "Ví crypto Salapi của bạn", testnetPill: "Testnet", memoTab: "Memo · tùy chọn",
    addressCaption: "Địa chỉ của bạn · dán vào ví khác để gửi USDC cho bạn", memoCaption: "Memo · ghi chú một số ứng dụng ví yêu cầu. Salapi không cần", memoQr: "Mã QR memo của bạn", copyMemo: "Sao chép memo",
    fromWallet: "Từ ví khác", blockchain: "blockchain", coin: "Coin", stepScan: "Người gửi quét QR này hoặc dán địa chỉ", stepMemo: "Để trống Memo: địa chỉ này chỉ của riêng bạn",
    warnBody: "Không gửi từ sàn hay mạng khác. Tiền thật gửi tới đây sẽ không hiện trong Salapi.", onSalapi: "Dùng Salapi? Chỉ cần gửi tới",
  },
};

// A viewer whose money is USDC (useXlmDollarsOnly): the same copy, with the lines that name XLM in their USDC words.
const USDC_VIEWER_COPY = Object.fromEntries(Object.entries(USDC_DEPOSIT_COPY).map(([locale, copy]) =>
  [locale, { ...copy, step1: copy.step1Usdc, inactive: copy.inactiveUsdc }])) as Record<Locale, DepositCopy>;
export function usdcDepositCopy(locale: Locale, usdcViewer = false): DepositCopy {
  return (usdcViewer ? USDC_VIEWER_COPY : USDC_DEPOSIT_COPY)[locale] ?? (usdcViewer ? USDC_VIEWER_COPY.en : en);
}
