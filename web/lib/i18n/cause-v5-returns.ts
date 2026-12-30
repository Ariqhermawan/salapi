import type { Locale } from "./config";

// Copy for money of a stopped Cause v5 that goes back to its donors: a withdrawal that was still in the cause's own wallet
// (components/cause-v5/RefundCard.tsx, DonorScreen.tsx, ManageScreen.tsx). English is the key; each row is [Tagalog,
// Indonesian, Vietnamese].
export const CAUSE_V5_RETURNS_COPY = {
  // The cause's own page
  "Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of the money that never reached the organizer.": [
    "Itinigil ng Salapi ang fundraiser na ito. Hindi na ito tumatanggap ng donations, hindi makaka-withdraw ang organizer, at puwedeng bawiin ng mga donor ang parte nila sa perang hindi umabot sa organizer.",
    "Salapi menghentikan galang dana ini. Donasi ditutup, penggalang dana tidak bisa menarik dana, dan donatur bisa mengambil kembali bagiannya dari uang yang belum sampai ke penggalang dana.",
    "Salapi đã dừng mục đích này. Mục đích không nhận quyên góp, người tổ chức không thể rút tiền, và người quyên góp có thể lấy lại phần của mình trong số tiền chưa đến tay người tổ chức."],
  "Donors can take back their part of the money that never reached the organizer.": [
    "Puwedeng bawiin ng mga donor ang parte nila sa perang hindi umabot sa organizer.",
    "Donatur bisa mengambil kembali bagiannya dari uang yang belum sampai ke penggalang dana.",
    "Người quyên góp có thể lấy lại phần của mình trong số tiền chưa đến tay người tổ chức."],
  "Part of it goes back to donors": ["Ibabalik sa mga donor ang bahagi nito", "Sebagian kembali ke donatur", "Một phần được trả lại cho người quyên góp"],
  "{amount} goes back to donors": ["Ibabalik sa mga donor ang {amount}", "{amount} kembali ke donatur", "{amount} được trả lại cho người quyên góp"],

  // The donor's card
  "Your part of a withdrawal Salapi stopped before it reached the organizer.": [
    "Parte mo sa withdrawal na itinigil ng Salapi bago umabot sa organizer.",
    "Bagianmu dari penarikan yang dihentikan Salapi sebelum sampai ke penggalang dana.",
    "Phần của bạn trong khoản rút mà Salapi đã dừng trước khi đến tay người tổ chức."],
  "Your part of the money that never reached the organizer.": [
    "Parte mo sa perang hindi umabot sa organizer.",
    "Bagianmu dari uang yang belum sampai ke penggalang dana.",
    "Phần của bạn trong số tiền chưa đến tay người tổ chức."],
  "Take it by {date}. After that, {amount} of it goes to Salapi.": [
    "Kunin ito hanggang {date}. Pagkatapos niyon, mapupunta sa Salapi ang {amount} nito.",
    "Ambil paling lambat {date}. Setelah itu, {amount} dari dana ini masuk ke Salapi.",
    "Hãy lấy chậm nhất là {date}. Sau đó {amount} trong số này sẽ chuyển cho Salapi."],
  "There may be more for you here, from a withdrawal Salapi stopped. It can't be read right now.": [
    "Baka may dagdag ka pang mababawi rito, mula sa withdrawal na itinigil ng Salapi. Hindi ito mabasa ngayon.",
    "Mungkin masih ada bagianmu dari penarikan yang dihentikan Salapi. Sekarang belum bisa dibaca.",
    "Có thể bạn còn một phần khác ở đây, từ khoản rút mà Salapi đã dừng. Hiện chưa đọc được."],
  "Your part of the stopped withdrawal is not sent yet. Try again in a minute.": [
    "Hindi pa naipadala ang parte mo sa itinigil na withdrawal. Subukan ulit pagkalipas ng isang minuto.",
    "Bagianmu dari penarikan yang dihentikan belum dikirim. Coba lagi satu menit lagi.",
    "Phần của bạn từ khoản rút đã dừng chưa được gửi. Hãy thử lại sau một phút."],
  "Only part of your refund was sent. The rest is still here for you. Try again later.": [
    "Bahagi lang ng refund mo ang naipadala. Nandito pa ang natitira para sa iyo. Subukan ulit mamaya.",
    "Baru sebagian refund-mu yang terkirim. Sisanya masih ada di sini untukmu. Coba lagi nanti.",
    "Mới chỉ gửi được một phần tiền hoàn của bạn. Phần còn lại vẫn ở đây cho bạn. Hãy thử lại sau."],

  "Another payment to you here is still confirming. It can take a minute, and it is never paid twice.": [
    "May isa pang bayad sa iyo rito na kino-confirm pa. Puwedeng abutin ito ng isang minuto, at hindi ito mababayaran nang dalawang beses.",
    "Ada pembayaran lain untukmu di sini yang masih dikonfirmasi. Ini bisa makan waktu satu menit, dan dananya tidak akan dibayar dua kali.",
    "Một khoản khác trả cho bạn ở đây vẫn đang được xác nhận. Có thể mất một phút, và tiền không bao giờ được trả hai lần."],

  // The review
  "Stopped withdrawal": ["Itinigil na withdrawal", "Penarikan dihentikan", "Khoản rút đã dừng"],
  "Salapi's 2% was already taken from the stopped withdrawal.": [
    "Nabawas na ang 2% ng Salapi sa itinigil na withdrawal.",
    "Penarikan yang dihentikan sudah dipotong 2% untuk Salapi.",
    "Khoản rút đã dừng đã được trừ 2% cho Salapi từ trước."],
  "Only this part can be sent right now. The rest stays here for you.": [
    "Ito lang ang maipapadala ngayon. Nandito lang ang natitira para sa iyo.",
    "Baru bagian ini yang bisa dikirim sekarang. Sisanya tetap di sini untukmu.",
    "Hiện chỉ gửi được phần này. Phần còn lại vẫn ở đây cho bạn."],
  "It arrives in your Salapi wallet in USDC, in two payments.": [
    "Darating ito sa Salapi wallet mo sa USDC, sa dalawang bayad.",
    "Dananya masuk ke wallet Salapi-mu dalam USDC, dua kali bayar.",
    "Tiền vào ví Salapi của bạn bằng USDC, trong hai lần thanh toán."],

  // The organizer's page
  "Salapi stopped this cause before this money reached {ex}. It is still in this cause's own wallet, and each donor takes back their part.": [
    "Itinigil ng Salapi ang fundraiser na ito bago umabot ang perang ito sa {ex}. Nasa sariling wallet pa ito ng fundraiser, at babawiin ng bawat donor ang parte nila.",
    "Salapi menghentikan galang dana ini sebelum uang ini sampai ke {ex}. Uangnya masih di wallet galang dana ini, dan setiap donatur mengambil kembali bagiannya.",
    "Salapi đã dừng mục đích này trước khi số tiền này đến {ex}. Tiền vẫn ở trong ví riêng của mục đích, và mỗi người quyên góp lấy lại phần của mình."],
  "Goes back to donors": ["Ibabalik sa mga donor", "Kembali ke donatur", "Trả lại người quyên góp"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseV5ReturnsPhrase = keyof typeof CAUSE_V5_RETURNS_COPY;

export function causeV5ReturnsCopy(locale: Locale | undefined): (phrase: CauseV5ReturnsPhrase, vars?: Record<string, string>) => string {
  const index = locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
  return (phrase, vars) => {
    const text: string = index === -1 ? phrase : CAUSE_V5_RETURNS_COPY[phrase][index];
    return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => vars[name] ?? match) : text;
  };
}
