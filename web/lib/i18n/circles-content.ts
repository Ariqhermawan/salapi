import type { Circle, CircleGalleryPhoto, CircleUpdate } from "../circles/types";
import type { Locale } from "./config";

type AuthoredText = readonly [en: string, tl: string, id: string, vi: string];
type AuthoredCause = { title: AuthoredText; purpose: AuthoredText; scene: AuthoredText; completed?: true };
export type CircleDisplayContent = Pick<Circle, "title" | "summary" | "story" | "updates" | "gallery" | "imageAlt">;

// Authored translations of the fixed fictional catalog, not a translation
// service for organizer content. English preserves the source except for the
// explicitly authored English Jakarta display title. Source identifiers and
// immutable contract titles are never rewritten.
const AUTHORED_CAUSES = {
  "tino-relief": {
    title: ["Tino survivors, Cebu - rebuild a fishing barangay", "Mga nakaligtas sa bagyong Tino sa Cebu - itayo ulit ang barangay ng mga mangingisda", "Penyintas Topan Tino di Cebu - bangun kembali kampung nelayan", "Bà con sống sót sau bão Tino ở Cebu - dựng lại làng chài"],
    purpose: ["coastal families repairing boats and shared livelihood spaces", "pag-aayos ng mga bangka at ng shared na pinagkakakitaan ng mga pamilya sa tabing-dagat", "keluarga pesisir yang memperbaiki perahu dan tempat mencari nafkah bersama", "các gia đình ven biển sửa lại thuyền và nơi mưu sinh chung"],
    scene: ["fishing families repairing small boats beside a coastal village", "mga pamilyang mangingisda na nag-aayos ng maliliit na bangka sa tabi ng isang barangay sa tabing-dagat", "keluarga nelayan memperbaiki perahu kecil di dekat desa pesisir", "các gia đình ngư dân sửa thuyền nhỏ bên một làng ven biển"],
  },
  "ate-mei-dialysis": {
    title: ["Ate Mei needs dialysis - 12 sessions to stabilize", "Kailangan ni Ate Mei ng dialysis - 12 session para maging stable siya", "Ate Mei butuh cuci darah - 12 sesi agar kondisinya stabil", "Ate Mei cần chạy thận - 12 buổi để ổn định sức khỏe"],
    purpose: ["family-led support for dialysis-related care and clinic access", "suporta mula sa pamilya para sa dialysis care at pagpunta sa clinic", "dukungan dari keluarga untuk perawatan cuci darah dan akses ke klinik", "hỗ trợ do gia đình kêu gọi cho việc điều trị chạy thận và đi lại đến phòng khám"],
    scene: ["a caring family beside an adult patient in a dialysis clinic", "isang pamilyang nag-aalaga sa tabi ng adult na pasyente sa isang dialysis clinic", "keluarga yang mendampingi pasien dewasa di klinik cuci darah", "một gia đình ân cần bên cạnh một bệnh nhân người lớn tại phòng khám chạy thận"],
  },
  "arisan-banjir-jakarta": {
    title: ["Banjir Jakarta Utara - dapur umum untuk 200 keluarga", "Baha sa North Jakarta - community kitchen para sa 200 pamilya", "Banjir Jakarta Utara - dapur umum untuk 200 keluarga", "Lũ lụt Bắc Jakarta - bếp ăn cộng đồng cho 200 gia đình"],
    purpose: ["a North Jakarta community kitchen offering meals after flooding", "community kitchen sa North Jakarta na nagbibigay ng pagkain pagkatapos ng baha", "dapur umum di Jakarta Utara yang menyediakan makanan setelah banjir", "bếp ăn cộng đồng ở Bắc Jakarta phục vụ bữa ăn sau lũ"],
    scene: ["volunteers preparing boxed meals in an Indonesian community kitchen", "mga volunteer na naghahanda ng boxed meals sa isang community kitchen sa Indonesia", "relawan menyiapkan nasi kotak di sebuah dapur umum di Indonesia", "tình nguyện viên chuẩn bị suất ăn hộp trong một bếp ăn cộng đồng ở Indonesia"],
  },
  "barangay-library": {
    title: ["Build a barangay library for 300 kids in Bohol", "Magpatayo ng library sa barangay para sa 300 bata sa Bohol", "Bangun perpustakaan desa untuk 300 anak di Bohol", "Xây thư viện xã cho 300 em nhỏ ở Bohol"],
    purpose: ["books, shelves and welcoming reading space for a community library", "mga libro, shelves at maaliwalas na reading space para sa community library", "buku, rak, dan ruang baca yang nyaman untuk perpustakaan warga", "sách, kệ và góc đọc ấm cúng cho thư viện cộng đồng"],
    scene: ["children reading storybooks inside a bright small community library", "mga batang nagbabasa ng storybooks sa loob ng maliit at maliwanag na community library", "anak-anak membaca buku cerita di perpustakaan komunitas kecil yang terang", "các em nhỏ đọc truyện trong một thư viện cộng đồng nhỏ và sáng sủa"],
  },
  "ofw-family-tuition": {
    title: ["Help Tita Ana keep her three kids in school this term", "Tulungan si Tita Ana na hindi matigil sa pag-aaral ang tatlo niyang anak ngayong term", "Bantu Tita Ana agar tiga anaknya tetap sekolah semester ini", "Giúp Tita Ana để ba con tiếp tục đến trường trong học kỳ này"],
    purpose: ["family support for school costs and learning supplies", "suporta sa pamilya para sa gastos sa school at school supplies", "dukungan untuk keluarga menanggung biaya sekolah dan perlengkapan belajar", "hỗ trợ gia đình lo chi phí đi học và đồ dùng học tập"],
    scene: ["a parent helping three schoolchildren prepare notebooks at home", "isang magulang na tumutulong sa tatlong estudyante na ihanda ang kanilang notebooks sa bahay", "orang tua membantu tiga anak sekolah menyiapkan buku tulis di rumah", "một phụ huynh giúp ba em học sinh chuẩn bị vở ở nhà"],
  },
  "creator-baybayin": {
    title: ["Print 1,000 free Baybayin learning zines", "Mag-print ng 1,000 libreng zine para matuto ng Baybayin", "Cetak 1.000 zine gratis untuk belajar Baybayin", "In 1.000 tập zine học chữ Baybayin miễn phí"],
    purpose: ["printing and sharing handmade Baybayin learning zines", "pag-print at pamimigay ng mga handmade na zine para matuto ng Baybayin", "mencetak dan membagikan zine buatan tangan untuk belajar Baybayin", "in và chia sẻ các tập zine thủ công để học chữ Baybayin"],
    scene: ["a Filipino artist arranging hand-drawn learning zines in a studio", "isang Pilipinong artist na nag-aayos ng mga hand-drawn na zine sa isang studio", "seniman asal Filipina menata zine belajar hasil gambar tangan di sebuah studio", "một nghệ sĩ người Philippines sắp xếp các tập zine vẽ tay trong xưởng vẽ"],
  },
  "cebu-family-home": {
    title: ["A safer home for the Ramos family", "Mas ligtas na bahay para sa pamilya Ramos", "Rumah yang lebih aman untuk keluarga Ramos", "Ngôi nhà an toàn hơn cho gia đình Ramos"],
    purpose: ["repair materials for a safer coastal family home", "mga materyales sa pag-aayos para mas ligtas ang bahay ng pamilya sa tabing-dagat", "bahan perbaikan agar rumah keluarga pesisir lebih aman", "vật liệu sửa chữa để ngôi nhà ven biển của gia đình an toàn hơn"],
    scene: ["a family carrying repair materials toward a modest coastal home", "isang pamilyang nagbubuhat ng mga materyales papunta sa simpleng bahay sa tabing-dagat", "keluarga membawa bahan perbaikan menuju rumah sederhana di pesisir", "một gia đình mang vật liệu sửa chữa đến ngôi nhà giản dị ven biển"],
  },
  "cebu-community-water": {
    title: ["A shared water point for a Cebu neighborhood", "Pampublikong gripo para sa isang komunidad sa Cebu", "Sumber air bersama untuk warga di Cebu", "Điểm lấy nước chung cho một khu phố ở Cebu"],
    purpose: ["a shared neighborhood tap and clean-water containers", "pampublikong gripo at mga lalagyan ng malinis na tubig para sa komunidad", "keran umum dan wadah air bersih untuk warga", "vòi nước chung cho khu phố và các bình chứa nước sạch"],
    scene: ["neighbors installing a shared tap beside clean-water containers", "mga magkakapitbahay na nagkakabit ng pampublikong gripo sa tabi ng mga lalagyan ng malinis na tubig", "warga memasang keran umum di dekat wadah air bersih", "bà con hàng xóm lắp vòi nước chung cạnh các bình nước sạch"],
  },
  "quezon-afterclass": {
    title: ["After-class learning kits in Quezon City", "After-class learning kits sa Quezon City", "Paket belajar sepulang sekolah di Quezon City", "Bộ đồ dùng học tập sau giờ học ở Quezon City"],
    purpose: ["books and learning kits for an after-class neighborhood group", "mga libro at learning kits para sa isang after-class group sa komunidad", "buku dan paket belajar untuk kelompok belajar warga sepulang sekolah", "sách và bộ đồ dùng học tập cho nhóm học sau giờ lên lớp của khu phố"],
    scene: ["children studying together with books at a neighborhood table", "mga batang sabay-sabay na nag-aaral gamit ang mga libro sa isang mesa sa komunidad", "anak-anak belajar bersama dengan buku di sebuah meja di lingkungan rumah", "trẻ em cùng học bài với sách tại một chiếc bàn trong khu phố"],
  },
  "quezon-family-roof": {
    title: ["A dry roof for the Santos family", "Bubong na hindi tumutulo para sa pamilya Santos", "Atap yang tidak bocor untuk keluarga Santos", "Mái nhà không dột cho gia đình Santos"],
    purpose: ["roof panels and practical repairs for a small family home", "mga roof panel at praktikal na pag-aayos para sa maliit na bahay ng pamilya", "panel atap dan perbaikan penting untuk rumah kecil sebuah keluarga", "tấm lợp và những sửa chữa cần thiết cho ngôi nhà nhỏ của gia đình"],
    scene: ["a family inspecting roof panels beside their small urban home", "isang pamilyang tumitingin sa mga roof panel sa tabi ng maliit nilang bahay sa lungsod", "keluarga memeriksa panel atap di dekat rumah kecil mereka di kota", "một gia đình kiểm tra tấm lợp cạnh ngôi nhà nhỏ trong thành phố"],
  },
  "jakarta-river-cleanup": {
    title: ["River clean-up tools for neighborhood volunteers", "Gamit sa paglilinis ng ilog para sa mga volunteer sa komunidad", "Alat bersih-bersih sungai untuk relawan warga", "Dụng cụ dọn rác sông cho tình nguyện viên khu phố"],
    purpose: ["shared gloves, collection tools and river-care sessions", "shared na gloves, pang-collect ng basura at mga session para alagaan ang ilog", "sarung tangan bersama, alat pungut sampah, dan kegiatan rawat sungai", "găng tay dùng chung, dụng cụ nhặt rác và các buổi chăm sóc dòng sông"],
    scene: ["Indonesian neighbors collecting litter along a calm urban river", "mga magkakapitbahay sa Indonesia na namumulot ng basura sa tabi ng tahimik na ilog sa lungsod", "warga Indonesia memungut sampah di tepi sungai kota yang tenang", "những người hàng xóm ở Indonesia nhặt rác dọc một dòng sông yên ả trong thành phố"],
  },
  "jakarta-community-mural": {
    title: ["A neighborhood mural made by local artists", "Mural sa komunidad na gawa ng mga lokal na artist", "Mural kampung karya seniman lokal", "Tranh tường khu dân cư do nghệ sĩ địa phương thực hiện"],
    purpose: ["paint and shared materials for a neighborhood wall mural", "pintura at shared na materyales para sa mural sa pader ng komunidad", "cat dan bahan bersama untuk mural di dinding kampung", "sơn và vật liệu dùng chung cho tranh tường trong khu dân cư"],
    scene: ["young Indonesian artists painting a colorful neighborhood wall mural", "mga batang Indonesian artist na nagpipinta ng makulay na mural sa pader ng komunidad", "seniman muda Indonesia melukis mural warna-warni di tembok kampung", "các nghệ sĩ trẻ Indonesia vẽ tranh tường đầy màu sắc trong khu dân cư"],
  },
  "bohol-health-screening": {
    title: ["A community health-screening day in Bohol", "Health screening day para sa komunidad sa Bohol", "Hari cek kesehatan warga di Bohol", "Ngày khám sàng lọc sức khỏe cộng đồng ở Bohol"],
    purpose: ["a sample neighborhood health-screening and referral day", "isang sample na health screening at referral day sa komunidad", "contoh hari cek kesehatan dan rujukan untuk warga", "ngày khám sàng lọc và chuyển tuyến mẫu trong khu dân cư"],
    scene: ["a nurse checking blood pressure at a rural community clinic", "isang nurse na kumukuha ng blood pressure sa isang community clinic sa probinsya", "perawat memeriksa tekanan darah di klinik komunitas pedesaan", "một điều dưỡng đo huyết áp tại phòng khám cộng đồng ở nông thôn"],
  },
  "bohol-reading-zine": {
    title: ["Reading zines made with Bohol teachers", "Mga reading zine na ginawa kasama ang mga guro sa Bohol", "Zine bacaan yang dibuat bersama guru Bohol", "Tập zine đọc sách làm cùng giáo viên Bohol"],
    purpose: ["teacher-made reading zines and simple illustration supplies", "mga reading zine na gawa ng mga guro at simpleng art supplies", "zine bacaan buatan guru dan alat gambar sederhana", "tập zine đọc do giáo viên tự làm và dụng cụ vẽ minh họa đơn giản"],
    scene: ["teachers folding illustrated reading zines around a wooden table", "mga gurong nagtutupi ng mga may-larawang reading zine sa paligid ng mesang kahoy", "guru-guru melipat zine bacaan bergambar di sekeliling meja kayu", "các giáo viên gấp những tập zine có tranh minh họa quanh chiếc bàn gỗ"],
  },
  "tarlac-storm-packs": {
    title: ["Storm-preparedness packs for Tarlac families", "Storm-ready kits para sa mga pamilya sa Tarlac", "Paket siaga badai untuk keluarga di Tarlac", "Túi phòng chống bão cho các gia đình ở Tarlac"],
    purpose: ["household storm-preparedness packs and essential supplies", "mga storm-ready kit at mahahalagang gamit para sa bawat pamilya", "paket siaga badai untuk rumah tangga dan kebutuhan pokok", "túi phòng chống bão cho hộ gia đình và nhu yếu phẩm"],
    scene: ["volunteers packing flashlights and supplies into emergency bags", "mga volunteer na naglalagay ng flashlight at supplies sa mga emergency bag", "relawan memasukkan senter dan perlengkapan ke tas darurat", "các tình nguyện viên cho đèn pin và đồ dùng vào túi khẩn cấp"],
  },
  "tarlac-school-kits": {
    title: ["School kits for a new term in Tarlac", "School supplies para sa bagong term sa Tarlac", "Paket sekolah untuk semester baru di Tarlac", "Bộ đồ dùng học tập cho học kỳ mới ở Tarlac"],
    purpose: ["backpacks, notebooks and classroom stationery for a school term", "mga backpack, notebook at school supplies para sa isang term", "tas, buku tulis, dan alat tulis kelas untuk satu semester", "ba lô, vở và văn phòng phẩm lớp học cho một học kỳ"],
    scene: ["children receiving colorful backpacks and notebooks outside a classroom", "mga batang tumatanggap ng makukulay na backpack at notebook sa labas ng classroom", "anak-anak menerima tas warna-warni dan buku tulis di luar kelas", "trẻ em nhận ba lô đầy màu sắc và vở bên ngoài lớp học"],
  },
  "manila-medical-transport": {
    title: ["Clinic transport for neighbors in Manila", "Hatid sa clinic para sa mga kapitbahay sa Manila", "Antar-jemput ke klinik untuk warga Manila", "Đưa đón đến phòng khám cho cư dân Manila"],
    purpose: ["accessible transport arrangements for neighborhood clinic visits", "maayos at accessible na sakay para sa pagpapa-checkup ng mga kapitbahay sa clinic", "transportasi yang ramah akses untuk warga yang berobat ke klinik", "phương tiện đưa đón dễ sử dụng để bà con đi khám"],
    scene: ["a volunteer helping an older adult enter a community van", "isang volunteer na tumutulong sa isang senior na sumakay sa community van", "relawan membantu seorang lansia naik ke van komunitas", "một tình nguyện viên giúp người cao tuổi lên xe van cộng đồng"],
  },
  "manila-community-makerspace": {
    title: ["A shared makerspace for Manila neighbors", "Shared makerspace para sa mga kapitbahay sa Manila", "Ruang berkarya bersama untuk warga Manila", "Xưởng sáng tạo chung cho cư dân Manila"],
    purpose: ["shared worktables and hand tools for a neighborhood makerspace", "shared na worktables at hand tools para sa makerspace ng komunidad", "meja kerja dan perkakas tangan bersama untuk ruang berkarya lingkungan", "bàn làm việc và dụng cụ cầm tay dùng chung cho xưởng sáng tạo của khu phố"],
    scene: ["neighbors assembling wooden worktables in a bright shared workshop", "mga magkakapitbahay na nagbubuo ng mga mesang kahoy sa isang maliwanag na shared workshop", "warga merakit meja kerja kayu di bengkel bersama yang terang", "những người hàng xóm lắp bàn làm việc bằng gỗ trong xưởng chung sáng sủa"],
  },
  "cats-recovery": {
    title: ["Clinic recovery for injured cats", "Pagpapagaling sa clinic para sa mga pusang nasugatan", "Pemulihan kucing terluka di klinik", "Điều trị hồi phục cho mèo bị thương"],
    purpose: ["veterinary recovery supplies and foster care for injured cats", "mga gamit sa vet recovery at foster care para sa mga pusang nasugatan", "perlengkapan pemulihan di dokter hewan dan rumah asuh sementara untuk kucing terluka", "vật dụng hồi phục thú y và chăm sóc tạm thời cho mèo bị thương"],
    scene: ["a veterinarian gently examining a recovering cat in a clean clinic", "isang vet na maingat na tumitingin sa pusang nagpapagaling sa malinis na clinic", "dokter hewan memeriksa kucing yang sedang pulih dengan lembut di klinik bersih", "một bác sĩ thú y nhẹ nhàng khám cho mèo đang hồi phục tại phòng khám sạch sẽ"],
  },
  "dogs-rescue-care": {
    title: ["Rescue care and foster supplies for dogs", "Rescue care at foster supplies para sa mga aso", "Perawatan anjing rescue dan perlengkapan rumah asuh", "Chăm sóc cứu hộ và vật dụng nuôi tạm cho chó"],
    purpose: ["rescue-dog care supplies and peaceful foster spaces", "mga gamit sa pag-aalaga ng rescue dogs at tahimik na foster spaces", "perlengkapan rawat anjing rescue dan tempat asuh yang tenang", "vật dụng chăm sóc chó được cứu và không gian nuôi tạm yên bình"],
    scene: ["a volunteer caring for rescued dogs beside a peaceful foster yard", "isang volunteer na nag-aalaga ng mga nasagip na aso sa tabi ng tahimik na foster yard", "relawan merawat anjing rescue di dekat halaman rumah asuh yang tenang", "một tình nguyện viên chăm sóc chó được cứu cạnh sân nuôi tạm yên bình"],
  },
  "shared-animal-shelter": {
    title: ["Repairing a shared animal shelter", "Pag-aayos ng shared animal shelter", "Perbaikan penampungan hewan bersama", "Sửa trạm cứu hộ động vật chung"],
    purpose: ["shelter repairs and shaded kennels for rescued animals", "pag-aayos ng shelter at mga kulungang may lilim para sa mga nasagip na hayop", "perbaikan penampungan dan kandang teduh untuk hewan yang diselamatkan", "sửa trạm cứu hộ và chuồng có mái che cho động vật được cứu"],
    scene: ["shelter volunteers repairing shaded kennels beside calm rescued animals", "mga shelter volunteer na nag-aayos ng mga kulungang may lilim sa tabi ng mga kalmadong nasagip na hayop", "relawan penampungan memperbaiki kandang teduh di dekat hewan-hewan rescue yang tenang", "tình nguyện viên sửa chuồng có mái che bên cạnh những con vật được cứu đang nằm yên"],
  },
  "road-rescue-monthly": {
    title: ["Save street dogs and cats hit by traffic in Yogyakarta", "Sagipin ang mga aso at pusa sa kalye na nasagasaan sa Yogyakarta", "Selamatkan anjing dan kucing jalanan korban tabrakan di Yogyakarta", "Cứu chó mèo đường phố bị xe tông ở Yogyakarta"],
    purpose: ["rescue transport, vet care and recovery space for street dogs and cats hit by traffic in Yogyakarta", "rescue transport, vet care at lugar ng pagpapagaling para sa mga aso at pusang kalye na nasagasaan sa Yogyakarta", "transportasi penyelamatan, perawatan dokter hewan, dan tempat pemulihan untuk anjing dan kucing jalanan korban tabrakan di Yogyakarta", "vận chuyển cứu hộ, chăm sóc thú y và nơi hồi phục cho chó mèo đường phố bị xe tông ở Yogyakarta"],
    scene: ["two rescuers lifting an injured street dog onto a blanket at a Yogyakarta roadside", "dalawang rescuer na nagbubuhat ng sugatang aso sa kalye papunta sa kumot sa gilid ng daan sa Yogyakarta", "dua relawan penyelamat mengangkat anjing jalanan yang terluka ke atas selimut di pinggir jalan Yogyakarta", "hai người cứu hộ nhấc một chú chó đường phố bị thương lên tấm chăn bên lề đường ở Yogyakarta"],
  },
  "orphanage-learning-room": {
    title: ["A learning room for children in care", "Learning room para sa mga batang nasa care home", "Ruang belajar untuk anak-anak di panti asuhan", "Phòng học cho trẻ em ở mái ấm"],
    purpose: ["books and a welcoming learning room for children in care", "mga libro at maaliwalas na learning room para sa mga batang nasa care home", "buku dan ruang belajar yang nyaman untuk anak-anak di panti asuhan", "sách và một phòng học ấm cúng cho trẻ em ở mái ấm"],
    scene: ["care workers arranging books inside a bright children's learning room", "mga caregiver na nag-aayos ng mga libro sa loob ng maliwanag na learning room ng mga bata", "pengasuh menata buku di ruang belajar anak yang terang", "các cô bảo mẫu sắp xếp sách trong phòng học sáng sủa của các em"],
  },
  "elder-home-meals": {
    title: ["Warm meals for an example elder home", "Mainit na pagkain para sa isang sample na home for the aged", "Makanan hangat untuk contoh panti jompo", "Bữa ăn nóng cho một viện dưỡng lão mẫu"],
    purpose: ["warm shared meals and practical support for older neighbors", "mainit na salo-salong pagkain at praktikal na tulong para sa mga senior na kapitbahay", "makan bersama yang hangat dan bantuan praktis untuk warga lansia", "những bữa cơm chung ấm áp và hỗ trợ thiết thực cho các cụ cao tuổi trong khu phố"],
    scene: ["a care volunteer serving warm meals to elders at a dining table", "isang care volunteer na naghahain ng mainit na pagkain sa mga lolo't lola sa hapag-kainan", "relawan pendamping menyajikan makanan hangat untuk para lansia di meja makan", "một tình nguyện viên dọn bữa ăn nóng cho các cụ tại bàn ăn"],
  },
  "community-free-kitchen": {
    title: ["Community free-meal kitchen supplies", "Gamit para sa community kitchen na may libreng pagkain", "Perlengkapan dapur makan gratis untuk warga", "Đồ dùng cho bếp ăn 0 đồng của cộng đồng"],
    purpose: ["supplies and cooking equipment for a community free-meal kitchen", "supplies at gamit sa pagluluto para sa community kitchen na may libreng pagkain", "bahan dan alat masak untuk dapur makan gratis warga", "đồ dùng và dụng cụ nấu ăn cho bếp ăn 0 đồng của cộng đồng"],
    scene: ["neighbors preparing free meals together in a clean community kitchen", "mga magkakapitbahay na sabay-sabay na naghahanda ng libreng pagkain sa malinis na community kitchen", "warga bergotong royong menyiapkan makanan gratis di dapur umum yang bersih", "bà con cùng nhau nấu bữa ăn miễn phí trong căn bếp cộng đồng sạch sẽ"],
  },
  "nek-ijah-monthly": {
    title: ["Help Nek Ijah, 78, who lives alone under a leaking roof", "Tulungan si Nek Ijah, 78, na mag-isang nakatira sa bahay na tumutulo ang bubong", "Bantu Nek Ijah, 78 tahun, yang tinggal sendirian di rumah beratap bocor", "Giúp bà Ijah, 78 tuổi, sống một mình dưới mái nhà dột"],
    purpose: ["staple food, check-ups and roof repairs for a 78-year-old woman living alone in Bandung", "pangunahing pagkain, check-up at pag-aayos ng bubong para sa 78-anyos na lolang mag-isang nakatira sa Bandung", "sembako, pemeriksaan kesehatan, dan perbaikan atap untuk nenek 78 tahun yang tinggal sendirian di Bandung", "thực phẩm thiết yếu, khám sức khỏe và sửa mái nhà cho một cụ bà 78 tuổi sống một mình ở Bandung"],
    scene: ["a volunteer bringing staple groceries to an elderly woman outside her small Bandung home", "isang volunteer na nagdadala ng grocery sa isang lola sa labas ng maliit niyang bahay sa Bandung", "relawan mengantarkan sembako kepada seorang nenek di depan rumah kecilnya di Bandung", "một tình nguyện viên mang thực phẩm thiết yếu đến cho một cụ bà trước ngôi nhà nhỏ của bà ở Bandung"],
  },
  "river-volunteer-kit": {
    title: ["Shared safety kits for river volunteers", "Shared safety kits para sa mga river volunteer", "Paket keselamatan bersama untuk relawan sungai", "Bộ đồ bảo hộ dùng chung cho tình nguyện viên làm sạch sông"],
    purpose: ["shared gloves, collection tools and safety equipment for river volunteers", "shared na gloves, pang-collect ng basura at safety gear para sa mga river volunteer", "sarung tangan bersama, alat pungut sampah, dan perlengkapan keselamatan untuk relawan sungai", "găng tay, dụng cụ nhặt rác và đồ bảo hộ dùng chung cho tình nguyện viên làm sạch sông"],
    scene: ["volunteers sorting gloves and safety vests beside a green river", "mga volunteer na nag-aayos ng gloves at safety vests sa tabi ng luntiang ilog", "relawan memilah sarung tangan dan rompi keselamatan di dekat sungai hijau", "các tình nguyện viên phân loại găng tay và áo phản quang cạnh một dòng sông xanh"],
  },
  "flood-volunteer-logistics": {
    title: ["Flood-response volunteer logistics", "Logistics ng mga volunteer sa pagresponde sa baha", "Logistik relawan tanggap banjir", "Hậu cần cho tình nguyện viên ứng phó lũ"],
    purpose: ["relief-crate transport and organized volunteer logistics in a flood scenario", "paghahatid ng relief crates at maayos na volunteer logistics sa isang flood scenario", "pengangkutan peti bantuan dan logistik relawan yang tertata dalam skenario banjir", "vận chuyển thùng cứu trợ và hậu cần tình nguyện bài bản trong kịch bản lũ lụt"],
    scene: ["volunteers loading relief crates into a van near a shelter", "mga volunteer na nagkakarga ng relief crates sa van malapit sa evacuation center", "relawan memuat peti bantuan ke van di dekat tempat pengungsian", "các tình nguyện viên chất thùng cứu trợ lên xe van gần điểm sơ tán"],
  },
  "forest-fire-volunteer-safety": {
    title: ["Safety supplies for forest-fire volunteers", "Safety supplies para sa mga forest-fire volunteer", "Perlengkapan keselamatan untuk relawan kebakaran hutan", "Đồ bảo hộ cho tình nguyện viên chữa cháy rừng"],
    purpose: ["protective supplies and water-station logistics for trained forest-safety volunteers", "protective gear at logistics ng water station para sa mga trained na forest-safety volunteer", "perlengkapan pelindung dan logistik pos air untuk relawan keselamatan hutan terlatih", "đồ bảo hộ và hậu cần trạm nước cho tình nguyện viên an toàn rừng đã qua đào tạo"],
    scene: ["trained volunteers checking protective supplies at a forest safety station", "mga trained volunteer na tumitingin sa protective gear sa isang forest safety station", "relawan terlatih memeriksa perlengkapan pelindung di pos keselamatan hutan", "các tình nguyện viên đã qua đào tạo kiểm tra đồ bảo hộ tại trạm an toàn rừng"],
  },
  "cebu-boat-repairs": {
    completed: true,
    title: ["Fishing boat repair supplies", "Gamit sa pag-aayos ng bangkang pangisda", "Perlengkapan perbaikan perahu nelayan", "Vật dụng sửa thuyền đánh cá"],
    purpose: ["repair supplies for small fishing boats", "mga gamit sa pag-aayos ng maliliit na bangkang pangisda", "perlengkapan perbaikan untuk perahu nelayan kecil", "vật dụng sửa chữa cho thuyền đánh cá nhỏ"],
    scene: ["repaired small fishing boats lined along a sunny shore", "mga naayos na maliliit na bangkang pangisda na nakahanay sa maaraw na dalampasigan", "perahu nelayan kecil yang telah diperbaiki berjajar di pantai cerah", "những thuyền đánh cá nhỏ đã sửa xếp dọc bờ biển đầy nắng"],
  },
  "cebu-home-rebuild": {
    completed: true,
    title: ["A rebuilt family kitchen", "Kusina ng pamilya na naitayo ulit", "Dapur keluarga yang dibangun kembali", "Bếp gia đình được xây lại"],
    purpose: ["repairs to a modest family kitchen", "pag-aayos ng simpleng kusina ng isang pamilya", "perbaikan dapur sederhana keluarga", "sửa chữa căn bếp giản dị của gia đình"],
    scene: ["a family sharing breakfast inside a freshly repaired modest kitchen", "isang pamilyang sabay-sabay na nag-aalmusal sa simpleng kusina na kaaayos lang", "keluarga sarapan bersama di dapur sederhana yang baru diperbaiki", "một gia đình cùng ăn sáng trong căn bếp giản dị vừa được sửa"],
  },
  "cebu-water-tanks": {
    completed: true,
    title: ["Rainwater tanks for shared use", "Mga rainwater tank na shared ng komunidad", "Tangki air hujan untuk dipakai bersama", "Bồn nước mưa dùng chung"],
    purpose: ["rainwater tanks for shared neighborhood use", "mga rainwater tank na gagamitin ng buong komunidad", "tangki air hujan untuk dipakai bersama oleh warga", "bồn nước mưa dùng chung cho khu dân cư"],
    scene: ["neighbors standing beside newly installed community rainwater tanks", "mga magkakapitbahay na nakatayo sa tabi ng bagong kabit na rainwater tanks ng komunidad", "warga berdiri di dekat tangki air hujan komunitas yang baru dipasang", "những người hàng xóm đứng cạnh bồn nước mưa cộng đồng mới lắp"],
  },
  "quezon-medical-rides": {
    completed: true,
    title: ["Clinic transport for neighbors", "Hatid sa clinic para sa mga kapitbahay", "Antar-jemput ke klinik untuk warga", "Đưa đón đến phòng khám cho cư dân"],
    purpose: ["transport support for routine neighborhood clinic visits", "transport support para sa regular na checkup ng mga kapitbahay sa clinic", "bantuan transportasi untuk warga yang rutin berobat ke klinik", "hỗ trợ đi lại để bà con khám định kỳ tại phòng khám"],
    scene: ["a family returning from a clinic beside a clean transport van", "isang pamilyang pauwi mula sa clinic sa tabi ng malinis na van", "keluarga pulang dari klinik di dekat van angkutan yang bersih", "một gia đình trở về từ phòng khám cạnh xe van sạch sẽ"],
  },
  "quezon-learning-corner": {
    completed: true,
    title: ["A family learning corner", "Learning corner ng pamilya", "Sudut belajar keluarga", "Góc học tập gia đình"],
    purpose: ["books and supplies for a family learning corner", "mga libro at gamit para sa learning corner ng pamilya", "buku dan perlengkapan untuk sudut belajar keluarga", "sách và đồ dùng cho góc học tập gia đình"],
    scene: ["children reading beside neatly arranged books and learning supplies", "mga batang nagbabasa sa tabi ng maayos na nakahanay na libro at school supplies", "anak-anak membaca di dekat buku dan perlengkapan belajar yang tertata rapi", "trẻ em đọc bên cạnh sách và đồ dùng học tập được xếp gọn"],
  },
  "quezon-roof-repair": {
    completed: true,
    title: ["Storm-damaged roof repair", "Pag-aayos ng bubong na sinira ng bagyo", "Perbaikan atap rusak akibat badai", "Sửa mái nhà bị bão làm hỏng"],
    purpose: ["a sturdy roof repair above a small home", "matibay na pag-aayos ng bubong ng isang maliit na bahay", "perbaikan atap yang kokoh di atas rumah kecil", "sửa mái chắc chắn cho một ngôi nhà nhỏ"],
    scene: ["workers finishing a sturdy roof above a modest house", "mga trabahador na tinatapos ang matibay na bubong ng isang simpleng bahay", "pekerja menyelesaikan atap kokoh di atas rumah sederhana", "các thợ hoàn thiện mái chắc chắn cho ngôi nhà giản dị"],
  },
  "jakarta-flood-meals": {
    completed: true,
    title: ["Community meals after flooding", "Pagkain para sa komunidad pagkatapos ng baha", "Makanan untuk warga setelah banjir", "Bữa ăn cho bà con sau lũ"],
    purpose: ["boxed community meals in a flood-recovery scenario", "boxed meals para sa komunidad sa isang flood-recovery scenario", "nasi kotak untuk warga dalam skenario pemulihan pascabanjir", "suất ăn hộp cho bà con trong kịch bản phục hồi sau lũ"],
    scene: ["volunteers handing boxed meals across an Indonesian shelter table", "mga volunteer na nag-aabot ng boxed meals sa mesa ng isang evacuation center sa Indonesia", "relawan membagikan nasi kotak di meja posko pengungsian di Indonesia", "các tình nguyện viên trao suất ăn hộp tại bàn của một điểm sơ tán ở Indonesia"],
  },
  "jakarta-river-tools": {
    completed: true,
    title: ["Shared river-cleanup equipment", "Shared na gamit sa paglilinis ng ilog", "Peralatan bersih sungai bersama", "Thiết bị dọn sông dùng chung"],
    purpose: ["shared gloves and litter-collection tools for volunteers", "shared na gloves at pang-collect ng basura para sa mga volunteer", "sarung tangan bersama dan alat pungut sampah untuk relawan", "găng tay và dụng cụ thu gom rác dùng chung cho tình nguyện viên"],
    scene: ["neighborhood volunteers storing gloves and litter-collection tools", "mga volunteer sa komunidad na nagtatabi ng gloves at pang-collect ng basura", "relawan warga menyimpan sarung tangan dan alat pungut sampah", "tình nguyện viên khu dân cư cất găng tay và dụng cụ thu gom rác"],
  },
  "jakarta-lane-mural": {
    completed: true,
    title: ["A finished neighborhood mural", "Tapos na mural sa komunidad", "Mural kampung yang sudah jadi", "Tranh tường khu dân cư đã hoàn thành"],
    purpose: ["a completed neighborhood wall-mural illustration", "ilustrasyon ng isang tapos nang mural sa pader ng komunidad", "ilustrasi mural di tembok kampung yang sudah jadi", "minh họa tranh tường khu dân cư đã hoàn thành"],
    scene: ["residents admiring a finished colorful mural along a narrow lane", "mga residenteng humahanga sa tapos at makulay na mural sa isang makitid na eskinita", "warga mengagumi mural warna-warni yang sudah jadi di sebuah gang sempit", "cư dân ngắm tranh tường đầy màu sắc đã hoàn thành dọc một ngõ hẹp"],
  },
  "bohol-reading-shelves": {
    completed: true,
    title: ["New shelves for young readers", "Bagong shelves para sa mga batang mambabasa", "Rak baru untuk pembaca cilik", "Kệ sách mới cho độc giả nhỏ tuổi"],
    purpose: ["wooden reading shelves and storybooks for children", "mga kahoy na bookshelf at storybooks para sa mga bata", "rak baca kayu dan buku cerita untuk anak-anak", "kệ sách bằng gỗ và truyện cho trẻ em"],
    scene: ["a teacher arranging storybooks on new wooden library shelves", "isang guro na nag-aayos ng storybooks sa mga bagong kahoy na shelf ng library", "guru menata buku cerita di rak kayu perpustakaan yang baru", "một giáo viên xếp truyện lên kệ gỗ mới của thư viện"],
  },
  "bohol-clinic-day": {
    completed: true,
    title: ["A completed community clinic day", "Tapos na community clinic day", "Hari klinik komunitas yang sudah selesai", "Ngày khám cộng đồng đã hoàn thành"],
    purpose: ["a neighborhood health-screening day in a fictional rural clinic", "isang health screening day para sa komunidad sa isang kathang-isip na clinic sa probinsya", "hari cek kesehatan warga di klinik desa fiktif", "ngày khám sàng lọc cho khu dân cư tại phòng khám nông thôn hư cấu"],
    scene: ["health volunteers chatting with families at a rural clinic", "mga health volunteer na nakikipagkuwentuhan sa mga pamilya sa isang clinic sa probinsya", "relawan kesehatan mengobrol dengan keluarga di klinik desa", "tình nguyện viên y tế trò chuyện với các gia đình tại phòng khám nông thôn"],
  },
  "bohol-story-zines": {
    completed: true,
    title: ["Story zines for school readers", "Story zines para sa mga estudyanteng mambabasa", "Zine cerita untuk murid sekolah", "Tập zine truyện cho học sinh"],
    purpose: ["handmade story zines for school readers", "mga handmade na story zine para sa mga estudyante", "zine cerita buatan tangan untuk murid sekolah", "tập zine truyện tự làm cho học sinh"],
    scene: ["children holding colorful handmade story zines in a classroom", "mga batang may hawak na makukulay na handmade story zine sa classroom", "anak-anak memegang zine cerita buatan tangan berwarna-warni di kelas", "trẻ em cầm những tập zine truyện tự làm đầy màu sắc trong lớp học"],
  },
  "tarlac-school-transport": {
    completed: true,
    title: ["School transport support for siblings", "Tulong sa school service ng magkakapatid", "Bantuan antar-jemput sekolah untuk kakak-adik", "Hỗ trợ đưa đón đến trường cho các anh chị em"],
    purpose: ["school transport arrangements for a fictional family", "school service para sa isang kathang-isip na pamilya", "antar-jemput sekolah untuk keluarga fiktif", "bố trí phương tiện đến trường cho một gia đình hư cấu"],
    scene: ["three schoolchildren waving beside a neighborhood school-transport van", "tatlong estudyanteng kumakaway sa tabi ng school service van sa komunidad", "tiga anak sekolah melambai di dekat van antar-jemput sekolah", "ba học sinh vẫy tay cạnh xe van đưa đón đến trường của khu dân cư"],
  },
  "tarlac-relief-boxes": {
    completed: true,
    title: ["Household storm-relief boxes", "Relief boxes sa bagyo para sa bawat pamilya", "Kotak bantuan badai untuk keluarga", "Thùng cứu trợ bão cho hộ gia đình"],
    purpose: ["storm-relief supply boxes in a fictional community scenario", "mga relief box para sa bagyo sa isang kathang-isip na sitwasyon sa komunidad", "kotak bantuan badai dalam skenario warga fiktif", "thùng vật dụng cứu trợ bão trong kịch bản cộng đồng hư cấu"],
    scene: ["families receiving neatly packed relief boxes at a community center", "mga pamilyang tumatanggap ng maayos na naka-pack na relief box sa community center", "keluarga menerima kotak bantuan yang dikemas rapi di pusat komunitas", "các gia đình nhận thùng cứu trợ được đóng gọn tại trung tâm cộng đồng"],
  },
  "tarlac-classroom-kits": {
    completed: true,
    title: ["Classroom stationery kits delivered", "Naihatid na ang mga classroom supply kit", "Paket alat tulis kelas sudah tersalurkan", "Bộ văn phòng phẩm lớp học đã được giao"],
    purpose: ["classroom notebooks and stationery kit illustrations", "mga ilustrasyon ng notebook at classroom supply kit", "ilustrasi buku tulis kelas dan paket alat tulis", "minh họa vở và bộ văn phòng phẩm lớp học"],
    scene: ["a teacher distributing notebooks and pencils across classroom desks", "isang gurong namimigay ng notebook at lapis sa mga desk sa classroom", "guru membagikan buku tulis dan pensil di meja kelas", "một giáo viên phát vở và bút chì trên bàn học trong lớp"],
  },
  "manila-baybayin-workshops": {
    completed: true,
    title: ["Community Baybayin learning workshops", "Baybayin workshops para sa komunidad", "Lokakarya belajar Baybayin untuk warga", "Lớp học chữ Baybayin cho cộng đồng"],
    purpose: ["a fictional community Baybayin learning workshop", "isang kathang-isip na Baybayin workshop para sa komunidad", "lokakarya belajar Baybayin fiktif untuk warga", "một lớp học chữ Baybayin hư cấu cho cộng đồng"],
    scene: ["young learners practicing hand-drawn symbols around a workshop table", "mga batang nag-aaral na nagpapraktis gumuhit ng mga simbolo sa paligid ng workshop table", "pelajar muda berlatih menggambar simbol di sekitar meja lokakarya", "các bạn nhỏ tập vẽ ký tự bằng tay quanh bàn học"],
  },
  "manila-clinic-transport": {
    completed: true,
    title: ["A completed clinic-transport example", "Tapos na halimbawa ng hatid sa clinic", "Contoh transportasi klinik yang selesai", "Ví dụ đưa đón đến phòng khám đã hoàn thành"],
    purpose: ["volunteer transport for a fictional neighborhood clinic visit", "hatid ng volunteer para sa isang kathang-isip na pagpapa-checkup sa clinic ng komunidad", "antar-jemput relawan untuk kunjungan klinik warga yang fiktif", "phương tiện tình nguyện cho chuyến khám của khu dân cư hư cấu"],
    scene: ["an older neighbor smiling beside a volunteer at a clinic entrance", "isang senior na kapitbahay na nakangiti sa tabi ng volunteer sa pasukan ng clinic", "warga lansia tersenyum di samping relawan di pintu masuk klinik", "một cư dân cao tuổi mỉm cười cạnh tình nguyện viên ở lối vào phòng khám"],
  },
  "manila-maker-tools": {
    completed: true,
    title: ["Shared maker tools for neighbors", "Shared na maker tools para sa mga kapitbahay", "Perkakas berkarya bersama untuk warga", "Dụng cụ sáng tạo dùng chung cho cư dân"],
    purpose: ["shared hand tools and workstations for neighborhood makers", "shared na hand tools at workstations para sa mga maker sa komunidad", "perkakas tangan dan meja kerja bersama untuk warga yang suka berkarya", "dụng cụ cầm tay và bàn làm việc dùng chung cho người sáng tạo trong khu dân cư"],
    scene: ["neighbors organizing hand tools on a bright workshop wall", "mga magkakapitbahay na nag-aayos ng hand tools sa pader ng maliwanag na workshop", "warga menata perkakas tangan di dinding bengkel yang terang", "những người hàng xóm sắp dụng cụ cầm tay trên tường xưởng sáng sủa"],
  },
  "cats-clinic-recovery": {
    completed: true,
    title: ["Example cat-clinic recovery support", "Halimbawang suporta sa recovery ng mga pusa sa clinic", "Contoh dukungan pemulihan kucing di klinik", "Hỗ trợ hồi phục cho mèo tại phòng khám mẫu"],
    purpose: ["a fictional cat-clinic recovery and foster-support project", "isang kathang-isip na proyekto para sa recovery ng mga pusa sa clinic at foster support", "proyek fiktif pemulihan kucing di klinik dan dukungan rumah asuh sementara", "dự án hư cấu về hồi phục cho mèo tại phòng khám và hỗ trợ nuôi tạm"],
    scene: ["a recovered cat resting comfortably beside a veterinary care volunteer", "isang pusang magaling na at kumportableng nagpapahinga sa tabi ng isang vet volunteer", "kucing yang sudah pulih beristirahat dengan nyaman di dekat relawan perawatan hewan", "một chú mèo đã hồi phục nghỉ ngơi thoải mái cạnh tình nguyện viên chăm sóc thú y"],
  },
  "dogs-foster-homes": {
    completed: true,
    title: ["Example foster homes for rescued dogs", "Halimbawang foster homes para sa mga nasagip na aso", "Contoh rumah asuh untuk anjing rescue", "Nhà nuôi tạm mẫu cho chó được cứu"],
    purpose: ["a fictional foster-home project for rescued dogs", "isang kathang-isip na foster-home project para sa mga nasagip na aso", "proyek rumah asuh fiktif untuk anjing rescue", "dự án nhà nuôi tạm hư cấu cho chó được cứu"],
    scene: ["happy rescued dogs relaxing with volunteers in a sunny foster yard", "masasayang nasagip na aso na nagre-relax kasama ang mga volunteer sa maaraw na foster yard", "anjing-anjing rescue yang ceria bersantai bersama relawan di halaman rumah asuh yang cerah", "những chú chó được cứu vui vẻ thư giãn cùng tình nguyện viên trong sân nuôi tạm đầy nắng"],
  },
  "shelter-kennel-repairs": {
    completed: true,
    title: ["Example animal-shelter kennel repairs", "Halimbawang pag-aayos ng mga kulungan sa animal shelter", "Contoh perbaikan kandang penampungan hewan", "Sửa chuồng tại trạm cứu hộ động vật mẫu"],
    purpose: ["clean kennel repairs in a fictional shared animal shelter", "pag-aayos ng malilinis na kulungan sa isang kathang-isip na shared animal shelter", "perbaikan kandang bersih di penampungan hewan bersama yang fiktif", "sửa chuồng sạch sẽ tại một trạm cứu hộ động vật chung hư cấu"],
    scene: ["volunteers standing beside clean newly repaired animal-shelter kennels", "mga volunteer na nakatayo sa tabi ng malinis at kaaayos lang na mga kulungan sa animal shelter", "relawan berdiri di dekat kandang penampungan hewan yang bersih dan baru diperbaiki", "các tình nguyện viên đứng cạnh những chuồng thú sạch sẽ vừa được sửa tại trạm cứu hộ"],
  },
  "orphanage-book-shelves": {
    completed: true,
    title: ["Example bookshelves for children in care", "Halimbawang bookshelves para sa mga batang nasa care home", "Contoh rak buku untuk anak-anak di panti asuhan", "Kệ sách mẫu cho trẻ em ở mái ấm"],
    purpose: ["bookshelves and reading materials for a fictional children's care home", "mga bookshelf at babasahin para sa isang kathang-isip na care home ng mga bata", "rak buku dan bahan bacaan untuk panti asuhan fiktif", "kệ sách và tài liệu đọc cho mái ấm trẻ em hư cấu"],
    scene: ["a care worker arranging storybooks on colorful learning-room shelves", "isang caregiver na nag-aayos ng storybooks sa makukulay na shelf ng learning room", "pengasuh menata buku cerita di rak ruang belajar berwarna-warni", "một cô bảo mẫu xếp truyện lên những kệ sách nhiều màu trong phòng học"],
  },
  "elder-care-visits": {
    completed: true,
    title: ["Example elder-care visits and meal support", "Halimbawang pagbisita at meal support para sa mga senior", "Contoh kunjungan lansia dan bantuan makan", "Thăm hỏi, hỗ trợ bữa ăn mẫu cho người cao tuổi"],
    purpose: ["care visits and meal support for fictional older neighbors", "mga care visit at meal support para sa kathang-isip na mga senior na kapitbahay", "kunjungan pendampingan dan bantuan makan untuk warga lansia fiktif", "thăm hỏi chăm sóc và hỗ trợ bữa ăn cho các cư dân cao tuổi hư cấu"],
    scene: ["a volunteer sharing tea with elders in a warm common room", "isang volunteer na umiinom ng tsaa kasama ang mga lolo't lola sa maaliwalas na common room", "relawan minum teh bersama para lansia di ruang bersama yang hangat", "một tình nguyện viên ngồi uống trà cùng các cụ trong phòng sinh hoạt ấm cúng"],
  },
  "free-meal-week": {
    completed: true,
    title: ["Example community free-meal week", "Halimbawang isang linggong libreng pagkain sa komunidad", "Contoh sepekan makan gratis warga", "Tuần lễ bữa ăn 0 đồng mẫu"],
    purpose: ["a week of meals in a fictional community kitchen", "isang linggong pagkain sa isang kathang-isip na community kitchen", "makanan selama sepekan di dapur umum fiktif", "một tuần bữa ăn tại một bếp ăn cộng đồng hư cấu"],
    scene: ["community-kitchen volunteers distributing neatly packed lunch boxes", "mga volunteer sa community kitchen na namimigay ng maayos na naka-pack na lunch box", "relawan dapur komunitas membagikan kotak makan siang yang dikemas rapi", "tình nguyện viên bếp cộng đồng phát những hộp cơm trưa được đóng gói gọn gàng"],
  },
  "river-cleanup-round": {
    completed: true,
    title: ["Example volunteer river-cleanup round", "Halimbawang river clean-up ng mga volunteer", "Contoh aksi bersih sungai oleh relawan", "Đợt dọn sông tình nguyện mẫu"],
    purpose: ["a completed river-cleanup round in a fictional volunteer scenario", "isang tapos nang river clean-up sa isang kathang-isip na volunteer scenario", "aksi bersih sungai yang sudah selesai dalam skenario relawan fiktif", "đợt dọn sông đã hoàn thành trong kịch bản tình nguyện hư cấu"],
    scene: ["volunteers carrying collected litter away from a green riverbank", "mga volunteer na nagdadala ng nakolektang basura palayo sa luntiang pampang ng ilog", "relawan membawa sampah yang terkumpul menjauh dari tepi sungai hijau", "các tình nguyện viên mang rác đã thu gom ra khỏi bờ sông xanh"],
  },
  "flood-relief-delivery": {
    completed: true,
    title: ["Example volunteer flood-relief delivery", "Halimbawang paghahatid ng relief sa baha ng mga volunteer", "Contoh penyaluran bantuan banjir oleh relawan", "Chuyến trao cứu trợ lũ mẫu của tình nguyện viên"],
    purpose: ["volunteer relief-box logistics in a fictional flood scenario", "volunteer logistics para sa relief boxes sa isang kathang-isip na flood scenario", "logistik relawan untuk kotak bantuan dalam skenario banjir fiktif", "hậu cần thùng cứu trợ tình nguyện trong kịch bản lũ hư cấu"],
    scene: ["volunteers handing relief boxes to neighbors outside a shelter", "mga volunteer na nag-aabot ng relief boxes sa mga kapitbahay sa labas ng evacuation center", "relawan menyerahkan kotak bantuan kepada warga di luar pengungsian", "các tình nguyện viên trao thùng cứu trợ cho bà con bên ngoài điểm sơ tán"],
  },
  "forest-fire-water-station": {
    completed: true,
    title: ["Example forest-safety water station", "Halimbawang water station para sa forest safety", "Contoh pos air keselamatan hutan", "Trạm nước an toàn rừng mẫu"],
    purpose: ["water-station logistics in a fictional trained-volunteer forest-safety scenario", "logistics ng water station sa isang kathang-isip na forest-safety scenario kasama ang mga trained volunteer", "logistik pos air dalam skenario fiktif keselamatan hutan bersama relawan terlatih", "hậu cần trạm nước trong kịch bản an toàn rừng hư cấu với tình nguyện viên đã qua đào tạo"],
    scene: ["volunteers organizing water containers at a shaded forest-safety station", "mga volunteer na nag-aayos ng mga lalagyan ng tubig sa isang malilim na forest-safety station", "relawan menata wadah air di pos keselamatan hutan yang teduh", "các tình nguyện viên sắp xếp bình nước tại một trạm an toàn rừng có bóng mát"],
  },
} as const satisfies Record<string, AuthoredCause>;

