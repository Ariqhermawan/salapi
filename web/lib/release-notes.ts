import type { Locale } from "./i18n/config";

/** What changed, as people using Salapi feel it (owner decision 11 Dec 2026, after Catatu's update popup; plan-v42
 *  "What's new sesudah update"). Newest first. `id` only ever goes up by one: it is what "already read" remembers,
 *  never the build or the version. Add an entry only for a change people can notice, in the PR that ships it, in all
 *  four languages; a deploy with no entry shows no sheet. Testnet stays Testnet: never a simulation written as live. */
export type ReleaseNote = { id: number; date: string; items: Record<Locale, readonly string[]> };

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    id: 197,
    date: "2026-12-22",
    items: {
      en: ["Open a cause from a shared link and it is in your phone's language right away. Visiting the front page no longer changes the language you picked.", "A Salapi link you share in a chat now shows what it opens: the cause's photo and title, the Disaster Vault, or the organizer's name and photo.", "Create a cause now tells you right away when a title is too long, before you reach the last step."],
      tl: ["Kapag binuksan mo ang fundraiser mula sa shared link, nasa wika na agad ito ng phone mo. Hindi na rin nababago ang pinili mong wika kapag pumunta ka sa front page.", "Ipinapakita na ng Salapi link na shine-share mo sa chat kung ano ang bubuksan nito: ang photo at pamagat ng fundraiser, ang Disaster Vault, o ang pangalan at photo ng organizer.", "Sa paggawa ng fundraiser, sasabihin na agad kung masyadong mahaba ang pamagat, bago ka pa umabot sa huling step."],
      id: ["Galang dana yang kamu buka dari tautan kini langsung memakai bahasa ponselmu. Membuka halaman depan juga tidak lagi mengganti bahasa yang kamu pilih.", "Tautan Salapi yang kamu bagikan di chat kini menunjukkan isinya: foto dan judul galang dana, Disaster Vault, atau nama dan foto penggalang dana.", "Saat membuat galang dana, Salapi kini langsung memberi tahu kalau judulnya terlalu panjang, sebelum kamu sampai di langkah terakhir."],
      vi: ["Mục đích bạn mở từ liên kết được chia sẻ nay hiện ngay bằng ngôn ngữ của điện thoại. Vào trang đầu cũng không còn làm đổi ngôn ngữ bạn đã chọn.", "Liên kết Salapi bạn chia sẻ trong tin nhắn nay cho thấy nội dung sẽ mở: ảnh và tiêu đề của mục đích, Disaster Vault, hoặc tên và ảnh của người tổ chức.", "Khi tạo mục đích, Salapi nay báo ngay nếu tiêu đề quá dài, trước khi bạn đến bước cuối."],
    },
  },
  {
    id: 196,
    date: "2026-12-22",
    items: {
      en: ["Before you sign in, Profile now shows what you will find there: the causes you support and the ones you save."],
      tl: ["Bago ka mag-sign in, makikita na sa Profile kung ano ang lalabas doon: ang mga fundraiser na sinusuportahan mo at ang mga na-save mo."],
      id: ["Sebelum masuk, Profil kini menunjukkan apa yang akan ada di sana: galang dana yang kamu dukung dan yang kamu simpan."],
      vi: ["Trước khi bạn đăng nhập, Hồ sơ nay cho biết ở đó sẽ có gì: các mục bạn đã ủng hộ và đã lưu."],
    },
  },
  {
    id: 195,
    date: "2026-12-22",
    items: {
      en: ["The two disasters in the Disaster Vault take donations again, and each page shows its full spending plan."],
      tl: ["Tumatanggap na ulit ng donasyon ang dalawang sakuna sa Disaster Vault, at nasa page ng bawat isa ang buong plano sa paggastos."],
      id: ["Dua bencana di Disaster Vault kembali menerima donasi, dan halamannya menampilkan rencana belanja yang lengkap."],
      vi: ["Hai thảm họa trong Disaster Vault lại nhận quyên góp, và trang của mỗi thảm họa có kế hoạch chi tiêu đầy đủ."],
    },
  },
  {
    id: 194,
    date: "2026-12-22",
    items: {
      en: ["Docs, Learn, Terms and Privacy match how causes work today: when refunds open, what a rating does, and where each fee goes.", "Rating a cause now tells you to report it instead when its proof looks wrong."],
      tl: ["Tugma na ang Docs, Learn, Terms at Privacy sa takbo ng mga fundraiser ngayon: kailan nagbubukas ang refund, ano ang nagagawa ng rating, at saan napupunta ang bawat fee.", "Kapag magre-rate ka at mukhang mali ang proof, sasabihin na ng app na i-report ito."],
      id: ["Docs, Learn, Ketentuan, dan Privasi kini sesuai dengan cara kerja galang dana sekarang: kapan refund dibuka, apa pengaruh penilaian, dan ke mana tiap biaya pergi.", "Saat memberi nilai, kamu kini diingatkan untuk melaporkan galang dana yang buktinya terlihat salah."],
      vi: ["Docs, Learn, Điều khoản và Quyền riêng tư khớp với cách gây quỹ hiện nay: khi nào mở hoàn tiền, đánh giá có tác dụng gì và mỗi khoản phí đi đâu.", "Khi đánh giá, bạn được nhắc báo cáo mục đích nếu bằng chứng trông không đúng."],
    },
  },
  {
    id: 193,
    date: "2026-12-22",
    items: {
      en: ["On a laptop, the Disaster Vault's title no longer covers the organizer's name, the Phone version button no longer covers Home's list, and the organizer page lines up with every other page.", "With the Tab key, a button never hides behind the menu."],
      tl: ["Sa laptop, hindi na natatakpan ng pamagat sa Disaster Vault ang pangalan ng organizer, hindi na natatakpan ng button na Bersyon sa phone ang listahan sa Home, at kapantay na ng ibang page ang page ng organizer.", "Sa Tab key, wala nang button na nakatago sa likod ng menu."],
      id: ["Di laptop, judul di Disaster Vault tidak lagi menutupi nama organizer, tombol Versi ponsel tidak lagi menutupi daftar di Beranda, dan halaman organizer kini sejajar dengan halaman lain.", "Dengan tombol Tab, tidak ada lagi tombol yang tersembunyi di balik menu."],
      vi: ["Trên laptop, tiêu đề ở Disaster Vault không còn che tên người tổ chức, nút Phiên bản điện thoại không còn che danh sách ở Trang chủ, và trang người tổ chức thẳng hàng với các trang khác.", "Khi dùng phím Tab, không còn nút nào bị khuất sau menu."],
    },
  },
  {
    id: 192,
    date: "2026-12-22",
    items: {
      en: ["Withdrawing to a wallet that needs a memo now stops and asks for it, so your USDC reaches the right account."],
      tl: ["Kapag kailangan ng memo ng tatanggap na wallet, hihinto na ang withdrawal at hihingin ito, para mapunta ang USDC mo sa tamang account."],
      id: ["Tarik dana ke wallet yang butuh memo kini berhenti dulu dan memintanya, supaya USDC-mu sampai ke akun yang benar."],
      vi: ["Khi rút về ví cần memo, Salapi giờ dừng lại và yêu cầu bạn nhập memo, để USDC đến đúng tài khoản."],
    },
  },
  {
    id: 191,
    date: "2026-12-22",
    items: {
      en: ["The Disaster Vault keeps showing a disaster after its donations close, with where it stands now: proof due, in review or refunds open.", "Latest gifts name the cause each gift came from, with its photo."],
      tl: ["Nananatili sa Disaster Vault ang isang sakuna kahit sarado na ang donations, kasama ang lagay nito ngayon: hinihintay ang proof, nire-review o bukas ang refund.", "Nakalagay na sa Pinakabagong ambag kung saang fundraiser galing ang bawat isa, kasama ang larawan."],
      id: ["Disaster Vault tetap menampilkan bencana setelah donasinya ditutup, lengkap dengan statusnya sekarang: menunggu bukti, sedang ditinjau, atau refund dibuka.", "Sumbangan terbaru kini menyebut asal galang dananya, lengkap dengan fotonya."],
      vi: ["Disaster Vault vẫn hiện thảm họa sau khi ngừng nhận quyên góp, kèm tình trạng hiện tại: chờ bằng chứng, đang xem xét hoặc đã mở hoàn tiền.", "Khoản ủng hộ mới nhất ghi rõ mục đích của từng khoản, kèm ảnh."],
    },
  },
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
  {
    id: 169,
    date: "2026-12-20",
    items: {
      en: ["On a phone, Continue with Google on the welcome, in Quick donate and on Home's guest card now opens Google in one tap, as on a computer: pick your account and you're back, signed in. Signing in with email is still on the Sign in page."],
      tl: ["Sa phone, isang tap na lang ang Magpatuloy gamit ang Google sa welcome, sa Mabilis na donasyon at sa guest card ng Home, gaya sa computer: piliin ang account mo at babalik ka nang naka-sign in. Nasa Sign in page pa rin ang pag-sign in gamit ang email."],
      id: ["Di ponsel, Lanjutkan dengan Google di layar sambutan, Donasi cepat, dan kartu tamu Home kini langsung membuka Google dalam satu ketukan seperti di komputer: pilih akunmu, lalu kamu kembali dalam keadaan sudah masuk. Masuk dengan email tetap ada di halaman Masuk."],
      vi: ["Trên điện thoại, Tiếp tục với Google ở màn hình chào mừng, Quyên góp nhanh và thẻ khách ở Trang chủ giờ mở Google chỉ với một chạm, như trên máy tính: chọn tài khoản là bạn quay lại, đã đăng nhập. Đăng nhập bằng email vẫn ở trang Đăng nhập."],
    },
  },
  {
    id: 168,
    date: "2026-12-20",
    items: {
      en: ["If your connection drops just as you donate, Salapi now finds that donation and opens its Thank you or its status, so you are never asked to donate twice."],
      tl: ["Kapag naputol ang koneksyon mo habang nagdo-donate, hahanapin na ng Salapi ang donation na iyon at bubuksan ang Salamat o ang status nito, kaya hindi ka na hihilingang mag-donate nang dalawang beses."],
      id: ["Kalau koneksimu putus saat berdonasi, Salapi kini menemukan donasi itu dan membuka layar Terima kasih atau statusnya, jadi kamu tidak diminta berdonasi dua kali."],
      vi: ["Nếu mất kết nối ngay lúc bạn quyên góp, Salapi giờ sẽ tìm khoản quyên góp đó và mở màn hình Cảm ơn hoặc trạng thái của nó, nên bạn không bị yêu cầu quyên góp lần nữa."],
    },
  },
  {
    id: 167,
    date: "2026-12-20",
    items: {
      en: ["On Home, a small eye next to Total balance hides your balance or shows it again. It is the same choice as Hide balance in Security."],
      tl: ["Sa Home, itinatago o ipinapakita ulit ng maliit na mata sa tabi ng Kabuuang balanse ang balance mo. Ito rin ang Itago ang balance sa Security."],
      id: ["Di Beranda, ikon mata kecil di samping Total saldo menyembunyikan saldomu atau menampilkannya lagi. Pilihannya sama dengan Sembunyikan saldo di Keamanan."],
      vi: ["Ở Trang chủ, biểu tượng con mắt nhỏ cạnh Tổng số dư ẩn số dư của bạn hoặc hiện lại. Đây cũng là tùy chọn Ẩn số dư trong Bảo mật."],
    },
  },
  {
    id: 166,
    date: "2026-12-20",
    items: {
      en: ["On a phone, Donate loads the first cause's photo before the rest, so the top of the list shows sooner."],
      tl: ["Sa phone, inuuna ng Donate ang larawan ng unang layunin bago ang iba, kaya mas maagang lumalabas ang itaas ng listahan."],
      id: ["Di ponsel, Donasi kini memuat foto galang dana pertama lebih dulu, jadi bagian atas daftar tampil lebih cepat."],
      vi: ["Trên điện thoại, Quyên góp tải ảnh của chiến dịch đầu tiên trước các ảnh khác, nên phần đầu danh sách hiện ra sớm hơn."],
    },
  },
  {
    id: 165,
    date: "2026-12-20",
    items: {
      en: ["Before you sign in, Donate lets you type any amount from $1, not only $2, $5, $10 or $20, and its button now reads Donate."],
      tl: ["Bago ka mag-sign in, puwede mo nang i-type sa Donate ang kahit anong halaga mula $1, hindi lang $2, $5, $10 o $20, at Mag-donate na ang nakasulat sa button nito."],
      id: ["Sebelum masuk, kamu bisa mengetik nominal berapa pun mulai $1 di Donasi, bukan hanya $2, $5, $10, atau $20, dan tombolnya kini bertuliskan Donasi."],
      vi: ["Trước khi đăng nhập, bạn có thể nhập bất kỳ số tiền nào từ $1 ở Quyên góp, không chỉ $2, $5, $10 hay $20, và nút của nó giờ ghi Quyên góp."],
    },
  },
  {
    id: 164,
    date: "2026-12-20",
    items: {
      en: ["When you donate anonymously, Thank you and the poster you share now show your gift as Anonymous with a heart, as everyone else sees it."],
      tl: ["Kapag nag-donate ka nang anonymous, Anonymous na may puso na ang regalo mo sa Salamat at sa poster na isine-share mo, gaya ng nakikita ng iba."],
      id: ["Kalau kamu berdonasi secara anonim, layar Terima kasih dan poster yang kamu bagikan kini menampilkan donasimu sebagai Anonim dengan ikon hati, sama seperti yang dilihat orang lain."],
      vi: ["Khi bạn quyên góp ẩn danh, màn hình Cảm ơn và poster bạn chia sẻ giờ hiện món quà của bạn là Ẩn danh kèm hình trái tim, giống như mọi người khác thấy."],
    },
  },
  {
    id: 163,
    date: "2026-12-20",
    items: {
      en: ["Receive explains itself in plain words: the sender scans your QR or pastes your address in their wallet, and Memo can stay empty because the address is yours alone."],
      tl: ["Mas malinaw na ang Tumanggap: ii-scan ng nagpapadala ang QR mo o ipe-paste ang address mo sa wallet niya, at puwedeng blangko ang Memo dahil sa iyo lang ang address."],
      id: ["Layar Terima kini menjelaskan dengan bahasa sederhana: pengirim scan QR-mu atau menempel alamatmu di wallet-nya, dan Memo boleh kosong karena alamat ini khusus untukmu."],
      vi: ["Màn hình Nhận giờ giải thích dễ hiểu hơn: người gửi quét mã QR hoặc dán địa chỉ của bạn vào ví của họ, và có thể để trống Memo vì địa chỉ này chỉ của riêng bạn."],
    },
  },
  {
    id: 162,
    date: "2026-12-20",
    items: {
      en: ["On a computer, sending money keeps your share card on the left while the paper plane flies on the right, with the steps Details, Review and Sending above it."],
      tl: ["Sa computer, habang nagpapadala ka ng pera, nananatili sa kaliwa ang share card mo habang lumilipad ang papel na eroplano sa kanan, kasama ang mga hakbang na Detalye, Suriin at Ipinapadala sa itaas."],
      id: ["Di komputer, saat mengirim uang, kartu bagikanmu tetap di kiri sementara pesawat kertas terbang di kanan, dengan langkah Detail, Cek, dan Mengirim di atasnya."],
      vi: ["Trên máy tính, khi bạn gửi tiền, thẻ chia sẻ vẫn ở bên trái trong lúc chiếc máy bay giấy bay ở bên phải, với các bước Chi tiết, Xem lại và Đang gửi ở phía trên."],
    },
  },
  {
    id: 161,
    date: "2026-12-20",
    items: {
      en: ["When you send money, the share card, Review and receipt now show the person's profile photo as soon as they show up in your search, not only their initials."],
      tl: ["Kapag nagpapadala ka ng pera, makikita na agad ang profile photo ng tao sa share card, Review at resibo pagkalabas nila sa paghahanap mo, hindi lang ang initials nila."],
      id: ["Saat mengirim uang, kartu share, layar Cek, dan bukti kini langsung menampilkan foto profil penerima begitu ia muncul di hasil carimu, bukan hanya inisialnya."],
      vi: ["Khi bạn gửi tiền, thẻ chia sẻ, màn hình Xem lại và biên nhận giờ hiện ảnh đại diện của người nhận ngay khi họ xuất hiện trong kết quả tìm kiếm, không chỉ chữ viết tắt tên."],
    },
  },
  {
    id: 160,
    date: "2026-12-20",
    items: {
      en: ["The Disaster Vault now shows what goes in and out at a glance: 1% of every cause gift comes in, and 20% goes out to two aid groups when a disaster hits. Under it: 2 of 3 Salapi leaders sign each payout, and no partner NGO has signed yet."],
      tl: ["Makikita na agad sa Disaster Vault ang pumapasok at lumalabas: pumapasok ang 1% ng bawat donasyon sa cause, at 20% ang lumalabas sa dalawang aid group kapag may sakuna. Sa ilalim nito: 2 sa 3 lider ng Salapi ang pumipirma sa bawat payout, at wala pang partner NGO na pumirma."],
      id: ["Disaster Vault kini menunjukkan uang masuk dan keluar sekilas: 1% dari setiap donasi galang dana masuk, dan 20% keluar ke dua kelompok bantuan saat bencana terjadi. Di bawahnya: 2 dari 3 petinggi Salapi menandatangani setiap pencairan, dan belum ada NGO mitra yang tanda tangan."],
      vi: ["Disaster Vault giờ cho thấy ngay tiền vào và ra: 1% mỗi khoản quyên góp cho mục đích đi vào, và 20% đi ra cho hai nhóm cứu trợ khi thiên tai xảy ra. Bên dưới: 2 trong 3 lãnh đạo Salapi ký mỗi lần chi trả, và chưa có NGO đối tác nào ký."],
    },
  },
  {
    id: 159,
    date: "2026-12-20",
    items: {
      en: ["How Salapi works answers four more questions: what USDC is, what happens when a cause gets fewer than three ratings, whether refunds are automatic, and what an organizer's Activity shows."],
      tl: ["Apat pang tanong ang sinasagot ng Paano gumagana ang Salapi: ano ang USDC, ano ang nangyayari kapag kulang sa tatlong rating ang isang cause, awtomatiko ba ang refund, at ano ang ipinapakita ng Activity ng organizer."],
      id: ["Cara kerja Salapi kini menjawab empat pertanyaan lagi: apa itu USDC, apa yang terjadi kalau galang dana mendapat kurang dari tiga penilaian, apakah refund otomatis, dan apa isi Aktivitas penggalang dana."],
      vi: ["Cách Salapi hoạt động giờ trả lời thêm bốn câu hỏi: USDC là gì, chuyện gì xảy ra khi một mục đích gây quỹ nhận ít hơn ba đánh giá, hoàn tiền có tự động không, và mục Hoạt động của người tổ chức cho thấy gì."],
    },
  },
  {
    id: 158,
    date: "2026-12-20",
    items: {
      en: ["On a computer, Home, Activity and You bring their cards in the way Donate does, and on Donate the causes further down come in with your scroll."],
      tl: ["Sa computer, pumapasok ang mga card ng Home, Aktibidad at Ikaw tulad ng sa Donate, at sa Donate ay sumasabay sa pag-scroll mo ang mga layunin sa ibaba."],
      id: ["Di komputer, kartu di Beranda, Aktivitas, dan Akun kini masuk seperti di Donasi, dan di Donasi galang dana di bawah muncul mengikuti scroll-mu."],
      vi: ["Trên máy tính, các thẻ ở Trang chủ, Hoạt động và Bạn hiện vào giống như ở Quyên góp, và ở Quyên góp các chiến dịch bên dưới hiện ra theo nhịp cuộn của bạn."],
    },
  },
  {
    id: 157,
    date: "2026-12-20",
    items: {
      en: ["Thank you after a donation fits your screen again, extra tip included, and Add a comment is now a card right under your gift."],
      tl: ["Kasya na ulit sa screen ang Salamat pagkatapos mag-donate, kasama ang extra tip, at card na sa ilalim mismo ng regalo mo ang Magdagdag ng komento."],
      id: ["Layar Terima kasih setelah berdonasi kembali muat satu layar, termasuk tip ekstra, dan Tambah komentar kini berupa kartu tepat di bawah donasimu."],
      vi: ["Màn hình Cảm ơn sau khi quyên góp lại vừa một màn hình, kể cả khi có tip thêm, và Thêm bình luận giờ là một thẻ ngay dưới món quà của bạn."],
    },
  },
  {
    id: 156,
    date: "2026-12-20",
    items: {
      en: ["On a computer, Sign in on Home's guest card now opens Google right away, as the welcome does: pick your account and you're back on Home, signed in."],
      tl: ["Sa computer, agad nang binubuksan ng Sign in sa guest card ng Home ang Google, gaya sa welcome: piliin ang account mo at babalik ka sa Home na naka-sign in."],
      id: ["Di komputer, tombol Masuk di kartu tamu Home kini langsung membuka Google seperti di layar sambutan: pilih akunmu, lalu kamu kembali ke Home dalam keadaan sudah masuk."],
      vi: ["Trên máy tính, nút Đăng nhập trên thẻ khách ở Trang chủ giờ mở Google ngay, như màn hình chào mừng: chọn tài khoản là bạn quay lại Trang chủ, đã đăng nhập."],
    },
  },
  {
    id: 155,
    date: "2026-12-20",
    items: {
      en: ["On a phone, Share and Donate now float at the bottom of Quick donate, so you can donate while you read the story. Donate opens the amount in its own sheet over the story."],
      tl: ["Sa phone, nakalutang na sa ibaba ng Mabilis na donasyon ang I-share at Mag-donate, kaya puwede kang mag-donate habang binabasa ang kuwento. Binubuksan ng Mag-donate ang halaga sa sarili nitong sheet sa ibabaw ng kuwento."],
      id: ["Di ponsel, tombol Bagikan dan Donasi kini melayang di bagian bawah Donasi cepat, jadi kamu bisa berdonasi sambil membaca ceritanya. Donasi membuka isian jumlah di lembar tersendiri di atas cerita."],
      vi: ["Trên điện thoại, Chia sẻ và Quyên góp giờ nổi ở cuối Quyên góp nhanh, nên bạn có thể quyên góp ngay khi đang đọc câu chuyện. Quyên góp mở phần nhập số tiền trong một bảng riêng phía trên câu chuyện."],
    },
  },
  {
    id: 154,
    date: "2026-12-20",
    items: {
      en: ["Donate is one screen now: type an amount and every fee shows at once, with what the cause receives and what you pay above the Donate button. No separate review step.",
        "You can add an extra tip for the organizer as you donate. It is its own payment, sent right after your donation. If the tip does not go through, your donation stands and you can send just the tip again."],
      tl: ["Iisang screen na lang ang Mag-donate: ilagay ang halaga at agad lalabas ang bawat bayarin, ang matatanggap ng fundraiser at ang babayaran mo sa itaas ng button na Mag-donate. Wala nang hiwalay na pagsusuri.",
        "Puwede ka nang magdagdag ng extra tip para sa organizer habang nagdo-donate. Hiwalay na bayad ito, ise-send agad pagkatapos ng donation mo. Kung hindi ma-send ang tip, tuloy ang donation mo at puwede mong i-send ulit ang tip lang."],
      id: ["Donasi kini satu layar: ketik jumlahnya dan semua biaya langsung tampil, beserta yang diterima galang dana dan total yang kamu bayar di atas tombol Donasi. Tidak ada lagi langkah cek terpisah.",
        "Kamu bisa menambah tip ekstra untuk penggalang dana saat berdonasi. Tip adalah pembayaran tersendiri yang dikirim tepat setelah donasimu. Kalau tip gagal, donasimu tetap masuk dan kamu bisa mengirim ulang tip-nya saja."],
      vi: ["Quyên góp giờ chỉ còn một màn hình: nhập số tiền là mọi khoản phí hiện ngay, cùng số tiền mục đích nhận được và tổng bạn trả ngay trên nút Quyên góp. Không còn bước xem lại riêng.",
        "Bạn có thể thêm tip cho người tổ chức khi quyên góp. Tip là khoản thanh toán riêng, gửi ngay sau khoản quyên góp. Nếu tip chưa gửi được, khoản quyên góp vẫn giữ nguyên và bạn có thể gửi lại riêng tip."],
    },
  },
  {
    id: 153,
    date: "2026-12-20",
    items: {
      en: ["On a phone, a cause's story in Quick donate reads more easily: Raised by and Goes to now sit side by side, as on a laptop, and the place and start date sit right under the title."],
      tl: ["Sa phone, mas madali nang basahin ang kuwento ng fundraiser sa Mabilis na donasyon: magkatabi na ang Nilikom ni at Mapupunta kay, gaya sa laptop, at nasa ilalim na ng pamagat ang lugar at petsa ng simula."],
      id: ["Di ponsel, cerita penggalangan di Donasi cepat kini lebih lega dibaca: Digalang oleh dan Untuk kini berdampingan seperti di laptop, dan lokasi serta tanggal mulai ada tepat di bawah judul."],
      vi: ["Trên điện thoại, câu chuyện chiến dịch trong Quyên góp nhanh giờ dễ đọc hơn: Gây quỹ bởi và Dành cho nằm cạnh nhau như trên laptop, còn địa điểm và ngày bắt đầu nằm ngay dưới tiêu đề."],
    },
  },
  {
    id: 152,
    date: "2026-12-20",
    items: {
      en: ["On Review donation and your donation receipts, the info button next to each fee now opens its own short illustrated story: why organizers keep a small share, what Salapi's 1% pays for, and where the rest of your donation goes."],
      tl: ["Sa Suriin ang donasyon at sa mga resibo ng donation mo, may sarili nang maikling kuwentong may drawing ang info button sa tabi ng bawat fee: kung bakit may maliit na share ang mga organizer, saan napupunta ang 1% ng Salapi, at saan napupunta ang natitira sa donation mo."],
      id: ["Di Cek donasi dan bukti donasimu, tombol info di samping tiap biaya kini membuka cerita bergambar sendiri: kenapa penggalang dana mendapat bagian kecil, untuk apa 1% Salapi, dan ke mana sisa donasimu disalurkan."],
      vi: ["Ở Xem lại quyên góp và biên nhận quyên góp, nút thông tin cạnh mỗi khoản phí giờ mở một câu chuyện minh họa ngắn riêng: vì sao người tổ chức nhận một phần nhỏ, 1% của Salapi dùng vào việc gì, và phần còn lại của khoản quyên góp đi đâu."],
    },
  },
  {
    id: 151,
    date: "2026-12-19",
    items: {
      en: ["On a laptop with a short window, Quick donate now fits: the amount, the review and Donate anonymously show whole, and the Review donation and Confirm buttons stay in view."],
      tl: ["Sa laptop na maikli ang window, kasya na ang Mabilis na donasyon: buo nang nakikita ang halaga, ang pagsusuri at ang Mag-donate bilang anonymous, at laging tanaw ang mga button na Suriin ang donasyon at I-confirm ang donation."],
      id: ["Di laptop dengan jendela pendek, Donasi cepat kini muat: jumlah, rincian cek, dan Donasi sebagai anonim tampil utuh, dan tombol Cek donasi serta Konfirmasi donasi tetap terlihat."],
      vi: ["Trên laptop có cửa sổ thấp, Quyên góp nhanh giờ vừa khít: số tiền, phần xem lại và Quyên góp ẩn danh hiện đầy đủ, còn nút Xem lại quyên góp và Xác nhận quyên góp luôn trong tầm nhìn."],
    },
  },
  {
    id: 150,
    date: "2026-12-19",
    items: {
      en: ["The install banner now says what installing does: Salapi opens faster from your home screen. Sending and donating still need a connection.",
        "For organizers: until identity checks open, a cause's Payout and Claim say so, as Create does, and that Testnet payouts are open without the check, instead of sending you to a check that cannot start yet.",
        "In Edit profile, tapping Wallet address now copies your full address, as your profile card does, instead of opening Receive."],
      tl: ["Sinasabi na ng install banner ang ginagawa nito: mas mabilis bumukas ang Salapi mula sa home screen. Kailangan pa rin ng internet para magpadala at mag-donate.",
        "Para sa mga organizer: habang hindi pa bukas ang ID verification, sinasabi na ito ng Payout at Claim ng fundraiser, gaya ng Create, at na bukas na ang Testnet payout kahit wala pa ito, sa halip na dalhin ka sa check na hindi pa masisimulan.",
        "Sa I-edit ang profile, kinokopya na ang buong address mo kapag tinap ang Wallet address, gaya ng sa profile card mo, sa halip na buksan ang Tumanggap."],
      id: ["Banner instal kini menyebut gunanya: Salapi lebih cepat dibuka dari layar utama. Kirim dan donasi tetap butuh koneksi internet.",
        "Untuk penggalang dana: selama verifikasi identitas belum dibuka, Pencairan dan Klaim di galang dana kini menyebutnya seperti di Buat galang dana, dan bahwa pencairan Testnet sudah bisa tanpa verifikasi, bukan mengarahkanmu ke verifikasi yang belum bisa dimulai.",
        "Di Edit profil, mengetuk Alamat wallet kini menyalin alamat lengkapmu, sama seperti di kartu profil, bukan membuka Terima."],
      vi: ["Biểu ngữ cài đặt giờ nói rõ lợi ích: Salapi mở nhanh hơn từ màn hình chính. Gửi tiền và quyên góp vẫn cần kết nối mạng.",
        "Cho người tổ chức: khi xác minh danh tính chưa mở, mục Giải ngân và Nhận tiền của mục đích giờ báo điều đó như ở Tạo mục đích, kèm thông tin giải ngân Testnet đã mở mà không cần bước này, thay vì đưa bạn đến bước chưa thể bắt đầu.",
        "Trong Sửa hồ sơ, chạm vào Địa chỉ ví giờ sao chép toàn bộ địa chỉ của bạn, giống thẻ hồ sơ, thay vì mở màn hình Nhận."],
    },
  },
  {
    id: 149,
    date: "2026-12-19",
    items: {
      en: ["Peso (₱) and dong (₫) signs, and the ≈ before an estimate, now come with Salapi, so your balance shows them on every phone instead of an empty box."],
      tl: ["Kasama na sa Salapi ang tanda ng piso (₱) at dong (₫), pati ang ≈ bago ang isang tantiya, kaya lumalabas ang mga ito sa balanse mo sa bawat phone sa halip na walang lamang kahon."],
      id: ["Simbol peso (₱) dan dong (₫), serta tanda ≈ di depan angka perkiraan, kini dibawa Salapi sendiri, jadi saldomu menampilkannya di semua HP, bukan kotak kosong."],
      vi: ["Ký hiệu peso (₱), đồng (₫) và dấu ≈ trước số ước tính giờ đi kèm Salapi, nên số dư của bạn hiện đúng các ký hiệu này trên mọi điện thoại thay vì ô trống."],
    },
  },
  {
    id: 147,
    date: "2026-12-19",
    items: {
      en: ["With reduced motion on, the welcome's story now waits with a Play button and plays only when you tap it. On a computer, when no cause is open, the welcome shows its words in the middle instead of an empty box."],
      tl: ["Kapag naka-on ang reduced motion, naghihintay na ang kuwento ng welcome na may button na I-play at tumatakbo lang kapag tinap mo. Sa computer, kapag walang bukas na cause, nasa gitna na ang mga salita ng welcome sa halip na walang lamang kahon."],
      id: ["Saat reduced motion aktif, cerita di layar welcome kini menunggu dengan tombol Putar dan baru berputar setelah kamu ketuk. Di komputer, saat tidak ada cause yang terbuka, teks welcome tampil di tengah tanpa kotak kosong."],
      vi: ["Khi bật giảm chuyển động, câu chuyện ở màn hình chào mừng giờ chờ với nút Phát và chỉ chạy khi bạn chạm. Trên máy tính, khi không có chiến dịch nào đang mở, chữ của màn hình chào mừng hiện ở giữa thay vì một ô trống."],
    },
  },
  {
    id: 146,
    date: "2026-12-19",
    items: {
      en: ["On a computer, the Disaster Vault's story keeps playing while your pointer rests on the photo. Drag the photo or use the new arrows by the disaster names to see the next one."],
      tl: ["Sa computer, tuloy-tuloy na ang kuwento ng Disaster Vault kahit nakapatong ang pointer mo sa larawan. I-drag ang larawan o gamitin ang mga bagong arrow sa tabi ng mga pangalan ng sakuna para makita ang susunod."],
      id: ["Di komputer, cerita Disaster Vault kini tetap berjalan saat kursor diam di atas foto. Geser fotonya atau pakai panah baru di samping nama bencana untuk melihat bencana berikutnya."],
      vi: ["Trên máy tính, câu chuyện của Disaster Vault giờ vẫn tiếp tục khi con trỏ của bạn nằm trên ảnh. Kéo ảnh hoặc dùng các mũi tên mới cạnh tên thiên tai để xem thiên tai tiếp theo."],
    },
  },
  {
    id: 145,
    date: "2026-12-19",
    items: {
      en: ["Taking your time on the donation Review no longer sends you back to the amount: Salapi prepares the same gift again before it runs out, and shows any new figures before you confirm. Nothing is sent until you tap Confirm donation."],
      tl: ["Hindi ka na ibabalik sa halaga kapag matagal kang nasa review ng donasyon: inihahanda ulit ng Salapi ang parehong regalo bago ito mag-expire, at ipinapakita ang bagong halaga bago ka mag-confirm. Walang naipapadala hangga't hindi mo pinipindot ang I-confirm ang donation."],
      id: ["Berlama-lama di layar Cek donasi tidak lagi membuatmu kembali ke nominal: Salapi menyiapkan ulang donasi yang sama sebelum kedaluwarsa, dan menampilkan angka baru sebelum kamu konfirmasi. Tidak ada yang terkirim sampai kamu mengetuk Konfirmasi donasi."],
      vi: ["Xem kỹ bước Xem lại khoản quyên góp không còn đưa bạn quay lại bước nhập số tiền: Salapi chuẩn bị lại đúng khoản quyên góp đó trước khi hết hạn, và hiện số liệu mới trước khi bạn xác nhận. Không có gì được gửi cho đến khi bạn chạm Xác nhận quyên góp."],
    },
  },
  {
    id: 144,
    date: "2026-12-19",
    items: {
      en: ["On a computer, Read full story in Quick donate now shows the same story as the cause's own page, in your language."],
      tl: ["Sa computer, ang Basahin ang buong kuwento sa Mabilis na donasyon ay nagpapakita na ng parehong kuwento gaya ng sariling pahina ng cause, sa wika mo."],
      id: ["Di komputer, Baca cerita lengkap di Donasi cepat kini menampilkan cerita yang sama dengan halaman cause-nya sendiri, dalam bahasamu."],
      vi: ["Trên máy tính, Đọc toàn bộ câu chuyện trong Quyên góp nhanh giờ hiện đúng câu chuyện như trang riêng của chiến dịch, bằng ngôn ngữ của bạn."],
    },
  },
  {
    id: 143,
    date: "2026-12-19",
    items: {
      en: ["The welcome now looks as designed: each cause's card comes in whole, never its title alone; on a computer the next photos peek from behind the story and Light mode has its pale background; and Quick donate opens on the photo you were looking at."],
      tl: ["Ayon na sa disenyo ang welcome: buo nang dumarating ang card ng bawat cause, hindi pamagat lang; sa computer, sumisilip ang mga susunod na larawan mula sa likod ng kuwento at may maputlang background ang Light mode; at bumubukas ang Quick donate sa larawang tinitingnan mo."],
      id: ["Layar welcome kini sesuai desainnya: kartu tiap cause muncul utuh, tidak lagi hanya judulnya; di komputer foto berikutnya mengintip dari balik cerita dan mode Terang memakai latar pucatnya; dan Quick donate terbuka di foto yang sedang kamu lihat."],
      vi: ["Màn hình chào mừng giờ đúng như thiết kế: thẻ của mỗi chiến dịch hiện đầy đủ, không còn chỉ có tiêu đề; trên máy tính các ảnh tiếp theo ló ra sau câu chuyện và chế độ Sáng có nền nhạt; và Quyên góp nhanh mở đúng ảnh bạn đang xem."],
    },
  },
  {
    id: 142,
    date: "2026-12-18",
    items: {
      en: ["New visitors start with a welcome: trending causes play as a photo story with live Testnet gifts, and you can donate, sign in with Google or continue as a guest. It shows once, on phone and web."],
      tl: ["May welcome na ang mga bagong bisita: kuwento ng larawan ang mga trending na cause, may live na regalong Testnet, at puwedeng mag-donate, mag-sign in sa Google o magpatuloy bilang bisita. Isang beses lang, sa phone at web."],
      id: ["Pengunjung baru disambut layar welcome: cause yang sedang tren diputar sebagai cerita foto dengan donasi Testnet live, lalu kamu bisa berdonasi, masuk dengan Google, atau lanjut sebagai tamu. Muncul sekali, di ponsel dan web."],
      vi: ["Khách mới được chào bằng một màn hình: chiến dịch nổi bật phát như câu chuyện ảnh cùng quyên góp Testnet trực tiếp, và bạn có thể quyên góp, đăng nhập bằng Google hoặc tiếp tục là khách. Chỉ hiện một lần, trên điện thoại và web."],
    },
  },
  {
    id: 141,
    date: "2026-12-17",
    items: {
      en: ["The two small cause cards on Home show more of their photo: a two-line title and the amount raised on one line. On a computer, Try the App fades into its light page with no dark flash."],
      tl: ["Mas kita ang larawan sa dalawang maliit na card ng cause sa Home: dalawang linya ang pamagat at isang linya ang nalikom. Sa computer, maayos nang lumilipat ang Try the App sa maliwanag nitong pahina, walang madilim na kislap."],
      id: ["Dua kartu cause kecil di Beranda kini lebih memperlihatkan fotonya: judul dua baris dan dana terkumpul dalam satu baris. Di komputer, Try the App kini memudar ke halamannya yang terang tanpa kedipan gelap."],
      vi: ["Hai thẻ chiến dịch nhỏ trên Trang chủ hiện rõ ảnh hơn: tiêu đề hai dòng và số tiền đã quyên góp trên một dòng. Trên máy tính, Try the App chuyển mượt sang trang sáng, không còn nháy tối."],
    },
  },
  {
    id: 140,
    date: "2026-12-17",
    items: {
      en: ["Home's causes section is now called Donate, like the tab it opens, and \"See all\" lights the Donate tab as soon as you tap it."],
      tl: ["Donate na ang tawag sa seksyon ng mga fundraiser sa Home, gaya ng tab na binubuksan nito, at umiilaw agad ang tab na Donate pagka-tap mo sa \"Tingnan lahat\"."],
      id: ["Bagian galang dana di Beranda kini bernama Donasi, sama dengan tab yang dibukanya, dan tab Donasi langsung menyala begitu kamu mengetuk \"Lihat semua\"."],
      vi: ["Mục gây quỹ ở Trang chủ giờ có tên Quyên góp, giống thẻ mà nó mở, và thẻ Quyên góp sáng lên ngay khi bạn chạm \"Xem tất cả\"."],
    },
  },
  {
    id: 139,
    date: "2026-12-17",
    items: {
      en: ["The You tab is now called Profile, on the phone and on a computer. Everything in it stays the same, and old links to it still work."],
      tl: ["Profile na ang tawag sa tab na Ikaw, sa phone at sa computer. Pareho pa rin ang laman nito, at gumagana pa rin ang mga lumang link papunta rito."],
      id: ["Tab Akun kini bernama Profil, di HP maupun di komputer. Isinya tetap sama, dan tautan lama ke sana masih berfungsi."],
      vi: ["Thẻ Bạn giờ có tên là Hồ sơ, trên điện thoại và trên máy tính. Mọi thứ bên trong vẫn giữ nguyên, và các liên kết cũ vẫn hoạt động."],
    },
  },
  {
    id: 138,
    date: "2026-12-17",
    items: {
      en: ["On a phone, each cause card on Home now shows who runs it and how much it has raised of its goal, like \"$82.32 raised of $1,500.00\", and a long title gets more lines."],
      tl: ["Sa phone, makikita na sa bawat card ng fundraiser sa Home kung sino ang nagpapatakbo nito at kung magkano na ang nalikom sa target, gaya ng \"$82.32 nalikom sa $1,500.00\", at mas maraming linya para sa mahabang pamagat."],
      id: ["Di HP, setiap kartu galang dana di Beranda kini menampilkan siapa penggalangnya dan berapa yang sudah terkumpul dari targetnya, misalnya \"$82.32 terkumpul dari $1,500.00\", dan judul yang panjang mendapat lebih banyak baris."],
      vi: ["Trên điện thoại, mỗi thẻ mục đích gây quỹ ở Trang chủ giờ hiện người tổ chức và số tiền đã quyên góp so với mục tiêu, như \"$82.32 trên $1,500.00\", và tiêu đề dài được hiện thêm dòng."],
    },
  },
  {
    id: 137,
    date: "2026-12-17",
    items: {
      en: ["On a laptop with a short screen, the Donate window fits whole at every step: Amount, Review and Done no longer scroll, and nothing hides under the button.",
        "On a computer, a receipt in Activity shows its Confirmed line whole, no longer under the From card."],
      tl: ["Sa laptop na maikli ang screen, buo nang kasya ang window ng Donate sa bawat hakbang: hindi na nag-i-scroll ang Halaga, Suriin at Tapos, at walang natatago sa ilalim ng button.",
        "Sa computer, buo nang makikita ang linyang Kumpirmado sa resibo sa Aktibidad, hindi na natatakpan ng card na Mula sa."],
      id: ["Di laptop berlayar pendek, jendela Donasi kini muat utuh di setiap langkah: Nominal, Cek, dan Selesai tidak lagi bergulir, dan tidak ada yang tersembunyi di bawah tombol.",
        "Di komputer, struk di Aktivitas kini menampilkan baris Terkonfirmasi utuh, tidak lagi tertutup kartu Dari."],
      vi: ["Trên laptop màn hình thấp, cửa sổ Quyên góp giờ vừa trọn ở mọi bước: Số tiền, Xem lại và Xong không còn phải cuộn, và không gì bị che dưới nút.",
        "Trên máy tính, biên nhận trong Hoạt động hiện trọn dòng Đã xác nhận, không còn bị thẻ Từ che."],
    },
  },
  {
    id: 136,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Add a comment and the other forms on a cause page open as a card in the middle of the window, which Esc, a click outside or X closes."],
      tl: ["Sa computer, bumubukas bilang card sa gitna ng window ang Magdagdag ng komento at ang iba pang form sa page ng fundraiser; maisasara ito ng Esc, pag-click sa labas o X."],
      id: ["Di komputer, Tambah komentar dan formulir lain di halaman galang dana terbuka sebagai kartu di tengah layar, yang bisa ditutup dengan Esc, klik di luar, atau X."],
      vi: ["Trên máy tính, Thêm bình luận và các biểu mẫu khác trên trang gây quỹ mở ra dạng thẻ ở giữa cửa sổ, đóng bằng Esc, bấm ra ngoài hoặc X."],
    },
  },
  {
    id: 135,
    date: "2026-12-17",
    items: {
      en: ["On a computer, a cause's card in Activity shows its whole goal line and all three tabs, nothing cut off."],
      tl: ["Sa computer, buo nang makikita sa card ng fundraiser sa Aktibidad ang linya ng target at ang tatlong tab, walang naputol."],
      id: ["Di komputer, kartu galang dana di Aktivitas kini menampilkan baris target dan ketiga tabnya utuh, tanpa terpotong."],
      vi: ["Trên máy tính, thẻ mục đích gây quỹ trong Hoạt động hiện đầy đủ dòng mục tiêu và cả ba thẻ, không bị cắt."],
    },
  },
  {
    id: 134,
    date: "2026-12-17",
    items: {
      en: ["Comments move to where the gift is: after you donate, Add a comment opens a short form, and on a cause each comment sits under its donation in Donor activity."],
      tl: ["Lumipat ang mga komento kung nasaan ang regalo: pagkatapos mag-donate, bubukas ang maikling form sa Magdagdag ng komento, at sa fundraiser nasa ilalim ng donation nito ang bawat komento sa Activity ng mga donor."],
      id: ["Komentar kini ada di tempat donasinya: setelah berdonasi, Tambah komentar membuka formulir singkat, dan di galang dana setiap komentar tampil di bawah donasinya di Aktivitas donatur."],
      vi: ["Bình luận nằm ngay cạnh món quà: sau khi quyên góp, Thêm bình luận mở một biểu mẫu ngắn, và ở mục đích gây quỹ mỗi bình luận nằm dưới khoản quyên góp của nó trong Hoạt động quyên góp."],
    },
  },
  {
    id: 133,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Activity's table now shows the whole @username of who you sent to or got money from: the History panel on the right is narrower."],
      tl: ["Sa computer, buong @username na ng pinadalhan o pinanggalingan ng pera ang makikita sa table ng Aktibidad: mas makitid na ang panel na Kasaysayan sa kanan."],
      id: ["Di komputer, tabel Aktivitas kini menampilkan @username lengkap orang yang kamu kirimi atau yang mengirimimu uang: panel Riwayat di kanan dibuat lebih sempit."],
      vi: ["Trên máy tính, bảng Hoạt động giờ hiện đầy đủ @username của người bạn gửi hoặc nhận tiền: bảng Lịch sử bên phải đã hẹp hơn."],
    },
  },
  {
    id: 132,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Home and a gift's cause in Activity open without the page jumping: the live strip and the cause's card keep their place while they load."],
      tl: ["Sa computer, bumubukas ang Home at ang fundraiser ng regalo sa Aktibidad nang hindi tumatalon ang page: nananatili sa lugar nila ang live strip at ang card ng fundraiser habang naglo-load."],
      id: ["Di komputer, Beranda dan galang dana dari donasimu di Aktivitas terbuka tanpa halaman melompat: strip live dan kartu galang dana tetap di tempatnya selama dimuat."],
      vi: ["Trên máy tính, Trang chủ và mục đích gây quỹ của món quà trong Hoạt động mở ra mà trang không bị nhảy: dải trực tiếp và thẻ mục đích giữ nguyên chỗ khi đang tải."],
    },
  },
  {
    id: 131,
    date: "2026-12-17",
    items: {
      en: ["A page opened from a link or a refresh now comes in your chosen language and currency at once, without English or dollars showing for a moment first."],
      tl: ["Ang page na binuksan mula sa link o pag-refresh ay agad nang nasa wika at currency na pinili mo, nang hindi muna sandaling lumalabas ang English o dolyar."],
      id: ["Halaman yang dibuka dari tautan atau dimuat ulang kini langsung tampil dalam bahasa dan mata uang pilihanmu, tanpa bahasa Inggris atau dolar sempat muncul lebih dulu."],
      vi: ["Trang mở từ một liên kết hoặc khi tải lại giờ hiện ngay bằng ngôn ngữ và tiền tệ bạn chọn, không còn thoáng hiện tiếng Anh hay đô la trước."],
    },
  },
  {
    id: 130,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Activity opens signed in with its table, month card and History already in place, so nothing jumps when your transfers load."],
      tl: ["Sa computer, bumubukas ang Aktibidad nang naka-sign in na nasa lugar na ang talaan, ang card ng buwan at ang Kasaysayan, kaya walang tumatalon pagka-load ng iyong mga transfer."],
      id: ["Di komputer, Aktivitas saat sudah masuk langsung tampil dengan tabel, kartu bulan, dan Riwayat di tempatnya, jadi tidak ada yang melompat saat transfermu dimuat."],
      vi: ["Trên máy tính, Hoạt động khi đã đăng nhập mở ra với bảng, thẻ tháng và Lịch sử đã ở đúng chỗ, nên không có gì nhảy khi các giao dịch của bạn tải xong."],
    },
  },
  {
    id: 129,
    date: "2026-12-17",
    items: {
      en: ["After donating you can add a comment right on the Thank you screen, or later with Add a comment in the cause's new Comments tab. One comment per donation of at least 1 USDC, shown with your @username and photo, or as Anonymous if you gave anonymously."],
      tl: ["Pagkatapos mag-donate, puwede kang mag-comment sa screen na Salamat, o mamaya sa Magdagdag ng komento sa bagong tab na Komento. Isang comment bawat donation na hindi bababa sa 1 USDC, kasama ang @username at photo mo, o Anonymous kung anonymous ka nag-donate."],
      id: ["Setelah berdonasi kamu bisa menulis komentar langsung di layar Terima kasih, atau nanti lewat Tambah komentar di tab Komentar yang baru. Satu komentar per donasi minimal 1 USDC, tampil dengan @username dan fotomu, atau Anonim jika kamu berdonasi anonim."],
      vi: ["Sau khi quyên góp, bạn có thể bình luận ngay trên màn hình Cảm ơn bạn, hoặc sau đó bằng Thêm bình luận ở thẻ Bình luận mới. Mỗi khoản quyên góp từ 1 USDC trở lên được một bình luận, kèm @username và ảnh của bạn, hoặc Ẩn danh nếu bạn quyên góp ẩn danh."],
    },
  },
  {
    id: 128,
    date: "2026-12-17",
    items: {
      en: ["On You, Your causes now shows how many causes you have started (or None yet), and your wallet address appears sooner."],
      tl: ["Sa Ikaw, makikita na sa Mga fundraiser mo kung ilang fundraiser ang sinimulan mo (o Wala pa), at mas mabilis nang lumalabas ang wallet address mo."],
      id: ["Di Kamu, Galang dana kamu kini menampilkan jumlah galang dana yang sudah kamu buat (atau Belum ada), dan alamat wallet kamu tampil lebih cepat."],
      vi: ["Ở mục Bạn, Mục đích gây quỹ của bạn giờ hiện số mục đích bạn đã tạo (hoặc Chưa có), và địa chỉ ví của bạn hiện ra nhanh hơn."],
    },
  },
  {
    id: 127,
    date: "2026-12-17",
    items: {
      en: ["A cause page and Contribute to the Disaster Vault no longer flicker back to a loading screen right after they appear. On a computer, a cause page also shows its two columns while it loads."],
      tl: ["Hindi na kumikislap pabalik sa loading screen ang page ng isang layunin at ang Mag-ambag sa Disaster Vault pagkalabas nila. Sa computer, makikita na rin ang dalawang column ng page ng layunin habang naglo-load."],
      id: ["Halaman galang dana dan Kontribusi ke Disaster Vault tidak lagi berkedip kembali ke layar memuat sesaat setelah tampil. Di komputer, halaman galang dana juga sudah menampilkan dua kolomnya saat memuat."],
      vi: ["Trang của một chiến dịch và Đóng góp vào Disaster Vault không còn nháy về màn hình đang tải ngay sau khi hiện. Trên máy tính, trang chiến dịch cũng hiện hai cột ngay trong lúc tải."],
    },
  },
  {
    id: 126,
    date: "2026-12-17",
    items: {
      en: ["On a computer, opening Activity, a cause or Create cause straight from a link now shows the full-width page at once, without the phone-sized page flashing first."],
      tl: ["Sa computer, kapag binuksan mo ang Aktibidad, isang layunin o Gumawa ng fundraiser mula sa link, agad nang lumalabas ang buong-lapad na page, nang hindi muna sumisilip ang page na kasinlaki ng phone."],
      id: ["Di komputer, membuka Aktivitas, sebuah galang dana, atau Buat galang dana langsung dari tautan kini langsung menampilkan halaman selebar layar, tanpa halaman seukuran ponsel muncul sekilas lebih dulu."],
      vi: ["Trên máy tính, khi mở Hoạt động, một chiến dịch hoặc Tạo mục đích từ một liên kết, trang toàn chiều rộng giờ hiện ra ngay, không còn trang cỡ điện thoại thoáng hiện trước."],
    },
  },
  {
    id: 125,
    date: "2026-12-17",
    items: {
      en: ["An organizer's profile now lists every rating: who gave it, the stars, their comment, the cause and the date. Tap Rating to jump to the list. A donor who gave anonymously stays Anonymous."],
      tl: ["Nakalista na sa profile ng organizer ang bawat rating: kung sino ang nagbigay, ang stars, ang comment nila, ang fundraiser at ang petsa. I-tap ang Rating para pumunta sa listahan. Mananatiling Anonimo ang donor na nag-donate nang anonymous."],
      id: ["Profil penggalang kini menampilkan setiap rating: siapa yang memberi, bintangnya, komentarnya, galang dananya, dan tanggalnya. Ketuk Rating untuk langsung ke daftarnya. Donatur yang berdonasi secara anonim tetap tampil Anonim."],
      vi: ["Hồ sơ người tổ chức giờ liệt kê từng đánh giá: ai đánh giá, số sao, bình luận, mục đích và ngày. Chạm Đánh giá để đến danh sách. Người quyên góp ẩn danh vẫn hiện là Ẩn danh."],
    },
  },
  {
    id: 124,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Causes leads with Trending as its Highlights card. New and Closest to goal follow For you as chapters with the same cards and Explore, and Closest to goal shows what each cause still needs."],
      tl: ["Sa computer, Patok na ang Mga tampok na card sa Causes. Kasunod ng Para sa'yo ang Bago at Pinakamalapit sa target bilang mga kabanata na may parehong mga card at Tingnan, at ipinapakita ng Pinakamalapit sa target kung magkano pa ang kailangan ng bawat cause."],
      id: ["Di komputer, kartu Sorotan di halaman Galang dana kini menampilkan Lagi ramai. Baru dan Paling dekat target menyusul Untukmu sebagai bagian dengan kartu yang sama dan tombol Jelajahi, dan Paling dekat target menunjukkan sisa dana yang masih dibutuhkan tiap galang dana."],
      vi: ["Trên máy tính, thẻ Nổi bật ở trang Chiến dịch giờ chỉ hiện Đang thịnh hành. Mới và Gần mục tiêu nhất nối tiếp Dành cho bạn thành các mục với cùng kiểu thẻ và nút Khám phá, và Gần mục tiêu nhất cho biết mỗi chiến dịch còn cần bao nhiêu."],
    },
  },
  {
    id: 123,
    date: "2026-12-17",
    items: {
      en: ["On a computer, every page now starts the same way: Home, Donate, Activity, You and the Disaster Vault share one width and one large title in the same place, and on Home the Salapi logo and name are just as large."],
      tl: ["Sa computer, pare-pareho na ang simula ng bawat page: iisa ang lapad at iisa ang malaking pamagat sa iisang puwesto ng Home, Donate, Aktibidad, Ikaw at Disaster Vault, at sa Home ay kasinlaki rin ang logo at pangalan ng Salapi."],
      id: ["Di komputer, setiap halaman kini dimulai dengan cara yang sama: Beranda, Donasi, Aktivitas, Kamu, dan Disaster Vault memakai lebar yang sama dan satu judul besar di posisi yang sama, dan di Beranda logo serta nama Salapi juga sebesar itu."],
      vi: ["Trên máy tính, mọi trang giờ đều bắt đầu giống nhau: Trang chủ, Quyên góp, Hoạt động, Bạn và Disaster Vault dùng chung một độ rộng và một tiêu đề lớn ở cùng một chỗ, và ở Trang chủ, logo và tên Salapi cũng lớn như vậy."],
    },
  },
  {
    id: 122,
    date: "2026-12-17",
    items: {
      en: ["You opens faster: Your giving and the causes in News, Supported and Saved arrive sooner, and when you come back they show at once while they refresh."],
      tl: ["Mas mabilis nang bumukas ang Ikaw: mas maagang lumalabas ang Ang iyong pagbibigay at ang mga cause sa Balita, Sinuportahan at Naka-save, at pagbalik mo, agad silang lumalabas habang nire-refresh."],
      id: ["Kamu kini terbuka lebih cepat: Donasimu dan galang dana di Kabar, Didukung, dan Disimpan tampil lebih awal, dan saat kamu kembali semuanya langsung tampil sambil diperbarui."],
      vi: ["Bạn giờ mở nhanh hơn: Bạn đã ủng hộ và các mục trong Tin mới, Đã ủng hộ và Đã lưu hiện ra sớm hơn, và khi bạn quay lại, chúng hiện ngay trong lúc được làm mới."],
    },
  },
  {
    id: 121,
    date: "2026-12-17",
    items: {
      en: ["On a computer, View profile in Quick donate now closes the popup and opens the organizer's profile. Opening another page, or pressing Back or Forward, closes Quick donate and Contribute too."],
      tl: ["Sa computer, isinasara na ng Tingnan ang profile sa Mabilis na donasyon ang popup at binubuksan ang profile ng organizer. Nagsasara na rin ang Mabilis na donasyon at Mag-ambag kapag nagbukas ka ng ibang page o pumindot ng Back o Forward."],
      id: ["Di komputer, Lihat profil di Donasi cepat kini menutup popup lalu membuka profil penggalang dana. Membuka halaman lain, atau menekan Kembali atau Maju, kini juga menutup Donasi cepat dan Kontribusi."],
      vi: ["Trên máy tính, Xem hồ sơ trong Quyên góp nhanh giờ đóng cửa sổ và mở hồ sơ người gây quỹ. Mở trang khác, hoặc nhấn Quay lại hay Tiến tới, cũng đóng Quyên góp nhanh và Đóng góp."],
    },
  },
  {
    id: 120,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Donate keeps its shape while the causes load: the numbers, the list and the Highlights card shimmer in place, so nothing jumps when they arrive."],
      tl: ["Sa computer, nananatili ang hugis ng Donate habang naglo-load ang mga layunin: kumikislap sa kanilang puwesto ang mga numero, ang listahan at ang card ng Highlights, kaya walang tumatalon pagdating nila."],
      id: ["Di komputer, Donasi tetap berbentuk utuh selama galang dana dimuat: angka, daftar, dan kartu Highlights berkilau di tempatnya, jadi tidak ada yang melompat saat semuanya tampil."],
      vi: ["Trên máy tính, Quyên góp giữ nguyên bố cục trong lúc tải các chiến dịch: các con số, danh sách và thẻ Highlights lấp lánh đúng chỗ, nên không có gì bị nhảy khi chúng hiện ra."],
    },
  },
  {
    id: 119,
    date: "2026-12-17",
    items: {
      en: ["On your phone, Home now shows only the Disaster Vault under Causes, across the whole row, with the pool's total beside the piggy bank. Arisan and Social feed, which only said Coming soon, are gone."],
      tl: ["Sa phone, ang Disaster Vault na lang ang nasa ilalim ng Mga fundraiser sa Home, sakop ang buong hanay, kasama ang kabuuan ng pool sa tabi ng alkansya. Wala na ang Arisan at Social feed, na Malapit na lang ang nakasulat."],
      id: ["Di ponsel, Beranda kini hanya menampilkan Disaster Vault di bawah Galang dana, selebar baris, dengan total pool di samping celengan. Arisan dan Social feed, yang hanya bertuliskan Segera hadir, sudah dihapus."],
      vi: ["Trên điện thoại, Trang chủ giờ chỉ hiển thị Disaster Vault bên dưới Các mục đích, trải hết hàng, với tổng quỹ cạnh con heo đất. Arisan và Social feed, vốn chỉ ghi Sắp ra mắt, đã được bỏ."],
    },
  },
  {
    id: 118,
    date: "2026-12-17",
    items: {
      en: ["On a computer, the donate and Contribute popups show the shape of the form while it loads, then fade it in, instead of an empty panel."],
      tl: ["Sa computer, ipinapakita ng popup ng donasyon at ng Mag-ambag ang hugis ng form habang naglo-load, saka ito dahan-dahang lumilitaw, sa halip na walang lamang panel."],
      id: ["Di komputer, popup donasi dan Kontribusi menampilkan bentuk formulir selama dimuat, lalu formulirnya muncul perlahan, bukan panel kosong."],
      vi: ["Trên máy tính, cửa sổ quyên góp và Đóng góp hiện hình dạng biểu mẫu trong lúc tải, rồi biểu mẫu hiện dần lên, thay vì một khung trống."],
    },
  },
  {
    id: 117,
    date: "2026-12-17",
    items: {
      en: ["In Create cause, after you go back a step, reloading the page opens the step you are on instead of the one you left."],
      tl: ["Sa Gumawa ng fundraiser, pagkatapos mong bumalik ng isang hakbang, ang pag-reload ng page ay magbubukas sa hakbang na kinaroroonan mo, hindi sa iniwan mo."],
      id: ["Di Buat galang dana, sesudah kamu kembali satu langkah, memuat ulang halaman kini membuka langkah tempatmu berada, bukan langkah yang kamu tinggalkan."],
      vi: ["Trong Tạo mục đích, sau khi bạn quay lại một bước, tải lại trang sẽ mở đúng bước bạn đang ở, không phải bước bạn vừa rời."],
    },
  },
  {
    id: 116,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Home's Disaster Vault is now a short strip with the piggy and the amount in its middle.", "The disaster under it is a photo card: Happening now, the news outlet's logo, name and date, donors, the closing day and Donate. A disaster from years ago says Appeal open.", "News sources across the Disaster Vault now show the outlet's own logo."],
      tl: ["Sa computer, isang maikling strip na ang Disaster Vault sa Home, nasa gitna ang alkansya at ang halaga.", "Photo card na ang sakuna sa ilalim nito: Nangyayari ngayon, ang logo, pangalan at petsa ng news outlet, mga donor, araw ng pagsasara at Mag-donate. Bukas ang donasyon ang nakasulat sa sakuna mula ilang taon na ang nakalipas.", "May sariling logo na ng news outlet ang mga pinagmulang balita sa buong Disaster Vault."],
      id: ["Di komputer, Disaster Vault di Beranda kini berupa strip pendek dengan celengan dan nominalnya di tengah.", "Bencana di bawahnya kini kartu foto: Sedang terjadi, logo, nama, dan tanggal media beritanya, jumlah donatur, tanggal ditutup, dan Donasi. Bencana dari bertahun-tahun lalu tertulis Donasi dibuka.", "Sumber berita di seluruh Disaster Vault kini menampilkan logo media itu sendiri."],
      vi: ["Trên máy tính, Disaster Vault ở Trang chủ giờ là một dải ngắn với chú heo đất và số tiền ở giữa.", "Thiên tai bên dưới giờ là thẻ ảnh: Đang diễn ra, logo, tên và ngày đăng của tờ báo, số người quyên góp, ngày đóng và Quyên góp. Thiên tai từ nhiều năm trước ghi Đang nhận quyên góp.", "Nguồn tin trên toàn bộ Disaster Vault giờ hiện logo của chính tờ báo."],
    },
  },
  {
    id: 115,
    date: "2026-12-17",
    items: {
      en: ["On a computer, moving between Home, Donate, Activity, You and the Disaster Vault is smoother: the screen you leave fades as the next one comes in, the dock stays still, and the Vault no longer jumps while it loads.", "The donate popup on a cause opens as soon as you click, and the dock's tabs light up under the pointer."],
      tl: ["Sa computer, mas maayos na ang paglipat sa Home, Donate, Aktibidad, Ikaw at Disaster Vault: kumukupas ang screen na iniiwan mo habang pumapasok ang susunod, hindi gumagalaw ang dock, at hindi na tumatalon ang Vault habang naglo-load.", "Bumubukas na agad ang donate popup ng isang cause pagka-click mo, at umiilaw ang mga tab ng dock kapag tinapatan ng pointer."],
      id: ["Di komputer, pindah antara Beranda, Donasi, Aktivitas, Akun, dan Disaster Vault kini lebih halus: layar yang kamu tinggalkan memudar saat layar berikutnya masuk, dock tetap diam, dan Vault tidak lagi melompat saat dimuat.", "Popup donasi di galang dana langsung terbuka begitu kamu klik, dan tab di dock menyala saat ditunjuk kursor."],
      vi: ["Trên máy tính, chuyển giữa Trang chủ, Quyên góp, Hoạt động, Bạn và Disaster Vault giờ mượt hơn: màn hình bạn rời đi mờ dần khi màn hình tiếp theo hiện ra, thanh dock đứng yên, và Vault không còn nhảy khi đang tải.", "Cửa sổ quyên góp của một chiến dịch mở ngay khi bạn bấm, và các tab trên dock sáng lên khi trỏ chuột vào."],
    },
  },
  {
    id: 114,
    date: "2026-12-17",
    items: {
      en: [
        "On a computer, Causes fits its Highlights on one screen: Trending, New and Closest to goal are tabs on one card, with Read story and Donate in view, under a shorter numbers banner.",
        "Browse on Causes lists Trending, New and Closest to goal too, each with all of its causes.",
      ],
      tl: [
        "Sa computer, kasya na sa isang screen ang Mga tampok sa Causes: tab sa iisang card ang Patok, Bago at Pinakamalapit sa target, kita ang Basahin ang kuwento at Mag-donate, sa ilalim ng mas maikling banner ng mga bilang.",
        "Nasa Mag-browse na rin ng Causes ang Patok, Bago at Pinakamalapit sa target, bawat isa kasama ang lahat ng cause nito.",
      ],
      id: [
        "Di komputer, Sorotan di halaman Galang dana muat dalam satu layar: Lagi ramai, Baru dan Paling dekat target jadi tab di satu kartu, dengan Baca cerita dan Donasi terlihat, di bawah banner angka yang lebih ringkas.",
        "Jelajahi di halaman Galang dana kini juga memuat Lagi ramai, Baru dan Paling dekat target, masing-masing dengan semua galang dananya.",
      ],
      vi: [
        "Trên máy tính, mục Nổi bật ở trang Chiến dịch vừa một màn hình: Đang thịnh hành, Mới và Gần mục tiêu nhất là các tab trên một thẻ, thấy rõ Đọc câu chuyện và Quyên góp, dưới dải số liệu gọn hơn.",
        "Mục Duyệt ở trang Chiến dịch cũng có Đang thịnh hành, Mới và Gần mục tiêu nhất, mỗi mục với tất cả chiến dịch của nó.",
      ],
    },
  },
  {
    id: 113,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Home now has a Back button beside the Salapi logo that takes you to Salapi's home page, and a sun and moon button beside the bell that switches between Light and Dark in one click. You › Appearance shows the same choice."],
      tl: ["Sa computer, may Back button na ngayon ang Home sa tabi ng logo ng Salapi na magdadala sa iyo sa home page ng Salapi, at may araw at buwan na button sa tabi ng kampanilya na nagpapalit ng Light at Dark sa isang click. Pareho ang piling ipinapakita ng Ikaw › Itsura."],
      id: ["Di komputer, Beranda kini punya tombol Kembali di samping logo Salapi yang membawamu ke halaman utama Salapi, dan tombol matahari dan bulan di samping lonceng untuk berganti Terang dan Gelap dengan sekali klik. Kamu › Tampilan menunjukkan pilihan yang sama."],
      vi: ["Trên máy tính, Trang chủ giờ có nút Quay lại cạnh logo Salapi để về trang chủ Salapi, và nút mặt trời và mặt trăng cạnh chuông để chuyển giữa Sáng và Tối chỉ với một cú nhấp. Bạn › Giao diện hiển thị cùng lựa chọn đó."],
    },
  },
  {
    id: 112,
    date: "2026-12-17",
    items: {
      en: ["On the Disaster Vault, a contribution that Check Activity confirmed now closes with Done. On a computer, that notice sits above the pool card, so Latest gifts gets shorter and scrolls instead of being covered."],
      tl: ["Sa Disaster Vault, nagsasara na sa Done ang ambag na kinumpirma ng Check Activity. Sa computer, nasa itaas ng pool card ang abisong iyon, kaya umiikli at naso-scroll ang Pinakabagong regalo sa halip na matakpan."],
      id: ["Di Disaster Vault, kontribusi yang dikonfirmasi Check Activity kini bisa ditutup dengan Done. Di komputer, pemberitahuan itu ada di atas kartu pool, jadi Hadiah terbaru memendek dan bisa digulir, bukan tertutup."],
      vi: ["Ở Disaster Vault, khoản đóng góp mà Check Activity đã xác nhận giờ đóng lại bằng Done. Trên máy tính, thông báo đó nằm trên thẻ quỹ, nên Quà mới nhất ngắn lại và cuộn được thay vì bị che."],
    },
  },
  {
    id: 111,
    date: "2026-12-17",
    items: {
      en: ["On a computer, Create cause now shows one Back button: from step 2 it sits in the card next to Continue."],
      tl: ["Sa computer, iisang Bumalik na button na lang ang nasa Gumawa ng fundraiser: mula sa hakbang 2, nasa card ito katabi ng Tuloy."],
      id: ["Di komputer, Buat galang dana kini hanya punya satu tombol Kembali: mulai langkah 2, tombolnya ada di kartu di samping Lanjut."],
      vi: ["Trên máy tính, Tạo mục đích giờ chỉ có một nút Quay lại: từ bước 2, nút nằm trong thẻ, cạnh Tiếp tục."],
    },
  },
  {
    id: 110,
    date: "2026-12-17",
    items: {
      en: ["If a Contribute to the Disaster Vault lost its answer midway, Check Activity now looks for it in your own Activity. Once Testnet confirms it, the safeguard lifts and shows the transaction; otherwise it stays locked and nothing is sent again.", "On a computer, that notice floats in the corner so the Vault stays on one screen, and Latest gifts keep to one line and light up under the pointer."],
      tl: ["Kung nawala ang sagot ng isang Mag-ambag sa Disaster Vault sa gitna, hinahanap na ito ng Check Activity sa sarili mong Activity. Kapag kinumpirma ng Testnet, aalisin ang safeguard at ipapakita ang transaksyon; kung hindi, mananatili itong naka-lock at walang ipapadalang muli.", "Sa computer, lumulutang ang abisong iyon sa sulok para manatiling isang screen ang Vault, at isang linya na lang ang Pinakabagong regalo, na umiilaw kapag tinapatan ng pointer."],
      id: ["Kalau Kontribusi ke Disaster Vault kehilangan jawabannya di tengah jalan, Check Activity kini mencarinya di Aktivitas milikmu. Begitu Testnet mengonfirmasi, pengaman dibuka dan transaksinya ditampilkan; kalau tidak, tetap terkunci dan tidak ada yang dikirim ulang.", "Di komputer, pemberitahuan itu melayang di pojok agar Vault tetap satu layar, dan Hadiah terbaru cukup satu baris serta menyala saat ditunjuk kursor."],
      vi: ["Nếu một lần Đóng góp vào Disaster Vault mất phản hồi giữa chừng, Check Activity giờ tìm nó trong Hoạt động của bạn. Khi Testnet xác nhận, khóa an toàn được gỡ và giao dịch hiện ra; nếu không, vẫn giữ khóa và không gửi lại gì.", "Trên máy tính, thông báo đó nổi ở góc để Vault vẫn vừa một màn hình, và Quà mới nhất chỉ còn một dòng, sáng lên khi trỏ chuột vào."],
    },
  },
  {
    id: 109,
    date: "2026-12-17",
    items: {
      en: ["On the Disaster Vault, the month's total counts your gift as soon as it is listed, and a slow first read no longer shows a lower total."],
      tl: ["Sa Disaster Vault, kasama na agad sa kabuuan ng buwan ang ambag mo kapag lumabas na ito sa listahan, at hindi na nagpapakita ng mas mababang kabuuan ang mabagal na unang pagbasa."],
      id: ["Di Disaster Vault, total bulan ini langsung menghitung sumbanganmu begitu muncul di daftar, dan pembacaan pertama yang lambat tidak lagi menampilkan total yang lebih rendah."],
      vi: ["Ở Disaster Vault, tổng của tháng tính ngay khoản ủng hộ của bạn khi nó xuất hiện trong danh sách, và lần đọc đầu chậm không còn hiện tổng thấp hơn."],
    },
  },
  {
    id: 108,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Read story on a cause opens its full story in the donate popup: who raises it and who it goes to, its figures and the organizer's own words, with Donate beside it.",
        "The donate popup also shows the cause's latest gifts, and they update live.",
      ],
      tl: [
        "Sa computer, binubuksan na ng Basahin ang kuwento ang buong kuwento ng cause sa donate popup: sino ang nangangalap at para kanino, ang mga bilang, at ang sariling salita ng organizer, katabi ang Mag-donate.",
        "Ipinapakita rin ng donate popup ang mga bagong donasyon sa cause, at live itong nag-a-update.",
      ],
      id: [
        "Di komputer, Baca cerita di galang dana kini membuka cerita lengkapnya di popup donasi: siapa yang menggalang dan untuk siapa, angkanya, dan cerita dari penggalangnya, dengan Donasi di sebelahnya.",
        "Popup donasi juga menampilkan donasi terbaru untuk galang dana itu, dan ikut berubah secara live.",
      ],
      vi: [
        "Trên máy tính, Đọc câu chuyện ở một chiến dịch giờ mở toàn bộ câu chuyện ngay trong cửa sổ quyên góp: ai gây quỹ và cho ai, các con số và lời kể của người tổ chức, với nút Quyên góp bên cạnh.",
        "Cửa sổ quyên góp cũng hiện các khoản quyên góp mới nhất cho chiến dịch, cập nhật trực tiếp.",
      ],
    },
  },
  {
    id: 107,
    date: "2026-12-16",
    items: {
      en: ["On a computer, Create cause now uses the whole screen: each step sits in one card with Back and Continue in it, and beside it your cause fills in as donors will see it while you type."],
      tl: ["Sa computer, buong screen na ang gamit ng Gumawa ng fundraiser: nasa iisang card ang bawat hakbang, kasama ang Bumalik at Tuloy, at sa tabi nito napupuno ang cause mo gaya ng makikita ng mga donor habang nagta-type ka."],
      id: ["Di komputer, Buat galang dana kini memakai seluruh layar: setiap langkah ada di satu kartu dengan Kembali dan Lanjut di dalamnya, dan di sampingnya galang danamu terisi seperti yang akan dilihat donatur selagi kamu mengetik."],
      vi: ["Trên máy tính, Tạo mục đích giờ dùng toàn màn hình: mỗi bước nằm trong một thẻ có Quay lại và Tiếp tục, và bên cạnh là mục đích của bạn hiện dần đúng như nhà hảo tâm sẽ thấy khi bạn gõ."],
    },
  },
  {
    id: 106,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the Disaster Vault fits one screen: In the news sits beside the steps under the aid groups.", "Latest gifts on the Vault are calmer: plain rows with the cause's photo fading in beside the amount, as in Activity."],
      tl: ["Sa computer, kasya na sa isang screen ang Disaster Vault: nasa tabi ng mga hakbang ang In the news, sa ilalim ng mga aid group.", "Mas kalmado na ang Pinakabagong regalo sa Vault: simpleng hanay na may larawan ng cause na unti-unting lumilitaw sa tabi ng halaga, gaya sa Activity."],
      id: ["Di komputer, Disaster Vault muat dalam satu layar: In the news ada di samping langkah-langkah, di bawah kelompok bantuan.", "Hadiah terbaru di Vault kini lebih tenang: baris polos dengan foto cause yang memudar di samping nominal, seperti di Activity."],
      vi: ["Trên máy tính, Disaster Vault vừa trong một màn hình: In the news nằm cạnh các bước, dưới các nhóm cứu trợ.", "Quà mới nhất ở Vault giờ dịu mắt hơn: các dòng đơn giản với ảnh của cause mờ dần bên cạnh số tiền, như trong Activity."],
    },
  },
  {
    id: 105,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the month card in Activity now adds up every transfer this month, not only the ones on screen, so Money in, Money out and where it went only grow as the month goes on."],
      tl: ["Sa computer, binibilang na ng month card sa Activity ang bawat transfer ngayong buwan, hindi lang ang nasa screen, kaya ang Pumasok, Lumabas at kung saan napunta ay lumalaki lang habang tumatakbo ang buwan."],
      id: ["Di komputer, kartu bulan di Aktivitas kini menjumlahkan semua transfer bulan ini, bukan hanya yang tampil di layar, jadi Uang masuk, Uang keluar, dan rinciannya hanya bertambah seiring bulan berjalan."],
      vi: ["Trên máy tính, thẻ tháng trong Hoạt động giờ cộng mọi giao dịch chuyển trong tháng, không chỉ những giao dịch đang hiển thị, nên Tiền vào, Tiền ra và nơi tiền đã đi chỉ tăng dần theo tháng."],
    },
  },
  {
    id: 104,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the donate and Contribute popups now close from Review with X, Esc or a click outside, since nothing is sent yet. They stay open only while your gift is being sent."],
      tl: ["Sa computer, maisasara na ang donate at Mag-ambag popup mula sa Review gamit ang X, Esc o pag-click sa labas, dahil wala pang naipapadala. Bukas lang ito habang ipinapadala ang regalo mo."],
      id: ["Di komputer, popup donasi dan Kontribusi kini bisa ditutup dari Review lewat X, Esc, atau klik di luar, karena belum ada yang terkirim. Popup hanya tetap terbuka selama donasimu sedang dikirim."],
      vi: ["Trên máy tính, cửa sổ quyên góp và Đóng góp giờ đóng được từ bước Xem lại bằng X, Esc hoặc nhấp ra ngoài, vì chưa có gì được gửi. Cửa sổ chỉ giữ mở trong lúc khoản quyên góp của bạn đang được gửi."],
    },
  },
  {
    id: 103,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the bars above a cause's photos that show how many there are are easier to see, even on a bright sky or leaves."],
      tl: ["Sa computer, mas madali nang makita ang mga bar sa itaas ng mga larawan ng cause na nagpapakita kung ilan ang mga ito, kahit sa maliwanag na langit o dahon."],
      id: ["Di komputer, garis di atas foto galang dana yang menunjukkan jumlah fotonya kini lebih mudah terlihat, juga di atas langit cerah atau dedaunan."],
      vi: ["Trên máy tính, các thanh phía trên ảnh của chiến dịch cho biết có bao nhiêu ảnh giờ dễ thấy hơn, kể cả trên nền trời sáng hay lá cây."],
    },
  },
  {
    id: 102,
    date: "2026-12-16",
    items: {
      en: ["On a computer, pick one of your gifts in Activity to see its cause beside it: the photos, how much is raised, Read story and Donate, then your gifts, the latest donations and the organizer's proof and news."],
      tl: ["Sa computer, pumili ng isa sa mga regalo mo sa Activity para makita ang cause nito sa tabi: mga larawan, magkano na ang nalikom, Basahin ang kuwento at Mag-donate, pati mga regalo mo, mga pinakabagong donasyon at patunay at balita mula sa organizer."],
      id: ["Di komputer, pilih salah satu donasimu di Aktivitas untuk melihat galang dananya di samping: foto, dana terkumpul, Baca cerita dan Donasi, lalu donasimu, donasi terbaru, serta bukti dan kabar dari penggalang dana."],
      vi: ["Trên máy tính, chọn một khoản quyên góp của bạn trong Hoạt động để xem mục đích ngay bên cạnh: ảnh, số tiền đã gây quỹ, Đọc câu chuyện và Quyên góp, cùng quà tặng của bạn, các khoản quyên góp mới nhất và bằng chứng, tin tức từ người tổ chức."],
    },
  },
  {
    id: 101,
    date: "2026-12-16",
    items: {
      en: ["On a computer, after you contribute to the Disaster Vault, Latest gifts and this month's total behind the popup now show your gift right away, with no reload."],
      tl: ["Sa computer, pagkatapos mong mag-ambag sa Disaster Vault, agad nang lumalabas ang regalo mo sa Pinakabagong regalo at sa kabuuan ngayong buwan sa likod ng popup, nang walang reload."],
      id: ["Di komputer, sesudah kamu berkontribusi ke Disaster Vault, Hadiah terbaru dan total bulan ini di belakang popup langsung menampilkan kontribusimu, tanpa memuat ulang."],
      vi: ["Trên máy tính, sau khi bạn đóng góp cho Disaster Vault, Quà mới nhất và tổng tháng này phía sau cửa sổ bật lên giờ hiện ngay khoản đóng góp của bạn, không cần tải lại."],
    },
  },
  {
    id: 100,
    date: "2026-12-16",
    items: {
      en: ["On a computer, Activity's rows now carry the same doodles as the app on your phone, a gift shows its cause's photo, and each day shows its total."],
      tl: ["Sa computer, may doodle na ang bawat hanay sa Activity gaya ng app sa telepono, may larawan ng cause ang bawat donasyon, at may kabuuan na ang bawat araw."],
      id: ["Di komputer, baris di Aktivitas kini punya doodle seperti aplikasi di ponsel, donasi menampilkan foto galang dananya, dan tiap hari menampilkan totalnya."],
      vi: ["Trên máy tính, các dòng trong Hoạt động giờ có hình vẽ như ứng dụng trên điện thoại, mỗi khoản quyên góp hiện ảnh của mục đích, và mỗi ngày hiện tổng của ngày đó."],
    },
  },
  {
    id: 99,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Causes has a new look: the live totals up top, Highlights for Trending, New and Almost there, and a page of its own for each category.",
        "Each cause plays its photos like a story, and its total rolls up when a gift comes in.",
      ],
      tl: [
        "Sa computer, bago na ang itsura ng Causes: ang live na kabuuan sa itaas, Mga tampok para sa Patok, Bago at Malapit na sa goal, at sariling pahina para sa bawat kategorya.",
        "Pinapatugtog ng bawat fundraiser ang mga larawan nito na parang story, at umaakyat ang kabuuan nito kapag may dumating na regalo.",
      ],
      id: [
        "Di komputer, tampilan Causes kini baru: total live di bagian atas, Sorotan untuk Lagi ramai, Baru, dan Hampir tercapai, serta halaman sendiri untuk tiap kategori.",
        "Foto tiap galang dana berputar seperti story, dan totalnya bergulir naik saat ada donasi masuk.",
      ],
      vi: [
        "Trên máy tính, Causes có giao diện mới: tổng số trực tiếp ở trên cùng, Nổi bật cho Đang thịnh hành, Mới và Sắp đạt mục tiêu, cùng một trang riêng cho từng danh mục.",
        "Mỗi chiến dịch phát ảnh như story, và tổng số cuộn lên khi có quà tặng mới.",
      ],
    },
  },
  {
    id: 98,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the cause page behind Quick donate now updates once your gift goes through: the raised amount rolls up and the donor count and activity follow, with no reload. Your balance updates behind Quick donate and the Vault's Contribute too."],
      tl: ["Sa computer, nag-a-update na ang pahina ng fundraiser sa likod ng Quick donate pagpasok ng regalo mo: umaakyat ang nalikom, sumusunod ang bilang ng donor at ang aktibidad, nang walang reload. Nag-a-update din ang balance mo sa likod ng Quick donate at ng Mag-ambag sa Vault."],
      id: ["Di komputer, halaman galang dana di belakang Donasi cepat kini ikut berubah begitu donasimu masuk: dana terkumpul bergulir naik, jumlah donatur dan aktivitas ikut menyusul, tanpa memuat ulang. Saldomu juga ikut berubah di belakang Donasi cepat dan Kontribusi Vault."],
      vi: ["Trên máy tính, trang mục đích phía sau Quyên góp nhanh giờ cập nhật ngay khi quyên góp hoàn tất: số tiền đã gây quỹ cuộn lên, số người quyên góp và hoạt động cập nhật theo, không cần tải lại. Số dư của bạn cũng cập nhật phía sau Quyên góp nhanh và Đóng góp cho Vault."],
    },
  },
  {
    id: 97,
    date: "2026-12-16",
    items: {
      en: ["After you send, donate, tip, contribute or withdraw, your balance on the open screen now rolls to the new amount instead of disappearing. While it is being checked it looks dimmed, and the money buttons wait until the new balance is in."],
      tl: ["Pagkatapos magpadala, mag-donate, mag-tip, mag-ambag o mag-withdraw, umiikot na ang balance sa bukas na screen papunta sa bagong halaga at hindi na nawawala. Malabo ito habang chine-check, at naghihintay ang mga button ng pera sa bagong balance."],
      id: ["Sesudah kamu kirim, donasi, tip, kontribusi, atau tarik dana, saldo di layar yang terbuka kini bergulir ke angka barunya, tidak lagi menghilang. Selama dicek, angkanya tampak redup, dan tombol uang menunggu sampai saldo baru masuk."],
      vi: ["Sau khi bạn gửi, quyên góp, tip, đóng góp hoặc rút tiền, số dư trên màn hình đang mở giờ cuộn sang số mới thay vì biến mất. Trong lúc được kiểm tra, số dư trông mờ đi, và các nút tiền sẽ chờ đến khi có số dư mới."],
    },
  },
  {
    id: 96,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Save, Share and Donate now sit inside the raised card on a cause page, and Donate opens Quick donate right there. The cover photo is shorter, so the story fits without scrolling.",
        "On a computer, Contribute on the Disaster Vault opens over the Vault, with the same Amount, Review and Thank you steps.",
      ],
      tl: [
        "Sa computer, nasa loob na ng card ng nalikom ang Save, Share at Mag-donate sa pahina ng fundraiser, at binubuksan ng Mag-donate ang Quick donate doon mismo. Mas maikli ang cover photo kaya kasya ang kuwento nang hindi nag-i-scroll.",
        "Sa computer, bumubukas ang Mag-ambag sa Disaster Vault sa ibabaw ng Vault, na may parehong Halaga, Review at Salamat.",
      ],
      id: [
        "Di komputer, Simpan, Bagikan, dan Donasi kini ada di dalam kartu dana terkumpul di halaman galang dana, dan Donasi langsung membuka Donasi cepat di situ. Foto sampul lebih pendek, jadi ceritanya muat tanpa scroll.",
        "Di komputer, Kontribusi di Disaster Vault terbuka di atas halaman Vault, dengan langkah Jumlah, Tinjau, dan Terima kasih yang sama.",
      ],
      vi: [
        "Trên máy tính, Lưu, Chia sẻ và Quyên góp giờ nằm trong thẻ số tiền đã gây quỹ trên trang mục đích, và Quyên góp mở Quyên góp nhanh ngay tại đó. Ảnh bìa thấp hơn nên câu chuyện vừa màn hình mà không cần cuộn.",
        "Trên máy tính, Đóng góp cho Disaster Vault mở ngay trên trang Vault, với các bước Số tiền, Xem lại và Cảm ơn như cũ.",
      ],
    },
  },
  {
    id: 95,
    date: "2026-12-16",
    items: {
      en: ["On a computer, the causes at the top of Home now play their photos like a story: they slide on by themselves, and a swipe or tap goes through them and on to the next cause. The organizer's photo and rating show there too."],
      tl: ["Sa computer, parang story nang ipinapakita ng mga fundraiser sa itaas ng Home ang kanilang mga larawan: kusa silang dumudulas, at sa swipe o tap ay lilipat ka sa susunod na larawan at fundraiser. Makikita rin doon ang larawan at rating ng organizer."],
      id: ["Di komputer, galang dana di bagian atas Beranda kini memutar fotonya seperti story: foto bergeser sendiri, dan geser atau ketuk untuk lanjut ke foto berikutnya hingga galang dana selanjutnya. Foto dan rating penggalangnya juga tampil."],
      vi: ["Trên máy tính, các mục đích ở đầu Trang chủ giờ phát ảnh như story: ảnh tự trượt sang, vuốt hoặc chạm để xem tiếp và sang mục đích kế tiếp. Ảnh và đánh giá của người tổ chức cũng hiển thị ở đó."],
    },
  },
  {
    id: 94,
    date: "2026-12-16",
    items: {
      en: ["When money reaches you while a screen is open, your balance now rolls to the new amount everywhere, as on Home: Pay from on Donate and Quick donate, Tip, Send, Contribute and Withdraw."],
      tl: ["Kapag may perang dumating habang bukas ang screen, umiikot na ngayon ang balance mo papunta sa bagong halaga kahit saan, gaya sa Home: Magbayad gamit ang sa Mag-donate at Mabilis na donasyon, Tip, Magpadala, Mag-ambag at Mag-withdraw."],
      id: ["Saat uang masuk ketika layar sedang terbuka, saldomu kini bergulir ke angka barunya di semua tempat, seperti di Beranda: Bayar pakai di Donasi dan Donasi cepat, Tip, Kirim, Kontribusi, dan Tarik dana."],
      vi: ["Khi có tiền đến lúc màn hình đang mở, số dư của bạn giờ cuộn sang số mới ở mọi nơi, như ở Trang chủ: Thanh toán từ ở Quyên góp và Quyên góp nhanh, Tip, Gửi, Đóng góp và Rút tiền."],
    },
  },
  {
    id: 93,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Activity shows the month in USDC with filters by kind, your transfers as a table by day, and beside it the history with whoever you pick. Open any transfer there for its receipt.",
      ],
      tl: [
        "Sa computer, ipinapakita na ng Activity ang buwan sa USDC na may filter ayon sa uri, ang iyong mga transfer bilang table ayon sa araw, at sa tabi nito ang kasaysayan kasama ang pipiliin mo. Buksan doon ang anumang transfer para sa resibo nito.",
      ],
      id: [
        "Di komputer, Aktivitas kini menampilkan bulan ini dalam USDC dengan filter per jenis, transaksimu sebagai tabel per hari, dan di sampingnya riwayat dengan pihak yang kamu pilih. Buka transaksi mana pun di sana untuk melihat struknya.",
      ],
      vi: [
        "Trên máy tính, Hoạt động giờ hiển thị tháng này bằng USDC với bộ lọc theo loại, các giao dịch của bạn thành bảng theo ngày, và bên cạnh là lịch sử với người bạn chọn. Mở bất kỳ giao dịch nào ở đó để xem biên lai.",
      ],
    },
  },
  {
    id: 92,
    date: "2026-12-16",
    items: {
      en: ["On a computer, Home's Almost there tab now always shows: it lists every cause still taking gifts, the one closest to its goal first."],
      tl: ["Sa computer, laging makikita na ang tab na Malapit na sa goal sa Home: nakalista ang bawat fundraiser na tumatanggap pa ng donasyon, una ang pinakamalapit sa goal nito."],
      id: ["Di komputer, tab Hampir tercapai di Beranda kini selalu tampil: berisi semua galang dana yang masih menerima donasi, yang paling dekat ke targetnya di depan."],
      vi: ["Trên máy tính, tab Sắp đạt mục tiêu ở Trang chủ giờ luôn hiển thị: gồm mọi mục đích còn nhận quyên góp, mục đích gần mục tiêu nhất đứng đầu."],
    },
  },
  {
    id: 91,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, an illustrated disaster's banner now swipes like the app: drag its video and photos sideways, or pick one below.",
        "On a computer, Donate on a cause's page opens Quick donate, as it does from Causes and Home.",
        "The browser tab and shared links for an illustrated disaster now show its own title and summary.",
      ],
      tl: [
        "Sa computer, puwede nang i-swipe ang banner ng isang inilarawang sakuna gaya sa app: i-drag pakaliwa o pakanan ang video at mga larawan, o pumili sa ibaba.",
        "Sa computer, binubuksan ng Mag-donate sa page ng fundraiser ang Mabilis na donasyon, gaya ng mula sa Causes at Home.",
        "Ipinapakita na ng browser tab at ng mga ibinahaging link ng isang inilarawang sakuna ang sarili nitong pamagat at buod.",
      ],
      id: [
        "Di komputer, banner bencana ilustrasi kini bisa digeser seperti di aplikasi: seret video dan fotonya ke samping, atau pilih di bawahnya.",
        "Di komputer, Donasi di halaman galang dana membuka Donasi cepat, sama seperti dari Causes dan Home.",
        "Tab browser dan tautan yang dibagikan untuk bencana ilustrasi kini menampilkan judul dan ringkasannya sendiri.",
      ],
      vi: [
        "Trên máy tính, banner của thiên tai minh họa giờ vuốt được như trong ứng dụng: kéo video và ảnh sang ngang, hoặc chọn bên dưới.",
        "Trên máy tính, Quyên góp trên trang mục đích mở Quyên góp nhanh, giống như từ Causes và Home.",
        "Tab trình duyệt và liên kết được chia sẻ của thiên tai minh họa giờ hiện tiêu đề và tóm tắt riêng của nó.",
      ],
    },
  },
  {
    id: 90,
    date: "2026-12-16",
    items: {
      en: ["On a computer, an organizer's page has an Updates tab with what they posted on their causes, newest first, and a page that fits the window no longer scrolls."],
      tl: ["Sa computer, may tab na Mga update ang page ng organizer na may mga pinost nila sa mga fundraiser nila, pinakabago muna, at hindi na nag-i-scroll ang page na kasya sa window."],
      id: ["Di komputer, halaman penggalang dana kini punya tab Kabar terbaru berisi yang mereka bagikan di galang dananya, terbaru di atas, dan halaman yang muat di layar tidak bisa di-scroll lagi."],
      vi: ["Trên máy tính, trang người tổ chức giờ có thẻ Cập nhật với những gì họ đã đăng về các mục đích của mình, mới nhất trước, và trang vừa màn hình không còn cuộn nữa."],
    },
  },
  {
    id: 88,
    date: "2026-12-16",
    items: {
      en: ["Money sent to you now shows within seconds on the screen you have open, with no need to reload: Home, Donate, Send, Withdraw, Tip, the Vault and Activity."],
      tl: ["Lumalabas na sa loob ng ilang segundo ang perang ipinadala sa iyo sa screen na bukas mo, hindi na kailangang i-reload: Home, Mag-donate, Magpadala, Mag-withdraw, Tip, ang Vault at Aktibidad."],
      id: ["Uang yang dikirim ke kamu kini muncul dalam hitungan detik di layar yang sedang terbuka, tanpa perlu memuat ulang: Beranda, Donasi, Kirim, Tarik dana, Tip, Vault, dan Aktivitas."],
      vi: ["Tiền người khác gửi cho bạn giờ hiện ra trong vài giây trên màn hình bạn đang mở, không cần tải lại: Trang chủ, Quyên góp, Gửi, Rút tiền, Tip, Vault và Hoạt động."],
    },
  },
  {
    id: 87,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Home's big cause now has Trending, Almost there and New tabs. Swipe, drag or use the arrows to see every cause in a tab.",
        "On a computer, each cause in This week on Salapi now shows what it has raised of its USDC goal, and its organizer's photo, username and rating.",
      ],
      tl: [
        "Sa computer, may tab na Patok, Malapit na sa goal at Bago ang malaking fundraiser sa Home. Mag-swipe, mag-drag o gamitin ang arrows para makita ang bawat fundraiser sa tab.",
        "Sa computer, ipinapakita na ng bawat fundraiser sa Ngayong linggo sa Salapi kung magkano na ang nalikom sa USDC goal nito, at ang larawan, username at rating ng organizer.",
      ],
      id: [
        "Di komputer, galang dana besar di Home kini punya tab Lagi ramai, Hampir tercapai, dan Baru. Geser, seret, atau pakai tombol panah untuk melihat semua galang dana di tab itu.",
        "Di komputer, tiap galang dana di Minggu ini di Salapi kini menampilkan dana terkumpul dari target USDC-nya, serta foto, username, dan rating penggalangnya.",
      ],
      vi: [
        "Trên máy tính, mục đích lớn ở Trang chủ giờ có các tab Đang thịnh hành, Sắp đạt mục tiêu và Mới. Vuốt, kéo hoặc dùng phím mũi tên để xem mọi mục đích trong tab.",
        "Trên máy tính, mỗi mục đích trong Tuần này trên Salapi giờ hiển thị số đã quyên góp trên mục tiêu USDC, cùng ảnh, tên người dùng và đánh giá của người tổ chức.",
      ],
    },
  },
  {
    id: 85,
    date: "2026-12-16",
    items: {
      en: ["On a computer, Quick donate's photos now slide on by themselves every 5 seconds, like a story, with clearer bars on top that fill as each photo plays."],
      tl: ["Sa computer, kusang dumudulas na ang mga larawan sa Mabilis na donasyon bawat 5 segundo, parang story, at mas malinaw na ang mga bar sa itaas na napupuno habang ipinapakita ang bawat larawan."],
      id: ["Di komputer, foto di Donasi cepat kini bergeser sendiri tiap 5 detik seperti story, dengan bar di atas yang lebih jelas dan terisi selama tiap foto tampil."],
      vi: ["Trên máy tính, ảnh trong Quyên góp nhanh giờ tự trượt sang mỗi 5 giây như story, với các thanh phía trên rõ hơn, đầy dần khi từng ảnh hiển thị."],
    },
  },
  {
    id: 82,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, Quick donate now plays the cause's photos as a story: click the sides, drag or use the arrow keys. Read full story closes the popup before the page opens.",
        "On a computer, Donate straight to this disaster now sits on the Vault's banner and always gives to the disaster on show.",
        "On a computer, an illustrated disaster's page keeps its video and photos in the banner, so the news, organizer and aid groups show right away.",
      ],
      tl: [
        "Sa computer, pinapatakbo na ng Mabilis na donasyon ang mga larawan ng fundraiser na parang story: i-click ang gilid, i-drag o gamitin ang arrow keys. Isinasara muna ng Basahin ang buong kuwento ang popup bago buksan ang page.",
        "Sa computer, nasa banner na ng Vault ang Direktang mag-donate dito, at laging napupunta sa sakunang ipinapakita.",
        "Sa computer, nasa banner na ang video at mga larawan ng page ng isang inilarawang sakuna, kaya agad makikita ang balita, organizer at mga aid group.",
      ],
      id: [
        "Di komputer, Donasi cepat kini memutar foto galang dana seperti story: klik sisi kiri atau kanan, geser, atau pakai tombol panah. Baca cerita lengkap menutup popup dulu sebelum halamannya terbuka.",
        "Di komputer, Donasi langsung ke bencana ini kini ada di banner Vault dan selalu menuju bencana yang sedang tampil.",
        "Di komputer, halaman bencana ilustrasi kini menaruh video dan fotonya di banner, jadi berita, penggalang, dan kelompok bantuan langsung terlihat.",
      ],
      vi: [
        "Trên máy tính, Quyên góp nhanh giờ phát ảnh của mục đích như story: bấm hai bên, kéo hoặc dùng phím mũi tên. Đọc toàn bộ câu chuyện đóng cửa sổ trước khi mở trang.",
        "Trên máy tính, Góp thẳng cho thiên tai này giờ nằm trên banner của Vault và luôn góp cho thiên tai đang hiển thị.",
        "Trên máy tính, trang thiên tai minh họa giữ video và ảnh trong banner, nên tin tức, người tổ chức và các nhóm cứu trợ hiện ra ngay.",
      ],
    },
  },
  {
    id: 81,
    date: "2026-12-16",
    items: {
      en: [
        "On a computer, a chapter link on Causes jumps straight to its chapter instead of scrolling past every cause.",
        "A cause's page on a computer shows the donor activity in the right column, under the funding card.",
        "Phone version now opens the Try the App page with the phone picture.",
      ],
      tl: [
        "Sa computer, diretsong tumatalon ang link ng kabanata sa Mga fundraiser sa kabanata nito, hindi na dumadaan sa bawat fundraiser.",
        "Sa computer, nasa kanang column na ng page ng fundraiser ang Activity ng mga donor, sa ilalim ng card ng pondo.",
        "Bubuksan na ng Bersyon sa phone ang page na Subukan, kasama ang larawan ng phone.",
      ],
      id: [
        "Di komputer, tautan bab di Galang dana langsung melompat ke babnya, tidak lagi menggulir melewati setiap galang dana.",
        "Halaman galang dana di komputer kini menampilkan Aktivitas donatur di kolom kanan, di bawah kartu dana.",
        "Versi ponsel kini membuka halaman Coba App dengan gambar ponselnya.",
      ],
      vi: [
        "Trên máy tính, liên kết chương trong Các mục đích nhảy thẳng tới chương đó thay vì cuộn qua từng mục đích.",
        "Trang mục đích trên máy tính hiện Hoạt động quyên góp ở cột bên phải, dưới thẻ gây quỹ.",
        "Phiên bản điện thoại giờ mở trang Thử ứng dụng với hình điện thoại.",
      ],
    },
  },
  {
    id: 80,
    date: "2026-12-16",
    items: {
      en: ["On Review donation and the donation receipt, each share now shows its exact percent: with a 2.5% organizer fee the cause receives 95.5%, not 95%, and the shares always add up to 100%."],
      tl: ["Sa I-review ang donasyon at sa resibo ng donasyon, eksaktong porsiyento na ang bawat bahagi: sa 2.5% na organizer fee, 95.5% ang matatanggap ng fundraiser, hindi 95%, at laging 100% ang kabuuan ng mga bahagi."],
      id: ["Di Cek donasi dan bukti transaksi donasi, setiap bagian kini menampilkan persen yang tepat: dengan bagian penggalang dana 2,5%, galang dana menerima 95,5%, bukan 95%, dan jumlah semua bagian selalu 100%."],
      vi: ["Ở Xem lại khoản quyên góp và biên lai quyên góp, mỗi phần giờ hiện đúng phần trăm: với phí người tổ chức 2,5%, mục đích nhận được 95,5%, không phải 95%, và các phần luôn cộng lại đủ 100%."],
    },
  },
  {
    id: 79,
    date: "2026-12-16",
    items: {
      en: ["Send shows the person's photo on Review, the receipt and the share poster too, not only on the card while you type."],
      tl: ["Ipinapakita na ng Magpadala ang larawan ng tao sa I-review, sa resibo at sa share poster, hindi lang sa card habang nagta-type ka."],
      id: ["Kirim kini menampilkan foto orangnya juga di Cek ulang, struk, dan poster share, tidak hanya di kartu saat kamu mengetik."],
      vi: ["Gửi giờ hiện ảnh của người nhận cả ở bước Xem lại, biên nhận và poster chia sẻ, không chỉ trên thẻ khi bạn gõ."],
    },
  },
  {
    id: 78,
    date: "2026-12-16",
    items: {
      en: ["In the web version, For you is back on Causes: once you have given, your own picks come first, each with why it is there."],
      tl: ["Sa web na bersyon, bumalik ang Para sa'yo sa Mga fundraiser: kapag nakapagbigay ka na, nauuna ang sarili mong mga pili, bawat isa may dahilan kung bakit naroon."],
      id: ["Di versi web, Untukmu kembali ada di Galang dana: setelah kamu berdonasi, pilihan khusus untukmu tampil paling atas, masing-masing dengan alasannya."],
      vi: ["Trong phiên bản web, Dành cho bạn đã trở lại ở Các mục đích: khi bạn đã ủng hộ, các gợi ý riêng của bạn hiện trước, kèm lý do cho từng mục."],
    },
  },
  {
    id: 77,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Quick donate now shows the cause you are giving to, with its own title, photo and place, from Home, Causes and the Vault alike, and in your language."],
      tl: ["Sa web na bersyon, ipinapakita na ng Mabilis na donasyon ang cause na binibigyan mo, kasama ang sarili nitong pamagat, larawan at lugar, mula man sa Home, Mga fundraiser o Vault, at sa iyong wika."],
      id: ["Di versi web, Donasi cepat kini menampilkan cause yang kamu beri donasi, lengkap dengan judul, foto, dan tempatnya sendiri, baik dari Beranda, Galang dana, maupun Vault, dan dalam bahasamu."],
      vi: ["Trong phiên bản web, Quyên góp nhanh giờ hiện đúng mục đích bạn đang ủng hộ, với tiêu đề, ảnh và địa điểm của chính nó, dù mở từ Trang chủ, Các mục đích hay Quỹ, và bằng ngôn ngữ của bạn."],
    },
  },
  {
    id: 76,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Tip sits beside the share card it makes, as Send does, and Send's card shows a recent person's photo while you type.",
        "On a short window the receipt no longer runs into the steps, and choosing a currency in Add money or Withdraw moves nothing."],
      tl: ["Sa web na bersyon, katabi na ng Tip ang share card na gagawin nito, gaya ng Magpadala, at ipinapakita ng card ng Magpadala ang larawan ng kamakailang tao habang nagta-type ka.",
        "Sa maikling window, hindi na tumatama ang resibo sa mga hakbang, at walang gumagalaw kapag pumili ng currency sa Mag-top up o Mag-withdraw."],
      id: ["Di versi web, Beri tip kini bersebelahan dengan kartu share yang dibuatnya, seperti Kirim, dan kartu Kirim menampilkan foto orang yang baru dikirimi saat kamu mengetik.",
        "Di jendela yang pendek, struk tidak lagi menabrak langkah, dan memilih mata uang di Isi saldo atau Tarik dana tidak menggeser apa pun."],
      vi: ["Trong phiên bản web, Tặng tip nằm cạnh thẻ chia sẻ mà nó tạo, như Gửi, và thẻ của Gửi hiện ảnh của người bạn vừa gửi khi bạn gõ.",
        "Khi cửa sổ thấp, biên nhận không còn chạm vào các bước, và chọn tiền tệ trong Nạp tiền hoặc Rút tiền không làm xê dịch gì."],
    },
  },
  {
    id: 75,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Causes reads bigger, with larger photos, the chapter you are reading marked on the left, and amounts in dollars, as on Home and the organizer pages."],
      tl: ["Sa web na bersyon, mas malaki na ang Mga fundraiser, may mas malalaking larawan, may marka sa kaliwa ang kabanatang binabasa mo, at nasa dolyar ang mga halaga, gaya sa Home at sa mga pahina ng organizer."],
      id: ["Di versi web, Galang dana kini lebih besar, dengan foto yang lebih besar, bab yang sedang dibaca ditandai di kiri, dan nominal dalam dolar, seperti di Beranda dan halaman penyelenggara."],
      vi: ["Trong phiên bản web, mục Các mục đích giờ lớn hơn, ảnh lớn hơn, chương bạn đang đọc được đánh dấu bên trái, và số tiền hiển thị bằng đô la, như ở Trang chủ và trang của người tổ chức."],
    },
  },
  {
    id: 74,
    date: "2026-12-16",
    items: {
      en: ["In the web version, the Home Vault card shows the whole piggy bank with a disaster in the news under it, the tab bar no longer covers the last row, Activity cards stay wide enough to read, and You opens Supported while there is no news."],
      tl: ["Sa web na bersyon, buo na ang alkansya sa Vault card ng Home at may sakuna mula sa balita sa ilalim nito, hindi na tinatakpan ng tab bar ang huling hilera, sapat na ang lapad ng mga card sa Aktibidad para mabasa, at bumubukas ang Ikaw sa Sinuportahan habang wala pang Balita."],
      id: ["Di versi web, kartu Vault di Beranda menampilkan celengan utuh dengan bencana dari berita di bawahnya, tab bar tidak lagi menutupi baris terakhir, kartu Aktivitas tetap cukup lebar untuk dibaca, dan Akun membuka Didukung selama belum ada Kabar."],
      vi: ["Trong phiên bản web, thẻ Quỹ ở Trang chủ hiện đủ chú heo đất với một thiên tai trên báo bên dưới, thanh tab không còn che hàng cuối, các thẻ Hoạt động đủ rộng để đọc, và mục Bạn mở Đã ủng hộ khi chưa có Tin mới."],
    },
  },
  {
    id: 73,
    date: "2026-12-16",
    items: {
      en: ["In the web version, the Disaster Vault plays its disasters as a story across the page, with the vault and its activity on the right and each aid group in a side panel."],
      tl: ["Sa web na bersyon, ipinapakita ng Disaster Vault ang mga sakuna bilang story sa buong pahina, nasa kanan ang vault at ang activity nito, at bumubukas sa side panel ang bawat aid group."],
      id: ["Di versi web, Disaster Vault memutar bencananya sebagai cerita selebar halaman, dengan vault dan aktivitasnya di kanan, dan setiap lembaga bantuan terbuka di panel samping."],
      vi: ["Trong phiên bản web, Quỹ Thiên tai phát các thiên tai thành câu chuyện trên toàn trang, với quỹ và hoạt động của nó ở bên phải, và mỗi nhóm cứu trợ mở trong một bảng bên cạnh."],
    },
  },
  {
    id: 72,
    date: "2026-12-16",
    items: {
      en: ["In the web version, You and every profile keep the card in a column on the left, with the causes and reviews beside it."],
      tl: ["Sa web na bersyon, nasa isang column sa kaliwa ang card ng Ikaw at ng bawat profile, at katabi nito ang mga cause at review."],
      id: ["Di versi web, kartu di Akun dan setiap profil ada di kolom kiri, dengan galang dana dan ulasan di sampingnya."],
      vi: ["Trong phiên bản web, thẻ ở mục Bạn và ở mọi hồ sơ nằm trong một cột bên trái, với các mục đích và đánh giá ở bên cạnh."],
    },
  },
  {
    id: 71,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Activity shows your movements as cards across the window, with the receipt of the one you pick open beside them."],
      tl: ["Sa web na bersyon, ipinapakita ng Aktibidad ang iyong mga galaw bilang mga card sa buong window, at bukas sa tabi nito ang resibo ng pinili mo."],
      id: ["Di versi web, Aktivitas menampilkan transaksimu sebagai kartu di seluruh jendela, dengan bukti transaksi yang kamu pilih terbuka di sampingnya."],
      vi: ["Trong phiên bản web, Hoạt động hiện các giao dịch của bạn dưới dạng thẻ trên cả cửa sổ, với biên lai của giao dịch bạn chọn mở ngay bên cạnh."],
    },
  },
  {
    id: 70,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Send, Add money, Withdraw and Receive now use the whole window: your choices on one side, the form on the other. Send shows the share card your transfer will have as you type."],
      tl: ["Sa web na bersyon, ginagamit na ng Magpadala, Mag-top up, Mag-withdraw at Tumanggap ang buong window: ang mga pagpipilian sa isang panig, ang form sa kabila. Ipinapakita ng Magpadala ang share card ng iyong transfer habang nagta-type ka."],
      id: ["Di versi web, Kirim, Isi saldo, Tarik dana, dan Terima kini memakai seluruh jendela: pilihanmu di satu sisi, formulirnya di sisi lain. Kirim menampilkan kartu bagikan transfermu sambil kamu mengetik."],
      vi: ["Trong phiên bản web, Gửi, Nạp tiền, Rút tiền và Nhận giờ dùng cả cửa sổ: lựa chọn của bạn ở một bên, biểu mẫu ở bên kia. Gửi hiện thẻ chia sẻ của giao dịch khi bạn nhập."],
    },
  },
  {
    id: 69,
    date: "2026-12-16",
    items: {
      en: ["A cause's photos now play by themselves like a story, a new one every few seconds and round again. Swipe to move them, or pause them.", "In the web version, a cause's page now reads in two columns: the photos and story on the left, and how much it has raised beside them as you scroll."],
      tl: ["Kusa nang umiikot ang mga larawan ng isang cause na parang story, bago bawat ilang segundo at umuulit. Mag-swipe para ilipat, o i-pause.", "Sa web na bersyon, dalawang hanay na ang pahina ng isang cause: ang mga larawan at kuwento sa kaliwa, at kung magkano na ang nalikom sa tabi nito habang nag-i-scroll ka."],
      id: ["Foto galang dana kini berganti sendiri seperti story, setiap beberapa detik dan berulang. Geser untuk memindahkan, atau jeda.", "Di versi web, halaman galang dana kini tampil dua kolom: foto dan cerita di kiri, dan dana yang sudah terkumpul tetap terlihat di sampingnya saat kamu menggulir."],
      vi: ["Ảnh của một chiến dịch giờ tự chuyển như story, vài giây một ảnh và lặp lại. Vuốt để chuyển, hoặc tạm dừng.", "Trong phiên bản web, trang của một chiến dịch giờ có hai cột: ảnh và câu chuyện ở bên trái, và số tiền đã quyên góp luôn hiện bên cạnh khi bạn cuộn."],
    },
  },
  {
    id: 68,
    date: "2026-12-16",
    items: {
      en: ["In the web version, Causes now lists every cause by category, with the categories on the left and a search for a cause or organizer. Click a cause to donate in a popup."],
      tl: ["Sa web na bersyon, nakalista na sa Causes ang bawat cause ayon sa kategorya, na may mga kategorya sa kaliwa at paghahanap ng cause o organizer. I-click ang isang cause para mag-donate sa popup."],
      id: ["Di versi web, Causes kini menampilkan semua galang dana per kategori, dengan daftar kategori di kiri dan pencarian galang dana atau penggalang. Klik galang dana untuk berdonasi lewat popup."],
      vi: ["Trong phiên bản web, Causes giờ liệt kê mọi chiến dịch theo danh mục, với các danh mục ở bên trái và ô tìm chiến dịch hoặc người tổ chức. Nhấn vào một chiến dịch để quyên góp trong cửa sổ bật lên."],
    },
  },
  {
    id: 67,
    date: "2026-12-16",
    items: {
      en: [
        "New: a web version for computers. On salapi.app choose Web version, and Home spreads across the window with a featured cause, the Disaster Vault and this week's causes. Phone version takes you back.",
        "In the web version, tap a cause to donate in a popup, step by step, without leaving Home.",
      ],
      tl: [
        "Bago: web na bersyon para sa computer. Sa salapi.app piliin ang Web na bersyon, at lalapad ang Home sa buong window kasama ang tampok na cause, ang Disaster Vault at ang mga cause ngayong linggo. Ibinabalik ka ng Bersyon sa phone.",
        "Sa web na bersyon, pindutin ang isang cause para mag-donate sa popup, hakbang-hakbang, nang hindi umaalis sa Home.",
      ],
      id: [
        "Baru: versi web untuk komputer. Di salapi.app pilih Versi web, dan Home melebar ke seluruh jendela dengan galang dana pilihan, Disaster Vault, dan galang dana minggu ini. Versi ponsel membawamu kembali.",
        "Di versi web, ketuk galang dana untuk berdonasi lewat popup, langkah demi langkah, tanpa meninggalkan Home.",
      ],
      vi: [
        "Mới: phiên bản web cho máy tính. Trên salapi.app chọn Web version, và Home trải rộng khắp cửa sổ với một chiến dịch nổi bật, Disaster Vault và các chiến dịch tuần này. Phiên bản điện thoại đưa bạn trở lại.",
        "Trong phiên bản web, chạm vào một chiến dịch để quyên góp trong cửa sổ bật lên, từng bước, mà không rời Home.",
      ],
    },
  },
  {
    id: 66,
    date: "2026-12-16",
    items: {
      en: ["Cause cards on Home and Donate show more of a phone photo. When the photo is tall or square, the cause's next photos stand beside it, so less of each photo is cut off."],
      tl: ["Mas buo na ang photo mula sa phone sa mga card ng cause sa Home at Mag-donate. Kapag patayo o parisukat ang photo, katabi na nito ang mga susunod na photo ng cause, kaya mas kaunti ang naputol sa bawat photo."],
      id: ["Kartu galang dana di Home dan Donasi kini menampilkan foto dari ponsel lebih utuh. Kalau fotonya tegak atau persegi, foto galang dana berikutnya tampil berdampingan, jadi bagian foto yang terpotong lebih sedikit."],
      vi: ["Thẻ chiến dịch ở Home và Quyên góp giờ hiện ảnh chụp từ điện thoại trọn vẹn hơn. Khi ảnh dọc hoặc vuông, các ảnh tiếp theo của chiến dịch đứng cạnh nhau, nên mỗi ảnh bị cắt ít hơn."],
    },
  },
  {
    id: 65,
    date: "2026-12-14",
    items: {
      en: ["Contributing to the Disaster Vault now has a Review step, like a donation. Check the amount and where it goes, then tap Confirm contribution. Nothing is sent before that."],
      tl: ["May Review step na ang pag-ambag sa Disaster Vault, gaya ng donasyon. Tingnan ang halaga at kung saan ito mapupunta, saka pindutin ang I-confirm ang ambag. Walang naipapadala bago iyon."],
      id: ["Kontribusi ke Disaster Vault kini punya langkah Cek, seperti donasi. Periksa nominal dan tujuannya, lalu ketuk Konfirmasi kontribusi. Belum ada yang terkirim sebelum itu."],
      vi: ["Đóng góp vào Disaster Vault giờ có bước Xem lại, giống như quyên góp. Kiểm tra số tiền và nơi nhận, rồi chạm Xác nhận đóng góp. Chưa có gì được gửi trước bước đó."],
    },
  },
  {
    id: 64,
    date: "2026-12-14",
    items: {
      en: ["Fixed: a tab you tapped could light up while the old screen stayed. If its screen has not come within 2 seconds, it now opens fresh by itself, with no second tap."],
      tl: ["Naayos: puwedeng umilaw ang tab na pinindot mo habang nananatili ang lumang screen. Kapag hindi pa lumalabas ang screen nito sa loob ng 2 segundo, kusa na itong bubukas nang bago, hindi na kailangang pindutin ulit."],
      id: ["Diperbaiki: tab yang kamu ketuk bisa menyala sementara layar lama tetap tampil. Kalau layarnya belum muncul dalam 2 detik, sekarang layar itu terbuka ulang sendiri tanpa perlu diketuk lagi."],
      vi: ["Đã sửa: thẻ bạn vừa chạm có thể sáng lên trong khi màn hình cũ vẫn còn. Nếu màn hình của thẻ chưa hiện trong 2 giây, giờ nó tự mở lại từ đầu, không cần chạm lần nữa."],
    },
  },
  {
    id: 63,
    date: "2026-12-14",
    items: {
      en: ["Photos of any size can be uploaded now. Salapi shrinks them on your phone first, so your profile photo, report photos, receipts and cause photos no longer stop at a size limit."],
      tl: ["Puwede nang mag-upload ng photo kahit anong laki. Pinaliliit muna ito ng Salapi sa phone mo, kaya hindi na humihinto sa size limit ang profile photo, mga photo ng report, resibo at photo ng cause."],
      id: ["Foto berukuran berapa pun kini bisa diunggah. Salapi memperkecilnya dulu di ponselmu, jadi foto profil, foto laporan, struk, dan foto galang dana tidak lagi tertahan batas ukuran."],
      vi: ["Giờ có thể tải lên ảnh với kích thước bất kỳ. Salapi thu nhỏ ảnh ngay trên điện thoại của bạn, nên ảnh hồ sơ, ảnh báo cáo, hóa đơn và ảnh chiến dịch không còn bị giới hạn kích thước."],
    },
  },
  {
    id: 62,
    date: "2026-12-14",
    items: {
      en: ["A public profile now looks like your You card: followers, following, causes supported and the month the account joined, with Follow, Tip and Report on the card."],
      tl: ["Kamukha na ng public profile ang card mo sa You: mga tagasunod, fina-follow, mga sinuportahang cause at buwan ng pagsali, kasama ang Follow, Tip at Report sa card."],
      id: ["Profil publik kini mirip kartu di You: pengikut, mengikuti, galang dana yang didukung, dan bulan bergabung, dengan Ikuti, Tip, dan Laporkan di kartunya."],
      vi: ["Hồ sơ công khai giờ giống thẻ của bạn trong You: người theo dõi, đang theo dõi, chiến dịch đã ủng hộ và tháng tham gia, cùng Theo dõi, Tip và Báo cáo ngay trên thẻ."],
    },
  },
  {
    id: 61,
    date: "2026-12-14",
    items: {
      en: ["A public profile now shows how many people it follows, next to its followers.", "The Public view note on your profile is shorter and easier to read."],
      tl: ["Ipinapakita na ng public profile kung ilan ang fina-follow nito, katabi ng mga tagasunod.", "Mas maikli at mas madaling basahin ang paalala ng Public view sa profile mo."],
      id: ["Profil publik kini menampilkan berapa akun yang diikutinya, di samping jumlah pengikut.", "Catatan Tampilan publik di profilmu kini lebih singkat dan mudah dibaca."],
      vi: ["Hồ sơ công khai giờ hiện số người đang theo dõi, cạnh số người theo dõi.", "Ghi chú Xem công khai trên hồ sơ của bạn giờ ngắn và dễ đọc hơn."],
    },
  },
  {
    id: 60,
    date: "2026-12-14",
    items: {
      en: ["Supported in You now shows how much you gave to each cause. Only you see the amount; your public profile still shows the cause and month."],
      tl: ["Ipinapakita na ng Sinuportahan sa Ikaw kung magkano ang ibinigay mo sa bawat cause. Ikaw lang ang nakakakita ng halaga; cause at buwan pa rin ang nasa public profile mo."],
      id: ["Didukung di Kamu kini menampilkan berapa yang kamu berikan ke tiap galang dana. Hanya kamu yang melihat nominalnya; profil publikmu tetap hanya menampilkan galang dana dan bulannya."],
      vi: ["Đã ủng hộ trong Bạn giờ hiện số tiền bạn đã góp cho từng mục. Chỉ bạn thấy số tiền; hồ sơ công khai vẫn chỉ hiện tên mục và tháng."],
    },
  },
  {
    id: 59,
    date: "2026-12-14",
    items: {
      en: ["News and Supported in You open straight to your causes, split into Ongoing and Done."],
      tl: ["Ang Balita at Sinuportahan sa Ikaw ay diretsong nagbubukas sa mga cause mo, hati sa Patuloy at Tapos na."],
      id: ["Kabar dan Didukung di Kamu langsung menampilkan galang danamu, dibagi menjadi Berjalan dan Selesai."],
      vi: ["Tin mới và Đã ủng hộ trong Bạn mở thẳng tới các mục của bạn, chia thành Đang diễn ra và Đã xong."],
    },
  },
  {
    id: 58,
    date: "2026-12-14",
    items: {
      en: ["A donor's profile now shows only their card, the giving they chose to show and the causes they support. The organizer page is for accounts that made a cause.", "You no longer scrolls when a tab like News is still empty."],
      tl: ["Ang profile ng donor ay nagpapakita na lang ng kanyang card, ang pagbibigay na pinili niyang ipakita at ang mga cause na sinusuportahan niya. Ang organizer page ay para sa mga account na gumawa ng cause.", "Hindi na nag-i-scroll ang Ikaw kapag wala pang laman ang tab gaya ng Balita."],
      id: ["Profil donatur kini hanya menampilkan kartunya, donasi yang dia pilih untuk ditampilkan, dan galang dana yang dia dukung. Halaman penggalang dana hanya untuk akun yang pernah membuat galang dana.", "Halaman Kamu tidak lagi bisa digulir saat tab seperti Kabar masih kosong."],
      vi: ["Hồ sơ của người ủng hộ giờ chỉ hiện thẻ của họ, khoản ủng hộ họ chọn hiển thị và các mục họ ủng hộ. Trang người tổ chức dành cho tài khoản đã tạo mục gây quỹ.", "Trang Bạn không còn cuộn khi một thẻ như Tin mới vẫn trống."],
    },
  },
  {
    id: 57,
    date: "2026-12-14",
    items: {
      en: ["Report this NGO now opens a report form: pick a reason, say what happened and add photos. You can follow it in Notifications."],
      tl: ["Nagbubukas na ng report form ang I-report ang NGO na ito: pumili ng dahilan, ikuwento ang nangyari at mag-add ng mga photo. Masusubaybayan mo ito sa Notifications."],
      id: ["Laporkan LSM ini kini membuka formulir laporan: pilih alasan, ceritakan yang terjadi, dan tambahkan foto. Kamu bisa memantaunya di Notifikasi."],
      vi: ["Báo cáo NGO này giờ mở biểu mẫu báo cáo: chọn lý do, kể điều đã xảy ra và thêm ảnh. Bạn có thể theo dõi trong Thông báo."],
    },
  },
  {
    id: 56,
    date: "2026-12-14",
    items: {
      en: ["Report this NGO now tells the Salapi team which NGO your feedback is about."],
      tl: ["Sinasabi na ng I-report ang NGO na ito sa Salapi team kung aling NGO ang tinutukoy ng feedback mo."],
      id: ["Laporkan LSM ini kini memberi tahu tim Salapi LSM mana yang dimaksud masukanmu."],
      vi: ["Báo cáo NGO này giờ cho nhóm Salapi biết phản hồi của bạn nói về NGO nào."],
    },
  },
  {
    id: 55,
    date: "2026-12-14",
    items: {
      en: ["Activity now names the cause on every gift, not only your newest eight; older rows no longer show just a cause number."],
      tl: ["Pinapangalanan na ng Activity ang cause sa bawat donasyon, hindi lang sa walong pinakabago; hindi na numero lang ng cause ang nasa mga lumang row."],
      id: ["Aktivitas kini menampilkan nama galang dana di setiap donasi, bukan hanya delapan terbaru; baris lama tidak lagi hanya berisi nomor galang dana."],
      vi: ["Hoạt động giờ ghi tên mục ở mọi khoản ủng hộ, không chỉ tám khoản mới nhất; các dòng cũ không còn chỉ hiện số của mục."],
    },
  },
  {
    id: 54,
    date: "2026-12-14",
    items: {
      en: ["You is more compact: your profile, giving and tabs fit on one screen. In Supported, one switch now shows all your causes on your profile or hides them all."],
      tl: ["Mas siksik na ang You: kasya sa isang screen ang profile mo, ang ibinigay mo at ang mga tab. Sa Sinuportahan, isang switch na lang para ipakita o itago sa profile mo ang lahat ng cause mo."],
      id: ["Tab Kamu kini lebih ringkas: profil, donasi, dan tab muat dalam satu layar. Di Didukung, satu tombol kini menampilkan semua galang dana di profilmu atau menyembunyikan semuanya."],
      vi: ["Mục Bạn gọn hơn: hồ sơ, phần ủng hộ và các thẻ vừa trong một màn hình. Trong Đã ủng hộ, một công tắc giờ hiện tất cả các mục trên hồ sơ hoặc ẩn tất cả."],
    },
  },
  {
    id: 53,
    date: "2026-12-14",
    items: {
      en: ["Continue with Google now opens Google on the first tap in Edge and other browsers that are not Chrome, instead of saying Google's account list closed."],
      tl: ["Binubuksan na ng Continue with Google ang Google sa unang tap sa Edge at iba pang browser na hindi Chrome, sa halip na sabihing nagsara ang listahan ng account ng Google."],
      id: ["Continue with Google kini langsung membuka Google pada ketukan pertama di Edge dan browser lain selain Chrome, bukan lagi menampilkan pesan daftar akun Google tertutup."],
      vi: ["Continue with Google giờ mở Google ngay lần chạm đầu tiên trên Edge và các trình duyệt khác không phải Chrome, thay vì báo danh sách tài khoản Google đã đóng."],
    },
  },
  {
    id: 52,
    date: "2026-12-14",
    items: {
      en: ["Send feedback now goes back to the screen you opened it from, such as Home, instead of always taking you to You."],
      tl: ["Bumabalik na ang Magpadala ng feedback sa screen kung saan mo ito binuksan, gaya ng Home, sa halip na laging sa You."],
      id: ["Kirim masukan kini kembali ke layar tempat kamu membukanya, misalnya Beranda, tidak lagi selalu ke Akun."],
      vi: ["Gửi phản hồi giờ quay về màn hình bạn đã mở nó, như Trang chủ, thay vì luôn đưa bạn đến Bạn."],
    },
  },
  {
    id: 51,
    date: "2026-12-14",
    items: {
      en: ["Your public profile now shows what you switch on in You: your giving totals and the causes you chose, without amounts per cause."],
      tl: ["Ipinapakita na ng public profile mo ang mga in-on mo sa You: ang kabuuang ibinigay mo at ang mga cause na pinili mo, walang halaga bawat cause."],
      id: ["Profil publikmu kini menampilkan yang kamu nyalakan di Kamu: total donasimu dan galang dana yang kamu pilih, tanpa nominal per galang dana."],
      vi: ["Hồ sơ công khai của bạn giờ hiện những gì bạn bật trong Bạn: tổng số đã ủng hộ và các mục bạn chọn, không có số tiền từng mục."],
    },
  },
  {
    id: 50,
    date: "2026-12-14",
    items: {
      en: ["Choose which causes you supported appear on your public profile: switch them on in You > Supported. Others see the cause and the month, never the amount. Public view now shows exactly what others see."],
      tl: ["Piliin kung aling mga cause na sinuportahan mo ang lalabas sa public profile mo: i-on sila sa You > Sinuportahan. Cause at buwan lang ang makikita ng iba, hindi ang halaga. Ipinapakita na ng Public view ang eksaktong nakikita ng iba."],
      id: ["Pilih galang dana yang kamu dukung untuk tampil di profil publikmu: nyalakan di Kamu > Didukung. Orang lain melihat galang dana dan bulannya, tidak pernah nominalnya. Public view kini menunjukkan persis apa yang dilihat orang lain."],
      vi: ["Chọn các mục bạn đã ủng hộ sẽ hiện trên hồ sơ công khai: bật chúng trong Bạn > Đã ủng hộ. Người khác thấy mục và tháng, không bao giờ thấy số tiền. Public view giờ hiện đúng những gì người khác thấy."],
    },
  },
  {
    id: 49,
    date: "2026-12-14",
    items: {
      en: ["You has three new tabs: News (updates, proofs and payouts from the causes you supported, with the exact time and the cause each one is about), Supported and Saved. Only you see them."],
      tl: ["May tatlong bagong tab ang You: Balita (mga update, patunay at payout mula sa mga cause na sinuportahan mo, may eksaktong oras at kung aling cause), Sinuportahan at Naka-save. Ikaw lang ang nakakakita."],
      id: ["Tab Kamu punya tiga tab baru: Kabar (kabar, bukti, dan pencairan dari galang dana yang kamu dukung, lengkap dengan waktu persis dan galang dananya), Didukung, dan Disimpan. Hanya kamu yang melihatnya."],
      vi: ["Mục Bạn có ba thẻ mới: Tin mới (cập nhật, bằng chứng và khoản rút từ các mục bạn đã ủng hộ, kèm giờ chính xác và mục liên quan), Đã ủng hộ và Đã lưu. Chỉ bạn thấy chúng."],
    },
  },
  {
    id: 48,
    date: "2026-12-14",
    items: {
      en: ["Organizers can add up to 4 photos to a cause update, and donors see the photos right in the update."],
      tl: ["Puwede nang magdagdag ang mga organizer ng hanggang 4 na photo sa update ng cause, at makikita ito ng mga donor mismo sa update."],
      id: ["Penggalang dana bisa menambahkan sampai 4 foto ke kabar galang dana, dan donatur langsung melihat fotonya di kabar itu."],
      vi: ["Người tổ chức có thể thêm tối đa 4 ảnh vào bản cập nhật của mục gây quỹ, và người ủng hộ thấy ảnh ngay trong bản cập nhật."],
    },
  },
  {
    id: 47,
    date: "2026-12-14",
    items: {
      en: ["You is now your profile: your photo, social links, followers and the causes you supported, plus Your giving with a switch to show it on your profile (off unless you turn it on). Settings moved to the menu at the top right."],
      tl: ["Profile mo na ang You: ang larawan mo, social links, followers at mga cause na tinulungan mo, kasama ang Iyong pagbibigay na may switch para ipakita ito sa profile mo (naka-off hangga't hindi mo ino-on). Nasa menu sa kanang itaas na ang mga setting."],
      id: ["Tab Kamu kini jadi profilmu: foto, tautan sosial, pengikut, dan galang dana yang kamu dukung, plus Donasimu dengan tombol untuk menampilkannya di profil (mati sampai kamu nyalakan). Pengaturan pindah ke menu di kanan atas."],
      vi: ["Mục Bạn giờ là hồ sơ của bạn: ảnh, liên kết mạng xã hội, người theo dõi và các mục bạn đã ủng hộ, cùng phần Bạn đã ủng hộ có công tắc để hiện trên hồ sơ (tắt cho đến khi bạn bật). Cài đặt đã chuyển vào menu ở góc trên bên phải."],
    },
  },
  {
    id: 46,
    date: "2026-12-14",
    items: {
      en: ["Home has a cleaner top: tap your photo at the top right to open your profile and settings in a panel from the side."],
      tl: ["Mas malinis na ang itaas ng Home: i-tap ang iyong larawan sa kanang itaas para buksan ang profile at mga setting mo sa isang panel mula sa gilid."],
      id: ["Bagian atas Home kini lebih rapi: ketuk fotomu di kanan atas untuk membuka profil dan pengaturan di panel dari samping."],
      vi: ["Phần trên của Home gọn gàng hơn: chạm vào ảnh của bạn ở góc trên bên phải để mở hồ sơ và cài đặt trong một bảng trượt từ bên cạnh."],
    },
  },
  {
    id: 45,
    date: "2026-12-14",
    items: {
      en: ["After your first donation, Donate opens on a new For you tab: causes picked from what you gave to and the organizers you follow, with a line saying why, plus some that few have helped yet. Tap Trending for the usual order."],
      tl: ["Pagkatapos ng una mong donasyon, bubukas ang Donate sa bagong Para sa'yo tab: mga cause na pinili mula sa mga dinonate-an mo at sa mga organizer na fina-follow mo, may linya kung bakit, at ilang kaunti pa lang ang tumulong. I-tap ang Patok para sa karaniwang pagkakasunod."],
      id: ["Setelah donasi pertamamu, Donasi terbuka di tab baru Untukmu: galang dana yang dipilih dari donasimu dan penggalang dana yang kamu ikuti, dengan baris alasannya, ditambah beberapa yang belum banyak dibantu. Ketuk Lagi ramai untuk urutan biasa."],
      vi: ["Sau lần ủng hộ đầu tiên, mục Quyên góp mở ở thẻ mới Dành cho bạn: các mục gây quỹ được chọn từ những gì bạn đã ủng hộ và những người tổ chức bạn theo dõi, kèm một dòng giải thích lý do, cùng vài mục chưa nhiều người giúp. Chạm Đang thịnh hành để xem thứ tự thường."],
    },
  },
  {
    id: 44,
    date: "2026-12-14",
    items: {
      en: ["Account details fits on one screen again: the social links sit two by two above Save, so nothing hides under the tab bar."],
      tl: ["Kasya na ulit sa isang screen ang Account details: dalawahan na ang mga social link sa itaas ng I-save, kaya walang natatakpan ng tab bar."],
      id: ["Detail akun kembali muat satu layar: tautan sosial tersusun dua-dua di atas Simpan, jadi tidak ada yang tertutup bar bawah."],
      vi: ["Thông tin tài khoản lại vừa một màn hình: các liên kết mạng xã hội xếp hai cột phía trên nút Lưu, nên không còn gì bị thanh điều hướng che."],
    },
  },
  {
    id: 43,
    date: "2026-12-14",
    items: {
      en: ["A tip's receipt now shows the whole tip you paid, with its 1% Disaster Vault and 1% Salapi parts, and opens the organizer's page instead of Send again."],
      tl: ["Ipinapakita na ng resibo ng tip ang buong tip na binayaran mo, kasama ang 1% para sa Disaster Vault at 1% para sa Salapi, at binubuksan nito ang page ng organizer sa halip na Magpadala ulit."],
      id: ["Struk tip kini menampilkan seluruh tip yang kamu bayar, termasuk bagian 1% Disaster Vault dan 1% Salapi, dan membuka halaman penggalang dana, bukan Kirim lagi."],
      vi: ["Biên lai tip giờ hiển thị toàn bộ số tiền tip bạn đã trả, gồm phần 1% cho Disaster Vault và 1% cho Salapi, và mở trang của người tổ chức thay vì Gửi lại."],
    },
  },
  {
    id: 42,
    date: "2026-12-14",
    items: {
      en: ["Organizers can add their Instagram, TikTok, Facebook and X in You, Account details, and the links show as buttons on their organizer page."],
      tl: ["Puwede nang ilagay ng mga organizer ang Instagram, TikTok, Facebook at X nila sa You, Account details, at lalabas ang mga link bilang mga button sa organizer page nila."],
      id: ["Penggalang dana kini bisa menambahkan Instagram, TikTok, Facebook, dan X di You, Detail akun, dan tautannya tampil sebagai tombol di halaman penggalang dana."],
      vi: ["Người tổ chức giờ có thể thêm Instagram, TikTok, Facebook và X trong You, Thông tin tài khoản, và các liên kết hiện thành nút trên trang người tổ chức."],
    },
  },
  {
    id: 41,
    date: "2026-12-14",
    items: {
      en: ["After a tip, Share makes a poster that thanks the organizer and asks your friends to tip them too, with a link to their profile."],
      tl: ["Pagkatapos mag-tip, gumagawa ang I-share ng poster na nagpapasalamat sa organizer at nag-aanyaya sa mga kaibigan mo na mag-tip din, may link sa profile nila."],
      id: ["Setelah memberi tip, Bagikan membuat poster yang berterima kasih kepada penggalang dana dan mengajak temanmu ikut memberi tip, dengan link ke profilnya."],
      vi: ["Sau khi tip, Chia sẻ tạo một poster cảm ơn người tổ chức và mời bạn bè cùng tip cho họ, kèm đường dẫn tới hồ sơ của họ."],
    },
  },
  {
    id: 40,
    date: "2026-12-14",
    items: {
      en: ["On a receipt in Activity, Share now sits on the left and Done in blue on the right, the same as every Thank you screen."],
      tl: ["Sa resibo sa Activity, nasa kaliwa na ang I-share at nasa kanan ang asul na Tapos na, gaya ng bawat Thank you screen."],
      id: ["Di struk Activity, tombol Bagikan kini di kiri dan Selesai berwarna biru di kanan, sama seperti setiap layar Terima kasih."],
      vi: ["Trên biên lai trong Hoạt động, nút Chia sẻ giờ nằm bên trái và nút Xong màu xanh nằm bên phải, giống mọi màn hình Cảm ơn."],
    },
  },
  {
    id: 39,
    date: "2026-12-13",
    items: {
      en: ["Trending on Home and Causes no longer disappears in a busy week.", "It counts donors whose account is at least a day old and who gave at least 1 USDC, and each donor's weight halves every two days instead of dropping off at once."],
      tl: ["Hindi na nawawala ang Patok sa Home at Mga fundraiser kapag maraming donasyon sa isang linggo.", "Binibilang nito ang mga donor na may account na hindi bababa sa isang araw at nagbigay ng hindi bababa sa 1 USDC, at nahahati sa kalahati ang bigat ng bawat donor tuwing dalawang araw sa halip na biglang mawala."],
      id: ["Lagi ramai di Home dan Galang dana tidak lagi hilang saat minggu sedang ramai.", "Kini yang dihitung adalah donatur yang akunnya berumur minimal sehari dan memberi minimal 1 USDC, dan bobot setiap donatur berkurang separuh setiap dua hari, tidak lagi hilang sekaligus."],
      vi: ["Mục Đang thịnh hành trên Home và Các mục đích không còn biến mất vào những tuần đông người ủng hộ.", "Mục này tính những người ủng hộ có tài khoản ít nhất một ngày tuổi và đã góp ít nhất 1 USDC, và trọng số của mỗi người giảm một nửa sau mỗi hai ngày thay vì mất hẳn cùng lúc."],
    },
  },
  {
    id: 38,
    date: "2026-12-13",
    items: {
      en: ["A tip’s Review now looks like a donation’s: what you pay, what the organizer receives and the Disaster Vault’s and Salapi’s 1% each, all on one screen with nothing to scroll.", "The green check on every success screen now plays again and again.", "On a Thank you card without a photo, your profile photo no longer covers the Salapi name."],
      tl: ["Kamukha na ng Review ng donation ang Review ng tip: ang babayaran mo, ang matatanggap ng organizer at ang tig-1% ng Disaster Vault at ng Salapi, lahat sa iisang screen na walang kailangang i-scroll.", "Paulit-ulit nang gumagalaw ang berdeng check sa bawat screen ng tagumpay.", "Sa Thank you card na walang larawan, hindi na natatakpan ng profile photo mo ang pangalang Salapi."],
      id: ["Halaman Cek tip kini sama seperti cek donasi: yang kamu bayar, yang diterima penggalang dana, serta 1% untuk Disaster Vault dan 1% untuk Salapi, semua di satu layar tanpa perlu di-scroll.", "Tanda centang hijau di setiap layar berhasil kini beranimasi berulang-ulang.", "Di kartu Terima kasih tanpa foto, foto profilmu tidak lagi menutupi nama Salapi."],
      vi: ["Màn Xem lại tip giờ giống màn xem lại quyên góp: số bạn trả, số người tổ chức nhận và 1% cho Disaster Vault cùng 1% cho Salapi, tất cả trên một màn hình, không cần cuộn.", "Dấu tích xanh trên mọi màn hình thành công giờ lặp lại liên tục.", "Trên thẻ Cảm ơn không có ảnh, ảnh hồ sơ của bạn không còn che chữ Salapi."],
    },
  },
  {
    id: 37,
    date: "2026-12-13",
    items: {
      en: ["An organizer profile no longer moves while it loads: the place, Total raised and the figures appear in the spots they already hold."],
      tl: ["Hindi na gumagalaw ang profile ng organizer habang naglo-load: lumalabas ang lugar, ang Kabuuang nalikom at ang mga numero sa mga puwestong nakalaan na para sa kanila."],
      id: ["Profil penggalang dana tidak lagi bergeser saat dimuat: lokasi, Total terkumpul, dan angka-angkanya muncul di tempat yang sudah disiapkan."],
      vi: ["Hồ sơ người tổ chức không còn xê dịch khi đang tải: địa điểm, Tổng đã quyên góp và các con số hiện ra đúng chỗ đã được giữ sẵn."],
    },
  },
  {
    id: 36,
    date: "2026-12-13",
    items: {
      en: ["A USDC tip now gives 1% to the Disaster Vault and 1% to Salapi in the same transaction, and the organizer receives 98%. The tip screen, the Thank you and the receipt show each part.", "The Disaster Vault lists the 1% it receives from tips, and counts it in the month's total."],
      tl: ["Ang isang USDC tip ay nagbibigay na ngayon ng 1% sa Disaster Vault at 1% sa Salapi sa iisang transaksyon, at 98% ang natatanggap ng organizer. Makikita ang bawat bahagi sa tip screen, sa Thank you at sa resibo.", "Nakalista na sa Disaster Vault ang 1% na natatanggap nito mula sa mga tip, at kasama na ito sa kabuuan ng buwan."],
      id: ["Tip USDC kini memberi 1% ke Disaster Vault dan 1% ke Salapi dalam transaksi yang sama, dan penggalang dana menerima 98%. Layar tip, Terima kasih, dan struk menampilkan setiap bagiannya.", "Disaster Vault kini mencantumkan 1% yang diterimanya dari tip, dan menghitungnya dalam total bulan itu."],
      vi: ["Một lượt tip USDC giờ trao 1% cho Disaster Vault và 1% cho Salapi trong cùng một giao dịch, và người tổ chức nhận 98%. Màn hình tip, màn hình Cảm ơn và biên lai hiển thị từng phần.", "Disaster Vault giờ liệt kê 1% nhận được từ các lượt tip, và tính vào tổng của tháng."],
    },
  },
  {
    id: 35,
    date: "2026-12-13",
    items: {
      en: ["Amounts on Home, Causes and organizer profiles update by themselves as soon as a donation or tip is confirmed, and roll to the new figure.", "Organizer profiles open in one smooth step: the Tip button no longer appears late, and switching tabs keeps your place.", "Opening the app shows your own greeting right away, and the live donations strip no longer pushes the causes down."],
      tl: ["Kusang nag-a-update ang mga halaga sa Home, Causes at profile ng organizer sa sandaling makumpirma ang isang donasyon o tip, at umiikot papunta sa bagong numero.", "Bumubukas na nang tuloy-tuloy ang profile ng organizer: hindi na nahuhuli ang Tip button, at hindi ka na naililipat sa itaas kapag nagpalit ng tab.", "Pagbukas ng app, agad na makikita ang sarili mong bati, at hindi na itinutulak pababa ng live donations strip ang mga cause."],
      id: ["Angka di Beranda, Causes, dan profil penggalang dana kini berubah sendiri begitu donasi atau tip terkonfirmasi, dan bergulir ke angka barunya.", "Profil penggalang dana kini terbuka mulus sekaligus: tombol Tip tidak lagi muncul belakangan, dan pindah tab tidak lagi melompat ke atas.", "Saat membuka aplikasi, sapaanmu langsung tampil, dan strip donasi live tidak lagi mendorong daftar cause ke bawah."],
      vi: ["Số tiền trên Trang chủ, Causes và hồ sơ người tổ chức tự cập nhật ngay khi một khoản quyên góp hoặc tip được xác nhận, và lăn tới con số mới.", "Hồ sơ người tổ chức giờ mở ra mượt mà trong một bước: nút Tip không còn hiện muộn, và chuyển tab vẫn giữ nguyên vị trí của bạn.", "Khi mở ứng dụng, lời chào của bạn hiện ngay, và dải quyên góp trực tiếp không còn đẩy các cause xuống dưới."],
    },
  },
  {
    id: 34,
    date: "2026-12-13",
    items: {
      en: ["Organizer profiles have new tabs and an Activity tab: the tips an organizer received, and what they did, like updates, proofs and withdrawals.", "Tap Rating on an organizer profile to jump to the reviews.", "Tips you send or receive show as gold cards in Activity, and after a tip you see a thank-you screen like the one after a donation."],
      tl: ["May bagong tabs at Activity tab na ang profile ng organizer: ang mga tip na natanggap ng organizer, at ang ginawa nila, gaya ng updates, proof at pag-withdraw.", "I-tap ang Rating sa profile ng organizer para mapunta sa mga review.", "Gold card na sa Activity ang mga tip na ipinadala o natanggap mo, at pagkatapos mag-tip, may thank-you screen na gaya ng pagkatapos mag-donate."],
      id: ["Profil penggalang dana kini punya tab baru dan tab Aktivitas: tip yang diterima penggalang dana, serta apa yang mereka lakukan, seperti kabar, bukti, dan pencairan.", "Ketuk Rating di profil penggalang dana untuk langsung ke ulasan.", "Tip yang kamu kirim atau terima kini tampil sebagai kartu emas di Aktivitas, dan setelah memberi tip kamu melihat layar terima kasih seperti setelah berdonasi."],
      vi: ["Hồ sơ người tổ chức giờ có các tab mới và tab Hoạt động: các lượt tip người tổ chức nhận được, và những gì họ đã làm, như cập nhật, bằng chứng và rút tiền.", "Chạm vào Đánh giá trên hồ sơ người tổ chức để đến phần đánh giá.", "Tip bạn gửi hoặc nhận giờ hiện thành thẻ vàng trong Hoạt động, và sau khi tip bạn thấy màn hình cảm ơn giống như sau khi quyên góp."],
    },
  },
  {
    id: 33,
    date: "2026-12-13",
    items: {
      en: ["Each disaster in the Disaster Vault news now has a Donate straight to this disaster link that opens that disaster's page."],
      tl: ["Bawat sakuna sa balita ng Disaster Vault ay may Direktang mag-donate dito na ngayon, na nagbubukas ng page ng sakunang iyon."],
      id: ["Setiap bencana di berita Disaster Vault kini punya tautan Donasi langsung ke bencana ini yang membuka halaman bencana tersebut."],
      vi: ["Mỗi thiên tai trong tin tức của Disaster Vault giờ có liên kết Góp thẳng cho thiên tai này, mở trang của thiên tai đó."],
    },
  },
  {
    id: 32,
    date: "2026-12-13",
    items: {
      en: ["The Disaster Vault now opens still: nothing shifts or resizes while the balance and news load.", "Under Progress, disasters whose share has not gone out yet are listed under Not sent yet, and Money sent shows only money that was actually sent."],
      tl: ["Hindi na gumagalaw ang Disaster Vault pagbukas: walang lumilipat o nagbabago ng laki habang naglo-load ang balanse at balita.", "Sa Progress, ang mga sakunang hindi pa naipapadala ang bahagi ay nasa Hindi pa naipapadala, at ang Naipadalang pera ay nagpapakita lang ng perang talagang naipadala."],
      id: ["Disaster Vault kini terbuka dengan tenang: tidak ada yang bergeser atau berubah ukuran saat saldo dan berita dimuat.", "Di Progress, bencana yang bagiannya belum dikirim kini ada di Belum dikirim, dan Dana terkirim hanya menampilkan dana yang benar-benar sudah dikirim."],
      vi: ["Disaster Vault giờ mở ra đứng yên: không gì xê dịch hay đổi kích thước khi số dư và tin tức đang tải.", "Trong Progress, các thiên tai chưa được gửi phần của mình nằm ở mục Chưa gửi, còn Tiền đã gửi chỉ hiện số tiền đã thực sự được gửi."],
    },
  },
  {
    id: 31,
    date: "2026-12-13",
    items: {
      en: ["The picture you share after giving to the Disaster Vault now explains the vault in three points: where its money comes from, how it helps after a disaster, and how anyone can give."],
      tl: ["Ang larawang ibinabahagi mo pagkatapos magbigay sa Disaster Vault ay nagpapaliwanag na ngayon ng vault sa tatlong punto: saan galing ang pera nito, paano ito tumutulong pagkatapos ng sakuna, at paano makakapagbigay ang kahit sino."],
      id: ["Gambar yang kamu bagikan setelah memberi ke Disaster Vault kini menjelaskan vault dalam tiga poin: dari mana uangnya, bagaimana vault membantu setelah bencana, dan bagaimana siapa pun bisa ikut memberi."],
      vi: ["Ảnh bạn chia sẻ sau khi góp vào Disaster Vault giờ giải thích quỹ qua ba điểm: tiền đến từ đâu, quỹ giúp thế nào sau thiên tai, và ai cũng có thể góp ra sao."],
    },
  },
  {
    id: 30,
    date: "2026-12-13",
    items: {
      en: ["Opening the Disaster Vault from Home is smoother: the page keeps its shape while it loads, and the piggy bank, balance and news fade in."],
      tl: ["Mas maayos na ang pagbukas ng Disaster Vault mula sa Home: hindi nagbabago ang hugis ng page habang naglo-load, at dahan-dahang lumilitaw ang alkansya, balanse at balita."],
      id: ["Membuka Disaster Vault dari Home kini lebih mulus: bentuk halamannya tetap saat dimuat, lalu celengan, saldo, dan berita muncul perlahan."],
      vi: ["Mở Disaster Vault từ Home giờ mượt hơn: trang giữ nguyên bố cục khi đang tải, rồi heo đất, số dư và tin tức hiện dần lên."],
    },
  },
  {
    id: 29,
    date: "2026-12-13",
    items: {
      en: ["After you give to the Disaster Vault, the thank-you screen shows the vault balance on moving waves and updates it live, with what the vault does."],
      tl: ["Pagkatapos mong magbigay sa Disaster Vault, ipinapakita ng thank-you screen ang balanse ng vault sa gumagalaw na alon at live itong nag-a-update, kasama kung ano ang ginagawa ng vault."],
      id: ["Setelah kamu memberi ke Disaster Vault, layar terima kasih kini menampilkan saldo vault di atas ombak yang bergerak dan ikut berubah langsung, beserta fungsi vault."],
      vi: ["Sau khi bạn góp vào Disaster Vault, màn hình cảm ơn giờ hiện số dư quỹ trên nền sóng chuyển động và cập nhật trực tiếp, kèm phần quỹ làm gì."],
    },
  },
  {
    id: 28,
    date: "2026-12-13",
    items: {
      en: ["The Disaster Vault balance and this month's total now update live when money comes in, and its tabs switch at once."],
      tl: ["Live nang nag-a-update ang balanse ng Disaster Vault at ang total ngayong buwan kapag may pumasok na pera, at agad lumilipat ang mga tab nito."],
      id: ["Saldo Disaster Vault dan total bulan ini kini berubah langsung saat ada uang masuk, dan tab-nya berpindah seketika."],
      vi: ["Số dư Disaster Vault và tổng tháng này giờ cập nhật trực tiếp khi có tiền vào, và các tab chuyển ngay lập tức."],
    },
  },
  {
    id: 27,
    date: "2026-12-13",
    items: {
      en: ["Creating a cause will need an identity check in step 2 once checks open. Until then you can continue as before."],
      tl: ["Kakailanganin ang ID verification sa step 2 para gumawa ng cause kapag bukas na ito. Hanggang doon, puwede kang tumuloy gaya ng dati."],
      id: ["Membuat cause akan butuh verifikasi identitas di langkah 2 begitu verifikasi dibuka. Sampai saat itu kamu tetap bisa lanjut seperti biasa."],
      vi: ["Tạo cause sẽ cần xác minh danh tính ở bước 2 khi tính năng này mở. Trước đó bạn vẫn tiếp tục như bình thường."],
    },
  },
  {
    id: 26,
    date: "2026-12-13",
    items: {
      en: ["When you create a cause, every fee line in step 4 now has an i button that explains it, as on Donate's review."],
      tl: ["Kapag gumagawa ka ng cause, may i button na ang bawat linya ng fee sa step 4 na nagpapaliwanag nito, gaya ng review sa Donate."],
      id: ["Saat membuat cause, setiap baris biaya di langkah 4 kini punya tombol i yang menjelaskannya, sama seperti review sebelum donasi."],
      vi: ["Khi tạo cause, mỗi dòng phí ở bước 4 giờ có nút i giải thích dòng đó, giống như phần xem lại trước khi quyên góp."],
    },
  },
  {
    id: 25,
    date: "2026-12-13",
    items: {
      en: ["An aid group's page now shows a real map of its office, with a pin on it; tap it to open Google Maps."],
      tl: ["Makikita na sa page ng aid group ang totoong mapa ng opisina nito, may pin; i-tap ito para buksan ang Google Maps."],
      id: ["Halaman lembaga bantuan kini menampilkan peta asli kantornya beserta pinnya; ketuk untuk membuka Google Maps."],
      vi: ["Trang nhóm cứu trợ giờ hiện bản đồ thật của văn phòng nhóm, có ghim vị trí; chạm để mở Google Maps."],
    },
  },
  {
    id: 24,
    date: "2026-12-13",
    items: {
      en: ["An aid group's page in the Disaster Vault now fits on one screen with no scrolling, and its address opens Google Maps."],
      tl: ["Kasya na sa isang screen ang page ng aid group sa Disaster Vault nang walang pag-scroll, at bumubukas sa Google Maps ang address nito."],
      id: ["Halaman lembaga bantuan di Disaster Vault kini muat satu layar tanpa digulir, dan alamatnya membuka Google Maps."],
      vi: ["Trang nhóm cứu trợ trong Disaster Vault giờ vừa một màn hình, không cần cuộn, và địa chỉ của nhóm mở Google Maps."],
    },
  },
  {
    id: 23,
    date: "2026-12-13",
    items: {
      en: [
        "When you create a cause, the goal amount now starts empty, so you can type it straight away.",
        "Its fee preview now shows the Disaster Vault 1% and the platform fee 1% on their own rows, as Donate's review does.",
      ],
      tl: [
        "Kapag gumagawa ka ng cause, blangko na ang goal amount sa simula, kaya puwede mo na itong i-type agad.",
        "Ipinapakita na ng preview ng fee ang Disaster Vault 1% at ang platform fee 1% sa magkahiwalay na row, gaya ng review sa Donate.",
      ],
      id: [
        "Saat membuat cause, kolom target kini kosong sejak awal, jadi kamu bisa langsung mengetik nominalnya.",
        "Rincian biayanya kini menampilkan Disaster Vault 1% dan biaya platform 1% di baris masing-masing, sama seperti review sebelum donasi.",
      ],
      vi: [
        "Khi tạo cause, ô mục tiêu giờ để trống từ đầu, nên bạn có thể nhập số tiền ngay.",
        "Phần xem trước phí giờ hiện Disaster Vault 1% và phí nền tảng 1% trên từng dòng riêng, giống màn hình xem lại khi quyên góp.",
      ],
    },
  },
  {
    id: 22,
    date: "2026-12-13",
    items: {
      en: [
        "The Disaster Vault now shows two disasters as an illustration on Testnet: the West Kalimantan haze and the 2004 Aceh tsunami, each with a video banner, 8 photos, real news and two real aid groups. Swipe between them on the Disasters tab.",
        "Disaster cards and cause pages now show the organizer's photo, and each aid group has its own page with its website and a Google Maps link.",
      ],
      tl: [
        "Ipinapakita na ng Disaster Vault ang dalawang sakuna bilang ilustrasyon sa Testnet: ang usok sa West Kalimantan at ang tsunami sa Aceh noong 2004, bawat isa may video banner, 8 larawan, totoong balita at dalawang totoong aid group. I-swipe para lumipat sa Disasters tab.",
        "Makikita na ang larawan ng organizer sa mga disaster card at cause page, at may sariling page ang bawat aid group kasama ang website nito at link sa Google Maps.",
      ],
      id: [
        "Disaster Vault kini menampilkan dua bencana sebagai ilustrasi di Testnet: kabut asap Kalimantan Barat dan tsunami Aceh 2004, masing-masing dengan banner video, 8 foto, berita nyata, dan dua lembaga bantuan nyata. Geser untuk berpindah di tab Disasters.",
        "Kartu bencana dan halaman cause kini menampilkan foto organizer, dan setiap lembaga bantuan punya halaman sendiri berisi situs web dan tautan Google Maps.",
      ],
      vi: [
        "Disaster Vault giờ hiển thị hai thảm họa làm minh họa trên Testnet: khói mù ở Tây Kalimantan và sóng thần Aceh năm 2004, mỗi thảm họa có banner video, 8 ảnh, tin tức thật và hai nhóm cứu trợ thật. Vuốt để chuyển giữa chúng trong tab Disasters.",
        "Thẻ thiên tai và trang cause giờ hiện ảnh người tổ chức, và mỗi nhóm cứu trợ có trang riêng với trang web và liên kết Google Maps.",
      ],
    },
  },
  {
    id: 21,
    date: "2026-12-13",
    items: {
      en: [
        "The Disaster Vault's Vault, Disasters and Progress tabs now fit on one screen on shorter phones and on a computer too.",
        "In Vault Activity, each cause donation's 1% now shows the donor's photo on that cause's banner, and each month's history is easier to read.",
      ],
      tl: [
        "Kasya na sa isang screen ang Vault, Disasters at Progress ng Disaster Vault kahit sa mas maiikling phone at sa computer.",
        "Sa Activity ng Vault, ang 1% ng bawat donasyon sa cause ay may larawan na ng nag-donate sa banner ng cause na iyon, at mas madaling basahin ang kasaysayan ng bawat buwan.",
      ],
      id: [
        "Tab Vault, Disasters, dan Progress di Disaster Vault kini muat satu layar, juga di ponsel yang lebih pendek dan di komputer.",
        "Di Activity Vault, 1% dari tiap donasi cause kini menampilkan foto donatur di atas banner cause tersebut, dan riwayat tiap bulan lebih mudah dibaca.",
      ],
      vi: [
        "Các tab Vault, Disasters và Progress của Disaster Vault giờ vừa một màn hình, cả trên điện thoại thấp hơn và trên máy tính.",
        "Trong Activity của Vault, 1% của mỗi khoản quyên góp cho cause giờ hiện ảnh người quyên góp trên banner của cause đó, và lịch sử từng tháng dễ đọc hơn.",
      ],
    },
  },
  {
    id: 20,
    date: "2026-12-13",
    items: {
      en: [
        "Disaster Vault Activity now shows how much came in this month. The total starts again on the 1st, and you can tap it to see every past month.",
        "When someone donates to a cause, its 1% shows right away as on the way to the Vault, until the cause pays it out.",
      ],
      tl: [
        "Ipinapakita na ng Aktibidad ng Disaster Vault kung magkano ang pumasok ngayong buwan. Nagsisimula ulit ang kabuuan tuwing ika-1, at puwede mo itong i-tap para makita ang bawat nakaraang buwan.",
        "Kapag may nag-donate sa isang cause, agad na lumalabas ang 1% nito na papunta sa Vault, hanggang ibayad ito ng cause.",
      ],
      id: [
        "Aktivitas Disaster Vault sekarang menampilkan total yang terkumpul bulan ini. Totalnya mulai lagi setiap tanggal 1, dan bisa diketuk untuk melihat setiap bulan sebelumnya.",
        "Saat seseorang berdonasi ke cause, 1% darinya langsung tampil sebagai menuju Vault, sampai cause itu mencairkannya.",
      ],
      vi: [
        "Hoạt động của Disaster Vault giờ cho thấy số tiền đã vào trong tháng này. Tổng số bắt đầu lại vào ngày 1, và bạn có thể chạm vào để xem từng tháng trước.",
        "Khi ai đó quyên góp cho một cause, 1% của khoản đó hiện ngay là đang về Vault, cho đến khi cause chi trả.",
      ],
    },
  },
  {
    id: 19,
    date: "2026-12-13",
    items: {
      en: [
        "The Disaster Vault's Vault and Progress tabs now fit on one screen. The piggy bank sits on the whole card, disaster cards show their donors, and Progress keeps the money sent and aid group updates together.",
        "Activity now shows when each gift came in.",
      ],
      tl: [
        "Kasya na sa isang screen ang mga tab na Vault at Progreso ng Disaster Vault. Nasa buong card na ang alkansya, ipinapakita ng mga card ng sakuna ang mga donor nila, at magkasama na sa Progreso ang perang naipadala at ang mga update mula sa aid group.",
        "Ipinapakita na ng Aktibidad kung kailan dumating ang bawat regalo.",
      ],
      id: [
        "Tab Vault dan Progres di Disaster Vault sekarang muat dalam satu layar. Celengan tampil di seluruh kartu, kartu bencana menampilkan jumlah donaturnya, dan Progres menyatukan dana yang sudah dikirim dengan kabar dari kelompok bantuan.",
        "Aktivitas sekarang menampilkan kapan setiap donasi masuk.",
      ],
      vi: [
        "Thẻ Quỹ và Tiến độ của Disaster Vault giờ vừa trong một màn hình. Heo đất nằm trên cả thẻ, thẻ thiên tai cho thấy số người quyên góp, còn Tiến độ gom số tiền đã gửi và cập nhật từ các nhóm cứu trợ vào một chỗ.",
        "Hoạt động giờ cho thấy thời điểm từng khoản quà được gửi đến.",
      ],
    },
  },
  {
    id: 18,
    date: "2026-12-13",
    items: {
      en: [
        "Faster Disaster Vault contributions: your receipt shows as soon as the network confirms your contribution, and it appears in the vault's Activity right away.",
      ],
      tl: [
        "Mas mabilis na ambag sa Disaster Vault: lalabas agad ang resibo mo pagkakumpirma ng network sa ambag mo, at makikita agad ito sa Aktibidad ng vault.",
      ],
      id: [
        "Kontribusi ke Disaster Vault lebih cepat: bukti kontribusi langsung muncul begitu jaringan mengonfirmasinya, dan kontribusimu langsung tampil di Aktivitas Vault.",
      ],
      vi: [
        "Đóng góp vào Disaster Vault nhanh hơn: biên nhận hiện ra ngay khi mạng xác nhận khoản đóng góp, và khoản đó xuất hiện ngay trong Hoạt động của quỹ.",
      ],
    },
  },
  {
    id: 17,
    date: "2026-12-12",
    items: {
      en: [
        "The Disaster Vault has four tabs now. Vault shows the shared pool and how it pays out, Disasters lists every disaster cause that is running, Progress shows the money sent so far and updates from aid groups, and Activity lists the contributions.",
        "Disaster cards in the vault show what has been raised and when the cause closes.",
      ],
      tl: [
        "May apat na tab na ang Disaster Vault. Nasa Vault ang pinagsamang pondo at kung paano ito ipinamimigay, nasa Mga sakuna ang bawat disaster cause na tumatakbo, nasa Progreso ang perang naipadala na at ang mga update mula sa aid group, at nasa Aktibidad ang mga ambag.",
        "Ipinapakita ng mga card ng sakuna sa vault ang nalikom na at kung kailan magsasara ang cause.",
      ],
      id: [
        "Disaster Vault sekarang punya empat tab. Vault berisi saldo bersama dan cara uangnya disalurkan, Bencana berisi semua cause bencana yang sedang berjalan, Progres berisi dana yang sudah dikirim dan kabar dari kelompok bantuan, dan Aktivitas berisi kontribusi.",
        "Kartu bencana di Vault menampilkan jumlah yang sudah terkumpul dan kapan cause-nya ditutup.",
      ],
      vi: [
        "Disaster Vault giờ có bốn thẻ. Quỹ cho thấy quỹ chung và cách quỹ chi trả, Thiên tai liệt kê mọi chiến dịch thiên tai đang diễn ra, Tiến độ cho thấy số tiền đã gửi và cập nhật từ các nhóm cứu trợ, còn Hoạt động liệt kê các khoản đóng góp.",
        "Thẻ thiên tai trong quỹ cho thấy số tiền đã quyên được và thời điểm chiến dịch đóng.",
      ],
    },
  },
  {
    id: 16,
    date: "2026-12-12",
    items: {
      en: [
        "New: you can delete your account from You, under Delete account. Any Testnet USDC left in your wallet goes back to Salapi first. The Privacy page now says what Salapi keeps, what it deletes and how to reach us at hallo@salapi.app.",
      ],
      tl: [
        "Bago: puwede mo nang i-delete ang account mo sa Ikaw, sa I-delete ang account. Ibabalik muna sa Salapi ang natitirang Testnet USDC sa wallet mo. Sinasabi na ngayon ng Privacy page kung ano ang itinatago at binubura ng Salapi, at paano kami makokontak sa hallo@salapi.app.",
      ],
      id: [
        "Baru: kamu bisa menghapus akun dari Akun, lewat Hapus akun. Sisa USDC Testnet di wallet-mu dikembalikan ke Salapi lebih dulu. Halaman Privasi kini menjelaskan apa yang disimpan dan dihapus Salapi, serta cara menghubungi kami di hallo@salapi.app.",
      ],
      vi: [
        "Mới: bạn có thể xóa tài khoản ở mục Bạn, phần Xóa tài khoản. Số USDC Testnet còn trong ví được trả về Salapi trước. Trang Quyền riêng tư giờ nêu rõ Salapi giữ gì, xóa gì và cách liên hệ qua hallo@salapi.app.",
      ],
    },
  },
  {
    id: 15,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: the Disaster Vault listed its test payouts as partner payouts. They now read as test payouts to test wallets, and the vault says plainly that no aid group has been paid yet.",
      ],
      tl: [
        "Naayos: ipinakita ng Disaster Vault ang mga test payout nito na parang payout sa mga partner. Test payout sa mga test wallet na ang nakasulat ngayon, at malinaw na sinasabi ng vault na wala pang aid group na nabayaran.",
      ],
      id: [
        "Diperbaiki: Disaster Vault menampilkan pencairan tesnya seolah pencairan ke mitra. Sekarang tertulis sebagai pencairan tes ke wallet tes, dan Vault menyebut jelas bahwa belum ada kelompok bantuan yang dibayar.",
      ],
      vi: [
        "Đã sửa: Disaster Vault từng ghi các khoản chi thử như khoản chi cho đối tác. Giờ chúng được ghi là khoản chi thử đến ví thử, và quỹ nói rõ chưa có nhóm cứu trợ nào được chi trả.",
      ],
    },
  },
  {
    id: 14,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: on a slow connection, a receipt you tapped in Activity could wait behind the list's photos. It opens as soon as it is ready now.",
      ],
      tl: [
        "Naayos: sa mabagal na koneksyon, puwedeng maghintay ang receipt na pinindot mo sa Aktibidad sa likod ng mga larawan ng listahan. Bubukas na ito sa sandaling handa.",
      ],
      id: [
        "Diperbaiki: di koneksi lambat, bukti transaksi yang kamu ketuk di Aktivitas bisa tertahan di belakang foto-foto daftar. Sekarang langsung terbuka begitu siap.",
      ],
      vi: [
        "Đã sửa: khi mạng chậm, biên lai bạn chạm trong Hoạt động có thể phải chờ sau ảnh của danh sách. Giờ biên lai mở ra ngay khi sẵn sàng.",
      ],
    },
  },
  {
    id: 13,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: in Dark, the Back button on the donation screens stayed a bright white circle. It now matches the dark look like every other Back button.",
      ],
      tl: [
        "Naayos: sa Dark, nanatiling maliwanag na puting bilog ang button na Bumalik sa mga screen ng donasyon. Madilim na ito ngayon, gaya ng lahat ng ibang button na Bumalik.",
      ],
      id: [
        "Diperbaiki: di tema Gelap, tombol Kembali di layar donasi masih berupa lingkaran putih terang. Sekarang tampilannya gelap, sama seperti tombol Kembali lainnya.",
      ],
      vi: [
        "Đã sửa: ở chế độ Tối, nút Quay lại trên các màn hình quyên góp vẫn là một vòng tròn trắng sáng. Giờ nút đã hợp với giao diện tối như mọi nút Quay lại khác.",
      ],
    },
  },
  {
    id: 12,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: on a slow connection, a tab you tapped could light up while the old screen stayed. The new screen now comes as soon as it is ready, and tapping the tab again opens it fresh.",
      ],
      tl: [
        "Naayos: sa mabagal na koneksyon, puwedeng umilaw ang tab na pinindot mo habang nananatili ang lumang screen. Lalabas na ang bagong screen sa sandaling handa ito, at bubuksan ito nang bago kapag pinindot mo ulit ang tab.",
      ],
      id: [
        "Diperbaiki: di koneksi lambat, tab yang kamu ketuk bisa menyala sementara layar lama tetap tampil. Sekarang layar baru muncul begitu siap, dan mengetuk tab itu lagi membukanya dari awal.",
      ],
      vi: [
        "Đã sửa: khi mạng chậm, thẻ bạn vừa chạm có thể sáng lên trong khi màn hình cũ vẫn còn. Giờ màn hình mới hiện ra ngay khi sẵn sàng, và chạm vào thẻ lần nữa sẽ mở lại từ đầu.",
      ],
    },
  },
  {
    id: 11,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: on the donation review, the cause's name under the title sat right on top of the amount. There's clear room between them again, and the review still fits your screen.",
      ],
      tl: [
        "Naayos: sa review ng donasyon, nakadikit sa halaga ang pangalan ng cause sa ilalim ng title. May malinaw na pagitan na ulit ang dalawa, at kasya pa rin sa screen mo ang review.",
      ],
      id: [
        "Diperbaiki: di layar cek donasi, nama cause di bawah judul menempel ke nominal. Sekarang ada jarak yang jelas lagi di antaranya, dan layar cek tetap pas di layarmu.",
      ],
      vi: [
        "Đã sửa: ở màn hình xem lại quyên góp, tên mục gây quỹ dưới tiêu đề nằm sát ngay số tiền. Giờ giữa chúng đã có khoảng cách rõ ràng, và màn hình vẫn vừa khít điện thoại của bạn.",
      ],
    },
  },
  {
    id: 10,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: Receive and the donation review could still scroll a little in the phone on salapi.app's home page. They fit one screen there too, and Receive does on a computer.",
      ],
      tl: [
        "Naayos: puwede pang bahagyang mag-scroll ang Receive at ang review ng donasyon sa phone sa home page ng salapi.app. Kasya na ang mga ito sa isang screen doon, at ang Receive sa computer din.",
      ],
      id: [
        "Diperbaiki: Terima dan tinjauan donasi masih bisa digeser sedikit di ponsel pada halaman depan salapi.app. Sekarang pas satu layar di sana juga, dan Terima juga pas di komputer.",
      ],
      vi: [
        "Đã sửa: trang Nhận và trang xem lại khoản quyên góp vẫn có thể cuộn nhẹ trong khung điện thoại ở trang chủ salapi.app. Giờ chúng vừa một màn hình ở đó, và trang Nhận cũng vừa trên máy tính.",
      ],
    },
  },
  {
    id: 9,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: on some phones the donation review and the thank-you screen scrolled a little. Both now fit your phone without scrolling.",
      ],
      tl: [
        "Naayos: sa ilang phone, medyo nag-i-scroll ang review ng donation at ang screen ng pasasalamat. Kasya na ang dalawa sa phone mo nang hindi nag-i-scroll.",
      ],
      id: [
        "Diperbaiki: di beberapa ponsel, layar cek donasi dan layar terima kasih masih bisa di-scroll sedikit. Kini keduanya pas di ponselmu tanpa perlu scroll.",
      ],
      vi: [
        "Đã sửa: trên một số điện thoại, màn hình xem lại quyên góp và màn hình cảm ơn bị cuộn một chút. Giờ cả hai vừa khít điện thoại của bạn, không cần cuộn.",
      ],
    },
  },
  {
    id: 8,
    date: "2026-12-12",
    items: {
      en: [
        "New Receive: one blue card shows your USDC wallet address on Stellar in full, with its QR, a copy button and an optional memo, plus three steps for sending from another wallet. The page no longer scrolls a little on some phones.",
      ],
      tl: [
        "Bagong Receive: isang asul na card ang nagpapakita ng buong USDC wallet address mo sa Stellar, kasama ang QR, copy button at optional na memo, at tatlong hakbang para mag-send mula sa ibang wallet. Hindi na bahagyang nag-i-scroll ang page sa ilang phone.",
      ],
      id: [
        "Terima versi baru: satu kartu biru menampilkan alamat wallet USDC kamu di Stellar secara lengkap, dengan QR, tombol salin, dan memo opsional, plus tiga langkah kirim dari wallet lain. Halamannya tidak lagi bisa digeser sedikit di beberapa ponsel.",
      ],
      vi: [
        "Nhận tiền kiểu mới: một thẻ xanh hiện đầy đủ địa chỉ ví USDC của bạn trên Stellar, kèm mã QR, nút sao chép và memo tùy chọn, cùng ba bước gửi từ ví khác. Trang không còn bị cuộn nhẹ trên một số điện thoại.",
      ],
    },
  },
  {
    id: 7,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: a receipt opened from a link or after a reload could show the wrong time for a moment. It shows your own time right away now.",
      ],
      tl: [
        "Naayos: ang receipt na binuksan mula sa link o pagkatapos mag-reload ay puwedeng magpakita ng maling oras sandali. Oras mo na agad ang ipinapakita nito ngayon.",
      ],
      id: [
        "Diperbaiki: bukti transaksi yang dibuka dari tautan atau setelah dimuat ulang bisa sesaat menampilkan jam yang salah. Kini langsung menampilkan jam di ponselmu.",
      ],
      vi: [
        "Đã sửa: biên lai mở từ liên kết hoặc sau khi tải lại có thể hiện sai giờ trong giây lát. Giờ biên lai hiện đúng giờ của bạn ngay lập tức.",
      ],
    },
  },
  {
    id: 6,
    date: "2026-12-12",
    items: {
      en: [
        "Fixed: on some older phones Home, Causes, Activity and Send could stay empty. They load again.",
      ],
      tl: [
        "Naayos: sa ilang lumang phone, puwedeng manatiling walang laman ang Home, Causes, Aktibidad at Padala. Naglo-load na ulit ang mga ito.",
      ],
      id: [
        "Diperbaiki: di beberapa ponsel lama, Beranda, Causes, Aktivitas, dan Kirim bisa tetap kosong. Sekarang sudah tampil lagi.",
      ],
      vi: [
        "Đã sửa: trên một số điện thoại cũ, Trang chủ, Causes, Hoạt động và Gửi có thể trống. Giờ đã hiển thị lại.",
      ],
    },
  },
  {
    id: 5,
    date: "2026-12-12",
    items: {
      en: [
        "The LIVE strip on Home shows the newest gifts first and keeps going while you are on other screens, instead of starting over.",
      ],
      tl: [
        "Ipinapakita ng LIVE strip sa Home ang pinakabagong regalo muna at tuloy-tuloy ito habang nasa ibang screen ka, sa halip na magsimula ulit.",
      ],
      id: [
        "Strip LIVE di Beranda menampilkan donasi terbaru lebih dulu dan terus berjalan saat kamu di layar lain, tidak mulai dari awal lagi.",
      ],
      vi: [
        "Dải LIVE ở Trang chủ hiện các khoản tặng mới nhất trước và tiếp tục chạy khi bạn ở màn hình khác, thay vì bắt đầu lại.",
      ],
    },
  },
  {
    id: 4,
    date: "2026-12-12",
    items: {
      en: [
        "Screens made to fit one page, such as Receive, Send and Notifications, now fit your phone without scrolling.",
      ],
      tl: [
        "Ang mga screen na para sa isang pahina, gaya ng Tumanggap, Padala at Mga notification, ay kasya na sa phone mo nang hindi nag-i-scroll.",
      ],
      id: [
        "Layar yang dirancang satu halaman, seperti Terima, Kirim, dan Notifikasi, kini pas di ponselmu tanpa perlu scroll.",
      ],
      vi: [
        "Các màn hình một trang như Nhận, Gửi và Thông báo giờ vừa khít điện thoại của bạn, không cần cuộn.",
      ],
    },
  },
  {
    id: 3,
    date: "2026-12-12",
    items: {
      en: [
        "Home and You now open in place: nothing jumps once the screen is shown.",
      ],
      tl: [
        "Bumubukas na nang buo ang Home at Ikaw: walang gumagalaw pagkalabas ng screen.",
      ],
      id: [
        "Beranda dan Akun kini terbuka utuh: tidak ada yang bergeser setelah layar tampil.",
      ],
      vi: [
        "Trang chủ và Bạn giờ mở ra đầy đủ: không còn gì xê dịch sau khi màn hình hiện lên.",
      ],
    },
  },
  {
    id: 2,
    date: "2026-12-12",
    items: {
      en: [
        "Amounts raised on Causes and the Disaster Vault pool now roll smoothly to the new figure when they change.",
      ],
      tl: [
        "Ang halagang nalikom sa Causes at ang pool ng Disaster Vault ay maayos nang gumugulong sa bagong halaga kapag nagbago ito.",
      ],
      id: [
        "Jumlah terkumpul di Causes dan saldo Disaster Vault kini bergulir halus ke angka baru saat berubah.",
      ],
      vi: [
        "Số tiền đã quyên góp ở Causes và quỹ Disaster Vault giờ chuyển mượt sang con số mới khi thay đổi.",
      ],
    },
  },
  {
    id: 1,
    date: "2026-12-11",
    items: {
      en: [
        "Salapi now fills the whole width of your phone screen.",
        "Sign out now signs out only this phone or browser. Your other devices stay signed in.",
        "You can install Salapi from You > Install Salapi and open it from your home screen like an app.",
      ],
      tl: [
        "Sakop na ng Salapi ang buong lapad ng screen ng phone mo.",
        "Sa Sign out, ang phone o browser na ito lang ang nila-log out. Mananatiling naka-sign in ang iba mong device.",
        "Puwede mo nang i-install ang Salapi mula sa Ikaw > I-install ang Salapi at buksan ito mula sa home screen na parang app.",
      ],
      id: [
        "Salapi kini memenuhi seluruh lebar layar ponselmu.",
        "Keluar sekarang hanya berlaku di ponsel atau browser ini. Perangkatmu yang lain tetap masuk.",
        "Salapi bisa di-install dari Akun > Install Salapi, lalu dibuka dari layar utama seperti aplikasi.",
      ],
      vi: [
        "Salapi giờ hiển thị trọn chiều rộng màn hình điện thoại của bạn.",
        "Đăng xuất giờ chỉ áp dụng cho điện thoại hoặc trình duyệt này. Các thiết bị khác của bạn vẫn đăng nhập.",
        "Bạn có thể cài Salapi từ Bạn > Cài đặt Salapi và mở từ màn hình chính như một ứng dụng.",
      ],
    },
  },
];
