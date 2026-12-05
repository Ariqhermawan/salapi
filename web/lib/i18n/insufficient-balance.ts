import type { Locale } from "./config";

// The balance lines every money flow shares (Send, Disaster Vault contribute, Cause v2 donate). The English key is the
// English output; each row is [Tagalog, Indonesian, Vietnamese]. Each screen keeps its prototype line for "more than
// your balance"; these are the lines the prototype has no state for (the reserve, and the server's answers).
// The server messages are the values of BALANCE_MESSAGES in lib/spend-check.ts (a test keeps the two in step).
// The USDC lines are the values of USDC_BALANCE_MESSAGES in lib/usdc-spend-check.ts: the amount draws on USDC and the
// network fee on XLM, so the fee line says to add XLM instead of "try a smaller amount".
export const INSUFFICIENT_BALANCE_COPY = {
  "Stellar keeps {reserve} XLM in your wallet as a minimum reserve, so you can use up to {limit}.": [
    "Nagtatabi ang Stellar ng {reserve} XLM sa wallet mo bilang minimum reserve, kaya hanggang {limit} lang ang magagamit mo.",
    "Stellar menyimpan {reserve} XLM di wallet kamu sebagai cadangan minimum, jadi kamu bisa memakai paling banyak {limit}.",
    "Stellar giữ {reserve} XLM trong ví của bạn làm khoản dự trữ tối thiểu, nên bạn chỉ dùng được tối đa {limit}.",
  ],
  "With the Stellar network fee of up to {fee} XLM, you can use up to {limit}.": [
    "Kasama ang Stellar network fee na hanggang {fee} XLM, hanggang {limit} lang ang magagamit mo.",
    "Dengan biaya jaringan Stellar hingga {fee} XLM, kamu bisa memakai paling banyak {limit}.",
    "Tính cả phí mạng Stellar tối đa {fee} XLM, bạn chỉ dùng được tối đa {limit}.",
  ],
  "This amount leaves too little for the Stellar network fee. Try a smaller amount.": [
    "Kulang ang matitira para sa Stellar network fee kapag ito ang halaga. Subukan ang mas maliit na halaga.",
    "Nominal ini menyisakan terlalu sedikit untuk biaya jaringan Stellar. Coba nominal yang lebih kecil.",
    "Số tiền này không còn đủ cho phí mạng Stellar. Hãy thử số tiền nhỏ hơn.",
  ],
  "Your balance does not cover the Stellar network fee for this amount. Nothing was submitted.": [
    "Hindi sapat ang balanse mo para sa Stellar network fee ng halagang ito. Walang naipadala.",
    "Saldo kamu tidak cukup untuk biaya jaringan Stellar pada nominal ini. Tidak ada yang dikirim.",
    "Số dư của bạn không đủ trả phí mạng Stellar cho số tiền này. Chưa có gì được gửi.",
  ],
  "Your available balance could not be confirmed. No transfer was prepared.": [
    "Hindi makumpirma ang available mong balanse. Walang inihandang transfer.",
    "Saldo yang tersedia tidak dapat dikonfirmasi. Tidak ada transfer yang disiapkan.",
    "Không xác nhận được số dư khả dụng của bạn. Chưa có giao dịch nào được chuẩn bị.",
  ],
  "Your balance is too low for this amount and the Stellar network fee. Nothing was submitted.": [
    "Kulang ang balanse mo para sa halagang ito at sa Stellar network fee. Walang naipadala.",
    "Saldo kamu tidak cukup untuk nominal ini dan biaya jaringan Stellar. Tidak ada yang dikirim.",
    "Số dư của bạn không đủ cho số tiền này và phí mạng Stellar. Chưa có gì được gửi.",
  ],
  "Stellar keeps a minimum reserve in your wallet, so this amount is more than you can use. Nothing was submitted.": [
    "Nagtatabi ang Stellar ng minimum reserve sa wallet mo, kaya higit ang halagang ito sa magagamit mo. Walang naipadala.",
    "Stellar menyimpan cadangan minimum di wallet kamu, jadi nominal ini melebihi yang bisa kamu pakai. Tidak ada yang dikirim.",
    "Stellar giữ một khoản dự trữ tối thiểu trong ví của bạn, nên số tiền này vượt quá mức bạn dùng được. Chưa có gì được gửi.",
  ],
  "Your balance was too low when this was submitted. Nothing was moved.": [
    "Kulang ang balanse mo nang ipadala ito. Walang nailipat.",
    "Saldo kamu tidak cukup saat ini dikirim. Tidak ada yang berpindah.",
    "Số dư của bạn không đủ khi gửi giao dịch này. Chưa có gì được chuyển.",
  ],
  "The Stellar network fee was too low. Nothing was moved; review it again.": [
    "Masyadong mababa ang Stellar network fee. Walang nailipat; suriin itong muli.",
    "Biaya jaringan Stellar terlalu rendah. Tidak ada yang berpindah; tinjau lagi.",
    "Phí mạng Stellar quá thấp. Chưa có gì được chuyển; hãy xem lại.",
  ],
  "Stellar Testnet did not accept this transaction. Review it and try again.": [
    "Hindi tinanggap ng Stellar Testnet ang transaksyong ito. Suriin ito at subukan muli.",
    "Stellar Testnet tidak menerima transaksi ini. Tinjau lalu coba lagi.",
    "Stellar Testnet không chấp nhận giao dịch này. Hãy xem lại và thử lại.",
  ],
  "Your USDC balance was too low when this was submitted. Nothing was moved.": [
    "Kulang ang USDC balance mo nang ipadala ito. Walang nailipat.",
    "Saldo USDC kamu tidak cukup saat ini dikirim. Tidak ada yang berpindah.",
    "Số dư USDC của bạn không đủ khi gửi giao dịch này. Chưa có gì được chuyển.",
  ],
  "Your XLM did not cover the Stellar network fee when this was submitted. Nothing was moved. Add XLM to continue.": [
    "Hindi sapat ang XLM mo para sa Stellar network fee nang ipadala ito. Walang nailipat. Magdagdag ng XLM para magpatuloy.",
    "XLM kamu tidak cukup untuk biaya jaringan Stellar saat ini dikirim. Tidak ada yang berpindah. Tambahkan XLM untuk melanjutkan.",
    "XLM của bạn không đủ trả phí mạng Stellar khi gửi giao dịch này. Chưa có gì được chuyển. Hãy thêm XLM để tiếp tục.",
  ],
  "A USDC trustline this transfer needs is missing or not authorized. Nothing was moved.": [
    "Wala o hindi awtorisado ang USDC trustline na kailangan ng transfer na ito. Walang nailipat.",
    "Trustline USDC yang dibutuhkan transfer ini tidak ada atau belum diotorisasi. Tidak ada yang berpindah.",
    "Trustline USDC mà giao dịch này cần chưa có hoặc chưa được cấp quyền. Chưa có gì được chuyển.",
  ],
  "That is more than your USDC balance of {balance}.": [
    "Higit ito sa USDC balance mo na {balance}.",
    "Nominal ini melebihi saldo USDC kamu sebesar {balance}.",
    "Số tiền này vượt quá số dư USDC của bạn là {balance}.",
  ],
  "You need up to {fee} XLM for the Stellar network fee, and your wallet has {xlm} XLM available. Add XLM to continue.": [
    "Kailangan mo ng hanggang {fee} XLM para sa Stellar network fee, at {xlm} XLM ang available sa wallet mo. Magdagdag ng XLM para magpatuloy.",
    "Kamu butuh hingga {fee} XLM untuk biaya jaringan Stellar, dan wallet kamu punya {xlm} XLM yang tersedia. Tambahkan XLM untuk melanjutkan.",
    "Bạn cần tối đa {fee} XLM cho phí mạng Stellar, và ví của bạn có {xlm} XLM khả dụng. Hãy thêm XLM để tiếp tục.",
  ],
  "Enable USDC for this wallet first.": [
    "I-enable muna ang USDC para sa wallet na ito.",
    "Aktifkan USDC untuk wallet ini terlebih dahulu.",
    "Hãy bật USDC cho ví này trước.",
  ],
  "Circle has not authorized this wallet's USDC.": [
    "Hindi pa inaawtorisa ng Circle ang USDC ng wallet na ito.",
    "Circle belum mengotorisasi USDC di wallet ini.",
    "Circle chưa cấp quyền USDC cho ví này.",
  ],
  "@{user} can't receive USDC yet.": [
    "Hindi pa makakatanggap ng USDC si @{user}.",
    "@{user} belum bisa menerima USDC.",
    "@{user} chưa thể nhận USDC.",
  ],
  "@{user} can't receive that much USDC right now. Their USDC limit is full.": [
    "Hindi makakatanggap si @{user} ng ganoon kalaking USDC ngayon. Puno na ang USDC limit niya.",
    "@{user} tidak bisa menerima USDC sebanyak itu saat ini. Batas USDC-nya sudah penuh.",
    "@{user} hiện không thể nhận số USDC lớn như vậy. Hạn mức USDC của họ đã đầy.",
  ],
  "Your USDC balance could not be confirmed. Nothing was prepared.": [
    "Hindi makumpirma ang USDC balance mo. Walang inihanda.",
    "Saldo USDC kamu tidak dapat dikonfirmasi. Tidak ada yang disiapkan.",
    "Không xác nhận được số dư USDC của bạn. Chưa có gì được chuẩn bị.",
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