const authoredById = new Map<string, AuthoredCause>(Object.entries(AUTHORED_CAUSES));
const localeIndex: Record<Locale, 0 | 1 | 2 | 3> = { en: 0, tl: 1, id: 2, vi: 3 };
const englishTitleOverrides = new Map([
  ["arisan-banjir-jakarta", "North Jakarta floods - a community kitchen for 200 families"],
]);

function storyFor(purpose: string, locale: Locale): string {
  switch (locale) {
    case "tl": return `Ang kathang-isip na fundraiser na ito sa Circles ay tungkol sa ${purpose}. Gawa-gawa lang ang organizer, ang sitwasyon at ang mga larawang nilikha, para sa isang interactive na demo.\n\nAng ipinapakitang goal, nalikom na halaga, bilang ng contributors, mga petsa at progress updates ay mga sintetikong halimbawa. Hindi ito mga tala ng aktuwal na donasyon, na-verify na pagkakakilanlan o naihatid na tulong.\n\nHiwalay na ipinapakita ang mungkahing bahagi para sa operasyon ng organizer at ang bahagi para sa beneficiary. Walang kontrata sa pagbabayad o alokasyon ang prototype na ito, at wala itong itinatakdang bayad sa platform.`;
    case "id": return `Galang dana fiktif di Circles ini menggambarkan ${purpose}. Penggalang dana, situasi, dan gambar yang dihasilkan semuanya dibuat untuk demo interaktif.\n\nTarget, jumlah terkumpul, jumlah donatur, tanggal, dan kabar progres yang ditampilkan adalah contoh sintetis. Semua ini bukan catatan donasi aktual, identitas terverifikasi, atau bantuan yang telah disalurkan.\n\nUsulan porsi untuk operasional penggalang dana ditampilkan terpisah dari bagian penerima manfaat. Prototipe ini tidak memiliki kontrak pembayaran atau alokasi dan tidak menetapkan biaya platform.`;
    case "vi": return `Mục đích gây quỹ hư cấu này của Circles minh họa ${purpose}. Người tổ chức, hoàn cảnh và hình ảnh được tạo đều là giả định, dùng cho một bản demo tương tác.\n\nMục tiêu, số tiền đã quyên góp, số người ủng hộ, ngày tháng và cập nhật tiến độ hiển thị ở đây đều là ví dụ mô phỏng. Đây không phải hồ sơ quyên góp thực tế, danh tính đã xác minh hay viện trợ đã bàn giao.\n\nKhoản phân bổ đề xuất cho chi phí vận hành của người tổ chức được hiển thị riêng với phần dành cho người thụ hưởng. Bản thử nghiệm này không có hợp đồng thanh toán hoặc phân bổ và không xác lập phí nền tảng.`;
    default: return `This fictional Circles cause explores ${purpose}. The organizer, circumstances and generated imagery are invented for an interactive demonstration.\n\nThe displayed goal, raised amount, contributor count, dates and progress updates are synthetic examples. They are not records of actual donations, verified identity or delivered aid.\n\nA proposed organizer-operations allocation is shown separately from the beneficiary share. This prototype has no payment or allocation contract and establishes no platform fee.`;
  }
}

