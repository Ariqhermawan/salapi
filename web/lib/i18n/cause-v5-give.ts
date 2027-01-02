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
  "@{name} gets {amount} after posting photos, Salapi {fee} (2%).": ["{amount} kay @{name} pagka-post ng photos, {fee} sa Salapi (2%).", "@{name} menerima {amount} setelah mengunggah foto, Salapi {fee} (2%).", "@{name} nhận {amount} sau khi đăng ảnh, Salapi {fee} (2%)."],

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
  "The organizer takes money out when they need it, then posts photos of what it bought. There is no set date.": [
    "Kumukuha ng pera ang organizer kapag kailangan, tapos nagpo-post ng photos ng nabili. Walang takdang petsa.",
    "Penggalang dana menarik uang saat dibutuhkan, lalu mengunggah foto hasil belanjanya. Tidak ada tanggal pasti.",
    "Người tổ chức rút tiền khi cần, rồi đăng ảnh những gì đã mua. Không có ngày cố định."],
  "Next come photos of what the last withdrawal bought. There is no set date.": ["Susunod ang photos ng nabili sa huling withdrawal. Walang takdang petsa.", "Berikutnya foto hasil belanja dari penarikan terakhir. Tidak ada tanggal pasti.", "Tiếp theo là ảnh những gì đã mua từ lần rút gần nhất. Không có ngày cố định."],
  "Until they post photos, any fee or tips for them stay locked.": ["Hangga't walang photos, naka-lock ang fee o tips para sa kanila.", "Selama belum ada foto, biaya penggalang dana dan tip untuk mereka tetap terkunci.", "Khi chưa đăng ảnh, phí hoặc tip dành cho họ vẫn bị khóa."],
  "Any fee or tips since their last photos stay locked until they post new ones.": ["Naka-lock ang anumang fee o tips mula noong huling photos nila hanggang mag-post sila ng bago.", "Biaya penggalang dana dan tip yang masuk sejak foto terakhir tetap terkunci sampai ada foto baru.", "Phí hoặc tip kể từ lần đăng ảnh gần nhất vẫn bị khóa đến khi họ đăng ảnh mới."],
  "Nothing more can be withdrawn.": ["Wala nang puwedeng i-withdraw.", "Tidak ada lagi yang bisa ditarik.", "Không còn rút được khoản nào nữa."],
  "Nothing more. This cause is closed.": ["Wala na. Sarado na ang fundraiser na ito.", "Selesai. Galang dana ini sudah ditutup.", "Đã xong. Mục đích này đã đóng."],
  "Everything given so far was withdrawn, and photos were posted after that.": ["Na-withdraw na ang lahat ng ibinigay, at may photos na pagkatapos noon.", "Semua donasi sejauh ini sudah ditarik, dan fotonya sudah diunggah setelah itu.", "Toàn bộ số tiền đã quyên góp đến nay đã được rút và ảnh đã được đăng sau đó."],
  "Never taken back by donors": ["Hindi binawi ng mga donor", "Tidak diambil kembali oleh donatur", "Người quyên góp không lấy lại"],
  "Goes to Salapi": ["Mapupunta sa Salapi", "Masuk ke Salapi", "Chuyển cho Salapi"],
  "In the cause now": ["Nasa fundraiser pa", "Belum ditarik", "Chưa rút"],
  "Withdrawn so far": ["Na-withdraw na", "Sudah ditarik", "Đã rút đến nay"],
  "Nothing has been withdrawn yet.": ["Wala pang na-withdraw.", "Belum ada yang ditarik.", "Chưa rút lần nào."],
  "The withdrawals could not be read. Refresh the page in a moment.": ["Hindi mabasa ang mga withdrawal. I-refresh ang page mamaya.", "Daftar penarikan belum bisa dibaca. Muat ulang halaman ini sebentar lagi.", "Chưa đọc được các lần rút. Hãy tải lại trang sau giây lát."],
  "The photos could not be read. Refresh the page in a moment.": ["Hindi mabasa ang photos. I-refresh ang page mamaya.", "Foto-fotonya belum bisa dibaca. Muat ulang halaman ini sebentar lagi.", "Chưa đọc được các ảnh. Hãy tải lại trang sau giây lát."],
  "Stopped": ["Itinigil", "Dihentikan", "Đã dừng"],
  "Salapi stopped this cause. It takes no donations, and the organizer can't withdraw.": ["Itinigil ng Salapi ang fundraiser na ito. Hindi na ito tumatanggap ng donation, at hindi makakapag-withdraw ang organizer.", "Salapi menghentikan galang dana ini. Donasi ditutup, dan penggalang dana tidak bisa menarik uangnya.", "Salapi đã dừng mục đích này. Không nhận quyên góp nữa và người tổ chức không thể rút tiền."],
  "Donations are closed. The organizer can still withdraw what was raised.": ["Sarado na ang donations. Puwede pa ring i-withdraw ng organizer ang nalikom.", "Donasi sudah ditutup. Penggalang dana masih bisa menarik uang yang terkumpul.", "Đã ngừng nhận quyên góp. Người tổ chức vẫn có thể rút số tiền đã quyên được."],
  "Donations are closed, and nothing is left to withdraw.": ["Sarado na ang donations, at wala nang natitirang ma-withdraw.", "Donasi sudah ditutup, dan tidak ada lagi yang bisa ditarik.", "Đã ngừng nhận quyên góp và không còn tiền để rút."],
  "Donations and withdrawals are closed.": ["Sarado na ang donations at withdrawals.", "Donasi dan penarikan sudah ditutup.", "Đã đóng quyên góp và rút tiền."],
  "The full story can't be read right now.": ["Hindi mabasa ang buong kuwento ngayon.", "Cerita lengkapnya belum bisa dibaca.", "Hiện chưa đọc được toàn bộ câu chuyện."],
  "The full story is being updated. Check again in a few minutes.": ["Ina-update pa ang buong kuwento. Tingnan ulit makalipas ang ilang minuto.", "Cerita lengkapnya sedang diperbarui. Coba cek beberapa menit lagi.", "Toàn bộ câu chuyện đang được cập nhật. Hãy xem lại sau vài phút."],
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
