import type { Locale } from "./config";
import { SPONSOR_REFUSAL_COPY } from "./sponsor-refusals.ts";

// Copy for donors of a Cause v5: the donate screen, Thank you and the cause page. Only what the live donate flow does
// not already say (lib/i18n/cause-v42.ts); the organizer's words are in cause-v5.ts, so they never reach a donor's bundle.
// English is the key; each row is [Tagalog, Indonesian, Vietnamese]. Rules (owner, Dec 2026): never the exchange's name,
// address or memo, never "paid out" for money still on its way, and no refund is promised here: those words are in
// cause-v5-refund.ts, for a cause whose refunds are open.
export const CAUSE_V5_GIVE_COPY = {
  // Donate
  "Gets 2% at withdrawal": ["2% kapag na-withdraw", "Dapat 2% saat ditarik", "Nhận 2% khi rút tiền"],
  "Cause receives": ["Para sa tulong", "Untuk bantuan", "Mục đích nhận"],
  "Fees come off at withdrawal.": ["Bawas na ang fees.", "Biaya dipotong saat ditarik.", "Trừ phí khi rút tiền."],
  "98% goes to the organizer, 2% to Salapi.": ["98% sa organizer, 2% sa Salapi.", "98% untuk penggalang dana, 2% untuk Salapi.", "98% cho người tổ chức, 2% cho Salapi."],
  "Your tip goes in the same payment as your donation. The organizer gets it after they post photos of what the money bought.": [
    "Kasama ang tip mo sa iisang bayad ng donation. Makukuha ito ng organizer pagka-post nila ng photos ng nabili ng pera.",
    "Tipmu ikut dalam pembayaran yang sama dengan donasimu. Penggalang dana menerimanya setelah mengunggah foto hasil belanjanya.",
    "Tip của bạn đi cùng một lần thanh toán với khoản quyên góp. Người tổ chức nhận được sau khi đăng ảnh những gì đã mua."],
  "That took too long, and nothing was sent. Tap Donate again.": ["Masyadong natagalan, at walang naipadala. I-tap ulit ang Donate.", "Terlalu lama, dan tidak ada yang dikirim. Ketuk Donasi lagi.", "Đã quá lâu và chưa gửi gì cả. Hãy chạm Quyên góp lần nữa."],
  // The same words as every other screen the sponsor can refuse on.
  "Salapi can't cover the network fee right now. Nothing was sent. Try again later.": SPONSOR_REFUSAL_COPY["Salapi can't cover the network fee right now. Nothing was sent. Try again later."],
  "You've already reviewed many transactions this hour. Nothing was sent. Try again later.": SPONSOR_REFUSAL_COPY["You've already reviewed many transactions this hour. Nothing was sent. Try again later."],
  "Approve this with your passkey first. No transaction was submitted.": SPONSOR_REFUSAL_COPY["Approve this with your passkey first. No transaction was submitted."],
  "That didn't work, and nothing was sent. Try again in a moment.": ["Hindi iyon gumana, at walang naipadala. Subukan ulit mamaya.", "Tidak berhasil, dan tidak ada yang dikirim. Coba lagi sebentar.", "Không thành công và chưa gửi gì cả. Hãy thử lại sau giây lát."],
  "The tip can't be sent right now, and nothing was sent. You can still donate without it.": ["Hindi maipadala ang tip ngayon, kaya walang naipadala. Puwede ka pa ring mag-donate nang walang tip.", "Tipnya sedang tidak bisa dikirim, jadi belum ada uang yang keluar. Kamu tetap bisa berdonasi tanpa tip.", "Hiện không gửi được tip và chưa gửi gì cả. Bạn vẫn có thể quyên góp mà không kèm tip."],
  "Your wallet could not be opened, and nothing was sent.": ["Hindi mabuksan ang wallet mo, at walang naipadala.", "Wallet-mu tidak bisa dibuka, dan tidak ada yang dikirim.", "Không mở được ví của bạn và chưa gửi gì cả."],
  "This wallet belongs to the cause, so it can't donate to it.": ["Sa fundraiser ang wallet na ito, kaya hindi ito puwedeng mag-donate rito.", "Wallet ini milik galang dana ini, jadi tidak bisa berdonasi ke sini.", "Ví này thuộc về mục đích này nên không thể quyên góp cho chính nó."],

  // An earlier donation comes first
  "This is your earlier donation. Nothing new was sent.": ["Ito ang nauna mong donation. Walang bagong naipadala.", "Ini donasimu yang sebelumnya. Tidak ada yang baru dikirim.", "Đây là khoản quyên góp trước của bạn. Chưa gửi thêm gì cả."],

  // After a lost answer
  "We lost the connection": ["Naputol ang connection", "Koneksi terputus", "Mất kết nối"],
  "Your donation may have gone through. Check Activity before you donate again.": ["Posibleng natuloy ang donation mo. Tingnan ang Activity bago ka mag-donate ulit.", "Donasimu mungkin sudah terkirim. Cek Aktivitas sebelum berdonasi lagi.", "Khoản quyên góp của bạn có thể đã được gửi. Hãy xem Hoạt động trước khi quyên góp lại."],
  "Open Activity": ["Buksan ang Activity", "Buka Aktivitas", "Mở Hoạt động"],

  // Thank you
  "Your {amount} tip went with it": ["Kasama ang {amount} na tip mo", "Tip {amount} kamu ikut terkirim", "Tip {amount} của bạn đã đi cùng"],
  "@{name} gets it after posting photos of what the money bought.": ["Makukuha ito ni @{name} pagka-post ng photos ng nabili ng pera.", "@{name} menerimanya setelah mengunggah foto hasil belanjanya.", "@{name} nhận được sau khi đăng ảnh những gì đã mua."],

  // The fee stories (components/cause/DonorFeeInfo.tsx)
  "An extra tip is your own thank-you, on top of your donation. It's optional and goes in the same payment: 2% keeps Salapi running, and the organizer gets the other 98% after posting photos of what the money bought.": [
    "Ang extra tip ay sarili mong pasasalamat, dagdag sa donation mo. Opsyonal ito at kasama sa iisang bayad: 2% para tumakbo ang Salapi, at makukuha ng organizer ang natitirang 98% pagka-post ng photos ng nabili ng pera.",
    "Tip tambahan adalah ucapan terima kasihmu sendiri, di luar donasi. Sifatnya pilihan dan ikut dalam pembayaran yang sama: 2% untuk menjalankan Salapi, dan penggalang dana menerima 98% sisanya setelah mengunggah foto hasil belanjanya.",
    "Tip thêm là lời cảm ơn riêng của bạn, ngoài khoản quyên góp. Tip không bắt buộc và đi cùng một lần thanh toán: 2% để Salapi hoạt động, và người tổ chức nhận 98% còn lại sau khi đăng ảnh những gì đã mua."],
  "The organizer set their share, at most 5%, before this cause opened, and it can never go up. It stays locked until they post photos of what the money bought.": [
    "Itinakda ng organizer ang share nila, hanggang 5%, bago nagbukas ang fundraiser na ito, at hindi na ito tataas. Naka-lock ito hanggang mag-post sila ng photos ng nabili ng pera.",
    "Penggalang dana menetapkan bagiannya, maksimal 5%, sebelum galang dana ini dibuka, dan angkanya tidak bisa dinaikkan. Bagian itu terkunci sampai mereka mengunggah foto hasil belanjanya.",
    "Người tổ chức đặt phần của mình, tối đa 5%, trước khi mục đích này mở, và không bao giờ tăng được. Phần đó bị khóa đến khi họ đăng ảnh những gì đã mua."],
  "2% keeps Salapi going": ["2% para tuloy-tuloy ang Salapi", "2% untuk menjalankan Salapi", "2% để duy trì Salapi"],
  "2% is all Salapi takes from your donation, and you see it before you donate. Every amount is public on Stellar.": [
    "2% lang ang kinukuha ng Salapi sa donation mo, at nakikita mo ito bago ka mag-donate. Public sa Stellar ang bawat halaga.",
    "2% adalah satu-satunya bagian Salapi dari donasimu, dan kamu melihatnya sebelum berdonasi. Setiap nominal tercatat terbuka di Stellar.",
    "Salapi chỉ lấy 2% từ khoản quyên góp của bạn, và bạn thấy rõ trước khi quyên góp. Mọi số tiền đều công khai trên Stellar."],
  "After the organizer's share and 2% for Salapi, the rest of your donation is for this cause. It's recorded on Stellar, where anyone can check it.": [
    "Pagkatapos ng share ng organizer at 2% para sa Salapi, para sa fundraiser na ito ang natitira sa donation mo. Nakatala ito sa Stellar, kung saan puwedeng i-check ng kahit sino.",
    "Setelah bagian penggalang dana dan 2% untuk Salapi, sisa donasimu untuk galang dana ini. Semuanya tercatat di Stellar, dan siapa pun bisa mengeceknya.",
    "Sau phần của người tổ chức và 2% cho Salapi, phần còn lại của khoản quyên góp dành cho mục đích này. Mọi thứ được ghi trên Stellar, ai cũng có thể kiểm tra."],
  "Photos of what the money bought are posted on the cause page, so you can see the difference you made.": [
    "Naka-post sa page ng fundraiser ang photos ng nabili ng pera, para makita mo ang naitulong mo.",
    "Foto hasil belanjanya diunggah di halaman galang dana, jadi kamu bisa melihat perubahan yang kamu bantu.",
    "Ảnh những gì đã mua được đăng trên trang của mục đích, để bạn thấy sự khác biệt mình tạo ra."],
  "Every withdrawal is public": ["Public ang bawat withdrawal", "Setiap penarikan terbuka", "Mọi lần rút đều công khai"],
  "Your donation waits in the cause until the organizer withdraws it. Each withdrawal is on Stellar, with a note saying what it is for.": [
    "Naghihintay ang donation mo sa fundraiser hanggang i-withdraw ito ng organizer. Nasa Stellar ang bawat withdrawal, may note kung para saan ito.",
    "Donasimu tersimpan di galang dana ini sampai penggalang dana menariknya. Setiap penarikan tercatat di Stellar, dengan catatan untuk apa uangnya.",
    "Khoản quyên góp của bạn nằm trong mục đích này đến khi người tổ chức rút. Mỗi lần rút đều có trên Stellar, kèm ghi chú dùng để làm gì."],

  // The cause page
  "Where the money went": ["Saan napunta ang pera", "Ke mana uangnya", "Tiền đã đi đâu"],
  "The organizer withdraws to an exchange to get local money, then posts photos of what it bought.": [
    "Wini-withdraw ito ng organizer sa isang exchange para maging lokal na pera, tapos nagpo-post ng photos ng nabili.",
    "Penggalang dana menarik uangnya ke exchange untuk jadi uang lokal, lalu mengunggah foto hasil belanjanya.",
    "Người tổ chức rút về sàn giao dịch để đổi sang tiền địa phương, rồi đăng ảnh những gì đã mua."],
  "In the cause now": ["Nasa fundraiser pa", "Belum ditarik", "Chưa rút"],
  "Withdrawn so far": ["Na-withdraw na", "Sudah ditarik", "Đã rút đến nay"],
  "Fees included": ["Kasama ang fees", "Termasuk biaya", "Gồm cả phí"],
  "Nothing has been withdrawn yet.": ["Wala pang na-withdraw.", "Belum ada yang ditarik.", "Chưa rút lần nào."],
  "The withdrawals could not be read. Refresh the page in a moment.": ["Hindi mabasa ang mga withdrawal. I-refresh ang page mamaya.", "Daftar penarikan belum bisa dibaca. Muat ulang halaman ini sebentar lagi.", "Chưa đọc được các lần rút. Hãy tải lại trang sau giây lát."],
  "The photos could not be read. Refresh the page in a moment.": ["Hindi mabasa ang photos. I-refresh ang page mamaya.", "Foto-fotonya belum bisa dibaca. Muat ulang halaman ini sebentar lagi.", "Chưa đọc được các ảnh. Hãy tải lại trang sau giây lát."],
  "Stopped": ["Itinigil", "Dihentikan", "Đã dừng"],
  "Salapi stopped this cause. It takes no donations, and the organizer can't withdraw.": ["Itinigil ng Salapi ang fundraiser na ito. Hindi na ito tumatanggap ng donation, at hindi makakapag-withdraw ang organizer.", "Salapi menghentikan galang dana ini. Donasi ditutup, dan penggalang dana tidak bisa menarik uangnya.", "Salapi đã dừng mục đích này. Không nhận quyên góp nữa và người tổ chức không thể rút tiền."],
  "Donations are closed. The organizer can still withdraw what was raised.": ["Sarado na ang donations. Puwede pa ring i-withdraw ng organizer ang nalikom.", "Donasi sudah ditutup. Penggalang dana masih bisa menarik uang yang terkumpul.", "Đã ngừng nhận quyên góp. Người tổ chức vẫn có thể rút số tiền đã quyên được."],
  "Donations are closed, and nothing is left to withdraw.": ["Sarado na ang donations, at wala nang natitirang ma-withdraw.", "Donasi sudah ditutup, dan tidak ada lagi yang bisa ditarik.", "Đã ngừng nhận quyên góp và không còn tiền để rút."],
  "Donations and withdrawals are closed.": ["Sarado na ang donations at withdrawals.", "Donasi dan penarikan sudah ditutup.", "Đã đóng quyên góp và rút tiền."],
  "The goal is reached, and you can still give.": ["Naabot na ang goal, at puwede ka pa ring magbigay.", "Targetnya sudah tercapai, dan kamu masih bisa berdonasi.", "Đã đạt mục tiêu và bạn vẫn có thể quyên góp."],
  "The full story can't be read right now.": ["Hindi mabasa ang buong kuwento ngayon.", "Cerita lengkapnya belum bisa dibaca.", "Hiện chưa đọc được toàn bộ câu chuyện."],
} as const satisfies Record<string, readonly [string, string, string]>;

export type CauseV5GivePhrase = keyof typeof CAUSE_V5_GIVE_COPY;
export type CauseV5GiveCopy = (phrase: CauseV5GivePhrase, vars?: Record<string, string | number>) => string;

export function causeV5GiveCopy(locale: Locale | undefined): CauseV5GiveCopy {
  const index = locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;
  return (phrase, vars) => {
    const text: string = index === -1 ? phrase : CAUSE_V5_GIVE_COPY[phrase][index];
    return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => name in vars ? String(vars[name]) : match) : text;
  };
}