const SUMMARY_PREFIX: AuthoredText = ["Fictional example: ", "Kathang-isip na halimbawa: ", "Contoh fiktif: ", "Ví dụ hư cấu: "];
function sceneAlt(scene: string, locale: Locale): string {
  switch (locale) {
    case "tl": return `Ilustrasyong gawa ng AI: ${scene}; kathang-isip na demo, hindi na-verify na ebidensya`;
    case "id": return `Ilustrasi buatan AI: ${scene}; demo fiktif, bukan bukti terverifikasi`;
    case "vi": return `Ảnh minh họa do AI tạo: ${scene}; bản demo hư cấu, không phải bằng chứng đã xác minh`;
    default: return `Generated illustrative scene of ${scene}; fictional demo, not verified evidence`;
  }
}

const COVER_CAPTION: AuthoredText = [
  "AI concept cover. Fictional cause, not documentary evidence.",
  "Konseptong cover na gawa ng AI. Kathang-isip na fundraiser, hindi totoong dokumentasyon.",
  "Sampul konsep AI. Galang dana fiktif, bukan bukti dokumentasi.",
  "Ảnh bìa minh họa bằng AI. Mục đích gây quỹ hư cấu, không phải ảnh tư liệu thật.",
];
const RELATED_CAPTION: AuthoredText = [
  "Related AI concept scene. Not a photo of this cause or proof of delivery.",
  "Kaugnay na konseptong eksena na gawa ng AI. Hindi litrato ng fundraiser na ito o proof na naihatid ang tulong.",
  "Adegan konsep AI terkait. Bukan foto galang dana ini atau bukti penyaluran.",
  "Cảnh minh họa AI liên quan. Không phải ảnh của mục đích gây quỹ này hay bằng chứng đã bàn giao.",
];
const CUSTOM_GALLERY = new Map<string, { alt: AuthoredText; caption: AuthoredText }>([
  ["/circles/generated/tino-relief.png", {
    alt: ["AI-generated fishing families repairing boats in a fictional Cebu coastal village, not verified evidence", "Larawang gawa ng AI: mga pamilyang mangingisda na nag-aayos ng bangka sa isang kathang-isip na barangay sa tabing-dagat ng Cebu, hindi na-verify na ebidensya", "Gambar AI keluarga nelayan memperbaiki perahu di kampung pesisir Cebu yang fiktif, bukan bukti terverifikasi", "Ảnh do AI tạo: các gia đình ngư dân sửa thuyền tại một làng ven biển Cebu hư cấu, không phải bằng chứng đã xác minh"],
    caption: COVER_CAPTION,
  }],
  ["/circles/generated/tino-relief-materials.png", {
    alt: ["AI-generated adult volunteers checking nets, timber and tools at a fictional Cebu shoreline workspace, not verified evidence", "Larawang gawa ng AI: mga adult volunteer na tumitingin sa lambat, kahoy at gamit sa isang kathang-isip na workspace sa tabing-dagat ng Cebu, hindi na-verify na ebidensya", "Gambar AI relawan dewasa memeriksa jaring, kayu, dan perkakas di area kerja pesisir Cebu yang fiktif, bukan bukti terverifikasi", "Ảnh do AI tạo: tình nguyện viên người lớn kiểm tra lưới, gỗ và dụng cụ tại khu làm việc ven biển Cebu hư cấu, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: repair materials and preparation. Not an actual cause photo or receipt.", "Konsepto ng AI: mga materyales sa pag-aayos at paghahanda. Hindi totoong litrato ng fundraiser o resibo.", "Konsep AI: bahan perbaikan dan persiapan. Bukan foto asli galang dana atau tanda terima.", "Ý tưởng AI: vật liệu sửa chữa và khâu chuẩn bị. Không phải ảnh thật hay biên nhận của mục đích này."],
  }],
  ["/circles/generated/tino-relief-shore.png", {
    alt: ["AI-generated volunteers testing a wooden boat near a fictional Cebu shore, not verified evidence", "Larawang gawa ng AI: mga volunteer na sinusubukan ang bangkang kahoy malapit sa isang kathang-isip na baybayin ng Cebu, hindi na-verify na ebidensya", "Gambar AI relawan mencoba perahu kayu di dekat pantai Cebu yang fiktif, bukan bukti terverifikasi", "Ảnh do AI tạo: tình nguyện viên chạy thử thuyền gỗ gần một bờ biển Cebu hư cấu, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: intended coastal livelihood support. Not verified delivery evidence.", "Konsepto ng AI: planong suporta sa kabuhayan sa tabing-dagat. Hindi na-verify na ebidensya na naihatid ang tulong.", "Konsep AI: rencana dukungan nafkah warga pesisir. Bukan bukti penyaluran terverifikasi.", "Ý tưởng AI: hỗ trợ sinh kế ven biển dự kiến. Không phải bằng chứng bàn giao đã xác minh."],
  }],
  ["/circles/generated/nek-ijah-monthly.png", {
    alt: ["AI-generated volunteer bringing rice, cooking oil and eggs to an elderly woman outside her small Bandung home, not verified evidence", "Larawang gawa ng AI: isang volunteer na nagdadala ng bigas, mantika at itlog sa isang lola sa labas ng maliit niyang bahay sa Bandung, hindi na-verify na ebidensya", "Gambar AI relawan mengantarkan beras, minyak goreng, dan telur kepada seorang nenek di depan rumah kecilnya di Bandung, bukan bukti terverifikasi", "Ảnh do AI tạo về một tình nguyện viên mang gạo, dầu ăn và trứng đến cho một cụ bà trước ngôi nhà nhỏ của bà ở Bandung, không phải bằng chứng đã xác minh"],
    caption: COVER_CAPTION,
  }],
  ["/circles/generated/nek-ijah-monthly-health.png", {
    alt: ["AI-generated community health worker checking an elderly woman with a stethoscope during a home visit, not verified evidence", "Larawang gawa ng AI: isang community health worker na nagche-check sa isang lola gamit ang stethoscope habang nasa home visit, hindi na-verify na ebidensya", "Gambar AI kader kesehatan memeriksa seorang nenek dengan stetoskop saat kunjungan rumah, bukan bukti terverifikasi", "Ảnh do AI tạo về một nhân viên y tế cộng đồng dùng ống nghe khám cho một cụ bà trong buổi thăm nhà, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: a health check-up at home. Not an actual cause photo or receipt.", "Konsepto ng AI: health check-up sa bahay. Hindi totoong litrato ng fundraiser o resibo.", "Konsep AI: cek kesehatan di rumah. Bukan foto asli galang dana atau tanda terima.", "Ý tưởng AI: khám sức khỏe tại nhà. Không phải ảnh thật hay biên nhận của mục đích này."],
  }],
  ["/circles/generated/nek-ijah-monthly-repair.png", {
    alt: ["AI-generated volunteers replacing roof tiles and repainting the wall of an elderly woman's home, not verified evidence", "Larawang gawa ng AI: mga volunteer na nagpapalit ng tisa sa bubong at nagpipintura ulit ng pader ng bahay ng isang lola, hindi na-verify na ebidensya", "Gambar AI relawan mengganti genteng dan mengecat ulang dinding rumah seorang nenek, bukan bukti terverifikasi", "Ảnh do AI tạo về các tình nguyện viên thay ngói và sơn lại tường nhà của một cụ bà, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: intended home repairs. Not verified delivery evidence.", "Konsepto ng AI: planong pag-aayos ng bahay. Hindi na-verify na ebidensya na naihatid ang tulong.", "Konsep AI: rencana perbaikan rumah. Bukan bukti penyaluran terverifikasi.", "Ý tưởng AI: dự kiến sửa nhà. Không phải bằng chứng bàn giao đã xác minh."],
  }],
  ["/circles/generated/road-rescue-monthly.png", {
    alt: ["AI-generated rescuers lifting an injured street dog onto a blanket at a Yogyakarta roadside, not verified evidence", "Larawang gawa ng AI: mga rescuer na nagbubuhat ng sugatang aso sa kalye papunta sa kumot sa gilid ng daan sa Yogyakarta, hindi na-verify na ebidensya", "Gambar AI relawan penyelamat mengangkat anjing jalanan yang terluka ke atas selimut di pinggir jalan Yogyakarta, bukan bukti terverifikasi", "Ảnh do AI tạo về những người cứu hộ nhấc một chú chó đường phố bị thương lên tấm chăn bên lề đường ở Yogyakarta, không phải bằng chứng đã xác minh"],
    caption: COVER_CAPTION,
  }],
  ["/circles/generated/road-rescue-monthly-vet.png", {
    alt: ["AI-generated veterinarian wrapping a splint on a street cat's leg while a volunteer steadies it, not verified evidence", "Larawang gawa ng AI: isang vet na naglalagay ng splint sa binti ng pusang kalye habang hinahawakan ito ng isang volunteer, hindi na-verify na ebidensya", "Gambar AI dokter hewan memasang bidai di kaki kucing jalanan sementara relawan menenangkannya, bukan bukti terverifikasi", "Ảnh do AI tạo về bác sĩ thú y nẹp chân cho một chú mèo đường phố trong khi tình nguyện viên giữ nó, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: vet treatment after a rescue. Not an actual cause photo or receipt.", "Konsepto ng AI: gamutan ng vet pagkatapos ng rescue. Hindi totoong litrato ng fundraiser o resibo.", "Konsep AI: perawatan dokter hewan setelah penyelamatan. Bukan foto asli galang dana atau tanda terima.", "Ý tưởng AI: điều trị thú y sau khi cứu hộ. Không phải ảnh thật hay biên nhận của mục đích này."],
  }],
  ["/circles/generated/road-rescue-monthly-recovery.png", {
    alt: ["AI-generated rescued dog with a leg cast resting in a shelter yard as a volunteer offers food, not verified evidence", "Larawang gawa ng AI: isang nasagip na asong naka-cast ang binti na nagpapahinga sa bakuran ng shelter habang inaabutan ng pagkain ng volunteer, hindi na-verify na ebidensya", "Gambar AI anjing yang diselamatkan dengan gips di kaki beristirahat di halaman penampungan sementara relawan memberinya makan, bukan bukti terverifikasi", "Ảnh do AI tạo về một chú chó được cứu bó bột ở chân đang nghỉ trong sân trạm cứu hộ khi tình nguyện viên đưa thức ăn, không phải bằng chứng đã xác minh"],
    caption: ["AI concept: intended recovery care. Not verified delivery evidence.", "Konsepto ng AI: planong pag-aalaga habang nagpapagaling. Hindi na-verify na ebidensya na naihatid ang tulong.", "Konsep AI: rencana perawatan pemulihan. Bukan bukti penyaluran terverifikasi.", "Ý tưởng AI: chăm sóc hồi phục dự kiến. Không phải bằng chứng bàn giao đã xác minh."],
  }],
]);

