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
    id: 276,
    date: "2027-01-02",
    items: {
      en: ["On a phone, a cause's full page now comes in sooner when you open it from its popup."],
      tl: ["Sa phone, mas mabilis nang lumalabas ang buong page ng isang fundraiser kapag binuksan mo ito mula sa popup."],
      id: ["Di HP, halaman lengkap sebuah galang dana sekarang muncul lebih cepat saat kamu membukanya dari popup."],
      vi: ["Trên điện thoại, trang đầy đủ của một mục đích giờ hiện ra nhanh hơn khi bạn mở từ cửa sổ bật lên."],
    },
  },
  {
    id: 275,
    date: "2027-01-02",
    items: {
      en: ["On a computer, the first Donate popup after a page opens now shows its form at once, and the dates in a cause's Proof tab are there from the start."],
      tl: ["Sa computer, agad nang lumalabas ang form sa unang Donate popup pagkabukas ng page, at nandoon na mula sa simula ang mga petsa sa tab na Proof ng fundraiser."],
      id: ["Di komputer, popup Donasi pertama setelah halaman dibuka kini langsung menampilkan formulirnya, dan tanggal di tab Bukti galang dana sudah ada sejak awal."],
      vi: ["Trên máy tính, cửa sổ Quyên góp đầu tiên sau khi mở trang giờ hiện ngay biểu mẫu, và ngày tháng trong thẻ Bằng chứng của mục đích có sẵn từ đầu."],
    },
  },
  {
    id: 274,
    date: "2027-01-02",
    items: {
      en: ["If a change to your cause's story can't be saved right away, Salapi now finishes saving it by itself, so donors can read the full story again."],
      tl: ["Kapag hindi agad na-save ang pagbabago sa kuwento ng fundraiser mo, tatapusin na ito ng Salapi nang kusa para mabasa ulit ng donors ang buong kuwento."],
      id: ["Kalau perubahan cerita galang danamu belum langsung tersimpan, Salapi sekarang menyelesaikannya sendiri supaya donatur bisa membaca cerita lengkapnya lagi."],
      vi: ["Nếu thay đổi trong câu chuyện gây quỹ của bạn chưa được lưu ngay, Salapi giờ sẽ tự lưu xong để người quyên góp lại đọc được toàn bộ câu chuyện."],
    },
  },
  {
    id: 273,
    date: "2027-01-02",
    items: {
      en: ["On a computer, scrolling down Home now runs straight on into Donate, with every cause in one page."],
      tl: ["Sa computer, kapag nag-scroll ka pababa sa Home, dumidiretso na ito sa Donate, kasama ang lahat ng fundraiser sa iisang page."],
      id: ["Di komputer, menggulir Beranda ke bawah kini langsung menyambung ke Donasi, dengan semua galang dana di satu halaman."],
      vi: ["Trên máy tính, cuộn xuống Trang chủ giờ nối thẳng sang Quyên góp, với mọi mục đích trên cùng một trang."],
    },
  },
  {
    id: 272,
    date: "2026-12-30",
    items: {
      en: ["A cause’s Proof tab now says in plain words where the money is, what has been shown for it, and what happens next."],
      tl: ["Sinasabi na ngayon ng tab na Proof ng fundraiser, sa simpleng salita, kung nasaan ang pera, ano na ang naipakita para rito, at ano ang susunod."],
      id: ["Tab Bukti di galang dana kini menjelaskan dengan bahasa sederhana uangnya sekarang di mana, apa yang sudah ditunjukkan, dan apa selanjutnya."],
      vi: ["Thẻ Bằng chứng của mục đích giờ nói bằng lời đơn giản: tiền đang ở đâu, đã có gì để chứng minh và tiếp theo là gì."],
    },
  },
  {
    id: 271,
    date: "2026-12-30",
    items: {
      en: ["On a computer, the Donate popup of a cause on your screen now opens almost at once."],
      tl: ["Sa computer, halos agad nang bumubukas ang Donate popup ng fundraiser na nasa screen mo."],
      id: ["Di komputer, popup Donasi untuk galang dana yang tampil di layarmu kini terbuka nyaris seketika."],
      vi: ["Trên máy tính, cửa sổ Quyên góp của mục đích đang hiện trên màn hình nay mở gần như ngay lập tức."],
    },
  },
  {
    id: 270,
    date: "2026-12-30",
    items: {
      en: ["On a computer, a cause’s Donate popup is ready sooner after your click.", "Fee stories, the sending screen and Add a comment appear whole and without a wait.", "After you post a comment, your words stay under your gift. View your comment takes you to where everyone sees it."],
      tl: ["Sa computer, mas mabilis nang handa ang Donate popup ng fundraiser pagka-click mo.", "Buo na at walang hintay na lumalabas ang mga kuwento ng fee, ang screen ng pagpapadala at ang Magdagdag ng komento.", "Pagka-post mo ng komento, nananatili ang sinabi mo sa ilalim ng donation mo. Dadalhin ka ng Tingnan ang komento mo sa kung saan ito nakikita ng lahat."],
      id: ["Di komputer, popup Donasi sebuah galang dana kini lebih cepat siap setelah kamu klik.", "Cerita biaya, layar pengiriman, dan Tambah komentar kini langsung tampil utuh tanpa menunggu.", "Setelah kamu mengirim komentar, kata-katamu tetap ada di bawah donasimu. Lihat komentarmu membawamu ke tempat semua orang melihatnya."],
      vi: ["Trên máy tính, cửa sổ Quyên góp của mục đích sẵn sàng nhanh hơn sau khi bạn bấm.", "Câu chuyện về phí, màn hình đang gửi và Thêm bình luận hiện đầy đủ ngay, không phải chờ.", "Sau khi bạn đăng bình luận, lời của bạn ở lại ngay dưới khoản quyên góp. Xem bình luận của bạn đưa bạn đến nơi mọi người thấy nó."],
    },
  },
  {
    id: 269,
    date: "2026-12-30",
    items: {
      en: ["Privacy now says that your device keeps a copy of your latest activity and shows it for up to 7 days. Signing out removes it."],
      tl: ["Nakasulat na sa Privacy na nagtatago ang device mo ng kopya ng pinakabago mong aktibidad at ipinapakita ito nang hanggang 7 araw. Nabubura ito kapag nag-sign out ka."],
      id: ["Halaman Privasi kini menjelaskan bahwa perangkatmu menyimpan salinan aktivitas terbarumu dan menampilkannya paling lama 7 hari. Salinan itu dihapus saat kamu keluar."],
      vi: ["Trang Quyền riêng tư nay ghi rõ thiết bị của bạn giữ một bản sao các hoạt động mới nhất của bạn và hiển thị tối đa 7 ngày. Bản sao bị xóa khi bạn đăng xuất."],
    },
  },
  {
    id: 268,
    date: "2026-12-30",
    items: {
      en: ["Activity shows your list at once, even if you last opened Salapi days ago. Newer payments join it a moment later."],
      tl: ["Lumalabas agad ang listahan mo sa Aktibidad, kahit ilang araw ka nang hindi nagbubukas ng Salapi. Ilang saglit lang, kasama na ang mga mas bagong bayad."],
      id: ["Aktivitas langsung menampilkan daftarmu, walau kamu terakhir membuka Salapi beberapa hari lalu. Pembayaran yang lebih baru menyusul sebentar kemudian."],
      vi: ["Hoạt động hiện danh sách của bạn ngay, dù lần cuối bạn mở Salapi là vài ngày trước. Các khoản thanh toán mới hơn sẽ xuất hiện sau giây lát."],
    },
  },
  {
    id: 267,
    date: "2026-12-30",
    items: {
      en: ["Activity opens sooner: Salapi gets your list ready as soon as you open the app."],
      tl: ["Mas mabilis nang bumukas ang Aktibidad: inihahanda na ng Salapi ang listahan mo pagbukas mo pa lang ng app."],
      id: ["Aktivitas kini terbuka lebih cepat: Salapi menyiapkan daftarmu begitu kamu membuka aplikasi."],
      vi: ["Hoạt động mở nhanh hơn: Salapi chuẩn bị sẵn danh sách của bạn ngay khi bạn mở ứng dụng."],
    },
  },
  {
    id: 266,
    date: "2026-12-30",
    items: {
      en: ["On a computer, going back to Home or Donate shows the page at once, with no empty moment first.", "On a computer, Full page opens straight from a cause’s popup, with no grey screen in between.", "On a phone, a cause’s full page, Home and Donate open sooner after your tap."],
      tl: ["Sa computer, lumalabas agad ang page kapag bumalik ka sa Home o Donate, wala nang sandaling blangko.", "Sa computer, diretso nang bumubukas ang Buong page mula sa popup ng fundraiser, wala nang gray na screen sa pagitan.", "Sa phone, mas mabilis nang bumukas ang buong page ng fundraiser, ang Home at ang Donate pagka-tap mo."],
      id: ["Di komputer, kembali ke Beranda atau Donasi kini langsung menampilkan halamannya, tanpa sempat kosong.", "Di komputer, Halaman lengkap kini terbuka langsung dari popup galang dana, tanpa layar abu-abu di antaranya.", "Di HP, halaman lengkap galang dana, Beranda, dan Donasi kini terbuka lebih cepat setelah kamu ketuk."],
      vi: ["Trên máy tính, quay lại Trang chủ hoặc Quyên góp giờ hiện trang ngay, không còn khoảnh khắc trống.", "Trên máy tính, Trang đầy đủ giờ mở thẳng từ cửa sổ của mục đích, không còn màn hình xám ở giữa.", "Trên điện thoại, trang đầy đủ của mục đích, Trang chủ và Quyên góp mở nhanh hơn sau khi bạn chạm."],
    },
  },
  {
    id: 265,
    date: "2026-12-28",
    items: {
      en: ["Activity and Notifications open again for people who tip often."],
      tl: ["Bumubukas na ulit ang Aktibidad at Mga notification para sa mga madalas magbigay ng tip."],
      id: ["Aktivitas dan Notifikasi kembali terbuka untuk kamu yang sering memberi tip."],
      vi: ["Hoạt động và Thông báo đã mở lại được cho những ai hay gửi tip."],
    },
  },
  {
    id: 264,
    date: "2026-12-28",
    items: {
      en: ["Going back is quicker and smoother, and a cause’s popup stays just as you left it.", "Back from Home no longer reopens a profile or page you already left.", "The profile of someone without a public cause is tidier, with what they gave in one clear card."],
      tl: ["Mas mabilis at mas swabe na ang pagbalik, at nananatili ang popup ng fundraiser sa iniwan mong ayos.", "Hindi na muling bumubukas ang profile o page na iniwan mo na kapag nag-Back ka mula sa Home.", "Mas maayos na ang profile ng taong walang pampublikong fundraiser, at nasa isang malinaw na card na ang mga naibigay niya."],
      id: ["Kembali ke layar sebelumnya kini lebih cepat dan mulus, dan popup galang dana tetap seperti saat kamu tinggalkan.", "Menekan Kembali dari Beranda tidak lagi membuka profil atau halaman yang sudah kamu tinggalkan.", "Profil orang yang tidak punya galang dana publik kini lebih rapi, dengan total donasinya dalam satu kartu yang jelas."],
      vi: ["Quay lại giờ nhanh và mượt hơn, và cửa sổ của mục đích vẫn y như lúc bạn rời đi.", "Bấm Quay lại từ Trang chủ không còn mở lại hồ sơ hay trang mà bạn đã rời khỏi.", "Hồ sơ của người không có mục đích công khai nào giờ gọn gàng hơn, với số tiền họ đã tặng nằm trong một thẻ rõ ràng."],
    },
  },
  {
    id: 263,
    date: "2026-12-27",
    items: {
      en: ["Settings now fits on one screen, with no scrolling.", "Swipe through all of a cause’s photos right in its popup, and tap a person’s photo or name to see their profile.", "The app opens with a moving Salapi boat until Home is ready, and Donate and organizer pages open with less waiting."],
      tl: ["Kasya na sa isang screen ang Mga Setting, hindi na kailangang mag-scroll.", "I-swipe ang lahat ng larawan ng fundraiser sa popup nito, at i-tap ang larawan o pangalan ng isang tao para makita ang profile niya.", "Bumubukas ang app na may gumagalaw na bangka ng Salapi hanggang handa na ang Home, at mas maikli ang paghihintay sa Donate at sa page ng organizer."],
      id: ["Pengaturan kini muat dalam satu layar, tanpa perlu digulir.", "Geser semua foto galang dana langsung di popup-nya, dan ketuk foto atau nama seseorang untuk melihat profilnya.", "Aplikasi dibuka dengan perahu Salapi yang bergerak sampai Beranda siap, dan halaman Donasi serta penggalang terbuka dengan lebih sedikit menunggu."],
      vi: ["Cài đặt giờ vừa trong một màn hình, không cần cuộn.", "Vuốt xem tất cả ảnh của mục đích ngay trong cửa sổ, và chạm vào ảnh hoặc tên một người để xem hồ sơ của họ.", "Ứng dụng mở ra với chiếc thuyền Salapi chuyển động cho đến khi Trang chủ sẵn sàng, còn trang Quyên góp và trang người tổ chức mở ra ít phải chờ hơn."],
    },
  },
  {
    id: 262,
    date: "2026-12-27",
    items: {
      en: ["Tap a cause and its photo now grows into the popup. Scroll down for the story and the latest donations, tap the photo or title for the full page, or pull it down to close.", "The full page and Donate now open much faster from that popup.", "On Android, the app opens with a moving Salapi logo, and your balance and causes show up sooner."],
      tl: ["I-tap ang isang fundraiser at lalaki ang larawan nito papunta sa popup. Mag-scroll pababa para sa kuwento at mga bagong donasyon, i-tap ang larawan o title para sa buong page, o hilahin pababa para isara.", "Mas mabilis nang bumukas ang buong page at ang Donate mula sa popup na iyon.", "Sa Android, gumagalaw na ang logo ng Salapi habang bumubukas ang app, at mas maagang lumalabas ang balanse mo at ang mga fundraiser."],
      id: ["Ketuk sebuah galang dana, dan fotonya kini membesar menjadi popup. Gulir ke bawah untuk cerita dan donasi terbaru, ketuk foto atau judulnya untuk halaman lengkap, atau tarik ke bawah untuk menutup.", "Halaman lengkap dan Donasi kini terbuka jauh lebih cepat dari popup itu.", "Di Android, aplikasi dibuka dengan logo Salapi yang bergerak, dan saldo serta galang danamu muncul lebih awal."],
      vi: ["Chạm vào một mục đích, ảnh của nó giờ sẽ phóng to thành cửa sổ. Cuộn xuống để đọc câu chuyện và các khoản quyên góp mới nhất, chạm vào ảnh hoặc tiêu đề để mở trang đầy đủ, hoặc kéo xuống để đóng.", "Trang đầy đủ và Quyên góp giờ mở nhanh hơn nhiều từ cửa sổ đó.", "Trên Android, ứng dụng mở ra với logo Salapi chuyển động, còn số dư và các mục đích hiện ra sớm hơn."],
    },
  },
  {
    id: 261,
    date: "2026-12-27",
    items: {
      en: ["On a phone with a short screen, Home no longer moves just after it opens.", "On a slow connection, what you type while a page is still loading now stays: the person you send to, a search, or your cause's title and story."],
      tl: ["Sa phone na maikli ang screen, hindi na gumagalaw ang Home pagkabukas nito.", "Kung mabagal ang internet, hindi na nawawala ang tina-type mo habang naglo-load pa ang page: ang padadalhan mo, ang hinahanap mo, o ang title at kuwento ng fundraiser mo."],
      id: ["Di HP yang layarnya pendek, Beranda tidak lagi bergeser sesaat setelah dibuka.", "Saat internet lambat, yang kamu ketik ketika halaman masih dimuat sekarang tidak hilang: nama penerima, kata pencarian, atau judul dan cerita galang danamu."],
      vi: ["Trên điện thoại có màn hình ngắn, Trang chủ không còn dịch chuyển ngay sau khi mở.", "Khi mạng chậm, những gì bạn gõ lúc trang còn đang tải nay được giữ lại: người nhận, từ khóa tìm kiếm, hoặc tiêu đề và câu chuyện của mục đích."],
    },
  },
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
      en: ["On your phone, Activity is now one tidy list, with a card for each day.", "There, a tip you give with a donation shows inside that donation, and the receipt says how much the tip was."],
      tl: ["Sa phone mo, isang maayos na listahan na ang Aktibidad, may isang card bawat araw.", "Doon, ang tip na kasama ng donasyon mo ay makikita sa loob ng donasyong iyon, at nasa receipt kung magkano ang tip."],
      id: ["Di HP, Aktivitas sekarang jadi satu daftar yang rapi, dengan satu kartu per hari.", "Di sana, tip yang kamu beri bersama donasi tampil di dalam donasi itu, dan bukti transaksinya menyebut jumlah tipnya."],
      vi: ["Trên điện thoại, Hoạt động giờ là một danh sách gọn gàng, mỗi ngày một thẻ.", "Ở đó, tiền tip bạn gửi kèm khoản quyên góp hiện ngay trong khoản đó, và biên lai ghi rõ số tiền tip."],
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
];
