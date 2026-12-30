import type { Locale } from "./config";

// Copy for a donor's refund from a Cause v5, shown only once refunds are open (components/cause-v5/RefundCard.tsx). English
// is the key; each row is [Tagalog, Indonesian, Vietnamese].
export const CAUSE_V5_REFUND_COPY = {
  // The cause's own line, once donors can take money back
  "Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn.": [
    "Sarado na ang donations at withdrawals. Puwedeng bawiin ng mga donor ang parte nila sa hindi na-withdraw.",
    "Donasi dan penarikan sudah ditutup. Donatur bisa mengambil kembali bagiannya dari dana yang belum ditarik.",
    "Đã đóng quyên góp và rút tiền. Người quyên góp có thể lấy lại phần của mình trong số tiền chưa được rút."],
  "Donors can take back their part of what was never withdrawn.": [
    "Puwedeng bawiin ng mga donor ang parte nila sa hindi na-withdraw.",
    "Donatur bisa mengambil kembali bagiannya dari dana yang belum ditarik.",
    "Người quyên góp có thể lấy lại phần của mình trong số tiền chưa được rút."],
  "Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of what was never withdrawn.": [
    "Itinigil ng Salapi ang fundraiser na ito. Hindi na ito tumatanggap ng donations, hindi makaka-withdraw ang organizer, at puwedeng bawiin ng mga donor ang parte nila sa hindi na-withdraw.",
    "Salapi menghentikan galang dana ini. Donasi ditutup, penggalang dana tidak bisa menarik dana, dan donatur bisa mengambil kembali bagiannya dari dana yang belum ditarik.",
    "Salapi đã dừng mục đích này. Mục đích không nhận quyên góp, người tổ chức không thể rút tiền, và người quyên góp có thể lấy lại phần của mình trong số tiền chưa được rút."],

  // The card
  "You can take money back": ["May mababawi kang pera", "Ada dana yang bisa kamu ambil kembali", "Bạn có thể lấy lại tiền"],
  "Your part of what was never withdrawn, after 2% to Salapi.": [
    "Parte mo sa hindi na-withdraw, bawas ang 2% para sa Salapi.",
    "Bagianmu dari dana yang belum ditarik, setelah 2% untuk Salapi.",
    "Phần của bạn trong số tiền chưa được rút, sau khi trừ 2% cho Salapi."],
  "Your part of what was never withdrawn. No fee is taken, because Salapi stopped this cause.": [
    "Parte mo sa hindi na-withdraw. Walang bawas na fee dahil itinigil ng Salapi ang fundraiser na ito.",
    "Bagianmu dari dana yang belum ditarik. Tidak ada potongan biaya karena Salapi menghentikan galang dana ini.",
    "Phần của bạn trong số tiền chưa được rút. Không trừ phí vì Salapi đã dừng mục đích này."],
  "Your tips and the organizer's fee that were still held. Nothing is taken off now, but the 2% Salapi took from a tip when you gave it does not come back.": [
    "Ang tips mo at ang fee ng organizer na naka-hold pa. Walang bawas ngayon, pero hindi na maibabalik ang 2% na kinuha ng Salapi sa tip noong ibinigay mo ito.",
    "Tipmu dan biaya penggalang dana yang masih ditahan. Sekarang tidak ada potongan, tapi potongan 2% untuk Salapi saat kamu memberi tip tidak kembali.",
    "Tip của bạn và phí người tổ chức vẫn đang được giữ. Lần này không trừ gì, nhưng khoản 2% Salapi đã thu khi bạn gửi tip thì không được hoàn lại."],
  "The 2% Salapi took from a tip when you gave it does not come back.": [
    "Hindi na maibabalik ang 2% na kinuha ng Salapi sa tip noong ibinigay mo ito.",
    "Potongan 2% untuk Salapi saat kamu memberi tip tidak kembali.",
    "Khoản 2% Salapi đã thu khi bạn gửi tip thì không được hoàn lại."],
  "Take it by {date}. After that, it goes to Salapi.": [
    "Kunin ito hanggang {date}. Pagkatapos niyon, mapupunta ito sa Salapi.",
    "Ambil paling lambat {date}. Setelah itu, dananya masuk ke Salapi.",
    "Hãy lấy chậm nhất là {date}. Sau đó tiền sẽ chuyển cho Salapi."],
  "Review refund": ["I-review ang refund", "Tinjau refund", "Xem lại hoàn tiền"],
  "{amount} is back in your wallet": ["Nasa wallet mo na ulit ang {amount}", "{amount} sudah kembali ke wallet kamu", "{amount} đã về lại ví của bạn"],
  "See receipt": ["Tingnan ang resibo", "Lihat bukti", "Xem biên nhận"],
  "Your refund is confirming": ["Kino-confirm pa ang refund mo", "Refund-mu sedang dikonfirmasi", "Khoản hoàn tiền đang được xác nhận"],
  "This can take a minute. Nothing more to do, and it is never paid twice.": [
    "Puwedeng abutin ito ng isang minuto. Wala ka nang kailangang gawin, at hindi ito mababayaran nang dalawang beses.",
    "Ini bisa makan waktu satu menit. Tidak ada lagi yang perlu kamu lakukan, dan dananya tidak akan dibayar dua kali.",
    "Có thể mất một phút. Bạn không cần làm gì thêm, và tiền không bao giờ được trả hai lần."],
  "Did you donate here?": ["Nag-donate ka ba rito?", "Pernah berdonasi di sini?", "Bạn đã quyên góp ở đây?"],
  "Sign in to see what you can take back.": ["Mag-sign in para makita kung magkano ang mababawi mo.", "Masuk untuk melihat dana yang bisa kamu ambil kembali.", "Đăng nhập để xem bạn có thể lấy lại bao nhiêu."],
  "Sign in": ["Mag-sign in", "Masuk", "Đăng nhập"],
  "This account has nothing to take back here.": ["Walang mababawi rito ang account na ito.", "Tidak ada dana yang bisa diambil kembali oleh akun ini.", "Tài khoản này không có gì để lấy lại ở đây."],
  "Your refund can't be read right now.": ["Hindi mabasa ang refund mo ngayon.", "Refund-mu belum bisa dibaca.", "Hiện chưa đọc được khoản hoàn tiền của bạn."],

  // The review
  "Review your refund": ["I-review ang refund mo", "Cek refund kamu", "Xem lại khoản hoàn tiền"],
  "Your part": ["Parte mo", "Bagianmu", "Phần của bạn"],
  "Salapi (2%)": ["Salapi (2%)", "Salapi (2%)", "Salapi (2%)"],
  "Tips and organizer fee": ["Tips at fee ng organizer", "Tip dan biaya penggalang dana", "Tip và phí người tổ chức"],
  "You get": ["Matatanggap mo", "Kamu terima", "Bạn nhận được"],
  "It arrives in your Salapi wallet in USDC, in one payment.": ["Darating ito sa Salapi wallet mo sa USDC, sa iisang bayad.", "Dananya masuk ke wallet Salapi-mu dalam USDC, sekali bayar.", "Tiền vào ví Salapi của bạn bằng USDC, trong một lần thanh toán."],
  "Take back {amount}": ["Bawiin ang {amount}", "Ambil kembali {amount}", "Lấy lại {amount}"],
  "Refund confirmed": ["Confirmed ang refund", "Refund dikonfirmasi", "Đã xác nhận hoàn tiền"],
  "Nothing was sent: the amount changed, or this took too long. Review it again.": [
    "Walang naipadala: nagbago ang halaga, o masyadong natagalan. I-review ulit.",
    "Tidak ada yang dikirim: jumlahnya berubah, atau terlalu lama. Tinjau lagi.",
    "Chưa gửi gì cả: số tiền đã thay đổi hoặc đã quá lâu. Hãy xem lại lần nữa."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseV5RefundPhrase = keyof typeof CAUSE_V5_REFUND_COPY;

export function causeV5RefundCopy(locale: Locale | undefined): (phrase: CauseV5RefundPhrase, vars?: Record<string, string>) => string {
  const index = locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
  return (phrase, vars) => {
    const text: string = index === -1 ? phrase : CAUSE_V5_REFUND_COPY[phrase][index];
    return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => vars[name] ?? match) : text;
  };
}