function galleryDisplay(photo: CircleGalleryPhoto, circleId: string, locale: Locale): CircleGalleryPhoto {
  const index = localeIndex[locale];
  // Own-photo galleries (seed CUSTOM_GALLERIES) are named after their circle ID.
  const special = photo.src.startsWith(`/circles/generated/${circleId}`) ? CUSTOM_GALLERY.get(photo.src) : undefined;
  if (special) {
    return photo.alt === special.alt[0] && photo.caption === special.caption[0]
      ? { ...photo, alt: special.alt[index], caption: special.caption[index] } : photo;
  }
  const sceneId = /^\/circles\/generated\/([a-z0-9-]+)\.png$/.exec(photo.src)?.[1];
  const scene = sceneId ? authoredById.get(sceneId) : undefined;
  const caption = photo.caption === COVER_CAPTION[0] ? COVER_CAPTION : photo.caption === RELATED_CAPTION[0] ? RELATED_CAPTION : undefined;
  if (!scene || !caption || photo.alt !== sceneAlt(scene.scene[0], "en")) return photo;
  return { ...photo, alt: sceneAlt(scene.scene[index], locale), caption: caption[index] };
}

const UPDATE_TITLES: Record<CircleUpdate["kind"], AuthoredText> = {
  milestone: ["Example planning milestone", "Halimbawang milestone sa pagpaplano", "Contoh tahap perencanaan", "Mốc kế hoạch mẫu"],
  spend: ["Example spending breakdown", "Halimbawang breakdown ng gastos", "Contoh rincian pengeluaran", "Bảng chi tiêu mẫu"],
  delivery: ["Example delivery progress", "Halimbawang progress ng paghahatid", "Contoh progres penyaluran", "Tiến độ bàn giao mẫu"],
};
const COMPLETED_UPDATE_TITLE: AuthoredText = ["Example completion and delivery", "Halimbawang pagtatapos at paghahatid", "Contoh penyelesaian dan penyaluran", "Hoàn thành và bàn giao mẫu"];
const UPDATE_PROOF: Record<CircleUpdate["kind"], AuthoredText> = {
  milestone: ["Synthetic planning note, not verified proof", "Sintetikong planning note, hindi na-verify na proof", "Catatan perencanaan sintetis, bukan bukti terverifikasi", "Ghi chú kế hoạch mô phỏng, không phải bằng chứng đã xác minh"],
  spend: ["Related AI illustration and synthetic expense, not a payment receipt", "Kaugnay na AI illustration at sintetikong gastos, hindi resibo ng bayad", "Ilustrasi AI terkait dan pengeluaran sintetis, bukan tanda terima pembayaran", "Minh họa AI liên quan và chi phí mô phỏng, không phải biên nhận thanh toán"],
  delivery: ["Related generated illustration, not verified delivery evidence", "Kaugnay na ilustrasyong gawa ng AI, hindi na-verify na ebidensya ng paghahatid", "Ilustrasi buatan AI terkait, bukan bukti penyaluran terverifikasi", "Minh họa do AI tạo liên quan, không phải bằng chứng bàn giao đã xác minh"],
};

