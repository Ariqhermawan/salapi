import type { Locale } from "./i18n/config";

/** What changed, as people using Salapi feel it (owner decision 11 Dec 2026, after Catatu's update popup; plan-v42
 *  "What's new sesudah update"). Newest first. `id` only ever goes up by one: it is what "already read" remembers,
 *  never the build or the version. Add an entry only for a change people can notice, in the PR that ships it, in all
 *  four languages; a deploy with no entry shows no sheet. This file is in every first visit's download and Profile shows
 *  the newest 20, so older notes are deleted now and then (git keeps them; scripts/whats-new.test.mts stops at 40). Testnet stays Testnet: never a simulation written as live. */
export type ReleaseNote = { id: number; date: string; items: Record<Locale, readonly string[]> };

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    id: 190,
    date: "2026-12-22",
    items: {
      en: ["On a phone, cause cards show more of each title and the whole goal, and the small tabs are easier to tap.", "On a computer, the two tabs in Activity open again when you click them."],
      tl: ["Sa phone, mas buo na ang pamagat at buo ang goal sa mga fundraiser card, at mas madaling i-tap ang maliliit na tab.", "Sa computer, bumubukas na ulit ang dalawang tab sa Activity kapag na-click."],
      id: ["Di HP, kartu galang dana menampilkan judul lebih lengkap dan target yang utuh, dan tab kecil lebih mudah diketuk.", "Di komputer, dua tab di Aktivitas kini terbuka lagi saat diklik."],
      vi: ["Trên điện thoại, thẻ gây quỹ hiện tiêu đề đầy đủ hơn và trọn mục tiêu, còn các tab nhỏ dễ chạm hơn.", "Trên máy tính, hai tab trong Hoạt động lại mở được khi bạn nhấp vào."],
    },
  },
  {
    id: 189,
    date: "2026-12-22",
    items: {
      en: ["Learn has USDC questions: what USDC is, how to get it and take it out, the fees, the risks, who holds your wallet's key, and what is public. Open it from What is USDC?"],
      tl: ["May Mga tanong tungkol sa USDC na sa Learn: kung ano ang USDC, paano ito makukuha at mailalabas, ang mga fee, ang mga panganib, sino ang may hawak ng key ng wallet mo, at kung ano ang public. Buksan ito mula sa Ano ang USDC?"],
      id: ["Learn kini punya Tanya jawab USDC: apa itu USDC, cara mendapat dan mengeluarkannya, biaya, risiko, siapa yang memegang kunci wallet-mu, dan apa yang publik. Buka dari Apa itu USDC?"],
      vi: ["Learn giờ có Câu hỏi về USDC: USDC là gì, cách nhận và rút ra, các khoản phí, rủi ro, ai giữ khóa ví của bạn và những gì là công khai. Mở từ USDC là gì?"],
    },
  },
  {
    id: 188,
    date: "2026-12-21",
    items: {
      en: ["Withdrawing XLM or USDC to an exchange that needs a text memo goes through again, instead of stopping with \"The prepared withdrawal memo changed\"."],
      tl: ["Tuloy na ulit ang pag-withdraw ng XLM o USDC sa exchange na humihingi ng text memo, sa halip na huminto sa \"The prepared withdrawal memo changed\"."],
      id: ["Tarik dana XLM atau USDC ke exchange yang meminta memo teks kini berhasil lagi, tidak lagi berhenti dengan pesan \"The prepared withdrawal memo changed\"."],
      vi: ["Rút XLM hoặc USDC về sàn giao dịch cần memo dạng chữ giờ lại thực hiện được, không còn dừng với thông báo \"The prepared withdrawal memo changed\"."],
    },
  },
  {
    id: 187,
    date: "2026-12-20",
    items: {
      en: ["On a computer, the menu behind your photo is shorter: All settings opens every setting on one page, and Your causes, Saved causes, Currency and Help & legal stay in the menu."],
      tl: ["Sa computer, mas maikli na ang menu sa likod ng iyong larawan: binubuksan ng Lahat ng settings ang bawat setting sa isang page, at nananatili sa menu ang Mga fundraiser mo, Mga naka-save na fundraiser, Currency at Tulong at legal."],
      id: ["Di komputer, menu di balik foto akunmu kini lebih ringkas: Semua pengaturan membuka seluruh pengaturan di satu halaman, sedangkan Galang dana kamu, Galang dana tersimpan, Mata uang, serta Bantuan & legal tetap ada di menu."],
      vi: ["Trên máy tính, menu sau ảnh của bạn gọn hơn: Tất cả cài đặt mở mọi cài đặt trên một trang, còn Mục đích gây quỹ của bạn, Mục đích đã lưu, Tiền tệ và Trợ giúp & pháp lý vẫn ở trong menu."],
    },
  },
  {
    id: 186,
    date: "2026-12-20",
    items: {
      en: ["Notifications no longer says some notifications could not be verified because of an old Arisan room you joined in October."],
      tl: ["Hindi na sinasabi ng Notifications na may mga notification na hindi ma-verify dahil sa lumang Arisan room na sinalihan mo noong Oktubre."],
      id: ["Notifikasi tidak lagi menulis bahwa sebagian notifikasi tidak bisa diverifikasi gara-gara ruang Arisan lama yang kamu ikuti pada Oktober."],
      vi: ["Thông báo không còn báo rằng một số thông báo không thể xác minh vì một phòng Arisan cũ bạn đã tham gia hồi tháng 10."],
    },
  },
  {
    id: 185,
    date: "2026-12-20",
    items: {
      en: ["On a computer, Settings opens across the window with every setting in a menu on the left, Currency is picked from cards with each country's flag, and Language and Appearance from cards too. How Salapi works, Privacy and Terms read as full pages."],
      tl: ["Sa computer, buong window na ang Mga Setting, nasa menu sa kaliwa ang lahat ng setting, pinipili na ang currency sa mga card na may bandila ng bansa, at sa mga card din ang wika at hitsura. Buong pahina na ang Paano gumagana ang Salapi, Privacy at Terms."],
      id: ["Di komputer, Pengaturan kini terbuka selebar jendela dengan semua pengaturan di menu kiri, mata uang dipilih lewat kartu berbendera negaranya, begitu juga bahasa dan tampilan lewat kartu. Cara kerja Salapi, Privasi, dan Ketentuan tampil sebagai halaman penuh."],
      vi: ["Trên máy tính, Cài đặt giờ mở rộng hết cửa sổ với mọi cài đặt trong menu bên trái, tiền tệ được chọn bằng thẻ có cờ quốc gia, ngôn ngữ và giao diện cũng chọn bằng thẻ. Cách Salapi hoạt động, Quyền riêng tư và Điều khoản hiện thành trang đầy đủ."],
    },
  },
  {
    id: 184,
    date: "2026-12-20",
    items: {
      en: ["On a computer, Notifications, Your causes and Saved causes now open across the window: notifications with filters for payments and causes, and your causes and saved causes as cards."],
      tl: ["Sa computer, buong window na ang Notifications, Mga fundraiser mo at mga naka-save: may filter ang notifications para sa payment at fundraiser, at mga card na ang mga fundraiser mo at ang mga naka-save."],
      id: ["Di komputer, Notifikasi, Galang dana kamu, dan galang dana yang disimpan kini terbuka selebar jendela: notifikasi punya filter pembayaran dan galang dana, sedangkan galang dana kamu dan yang disimpan tampil sebagai kartu."],
      vi: ["Trên máy tính, Thông báo, Mục đích gây quỹ của bạn và các mục đã lưu giờ mở rộng hết cửa sổ: thông báo có bộ lọc thanh toán và gây quỹ, còn mục của bạn và mục đã lưu hiện dạng thẻ."],
    },
  },
  {
    id: 183,
    date: "2026-12-20",
    items: {
      en: ["If you started a cause, it now shows first on your profile under Started, with Manage beside it, the way everyone already sees it on your public profile."],
      tl: ["Kung nagsimula ka ng fundraiser, nauuna na ito sa profile mo sa ilalim ng Sinimulan, may Pamahalaan sa tabi, gaya ng nakikita ng lahat sa public profile mo."],
      id: ["Kalau kamu memulai galang dana, kini galang dana itu tampil paling depan di profilmu pada tab Dibuat, dengan tombol Kelola di sampingnya, sama seperti yang sudah dilihat semua orang di profil publikmu."],
      vi: ["Nếu bạn đã tạo một mục gây quỹ, giờ mục đó hiện đầu tiên trên hồ sơ của bạn ở thẻ Đã tạo, kèm nút Quản lý bên cạnh, giống như mọi người đã thấy trên hồ sơ công khai của bạn."],
    },
  },
  {
    id: 182,
    date: "2026-12-20",
    items: {
      en: ["Your causes lists every USDC cause you started again, without the line saying some history could not be loaded."],
      tl: ["Nakalista na ulit sa Mga fundraiser mo ang lahat ng USDC fundraiser na sinimulan mo, nang walang linyang nagsasabing hindi na-load ang ilang history."],
      id: ["Galang dana kamu kembali menampilkan semua galang dana USDC yang kamu mulai, tanpa tulisan bahwa sebagian riwayat gagal dimuat."],
      vi: ["Mục đích gây quỹ của bạn lại hiển thị mọi mục đích USDC bạn đã tạo, không còn dòng báo một phần lịch sử không tải được."],
    },
  },
  {
    id: 181,
    date: "2026-12-20",
    items: {
      en: ["On a computer, Docs now opens across the window, with its sections in a menu on the left and each contract's full address."],
      tl: ["Sa computer, buong window na ang Docs, may menu ng mga seksyon sa kaliwa at buong address ng bawat kontrata."],
      id: ["Di komputer, Docs kini terbuka selebar jendela, dengan menu bagian di kiri dan alamat lengkap setiap kontrak."],
      vi: ["Trên máy tính, Docs giờ mở rộng hết cửa sổ, với menu các mục ở bên trái và địa chỉ đầy đủ của từng hợp đồng."],
    },
  },
  {
    id: 180,
    date: "2026-12-20",
    items: {
      en: ["On USDC causes, the payout review now shows the amounts in dollars, and until the organizer claims their benefit it counts as still held in escrow."],
      tl: ["Sa mga USDC fundraiser, dolyar na ang mga halaga sa review ng payout, at habang hindi pa kine-claim ng organizer ang kanyang share, bilang pa rin itong nasa escrow."],
      id: ["Di galang dana USDC, tinjauan pencairan kini menampilkan nominal dalam dolar, dan selama penggalang belum mengklaim bagiannya, bagian itu tetap dihitung tertahan di escrow."],
      vi: ["Ở các mục đích USDC, phần xem lại khi rút tiền giờ hiển thị số tiền bằng đô la, và khi người tổ chức chưa nhận phần của mình thì phần đó vẫn được tính là đang giữ trong ký quỹ."],
    },
  },
  {
    id: 179,
    date: "2026-12-20",
    items: {
      en: ["On new causes, organizers claim the cause funds first and their own benefit as a separate step, and the cause page shows donors whether the organizer fee has been claimed and when."],
      tl: ["Sa mga bagong fundraiser, kine-claim muna ng organizer ang pondo ng fundraiser at hiwalay na hakbang ang sarili niyang share, at makikita ng mga donor sa page ng fundraiser kung na-claim na ang organizer fee at kailan."],
      id: ["Di galang dana baru, penggalang mengklaim dana galang dana lebih dulu, lalu bagiannya sendiri sebagai langkah terpisah, dan halaman galang dana menunjukkan kepada donatur apakah fee penggalang sudah diklaim dan kapan."],
      vi: ["Ở các mục đích mới, người tổ chức nhận tiền của mục đích trước, rồi nhận phần của mình ở một bước riêng, và trang mục đích cho người quyên góp thấy phí người tổ chức đã được nhận hay chưa và khi nào."],
    },
  },
  {
    id: 178,
    date: "2026-12-20",
    items: {
      en: ["On the web, Sign in on your profile as a guest now opens the welcome page, and the welcome has the same deep blue background as Sign in, in Light and Dark."],
      tl: ["Sa web, ang Mag-sign in sa iyong profile bilang bisita ay nagbubukas na ng welcome page, at ang welcome ay may parehong malalim na asul na background gaya ng Mag-sign in, sa Light at Dark."],
      id: ["Di web, Masuk di profil saat masih tamu kini membuka halaman sambutan, dan halaman sambutan memakai latar biru tua yang sama dengan halaman Masuk, di tema Terang maupun Gelap."],
      vi: ["Trên web, Đăng nhập ở hồ sơ khi là khách giờ mở trang chào mừng, và trang chào mừng có cùng nền xanh đậm như trang Đăng nhập, ở cả giao diện Sáng và Tối."],
    },
  },
  {
    id: 177,
    date: "2026-12-20",
    items: {
      en: ["A short tour on Home now shows what Top up, Withdraw, Send and Receive do, and where to find causes, your activity and the Disaster Vault. It shows once per account, and Skip ends it."],
      tl: ["May maikling tour na sa Home na nagpapakita kung ano ang ginagawa ng Mag-top up, Mag-withdraw, Magpadala at Tumanggap, at kung saan makikita ang mga fundraiser, ang iyong aktibidad at ang Disaster Vault. Isang beses lang ito bawat account, at tinatapos ito ng Laktawan."],
      id: ["Tur singkat di Beranda kini menunjukkan fungsi Isi saldo, Tarik dana, Kirim, dan Terima, serta tempat menemukan galang dana, aktivitasmu, dan Disaster Vault. Tur ini muncul sekali per akun, dan Lewati langsung menutupnya."],
      vi: ["Một chuyến tham quan ngắn ở Trang chủ giờ cho bạn biết Nạp tiền, Rút tiền, Gửi và Nhận làm gì, cùng nơi tìm các mục đích, hoạt động của bạn và Disaster Vault. Nó chỉ hiện một lần cho mỗi tài khoản, và Bỏ qua sẽ kết thúc nó."],
    },
  },
  {
    id: 176,
    date: "2026-12-20",
    items: {
      en: ["When you create a cause you can name a partner NGO, with its logo, one line and website. Donors see it under your name, marked as named by you, and can open its page."],
      tl: ["Kapag gumagawa ka ng fundraiser, puwede mong pangalanan ang isang partner na NGO, kasama ang logo, isang linya at website nito. Makikita ito ng mga donor sa ilalim ng pangalan mo, may markang ikaw ang nagpangalan, at mabubuksan nila ang page nito."],
      id: ["Saat membuat galang dana, kamu bisa menyebut LSM mitra beserta logo, satu kalimat, dan situs webnya. Donatur melihatnya di bawah namamu, ditandai sebagai disebut olehmu, dan bisa membuka halamannya."],
      vi: ["Khi tạo mục đích, bạn có thể nêu tên một tổ chức đối tác, kèm logo, một dòng giới thiệu và trang web. Người quyên góp thấy nó dưới tên bạn, ghi là do bạn nêu tên, và có thể mở trang của tổ chức."],
    },
  },
  {
    id: 175,
    date: "2026-12-20",
    items: {
      en: ["When you create a cause you can add a budget, item by item, and it has to add up to the goal. Donors see it on the cause page above the story."],
      tl: ["Kapag gumagawa ka ng fundraiser, puwede kang maglagay ng budget, bawat item, at dapat itong umabot nang eksakto sa goal. Makikita ito ng mga donor sa page ng fundraiser, sa itaas ng kuwento."],
      id: ["Saat membuat galang dana, kamu bisa menambahkan anggaran per barang, dan jumlahnya harus sama dengan target. Donatur melihatnya di halaman galang dana, di atas cerita."],
      vi: ["Khi tạo mục đích, bạn có thể thêm ngân sách theo từng món, và tổng phải đúng bằng mục tiêu. Người quyên góp thấy ngân sách trên trang mục đích, phía trên câu chuyện."],
    },
  },
  {
    id: 174,
    date: "2026-12-20",
    items: {
      en: ["Change the language right from Home: tap the flag at the top and pick English, Bahasa Indonesia, Filipino or Tiếng Việt. It is the same switch as in Settings."],
      tl: ["Palitan ang wika mula mismo sa Home: i-tap ang bandila sa itaas at piliin ang English, Bahasa Indonesia, Filipino o Tiếng Việt. Ito rin ang switch sa Mga Setting."],
      id: ["Ganti bahasa langsung dari Beranda: ketuk bendera di bagian atas lalu pilih English, Bahasa Indonesia, Filipino, atau Tiếng Việt. Pilihannya sama dengan di Pengaturan."],
      vi: ["Đổi ngôn ngữ ngay từ Trang chủ: chạm vào lá cờ ở trên cùng rồi chọn English, Bahasa Indonesia, Filipino hoặc Tiếng Việt. Đây cũng là nút chuyển trong Cài đặt."],
    },
  },
  {
    id: 173,
    date: "2026-12-20",
    items: {
      en: ["On your phone, a cause's page now shows the newest three donor comments under the story. See all comments opens Activity, where each comment sits under its donation."],
      tl: ["Sa phone mo, makikita na sa page ng fundraiser ang tatlong pinakabagong komento ng mga donor sa ilalim ng kuwento. Binubuksan ng Tingnan lahat ng komento ang Aktibidad, kung saan nasa ilalim ng bawat donasyon ang komento nito."],
      id: ["Di ponsel, halaman galang dana kini menampilkan tiga komentar donatur terbaru di bawah cerita. Lihat semua komentar membuka Aktivitas, tempat setiap komentar ada di bawah donasinya."],
      vi: ["Trên điện thoại, trang mục đích giờ hiện ba bình luận mới nhất của nhà hảo tâm dưới câu chuyện. Xem tất cả bình luận mở Hoạt động, nơi mỗi bình luận nằm dưới khoản quyên góp của nó."],
    },
  },
  {
    id: 172,
    date: "2026-12-20",
    items: {
      en: ["The welcome's story no longer loops on one cause: after Trending it goes on to the other open causes, up to five, and Up next on the last photo shows the next one."],
      tl: ["Hindi na umuulit sa iisang cause ang kuwento ng welcome: pagkatapos ng Patok, tumutuloy ito sa iba pang bukas na cause, hanggang lima, at ipinapakita ng Susunod sa huling larawan ang kasunod."],
      id: ["Cerita di layar sambutan tidak lagi berputar di satu galang dana: setelah Lagi ramai, cerita berlanjut ke galang dana lain yang masih dibuka, sampai lima, dan Berikutnya di foto terakhir menunjukkan galang dana selanjutnya."],
      vi: ["Câu chuyện ở màn hình chào mừng không còn lặp lại một chiến dịch: sau Đang thịnh hành, nó chuyển sang các chiến dịch khác đang mở, tối đa năm, và Tiếp theo ở ảnh cuối cho biết chiến dịch kế tiếp."],
    },
  },
  {
    id: 171,
    date: "2026-12-20",
    items: {
      en: ["A cause's page now shows the organizer fee right under the organizer: the percent they set, from 0 to 5%, or No organizer fee. Quick donate's story shows it too."],
      tl: ["Makikita na sa page ng fundraiser ang organizer fee sa ilalim mismo ng organizer: ang porsiyentong itinakda nila, mula 0 hanggang 5%, o Walang organizer fee. Makikita rin ito sa kuwento ng Mabilis na donasyon."],
      id: ["Halaman galang dana kini menampilkan bagian penggalang dana tepat di bawah penggalangnya: persentase yang mereka tetapkan, dari 0 sampai 5%, atau Tanpa bagian penggalang dana. Cerita di Donasi cepat juga menampilkannya."],
      vi: ["Trang mục đích giờ hiện phí người tổ chức ngay dưới người tổ chức: mức phần trăm họ đặt, từ 0 đến 5%, hoặc Không có phí người tổ chức. Câu chuyện trong Quyên góp nhanh cũng hiện mức phí này."],
    },
  },
  {
    id: 170,
    date: "2026-12-20",
    items: {
      en: ["Send lets you type the amount in your own currency (Rupiah, Peso or Dong) while a live rate is available. Review shows the exact USDC that will be sent, fixed at that rate, and a button switches back to USD."],
      tl: ["Sa Send, puwede mo nang i-type ang halaga sa sarili mong currency (Peso, Rupiah o Dong) habang may live na rate. Ipinapakita ng Review ang eksaktong USDC na ipapadala, nakatakda sa rate na iyon, at may button para bumalik sa USD."],
      id: ["Di Kirim, kamu bisa mengetik nominal dalam mata uangmu sendiri (Rupiah, Peso, atau Dong) selama kurs live tersedia. Layar Tinjau menampilkan jumlah USDC persis yang akan dikirim, dikunci pada kurs itu, dan ada tombol untuk kembali ke USD."],
      vi: ["Ở mục Gửi, bạn có thể nhập số tiền bằng đồng tiền của mình (Đồng, Peso hoặc Rupiah) khi có tỷ giá trực tiếp. Màn hình Xem lại hiện đúng số USDC sẽ gửi, chốt theo tỷ giá đó, và có nút để quay lại USD."],
    },
  },
];
