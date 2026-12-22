import type { Locale } from "./i18n/config";

/** What changed, as people using Salapi feel it (owner decision 11 Dec 2026, after Catatu's update popup; plan-v42
 *  "What's new sesudah update"). Newest first. `id` only ever goes up by one: it is what "already read" remembers,
 *  never the build or the version. Add an entry only for a change people can notice, in the PR that ships it, in all
 *  four languages; a deploy with no entry shows no sheet. This file is in every first visit's download and Profile shows
 *  the newest 20, so older notes are deleted now and then (git keeps them; scripts/whats-new.test.mts stops at 40). Testnet stays Testnet: never a simulation written as live. */
export type ReleaseNote = { id: number; date: string; items: Record<Locale, readonly string[]> };

export const RELEASE_NOTES: readonly ReleaseNote[] = [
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
  {
    id: 207,
    date: "2026-12-22",
    items: {
      en: ["When someone reports a cause, its payout waits until Salapi closes the report, for at most 23 days after the third rating. Manage shows the organizer the date."],
      tl: ["Kapag may nag-report ng isang fundraiser, naghihintay ang payout nito hanggang isara ng Salapi ang report, nang hindi hihigit sa 23 araw pagkatapos ng ikatlong rating. Makikita ng organizer ang petsa sa Manage."],
      id: ["Kalau ada yang melaporkan sebuah galang dana, pencairannya menunggu sampai Salapi menutup laporannya, paling lama 23 hari setelah penilaian ketiga. Penggalang melihat tanggalnya di Kelola."],
      vi: ["Khi có người báo cáo một mục đích, việc chi trả sẽ chờ đến khi Salapi đóng báo cáo, tối đa 23 ngày sau đánh giá thứ ba. Người tổ chức xem được ngày này trong trang Quản lý."],
    },
  },
  {
    id: 206,
    date: "2026-12-22",
    items: {
      en: ["Donate holds still: rows no longer move while your name, tips and ratings load, and amounts roll to their new figure. On a computer, the Donate page shows the cause's photo beside the form."],
      tl: ["Hindi na gumagalaw ang Donate: nananatili ang mga linya habang nilo-load ang pangalan, tip, at rating mo, at umiikot ang mga halaga papunta sa bagong numero. Sa computer, katabi na ng form ang photo ng fundraiser."],
      id: ["Donasi kini tenang: baris tidak lagi bergeser saat nama, tip, dan rating dimuat, dan nominal bergulir ke angka barunya. Di komputer, halaman Donasi menampilkan foto galang dana di samping formulir."],
      vi: ["Màn hình Quyên góp nay đứng yên: các dòng không còn xê dịch khi tên, tiền tip và đánh giá đang tải, và số tiền cuộn đến con số mới. Trên máy tính, trang Quyên góp có ảnh của mục đích bên cạnh biểu mẫu."],
    },
  },
  {
    id: 205,
    date: "2026-12-22",
    items: {
      en: ["When an update is ready, Home shows an update card: the version you have, the new one, and What's new, which opens what the update brings before you tap Update."],
      tl: ["Kapag may update, may update card sa Home: ang version mo, ang bago, at Ano'ng bago, na nagbubukas ng dala ng update bago mo pindutin ang I-update."],
      id: ["Saat ada update, Beranda menampilkan kartu update: versi yang terpasang, versi barunya, dan Yang baru, yang membuka isi update sebelum kamu menekan Update."],
      vi: ["Khi có bản cập nhật, Trang chủ hiện thẻ cập nhật: phiên bản đang dùng, phiên bản mới và Có gì mới, mở ra những gì bản cập nhật mang lại trước khi bạn nhấn Cập nhật."],
    },
  },
  {
    id: 204,
    date: "2026-12-22",
    items: {
      en: ["A link to a cause's Activity, Proof or Reviews now opens right at that tab."],
      tl: ["Ang link sa Activity, Proof, o Mga review ng isang fundraiser ay diretso nang bumubukas sa tab na iyon."],
      id: ["Tautan ke Aktivitas, Bukti, atau Ulasan sebuah galang dana kini langsung terbuka di tab itu."],
      vi: ["Liên kết đến Hoạt động, Bằng chứng hoặc Đánh giá của một mục đích nay mở đúng ngay tab đó."],
    },
  },
  {
    id: 203,
    date: "2026-12-22",
    items: {
      en: ["The 100 Testnet USDC welcome gift is given once per Google account, also if you delete your account and sign up again. Privacy explains the one-way code Salapi keeps for this.", "Organizers can claim a stage 24 hours after the third rating, so donors have time to report a problem."],
      tl: ["Isang beses lang ibinibigay ang 100 Testnet USDC na welcome gift sa bawat Google account, kahit burahin mo ang account mo at mag-sign up ulit. Ipinapaliwanag sa Privacy ang one-way code na itinatago ng Salapi para rito.", "Puwedeng i-claim ng organizer ang isang stage 24 oras pagkatapos ng ikatlong rating, para may oras ang donors na mag-report ng problema."],
      id: ["Hadiah sambutan 100 USDC Testnet diberikan sekali per akun Google, juga kalau kamu menghapus akun lalu mendaftar lagi. Halaman Privasi menjelaskan kode satu arah yang disimpan Salapi untuk ini.", "Penggalang bisa mengklaim satu tahap 24 jam setelah penilaian ketiga, supaya donatur sempat melaporkan masalah."],
      vi: ["Quà chào mừng 100 USDC Testnet chỉ được tặng một lần cho mỗi tài khoản Google, kể cả khi bạn xóa tài khoản rồi đăng ký lại. Trang Quyền riêng tư giải thích mã một chiều mà Salapi giữ cho việc này.", "Người tổ chức có thể nhận tiền của một giai đoạn 24 giờ sau đánh giá thứ ba, để người quyên góp kịp báo cáo vấn đề."],
    },
  },
  {
    id: 202,
    date: "2026-12-22",
    items: {
      en: ["A cause's page now says when refunds open if no proof is posted.", "Your notifications tell you when your cause's proof is due, and when you can take a donation back.", "Payouts on a cause's page, and the records in Public proof, now open on Stellar."],
      tl: ["Nakasulat na sa page ng fundraiser kung kailan magbubukas ang refund kapag walang na-post na proof.", "Sasabihin ng notifications mo kung kailan dapat i-post ang proof ng fundraiser mo, at kung kailan puwede mong bawiin ang donation mo.", "Ang mga payout sa page ng fundraiser, at ang mga tala sa Public proof, ay nabubuksan na sa Stellar."],
      id: ["Halaman galang dana kini menulis kapan refund dibuka bila bukti belum diunggah.", "Notifikasimu memberi tahu batas waktu unggah bukti galang danamu, dan kapan donasimu bisa diambil kembali.", "Pencairan di halaman galang dana dan catatan di Bukti publik kini bisa dibuka di Stellar."],
      vi: ["Trang gây quỹ nay ghi rõ khi nào mở hoàn tiền nếu không có bằng chứng.", "Thông báo cho bạn biết hạn đăng bằng chứng của mục đích của bạn, và khi nào bạn có thể nhận lại khoản quyên góp.", "Các lần giải ngân trên trang gây quỹ và các mục trong Bằng chứng nay mở được trên Stellar."],
    },
  },
  {
    id: 201,
    date: "2026-12-22",
    items: {
      en: ["On the phone, cause cards show the amount raised in dollars.", "A cause's page now has one row of tabs: donations and comments in Activity, the organizer's updates in Proof.", "In Dark, the tab you are on is easier to see."],
      tl: ["Sa phone, nakasulat na sa dolyar ang nalikom sa mga card ng fundraiser.", "Isang hanay na lang ang mga tab sa page ng fundraiser: mga donation at comment sa Activity, mga update ng organizer sa Proof.", "Sa Dark, mas madali nang makita kung nasaang tab ka."],
      id: ["Di ponsel, kartu galang dana kini menulis dana terkumpul dalam dolar.", "Halaman galang dana kini punya satu baris tab: donasi dan komentar di Aktivitas, kabar dari penggalang dana di Bukti.", "Di tema gelap, tab yang sedang dibuka lebih mudah terlihat."],
      vi: ["Trên điện thoại, thẻ gây quỹ nay ghi số tiền đã nhận bằng đô la.", "Trang gây quỹ nay chỉ có một hàng tab: các khoản quyên góp và bình luận ở Hoạt động, cập nhật từ người tổ chức ở Bằng chứng.", "Ở chế độ Tối, bạn dễ thấy mình đang ở tab nào hơn."],
    },
  },
  {
    id: 200,
    date: "2026-12-22",
    items: {
      en: ["On a computer, a link that leads nowhere now opens one clear card in the middle of the window, with the way back in it."],
      tl: ["Sa computer, ang link na walang pinupuntahan ay nagbubukas na ng isang malinaw na card sa gitna ng window, kasama ang daan pabalik."],
      id: ["Di komputer, link yang tidak mengarah ke mana pun kini membuka satu kartu yang jelas di tengah jendela, lengkap dengan jalan kembalinya."],
      vi: ["Trên máy tính, liên kết không dẫn đến đâu giờ mở một thẻ rõ ràng ở giữa cửa sổ, kèm lối quay lại."],
    },
  },
  {
    id: 199,
    date: "2026-12-22",
    items: {
      en: ["On a computer, choosing your username and saying how you heard about Salapi now stay on the sign-in screen, with the button right under your answer."],
      tl: ["Sa computer, nananatili na sa sign-in screen ang pagpili ng username at ang tanong kung paano mo nalaman ang Salapi, at nasa ilalim mismo ng sagot mo ang button."],
      id: ["Di komputer, memilih username dan menjawab dari mana kamu tahu Salapi kini tetap di layar masuk, dengan tombolnya tepat di bawah jawabanmu."],
      vi: ["Trên máy tính, bước chọn tên người dùng và câu hỏi bạn biết Salapi từ đâu giờ nằm ngay trên màn hình đăng nhập, với nút bấm ngay dưới câu trả lời."],
    },
  },
  {
    id: 198,
    date: "2026-12-22",
    items: {
      en: ["Open a cause from a shared link and it is in your phone's language right away. Visiting the front page no longer changes the language you picked.", "A Salapi link you share in a chat now shows what it opens: the cause's photo and title, the Disaster Vault, or the organizer's name and photo.", "Create a cause now tells you right away when a title is too long, before you reach the last step."],
      tl: ["Kapag binuksan mo ang fundraiser mula sa shared link, nasa wika na agad ito ng phone mo. Hindi na rin nababago ang pinili mong wika kapag pumunta ka sa front page.", "Ipinapakita na ng Salapi link na shine-share mo sa chat kung ano ang bubuksan nito: ang photo at pamagat ng fundraiser, ang Disaster Vault, o ang pangalan at photo ng organizer.", "Sa paggawa ng fundraiser, sasabihin na agad kung masyadong mahaba ang pamagat, bago ka pa umabot sa huling step."],
      id: ["Galang dana yang kamu buka dari tautan kini langsung memakai bahasa ponselmu. Membuka halaman depan juga tidak lagi mengganti bahasa yang kamu pilih.", "Tautan Salapi yang kamu bagikan di chat kini menunjukkan isinya: foto dan judul galang dana, Disaster Vault, atau nama dan foto penggalang dana.", "Saat membuat galang dana, Salapi kini langsung memberi tahu kalau judulnya terlalu panjang, sebelum kamu sampai di langkah terakhir."],
      vi: ["Mục đích bạn mở từ liên kết được chia sẻ nay hiện ngay bằng ngôn ngữ của điện thoại. Vào trang đầu cũng không còn làm đổi ngôn ngữ bạn đã chọn.", "Liên kết Salapi bạn chia sẻ trong tin nhắn nay cho thấy nội dung sẽ mở: ảnh và tiêu đề của mục đích, Disaster Vault, hoặc tên và ảnh của người tổ chức.", "Khi tạo mục đích, Salapi nay báo ngay nếu tiêu đề quá dài, trước khi bạn đến bước cuối."],
    },
  },
  {
    id: 197,
    date: "2026-12-22",
    items: {
      en: ["Before you sign in, Profile now shows what you will find there: the causes you support and the ones you save."],
      tl: ["Bago ka mag-sign in, makikita na sa Profile kung ano ang lalabas doon: ang mga fundraiser na sinusuportahan mo at ang mga na-save mo."],
      id: ["Sebelum masuk, Profil kini menunjukkan apa yang akan ada di sana: galang dana yang kamu dukung dan yang kamu simpan."],
      vi: ["Trước khi bạn đăng nhập, Hồ sơ nay cho biết ở đó sẽ có gì: các mục bạn đã ủng hộ và đã lưu."],
    },
  },
  {
    id: 196,
    date: "2026-12-22",
    items: {
      en: ["The first time you open Salapi, causes and their photos show sooner, and the page no longer flashes blue while it loads."],
      tl: ["Sa unang bukas mo ng Salapi, mas mabilis lumabas ang mga fundraiser at ang mga larawan nila, at hindi na kumikislap ng asul ang page habang naglo-load."],
      id: ["Saat pertama kali membuka Salapi, galang dana dan fotonya tampil lebih cepat, dan halaman tidak lagi berkedip biru saat dimuat."],
      vi: ["Lần đầu bạn mở Salapi, các mục đích gây quỹ và ảnh của chúng hiện ra sớm hơn, và trang không còn nháy xanh khi đang tải."],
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
];