function updateBody(kind: CircleUpdate["kind"], spec: AuthoredCause, locale: Locale): string {
  const purpose = spec.purpose[localeIndex[locale]];
  if (locale === "tl") {
    if (kind === "milestone") return `Kathang-isip na demo update: inilatag ng sample organizer ang plano para sa ${purpose}. Gawa-gawa lang ang mga pangalan, progress at konsultasyon; walang totoong proyekto o bayad na nangyari.`;
    if (kind === "spend") return `Kathang-isip na demo update: ipinapakita ng sample na budget line kung paano puwedeng itala ang mga materyales at praktikal na suporta para sa ${purpose}. Sintetiko ang ipinapakitang gastos; walang perang nailipat at walang resibong na-verify.`;
    return `Kathang-isip na demo update: ipinapakita ng ilustrasyong gawa ng AI ang inaasahang tulong ng ${purpose}. ${spec.completed ? "Sa demo history lang ang status na tapos na." : "Bukas pa ang sample fundraiser na ito sa demo."} Walang totoong paghahatid, beneficiary o donation na na-verify.`;
  }
  if (locale === "id") {
    if (kind === "milestone") return `Kabar demo fiktif: penggalang dana contoh memaparkan rencana untuk ${purpose}. Nama, progres, dan konsultasi hanya karangan; tidak ada proyek atau pembayaran nyata yang dibuat.`;
    if (kind === "spend") return `Kabar demo fiktif: contoh pos anggaran ini menunjukkan cara mencatat bahan dan dukungan praktis untuk ${purpose}. Pengeluaran yang ditampilkan hanya sintetis; tidak ada dana yang berpindah dan tidak ada tanda terima yang diverifikasi.`;
    return `Kabar demo fiktif: gambar buatan AI ini menggambarkan manfaat yang direncanakan dari ${purpose}. ${spec.completed ? "Status selesai ini hanya ada di riwayat demo." : "Galang dana contoh ini masih dibuka di demo."} Belum ada penyaluran, penerima manfaat, atau donasi nyata yang diverifikasi.`;
  }
  if (locale === "vi") {
    if (kind === "milestone") return `Cập nhật demo hư cấu: người tổ chức mẫu trình bày kế hoạch cho ${purpose}. Tên, tiến độ và các buổi trao đổi đều là hư cấu; chưa có dự án hay khoản thanh toán thực tế nào.`;
    if (kind === "spend") return `Cập nhật demo hư cấu: dòng ngân sách minh họa cho thấy cách ghi lại vật liệu và hỗ trợ thiết thực cho ${purpose}. Khoản chi hiển thị chỉ là mô phỏng; không có tiền được chuyển và không có biên nhận nào được xác minh.`;
    return `Cập nhật demo hư cấu: ảnh minh họa do AI tạo cho thấy lợi ích dự kiến của ${purpose}. ${spec.completed ? "Trạng thái hoàn thành này chỉ có trong lịch sử demo." : "Mục đích mẫu này vẫn đang mở trong bản demo."} Chưa xác minh việc bàn giao thực tế, người thụ hưởng hay khoản quyên góp nào.`;
  }
  if (kind === "milestone") return `Fictional demo update: the sample organizer outlines a proposal for ${purpose}. Names, progress and consultation are invented; no actual project or payment is established.`;
  if (kind === "spend") return `Fictional demo update: an illustrative budget line shows how materials and practical support for ${purpose} could be recorded. The displayed expense is synthetic; no funds moved and no receipt was verified.`;
  return `Fictional demo update: the generated scene illustrates the intended benefit of ${purpose}. ${spec.completed ? "This completed status belongs only to the demo history." : "This sample cause remains open in the demo."} No real delivery, beneficiary or donation has been verified.`;
}

