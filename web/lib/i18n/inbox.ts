import type { Locale } from "./config";

/** Notifications12's notice lines (source `state/store.ts`: each wallet movement writes its own line), for the
 *  movements this app really confirms on Stellar. English is the key; each row is [Tagalog, Indonesian,
 *  Vietnamese]. `{amount}`, `{name}` and `{room}` are filled by `inboxCopy`. */
export const INBOX_COPY = {
  "Your {amount} donation was confirmed": ["Kumpirmado ang donasyon mong {amount}", "Donasi {amount}-mu dikonfirmasi", "Khoản quyên góp {amount} đã xác nhận"],
  "Your {amount} reached the Disaster Vault": ["Nakarating sa Disaster Vault ang {amount} mo", "{amount}-mu sudah sampai di Disaster Vault", "{amount} của bạn đã đến Disaster Vault"],
  "Your {amount} deposit is locked in {room}": ["Naka-lock sa {room} ang deposito mong {amount}", "Setoran {amount}-mu terkunci di {room}", "Khoản đặt cọc {amount} của bạn đã khóa trong {room}"],
  "Your {amount} deposit is back in your balance": ["Bumalik sa balanse mo ang deposito mong {amount}", "Setoran {amount}-mu kembali ke saldomu", "Khoản đặt cọc {amount} đã trở lại số dư của bạn"],
  "You received the {amount} pot": ["Natanggap mo ang pot na {amount}", "Kamu menerima pot {amount}", "Bạn đã nhận quỹ {amount}"],
  "Your {amount} refund arrived": ["Dumating na ang refund mong {amount}", "Refund {amount}-mu sudah masuk", "Khoản hoàn tiền {amount} đã đến"],
  "{amount} released to you": ["Inilabas sa iyo ang {amount}", "{amount} dicairkan kepadamu", "{amount} đã được giải ngân cho bạn"],
  "You received {amount} from the Disaster Vault": ["Nakatanggap ka ng {amount} mula sa Disaster Vault", "Kamu menerima {amount} dari Disaster Vault", "Bạn đã nhận {amount} từ Disaster Vault"],
  "Your withdrawal of {amount} was confirmed": ["Kumpirmado ang withdrawal mong {amount}", "Penarikan {amount}-mu dikonfirmasi", "Khoản rút {amount} của bạn đã xác nhận"],
  "Top up of {amount} credited": ["Na-credit ang top up na {amount}", "Isi saldo {amount} sudah masuk", "Đã cộng {amount} nạp tiền"],
  // Salapi's USDC sign-up grant, and a USDC viewer's Friendbot XLM (the network-fee balance, never money).
  "Salapi added {amount} to your wallet": ["Nagdagdag ang Salapi ng {amount} sa wallet mo", "Salapi menambahkan {amount} ke wallet kamu", "Salapi đã thêm {amount} vào ví của bạn"],
  "{amount} added for network fees": ["Naidagdag ang {amount} para sa network fee", "{amount} untuk biaya jaringan sudah masuk", "Đã thêm {amount} cho phí mạng"],
  "@{name} received your {amount}": ["Natanggap ni @{name} ang {amount} mo", "@{name} menerima {amount}-mu", "@{name} đã nhận {amount} của bạn"],
  "You sent {amount}": ["Nagpadala ka ng {amount}", "Kamu mengirim {amount}", "Bạn đã gửi {amount}"],
  "@{name} sent you {amount}": ["Pinadalhan ka ni @{name} ng {amount}", "@{name} mengirimimu {amount}", "@{name} đã gửi bạn {amount}"],
  "You received {amount}": ["Nakatanggap ka ng {amount}", "Kamu menerima {amount}", "Bạn đã nhận {amount}"],
  // Organizer tips (organizer_tips): an Anonymous tip names nobody, whatever else the page knows about its sender.
  "@{name} received your {amount} tip": ["Natanggap ni @{name} ang tip mong {amount}", "@{name} menerima tip {amount}-mu", "@{name} đã nhận {amount} tiền tip của bạn"],
  "You tipped {amount}": ["Nag-tip ka ng {amount}", "Kamu memberi tip {amount}", "Bạn đã tặng {amount} tiền tip"],
  "@{name} tipped you {amount}": ["Nag-tip sa iyo si @{name} ng {amount}", "@{name} memberimu tip {amount}", "@{name} đã tặng bạn {amount} tiền tip"],
  "Anonymous tipped you {amount}": ["Nag-tip sa iyo si Anonimo ng {amount}", "Anonim memberimu tip {amount}", "Ẩn danh đã tặng bạn {amount} tiền tip"],
  "Tip · Anonymous": ["Tip · Anonimo", "Tip · Anonim", "Tiền tip · Ẩn danh"],
  "Tip · @{name}": ["Tip · @{name}", "Tip · @{name}", "Tiền tip · @{name}"],
  "Sent · @{name}": ["Ipinadala · @{name}", "Dikirim · @{name}", "Đã gửi · @{name}"],
  "Received · @{name}": ["Natanggap · @{name}", "Diterima · @{name}", "Đã nhận · @{name}"],
  "{title} posted proof. Rate it": ["Nag-post ng patunay ang {title}. I-rate ito", "{title} sudah mengunggah bukti. Beri nilai", "{title} đã đăng bằng chứng. Hãy đánh giá"],
  "Stage {stage} of {stages} · You gave to this stage": ["Yugto {stage} ng {stages} · Nag-donate ka sa yugtong ito", "Tahap {stage} dari {stages} · Kamu berdonasi ke tahap ini", "Giai đoạn {stage}/{stages} · Bạn đã góp cho giai đoạn này"],
  "You gave to this cause": ["Nag-donate ka sa cause na ito", "Kamu berdonasi ke cause ini", "Bạn đã góp cho mục đích này"],
  "{title} is live": ["Live na ang {title}", "{title} sudah tayang", "{title} đã mở"],
  "Your cause is open for donations": ["Bukas na sa donasyon ang cause mo", "Cause-mu sudah dibuka untuk donasi", "Mục đích của bạn đã mở nhận quyên góp"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type InboxPhrase = keyof typeof INBOX_COPY;

export function inboxCopy(locale: Locale | string | undefined, phrase: InboxPhrase, vars: Record<string, string | number> = {}): string {
  const row = INBOX_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}
