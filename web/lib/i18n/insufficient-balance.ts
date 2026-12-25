import type { Locale } from "./config";
import { SPONSOR_REFUSAL_COPY } from "./sponsor-refusals.ts";

// The balance lines every money flow shares (Send, Disaster Vault contribute, Cause v2 donate). The English key is the
// English output; each row is [Tagalog, Indonesian, Vietnamese]. Each screen keeps its prototype line for "more than
// your balance"; these are the lines the prototype has no state for (the reserve, and the server's answers).
// The server messages are the values of BALANCE_MESSAGES in lib/spend-check.ts (a test keeps the two in step).
// The USDC lines are the values of USDC_BALANCE_MESSAGES in lib/usdc-spend-check.ts: the amount draws on USDC and the
// network fee on XLM, so the fee line says to add XLM instead of "try a smaller amount".
export const INSUFFICIENT_BALANCE_COPY = {
  ...SPONSOR_REFUSAL_COPY,
  "Stellar keeps {reserve} XLM in your wallet as a minimum reserve, so you can use up to {limit}.": [
    "Nagtatabi ang Stellar ng {reserve} XLM sa wallet mo bilang minimum reserve, kaya hanggang {limit} lang ang magagamit mo.",
    "Stellar menahan {reserve} XLM di wallet kamu sebagai cadangan minimum, jadi yang bisa kamu pakai maksimal {limit}.",
    "Stellar giữ {reserve} XLM trong ví của bạn làm khoản dự trữ tối thiểu, nên bạn chỉ dùng được tối đa {limit}.",
  ],
  "With the Stellar network fee of up to {fee} XLM, you can use up to {limit}.": [
    "Kasama ang Stellar network fee na hanggang {fee} XLM, hanggang {limit} lang ang magagamit mo.",
    "Setelah biaya jaringan Stellar hingga {fee} XLM, yang bisa kamu pakai maksimal {limit}.",
    "Tính cả phí mạng Stellar tối đa {fee} XLM, bạn chỉ dùng được tối đa {limit}.",
  ],
  "This amount leaves too little for the Stellar network fee. Try a smaller amount.": [
    "Kulang na ang matitira para sa Stellar network fee. Subukan ang mas maliit na amount.",
    "Sisanya jadi kurang untuk biaya jaringan Stellar. Coba nominal yang lebih kecil.",
    "Với số tiền này, số dư còn lại không đủ trả phí mạng Stellar. Vui lòng thử số tiền nhỏ hơn.",
  ],
  "Your balance does not cover the Stellar network fee for this amount. Nothing was submitted.": [
    "Kulang ang balance mo para sa Stellar network fee ng amount na ito. Walang naipadala.",
    "Saldo kamu kurang untuk bayar biaya jaringan Stellar dengan nominal ini. Transaksi tidak dikirim.",
    "Số dư không đủ trả phí mạng Stellar cho số tiền này. Giao dịch chưa được gửi.",
  ],
  "Your available balance could not be confirmed. No transfer was prepared.": [
    "Hindi makumpirma ang available balance mo. Walang transfer na inihanda.",
    "Saldo kamu yang tersedia belum bisa dipastikan. Transfer tidak disiapkan.",
    "Chưa xác nhận được số dư khả dụng. Giao dịch chưa được tạo.",
  ],
  "Your balance is too low for this amount and the Stellar network fee. Nothing was submitted.": [
    "Kulang ang balance mo para sa amount na ito at sa Stellar network fee. Walang naipadala.",
    "Saldo kamu tidak cukup untuk nominal ini plus biaya jaringan Stellar. Transaksi tidak dikirim.",
    "Số dư không đủ cho số tiền này và phí mạng Stellar. Giao dịch chưa được gửi.",
  ],
  "Stellar keeps a minimum reserve in your wallet, so this amount is more than you can use. Nothing was submitted.": [
    "Nagtatabi ang Stellar ng minimum reserve sa wallet mo, kaya lampas ang amount na ito sa magagamit mo. Walang naipadala.",
    "Stellar menahan cadangan minimum di wallet kamu, jadi nominal ini melebihi yang bisa kamu pakai. Transaksi tidak dikirim.",
    "Stellar giữ lại một khoản dự trữ tối thiểu trong ví, nên số tiền này vượt quá mức bạn dùng được. Giao dịch chưa được gửi.",
  ],
  "Your balance was too low when this was submitted. Nothing was moved.": [
    "Kulang ang balance mo nang i-submit ito. Walang nailipat na pera.",
    "Saldo kamu tidak cukup saat transaksi ini dikirim. Dana tidak berpindah.",
    "Số dư không đủ khi gửi giao dịch này. Chưa có tiền nào được chuyển.",
  ],
  "The Stellar network fee was too low. Nothing was moved; review it again.": [
    "Masyadong mababa ang Stellar network fee. Walang nailipat na pera; i-review ulit.",
    "Biaya jaringan Stellar terlalu rendah. Dana tidak berpindah; cek lagi ya.",
    "Phí mạng Stellar quá thấp. Chưa có tiền nào được chuyển, vui lòng kiểm tra lại.",
  ],
  "Stellar Testnet did not accept this transaction. Review it and try again.": [
    "Hindi tinanggap ng Stellar Testnet ang transaction na ito. I-check at subukan ulit.",
    "Stellar Testnet menolak transaksi ini. Cek lagi, lalu coba ulang.",
    "Stellar Testnet không chấp nhận giao dịch này. Vui lòng kiểm tra và thử lại.",
  ],
  "Your USDC balance was too low when this was submitted. Nothing was moved.": [
    "Kulang ang USDC balance mo nang i-submit ito. Walang nailipat na pera.",
    "Saldo USDC kamu tidak cukup saat transaksi ini dikirim. Dana tidak berpindah.",
    "Số dư USDC không đủ khi gửi giao dịch này. Chưa có tiền nào được chuyển.",
  ],
  // A USDC user sees no XLM (owner decision, 7 Dec 2026): a fee shortfall sends them to support, never to get XLM.
  "Network fees were running low when this was submitted. Nothing was moved. Contact Salapi support.": [
    "Paubos na ang pambayad sa network fee nang i-submit ito. Walang nailipat na pera. I-contact ang Salapi support.",
    "Dana untuk biaya jaringan hampir habis saat transaksi ini dikirim. Dana kamu tidak berpindah. Hubungi tim support Salapi.",
    "Quỹ trả phí mạng sắp hết khi gửi giao dịch này. Chưa có tiền nào được chuyển. Vui lòng liên hệ bộ phận hỗ trợ Salapi.",
  ],
  "The connection failed. Nothing was sent. Try again.": [
    "Naputol ang connection. Walang naipadala. Subukan ulit.",
    "Koneksi gagal. Tidak ada yang dikirim. Coba lagi.",
    "Kết nối bị lỗi. Chưa có gì được gửi. Hãy thử lại.",
  ],
  "The connection failed. Check Activity before you try again.": [
    "Naputol ang connection. Tingnan muna ang Aktibidad bago subukan ulit.",
    "Koneksi gagal. Cek Aktivitas dulu sebelum mencoba lagi.",
    "Kết nối bị lỗi. Hãy xem mục Hoạt động trước khi thử lại.",
  ],
  "A USDC trustline this transfer needs is missing or not authorized. Nothing was moved.": [
    "Wala o hindi pa authorized ang USDC trustline na kailangan ng transfer na ito. Walang nailipat na pera.",
    "Transfer ini butuh trustline USDC yang belum ada atau belum diotorisasi. Dana tidak berpindah.",
    "Giao dịch này cần trustline USDC nhưng trustline chưa có hoặc chưa được cấp quyền. Chưa có tiền nào được chuyển.",
  ],
  "That is more than your USDC balance of {balance}.": [
    "Lampas ito sa USDC balance mo na {balance}.",
    "Nominal ini lebih besar dari saldo USDC kamu ({balance}).",
    "Số tiền này vượt quá số dư USDC hiện có ({balance}).",
  ],
  "Network fees are running low. Contact Salapi support.": [
    "Paubos na ang pambayad sa network fee. I-contact ang Salapi support.",
    "Dana untuk biaya jaringan hampir habis. Hubungi tim support Salapi.",
    "Quỹ trả phí mạng sắp hết. Vui lòng liên hệ bộ phận hỗ trợ Salapi.",
  ],
  "Enable USDC for this wallet first.": [
    "I-enable muna ang USDC para sa wallet na ito.",
    "Aktifkan USDC di wallet ini dulu.",
    "Hãy bật USDC cho ví này trước.",
  ],
  "Circle has not authorized this wallet's USDC.": [
    "Hindi pa authorized ng Circle ang USDC ng wallet na ito.",
    "Circle belum mengotorisasi USDC di wallet ini.",
    "Circle chưa cấp quyền USDC cho ví này.",
  ],
  "@{user} can't receive USDC yet.": [
    "Hindi pa makakatanggap ng USDC si @{user}.",
    "@{user} belum bisa menerima USDC.",
    "@{user} chưa thể nhận USDC.",
  ],
  "@{user} can't receive that much USDC right now. Their USDC limit is full.": [
    "Hindi pa makakatanggap si @{user} ng ganito kalaking USDC ngayon. Puno na ang USDC limit niya.",
    "@{user} belum bisa menerima USDC sebanyak itu sekarang. Limit USDC-nya sudah penuh.",
    "@{user} hiện không thể nhận số USDC lớn như vậy. Hạn mức USDC của họ đã đầy.",
  ],
  "Your USDC balance could not be confirmed. Nothing was prepared.": [
    "Hindi makumpirma ang USDC balance mo. Walang transaction na inihanda.",
    "Saldo USDC kamu belum bisa dipastikan. Transaksi tidak disiapkan.",
    "Chưa xác nhận được số dư USDC. Giao dịch chưa được tạo.",
  ],
} as const satisfies Record<string, readonly [string, string, string]>;

export type InsufficientBalanceKey = keyof typeof INSUFFICIENT_BALANCE_COPY;

export function balanceText(locale: Locale | undefined, key: InsufficientBalanceKey, vars?: Record<string, string>): string {
  const row = INSUFFICIENT_BALANCE_COPY[key];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : key;
  return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? vars[name] : match) : text;
}

/** A server balance message in the chosen language; any other text is returned as it came. */
export function balanceMessage(locale: Locale | undefined, message: string): string {
  return Object.prototype.hasOwnProperty.call(INSUFFICIENT_BALANCE_COPY, message)
    ? balanceText(locale, message as InsufficientBalanceKey) : message;
}