function updateDisplay(update: CircleUpdate, circleId: string, spec: AuthoredCause, locale: Locale): CircleUpdate {
  const title = update.kind === "delivery" && spec.completed ? COMPLETED_UPDATE_TITLE : UPDATE_TITLES[update.kind];
  const proof = UPDATE_PROOF[update.kind];
  if (!title || !proof || update.id !== `${circleId}-${update.kind}` || update.title !== title[0]
    || update.body !== updateBody(update.kind, spec, "en") || update.proofLabel !== proof[0]) return update;
  return { ...update, title: title[localeIndex[locale]], body: updateBody(update.kind, spec, locale), proofLabel: proof[localeIndex[locale]] };
}

function originalContent(circle: Circle): CircleDisplayContent {
  return { title: circle.title, summary: circle.summary, story: circle.story, updates: circle.updates, gallery: circle.gallery, imageAlt: circle.imageAlt };
}

/** Display copy only. Never replace the title stored in a D4 contract or draft.
 * A known ID alone is insufficient: both authored title and story must match,
 * and circles created in the current session must always retain their text.
 */
export function circleDisplayContent(circle: Circle, locale: Locale): CircleDisplayContent {
  const original = originalContent(circle);
  if (circle.ephemeral) return original;
  const spec = authoredById.get(circle.id);
  if (!spec || circle.title !== spec.title[0] || circle.story !== storyFor(spec.purpose[0], "en")) return original;
  if (locale === "en") return { ...original, title: englishTitleOverrides.get(circle.id) ?? circle.title };
  const index = localeIndex[locale];
  return {
    title: spec.title[index],
    summary: circle.summary === `${SUMMARY_PREFIX[0]}${spec.purpose[0]}.` ? `${SUMMARY_PREFIX[index]}${spec.purpose[index]}.` : circle.summary,
    story: storyFor(spec.purpose[index], locale),
    imageAlt: circle.imageAlt === sceneAlt(spec.scene[0], "en") ? sceneAlt(spec.scene[index], locale) : circle.imageAlt,
    updates: circle.updates?.map(update => updateDisplay(update, circle.id, spec, locale)),
    gallery: circle.gallery?.map(photo => galleryDisplay(photo, circle.id, locale)),
  };
}

/** For callers that have already validated a trusted canonical catalog ID.
 * This helper must not infer associations from a contract or user title.
 */
export function circleDisplayTitle(circleId: string, locale: Locale): string | undefined {
  const spec = authoredById.get(circleId);
  return spec ? (locale === "en" ? englishTitleOverrides.get(circleId) ?? spec.title[0] : spec.title[localeIndex[locale]]) : undefined;
}
