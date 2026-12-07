import type { Locale } from "./config";

// Activity cards, full receipts, the missing-receipt state and inbox times, in the prototype's
// words (ActivityCard, ReceiptView, ReceiptMissing, Notifications12). Order: en, tl, id, vi.
const copy = {
  // Card kinds: the word at the top of each card (DESIGN.md, "Activity is one small card a transaction").
  kindDonated: ["Donated", "Nag-donate", "Donasi", "Đã quyên góp"],
  kindSent: ["Sent", "Ipinadala", "Terkirim", "Đã gửi"],
  kindReceived: ["Received", "Natanggap", "Diterima", "Đã nhận"],
  kindTopup: ["Top up", "Nag-top up", "Isi saldo", "Nạp tiền"],
  kindWithdraw: ["Withdraw", "Nag-withdraw", "Penarikan", "Đã rút"],
  kindContributed: ["Contributed", "Nag-ambag", "Kontribusi", "Đã đóng góp"],
  kindDeposit: ["Deposit", "Deposito", "Setoran", "Tiền góp"],
  kindRefund: ["Refund", "Refund", "Refund", "Hoàn tiền"],
  kindPayout: ["Payout", "Payout", "Pencairan", "Chi trả"],
  // An organizer tip (organizer_tips): "Tip · to @organizer" for the tipper, "Tip · from @x" (or Anonymous) for the organizer.
  kindTip: ["Tip", "Tip", "Tip", "Tiền tip"],
  anonymousTipper: ["Anonymous", "Anonimo", "Anonim", "Ẩn danh"],
  // Salapi's 100 USDC sign-up grant (usdc_grants): "Welcome USDC · from Salapi", on the card and as the receipt's title.
  // No v4.2 source label exists; the wording follows Top up's "100 Testnet USDC from Salapi".
  kindGrant: ["Welcome USDC", "Welcome USDC", "USDC sambutan", "USDC chào mừng"],
  // A USDC viewer's Friendbot XLM (account creation): the network-fee balance it funded, as Home's
  // "{amount} XLM for network fees" says (owner decision, 7 Dec 2026: XLM appears only as the network fee).
  kindNetworkFee: ["Network fees", "Network fee", "Biaya jaringan", "Phí mạng"],
  networkFeeNote: ["For Stellar network fees", "Para sa Stellar network fee", "Untuk biaya jaringan Stellar", "Dùng cho phí mạng Stellar"],
  anonymousTipNote: ["Shown as Anonymous in Salapi. Stellar transactions are public.", "Ipinapakita bilang Anonimo sa Salapi. Pampubliko ang mga transaksyon sa Stellar.", "Ditampilkan sebagai Anonim di Salapi. Transaksi Stellar bersifat publik.", "Hiển thị là Ẩn danh trong Salapi. Giao dịch trên Stellar là công khai."],
  sideTo: ["to", "para sa", "ke", "đến"],
  sideFrom: ["from", "mula sa", "dari", "từ"],
  // Receipt titles (the top bar of a receipt).
  titleTransfer: ["Transfer", "Transfer", "Transfer", "Chuyển tiền"],
  titleDonation: ["Donation", "Donasyon", "Donasi", "Quyên góp"],
  titleVault: ["Vault contribution", "Ambag sa Vault", "Kontribusi Vault", "Đóng góp Vault"],
  titleRoomDeposit: ["Room deposit", "Deposito sa room", "Setoran room", "Tiền góp room"],
  titleRoomRefund: ["Room refund", "Refund ng room", "Refund room", "Hoàn tiền room"],
  titleRefund: ["Refund", "Refund", "Refund", "Hoàn tiền"],
  titlePayout: ["Payout", "Payout", "Pencairan", "Chi trả"],
  titleTip: ["Tip", "Tip", "Tip", "Tiền tip"],
  titleTopup: ["Top up", "Top up", "Isi saldo", "Nạp tiền"],
  titleWithdrawal: ["Withdrawal", "Withdrawal", "Penarikan", "Rút tiền"],
  titleSavingsDeposit: ["Savings deposit", "Deposito sa savings", "Setoran tabungan", "Gửi tiết kiệm"],
  titleSavingsWithdrawal: ["Savings withdrawal", "Withdrawal sa savings", "Penarikan tabungan", "Rút tiết kiệm"],
  receipt: ["Receipt", "Resibo", "Bukti transaksi", "Biên lai"],
  // Missing and unavailable receipts (ReceiptMissing).
  missingTitle: ["This receipt doesn't exist", "Walang ganitong resibo", "Bukti transaksi ini tidak ada", "Biên lai này không tồn tại"],
  missingLine: ["Check the link, or find it in your activity.", "Suriin ang link, o hanapin ito sa activity mo.", "Periksa tautannya, atau cari di aktivitasmu.", "Kiểm tra liên kết, hoặc tìm trong hoạt động của bạn."],
  openActivity: ["Open Activity", "Buksan ang Activity", "Buka Aktivitas", "Mở Hoạt động"],
  unavailableTitle: ["This receipt can't be loaded right now", "Hindi ma-load ang resibong ito ngayon", "Bukti transaksi ini belum bisa dimuat", "Hiện không tải được biên lai này"],
  unavailableLine: ["Try again in a moment.", "Subukan ulit mamaya.", "Coba lagi sebentar lagi.", "Vui lòng thử lại sau giây lát."],
  tryAgain: ["Try again", "Subukan ulit", "Coba lagi", "Thử lại"],
  // Receipt rows.
  date: ["Date", "Petsa", "Tanggal", "Ngày"],
  from: ["From", "Mula sa", "Dari", "Từ"],
  to: ["To", "Para sa", "Ke", "Đến"],
  you: ["You", "Ikaw", "Kamu", "Bạn"],
  yourWallet: ["Your wallet", "Wallet mo", "Wallet kamu", "Ví của bạn"],
  disasterVault: ["Disaster Vault", "Disaster Vault", "Disaster Vault", "Disaster Vault"],
  causeReceives: ["Cause receives", "Matatanggap ng cause", "Diterima galang dana", "Mục đích nhận"],
  organizerFee: ["Organizer fee · {percent}", "Organizer fee · {percent}", "Biaya penggalang · {percent}", "Phí người tổ chức · {percent}"],
  vaultFee: ["Disaster Vault · 1%", "Disaster Vault · 1%", "Disaster Vault · 1%", "Disaster Vault · 1%"],
  platformFee: ["Platform fee · 1%", "Platform fee · 1%", "Biaya platform · 1%", "Phí nền tảng · 1%"],
  total: ["Total", "Kabuuan", "Total", "Tổng cộng"],
  feeHeld: ["Fee shares stay in the cause's escrow until a stage is paid out.", "Nananatili sa escrow ng cause ang mga fee hanggang mabayaran ang isang stage.", "Bagian biaya tetap di escrow galang dana sampai sebuah tahap dicairkan.", "Phần phí được giữ trong escrow của mục đích gây quỹ cho đến khi một giai đoạn được chi trả."],
  receiptId: ["Receipt ID", "Receipt ID", "ID bukti", "Mã biên lai"],
  recipientWallet: ["Recipient wallet", "Wallet ng tatanggap", "Wallet penerima", "Ví người nhận"],
  senderWallet: ["Sender wallet", "Wallet ng nagpadala", "Wallet pengirim", "Ví người gửi"],
  contractRoutingId: ["Contract routing ID", "Contract routing ID", "ID routing kontrak", "ID định tuyến hợp đồng"],
  copy: ["Copy {what}", "Kopyahin ang {what}", "Salin {what}", "Sao chép {what}"],
  copied: ["Copied", "Nakopya", "Disalin", "Đã sao chép"],
  copyFailed: ["Could not copy", "Hindi nakopya", "Gagal disalin", "Không thể sao chép"],
  confirmed: ["Confirmed", "Kumpirmado", "Terkonfirmasi", "Đã xác nhận"],
  viewCause: ["View cause", "Tingnan ang cause", "Lihat galang dana", "Xem mục đích gây quỹ"],
  viewVault: ["View Disaster Vault", "Tingnan ang Disaster Vault", "Lihat Disaster Vault", "Xem Disaster Vault"],
  viewRoom: ["View room", "Tingnan ang room", "Lihat room", "Xem room"],
  viewSavings: ["View Smart Savings", "Tingnan ang Smart Savings", "Lihat Smart Savings", "Xem Smart Savings"],
  sendAgain: ["Send again", "Magpadala ulit", "Kirim lagi", "Gửi lại"],
  sendTo: ["Send to {name}", "Magpadala kay {name}", "Kirim ke {name}", "Gửi đến {name}"],
  viewOnStellar: ["View on Stellar", "Tingnan sa Stellar", "Lihat di Stellar", "Xem trên Stellar"],
  getHelp: ["Get help", "Humingi ng tulong", "Dapatkan bantuan", "Nhận trợ giúp"],
  done: ["Done", "Tapos", "Selesai", "Xong"],
  share: ["Share", "Ibahagi", "Bagikan", "Chia sẻ"],
  linkCopied: ["Link copied", "Nakopya ang link", "Tautan disalin", "Đã sao chép liên kết"],
  shareFailed: ["Could not share this receipt", "Hindi maibahagi ang resibong ito", "Bukti ini tidak dapat dibagikan", "Không thể chia sẻ biên lai này"],
  // The thank-you poster of a donation (PosterSheet + drawDonationPoster).
  makingPoster: ["Making the poster…", "Ginagawa ang poster…", "Membuat poster…", "Đang tạo poster…"],
  posterUnavailable: ["The poster is unavailable.", "Hindi available ang poster.", "Poster tidak tersedia.", "Không có poster."],
  posterAlt: ["The poster to share", "Ang poster na ibabahagi", "Poster untuk dibagikan", "Poster để chia sẻ"],
  download: ["Download", "I-download", "Unduh", "Tải xuống"],
  copyLink: ["Copy link", "Kopyahin ang link", "Salin tautan", "Sao chép liên kết"],
  posterSaved: ["Poster saved", "Na-save ang poster", "Poster disimpan", "Đã lưu poster"],
  posterSavedShare: ["Poster saved. Share it from your photos.", "Na-save ang poster. Ibahagi ito mula sa photos mo.", "Poster disimpan. Bagikan dari galerimu.", "Đã lưu poster. Hãy chia sẻ từ thư viện ảnh."],
  // The poster of a plain transfer (drawTransferPoster) and the words shared with it. A name is always an @username;
  // without one the sentence names nobody, so no wallet address reaches the picture or the message.
  transferPosterSent: ["You sent {amount} to {name}", "Nagpadala ka ng {amount} kay {name}", "Kamu mengirim {amount} ke {name}", "Bạn đã gửi {amount} cho {name}"],
  transferPosterSentAnon: ["You sent {amount}", "Nagpadala ka ng {amount}", "Kamu mengirim {amount}", "Bạn đã gửi {amount}"],
  transferPosterReceived: ["{name} sent you {amount}", "Pinadalhan ka ni {name} ng {amount}", "{name} mengirimimu {amount}", "{name} đã gửi bạn {amount}"],
  transferPosterReceivedAnon: ["You received {amount}", "Nakatanggap ka ng {amount}", "Kamu menerima {amount}", "Bạn đã nhận {amount}"],
  transferShareSent: ["You sent {amount} to {name} on Salapi", "Nagpadala ka ng {amount} kay {name} sa Salapi", "Kamu mengirim {amount} ke {name} di Salapi", "Bạn đã gửi {amount} cho {name} trên Salapi"],
  transferShareSentAnon: ["You sent {amount} on Salapi", "Nagpadala ka ng {amount} sa Salapi", "Kamu mengirim {amount} di Salapi", "Bạn đã gửi {amount} trên Salapi"],
  transferShareReceived: ["{name} sent you {amount} on Salapi", "Pinadalhan ka ni {name} ng {amount} sa Salapi", "{name} mengirimimu {amount} di Salapi", "{name} đã gửi bạn {amount} trên Salapi"],
  transferShareReceivedAnon: ["You received {amount} on Salapi", "Nakatanggap ka ng {amount} sa Salapi", "Kamu menerima {amount} di Salapi", "Bạn đã nhận {amount} trên Salapi"],
  messageCopied: ["Message and link copied", "Nakopya ang mensahe at link", "Pesan dan tautan disalin", "Đã sao chép tin nhắn và liên kết"],
  close: ["Close", "Isara", "Tutup", "Đóng"],
  giftAmount: ["I gave {amount}", "Nagbigay ako ng {amount}", "Aku berdonasi {amount}", "Tôi đã góp {amount}"],
  giftTo: ["to {title}", "sa {title}", "untuk {title}", "cho {title}"],
  giftVault: ["Includes {amount} for the Disaster Vault", "Kasama ang {amount} para sa Disaster Vault", "Termasuk {amount} untuk Disaster Vault", "Gồm {amount} cho Disaster Vault"],
  // An XLM receipt's dollars at its transaction time (PR-13, DESIGN.md §1.4), never today's price. CoinGecko is a name.
  valueOnDate: ["Value on {date} · CoinGecko", "Halaga noong {date} · CoinGecko", "Nilai pada {date} · CoinGecko", "Giá trị ngày {date} · CoinGecko"],
  // A USDC viewer's earlier XLM movement with no dollar price from its time: never its XLM in place of the dollars
  // (owner decision, 7 Dec 2026: for a USDC viewer XLM appears only as the network fee).
  valueUnavailable: ["Value unavailable", "Hindi available ang halaga", "Nilai tidak tersedia", "Chưa có giá trị"],
  // Activity guest state (Activity55).
  signInTitle: ["Sign in to see your activity", "Mag-sign in para makita ang activity mo", "Masuk untuk melihat aktivitasmu", "Đăng nhập để xem hoạt động của bạn"],
  signIn: ["Sign in", "Mag-sign in", "Masuk", "Đăng nhập"],
  // Inbox times (Notifications12): "Just now", "2m", "1h", then the day.
  justNow: ["Just now", "Ngayon lang", "Baru saja", "Vừa xong"],
  minutes: ["{n}m", "{n}m", "{n} mnt", "{n} phút"],
  hours: ["{n}h", "{n}h", "{n} jam", "{n} giờ"],
  yesterday: ["Yesterday", "Kahapon", "Kemarin", "Hôm qua"],
  days: ["{n}d", "{n}d", "{n} hari", "{n} ngày"],
} as const satisfies Record<string, readonly [string, string, string, string]>;

