import type { Locale } from "./i18n/config";

/** What changed, as people using Salapi feel it (owner decision 11 Dec 2026, after Catatu's update popup; plan-v42
 *  "What's new sesudah update"). Newest first. `id` only ever goes up by one: it is what "already read" remembers,
 *  and the last number of the version people see (v4.2.<id>, lib/whats-new.ts), so there is no version to raise by hand. Add an entry only for a change people can notice, in the PR that ships it, in all
 *  four languages; a deploy with no entry shows no sheet. This file is in every first visit's download, so older
 *  notes move, never deleted, to `public/release-notes/<language>.json`, which Settings > What's new reads for its last 30
 *  days: run `node --experimental-strip-types scripts/archive-release-notes.mts` when scripts/whats-new.test.mts asks. That
 *  test also fails when a number is skipped or a note is in neither place. Testnet stays Testnet: never a simulation written as live. */
export type ReleaseNote = { id: number; date: string; items: Record<Locale, readonly string[]> };

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    id: 260,
    date: "2026-12-27",
    items: {
      en: ["You can now edit your cause after launch. Tap the gear on your cause, then Edit cause: for the first 15 minutes you can change the title, goal, story and cover photo."],
      tl: ["Puwede mo nang i-edit ang fundraiser mo pagka-launch. I-tap ang gear sa fundraiser mo, tapos I-edit ang fundraiser: sa unang 15 minuto, puwede mong baguhin ang title, goal, kuwento at cover photo."],
      id: ["Galang dana kini bisa diubah setelah diluncurkan. Ketuk ikon gerigi di galang danamu, lalu Ubah galang dana: selama 15 menit pertama kamu bisa mengubah judul, target, cerita, dan foto sampul."],
      vi: ["Bạn có thể sửa mục đích sau khi ra mắt. Chạm vào biểu tượng bánh răng ở mục đích của bạn, rồi chọn Sửa mục đích: trong 15 phút đầu, bạn có thể đổi tiêu đề, mục tiêu, câu chuyện và ảnh bìa."],
    },
  },
  {
    id: 259,
    date: "2026-12-27",
    items: {
      en: ["If your USDC left but the payout failed, Withdraw now shows that order for 14 days. Open it to see what is known and to write to us."],
      tl: ["Kung umalis ang USDC mo pero hindi natuloy ang payout, makikita na ang order sa Mag-withdraw sa loob ng 14 na araw. Buksan ito para makita ang alam na namin at para sumulat sa amin."],
      id: ["Kalau USDC-mu sudah keluar tapi pencairannya gagal, pesanannya kini muncul di Tarik dana selama 14 hari. Buka untuk melihat kabarnya dan menghubungi kami."],
      vi: ["Nếu USDC đã rời đi nhưng khoản chi không thành công, mục Rút tiền nay hiển thị đơn đó trong 14 ngày. Mở đơn để xem thông tin hiện có và viết cho chúng tôi."],
    },
  },
  {
    id: 258,
    date: "2026-12-27",
    items: {
      en: ["Send and Tip now check your earlier transfer first, so you don't pay the same person twice by mistake.", "Activity, Notifications and Causes tell you when something couldn't be loaded, instead of looking empty."],
      tl: ["Chine-check muna ng Send at Tip ang nauna mong transfer, para hindi ka magkamaling magbayad nang dalawang beses sa iisang tao.", "Sinasabi na ng Aktibidad, Notifications at Causes kapag may hindi ma-load, hindi na mukhang walang laman."],
      id: ["Kirim dan Tip sekarang mengecek transfer sebelumnya dulu, supaya kamu tidak salah bayar dua kali ke orang yang sama.", "Aktivitas, Notifikasi, dan daftar galang dana memberi tahu kalau ada yang belum bisa dimuat, bukan terlihat kosong."],
      vi: ["Gửi tiền và Tip nay kiểm tra giao dịch trước đó của bạn trước, để bạn không trả nhầm hai lần cho cùng một người.", "Hoạt động, Thông báo và danh sách mục đích sẽ báo khi có nội dung chưa tải được, thay vì trông như trống."],
    },
  },
  {
    id: 257,
    date: "2026-12-27",
    items: {
      en: ["On your phone, Activity is now one tidy list, with a card for each day.", "A tip you give with a donation shows inside that donation, and the receipt says how much the tip was."],
      tl: ["Sa phone mo, isang maayos na listahan na ang Aktibidad, may isang card bawat araw.", "Ang tip na kasama ng donasyon mo ay makikita sa loob ng donasyong iyon, at nasa receipt kung magkano ang tip."],
      id: ["Di HP, Aktivitas sekarang jadi satu daftar yang rapi, dengan satu kartu per hari.", "Tip yang kamu beri bersama donasi tampil di dalam donasi itu, dan bukti transaksinya menyebut jumlah tipnya."],
      vi: ["Trên điện thoại, Hoạt động giờ là một danh sách gọn gàng, mỗi ngày một thẻ.", "Tiền tip bạn gửi kèm khoản quyên góp hiện ngay trong khoản đó, và biên lai ghi rõ số tiền tip."],
    },
  },
  {
    id: 256,
    date: "2026-12-27",
    items: {
      en: ["Each withdrawal on a cause now shows how much went to Salapi and how much is the organizer's fee.", "On a computer, the cause photo is bigger."],
      tl: ["Makikita na sa bawat withdrawal ng cause kung magkano ang sa Salapi at magkano ang fee ng organizer.", "Mas malaki na ang photo ng cause sa computer."],
      id: ["Tiap penarikan di galang dana kini menunjukkan berapa untuk Salapi dan berapa biaya penggalang dana.", "Di komputer, foto galang dana lebih besar."],
      vi: ["Mỗi lần rút tiền của một mục đích nay cho biết bao nhiêu là của Salapi và bao nhiêu là phí người tổ chức.", "Trên máy tính, ảnh của mục đích lớn hơn."],
    },
  },
  {
    id: 255,
    date: "2026-12-27",
    items: {
      en: ["The raised amount now counts every donation in full, on older causes too. When a goal is met and the cause still takes donations, the app says so."],
      tl: ["Buong donasyon na ang bilang sa nalikom, pati sa mga lumang fundraiser. Kung abot na ang goal pero bukas pa sa donasyon, sasabihin ito ng app."],
      id: ["Angka terkumpul kini menghitung donasi penuh, juga di galang dana lama. Kalau target sudah tercapai tapi donasi masih dibuka, aplikasi memberi tahu."],
      vi: ["Số tiền đã quyên góp nay tính đủ mọi khoản, kể cả ở các mục đích cũ. Nếu đã đủ mục tiêu mà vẫn nhận quyên góp, ứng dụng sẽ ghi rõ."],
    },
  },
  {
    id: 254,
    date: "2026-12-26",
    items: {
      en: ["Clearer Terms: Salapi's fee is 2%, and it says where that fee goes on causes created before 24 December 2026."],
      tl: ["Mas malinaw na Mga tuntunin: 2% ang fee ng Salapi, at nakasulat na rin kung saan napupunta ang fee sa mga cause na ginawa bago ang Disyembre 24, 2026."],
      id: ["Ketentuan lebih jelas: biaya Salapi 2%, dan kini tertulis ke mana biaya itu pergi untuk galang dana yang dibuat sebelum 24 Desember 2026."],
      vi: ["Điều khoản rõ hơn: phí của Salapi là 2%, và nay ghi rõ phí đó đi đâu với các mục đích gây quỹ được tạo trước ngày 24 tháng 12 năm 2026."],
    },
  },
  {
    id: 253,
    date: "2026-12-26",
    items: {
      en: ["On a computer, tab names and column headings in Activity are no longer cut off in Tagalog, Indonesian and Vietnamese."],
      tl: ["Sa computer, buo nang nababasa ang mga tab at pamagat ng column sa Activity sa Tagalog, Indonesian at Vietnamese."],
      id: ["Di komputer, nama tab dan judul kolom di Aktivitas tidak lagi terpotong dalam bahasa Tagalog, Indonesia, dan Vietnam."],
      vi: ["Trên máy tính, tên thẻ và tiêu đề cột trong Hoạt động không còn bị cắt trong tiếng Tagalog, tiếng Indonesia và tiếng Việt."],
    },
  },
  {
    id: 252,
    date: "2026-12-26",
    items: {
      en: ["A quick double tap no longer sends your rating or launches your cause before you have read it."],
      tl: ["Hindi na agad naipapadala ang rating mo o nailulunsad ang fundraiser mo bago mo ito mabasa kapag mabilis kang nag-tap nang dalawang beses."],
      id: ["Ketukan ganda yang cepat tidak lagi mengirim penilaianmu atau meluncurkan galang danamu sebelum sempat kamu baca."],
      vi: ["Chạm nhanh hai lần không còn gửi đánh giá hay ra mắt mục đích của bạn trước khi bạn kịp đọc."],
    },
  },
  {
    id: 251,
    date: "2026-12-26",
    items: {
      en: ["On small phones, Account details no longer slides sideways, and three page titles that were cut off in Tagalog and Vietnamese now fit."],
      tl: ["Sa maliliit na phone, hindi na dumudulas pakaliwa o pakanan ang Account details, at kasya na ang tatlong pamagat ng page na naputol dati sa Tagalog at Vietnamese."],
      id: ["Di HP kecil, Detail akun tidak lagi bergeser ke samping, dan tiga judul halaman yang terpotong dalam bahasa Tagalog dan Vietnam kini muat."],
      vi: ["Trên điện thoại nhỏ, trang Chi tiết tài khoản không còn trượt sang ngang, và ba tiêu đề trang từng bị cắt trong tiếng Tagalog và tiếng Việt nay đã hiện đủ."],
    },
  },
  {
    id: 250,
    date: "2026-12-26",
    items: {
      en: ["The total on the front page now counts every tip: the ones sent before 25 December, and the ones given together with a donation.", "On a computer, the story beside the donation form no longer slides out of place when you open a comment."],
      tl: ["Binibilang na ng kabuuan sa front page ang lahat ng tip: ang mga ipinadala bago ang Disyembre 25, at ang mga ibinigay kasabay ng donasyon.", "Sa computer, hindi na nawawala sa puwesto ang kuwento sa tabi ng donation form kapag nagbukas ka ng komento."],
      id: ["Total di halaman depan kini menghitung semua tip: yang dikirim sebelum 25 Desember, dan yang diberikan bersama donasi.", "Di komputer, cerita di samping formulir donasi tidak lagi bergeser saat kamu membuka komentar."],
      vi: ["Tổng số trên trang đầu nay tính mọi khoản tip: những khoản gửi trước ngày 25 tháng 12, và những khoản tặng kèm khi quyên góp.", "Trên máy tính, câu chuyện bên cạnh biểu mẫu quyên góp không còn bị lệch chỗ khi bạn mở một bình luận."],
    },
  },
  {
    id: 249,
    date: "2026-12-26",
    items: {
      en: ["Tap a cause's photo or title and its popup opens, on your phone and on a computer.", "On a computer, the arrows on the left and right of a cause's photo show its other photos.", "When you add a tip, you now see how much the organizer gets and the 2% that goes to Salapi."],
      tl: ["I-tap ang larawan o pamagat ng isang fundraiser at bubukas ang popup nito, sa phone at sa computer.", "Sa computer, ipinapakita ng mga arrow sa kaliwa at kanan ng larawan ang iba pang larawan ng fundraiser.", "Kapag nagdagdag ka ng tip, makikita mo na kung magkano ang mapupunta sa organizer at ang 2% na para sa Salapi."],
      id: ["Ketuk foto atau judul galang dana untuk membuka popup-nya, di HP maupun di komputer.", "Di komputer, panah di kiri dan kanan foto menampilkan foto lain dari galang dana itu.", "Saat menambah tip, kini terlihat berapa yang diterima penggalang dana dan 2% yang masuk ke Salapi."],
      vi: ["Chạm vào ảnh hoặc tiêu đề của một mục đích để mở cửa sổ xem nhanh, trên điện thoại và máy tính.", "Trên máy tính, mũi tên ở bên trái và bên phải ảnh cho xem các ảnh khác của mục đích đó.", "Khi thêm tiền tip, bạn giờ thấy người tổ chức nhận bao nhiêu và 2% dành cho Salapi."],
    },
  },
  {
    id: 248,
    date: "2026-12-25",
    items: {
      en: ["When a cause can't be loaded for a moment, Salapi now says so and lets you try again, instead of saying it doesn't exist.", "On a phone, the check before you add or withdraw money fills the screen, and an amount you type replaces the suggested one.", "A payment left on \"pending\" for more than a week now gets its real result: confirmed, failed or expired."],
      tl: ["Kapag hindi muna ma-load ang isang fundraiser, sinasabi na ito ng Salapi at puwede mong subukan ulit, hindi na sinasabing wala ito.", "Sa phone, puno na ng screen ang huling tsek bago ka mag-top up o mag-withdraw, at ang halagang tina-type mo ang pumapalit sa mungkahing halaga.", "Ang bayad na mahigit isang linggo nang \"pending\" ay may tunay nang resulta: kumpirmado, pumalya o nag-expire."],
      id: ["Kalau galang dana sedang tidak bisa dimuat, Salapi kini bilang begitu dan kamu bisa coba lagi, bukan lagi menyebutnya tidak ada.", "Di HP, layar cek sebelum isi saldo atau tarik dana kini selebar layar, dan jumlah yang kamu ketik langsung menggantikan jumlah yang disarankan.", "Pembayaran yang lebih dari seminggu berstatus \"Menunggu\" kini mendapat hasil aslinya: terkonfirmasi, gagal, atau kedaluwarsa."],
      vi: ["Khi tạm thời chưa tải được một mục đích, Salapi giờ báo rõ và cho bạn thử lại, thay vì nói mục đích đó không tồn tại.", "Trên điện thoại, bước kiểm tra trước khi nạp hoặc rút tiền hiện vừa màn hình, và số tiền bạn gõ sẽ thay số tiền gợi ý.", "Khoản thanh toán ở trạng thái \"đang chờ\" hơn một tuần giờ có kết quả thật: đã xác nhận, thất bại hoặc hết hạn."],
    },
  },
  {
    id: 247,
    date: "2026-12-25",
    items: {
      en: ["The menu answers from your first tap, Donate shows its causes sooner, and Receive and Top up open almost at once.", "If the connection drops while you prepare a donation or a transfer, Salapi now says nothing was sent, in your language.", "On a computer, Settings, Limits, feedback and identity check fit the window, and an organizer's causes stand side by side."],
      tl: ["Sumasagot na ang menu sa unang tap mo, mas mabilis lumabas ang mga fundraiser sa Donate, at halos agad bumubukas ang Tumanggap at Mag-top up.", "Kapag naputol ang koneksyon habang inihahanda mo ang donasyon o padala, sinasabi na ng Salapi na walang naipadala, sa wika mo.", "Sa computer, sakto na sa window ang Settings, Limits, feedback at identity check, at magkatabi na ang mga fundraiser ng organizer."],
      id: ["Menu langsung merespons sejak ketukan pertama, galang dana di Donasi muncul lebih cepat, dan Terima serta Isi saldo terbuka hampir seketika.", "Kalau koneksi putus saat kamu menyiapkan donasi atau kiriman, Salapi kini bilang tidak ada yang terkirim, dalam bahasamu.", "Di komputer, Pengaturan, Batas, masukan, dan cek identitas kini pas di jendela, dan galang dana penggalang tampil berdampingan."],
      vi: ["Menu phản hồi ngay từ lần chạm đầu tiên, các mục đích ở mục quyên góp hiện nhanh hơn, còn Nhận và Nạp tiền mở gần như tức thì.", "Nếu mất kết nối khi bạn đang chuẩn bị quyên góp hoặc gửi tiền, Salapi giờ báo rõ là chưa có gì được gửi, bằng ngôn ngữ của bạn.", "Trên máy tính, Cài đặt, Hạn mức, phản hồi và xác minh danh tính vừa cửa sổ, các mục đích của người tổ chức nằm cạnh nhau."],
    },
  },
  {
    id: 246,
    date: "2026-12-25",
    items: {
      en: ["Download receipts is new in Settings: one file with your saved receipts for Send, tips and causes, each with its Stellar transaction.", "A payment that failed on Stellar now keeps its real record instead of reading as never sent."],
      tl: ["May bagong Download receipts sa Settings: isang file ng mga na-save na receipt mo sa Send, tip at fundraiser, kasama ang Stellar transaction ng bawat isa.", "Ang bayad na pumalya sa Stellar ay may tunay nang record, hindi na lumalabas na hindi naipadala."],
      id: ["Baru di Pengaturan, Unduh bukti transaksi: satu berkas berisi bukti tersimpan untuk Kirim, tip, dan galang dana, lengkap dengan transaksi Stellar-nya.", "Pembayaran yang gagal di Stellar kini menyimpan catatan aslinya, bukan lagi tertulis tidak pernah terkirim."],
      vi: ["Mới trong Cài đặt, Tải xuống biên lai: một tệp gồm các biên lai đã lưu cho gửi tiền, tip và mục đích gây quỹ, kèm giao dịch Stellar của từng khoản.", "Khoản thanh toán thất bại trên Stellar giờ giữ đúng hồ sơ thật, không còn hiện là chưa từng gửi."],
    },
  },
  {
    id: 245,
    date: "2026-12-25",
    items: {
      en: ["Try the App on the landing page now starts at Continue with Google. Home opens once you sign in or choose Continue as guest.", "After you sign out, Home opens at that screen again."],
      tl: ["Nagsisimula na ang Subukan sa landing page sa Magpatuloy gamit ang Google. Bubukas ang Home kapag nag-sign in ka o pinili ang Magpatuloy bilang bisita.", "Pagkatapos mong mag-sign out, sa screen na iyon ulit bubukas ang Home."],
      id: ["Coba App di halaman depan kini mulai dari Lanjutkan dengan Google. Beranda terbuka setelah kamu masuk atau memilih Lanjut sebagai tamu.", "Setelah kamu keluar akun, Beranda terbuka di layar itu lagi."],
      vi: ["Try the App ở trang giới thiệu giờ bắt đầu từ Tiếp tục với Google. Trang chủ mở khi bạn đăng nhập hoặc chọn Tiếp tục với tư cách khách.", "Sau khi bạn đăng xuất, Trang chủ lại mở ở màn hình này."],
    },
  },
  {
    id: 244,
    date: "2026-12-25",
    items: {
      en: ["An amount typed with a comma, like 1,50, is now read as 1.50 and not 150.", "Send no longer stays locked after your connection drops. Salapi checks whether the money left.", "Your phone's Back button closes the open window first, so the amount you typed stays."],
      tl: ["Ang halagang may kuwit, gaya ng 1,50, ay binabasa nang 1.50 at hindi 150.", "Hindi na naka-lock ang Magpadala kapag naputol ang koneksyon. Tinitingnan ng Salapi kung naipadala ang pera.", "Isinasara muna ng Back ng telepono ang nakabukas na window, kaya nananatili ang halaga mo."],
      id: ["Nominal yang diketik dengan koma, seperti 1,50, kini dibaca 1,50 dan bukan 150.", "Kirim tidak lagi terkunci setelah koneksi putus. Salapi memeriksa apakah uangnya sudah terkirim.", "Tombol Kembali di HP menutup jendela yang terbuka dulu, jadi nominalmu tetap ada."],
      vi: ["Số tiền gõ bằng dấu phẩy, như 1,50, nay được hiểu là 1,50 chứ không phải 150.", "Gửi không còn bị khóa khi mất kết nối. Salapi kiểm tra xem tiền đã đi chưa.", "Nút Quay lại trên điện thoại đóng cửa sổ đang mở trước, nên số tiền bạn nhập vẫn còn."],
    },
  },
  {
    id: 243,
    date: "2026-12-25",
    items: {
      en: ["On a computer, Send, Add money, Withdraw and Receive now open right over the page you're on.", "If the connection drops while you withdraw USDC, Salapi finds that withdrawal again and never sends it twice."],
      tl: ["Sa computer, ang Magpadala, Mag-top up, Mag-withdraw at Tumanggap ay bumubukas na sa ibabaw mismo ng page na tinitingnan mo.", "Kapag naputol ang koneksyon habang nagwi-withdraw ka ng USDC, hinahanap ulit ng Salapi ang withdrawal na iyon at hindi ito ipinapadala nang dalawang beses."],
      id: ["Di komputer, Kirim, Isi saldo, Tarik dana, dan Terima kini terbuka langsung di atas halaman yang sedang kamu lihat.", "Kalau koneksi putus saat kamu menarik USDC, Salapi menemukan lagi penarikan itu dan tidak pernah mengirimnya dua kali."],
      vi: ["Trên máy tính, Gửi, Nạp tiền, Rút tiền và Nhận nay mở ngay trên trang bạn đang xem.", "Nếu mất kết nối khi bạn rút USDC, Salapi sẽ tìm lại lệnh rút đó và không bao giờ gửi hai lần."],
    },
  },
  {
    id: 242,
    date: "2026-12-25",
    items: {
      en: ["A cause you tap on Donate now opens with its photo, title and organizer already there, and the donation form comes up sooner.", "On a computer, a payment opened from Notifications now shows its receipt beside your Activity list.", "\"Donate anonymously\" stays ticked when you sign in before donating."],
      tl: ["Ang fundraiser na pinindot mo sa Donate ay bumubukas na nang nandoon na ang larawan, pamagat at organizer, at mas mabilis lumabas ang form ng donasyon.", "Sa computer, katabi na ng listahan sa Aktibidad ang resibo ng payment na binuksan mo mula sa mga notification.", "Nananatiling may tsek ang \"Mag-donate bilang anonymous\" kapag nag-sign in ka bago mag-donate."],
      id: ["Galang dana yang kamu ketuk di Donasi kini langsung terbuka dengan foto, judul, dan penggalangnya, dan formulir donasinya muncul lebih cepat.", "Di komputer, pembayaran yang dibuka dari Notifikasi kini menampilkan struknya di samping daftar Aktivitas.", "\"Donasi sebagai anonim\" tetap tercentang kalau kamu masuk dulu sebelum berdonasi."],
      vi: ["Mục đích bạn chạm ở trang Quyên góp nay mở ra với sẵn ảnh, tiêu đề và người tổ chức, và biểu mẫu quyên góp hiện nhanh hơn.", "Trên máy tính, khoản thanh toán mở từ Thông báo nay hiện biên lai ngay cạnh danh sách Hoạt động.", "\"Quyên góp ẩn danh\" vẫn được chọn khi bạn đăng nhập trước khi quyên góp."],
    },
  },
  {
    id: 241,
    date: "2026-12-25",
    items: {
      en: ["On a computer, every group on Donate now fits one screen: the first cause, its photo and both buttons.", "Choosing another group opens it at the top, even after you scrolled down.", "Cause photos start loading as soon as you point at a group."],
      tl: ["Sa computer, kasya na sa isang screen ang bawat grupo sa Donate: ang unang fundraiser, ang larawan nito, at ang dalawang button.", "Kapag pumili ka ng ibang grupo, sa itaas ito nagbubukas kahit nakapag-scroll ka na pababa.", "Nagsisimulang mag-load ang mga larawan kapag itinuro mo ang isang grupo."],
      id: ["Di komputer, setiap kelompok di Donasi kini pas satu layar: galang dana pertama, fotonya, dan kedua tombolnya.", "Memilih kelompok lain membukanya dari atas, walau kamu sudah menggulir ke bawah.", "Foto galang dana mulai dimuat begitu kamu mengarahkan kursor ke sebuah kelompok."],
      vi: ["Trên máy tính, mỗi nhóm ở trang Quyên góp nay vừa một màn hình: mục đích đầu tiên, ảnh và cả hai nút.", "Chọn nhóm khác sẽ mở từ đầu trang, dù bạn đã cuộn xuống.", "Ảnh bắt đầu tải ngay khi bạn trỏ vào một nhóm."],
    },
  },
  {
    id: 240,
    date: "2026-12-25",
    items: {
      en: ["When your balance is short, Add money now says how much is missing and starts on an amount that covers it when it can. Back brings your donation as you left it, with its amount, tip and anonymous choice.", "A tip bigger than your balance now has an Add money button too.", "Add money fits on one page on smaller phones, even with an open order."],
      tl: ["Kapag kulang ang balanse mo, sinasabi na ng Mag-top up kung magkano ang kulang at nagsisimula sa halagang sapat kung kaya. Pagbalik mo, nandoon pa rin ang donasyon mo: halaga, tip at piniling anonymous.", "May button na rin na Mag-top up kapag mas malaki ang tip kaysa sa balanse mo.", "Kasya na sa isang page ang Mag-top up sa maliliit na phone, kahit may bukas na order."],
      id: ["Kalau saldomu kurang, Isi saldo kini menyebut berapa kurangnya dan langsung memilih jumlah yang cukup bila bisa. Saat kembali, donasimu tetap seperti tadi: jumlah, tip, dan pilihan anonim.", "Tip yang melebihi saldo kini juga punya tombol Isi saldo.", "Isi saldo kini muat satu halaman di HP yang lebih kecil, juga saat ada pesanan yang masih terbuka."],
      vi: ["Khi số dư không đủ, Nạp tiền nay cho biết còn thiếu bao nhiêu và chọn sẵn mức đủ nếu có thể. Khi quay lại, khoản quyên góp vẫn như cũ: số tiền, tip và lựa chọn ẩn danh.", "Tip lớn hơn số dư nay cũng có nút Nạp tiền.", "Nạp tiền nay vừa một trang trên điện thoại nhỏ hơn, kể cả khi còn đơn đang mở."],
    },
  },
  {
    id: 239,
    date: "2026-12-25",
    items: {
      en: ["On a computer, a cause's popup now shows its four newest gifts with their donors' comments. Its title and a clear Full page button open the cause's page.", "Salapi's fee now shows as one line of 2% on Donate, tips and receipts. For new tips, all of it goes to Salapi and the organizer still gets 98%."],
      tl: ["Sa computer, ipinapakita na ng popup ng fundraiser ang apat na pinakabagong donasyon at ang mga komento ng donors. Ang pamagat nito at ang malinaw na button para sa buong page ang magbubukas sa page ng fundraiser.", "Iisang linya na lang na 2% ang fee ng Salapi sa Donate, tips at mga resibo. Sa mga bagong tip, sa Salapi napupunta ang buong 2% at 98% pa rin ang sa organizer."],
      id: ["Di komputer, popup galang dana kini menampilkan empat donasi terbaru beserta komentar donaturnya. Judulnya dan tombol Halaman lengkap yang jelas membuka halaman galang dana itu.", "Biaya Salapi kini tampil sebagai satu baris 2% di Donasi, tip, dan struk. Untuk tip baru, seluruhnya masuk ke Salapi dan penggalang dana tetap menerima 98%."],
      vi: ["Trên máy tính, cửa sổ của mục đích nay hiện bốn khoản quyên góp mới nhất cùng lời nhắn của người quyên góp. Tiêu đề và nút Trang đầy đủ dễ thấy sẽ mở trang của mục đích đó.", "Phí của Salapi nay hiện thành một dòng 2% ở phần Quyên góp, tip và biên lai. Với tip mới, toàn bộ 2% thuộc về Salapi và người tổ chức vẫn nhận 98%."],
    },
  },
  {
    id: 238,
    date: "2026-12-25",
    items: {
      en: ["If the connection drops while you withdraw, claim or take a refund, Salapi now checks on Stellar what happened and tells you, and never sends it a second time.", "If your sign-in ended before you confirm, you are asked to sign in again instead of seeing an unclear status. A payment that expired before it reached the network no longer blocks a new try."],
      tl: ["Kapag naputol ang koneksyon habang nagwi-withdraw, nagke-claim o kumukuha ng refund, tinitingnan na ng Salapi sa Stellar kung ano ang nangyari at sinasabi sa iyo, at hindi ito ipinapadala ulit.", "Kapag natapos ang sign-in mo bago ka mag-confirm, papapasukin ka ulit sa halip na malabong status ang makita. Hindi na hadlang sa bagong subok ang bayad na nag-expire bago umabot sa network."],
      id: ["Kalau koneksi putus saat kamu menarik uang, klaim, atau mengambil refund, Salapi kini mengecek di Stellar apa yang terjadi, memberitahumu, dan tidak pernah mengirimnya dua kali.", "Kalau sesi masukmu habis sebelum konfirmasi, kamu diminta masuk lagi, bukan melihat status yang tidak jelas. Pembayaran yang kedaluwarsa sebelum sampai ke jaringan tidak lagi menghalangi percobaan baru."],
      vi: ["Nếu mất kết nối khi bạn rút tiền, nhận tiền hoặc nhận hoàn tiền, Salapi nay kiểm tra trên Stellar xem chuyện gì đã xảy ra, báo cho bạn và không bao giờ gửi lần thứ hai.", "Nếu phiên đăng nhập kết thúc trước khi bạn xác nhận, bạn được mời đăng nhập lại thay vì thấy trạng thái không rõ ràng. Khoản thanh toán hết hạn trước khi đến mạng không còn chặn bạn thử lại."],
    },
  },
  {
    id: 237,
    date: "2026-12-25",
    items: {
      en: ["If you run a cause, \"Withdrawn\" on Home now shows what reached you after fees, and the tip total stays complete for organizers with more than 1,000 tips.", "On a cause with many gifts, the list says it shows the latest 50 donations, and the comment you left on an older gift can still be opened.", "\"This month\" on public profiles now follows Jakarta time, and totals no longer drop when one cause cannot be read for a moment."],
      tl: ["Kung ikaw ang nagpapatakbo ng fundraiser, ang \"Na-withdraw na\" sa Home ay ang halagang nakarating sa iyo pagkatapos ng fees, at buo pa rin ang kabuuan ng tip kahit lampas 1,000 ang tip.", "Sa fundraiser na maraming donation, nakasulat na ang pinakabagong 50 lang ang nasa listahan, at mabubuksan mo pa rin ang comment mo sa mas lumang donation.", "Ang \"Ngayong buwan\" sa public profile ay sumusunod na sa oras ng Jakarta, at hindi na bumababa ang mga kabuuan kapag may isang fundraiser na sandaling hindi mabasa."],
      id: ["Kalau kamu mengelola galang dana, \"Sudah ditarik\" di Beranda kini menunjukkan uang yang sampai ke kamu setelah biaya, dan total tip tetap lengkap walau tipnya lebih dari 1.000.", "Di galang dana dengan banyak donasi, daftarnya kini menyebut bahwa yang tampil 50 donasi terbaru, dan komentarmu di donasi yang lebih lama tetap bisa dibuka.", "\"Bulan ini\" di profil publik kini mengikuti waktu Jakarta, dan total tidak lagi turun saat satu galang dana sedang tidak bisa dibaca."],
      vi: ["Nếu bạn quản lý một mục đích, \"Đã rút\" ở Trang chủ nay là số tiền đến tay bạn sau phí, và tổng tip vẫn đầy đủ khi có hơn 1.000 lượt tip.", "Ở mục đích có nhiều khoản quyên góp, danh sách ghi rõ đang hiện 50 khoản mới nhất, và bạn vẫn mở được bình luận ở khoản cũ hơn của mình.", "\"Tháng này\" trên hồ sơ công khai nay theo giờ Jakarta, và các tổng số không còn giảm khi có một mục đích tạm thời không đọc được."],
    },
  },
  {
    id: 236,
    date: "2026-12-25",
    items: {
      en: ["Add money and Withdraw now open in rupiah, pesos, dong, US dollars, euros and Singapore dollars. It is a Testnet simulation: the USDC really moves on Stellar, and no bank, card or e-wallet is charged or paid.", "Before you withdraw, you see the exact fee and what you get. Nothing leaves your balance until you approve it.", "Each order has its own page that shows where your money is. You can close it and come back later."],
      tl: ["Nagagamit na ang rupiah, peso, dong, US dollar, euro at Singapore dollar sa Mag-top up at Mag-withdraw. Testnet simulation ito: totoong lumilipat ang USDC sa Stellar, at walang bangko, card o e-wallet na sinisingil o binabayaran.", "Bago ka mag-withdraw, makikita mo ang eksaktong fee at ang matatanggap mo. Walang aalis sa balance mo hangga't hindi mo ina-approve.", "May sariling page ang bawat order na nagpapakita kung nasaan na ang pera mo. Puwede mo itong isara at balikan mamaya."],
      id: ["Isi saldo dan Tarik dana kini bisa memakai rupiah, peso, dong, dolar AS, euro, dan dolar Singapura. Ini simulasi Testnet: USDC-nya benar-benar berpindah di Stellar, tapi tidak ada bank, kartu, atau e-wallet yang ditagih atau dibayar.", "Sebelum menarik dana, kamu melihat biaya pasti dan jumlah yang kamu terima. Tidak ada yang keluar dari saldomu sebelum kamu setujui.", "Setiap pesanan punya halaman sendiri yang menunjukkan uangmu sudah sampai mana. Boleh ditutup, lalu dibuka lagi nanti."],
      vi: ["Nạp tiền và Rút tiền nay dùng được rupiah, peso, đồng, đô la Mỹ, euro và đô la Singapore. Đây là mô phỏng trên Testnet: USDC chuyển thật trên Stellar, còn ngân hàng, thẻ hay ví điện tử không bị trừ hay nhận tiền.", "Trước khi rút, bạn thấy đúng mức phí và số tiền nhận được. Không có gì rời khỏi số dư cho đến khi bạn đồng ý.", "Mỗi lệnh có trang riêng cho biết tiền của bạn đang ở đâu. Bạn có thể đóng lại và quay lại sau."],
    },
  },
  {
    id: 235,
    date: "2026-12-25",
    items: {
      en: ["If you delete your account, your identity check now stays at Didit, the company that runs it, and is no longer erased. This helps prevent fraud: someone who comes back with a new account can be recognised. Privacy says what is kept."],
      tl: ["Kapag dinelete mo ang account mo, mananatili na sa Didit, ang kumpanyang nagpapatakbo nito, ang identity check mo at hindi na ito buburahin. Nakakatulong ito laban sa panloloko: puwedeng makilala ang taong bumalik gamit ang bagong account. Nasa Privacy kung ano ang itinatago."],
      id: ["Kalau kamu menghapus akun, pemeriksaan identitasmu kini tetap tersimpan di Didit, perusahaan yang menjalankannya, dan tidak lagi dihapus. Ini membantu mencegah penipuan: orang yang datang lagi dengan akun baru bisa dikenali. Yang disimpan tertulis di Privasi."],
      vi: ["Khi bạn xóa tài khoản, lần kiểm tra danh tính của bạn nay vẫn được giữ tại Didit, công ty thực hiện việc kiểm tra, và không còn bị xóa. Việc này giúp ngăn gian lận: có thể nhận ra người quay lại bằng tài khoản mới. Trang Quyền riêng tư ghi rõ những gì được giữ."],
    },
  },
  {
    id: 234,
    date: "2026-12-24",
    items: {
      en: ["The identity check now opens in every Salapi language. Verify your identity shows your last result right away and updates by itself, and tapping again takes you back to the check you already started.", "Before you start, you see what you need: your ID card, a selfie and about 2 minutes. When the result is in, you get a notification, and one button takes you back to your cause."],
      tl: ["Nabubuksan na ang identity check anumang wika ang gamit mo sa Salapi. Makikita mo agad ang huling resulta at kusa itong nag-a-update. Kapag nag-tap ka ulit, babalik ka sa check na nasimulan mo na.", "Bago magsimula, makikita mo ang kailangan: ID card, selfie at mga 2 minuto. Kapag may resulta na, may notification ka, at isang button lang ang pabalik sa fundraiser mo."],
      id: ["Pemeriksaan identitas kini bisa dibuka di semua bahasa Salapi. Hasil terakhirmu langsung terlihat dan berubah sendiri tanpa tombol segarkan. Kalau diketuk lagi, kamu kembali ke pemeriksaan yang sudah kamu mulai.", "Sebelum mulai, kamu tahu apa yang perlu disiapkan: KTP, selfie, dan sekitar 2 menit. Begitu hasilnya keluar, kamu dapat notifikasi, dan satu tombol membawamu kembali ke galang danamu."],
      vi: ["Phần kiểm tra danh tính nay mở được ở mọi ngôn ngữ của Salapi. Kết quả gần nhất hiện ngay và tự cập nhật. Chạm lần nữa, bạn sẽ quay lại đúng lần kiểm tra đã bắt đầu.", "Trước khi bắt đầu, bạn thấy cần chuẩn bị gì: giấy tờ tùy thân, ảnh selfie và khoảng 2 phút. Khi có kết quả, bạn nhận thông báo, và một nút đưa bạn về lại mục đích của mình."],
    },
  },
  {
    id: 233,
    date: "2026-12-24",
    items: {
      en: ["Salapi opens faster the first time. On a slow connection the buttons on the welcome screen answer sooner, because about a quarter less is downloaded before them."],
      tl: ["Mas mabilis nang bumukas ang Salapi sa unang pagkakataon. Kahit mabagal ang internet, mas maagang gumagana ang mga button sa welcome screen, dahil mga sangkapat na mas kaunti ang dina-download bago ang mga ito."],
      id: ["Salapi kini lebih cepat saat pertama kali dibuka. Di koneksi lambat, tombol di layar sambutan lebih cepat bisa ditekan, karena unduhan sebelum itu berkurang sekitar seperempat."],
      vi: ["Salapi nay mở nhanh hơn trong lần đầu. Khi mạng chậm, các nút ở màn hình chào mừng phản hồi sớm hơn, vì lượng tải trước đó giảm khoảng một phần tư."],
    },
  },
  {
    id: 232,
    date: "2026-12-24",
    items: {
      en: ["Tips given together with a donation now show in the organizer's Tips list, with the cause they came with. A refund from a stopped cause now shows the cause's name in Activity and Notifications.", "Causes that pay donors back now say \"Refunds open\" everywhere, so you can see when to take your part back. An ended cause with no money left says so. Donate also stays on one screen on small phones when the amount is over your balance.", "Creating a cause is easier to follow: fields you can leave empty now say Optional, and if something is missing, Continue takes you to that field and says what it needs."],
      tl: ["Makikita na sa listahan ng Tips ng organizer ang mga tip na kasama ng donation, pati ang fundraiser na pinagbigyan. Ang refund mula sa itinigil na fundraiser ay may pangalan na ng fundraiser sa Activity at Notifications.", "\"Bukas ang refund\" na ang nakalagay saanman sa fundraiser na nagbabalik ng pera, para alam mo kung kailan kukunin ang parte mo. Sinasabi rin kung wala nang natitira sa natapos na. Kasya na rin sa isang screen ang Donate sa maliit na phone kahit lampas sa balance.", "Mas madaling sundan ang paggawa ng fundraiser: may nakalagay nang Opsyonal sa mga puwedeng iwang blangko, at kung may kulang, dadalhin ka ng Tuloy sa field na iyon at sasabihin kung ano ang kailangan."],
      id: ["Tip yang diberikan bersama donasi kini muncul di daftar Tip penggalang dana, lengkap dengan nama galang dananya. Refund dari galang dana yang dihentikan kini menampilkan nama galang dananya di Aktivitas dan Notifikasi.", "Galang dana yang mengembalikan uang kini bertanda \"Refund dibuka\" di semua tempat, jadi kamu tahu kapan bisa mengambil bagianmu. Yang sudah berakhir dan kosong juga bilang begitu. Halaman Donasi tetap satu layar di HP kecil saat jumlahnya melebihi saldo.", "Membuat galang dana kini lebih jelas: kolom yang boleh kosong bertanda Opsional, dan kalau ada yang kurang, tombol Lanjut membawamu ke kolom itu dan menyebut apa yang perlu diisi."],
      vi: ["Tip đi cùng khoản quyên góp nay hiện trong danh sách Tip của người tổ chức, kèm tên mục đích. Khoản hoàn tiền từ mục đích đã dừng nay hiện tên mục đích trong Hoạt động và Thông báo.", "Mục đích đang hoàn tiền nay ghi \"Đang mở hoàn tiền\" ở mọi nơi để bạn biết khi nào lấy lại phần của mình. Mục đích đã kết thúc và hết tiền cũng nói rõ. Trang Quyên góp vẫn gọn trong một màn hình trên điện thoại nhỏ khi số tiền vượt số dư.", "Tạo mục đích gây quỹ nay dễ theo dõi hơn: ô có thể để trống được ghi là Không bắt buộc, và nếu còn thiếu gì, nút Tiếp tục đưa bạn đến đúng ô đó và cho biết cần điền gì."],
    },
  },
  {
    id: 231,
    date: "2026-12-24",
    items: {
      en: ["The three numbers on your Profile now open: see who follows you, whom you follow, and the causes you supported.", "If you follow an organizer or another account, they can now see your @username, your photo and the date you followed. This includes people who already follow them. Nobody else can see it, and you can unfollow at any time."],
      tl: ["Nabubuksan na ang tatlong numero sa Profile mo: tingnan kung sino ang nagfo-follow sa iyo, sino ang fina-follow mo, at ang mga cause na tinulungan mo.", "Kung may fina-follow kang organizer o ibang account, makikita na nila ang @username mo, ang photo mo at kung kailan ka nag-follow. Kasama rito ang mga dati nang naka-follow. Walang ibang makakakita nito, at puwede kang mag-unfollow kahit kailan."],
      id: ["Tiga angka di Profilmu sekarang bisa dibuka: lihat siapa yang mengikutimu, siapa yang kamu ikuti, dan galang dana yang kamu dukung.", "Kalau kamu mengikuti penggalang atau akun lain, sekarang mereka bisa melihat @username, foto, dan tanggal kamu mulai mengikuti. Ini termasuk yang sudah mengikuti sejak dulu. Orang lain tidak bisa melihatnya, dan kamu bisa berhenti mengikuti kapan saja."],
      vi: ["Ba con số trên Hồ sơ của bạn nay mở được: xem ai theo dõi bạn, bạn theo dõi ai và các mục bạn đã ủng hộ.", "Nếu bạn theo dõi một người tổ chức hoặc tài khoản khác, nay họ thấy được @username, ảnh của bạn và ngày bạn theo dõi. Điều này áp dụng cho cả những người đã theo dõi từ trước. Không ai khác thấy được, và bạn có thể bỏ theo dõi bất cứ lúc nào."],
    },
  },
  {
    id: 230,
    date: "2026-12-24",
    items: {
      en: ["New causes work in a new way: the organizer can withdraw donations to their exchange at any time, each time with a public note. Their own fee and tips open only after photos of what the money bought.", "Know where your gift goes: when an organizer withdraws money or posts photos, you get a notification.", "In new causes the whole fixed 2% goes to Salapi. From 60 days after donations end, donors can take back their part of what was never withdrawn. Older causes keep their own rules."],
      tl: ["May bagong paraan ang mga bagong fundraiser: puwedeng mag-withdraw ng donations ang organizer papunta sa exchange niya anumang oras, laging may note na makikita ng lahat. Magbubukas lang ang sarili niyang fee at tips pagka-post ng photos ng nabili.", "Alamin kung saan napupunta ang donation mo: kapag nag-withdraw ng pera ang organizer o nag-post ng photos, may notification ka.", "Sa mga bagong fundraiser, buong napupunta sa Salapi ang fixed na 2%. Simula 60 araw matapos magsara ang donations, mababawi ng mga donor ang parte nila sa hindi na-withdraw. May sarili pa ring rules ang mga luma."],
      id: ["Galang dana baru punya cara baru: penggalang bisa menarik donasi ke exchange kapan saja, selalu dengan catatan yang bisa dilihat semua orang. Biaya dan tip miliknya baru terbuka setelah ada foto hasil belanjanya.", "Tahu ke mana donasimu pergi: saat penggalang menarik uang atau mengunggah foto, kamu dapat notifikasi.", "Di galang dana baru, biaya tetap 2% seluruhnya untuk Salapi. Mulai 60 hari setelah donasi berakhir, donatur bisa mengambil bagiannya dari dana yang tidak pernah ditarik. Galang dana lama tetap memakai aturannya sendiri."],
      vi: ["Mục đích gây quỹ mới có cách hoạt động mới: người tổ chức có thể rút tiền về sàn giao dịch bất cứ lúc nào, mỗi lần đều có ghi chú công khai. Phí và tip của họ chỉ mở sau khi có ảnh những gì đã mua.", "Biết khoản góp của bạn đi đâu: khi người tổ chức rút tiền hoặc đăng ảnh, bạn sẽ nhận được thông báo.", "Ở mục đích mới, toàn bộ 2% cố định thuộc về Salapi. Từ 60 ngày sau khi kết thúc quyên góp, người góp có thể lấy lại phần của mình trong số tiền chưa bao giờ được rút. Mục đích cũ giữ quy tắc riêng."],
    },
  },
  {
    id: 229,
    date: "2026-12-24",
    items: {
      en: ["Activity on a computer: a cause's title no longer runs under its photo.", "Your causes: tap History on any cause, earlier ones too, to see its money and photos. Each cause now shows the same photo everywhere.", "When an organizer hides or ends a cause, the lists follow within moments."],
      tl: ["Activity sa computer: hindi na natatakpan ng photo ang title ng fundraiser.", "Sa Mga cause mo: i-tap ang Kasaysayan ng kahit aling fundraiser, pati ang mga nauna, para makita ang pera at photos nito. Iisa na ang photo ng bawat fundraiser saanman.", "Kapag itinago o tinapos ng organizer ang isang fundraiser, susunod ang mga listahan sa loob ng ilang saglit."],
      id: ["Aktivitas di komputer: judul galang dana tidak lagi tertutup fotonya.", "Di Galang danamu: ketuk Riwayat pada galang dana mana pun, termasuk yang lama, untuk melihat uang dan fotonya. Foto tiap galang dana kini sama di semua layar.", "Saat penggalang menyembunyikan atau mengakhiri galang dana, daftarnya ikut berubah dalam waktu singkat."],
      vi: ["Hoạt động trên máy tính: tên mục đích gây quỹ không còn bị ảnh che.", "Trong các mục của bạn: chạm Lịch sử ở bất kỳ mục nào, kể cả mục cũ, để xem tiền và ảnh. Mỗi mục đích nay hiện cùng một ảnh ở mọi nơi.", "Khi người tổ chức ẩn hoặc kết thúc một mục đích, các danh sách sẽ cập nhật trong giây lát."],
    },
  },
];
