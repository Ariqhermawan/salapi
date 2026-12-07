import type { Locale } from "./config";

const COPY = {
  title: ["Finish wallet setup", "Tapusin ang setup ng wallet", "Selesaikan penyiapan wallet", "Hoàn tất thiết lập ví"],
  intro: ["Your account needs a confirmed Stellar Testnet wallet before you can transact.", "Kailangan muna ng confirmed na Stellar Testnet wallet sa account mo bago ka makapag-transact.", "Akun kamu butuh wallet Stellar Testnet yang sudah terkonfirmasi sebelum bisa bertransaksi.", "Tài khoản của bạn cần có ví Stellar Testnet đã xác nhận trước khi giao dịch."],
  retry: ["Retry wallet setup", "Subukan ulit ang setup", "Coba lagi penyiapan wallet", "Thử lại thiết lập ví"],
  waiting: ["Preparing your Testnet wallet", "Inihahanda ang Testnet wallet mo", "Menyiapkan wallet Testnet kamu", "Đang chuẩn bị ví Testnet"],
  checking: ["Checking your saved wallet and Testnet account. No transfer or donation is being submitted.", "Chine-check ang naka-save mong wallet at Testnet account. Walang transfer o donation na pinapadala.", "Lagi cek wallet tersimpan dan akun Testnet kamu. Tidak ada transfer atau donasi yang dikirim.", "Đang kiểm tra ví đã lưu và tài khoản Testnet. Không có giao dịch chuyển tiền hay quyên góp nào được gửi đi."],
  unavailable: ["Wallet setup is not confirmed yet. Check your connection and retry, or sign in again. Your saved wallet will not be replaced.", "Hindi pa confirmed ang wallet setup. I-check ang connection mo at subukan ulit, o mag-sign in ulit. Hindi papalitan ang naka-save mong wallet.", "Penyiapan wallet belum terkonfirmasi. Cek koneksimu lalu coba lagi, atau masuk ulang. Wallet tersimpanmu tidak akan diganti.", "Ví chưa được thiết lập xong. Kiểm tra kết nối rồi thử lại, hoặc đăng nhập lại. Ví đã lưu của bạn sẽ không bị thay thế."],
  ready: ["Your Testnet wallet is ready", "Ready na ang Testnet wallet mo", "Wallet Testnet kamu sudah siap", "Ví Testnet đã sẵn sàng"],
  continue: ["Continue", "Magpatuloy", "Lanjutkan", "Tiếp tục"],
  signin: ["Sign in again", "Mag-sign in ulit", "Masuk ulang", "Đăng nhập lại"],
  preview: ["Local preview cannot create or fund wallets.", "Hindi puwedeng gumawa o mag-fund ng wallet sa local preview.", "Preview lokal tidak bisa membuat atau mengisi wallet.", "Bản xem trước cục bộ không thể tạo ví hay nạp tiền vào ví."],
  testnet: ["Testnet tokens only. No real money.", "Testnet tokens lang. Hindi totoong pera.", "Cuma token Testnet. Bukan uang sungguhan.", "Chỉ là token Testnet, không phải tiền thật."],
} as const;

export function walletSetupCopy(locale: Locale | undefined, key: keyof typeof COPY): string {
  return COPY[key][locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0];
}