export type ActivityReceiptKey = keyof typeof copy;
const index = (locale: Locale | undefined) => locale === "tl" ? 1 : locale === "id" ? 2 : locale === "vi" ? 3 : 0;

export function receiptCopy(locale: Locale | undefined) {
  const i = index(locale);
  return (key: ActivityReceiptKey, variables?: Record<string, string | number>) =>
    copy[key][i].replace(/\{(\w+)\}/g, (match, name: string) => variables?.[name] === undefined ? match : String(variables[name]));
}

/** The date of a value at the time, in the reader's language: "Dec 3, 2026" (the transaction's own day). */
export function valueDate(value: string, locale: Locale | undefined): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale ?? "en", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

/** The prototype's inbox time: "Just now", "2m", "1h" today; "Yesterday", "3d" this week; then the date. */
export function inboxTime(value: string, locale: Locale, now = new Date()): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const t = receiptCopy(locale);
  const minutes = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 60_000));
  const startOf = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  if (days <= 0) {
    if (minutes < 1) return t("justNow");
    if (minutes < 60) return t("minutes", { n: minutes });
    return t("hours", { n: Math.floor(minutes / 60) });
  }
  if (days === 1) return t("yesterday");
  if (days < 7) return t("days", { n: days });
  return new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale, {
    day: "numeric", month: "short", ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }).format(date);
}
