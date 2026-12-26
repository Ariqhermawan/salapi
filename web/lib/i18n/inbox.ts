import type { Locale } from "./config";

/** Notifications12's notice lines (source `state/store.ts`: each wallet movement writes its own line), for the
 *  movements this app really confirms on Stellar. English is the key; each row is [Tagalog, Indonesian,
 *  Vietnamese]. `{amount}`, `{name}` and `{room}` are filled by `inboxCopy`. */
export const INBOX_COPY = {
  "Your {amount} donation was confirmed": ["Confirmed na ang {amount} na donation mo", "Donasi {amount} kamu sudah dikonfirmasi", "Khoản quyên góp {amount} của bạn đã được xác nhận"],
  "Your {amount} for disaster relief was confirmed": ["Nakumpirma ang {amount} mo para sa tulong sa sakuna", "{amount} kamu untuk bantuan bencana sudah dikonfirmasi", "{amount} bạn góp cho cứu trợ thiên tai đã được xác nhận"],
  "Your {amount} deposit is locked in {room}": ["Naka-lock na sa {room} ang {amount} na deposit mo", "Setoran {amount} kamu sudah dikunci di {room}", "Khoản cọc {amount} của bạn đã được khóa trong {room}"],
  "Your {amount} deposit is back in your balance": ["Balik na sa balance mo ang {amount} na deposit mo", "Setoran {amount} kamu sudah balik ke saldo", "Khoản cọc {amount} đã được hoàn về số dư của bạn"],
  "You received the {amount} pot": ["Natanggap mo ang pot na {amount}", "Kamu dapat pot {amount}", "Bạn đã nhận quỹ {amount}"],
  "Your {amount} refund arrived": ["Dumating na ang refund mong {amount}", "Refund {amount} kamu sudah masuk", "Bạn đã nhận khoản hoàn tiền {amount}"],
  "{amount} released to you": ["Na-release na sa iyo ang {amount}", "{amount} sudah dicairkan ke kamu", "{amount} đã được giải ngân cho bạn"],
  "You received {amount} for disaster relief": ["Nakatanggap ka ng {amount} para sa tulong sa sakuna", "Kamu dapat {amount} untuk bantuan bencana", "Bạn đã nhận {amount} cho cứu trợ thiên tai"],
  "Your withdrawal of {amount} was confirmed": ["Confirmed na ang {amount} na withdrawal mo", "Tarik dana {amount} kamu sudah dikonfirmasi", "Lệnh rút {amount} của bạn đã được xác nhận"],
  // Through the payment partner (`cashout`): the network confirms the USDC, never that the partner paid it out.
  "{amount} was sent to the payment partner": ["Naipadala ang {amount} sa payment partner", "{amount} sudah dikirim ke mitra pembayaran", "Đã gửi {amount} đến đối tác thanh toán"],
  // Money added through that partner, under the name of its screen (`topup`).
  "You added {amount}": ["Nag-top up ka ng {amount}", "Isi saldo {amount} sudah masuk", "Nạp tiền thành công {amount}"],
  "Top up of {amount} credited": ["Pasok na ang {amount} na top up mo", "Isi saldo {amount} sudah masuk", "Nạp tiền thành công {amount}"],
  // Salapi's USDC sign-up grant (usdc_grants).
  "Salapi added {amount} to your wallet": ["May {amount} ka mula sa Salapi sa wallet mo", "Salapi menambahkan {amount} ke wallet kamu", "Salapi đã tặng {amount} vào ví của bạn"],
  "@{name} received your {amount}": ["Natanggap ni @{name} ang {amount} mo", "{amount} kamu sudah diterima @{name}", "@{name} đã nhận {amount} của bạn"],
  "You sent {amount}": ["Nagpadala ka ng {amount}", "Kamu mengirim {amount}", "Bạn đã chuyển {amount}"],
  "@{name} sent you {amount}": ["Pinadalhan ka ni @{name} ng {amount}", "@{name} mengirim {amount} ke kamu", "@{name} đã chuyển cho bạn {amount}"],
  "You received {amount}": ["Nakatanggap ka ng {amount}", "Kamu menerima {amount}", "Bạn đã nhận {amount}"],
  // Organizer tips (organizer_tips): an Anonymous tip names nobody, whatever else the page knows about its sender.
  "@{name} received your {amount} tip": ["Natanggap ni @{name} ang tip mong {amount}", "Tip {amount} kamu sudah diterima @{name}", "@{name} đã nhận {amount} tiền tip của bạn"],
  "You tipped {amount}": ["Nag-tip ka ng {amount}", "Kamu kasih tip {amount}", "Bạn đã tặng {amount} tiền tip"],
  "@{name} tipped you {amount}": ["Nag-tip sa'yo si @{name} ng {amount}", "@{name} kasih kamu tip {amount}", "@{name} đã tặng bạn {amount} tiền tip"],
  "Anonymous tipped you {amount}": ["Nag-tip sa iyo si Anonimo ng {amount}", "Anonim kasih kamu tip {amount}", "Ẩn danh đã tặng bạn {amount} tiền tip"],
  // The tipper is not Anonymous, only their name is not known here.
  "You received a {amount} tip": ["Nakatanggap ka ng {amount} na tip", "Kamu menerima tip {amount}", "Bạn đã nhận {amount} tiền tip"],
  "Tip · Anonymous": ["Tip · Anonimo", "Tip · Anonim", "Tiền tip · Ẩn danh"],
  "Tip · @{name}": ["Tip · @{name}", "Tip · @{name}", "Tiền tip · @{name}"],
  "Sent · @{name}": ["Ipinadala · @{name}", "Dikirim · @{name}", "Đã gửi · @{name}"],
  "Received · @{name}": ["Natanggap · @{name}", "Diterima · @{name}", "Đã nhận · @{name}"],
  "{title} posted proof. Rate it": ["Nag-post ng proof ang {title}. I-rate mo na", "{title} sudah unggah bukti. Yuk, kasih nilai", "{title} vừa đăng bằng chứng. Đánh giá ngay"],
  "Stage {stage} of {stages} · You gave to this stage": ["Stage {stage} of {stages} · Nag-donate ka sa stage na ito", "Tahap {stage} dari {stages} · Kamu ikut donasi di tahap ini", "Giai đoạn {stage}/{stages} · Bạn đã góp cho giai đoạn này"],
  "You gave to this cause": ["Nag-donate ka sa cause na ito", "Kamu ikut donasi di galang dana ini", "Bạn đã góp cho mục đích này"],
  "Post your proof by {date}": ["I-post ang proof mo hanggang {date}", "Unggah buktimu paling lambat {date}", "Đăng bằng chứng chậm nhất {date}"],
  // Cause v5: what donors hear of a withdrawal and its photos, and the organizer's turn. Never where the money went, and
  // never "withdrawn" for money that is not with the organizer yet. The amount leads: a long title is cut on a phone.
  "{amount} withdrawn from {title}": ["Na-withdraw ang {amount} mula sa {title}", "{amount} ditarik dari {title}", "Đã rút {amount} từ {title}"],
  "{amount} on its way to the organizer of {title}": ["Papunta na ang {amount} sa organizer ng {title}", "{amount} dalam perjalanan ke penggalang {title}", "{amount} đang chuyển tới người tổ chức {title}"],
  "{amount} goes back to the donors of {title}": ["Ibabalik ang {amount} sa mga donor ng {title}", "{amount} kembali ke donatur {title}", "{amount} được trả lại cho người quyên góp của {title}"],
  "Salapi stopped it before it reached the organizer": ["Itinigil ito ng Salapi bago umabot sa organizer", "Dihentikan Salapi sebelum sampai ke penggalang dana", "Salapi đã dừng lại trước khi đến tay người tổ chức"],
  "New photos of what {title} bought": ["Bagong photos ng nabili ng {title}", "Foto baru hasil belanja {title}", "Ảnh mới về những gì {title} đã mua"],
  "Post photos of what the money bought": ["I-post ang photos ng nabili ng pera", "Unggah foto barang yang dibeli", "Đăng ảnh những gì đã mua bằng tiền này"],
  "Refund open: you can take back {amount}": ["Bukas na ang refund mong {amount}", "Refund dibuka: ambil kembali {amount}", "Đã mở hoàn tiền: bạn có thể nhận lại {amount}"],
  "Refund open: you can take back your gift": ["Bukas na ang refund ng donation mo", "Refund dibuka: ambil kembali donasimu", "Đã mở hoàn tiền: bạn có thể nhận lại khoản quyên góp"],
  "{title} is live": ["Live na ang {title}", "{title} sudah LIVE", "{title} đã mở nhận quyên góp"],
  "Your cause is open for donations": ["Bukas na sa donations ang cause mo", "Galang dana kamu sudah bisa terima donasi", "Mục đích của bạn đã mở nhận quyên góp"],
  // The result of this account's own identity check (Didit), which a cause needs before it starts.
  "Identity check passed": ["Pasado ang identity check", "Pemeriksaan identitas lolos", "Đã qua kiểm tra danh tính"],
  "You can start a cause now": ["Puwede ka nang magsimula ng fundraiser", "Kamu sudah bisa memulai galang dana", "Bạn có thể bắt đầu một mục đích"],
  "Your identity check needs one more try": ["Kailangan ng isang subok pa ang identity check mo", "Pemeriksaan identitasmu perlu dicoba sekali lagi", "Bạn cần thử lại phần kiểm tra danh tính"],
  "Tap to see what to do": ["I-tap para makita ang gagawin", "Ketuk untuk melihat caranya", "Nhấn để xem cần làm gì"],
  "Identity check not approved": ["Hindi na-approve ang identity check", "Pemeriksaan identitas belum disetujui", "Kiểm tra danh tính chưa được duyệt"],
  "Tap to see what you can do": ["I-tap para makita ang puwede mong gawin", "Ketuk untuk melihat langkah berikutnya", "Nhấn để xem bạn có thể làm gì"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type InboxPhrase = keyof typeof INBOX_COPY;

export function inboxCopy(locale: Locale | string | undefined, phrase: InboxPhrase, vars: Record<string, string | number> = {}): string {
  const row = INBOX_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
