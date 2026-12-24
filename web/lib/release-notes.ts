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
  {
    id: 228,
    date: "2026-12-24",
    items: {
      en: ["All your causes in one place: Profile now opens on Your causes, with the money raised and the next step for each one.", "See where each cause's money went. Open an organizer's profile, tap Trust, and pick a cause to see every withdrawal and photo. Your own causes have the same history.", "On a computer, a cause's full name now shows on its manage page, beside the menu."],
      tl: ["Nasa iisang lugar na ang lahat ng cause mo: sa Profile, makikita mo agad ang nalikom at ang susunod na hakbang ng bawat isa.", "Tingnan kung saan napunta ang pera ng bawat fundraiser. Buksan ang profile ng organizer, i-tap ang Tiwala, at pumili ng fundraiser para makita ang bawat withdrawal at photos. May ganito ring kasaysayan ang sarili mong fundraisers.", "Sa computer, buo nang makikita ang pangalan ng fundraiser sa manage page nito, sa tabi ng menu."],
      id: ["Semua galang danamu di satu tempat: Profil kini menampilkan dana terkumpul dan langkah berikutnya untuk tiap galang dana.", "Lihat ke mana uang tiap galang dana dipakai. Buka profil penggalang dana, ketuk Kepercayaan, lalu pilih galang dana untuk melihat setiap penarikan dan fotonya. Galang danamu sendiri punya riwayat yang sama.", "Di komputer, nama lengkap galang dana kini terlihat di halaman kelolanya, di samping menu."],
      vi: ["Mọi mục của bạn ở một nơi: Hồ sơ nay hiển thị số tiền đã góp và bước tiếp theo của từng mục.", "Xem tiền của từng mục đích đã đi đâu. Mở hồ sơ người tổ chức, chạm Độ tin cậy và chọn một mục đích để xem từng lần rút tiền và ảnh. Các mục đích của bạn cũng có lịch sử như vậy.", "Trên máy tính, tên đầy đủ của mục đích gây quỹ nay hiện trên trang quản lý, bên cạnh menu."],
    },
  },
  {
    id: 227,
    date: "2026-12-24",
    items: {
      en: ["On a computer, a cause always opens its Donate popup again after you visit the organizer's profile."],
      tl: ["Sa computer, laging nabubuksan ulit ang Donate popup pagkatapos mong tingnan ang profile ng organizer."],
      id: ["Di komputer, popup Donasi selalu bisa dibuka lagi setelah kamu melihat profil penggalang dana."],
      vi: ["Trên máy tính, cửa sổ Quyên góp luôn mở lại được sau khi bạn xem trang của người tổ chức."],
    },
  },
  {
    id: 226,
    date: "2026-12-24",
    items: {
      en: ["Salapi's front page opens much faster, and the web version opens without a phone picture first.", "Activity shows this month's totals right away when you come back, and Home shows the money for your causes sooner.", "Direct gifts to the disaster relief fund are closed for now. Your past receipts stay in Activity."],
      tl: ["Mas mabilis nang bumukas ang front page ng Salapi, at bumubukas ang web version nang walang larawan ng telepono sa simula.", "Agad nang ipinapakita ng Aktibidad ang kabuuan ngayong buwan pagbalik mo, at mas mabilis lumabas sa Home ang pera ng fundraiser mo.", "Sarado muna ang direktang ambag sa pondo para sa sakuna. Nasa Aktibidad pa rin ang mga resibo mo."],
      id: ["Halaman depan Salapi terbuka jauh lebih cepat, dan versi web terbuka tanpa gambar HP lebih dulu.", "Aktivitas langsung menampilkan total bulan ini saat kamu kembali, dan Beranda lebih cepat menampilkan uang galang danamu.", "Sumbangan langsung ke dana bantuan bencana ditutup dulu. Bukti lamamu tetap ada di Aktivitas."],
      vi: ["Trang đầu của Salapi mở nhanh hơn nhiều, và bản web mở ra mà không hiện hình điện thoại trước.", "Hoạt động hiện ngay tổng số của tháng này khi bạn quay lại, và Trang chủ hiện tiền cho mục đích của bạn nhanh hơn.", "Tạm đóng nhận đóng góp trực tiếp vào quỹ cứu trợ thiên tai. Biên lai cũ của bạn vẫn ở mục Hoạt động."],
    },
  },
  {
    id: 225,
    date: "2026-12-23",
    items: {
      en: ["On a computer, the menu now sits at the top of every page. Home opens with one cause in big photos, this week's causes beside it, and more to see as you scroll."],
      tl: ["Sa computer, nasa itaas na ng bawat page ang menu. Bubukas ang Home sa isang cause na may malalaking larawan, katabi ang mga cause ngayong linggo, at may iba pa kapag nag-scroll ka."],
      id: ["Di komputer, menu kini ada di bagian atas setiap halaman. Beranda dibuka dengan satu galang dana berfoto besar, galang dana minggu ini di sampingnya, dan yang lain saat kamu menggulir ke bawah."],
      vi: ["Trên máy tính, menu giờ nằm ở đầu mỗi trang. Trang chủ mở ra với một chiến dịch có ảnh lớn, các chiến dịch trong tuần ở bên cạnh, và nhiều chiến dịch khác khi bạn cuộn xuống."],
    },
  },
  {
    id: 224,
    date: "2026-12-23",
    items: {
      en: ["Sign in is simpler: one sentence and one button to continue with Google. On your phone it shows photos of the causes open right now; on a computer it tells their stories next to the button."],
      tl: ["Mas simple na ang pag-sign in: isang pangungusap at isang button para tumuloy gamit ang Google. Sa phone mo, may mga larawan ng mga cause na bukas ngayon; sa computer, nasa tabi ng button ang kuwento nila."],
      id: ["Halaman masuk kini lebih sederhana: satu kalimat dan satu tombol untuk lanjut dengan Google. Di HP, ada foto galang dana yang sedang dibuka; di komputer, ceritanya tampil di samping tombol itu."],
      vi: ["Trang đăng nhập giờ đơn giản hơn: một câu ngắn và một nút để tiếp tục với Google. Trên điện thoại có ảnh các chiến dịch đang mở; trên máy tính, câu chuyện của họ hiện ngay cạnh nút đó."],
    },
  },
  {
    id: 223,
    date: "2026-12-23",
    items: {
      en: ["Choosing your username on Home now shows where it will appear as you type. Once it's yours, you see what the name does, with a link to check it on Stellar Expert."],
      tl: ["Sa pagpili ng username sa Home, makikita mo na kung saan ito lalabas habang nagta-type ka. Kapag sa iyo na ito, makikita mo kung para saan ang name, kasama ang link para i-check ito sa Stellar Expert."],
      id: ["Saat memilih username di Beranda, kamu kini langsung melihat di mana nama itu akan muncul. Begitu jadi milikmu, ada penjelasan gunanya dan tautan untuk mengeceknya di Stellar Expert."],
      vi: ["Khi chọn tên người dùng ở Trang chủ, bạn thấy ngay tên sẽ xuất hiện ở đâu trong lúc gõ. Khi tên đã là của bạn, bạn thấy tên dùng để làm gì, kèm liên kết để kiểm tra trên Stellar Expert."],
    },
  },
  {
    id: 222,
    date: "2026-12-23",
    items: {
      en: ["Home and Donate on your phone show causes as big photo cards you swipe through, with the organizer's face and what each cause still needs.", "Activity on your phone is now a diary by day: every gift with its cause's photo, and every send or receive with the other person's photo."],
      tl: ["Sa phone mo, malalaking photo card na ang mga cause sa Home at Donate na puwede mong i-swipe, kasama ang mukha ng organizer at kung magkano pa ang kulang.", "Talaarawan na ayon sa araw ang Activity sa phone mo: bawat bigay ay may larawan ng cause, at bawat padala o tanggap ay may larawan ng kausap mo."],
      id: ["Di HP, galang dana di Beranda dan Donasi kini tampil sebagai kartu foto besar yang bisa digeser, lengkap dengan wajah penggalangnya dan berapa lagi yang dibutuhkan.", "Aktivitas di HP kini seperti buku harian per hari: tiap donasi dengan foto galang dananya, tiap kirim atau terima dengan foto orangnya."],
      vi: ["Trên điện thoại, các chiến dịch ở Trang chủ và Quyên góp giờ là những thẻ ảnh lớn để bạn vuốt xem, có khuôn mặt người tổ chức và số tiền còn thiếu.", "Hoạt động trên điện thoại giờ là nhật ký theo ngày: mỗi lần quyên góp kèm ảnh chiến dịch, mỗi lần gửi hoặc nhận kèm ảnh của người kia."],
    },
  },
  {
    id: 221,
    date: "2026-12-23",
    items: {
      en: ["salapi.app has a new first page: a short comic follows one coin from Romeo to the village it helps, and the questions people ask most are answered under it."],
      tl: ["May bagong unang pahina ang salapi.app: isang maikling komiks na sumusunod sa isang coin mula kay Romeo hanggang sa baryong natulungan nito, at nasa ibaba ang sagot sa mga madalas itanong."],
      id: ["salapi.app punya halaman depan baru: komik pendek yang mengikuti satu koin dari Romeo sampai ke desa yang dibantunya, dan di bawahnya ada jawaban untuk pertanyaan yang paling sering muncul."],
      vi: ["salapi.app có trang đầu mới: một truyện tranh ngắn theo chân một đồng coin từ Romeo đến ngôi làng được giúp đỡ, và bên dưới là câu trả lời cho những câu hỏi thường gặp nhất."],
    },
  },
  {
    id: 220,
    date: "2026-12-23",
    items: {
      en: ["A withdrawal's receipt now shows how much was sent, where it went and the memo, not only its transaction code.", "Donation and withdrawal figures now add up to the cent, and an extra tip opens in the currency you chose for the donation."],
      tl: ["Makikita na sa resibo ng withdrawal kung magkano ang ipinadala, saan ito napunta, at ang memo, hindi lang ang transaction code.", "Tugma na hanggang sentimo ang mga halaga ng donasyon at withdrawal, at bubukas ang dagdag na tip sa currency na pinili mo para sa donasyon."],
      id: ["Struk penarikan kini menampilkan jumlah yang dikirim, tujuannya, dan memonya, bukan hanya kode transaksi.", "Angka donasi dan penarikan kini pas sampai ke sen, dan tip tambahan terbuka dalam mata uang yang kamu pilih untuk donasinya."],
      vi: ["Biên nhận rút tiền giờ cho thấy số tiền đã gửi, nơi nhận và memo, không chỉ mã giao dịch.", "Các con số quyên góp và rút tiền giờ khớp đến từng xu, và tip thêm mở theo loại tiền bạn đã chọn cho khoản quyên góp."],
    },
  },
  {
    id: 219,
    date: "2026-12-23",
    items: {
      en: ["Salapi's version is now a number you can read, and it goes up with every change listed here. Find yours in Settings, under Check for updates."],
      tl: ["Madali nang basahin ang version ng Salapi, at tumataas ito sa bawat pagbabagong nakalista rito. Makikita mo ang version mo sa Settings, sa ilalim ng I-check kung may update."],
      id: ["Versi Salapi kini berupa angka yang mudah dibaca, dan naik setiap ada perubahan yang tercatat di sini. Lihat versimu di Pengaturan, di bawah Cek pembaruan."],
      vi: ["Phiên bản Salapi giờ là một con số dễ đọc, tăng lên với mỗi thay đổi được ghi ở đây. Xem phiên bản của bạn trong Cài đặt, bên dưới Kiểm tra cập nhật."],
    },
  },
  {
    id: 218,
    date: "2026-12-23",
    items: {
      en: ["What's new now goes back 30 days: scroll through it by date, or pick a day on the calendar to jump straight there."],
      tl: ["Nasa Ano'ng bago na ang mga update sa huling 30 araw: mag-scroll ayon sa petsa, o pumili ng araw sa kalendaryo para dumiretso roon."],
      id: ["Yang baru kini memuat 30 hari terakhir: gulir per tanggal, atau pilih hari di kalender untuk langsung ke sana."],
      vi: ["Có gì mới giờ có đủ 30 ngày qua: cuộn theo ngày, hoặc chọn một ngày trên lịch để đến thẳng ngày đó."],
    },
  },
  {
    id: 217,
    date: "2026-12-23",
    items: {
      en: ["One currency everywhere: pick rupiah, pesos or dong on your Home balance and Settings, Send, Donate, tips and the Disaster Vault follow at once, and the other way round."],
      tl: ["Iisang currency sa lahat: piliin ang piso, rupiah o dong sa balanse mo sa Home at susunod agad ang Settings, Send, Donate, tip at Disaster Vault, at pabalik din."],
      id: ["Satu mata uang di semua tempat: pilih rupiah, peso, atau dong di saldo Beranda, dan Pengaturan, Kirim, Donasi, tip, serta Disaster Vault langsung ikut. Begitu juga sebaliknya."],
      vi: ["Một loại tiền ở mọi nơi: chọn rupiah, peso hoặc đồng ở số dư Trang chủ, Cài đặt, Gửi tiền, Quyên góp, tip và Disaster Vault đổi theo ngay, và ngược lại."],
    },
  },
  {
    id: 216,
    date: "2026-12-23",
    items: {
      en: ["No username yet? Home now asks you to choose one, so people can send you money by name. Tap Not now to close it. It asks at most once a day."],
      tl: ["Wala ka pang username? Tatanungin ka na ng Home na pumili, para mapadalhan ka ng pera gamit ang username mo. Pindutin ang Hindi muna para isara. Isang beses lang sa isang araw ito magtatanong."],
      id: ["Belum punya username? Beranda kini mengajakmu memilihnya, supaya orang lain bisa kirim uang lewat namamu. Ketuk Nanti saja untuk menutup. Ajakan ini muncul paling banyak sekali sehari."],
      vi: ["Bạn chưa có tên người dùng? Trang chủ nay mời bạn chọn một tên, để mọi người gửi tiền cho bạn bằng tên đó. Nhấn Để sau để đóng, và lời mời chỉ hiện nhiều nhất một lần mỗi ngày."],
    },
  },
  {
    id: 215,
    date: "2026-12-22",
    items: {
      en: ["Donate, tip and give to the Disaster Vault in your own currency: type rupiah, pesos or dong, and see the exact USDC before you pay."],
      tl: ["Mag-donate, mag-tip at magbigay sa Disaster Vault gamit ang sarili mong pera: mag-type sa piso, rupiah o dong, at makikita mo ang eksaktong USDC bago ka magbayad."],
      id: ["Donasi, tip, dan kontribusi Disaster Vault kini bisa diketik dalam mata uangmu: rupiah, peso, atau dong, dan jumlah USDC yang pas terlihat sebelum kamu bayar."],
      vi: ["Quyên góp, tặng tip và góp vào Disaster Vault bằng tiền của bạn: nhập rupiah, peso hoặc đồng, và thấy đúng số USDC trước khi trả."],
    },
  },
  {
    id: 214,
    date: "2026-12-22",
    items: {
      en: ["Inviting friends is hidden for now, because its reward isn't ready yet. Old invite links still open Salapi."],
      tl: ["Nakatago muna ang pag-imbita ng mga kaibigan dahil hindi pa handa ang reward nito. Bumubukas pa rin ang Salapi sa mga lumang invite link."],
      id: ["Ajak teman disembunyikan dulu karena hadiahnya belum siap. Tautan undangan lama tetap membuka Salapi."],
      vi: ["Tính năng mời bạn bè tạm thời được ẩn vì phần thưởng chưa sẵn sàng. Liên kết mời cũ vẫn mở Salapi."],
    },
  },
  {
    id: 213,
    date: "2026-12-22",
    items: {
      en: ["Donating and starting a cause work again while the Testnet network fee is high: Salapi now covers more of it."],
      tl: ["Gumagana na ulit ang pag-donate at pagsisimula ng fundraiser kahit mataas ang network fee sa Testnet: mas malaki na ang sagot ng Salapi."],
      id: ["Donasi dan membuat galang dana bisa lagi saat biaya jaringan Testnet sedang tinggi: Salapi kini menanggung lebih banyak."],
      vi: ["Bạn lại có thể quyên góp và tạo mục đích gây quỹ khi phí mạng Testnet đang cao: Salapi nay trả nhiều phí hơn."],
    },
  },
  {
    id: 212,
    date: "2026-12-22",
    items: {
      en: ["Take your time on Review: Send and Tip no longer send you back to the start after 2 minutes."],
      tl: ["Huwag magmadali sa Review: hindi ka na ibabalik sa simula ng Send at Tip pagkalipas ng 2 minuto."],
      id: ["Santai saja saat mengecek ringkasan: Kirim dan Tip tidak lagi mengembalikanmu ke awal setelah 2 menit."],
      vi: ["Cứ thong thả xem lại: Gửi tiền và Tip không còn đưa bạn về lại từ đầu sau 2 phút."],
    },
  },
  {
    id: 211,
    date: "2026-12-22",
    items: {
      en: ["Salapi opens sooner on a slow connection: your phone downloads less before Home and Donate are ready."],
      tl: ["Mas mabilis nang bumukas ang Salapi kapag mabagal ang internet: mas kaunti na ang dina-download ng phone mo bago maging handa ang Home at Donate."],
      id: ["Salapi kini lebih cepat terbuka di internet lambat: HP kamu mengunduh lebih sedikit sebelum Beranda dan Donasi siap."],
      vi: ["Salapi nay mở nhanh hơn khi mạng chậm: điện thoại tải ít hơn trước khi Trang chủ và Quyên góp sẵn sàng."],
    },
  },
  {
    id: 210,
    date: "2026-12-22",
    items: {
      en: ["Settings has Contact support, and on Donate the causes still taking gifts come first."],
      tl: ["Puwede nang i-contact ang support mula sa Settings, at sa Donate, nauuna na ang mga fundraiser na tumatanggap pa ng donasyon."],
      id: ["Pengaturan kini punya Hubungi support, dan di Donasi, galang dana yang masih menerima donasi tampil lebih dulu."],
      vi: ["Cài đặt nay có Liên hệ hỗ trợ, và trong Quyên góp, các mục đích còn nhận quyên góp hiện trước."],
    },
  },
  {
    id: 209,
    date: "2026-12-22",
    items: {
      en: ["Home now shows its causes sooner when you open Salapi before signing in, most of all on a slow connection."],
      tl: ["Mas mabilis nang lumalabas ang mga fundraiser sa Home kapag binuksan mo ang Salapi bago mag-sign in, lalo na kapag mabagal ang internet."],
      id: ["Beranda kini lebih cepat menampilkan galang dana saat kamu membuka Salapi sebelum masuk, terutama di internet lambat."],
      vi: ["Trang chủ nay hiện các mục đích gây quỹ sớm hơn khi bạn mở Salapi trước khi đăng nhập, nhất là khi mạng chậm."],
    },
  },
  {
    id: 208,
    date: "2026-12-22",
    items: {
      en: ["Back on a cause returns you to the exact spot you left, below the comments too. The Disaster Vault now fits one screen on shorter phones in every language."],
      tl: ["Ibinabalik ka na ng Back sa mismong iniwan mong puwesto sa fundraiser, kahit lampas na sa mga komento. Kasya na rin sa isang screen ang Disaster Vault sa mas maiikling phone sa lahat ng wika."],
      id: ["Tombol Kembali di halaman galang dana kini membawamu tepat ke tempat terakhir, juga di bawah komentar. Disaster Vault kini muat satu layar di HP yang lebih pendek dalam semua bahasa."],
      vi: ["Nút Quay lại ở trang mục đích nay đưa bạn về đúng chỗ vừa xem, kể cả bên dưới phần bình luận. Disaster Vault nay vừa một màn hình trên điện thoại ngắn hơn ở mọi ngôn ngữ."],
    },
  },
];
