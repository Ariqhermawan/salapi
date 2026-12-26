import type { Locale } from "./config";

// Activity cards, full receipts, the missing-receipt state and inbox times, in the prototype's
// words (ActivityCard, ReceiptView, ReceiptMissing, Notifications12). Order: en, tl, id, vi.
const copy = {
  // Card kinds: the word at the top of each card (DESIGN.md, "Activity is one small card a transaction").
  kindDonated: ["Donated", "Nag-donate", "Donasi", "Đã quyên góp"],
  kindSent: ["Sent", "Ipinadala", "Terkirim", "Đã gửi"],
  kindReceived: ["Received", "Natanggap", "Diterima", "Đã nhận"],
  kindTopup: ["Top up", "Nag-top up", "Isi saldo", "Nạp tiền"],
  // Money added through the payment partner (`topup`): the name of the screen that brings it (owner, 24 Dec 2026).
  kindAddMoney: ["Add money", "Nag-top up", "Isi saldo", "Nạp tiền"],
  kindWithdraw: ["Withdraw", "Nag-withdraw", "Tarik dana", "Đã rút"],
  kindContributed: ["Contributed", "Nag-ambag", "Kontribusi", "Đã đóng góp"],
  kindDeposit: ["Deposit", "Deposit", "Setoran", "Tiền góp"],
  kindRefund: ["Refund", "Refund", "Refund", "Hoàn tiền"],
  kindPayout: ["Payout", "Payout", "Pencairan", "Chi trả"],
  // An organizer tip (organizer_tips): "Tip · to @organizer" for the tipper, "Tip · from @x" (or Anonymous) for the organizer.
  kindTip: ["Tip", "Tip", "Tip", "Tiền tip"],
  anonymousTipper: ["Anonymous", "Anonimo", "Anonim", "Ẩn danh"],
  // Salapi's 100 USDC sign-up grant (usdc_grants): "Welcome USDC · from Salapi", on the card and as the receipt's title.
  // No v4.2 source label exists; the wording follows Top up's "100 Testnet USDC from Salapi".
  kindGrant: ["Welcome USDC", "Welcome USDC", "USDC selamat datang", "USDC chào mừng"],  anonymousTipNote: ["Shown as Anonymous in Salapi. Stellar transactions are public.", "Anonimo ang lalabas sa Salapi. Public ang mga transaksyon sa Stellar.", "Di Salapi, namamu tampil sebagai Anonim. Transaksi Stellar tetap publik.", "Trên Salapi, bạn hiển thị là Ẩn danh. Giao dịch trên Stellar là công khai."],
  sideTo: ["to", "para sa", "ke", "đến"],
  sideFrom: ["from", "mula sa", "dari", "từ"],
  sideFor: ["for", "para sa", "untuk", "cho"],
  // Receipt titles (the top bar of a receipt).
  titleDonation: ["Donation", "Donasyon", "Donasi", "Quyên góp"],
  titleVault: ["Disaster relief gift", "Ambag sa sakuna", "Donasi bencana", "Đóng góp cứu trợ"],
  titleRoomDeposit: ["Room deposit", "Deposit sa room", "Setoran room", "Tiền góp room"],
  titleRoomRefund: ["Room refund", "Refund ng room", "Refund room", "Hoàn tiền room"],
  titleRefund: ["Refund", "Refund", "Refund", "Hoàn tiền"],
  titlePayout: ["Payout", "Payout", "Pencairan", "Chi trả"],
  titleTip: ["Tip", "Tip", "Tip", "Tiền tip"],
  titleTopup: ["Top up", "Top up", "Isi saldo", "Nạp tiền"],
  titleAddMoney: ["Add money", "Top up", "Isi saldo", "Nạp tiền"],
  titleWithdrawal: ["Withdrawal", "Withdrawal", "Tarik dana", "Rút tiền"],
  titleSavingsDeposit: ["Savings deposit", "Deposit sa savings", "Setoran tabungan", "Gửi tiết kiệm"],
  titleSavingsWithdrawal: ["Savings withdrawal", "Withdrawal sa savings", "Tarik tabungan", "Rút tiết kiệm"],
  receipt: ["Receipt", "Receipt", "Bukti transaksi", "Biên lai"],
  // Missing and unavailable receipts (ReceiptMissing).
  missingTitle: ["This receipt doesn't exist", "Walang ganitong receipt", "Bukti transaksinya nggak ditemukan", "Biên lai này không tồn tại"],
  missingLine: ["Check the link, or find it in your activity.", "I-check ang link, o hanapin ito sa activity mo.", "Cek link-nya, atau cari di Aktivitas kamu.", "Kiểm tra lại đường dẫn, hoặc tìm trong mục Hoạt động."],
  openActivity: ["Open Activity", "Buksan ang Activity", "Buka Aktivitas", "Mở Hoạt động"],
  unavailableTitle: ["This receipt can't be loaded right now", "Hindi ma-load ang receipt na ito ngayon", "Bukti transaksi belum bisa dibuka", "Hiện không tải được biên lai này"],
  unavailableLine: ["Try again in a moment.", "Subukan ulit mamaya.", "Coba lagi sebentar, ya.", "Vui lòng thử lại sau giây lát."],
  tryAgain: ["Try again", "Subukan ulit", "Coba lagi", "Thử lại"],
  // Receipt rows.
  date: ["Date", "Petsa", "Tanggal", "Ngày"],
  from: ["From", "Mula sa", "Dari", "Từ"],
  to: ["To", "Para sa", "Ke", "Đến"],
  you: ["You", "Ikaw", "Kamu", "Bạn"],
  yourWallet: ["Your wallet", "Wallet mo", "Wallet kamu", "Ví của bạn"],
  disasterVault: ["Disaster relief", "Tulong sa sakuna", "Bantuan bencana", "Cứu trợ thiên tai"],
  // On a gift opened from a row that holds its tip: the tip was a transaction of its own (Cause v3 and v4).
  tipReceipt: ["The tip has its own receipt", "May sariling receipt ang tip", "Tip punya bukti transaksi sendiri", "Tiền tip có biên lai riêng"],
  causeReceives: ["Cause receives", "Matatanggap ng cause", "Diterima galang dana", "Mục đích nhận được"],
  // A gift's parts, as on donate Review: the share of the gift is printed under each amount.
  organizerFee: ["Organizer fee", "Organizer fee", "Bagian penggalang dana", "Phí người tổ chức"],
  platformFee: ["Platform fee", "Platform fee", "Biaya platform", "Phí nền tảng"],
  // A tip through the tip router (13 Dec 2026): the organizer's 98%, then Salapi's one fee of 2%.
  organizerGets: ["Organizer gets", "Matatanggap ng organizer", "Diterima penggalang dana", "Người tổ chức nhận"],
  feeHeld: ["Fee shares stay in the cause's escrow until a stage is paid out.", "Nasa escrow muna ng cause ang mga fee hanggang ma-pay out ang isang stage.", "Bagian biaya ditahan di escrow galang dana sampai satu tahap dicairkan.", "Phần phí được giữ trong escrow của mục đích cho đến khi một giai đoạn được chi trả."],
  amount: ["Amount", "Halaga", "Jumlah", "Số tiền"],
  // /tx/<hash> only, and only when it differs from the figure read to the cent ("$4.4599999" against "$4.46").
  exactAmount: ["Exact amount", "Eksaktong halaga", "Jumlah persis", "Số tiền chính xác"],
  memo: ["Memo", "Memo", "Memo", "Memo"],
  receiptId: ["Receipt ID", "Receipt ID", "ID transaksi", "Mã biên lai"],
  recipientWallet: ["Recipient wallet", "Wallet ng tatanggap", "Wallet penerima", "Ví người nhận"],
  senderWallet: ["Sender wallet", "Wallet ng nagpadala", "Wallet pengirim", "Ví người gửi"],
  contractRoutingId: ["Contract routing ID", "Contract routing ID", "ID routing kontrak", "ID định tuyến hợp đồng"],
  copy: ["Copy {what}", "I-copy ang {what}", "Salin {what}", "Sao chép {what}"],
  copied: ["Copied", "Na-copy na", "Disalin", "Đã sao chép"],
  copyFailed: ["Could not copy", "Hindi ma-copy", "Gagal menyalin", "Không thể sao chép"],
  confirmed: ["Confirmed", "Kumpirmado", "Terkonfirmasi", "Đã xác nhận"],
  viewOrganizer: ["View organizer", "Tingnan ang organizer", "Lihat penggalang dana", "Xem người tổ chức"],
  viewCause: ["View cause", "Tingnan ang cause", "Lihat galang dana", "Xem mục đích"],
  viewVault: ["View Disaster Vault", "Tingnan ang Disaster Vault", "Lihat Disaster Vault", "Xem Disaster Vault"],
  viewRoom: ["View room", "Tingnan ang room", "Lihat room", "Xem room"],
  viewSavings: ["View Smart Savings", "Tingnan ang Smart Savings", "Lihat Smart Savings", "Xem Smart Savings"],
  sendAgain: ["Send again", "Magpadala ulit", "Kirim lagi", "Gửi lại"],
  sendTo: ["Send to {name}", "Magpadala kay {name}", "Kirim ke {name}", "Gửi đến {name}"],
  viewOnStellar: ["View on Stellar", "Tingnan sa Stellar", "Lihat di Stellar", "Xem trên Stellar"],
  getHelp: ["Get help", "Humingi ng help", "Minta bantuan", "Trợ giúp"],
  done: ["Done", "Tapos na", "Selesai", "Xong"],
  share: ["Share", "I-share", "Bagikan", "Chia sẻ"],
  linkCopied: ["Link copied", "Na-copy ang link", "Link disalin", "Đã sao chép đường dẫn"],
  shareFailed: ["Could not share this receipt", "Hindi ma-share ang receipt na ito", "Bukti transaksi ini gagal dibagikan", "Không chia sẻ được biên lai này"],
  // The thank-you poster of a donation (PosterSheet + drawDonationPoster).
  makingPoster: ["Making the poster…", "Ginagawa ang poster…", "Membuat poster…", "Đang tạo poster…"],
  posterUnavailable: ["The poster is unavailable.", "Wala pang poster.", "Poster belum tersedia.", "Hiện chưa có poster."],
  posterAlt: ["The poster to share", "Ang poster na ishe-share", "Poster untuk dibagikan", "Poster để chia sẻ"],
  download: ["Download", "I-download", "Unduh", "Tải xuống"],
  copyLink: ["Copy link", "I-copy ang link", "Salin link", "Sao chép đường dẫn"],
  posterSaved: ["Poster saved", "Na-save ang poster", "Poster tersimpan", "Đã lưu poster"],
  posterSavedShare: ["Poster saved. Share it from your photos.", "Na-save ang poster. I-share mo ito mula sa photos mo.", "Poster tersimpan. Bagikan dari galeri kamu.", "Đã lưu poster. Hãy chia sẻ từ thư viện ảnh."],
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
  // The poster a tipper shares (drawTipPoster, owner pick A4, 14 Dec 2026): written for the friends who see it, so they
  // tip too. It thanks the organizer in general and names no cause.
  tipPosterHeadline: ["I tipped {name} {amount}", "Nag-tip ako ng {amount} kay {name}", "Aku memberi tip {amount} ke {name}", "Tôi đã tip {amount} cho {name}"],
  tipPosterBody: ["A thank-you for the causes they open on Salapi. Small tips keep organizers going.",
    "Pasasalamat sa mga fundraiser na binubuksan nila sa Salapi. Ang maliliit na tip ang nagpapatuloy sa mga organizer.",
    "Terima kasih atas galang dana yang mereka buka di Salapi. Tip kecil bikin mereka terus semangat.",
    "Lời cảm ơn cho những mục đích họ mở trên Salapi. Những khoản tip nhỏ giúp người tổ chức tiếp tục."],
  tipPosterAction: ["Tip {name} too", "Mag-tip ka rin kay {name}", "Ikut beri tip ke {name}", "Bạn cũng tip cho {name}"],
  tipShareMessage: ["I just tipped {name} on Salapi to thank them for organizing. Small tips keep organizers going. Tip them too:",
    "Nag-tip ako kay {name} sa Salapi bilang pasasalamat sa pag-organize. Ang maliliit na tip ang nagpapatuloy sa mga organizer. Mag-tip ka rin:",
    "Aku baru memberi tip ke {name} di Salapi sebagai terima kasih sudah menggalang dana. Tip kecil bikin mereka terus semangat. Ikut beri tip juga:",
    "Tôi vừa tip cho {name} trên Salapi để cảm ơn họ đã tổ chức. Những khoản tip nhỏ giúp người tổ chức tiếp tục. Bạn cũng tip nhé:"],
  messageCopied: ["Message and link copied", "Na-copy ang message at link", "Pesan dan link disalin", "Đã sao chép tin nhắn và đường dẫn"],
  close: ["Close", "Isara", "Tutup", "Đóng"],
  giftAmount: ["I gave {amount}", "Nagbigay ako ng {amount}", "Aku donasi {amount}", "Tôi đã góp {amount}"],
  giftTo: ["to {title}", "sa {title}", "untuk {title}", "cho {title}"],
  giftFee: ["Includes {amount} for Salapi’s fee", "Kasama ang {amount} na fee ng Salapi", "Termasuk {amount} untuk biaya Salapi", "Gồm {amount} phí của Salapi"],
  // An XLM receipt's dollars at its transaction time (PR-13, DESIGN.md §1.4), never today's price. CoinGecko is a name.
  valueOnDate: ["Value on {date} · CoinGecko", "Halaga noong {date} · CoinGecko", "Nilai pada {date} · CoinGecko", "Giá trị ngày {date} · CoinGecko"],
  // A USDC viewer's earlier XLM movement with no dollar price from its time: never its XLM in place of the dollars
  // (owner decision, 7 Dec 2026: for a USDC viewer XLM appears only as the network fee).
  valueUnavailable: ["Value unavailable", "Hindi available ang halaga", "Nilai tidak tersedia", "Chưa có giá trị"],
  // Activity guest state (Activity55).
  signInTitle: ["Sign in to see your activity", "Mag-sign in para makita ang activity mo", "Masuk untuk lihat aktivitas kamu", "Đăng nhập để xem hoạt động của bạn"],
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
export function valueDate(value: string, locale: Locale | undefined, timeZone?: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale ?? "en", { timeZone, day: "numeric", month: "short", year: "numeric" }).format(date);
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
