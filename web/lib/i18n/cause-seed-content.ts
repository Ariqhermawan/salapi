import type { Locale } from "./config";
import { disasterShowcase, showcaseLocale } from "../disaster-showcase.ts";

/**
 * Authored translations of the example causes Salapi seeded on Testnet from `scripts/seed/causes.json` (English, on
 * chain). Not a translation service for organizer content: a cause a real organizer creates is shown as written.
 *
 * A seeded cause is known by its deployment and campaign id (read on chain, 7 Dec 2026) AND its exact English title.
 * The text is replaced only when both match, so a later cause that reuses an id with other text keeps its own text.
 * English returns the on-chain text unchanged. Numbers, names and places are kept exactly as in the English.
 */

type SeedText = Readonly<{ title: string; summary: string; story: string; location: string; stages: readonly string[] }>;

export const SEED_CAUSE_CONTENT = {
  "lombok-solar-lamps": {
    en: {
      title: "Solar lamps for a dark village lane in Central Lombok",
      summary: "Twelve solar lamps will light the 800-metre lane that 46 families walk every night to reach the main road.",
      story: "Twelve solar lamps will light the 800-metre lane that 46 families walk every night to reach the main road. I coordinate the youth group in our hamlet in Central Lombok, and since the old wooden poles fell in the last rainy season the lane has been completely dark. Mothers come back from the market after sunset with phone torches, children walk to their evening study group in pairs, and two neighbours fell into the drainage ditch in October.\n\nThe money buys exactly this: 12 all-in-one solar street lamps at $85 each ($1,020), 12 galvanised poles at $25 each ($300), and cement, sand and bolts for the footings ($130). Total $1,450. Our youth group digs and pours the footings ourselves over two weekends, so there is no labour cost.\n\nTimeline: the lamps are ordered from a supplier in Mataram the week funding closes, arrive in about ten days, and go up over the following two weekends.\n\nProof: I will upload the supplier's invoice, a photo of each pole with its number painted on, and a night photo of the lit lane. The funds stay in escrow until donors rate that proof.",
      location: "Central Lombok, West Nusa Tenggara, Indonesia",
      stages: [],
    },
    tl: {
      title: "Solar lamps para sa madilim na daan sa Central Lombok",
      summary: "Labindalawang solar lamp ang magbibigay-liwanag sa 800 metrong daan na nilalakad gabi-gabi ng 46 na pamilya papunta sa main road.",
      story: "Labindalawang solar lamp ang magbibigay-liwanag sa 800 metrong daan na nilalakad gabi-gabi ng 46 na pamilya papunta sa main road. Ako ang nagko-coordinate ng youth group sa aming hamlet sa Central Lombok, at mula nang bumagsak ang mga lumang posteng kahoy noong nakaraang tag-ulan, tuluyan nang madilim ang daan. Umuuwi ang mga nanay galing palengke pagkalubog ng araw na flashlight ng phone lang ang ilaw, magkapares na naglalakad ang mga bata papunta sa evening study group nila, at dalawang kapitbahay na ang nahulog sa kanal noong October.\n\nDito eksaktong mapupunta ang pera: 12 all-in-one solar street lamp na $85 bawat isa ($1,020), 12 galvanised na poste na $25 bawat isa ($300), at semento, buhangin at bolts para sa pundasyon ($130). Kabuuan: $1,450. Kami mismo sa youth group ang maghuhukay at magbubuhos ng pundasyon sa loob ng dalawang weekend, kaya walang gastos sa labor.\n\nTimeline: oorderin ang mga lamp sa isang supplier sa Mataram sa linggong magsara ang funding, darating ito sa loob ng mga sampung araw, at ikakabit sa sumunod na dalawang weekend.\n\nProof: Ia-upload ko ang invoice ng supplier, litrato ng bawat poste na may nakapintang numero, at litrato sa gabi ng naiilawang daan. Nasa escrow ang pondo hanggang ma-rate ng mga donor ang proof na iyon.",
      location: "Central Lombok, West Nusa Tenggara, Indonesia",
      stages: [],
    },
    id: {
      title: "Lampu surya untuk gang gelap di desa Lombok Tengah",
      summary: "Dua belas lampu tenaga surya akan menerangi gang sepanjang 800 meter yang dilewati 46 keluarga setiap malam menuju jalan utama.",
      story: "Dua belas lampu tenaga surya akan menerangi gang sepanjang 800 meter yang dilewati 46 keluarga setiap malam menuju jalan utama. Aku koordinator karang taruna di dusun kami di Lombok Tengah, dan sejak tiang-tiang kayu yang lama roboh di musim hujan kemarin, gang ini gelap gulita. Ibu-ibu pulang dari pasar setelah magrib pakai senter HP, anak-anak berangkat ke kelompok belajar malam berdua-dua, dan dua tetangga kami jatuh ke selokan bulan Oktober lalu.\n\nDananya dipakai persis untuk ini: 12 lampu jalan tenaga surya all-in-one seharga $85 per unit ($1,020), 12 tiang galvanis seharga $25 per batang ($300), serta semen, pasir, dan baut untuk pondasinya ($130). Total $1,450. Karang taruna kami menggali dan mengecor pondasinya sendiri selama dua akhir pekan, jadi tidak ada biaya tukang.\n\nJadwal: lampu dipesan dari pemasok di Mataram pada minggu galang dana ditutup, tiba sekitar sepuluh hari kemudian, lalu dipasang selama dua akhir pekan berikutnya.\n\nBukti: aku akan mengunggah invoice dari pemasok, foto setiap tiang dengan nomornya yang dicat, dan foto gang yang sudah terang di malam hari. Dana tetap di escrow sampai donatur menilai bukti tersebut.",
      location: "Lombok Tengah, Nusa Tenggara Barat, Indonesia",
      stages: [],
    },
    vi: {
      title: "Đèn năng lượng mặt trời cho con đường tối ở Trung Lombok",
      summary: "Mười hai cây đèn năng lượng mặt trời sẽ thắp sáng con đường 800 mét mà 46 gia đình đi mỗi tối để ra đường lớn.",
      story: "Mười hai cây đèn năng lượng mặt trời sẽ thắp sáng con đường 800 mét mà 46 gia đình đi mỗi tối để ra đường lớn. Mình phụ trách nhóm thanh niên trong xóm ở Trung Lombok, và từ khi mấy cây cột gỗ cũ đổ hồi mùa mưa vừa rồi thì con đường tối om hoàn toàn. Các mẹ đi chợ về sau hoàng hôn phải soi đèn điện thoại, bọn trẻ đi học nhóm buổi tối phải đi theo cặp, và hồi tháng Mười đã có hai người hàng xóm té xuống mương thoát nước.\n\nSố tiền sẽ dùng đúng vào những việc này: 12 đèn đường năng lượng mặt trời loại liền khối, mỗi cây $85 ($1,020), 12 cột mạ kẽm, mỗi cột $25 ($300), cùng xi măng, cát và bu lông để đổ móng ($130). Tổng cộng $1,450. Nhóm thanh niên chúng mình tự đào và đổ móng trong hai cuối tuần, nên không tốn tiền công.\n\nThời gian: đèn được đặt từ một nhà cung cấp ở Mataram ngay trong tuần kết thúc gây quỹ, về tới sau khoảng mười ngày, và được dựng lên trong hai cuối tuần tiếp theo.\n\nBằng chứng: mình sẽ tải lên hóa đơn của nhà cung cấp, ảnh từng cây cột có sơn số, và một tấm ảnh ban đêm của con đường đã sáng đèn. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng đó.",
      location: "Trung Lombok, Tây Nusa Tenggara, Indonesia",
      stages: [],
    },
  },
  "iloilo-waiting-shed": {
    en: {
      title: "A covered waiting shed for our barangay jeepney stop",
      summary: "Our jeepney stop on the national road has no roof, so students and vendors wait in the sun and get soaked when the afternoon rain comes.",
      story: "Our jeepney stop on the national road has no roof, so students and vendors wait in the sun and get soaked when the afternoon rain comes. I am a purok leader in Jaro, Iloilo City, and about 300 people use this stop every morning, including kids from the elementary school down the street and nanays carrying produce to the market.\n\nThe spot is barangay land and the council has approved a simple 3 x 6 metre shed with a bench. The costs from our local hardware quote: steel posts and roof frame $980, long-span roofing sheets $640, concrete footings and floor $520, a wooden bench and paint $260, and welding labour for four days $200. Total $2,600.\n\nTimeline: the welder starts within a week of payout and the work takes about two weeks. Purok volunteers handle the concrete.\n\nProof: I will share the hardware receipts, the welder's signed acknowledgment, and before-and-after photos taken from the same spot. Donors rate that proof before any money is released.",
      location: "Jaro, Iloilo City, Philippines",
      stages: [],
    },
    tl: {
      title: "Waiting shed para sa jeepney stop ng barangay namin",
      summary: "Walang bubong ang jeepney stop namin sa national road, kaya nakabilad sa araw ang mga estudyante at vendor habang naghihintay, at basang-basa sila pag umulan sa hapon.",
      story: "Walang bubong ang jeepney stop namin sa national road, kaya nakabilad sa araw ang mga estudyante at vendor habang naghihintay, at basang-basa sila pag umulan sa hapon. Purok leader ako sa Jaro, Iloilo City, at mga 300 tao ang gumagamit ng stop na ito tuwing umaga, kasama ang mga bata mula sa elementary school sa dulo ng kalye at mga nanay na may bitbit na paninda papuntang palengke.\n\nLupa ng barangay ang puwesto at aprubado na ng council ang simpleng 3 x 6 metrong shed na may bench. Ang gastos ayon sa quote ng hardware dito sa amin: steel posts at roof frame $980, long-span na yero $640, concrete footings at sahig $520, kahoy na bench at pintura $260, at bayad sa welder para sa apat na araw $200. Kabuuan: $2,600.\n\nTimeline: magsisimula ang welder sa loob ng isang linggo pagka-payout at mga dalawang linggo ang trabaho. Ang mga volunteer ng purok ang bahala sa concrete.\n\nProof: Ibabahagi ko ang mga resibo ng hardware, ang pinirmahang acknowledgment ng welder, at before-and-after na litrato na kuha sa parehong puwesto. Ira-rate muna ng mga donor ang proof bago ilabas ang kahit anong pera.",
      location: "Jaro, Iloilo City, Philippines",
      stages: [],
    },
    id: {
      title: "Halte beratap untuk jeepney di barangay kami",
      summary: "Tempat tunggu jeepney kami di jalan nasional tidak punya atap, jadi pelajar dan pedagang menunggu di bawah terik matahari dan basah kuyup saat hujan sore datang.",
      story: "Tempat tunggu jeepney kami di jalan nasional tidak punya atap, jadi pelajar dan pedagang menunggu di bawah terik matahari dan basah kuyup saat hujan sore datang. Aku ketua purok di Jaro, Kota Iloilo, dan sekitar 300 orang memakai tempat tunggu ini setiap pagi, termasuk anak-anak SD di ujung jalan dan para nanay yang membawa hasil kebun ke pasar.\n\nLahannya milik barangay dan dewan barangay sudah menyetujui halte sederhana berukuran 3 x 6 meter lengkap dengan bangku. Rincian biaya dari penawaran toko bangunan setempat: tiang baja dan rangka atap $980, atap spandek panjang $640, pondasi dan lantai cor $520, bangku kayu dan cat $260, serta upah tukang las selama empat hari $200. Total $2,600.\n\nJadwal: tukang las mulai bekerja dalam seminggu setelah dana dicairkan, dan pengerjaannya makan waktu sekitar dua minggu. Relawan purok yang mengurus pengecoran.\n\nBukti: aku akan membagikan nota toko bangunan, tanda terima yang ditandatangani tukang las, serta foto sebelum dan sesudah yang diambil dari titik yang sama. Donatur menilai bukti itu dulu sebelum dana dicairkan.",
      location: "Jaro, Kota Iloilo, Filipina",
      stages: [],
    },
    vi: {
      title: "Mái che chờ xe cho trạm jeepney của barangay chúng mình",
      summary: "Trạm jeepney trên quốc lộ của chúng mình không có mái, nên học sinh và người bán hàng phải chờ dưới nắng và ướt sũng khi mưa chiều đổ xuống.",
      story: "Trạm jeepney trên quốc lộ của chúng mình không có mái, nên học sinh và người bán hàng phải chờ dưới nắng và ướt sũng khi mưa chiều đổ xuống. Mình là tổ trưởng purok ở Jaro, thành phố Iloilo, và mỗi sáng có khoảng 300 người dùng trạm này, trong đó có bọn trẻ trường tiểu học cuối phố và các nanay mang nông sản ra chợ.\n\nKhu đất này thuộc barangay và hội đồng đã duyệt một mái che đơn giản 3 x 6 mét có ghế ngồi. Chi phí theo báo giá của cửa hàng vật liệu gần nhà: cột thép và khung mái $980, tôn lợp khổ dài $640, móng và nền bê tông $520, ghế gỗ và sơn $260, và tiền công hàn trong bốn ngày $200. Tổng cộng $2,600.\n\nThời gian: thợ hàn bắt đầu trong vòng một tuần sau khi giải ngân và công trình mất khoảng hai tuần. Tình nguyện viên trong purok lo phần đổ bê tông.\n\nBằng chứng: mình sẽ chia sẻ hóa đơn vật liệu, giấy xác nhận có chữ ký của thợ hàn, và ảnh trước và sau chụp từ cùng một chỗ. Người quyên góp đánh giá bằng chứng đó trước khi bất kỳ khoản tiền nào được giải ngân.",
      location: "Jaro, thành phố Iloilo, Philippines",
      stages: [],
    },
  },
  "tegal-cataract-surgery": {
    en: {
      title: "Help Bu Ratna get cataract surgery and sew again",
      summary: "Bu Ratna is a widow raising three kids in Tegal by taking in sewing, and a cataract has made it impossible for her to thread a needle since August.",
      story: "Bu Ratna is a widow raising three kids in Tegal by taking in sewing, and a cataract has made it impossible for her to thread a needle since August. I live two houses away and have known her family for twelve years.\n\nHer national health card covers the operation itself at the eye clinic in Semarang, but not the trips, the better lens the doctor recommended, or the weeks she cannot work. This cause covers exactly: the foldable lens upgrade $150, three return bus trips to Semarang for her and her eldest son $60, two nights of lodging near the clinic $40, eye drops and the follow-up check $50, and two weeks of groceries for the kids while she rests $80. Total $380.\n\nTimeline: the surgery is booked for the second week after funding closes, and the follow-up check is one month later.\n\nProof: I will post the clinic's receipt for the lens, the bus tickets, and a photo of Bu Ratna back at her sewing machine, with her permission. The money stays in escrow until donors rate those receipts.",
      location: "Tegal, Central Java, Indonesia",
      stages: [],
    },
    tl: {
      title: "Cataract surgery para makapanahi ulit si Bu Ratna",
      summary: "Balo si Bu Ratna at tumatanggap siya ng tahi para buhayin ang tatlong anak niya sa Tegal, pero dahil sa katarata, hindi na niya maisulot ang sinulid sa karayom mula pa noong August.",
      story: "Balo si Bu Ratna at tumatanggap siya ng tahi para buhayin ang tatlong anak niya sa Tegal, pero dahil sa katarata, hindi na niya maisulot ang sinulid sa karayom mula pa noong August. Dalawang bahay lang ang layo ko sa kanila at labindalawang taon ko nang kilala ang pamilya niya.\n\nSagot ng national health card niya ang mismong operasyon sa eye clinic sa Semarang, pero hindi ang pamasahe, ang mas magandang lens na nirekomenda ng doktor, o ang mga linggong hindi siya makakapagtrabaho. Eksaktong sagot ng cause na ito: upgrade sa foldable lens $150, tatlong balikang bus trip papuntang Semarang para sa kanya at sa panganay niyang anak $60, dalawang gabing tutuluyan malapit sa clinic $40, eye drops at follow-up check $50, at dalawang linggong grocery para sa mga bata habang nagpapahinga siya $80. Kabuuan: $380.\n\nTimeline: naka-book ang surgery sa ikalawang linggo pagsara ng funding, at ang follow-up check ay makalipas ang isang buwan.\n\nProof: Ipo-post ko ang resibo ng clinic para sa lens, ang mga bus ticket, at litrato ni Bu Ratna na nasa sewing machine na ulit, nang may pahintulot niya. Nasa escrow ang pera hanggang ma-rate ng mga donor ang mga resibong iyon.",
      location: "Tegal, Central Java, Indonesia",
      stages: [],
    },
    id: {
      title: "Bantu Bu Ratna operasi katarak dan kembali menjahit",
      summary: "Bu Ratna adalah janda yang menghidupi tiga anak di Tegal dari menerima jahitan, dan sejak Agustus katarak membuatnya tidak bisa lagi memasukkan benang ke jarum.",
      story: "Bu Ratna adalah janda yang menghidupi tiga anak di Tegal dari menerima jahitan, dan sejak Agustus katarak membuatnya tidak bisa lagi memasukkan benang ke jarum. Aku tinggal dua rumah dari rumahnya dan sudah kenal keluarganya selama dua belas tahun.\n\nKartu jaminan kesehatan nasionalnya menanggung biaya operasi di klinik mata di Semarang, tapi tidak menanggung ongkos perjalanan, lensa yang lebih bagus yang disarankan dokter, atau minggu-minggu saat dia tidak bisa bekerja. Galang dana ini menanggung persis: upgrade ke lensa lipat $150, tiga kali bus pulang-pergi ke Semarang untuk dia dan anak sulungnya $60, dua malam penginapan dekat klinik $40, obat tetes mata dan kontrol lanjutan $50, serta belanja dapur dua minggu untuk anak-anak selama dia istirahat $80. Total $380.\n\nJadwal: operasinya dijadwalkan pada minggu kedua setelah galang dana ditutup, dan kontrol lanjutannya sebulan kemudian.\n\nBukti: aku akan mengunggah kuitansi lensa dari klinik, tiket bus, dan foto Bu Ratna kembali di depan mesin jahitnya, atas izinnya. Dana tetap di escrow sampai donatur menilai kuitansi-kuitansi itu.",
      location: "Tegal, Jawa Tengah, Indonesia",
      stages: [],
    },
    vi: {
      title: "Giúp Bu Ratna mổ đục thủy tinh thể để may vá trở lại",
      summary: "Bu Ratna là góa phụ nuôi ba con ở Tegal bằng nghề may thuê, và từ tháng Tám bệnh đục thủy tinh thể khiến cô không xâu nổi kim.",
      story: "Bu Ratna là góa phụ nuôi ba con ở Tegal bằng nghề may thuê, và từ tháng Tám bệnh đục thủy tinh thể khiến cô không xâu nổi kim. Mình ở cách nhà cô hai căn và đã quen gia đình cô mười hai năm nay.\n\nThẻ bảo hiểm y tế quốc gia của cô chi trả cho ca mổ tại phòng khám mắt ở Semarang, nhưng không trả tiền đi lại, loại thủy tinh thể tốt hơn mà bác sĩ khuyên dùng, hay những tuần cô không thể làm việc. Đợt gây quỹ này chi đúng cho: nâng cấp thủy tinh thể mềm gấp được $150, ba chuyến xe buýt khứ hồi đi Semarang cho cô và con trai lớn $60, hai đêm nhà trọ gần phòng khám $40, thuốc nhỏ mắt và lần tái khám $50, và tiền chợ hai tuần cho bọn trẻ trong lúc cô nghỉ ngơi $80. Tổng cộng $380.\n\nThời gian: ca mổ được đặt lịch vào tuần thứ hai sau khi kết thúc gây quỹ, và lần tái khám là một tháng sau đó.\n\nBằng chứng: mình sẽ đăng hóa đơn thủy tinh thể của phòng khám, vé xe buýt, và một tấm ảnh Bu Ratna ngồi lại bên máy may, khi cô đồng ý. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá các hóa đơn đó.",
      location: "Tegal, Trung Java, Indonesia",
      stages: [],
    },
  },
  "hue-physiotherapy": {
    en: {
      title: "Physiotherapy for Minh to walk again after a road accident",
      summary: "Minh is a 34-year-old delivery rider in Huế who broke his left leg and hip when a truck clipped his motorbike in September.",
      story: "Minh is a 34-year-old delivery rider in Huế who broke his left leg and hip when a truck clipped his motorbike in September. The surgery is done and paid for, but the doctors say he needs three months of physiotherapy, three sessions a week, to walk without crutches and go back to work. I teach English at a language centre in Huế and Minh has been my neighbour for three years, so his family asked me to run this and keep every receipt.\n\nIn total: 36 sessions at the hospital's rehabilitation ward at $22 each ($792), taxi rides there and back at about $60 a month ($180), and a knee brace with resistance bands for home exercises in the first month ($108). That is $1,080.\n\nThis is a recurring cause with three stages, so donors can see each month's proof before the next payout. Stage 1 pays for the first month plus the brace, stages 2 and 3 for the next two months.\n\nProof for every stage: the ward's monthly invoice, the taxi receipts, and a short note from his physiotherapist about his progress. Each month's money stays in escrow until donors rate that month's proof.",
      location: "Huế, Vietnam",
      stages: ["Month 1 sessions and brace", "Month 2 sessions", "Month 3 sessions"],
    },
    tl: {
      title: "Physiotherapy para makalakad ulit si Minh matapos maaksidente",
      summary: "Si Minh ay 34 taong gulang na delivery rider sa Huế na nabalian ng kaliwang binti at balakang nang masagi ng truck ang motorbike niya noong September.",
      story: "Si Minh ay 34 taong gulang na delivery rider sa Huế na nabalian ng kaliwang binti at balakang nang masagi ng truck ang motorbike niya noong September. Tapos at bayad na ang surgery, pero sabi ng mga doktor kailangan niya ng tatlong buwang physiotherapy, tatlong session kada linggo, para makalakad nang walang saklay at makabalik sa trabaho. Nagtuturo ako ng English sa isang language centre sa Huế at tatlong taon ko nang kapitbahay si Minh, kaya pinakiusapan ako ng pamilya niya na ako ang mag-handle nito at itabi ang bawat resibo.\n\nKabuuan: 36 na session sa rehabilitation ward ng ospital na $22 bawat isa ($792), taxi papunta at pauwi na mga $60 kada buwan ($180), at knee brace kasama ang resistance bands para sa home exercises sa unang buwan ($108). Lahat-lahat, $1,080.\n\nRecurring cause ito na may tatlong stage, kaya makikita ng mga donor ang proof ng bawat buwan bago ang susunod na payout. Ang Stage 1 ay para sa unang buwan at sa brace, ang stages 2 at 3 para sa sumunod na dalawang buwan.\n\nProof sa bawat stage: ang monthly invoice ng ward, ang mga resibo ng taxi, at maikling note mula sa physiotherapist niya tungkol sa progreso niya. Nasa escrow ang pera ng bawat buwan hanggang ma-rate ng mga donor ang proof ng buwang iyon.",
      location: "Huế, Vietnam",
      stages: ["Buwan 1: mga session at brace", "Buwan 2: mga session", "Buwan 3: mga session"],
    },
    id: {
      title: "Fisioterapi agar Minh bisa jalan lagi setelah kecelakaan",
      summary: "Minh, kurir motor berusia 34 tahun di Huế, patah kaki kiri dan pinggul saat motornya diserempet truk pada bulan September.",
      story: "Minh, kurir motor berusia 34 tahun di Huế, patah kaki kiri dan pinggul saat motornya diserempet truk pada bulan September. Operasinya sudah selesai dan lunas, tapi dokter bilang dia butuh fisioterapi selama tiga bulan, tiga sesi seminggu, supaya bisa berjalan tanpa kruk dan kembali bekerja. Aku mengajar bahasa Inggris di sebuah lembaga kursus di Huế dan Minh sudah jadi tetanggaku selama tiga tahun, jadi keluarganya memintaku mengelola galang dana ini dan menyimpan setiap kuitansi.\n\nRinciannya: 36 sesi di unit rehabilitasi rumah sakit seharga $22 per sesi ($792), ongkos taksi pulang-pergi sekitar $60 sebulan ($180), dan penyangga lutut beserta resistance band untuk latihan di rumah pada bulan pertama ($108). Totalnya $1,080.\n\nIni galang dana berulang dengan tiga tahap, jadi donatur bisa melihat bukti setiap bulan sebelum pencairan berikutnya. Tahap 1 untuk bulan pertama plus penyangga lutut, tahap 2 dan 3 untuk dua bulan berikutnya.\n\nBukti untuk setiap tahap: invoice bulanan dari unit rehabilitasi, kuitansi taksi, dan catatan singkat dari fisioterapisnya tentang perkembangannya. Dana setiap bulan tetap di escrow sampai donatur menilai bukti bulan itu.",
      location: "Huế, Vietnam",
      stages: ["Sesi bulan 1 dan penyangga lutut", "Sesi bulan 2", "Sesi bulan 3"],
    },
    vi: {
      title: "Vật lý trị liệu để Minh đi lại được sau tai nạn giao thông",
      summary: "Minh, 34 tuổi, chạy giao hàng ở Huế, bị gãy chân trái và hông khi một chiếc xe tải quẹt vào xe máy của anh hồi tháng Chín.",
      story: "Minh, 34 tuổi, chạy giao hàng ở Huế, bị gãy chân trái và hông khi một chiếc xe tải quẹt vào xe máy của anh hồi tháng Chín. Ca phẫu thuật đã xong và đã trả tiền, nhưng bác sĩ nói anh cần ba tháng vật lý trị liệu, mỗi tuần ba buổi, để đi được mà không cần nạng và quay lại làm việc. Mình dạy tiếng Anh ở một trung tâm ngoại ngữ tại Huế và Minh là hàng xóm của mình ba năm nay, nên gia đình anh nhờ mình đứng ra gây quỹ và giữ lại mọi hóa đơn.\n\nTổng cộng: 36 buổi tập tại khoa phục hồi chức năng của bệnh viện, mỗi buổi $22 ($792), tiền taxi đi về khoảng $60 mỗi tháng ($180), và một nẹp gối cùng dây kháng lực để tập ở nhà trong tháng đầu ($108). Tất cả là $1,080.\n\nĐây là đợt gây quỹ định kỳ gồm ba giai đoạn, nên người quyên góp có thể xem bằng chứng của từng tháng trước khi giải ngân đợt tiếp theo. Giai đoạn 1 chi cho tháng đầu cùng nẹp gối, giai đoạn 2 và 3 cho hai tháng tiếp theo.\n\nBằng chứng cho mỗi giai đoạn: hóa đơn hằng tháng của khoa, biên lai taxi, và một ghi chú ngắn của chuyên viên vật lý trị liệu về tiến triển của anh. Tiền của mỗi tháng được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng của tháng đó.",
      location: "Huế, Việt Nam",
      stages: ["Tháng 1: buổi tập và nẹp gối", "Tháng 2: buổi tập", "Tháng 3: buổi tập"],
    },
  },
  "garut-flood-cleanup": {
    en: {
      title: "Mud clean-up kits for 40 homes after a flash flood in Garut",
      summary: "The river behind our neighbourhood in Garut rose in a single night and left ankle-deep mud inside 40 houses.",
      story: "The river behind our neighbourhood in Garut rose in a single night and left ankle-deep mud inside 40 houses. Nobody was hurt, but floors, wells and kitchen gear are covered in silt, and families are sleeping at relatives' homes until they can clean. I am the secretary of our RW, the neighbourhood association, and I am organising the clean-up with the youth group.\n\nEach household gets one clean-up kit: a shovel, a squeegee, a bucket, rubber boots, gloves, disinfectant and five sacks, bought in bulk at $25 per kit ($1,000). We also need to rent two water pumps for a week to flush wells and drains ($210), and buy drinking water and snacks for about 60 volunteers over three weekends ($140). Total $1,350.\n\nTimeline: the kits are bought at the wholesale market in Garut town the day funding closes and handed out within two days.\n\nProof: the wholesaler's receipt, the pump rental note, and a list of the 40 households signed by the RT heads, with house numbers instead of names. The funds stay in escrow until donors rate this proof.",
      location: "Garut, West Java, Indonesia",
      stages: [],
    },
    tl: {
      title: "Mud clean-up kits para sa 40 bahay matapos ang flash flood sa Garut",
      summary: "Sa isang gabi lang, tumaas ang ilog sa likod ng neighborhood namin sa Garut at nag-iwan ng putik na hanggang bukung-bukong sa loob ng 40 bahay.",
      story: "Sa isang gabi lang, tumaas ang ilog sa likod ng neighborhood namin sa Garut at nag-iwan ng putik na hanggang bukung-bukong sa loob ng 40 bahay. Walang nasaktan, pero balot ng putik ang mga sahig, balon at gamit sa kusina, at nakikitulog muna ang mga pamilya sa mga kamag-anak hanggang makapaglinis sila. Ako ang secretary ng aming RW, ang neighborhood association, at ako ang nag-oorganisa ng clean-up kasama ang youth group.\n\nBawat household ay makakatanggap ng isang clean-up kit: pala, squeegee, timba, rubber boots, gloves, disinfectant at limang sako, binili nang bulk sa $25 bawat kit ($1,000). Kailangan din naming umupa ng dalawang water pump nang isang linggo para linisin ang mga balon at kanal ($210), at bumili ng inuming tubig at meryenda para sa mga 60 volunteer sa loob ng tatlong weekend ($140). Kabuuan: $1,350.\n\nTimeline: bibilhin ang mga kit sa wholesale market sa bayan ng Garut sa araw na magsara ang funding at ipamimigay sa loob ng dalawang araw.\n\nProof: ang resibo ng wholesaler, ang rental note ng pump, at listahan ng 40 household na pinirmahan ng mga RT head, na house number ang nakalagay imbes na pangalan. Nasa escrow ang pondo hanggang ma-rate ng mga donor ang proof na ito.",
      location: "Garut, West Java, Indonesia",
      stages: [],
    },
    id: {
      title: "Paket bersih-bersih lumpur untuk 40 rumah setelah banjir bandang di Garut",
      summary: "Sungai di belakang kampung kami di Garut meluap dalam satu malam dan meninggalkan lumpur setinggi mata kaki di dalam 40 rumah.",
      story: "Sungai di belakang kampung kami di Garut meluap dalam satu malam dan meninggalkan lumpur setinggi mata kaki di dalam 40 rumah. Tidak ada korban, tapi lantai, sumur, dan perabot dapur tertutup lumpur, dan warga menumpang tidur di rumah saudara sampai rumahnya bisa dibersihkan. Aku sekretaris RW kami, dan aku mengatur kerja bakti bersih-bersih ini bersama karang taruna.\n\nSetiap rumah mendapat satu paket bersih-bersih: sekop, wiper lantai, ember, sepatu bot karet, sarung tangan, disinfektan, dan lima karung, dibeli grosir seharga $25 per paket ($1,000). Kami juga perlu menyewa dua pompa air selama seminggu untuk menguras sumur dan selokan ($210), serta membeli air minum dan camilan untuk sekitar 60 relawan selama tiga akhir pekan ($140). Total $1,350.\n\nJadwal: paket dibeli di pasar grosir di kota Garut pada hari galang dana ditutup dan dibagikan dalam dua hari.\n\nBukti: nota dari grosir, nota sewa pompa, dan daftar 40 rumah yang ditandatangani para ketua RT, pakai nomor rumah, bukan nama. Dana tetap di escrow sampai donatur menilai bukti ini.",
      location: "Garut, Jawa Barat, Indonesia",
      stages: [],
    },
    vi: {
      title: "Bộ dụng cụ dọn bùn cho 40 nhà sau trận lũ quét ở Garut",
      summary: "Con sông sau xóm chúng mình ở Garut dâng lên chỉ trong một đêm và để lại lớp bùn ngập mắt cá chân trong 40 căn nhà.",
      story: "Con sông sau xóm chúng mình ở Garut dâng lên chỉ trong một đêm và để lại lớp bùn ngập mắt cá chân trong 40 căn nhà. Không ai bị thương, nhưng sàn nhà, giếng nước và đồ bếp đều phủ đầy phù sa, và các gia đình đang phải ngủ nhờ nhà người thân cho đến khi dọn dẹp xong. Mình là thư ký của RW, tức hội khu phố, và đang cùng nhóm thanh niên tổ chức dọn dẹp.\n\nMỗi hộ nhận một bộ dụng cụ dọn dẹp: xẻng, cây gạt nước, xô, ủng cao su, găng tay, thuốc khử trùng và năm bao tải, mua sỉ với giá $25 mỗi bộ ($1,000). Chúng mình cũng cần thuê hai máy bơm nước trong một tuần để xả giếng và cống ($210), và mua nước uống cùng đồ ăn nhẹ cho khoảng 60 tình nguyện viên trong ba cuối tuần ($140). Tổng cộng $1,350.\n\nThời gian: dụng cụ được mua ở chợ đầu mối thị trấn Garut ngay ngày kết thúc gây quỹ và phát trong vòng hai ngày.\n\nBằng chứng: hóa đơn của nhà bán sỉ, giấy thuê máy bơm, và danh sách 40 hộ có chữ ký của các trưởng RT, ghi số nhà thay vì tên. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng này.",
      location: "Garut, Tây Java, Indonesia",
      stages: [],
    },
  },
  "guiuan-storm-relief": {
    en: {
      title: "Tarps, rice and water for 60 storm-hit families in Guiuan",
      summary: "A storm tore the roofs off dozens of houses in our coastal barangay near Guiuan, and families are sheltering in the chapel and the school.",
      story: "A storm tore the roofs off dozens of houses in our coastal barangay near Guiuan, and families are sheltering in the chapel and the school. The fishermen cannot go out until their boats are repaired. I teach at the elementary school here and our parents' association is running the relief list.\n\nFor each of 60 families, a pack has a 4 x 6 metre tarpaulin ($9), 10 kilos of rice ($8), and a 20-litre water container with refills for a week ($5). That is $22 per family, or $1,320 for 60 families. Moving everything by truck and pump boat from Guiuan town costs $180. Total $1,500.\n\nTimeline: we buy from two stores in Guiuan town and distribute within three days of funding closing, starting with families who have elderly members or babies.\n\nProof: the store receipts, the truck and boat receipts, and photos of the distribution at the school with the barangay captain present. Children's faces will be blurred. The money is held in escrow until donors rate the proof.",
      location: "Guiuan, Eastern Samar, Philippines",
      stages: [],
    },
    tl: {
      title: "Tarpaulin, bigas at tubig para sa 60 pamilyang tinamaan ng bagyo sa Guiuan",
      summary: "Tinanggal ng bagyo ang bubong ng dose-dosenang bahay sa coastal barangay namin malapit sa Guiuan, at nakikisilong ang mga pamilya sa kapilya at sa eskwelahan.",
      story: "Tinanggal ng bagyo ang bubong ng dose-dosenang bahay sa coastal barangay namin malapit sa Guiuan, at nakikisilong ang mga pamilya sa kapilya at sa eskwelahan. Hindi makapalaot ang mga mangingisda hangga't hindi naaayos ang mga bangka nila. Nagtuturo ako sa elementary school dito at ang parents' association namin ang may hawak ng relief list.\n\nPara sa bawat isa sa 60 pamilya, laman ng isang pack ang 4 x 6 metrong tarpaulin ($9), 10 kilong bigas ($8), at 20-litrong lalagyan ng tubig na may refill para sa isang linggo ($5). $22 iyon kada pamilya, o $1,320 para sa 60 pamilya. Ang pagbiyahe ng lahat gamit ang truck at pump boat mula sa bayan ng Guiuan ay $180. Kabuuan: $1,500.\n\nTimeline: bibili kami sa dalawang tindahan sa bayan ng Guiuan at mamimigay sa loob ng tatlong araw pagsara ng funding, uunahin ang mga pamilyang may matatanda o sanggol.\n\nProof: ang mga resibo ng tindahan, ang mga resibo ng truck at bangka, at mga litrato ng distribution sa eskwelahan habang naroon ang barangay captain. Iba-blur ang mukha ng mga bata. Nasa escrow ang pera hanggang ma-rate ng mga donor ang proof.",
      location: "Guiuan, Eastern Samar, Philippines",
      stages: [],
    },
    id: {
      title: "Terpal, beras, dan air untuk 60 keluarga korban badai di Guiuan",
      summary: "Badai menerbangkan atap puluhan rumah di barangay pesisir kami dekat Guiuan, dan warga mengungsi di kapel dan sekolah.",
      story: "Badai menerbangkan atap puluhan rumah di barangay pesisir kami dekat Guiuan, dan warga mengungsi di kapel dan sekolah. Para nelayan belum bisa melaut sampai perahu mereka diperbaiki. Aku guru di SD sini dan perkumpulan orang tua murid kami yang mengurus daftar bantuan.\n\nUntuk masing-masing dari 60 keluarga, satu paket berisi terpal 4 x 6 meter ($9), 10 kilo beras ($8), dan jeriken air 20 liter dengan isi ulang selama seminggu ($5). Jadi $22 per keluarga, atau $1,320 untuk 60 keluarga. Ongkos angkut semuanya dengan truk dan perahu bermotor dari kota Guiuan $180. Total $1,500.\n\nJadwal: kami belanja di dua toko di kota Guiuan dan membagikan bantuan dalam tiga hari setelah galang dana ditutup, mulai dari keluarga yang punya lansia atau bayi.\n\nBukti: nota toko, nota truk dan perahu, dan foto pembagian bantuan di sekolah yang dihadiri kapten barangay. Wajah anak-anak akan diburamkan. Dana ditahan di escrow sampai donatur menilai buktinya.",
      location: "Guiuan, Samar Timur, Filipina",
      stages: [],
    },
    vi: {
      title: "Bạt, gạo và nước cho 60 gia đình bị bão tàn phá ở Guiuan",
      summary: "Cơn bão thổi bay mái của hàng chục ngôi nhà ở barangay ven biển gần Guiuan, và các gia đình đang trú tạm trong nhà nguyện và trường học.",
      story: "Cơn bão thổi bay mái của hàng chục ngôi nhà ở barangay ven biển gần Guiuan, và các gia đình đang trú tạm trong nhà nguyện và trường học. Ngư dân chưa thể ra khơi cho đến khi sửa xong thuyền. Mình dạy ở trường tiểu học tại đây và hội phụ huynh của trường đang lập danh sách cứu trợ.\n\nMỗi gia đình trong 60 gia đình nhận một gói gồm tấm bạt 4 x 6 mét ($9), 10 kg gạo ($8), và một can nước 20 lít kèm nước châm thêm trong một tuần ($5). Tức là $22 mỗi gia đình, hay $1,320 cho 60 gia đình. Chở mọi thứ bằng xe tải và thuyền máy từ thị trấn Guiuan tốn $180. Tổng cộng $1,500.\n\nThời gian: chúng mình mua ở hai cửa hàng trong thị trấn Guiuan và phát trong vòng ba ngày sau khi kết thúc gây quỹ, ưu tiên các gia đình có người già hoặc em bé.\n\nBằng chứng: hóa đơn cửa hàng, biên lai xe tải và thuyền, và ảnh buổi phát hàng tại trường có mặt trưởng barangay. Khuôn mặt trẻ em sẽ được làm mờ. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng.",
      location: "Guiuan, Đông Samar, Philippines",
      stages: [],
    },
  },
  "kupang-school-kits": {
    en: {
      title: "School kits for 25 fishing-village kids in Kupang",
      summary: "Twenty-five children from fishing families in our part of Kupang go to school in torn shoes and share one set of textbooks between three.",
      story: "Twenty-five children from fishing families in our part of Kupang go to school in torn shoes and share one set of textbooks between three. I run a small after-school reading group on my front porch, and most of these kids come every afternoon. This year the fishing season was poor and parents had to choose between food and school supplies.\n\nEach child gets a kit every term: school shoes ($9), a backpack ($6), six exercise books and pens ($3), and a set of used textbooks for their grade ($6). That is $24 per child, or $600 per term for 25 children, and $1,200 for both terms of the school year.\n\nThis is a recurring cause with two stages: stage 1 buys the kits for the coming term, and stage 2 buys the second-term kits about five months later, when the kids have outgrown their shoes.\n\nProof for each stage: shop receipts, a photo of the kits laid out with each child's first-name card, and a sign-off sheet from the parents. Each stage's money stays in escrow until donors rate its proof.",
      location: "Kupang, East Nusa Tenggara, Indonesia",
      stages: ["Term 1 school kits", "Term 2 school kits"],
    },
    tl: {
      title: "School kits para sa 25 batang taga-fishing village sa Kupang",
      summary: "Dalawampu't limang bata mula sa mga pamilyang mangingisda sa parte namin ng Kupang ang pumapasok nang sira ang sapatos, at isang set lang ng textbook ang hati-hati ng bawat tatlo.",
      story: "Dalawampu't limang bata mula sa mga pamilyang mangingisda sa parte namin ng Kupang ang pumapasok nang sira ang sapatos, at isang set lang ng textbook ang hati-hati ng bawat tatlo. May maliit akong after-school reading group sa harap ng bahay ko, at halos lahat ng batang ito ay pumupunta tuwing hapon. Mahina ang pangingisda ngayong taon at napilitang mamili ang mga magulang sa pagitan ng pagkain at school supplies.\n\nBawat bata ay makakatanggap ng kit kada term: school shoes ($9), backpack ($6), anim na notebook at ballpen ($3), at isang set ng secondhand na textbook para sa grade nila ($6). $24 iyon kada bata, o $600 kada term para sa 25 bata, at $1,200 para sa dalawang term ng school year.\n\nRecurring cause ito na may dalawang stage: ang stage 1 ay pambili ng kits para sa paparating na term, at ang stage 2 ay pambili ng kits sa second term mga limang buwan pagkatapos, kapag masikip na sa mga bata ang sapatos nila.\n\nProof sa bawat stage: mga resibo ng tindahan, litrato ng mga kit na nakahanay kasama ang first-name card ng bawat bata, at sign-off sheet mula sa mga magulang. Nasa escrow ang pera ng bawat stage hanggang ma-rate ng mga donor ang proof nito.",
      location: "Kupang, East Nusa Tenggara, Indonesia",
      stages: ["School kits para sa Term 1", "School kits para sa Term 2"],
    },
    id: {
      title: "Alat sekolah untuk 25 anak kampung nelayan di Kupang",
      summary: "Dua puluh lima anak dari keluarga nelayan di lingkungan kami di Kupang berangkat sekolah dengan sepatu robek dan berbagi satu set buku pelajaran untuk bertiga.",
      story: "Dua puluh lima anak dari keluarga nelayan di lingkungan kami di Kupang berangkat sekolah dengan sepatu robek dan berbagi satu set buku pelajaran untuk bertiga. Aku mengelola kelompok membaca kecil sepulang sekolah di teras rumahku, dan sebagian besar anak-anak ini datang setiap sore. Tahun ini musim melaut sedang buruk dan para orang tua harus memilih antara makanan atau perlengkapan sekolah.\n\nSetiap anak mendapat satu paket setiap semester: sepatu sekolah ($9), tas ransel ($6), enam buku tulis dan pulpen ($3), dan satu set buku pelajaran bekas sesuai kelasnya ($6). Jadi $24 per anak, atau $600 per semester untuk 25 anak, dan $1,200 untuk dua semester dalam satu tahun ajaran.\n\nIni galang dana berulang dengan dua tahap: tahap 1 membeli paket untuk semester depan, dan tahap 2 membeli paket semester kedua sekitar lima bulan kemudian, saat sepatu anak-anak sudah kekecilan.\n\nBukti untuk setiap tahap: nota toko, foto paket yang dijajarkan dengan kartu nama depan tiap anak, dan lembar tanda terima dari para orang tua. Dana setiap tahap tetap di escrow sampai donatur menilai buktinya.",
      location: "Kupang, Nusa Tenggara Timur, Indonesia",
      stages: ["Perlengkapan sekolah semester 1", "Perlengkapan sekolah semester 2"],
    },
    vi: {
      title: "Bộ đồ dùng học tập cho 25 em ở làng chài Kupang",
      summary: "Hai mươi lăm em nhỏ con nhà ngư dân ở khu mình tại Kupang đi học với đôi giày rách, ba em dùng chung một bộ sách giáo khoa.",
      story: "Hai mươi lăm em nhỏ con nhà ngư dân ở khu mình tại Kupang đi học với đôi giày rách, ba em dùng chung một bộ sách giáo khoa. Mình mở một nhóm đọc sách nhỏ sau giờ học ngay hiên nhà, và hầu hết các em chiều nào cũng tới. Năm nay mùa cá kém nên phụ huynh phải chọn giữa cái ăn và đồ dùng học tập.\n\nMỗi học kỳ, mỗi em nhận một bộ gồm: giày đi học ($9), ba lô ($6), sáu cuốn vở cùng bút ($3), và một bộ sách giáo khoa cũ đúng lớp ($6). Tức là $24 mỗi em, hay $600 mỗi học kỳ cho 25 em, và $1,200 cho cả hai học kỳ của năm học.\n\nĐây là đợt gây quỹ định kỳ gồm hai giai đoạn: giai đoạn 1 mua bộ đồ dùng cho học kỳ sắp tới, và giai đoạn 2 mua bộ cho học kỳ hai khoảng năm tháng sau, khi các em đã chật giày.\n\nBằng chứng cho mỗi giai đoạn: hóa đơn cửa hàng, ảnh các bộ đồ dùng xếp kèm thẻ tên của từng em, và phiếu ký nhận của phụ huynh. Tiền của mỗi giai đoạn được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng của giai đoạn đó.",
      location: "Kupang, Đông Nusa Tenggara, Indonesia",
      stages: ["Bộ đồ dùng học kỳ 1", "Bộ đồ dùng học kỳ 2"],
    },
  },
  "benguet-reading-corner": {
    en: {
      title: "Storybooks and a reading corner for a day-care in Benguet",
      summary: "Our barangay day-care center in La Trinidad has 38 children aged three to five and exactly eleven picture books, most of them missing pages.",
      story: "Our barangay day-care center in La Trinidad has 38 children aged three to five and exactly eleven picture books, most of them missing pages. I volunteer there two mornings a week, and Teacher Joy, who runs the center, asked me to help set up a proper reading corner before the next school year.\n\nThe plan and the costs: 150 picture books in English, Filipino and Ilocano from a bookshop in Baguio at about $2.40 each ($360), two low wooden shelves made by a local carpenter ($140), floor mats and cushions ($90), and a laminator with pouches to protect the most-used books ($50). Total $640.\n\nTimeline: I buy the books in Baguio within a week of funding closing, and the carpenter needs ten days for the shelves. The corner opens before the end of that month.\n\nProof: the bookshop receipt with the list of titles, the carpenter's receipt, and photos of the finished corner with the children's faces turned away. The funds are held in escrow until donors rate those receipts.",
      location: "La Trinidad, Benguet, Philippines",
      stages: [],
    },
    tl: {
      title: "Storybooks at reading corner para sa isang day-care sa Benguet",
      summary: "May 38 bata, edad tatlo hanggang lima, sa barangay day-care center namin sa La Trinidad, pero labing-isang picture book lang ang meron, at karamihan pa kulang ang pahina.",
      story: "May 38 bata, edad tatlo hanggang lima, sa barangay day-care center namin sa La Trinidad, pero labing-isang picture book lang ang meron, at karamihan pa kulang ang pahina. Nagvo-volunteer ako roon dalawang umaga kada linggo, at pinakiusapan ako ni Teacher Joy, na nagpapatakbo ng center, na tumulong mag-set up ng maayos na reading corner bago ang susunod na school year.\n\nAng plano at ang gastos: 150 picture book sa English, Filipino at Ilocano mula sa isang bookshop sa Baguio na mga $2.40 bawat isa ($360), dalawang mababang kahoy na shelf na gawa ng lokal na karpintero ($140), floor mats at cushions ($90), at laminator na may pouches para protektahan ang mga pinakagamit na libro ($50). Kabuuan: $640.\n\nTimeline: bibilhin ko ang mga libro sa Baguio sa loob ng isang linggo pagsara ng funding, at sampung araw ang kailangan ng karpintero para sa mga shelf. Magbubukas ang corner bago matapos ang buwang iyon.\n\nProof: ang resibo ng bookshop kasama ang listahan ng mga title, ang resibo ng karpintero, at mga litrato ng tapos na corner na nakatalikod ang mga bata. Nasa escrow ang pondo hanggang ma-rate ng mga donor ang mga resibong iyon.",
      location: "La Trinidad, Benguet, Philippines",
      stages: [],
    },
    id: {
      title: "Buku cerita dan pojok baca untuk daycare di Benguet",
      summary: "Tempat penitipan anak milik barangay kami di La Trinidad punya 38 anak usia tiga sampai lima tahun dan cuma sebelas buku bergambar, kebanyakan halamannya sudah hilang.",
      story: "Tempat penitipan anak milik barangay kami di La Trinidad punya 38 anak usia tiga sampai lima tahun dan cuma sebelas buku bergambar, kebanyakan halamannya sudah hilang. Aku jadi relawan di sana dua pagi seminggu, dan Teacher Joy, yang mengelola tempat itu, memintaku membantu membuat pojok baca yang layak sebelum tahun ajaran berikutnya.\n\nRencana dan biayanya: 150 buku bergambar berbahasa Inggris, Filipino, dan Ilocano dari toko buku di Baguio, sekitar $2.40 per buku ($360), dua rak kayu rendah buatan tukang kayu setempat ($140), tikar lantai dan bantal ($90), serta mesin laminating dan plastiknya untuk melindungi buku yang paling sering dipakai ($50). Total $640.\n\nJadwal: aku membeli bukunya di Baguio dalam seminggu setelah galang dana ditutup, dan tukang kayu butuh sepuluh hari untuk membuat raknya. Pojok baca dibuka sebelum akhir bulan itu.\n\nBukti: nota toko buku beserta daftar judulnya, nota tukang kayu, dan foto pojok baca yang sudah jadi dengan wajah anak-anak membelakangi kamera. Dana ditahan di escrow sampai donatur menilai nota-nota itu.",
      location: "La Trinidad, Benguet, Filipina",
      stages: [],
    },
    vi: {
      title: "Sách truyện và góc đọc sách cho nhà trẻ ở Benguet",
      summary: "Nhà trẻ barangay của chúng mình ở La Trinidad có 38 bé từ ba đến năm tuổi và vỏn vẹn mười một cuốn sách tranh, phần lớn đã mất trang.",
      story: "Nhà trẻ barangay của chúng mình ở La Trinidad có 38 bé từ ba đến năm tuổi và vỏn vẹn mười một cuốn sách tranh, phần lớn đã mất trang. Mình làm tình nguyện ở đó hai buổi sáng mỗi tuần, và cô giáo Joy, người phụ trách nhà trẻ, nhờ mình giúp dựng một góc đọc sách đàng hoàng trước năm học mới.\n\nKế hoạch và chi phí: 150 cuốn sách tranh tiếng Anh, tiếng Filipino và tiếng Ilocano từ một nhà sách ở Baguio, khoảng $2.40 mỗi cuốn ($360), hai kệ gỗ thấp do thợ mộc địa phương đóng ($140), thảm trải sàn và gối ngồi ($90), và một máy ép plastic kèm túi ép để bảo vệ những cuốn được đọc nhiều nhất ($50). Tổng cộng $640.\n\nThời gian: mình mua sách ở Baguio trong vòng một tuần sau khi kết thúc gây quỹ, và thợ mộc cần mười ngày để đóng kệ. Góc đọc sách sẽ mở trước cuối tháng đó.\n\nBằng chứng: hóa đơn nhà sách kèm danh sách tựa sách, hóa đơn của thợ mộc, và ảnh góc đọc sách hoàn thiện, các bé quay mặt đi. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá các hóa đơn đó.",
      location: "La Trinidad, Benguet, Philippines",
      stages: [],
    },
  },
  "medan-twins-support": {
    en: {
      title: "Formula, diapers and rent for Pak Udin's newborn twins",
      summary: "Pak Udin drives a motorbike taxi in Medan, and his wife gave birth to twins six weeks early in October.",
      story: "Pak Udin drives a motorbike taxi in Medan, and his wife gave birth to twins six weeks early in October. The babies are healthy now, but his wife cannot breastfeed enough for two, and the weeks of hospital visits used up his savings and his rent money. I am his neighbour and my wife helps with the babies in the mornings.\n\nEach month for the next three months, this cause pays for infant formula for two, about 14 tins at $6 ($84), diapers and wipes ($36), and part of the rent for their room ($30). That is $150 a month and $450 in total.\n\nIt is a recurring cause with three monthly stages, so the support arrives month by month and you can see where each month went before the next one is paid.\n\nProof for each stage: receipts from the minimarket for formula and diapers, the landlord's rent receipt, and a photo of the supplies, never of the babies' faces. Each month's money stays in escrow until donors rate its proof.",
      location: "Medan, North Sumatra, Indonesia",
      stages: ["Month 1 formula and rent", "Month 2 formula and rent", "Month 3 formula and rent"],
    },
    tl: {
      title: "Formula, diaper at upa para sa kambal ni Pak Udin",
      summary: "Motorbike taxi driver si Pak Udin sa Medan, at nanganak ang asawa niya ng kambal nang anim na linggong maaga noong October.",
      story: "Motorbike taxi driver si Pak Udin sa Medan, at nanganak ang asawa niya ng kambal nang anim na linggong maaga noong October. Malusog na ang mga baby ngayon, pero hindi kaya ng asawa niyang magpasuso nang sapat para sa dalawa, at naubos ng ilang linggong pabalik-balik sa ospital ang ipon niya at ang pambayad sana sa upa. Kapitbahay niya ako at tumutulong ang asawa ko sa mga baby tuwing umaga.\n\nBawat buwan sa susunod na tatlong buwan, sagot ng cause na ito ang infant formula para sa dalawa, mga 14 na lata na $6 ($84), diaper at wipes ($36), at bahagi ng upa sa kuwarto nila ($30). $150 iyon kada buwan at $450 lahat-lahat.\n\nRecurring cause ito na may tatlong buwanang stage, kaya buwan-buwan darating ang tulong at makikita mo kung saan napunta ang bawat buwan bago bayaran ang susunod.\n\nProof sa bawat stage: mga resibo mula sa minimarket para sa formula at diaper, ang resibo ng upa mula sa landlord, at litrato ng mga supply, hindi kailanman ng mukha ng mga baby. Nasa escrow ang pera ng bawat buwan hanggang ma-rate ng mga donor ang proof nito.",
      location: "Medan, North Sumatra, Indonesia",
      stages: ["Buwan 1: formula at upa", "Buwan 2: formula at upa", "Buwan 3: formula at upa"],
    },
    id: {
      title: "Susu formula, popok, dan sewa kamar untuk bayi kembar Pak Udin",
      summary: "Pak Udin narik ojek di Medan, dan istrinya melahirkan bayi kembar enam minggu lebih awal pada bulan Oktober.",
      story: "Pak Udin narik ojek di Medan, dan istrinya melahirkan bayi kembar enam minggu lebih awal pada bulan Oktober. Bayinya sekarang sudah sehat, tapi ASI istrinya tidak cukup untuk dua bayi, dan berminggu-minggu bolak-balik ke rumah sakit menghabiskan tabungan dan uang sewanya. Aku tetangganya, dan istriku membantu mengurus bayi-bayinya setiap pagi.\n\nSetiap bulan selama tiga bulan ke depan, galang dana ini membiayai susu formula untuk dua bayi, sekitar 14 kaleng seharga $6 ($84), popok dan tisu basah ($36), dan sebagian sewa kamar mereka ($30). Jadi $150 sebulan dan total $450.\n\nIni galang dana berulang dengan tiga tahap bulanan, jadi bantuannya datang bulan demi bulan dan kamu bisa melihat ke mana dana setiap bulan dipakai sebelum dana bulan berikutnya dicairkan.\n\nBukti untuk setiap tahap: struk minimarket untuk susu formula dan popok, kuitansi sewa dari pemilik kontrakan, dan foto barang-barangnya, tidak pernah wajah bayinya. Dana setiap bulan tetap di escrow sampai donatur menilai buktinya.",
      location: "Medan, Sumatra Utara, Indonesia",
      stages: ["Susu formula dan sewa bulan 1", "Susu formula dan sewa bulan 2", "Susu formula dan sewa bulan 3"],
    },
    vi: {
      title: "Sữa, tã và tiền nhà cho cặp song sinh mới chào đời của Pak Udin",
      summary: "Pak Udin chạy xe ôm ở Medan, và vợ anh sinh đôi sớm sáu tuần hồi tháng Mười.",
      story: "Pak Udin chạy xe ôm ở Medan, và vợ anh sinh đôi sớm sáu tuần hồi tháng Mười. Hai bé giờ đã khỏe, nhưng vợ anh không đủ sữa cho cả hai, và mấy tuần ra vào bệnh viện đã ngốn hết tiền tiết kiệm lẫn tiền thuê nhà của anh. Mình là hàng xóm của anh và vợ mình phụ chăm hai bé vào buổi sáng.\n\nMỗi tháng trong ba tháng tới, đợt gây quỹ này chi cho sữa công thức của hai bé, khoảng 14 hộp giá $6 ($84), tã và khăn ướt ($36), và một phần tiền thuê phòng ($30). Tức là $150 mỗi tháng và $450 tổng cộng.\n\nĐây là đợt gây quỹ định kỳ gồm ba giai đoạn hằng tháng, nên sự hỗ trợ đến từng tháng một và bạn có thể xem tiền của mỗi tháng đã đi đâu trước khi tháng tiếp theo được giải ngân.\n\nBằng chứng cho mỗi giai đoạn: hóa đơn minimarket cho sữa và tã, biên lai tiền nhà của chủ trọ, và ảnh chụp đồ dùng, không bao giờ chụp mặt các bé. Tiền của mỗi tháng được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng của tháng đó.",
      location: "Medan, Bắc Sumatra, Indonesia",
      stages: ["Tháng 1: sữa và tiền nhà", "Tháng 2: sữa và tiền nhà", "Tháng 3: sữa và tiền nhà"],
    },
  },
  "quezon-sari-sari-restock": {
    en: {
      title: "Help Nanay Lorna restock her sari-sari store after surgery",
      summary: "Nanay Lorna has run a small sari-sari store from the front of her house in Quezon City for 19 years, and it pays for her grandchildren's schooling.",
      story: "Nanay Lorna has run a small sari-sari store from the front of her house in Quezon City for 19 years, and it pays for her grandchildren's schooling. In September she had gallbladder surgery and the store stayed closed for two months. To pay the hospital she sold most of the stock, and her old chest freezer stopped working while it sat unused. I am her niece and I help with the store's books.\n\nTo reopen properly she needs a starting stock of rice, canned goods, noodles, soap and drinks from a wholesale store ($240), a secondhand chest freezer for ice and cold drinks ($150), and a new padlock and wire mesh for the store window ($30). Total $420.\n\nTimeline: we buy the stock and the freezer the weekend after funding closes, and she reopens the same week.\n\nProof: the wholesale receipt, the freezer seller's receipt, and a photo of the restocked store. The money stays in escrow until donors rate the proof.",
      location: "Quezon City, Metro Manila, Philippines",
      stages: [],
    },
    tl: {
      title: "Tulong sa sari-sari store ni Nanay Lorna matapos operahan",
      summary: "Si Nanay Lorna ay 19 na taon nang may maliit na sari-sari store sa harap ng bahay niya sa Quezon City, at ito ang nagpapaaral sa mga apo niya.",
      story: "Si Nanay Lorna ay 19 na taon nang may maliit na sari-sari store sa harap ng bahay niya sa Quezon City, at ito ang nagpapaaral sa mga apo niya. Noong September, inoperahan siya sa gallbladder at dalawang buwang sarado ang tindahan. Para mabayaran ang ospital, naibenta niya ang karamihan ng paninda, at nasira ang luma niyang chest freezer habang hindi ginagamit. Pamangkin niya ako at ako ang tumutulong sa listahan ng tindahan.\n\nPara makapagbukas ulit nang maayos, kailangan niya ng panimulang paninda na bigas, de-lata, noodles, sabon at inumin mula sa isang wholesale store ($240), secondhand na chest freezer para sa yelo at malamig na inumin ($150), at bagong padlock at wire mesh para sa bintana ng tindahan ($30). Kabuuan: $420.\n\nTimeline: bibilhin namin ang paninda at ang freezer sa weekend pagsara ng funding, at magbubukas ulit siya sa linggo ring iyon.\n\nProof: ang resibo ng wholesale, ang resibo ng nagbenta ng freezer, at litrato ng tindahang puno na ulit ng paninda. Nasa escrow ang pera hanggang ma-rate ng mga donor ang proof.",
      location: "Quezon City, Metro Manila, Philippines",
      stages: [],
    },
    id: {
      title: "Bantu Nanay Lorna isi lagi warungnya setelah operasi",
      summary: "Nanay Lorna sudah 19 tahun membuka warung sari-sari kecil di depan rumahnya di Quezon City, dan dari warung itulah sekolah cucu-cucunya dibiayai.",
      story: "Nanay Lorna sudah 19 tahun membuka warung sari-sari kecil di depan rumahnya di Quezon City, dan dari warung itulah sekolah cucu-cucunya dibiayai. Bulan September dia menjalani operasi kantong empedu dan warungnya tutup selama dua bulan. Untuk membayar rumah sakit, dia menjual sebagian besar dagangannya, dan freezer box lamanya rusak karena lama tidak dipakai. Aku keponakannya dan aku membantu mengurus pembukuan warung.\n\nSupaya bisa buka lagi dengan layak, dia butuh stok awal beras, makanan kaleng, mi, sabun, dan minuman dari toko grosir ($240), freezer box bekas untuk es dan minuman dingin ($150), serta gembok baru dan kawat ram untuk jendela warung ($30). Total $420.\n\nJadwal: kami membeli stok dan freezer-nya pada akhir pekan setelah galang dana ditutup, dan dia buka lagi minggu itu juga.\n\nBukti: nota grosir, kuitansi dari penjual freezer, dan foto warung yang sudah terisi lagi. Dana tetap di escrow sampai donatur menilai buktinya.",
      location: "Quezon City, Metro Manila, Filipina",
      stages: [],
    },
    vi: {
      title: "Giúp Nanay Lorna nhập lại hàng cho tiệm sari-sari sau ca mổ",
      summary: "Nanay Lorna đã mở một tiệm sari-sari nhỏ trước nhà ở Quezon City suốt 19 năm, và tiệm lo việc học cho các cháu của bà.",
      story: "Nanay Lorna đã mở một tiệm sari-sari nhỏ trước nhà ở Quezon City suốt 19 năm, và tiệm lo việc học cho các cháu của bà. Tháng Chín bà mổ túi mật và tiệm phải đóng cửa hai tháng. Để trả tiền viện, bà đã bán gần hết hàng, và cái tủ đông cũ để không lâu ngày nên hỏng luôn. Mình là cháu gái của bà và phụ bà ghi sổ sách cho tiệm.\n\nĐể mở lại đàng hoàng, bà cần một lượng hàng ban đầu gồm gạo, đồ hộp, mì gói, xà phòng và nước uống từ cửa hàng bán sỉ ($240), một tủ đông cũ để làm đá và giữ lạnh nước uống ($150), cùng một ổ khóa mới và lưới thép cho cửa sổ tiệm ($30). Tổng cộng $420.\n\nThời gian: chúng mình mua hàng và tủ đông vào cuối tuần ngay sau khi kết thúc gây quỹ, và bà mở cửa lại ngay trong tuần đó.\n\nBằng chứng: hóa đơn bán sỉ, hóa đơn của người bán tủ đông, và ảnh tiệm đã đầy hàng trở lại. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng.",
      location: "Quezon City, Metro Manila, Philippines",
      stages: [],
    },
  },
  "penjaringan-elderly-meals": {
    en: {
      title: "Twice-weekly meals for 30 elderly neighbours in Penjaringan",
      summary: "Thirty elderly people in our neighbourhood in Penjaringan live alone or with grandchildren, and many of them eat one proper meal a day.",
      story: "Thirty elderly people in our neighbourhood in Penjaringan live alone or with grandchildren, and many of them eat one proper meal a day. Since July, a few of us mothers have been cooking lunch on Tuesdays and Fridays in my kitchen and delivering it door to door on foot. We have been paying from our own pockets, and we cannot keep it up much longer.\n\nEach meal is rice, a vegetable dish, tempeh or tofu, an egg or fish, and fruit, and it costs us $1.90 to make. Thirty people, eight meals a month: $456 a month for food, plus $24 for cooking gas and food containers. That is $480 a month, or $1,440 for three months.\n\nIt is a recurring cause with three monthly stages, and stage 1 starts the first week after funding closes.\n\nProof for each stage: our market receipts, the delivery list with initials and house numbers only, and photos of the cooking day. Each month's money stays in escrow until donors rate its proof.",
      location: "Penjaringan, North Jakarta, Indonesia",
      stages: ["Month 1 meals", "Month 2 meals", "Month 3 meals"],
    },
    tl: {
      title: "Pagkain dalawang beses kada linggo para sa 30 matatanda",
      summary: "Tatlumpung matatanda sa neighborhood namin sa Penjaringan ang mag-isang nakatira o kasama lang ang mga apo, at marami sa kanila ang isang beses lang nakakakain nang maayos sa isang araw.",
      story: "Tatlumpung matatanda sa neighborhood namin sa Penjaringan ang mag-isang nakatira o kasama lang ang mga apo, at marami sa kanila ang isang beses lang nakakakain nang maayos sa isang araw. Mula noong July, ilan sa aming mga nanay ang nagluluto ng tanghalian tuwing Martes at Biyernes sa kusina ko at hinahatid ito bahay-bahay nang naglalakad. Sariling bulsa namin ang gumagastos, at hindi na namin ito kakayanin nang matagal.\n\nBawat meal ay may kanin, gulay, tempeh o tofu, itlog o isda, at prutas, at $1.90 ang gastos namin para gawin ito. Tatlumpung tao, walong meal kada buwan: $456 kada buwan para sa pagkain, dagdag $24 para sa gas sa pagluluto at food containers. $480 iyon kada buwan, o $1,440 para sa tatlong buwan.\n\nRecurring cause ito na may tatlong buwanang stage, at magsisimula ang stage 1 sa unang linggo pagsara ng funding.\n\nProof sa bawat stage: ang mga resibo namin sa palengke, ang delivery list na initials at house number lang ang nakalagay, at mga litrato ng araw ng pagluluto. Nasa escrow ang pera ng bawat buwan hanggang ma-rate ng mga donor ang proof nito.",
      location: "Penjaringan, North Jakarta, Indonesia",
      stages: ["Buwan 1: mga pagkain", "Buwan 2: mga pagkain", "Buwan 3: mga pagkain"],
    },
    id: {
      title: "Makan dua kali seminggu untuk 30 lansia Penjaringan",
      summary: "Tiga puluh lansia di lingkungan kami di Penjaringan tinggal sendirian atau bersama cucu, dan banyak dari mereka hanya makan layak sekali sehari.",
      story: "Tiga puluh lansia di lingkungan kami di Penjaringan tinggal sendirian atau bersama cucu, dan banyak dari mereka hanya makan layak sekali sehari. Sejak Juli, beberapa dari kami ibu-ibu memasak makan siang setiap Selasa dan Jumat di dapurku dan mengantarkannya dari pintu ke pintu dengan berjalan kaki. Selama ini kami bayar dari kantong sendiri, dan kami tidak sanggup bertahan lebih lama lagi.\n\nSetiap porsi berisi nasi, sayur, tempe atau tahu, telur atau ikan, dan buah, dengan biaya $1.90 per porsi. Tiga puluh orang, delapan kali makan sebulan: $456 sebulan untuk makanan, ditambah $24 untuk gas masak dan wadah makanan. Jadi $480 sebulan, atau $1,440 untuk tiga bulan.\n\nIni galang dana berulang dengan tiga tahap bulanan, dan tahap 1 dimulai minggu pertama setelah galang dana ditutup.\n\nBukti untuk setiap tahap: nota belanja dari pasar, daftar pengantaran yang hanya berisi inisial dan nomor rumah, dan foto saat hari memasak. Dana setiap bulan tetap di escrow sampai donatur menilai buktinya.",
      location: "Penjaringan, Jakarta Utara, Indonesia",
      stages: ["Makanan bulan 1", "Makanan bulan 2", "Makanan bulan 3"],
    },
    vi: {
      title: "Hai bữa ăn mỗi tuần cho 30 cụ già hàng xóm ở Penjaringan",
      summary: "Ba mươi cụ già trong xóm chúng mình ở Penjaringan sống một mình hoặc với cháu, và nhiều cụ mỗi ngày chỉ có một bữa ăn tử tế.",
      story: "Ba mươi cụ già trong xóm chúng mình ở Penjaringan sống một mình hoặc với cháu, và nhiều cụ mỗi ngày chỉ có một bữa ăn tử tế. Từ tháng Bảy, vài bà mẹ chúng mình nấu bữa trưa vào thứ Ba và thứ Sáu trong bếp nhà mình rồi đi bộ mang đến tận từng nhà. Chúng mình vẫn tự bỏ tiền túi, và không thể cầm cự lâu hơn được nữa.\n\nMỗi suất gồm cơm, một món rau, tempeh hoặc đậu phụ, một quả trứng hoặc cá, và trái cây, chi phí nấu là $1.90. Ba mươi người, tám suất mỗi tháng: $456 mỗi tháng tiền thực phẩm, cộng $24 tiền ga nấu ăn và hộp đựng. Tức là $480 mỗi tháng, hay $1,440 cho ba tháng.\n\nĐây là đợt gây quỹ định kỳ gồm ba giai đoạn hằng tháng, và giai đoạn 1 bắt đầu ngay tuần đầu tiên sau khi kết thúc gây quỹ.\n\nBằng chứng cho mỗi giai đoạn: hóa đơn đi chợ, danh sách giao cơm chỉ ghi tên viết tắt và số nhà, và ảnh những ngày nấu. Tiền của mỗi tháng được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng của tháng đó.",
      location: "Penjaringan, Bắc Jakarta, Indonesia",
      stages: ["Bữa ăn tháng 1", "Bữa ăn tháng 2", "Bữa ăn tháng 3"],
    },
  },
  "cianjur-toddler-breakfast": {
    en: {
      title: "Morning porridge and eggs for 45 toddlers in Cianjur",
      summary: "At our village health post in Cianjur, 45 toddlers are weighed every month, and the midwife has flagged 12 of them as underweight.",
      story: "At our village health post in Cianjur, 45 toddlers are weighed every month, and the midwife has flagged 12 of them as underweight. I am one of the volunteers who runs the weighing day, and most of the families we see are farm workers who are paid by the day.\n\nFor the next eight weeks we want to serve breakfast three mornings a week at the health post: green bean porridge with coconut milk, a boiled egg and a banana for each child. It costs $0.55 per child per morning, for 45 children over 24 mornings ($594). We also need two large pots and a gas stove ($46) and a digital baby scale to track progress ($20). Total $660.\n\nTimeline: breakfasts start the Monday after funding closes and run for eight weeks. We weigh the children at the start, halfway and at the end.\n\nProof: market receipts, the attendance sheet, and the anonymised weight chart signed by the village midwife. The funds stay in escrow until donors rate the proof.",
      location: "Cianjur, West Java, Indonesia",
      stages: [],
    },
    tl: {
      title: "Lugaw at itlog sa umaga para sa 45 toddler sa Cianjur",
      summary: "Sa health post ng village namin sa Cianjur, 45 toddler ang tinitimbang kada buwan, at 12 sa kanila ang na-flag ng midwife na underweight.",
      story: "Sa health post ng village namin sa Cianjur, 45 toddler ang tinitimbang kada buwan, at 12 sa kanila ang na-flag ng midwife na underweight. Isa ako sa mga volunteer na nagpapatakbo ng weighing day, at karamihan sa mga pamilyang nakikita namin ay mga trabahador sa bukid na arawan ang sahod.\n\nSa susunod na walong linggo, gusto naming maghain ng almusal tatlong umaga kada linggo sa health post: lugaw na munggo na may gata, nilagang itlog at saging para sa bawat bata. $0.55 ang gastos kada bata kada umaga, para sa 45 bata sa loob ng 24 na umaga ($594). Kailangan din namin ng dalawang malaking kaldero at gas stove ($46) at digital baby scale para masubaybayan ang progreso ($20). Kabuuan: $660.\n\nTimeline: magsisimula ang almusal sa Lunes pagsara ng funding at tatagal nang walong linggo. Titimbangin namin ang mga bata sa simula, sa kalagitnaan at sa dulo.\n\nProof: mga resibo sa palengke, ang attendance sheet, at ang anonymised na weight chart na pinirmahan ng midwife ng village. Nasa escrow ang pondo hanggang ma-rate ng mga donor ang proof.",
      location: "Cianjur, West Java, Indonesia",
      stages: [],
    },
    id: {
      title: "Sarapan bubur dan telur untuk 45 balita di Cianjur",
      summary: "Di posyandu desa kami di Cianjur, 45 balita ditimbang setiap bulan, dan bidan desa menandai 12 di antaranya kekurangan berat badan.",
      story: "Di posyandu desa kami di Cianjur, 45 balita ditimbang setiap bulan, dan bidan desa menandai 12 di antaranya kekurangan berat badan. Aku salah satu kader yang mengurus hari penimbangan, dan kebanyakan keluarga yang kami temui adalah buruh tani harian.\n\nSelama delapan minggu ke depan, kami ingin menyajikan sarapan tiga pagi seminggu di posyandu: bubur kacang hijau dengan santan, telur rebus, dan pisang untuk setiap anak. Biayanya $0.55 per anak per pagi, untuk 45 anak selama 24 pagi ($594). Kami juga butuh dua panci besar dan kompor gas ($46) serta timbangan bayi digital untuk memantau perkembangan ($20). Total $660.\n\nJadwal: sarapan dimulai hari Senin setelah galang dana ditutup dan berjalan selama delapan minggu. Kami menimbang anak-anak di awal, di tengah, dan di akhir program.\n\nBukti: nota belanja pasar, daftar hadir, dan grafik berat badan tanpa nama yang ditandatangani bidan desa. Dana tetap di escrow sampai donatur menilai buktinya.",
      location: "Cianjur, Jawa Barat, Indonesia",
      stages: [],
    },
    vi: {
      title: "Cháo và trứng buổi sáng cho 45 bé ở Cianjur",
      summary: "Tại trạm y tế làng chúng mình ở Cianjur, 45 bé được cân mỗi tháng, và cô hộ sinh đã ghi nhận 12 bé bị thiếu cân.",
      story: "Tại trạm y tế làng chúng mình ở Cianjur, 45 bé được cân mỗi tháng, và cô hộ sinh đã ghi nhận 12 bé bị thiếu cân. Mình là một trong những tình nguyện viên phụ trách ngày cân, và hầu hết các gia đình chúng mình gặp đều là công nhân nông trại làm công nhật.\n\nTrong tám tuần tới, chúng mình muốn nấu bữa sáng ba buổi mỗi tuần tại trạm y tế: cháo đậu xanh nước cốt dừa, một quả trứng luộc và một quả chuối cho mỗi bé. Chi phí là $0.55 cho mỗi bé mỗi buổi sáng, cho 45 bé trong 24 buổi sáng ($594). Chúng mình cũng cần hai nồi lớn và một bếp ga ($46) và một cân điện tử cho bé để theo dõi tiến triển ($20). Tổng cộng $660.\n\nThời gian: bữa sáng bắt đầu từ thứ Hai ngay sau khi kết thúc gây quỹ và kéo dài tám tuần. Chúng mình cân các bé lúc bắt đầu, giữa chừng và lúc kết thúc.\n\nBằng chứng: hóa đơn đi chợ, bảng điểm danh, và biểu đồ cân nặng ẩn danh có chữ ký của cô hộ sinh trong làng. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng.",
      location: "Cianjur, Tây Java, Indonesia",
      stages: [],
    },
  },
  "surabaya-river-cleanup": {
    en: {
      title: "Gloves, nets and a boat for our Saturday river clean-up",
      summary: "Every Saturday morning about 25 of us pull plastic out of the canal that runs past our kampung in Surabaya.",
      story: "Every Saturday morning about 25 of us pull plastic out of the canal that runs past our kampung in Surabaya. Most of us are students and motorbike taxi drivers. We have done 14 clean-ups since August with borrowed rakes and our bare hands and collected over 900 kilos of waste, but the worst of it floats in the middle of the canal where we cannot reach.\n\nThis cause equips us properly: 30 pairs of thick rubber gloves ($60), 10 long-handled nets and rakes ($75), 40 heavy-duty sacks ($25), life jackets for the two volunteers on the water ($60), and the rental of a small fibreglass boat for eight Saturdays ($90). Total $310.\n\nTimeline: the equipment is bought before the first Saturday after funding closes, and the boat is booked for eight weeks in a row.\n\nProof: shop receipts, the boat rental note, and a photo log of each Saturday with the weight of the sacks we hand over to the waste bank. The money is held in escrow until donors rate the proof.",
      location: "Surabaya, East Java, Indonesia",
      stages: [],
    },
    tl: {
      title: "Gloves, net at bangka para sa Saturday river clean-up namin",
      summary: "Tuwing Sabado ng umaga, mga 25 sa amin ang nag-aalis ng plastik sa kanal na dumadaan sa kampung namin sa Surabaya.",
      story: "Tuwing Sabado ng umaga, mga 25 sa amin ang nag-aalis ng plastik sa kanal na dumadaan sa kampung namin sa Surabaya. Karamihan sa amin ay estudyante at motorbike taxi driver. Nakaka-14 na clean-up na kami mula noong August gamit ang hiram na kalaykay at mga kamay lang namin, at nakaipon na ng mahigit 900 kilong basura, pero ang pinakamarami ay lumulutang sa gitna ng kanal kung saan hindi namin maabot.\n\nDito kami magkakaroon ng maayos na gamit: 30 pares ng makapal na rubber gloves ($60), 10 mahahabang net at kalaykay ($75), 40 heavy-duty na sako ($25), life jacket para sa dalawang volunteer na nasa tubig ($60), at upa sa maliit na fibreglass na bangka para sa walong Sabado ($90). Kabuuan: $310.\n\nTimeline: bibilhin ang mga gamit bago ang unang Sabado pagsara ng funding, at naka-book ang bangka nang walong sunod-sunod na linggo.\n\nProof: mga resibo ng tindahan, ang rental note ng bangka, at photo log ng bawat Sabado kasama ang timbang ng mga sakong ibinibigay namin sa waste bank. Nasa escrow ang pera hanggang ma-rate ng mga donor ang proof.",
      location: "Surabaya, East Java, Indonesia",
      stages: [],
    },
    id: {
      title: "Sarung tangan, jaring, dan perahu untuk bersih-bersih kali tiap Sabtu",
      summary: "Setiap Sabtu pagi, sekitar 25 orang dari kami mengangkat sampah plastik dari kali yang melintasi kampung kami di Surabaya.",
      story: "Setiap Sabtu pagi, sekitar 25 orang dari kami mengangkat sampah plastik dari kali yang melintasi kampung kami di Surabaya. Kebanyakan dari kami pelajar dan tukang ojek. Sejak Agustus kami sudah 14 kali bersih-bersih dengan garu pinjaman dan tangan kosong, dan mengumpulkan lebih dari 900 kilo sampah, tapi sampah yang paling parah mengapung di tengah kali, di tempat yang tidak bisa kami jangkau.\n\nGalang dana ini melengkapi peralatan kami dengan layak: 30 pasang sarung tangan karet tebal ($60), 10 jaring dan garu bergagang panjang ($75), 40 karung tebal ($25), pelampung untuk dua relawan yang turun ke air ($60), dan sewa perahu fiberglass kecil selama delapan hari Sabtu ($90). Total $310.\n\nJadwal: peralatan dibeli sebelum Sabtu pertama setelah galang dana ditutup, dan perahunya dipesan untuk delapan minggu berturut-turut.\n\nBukti: nota toko, nota sewa perahu, dan catatan foto setiap Sabtu beserta berat karung yang kami serahkan ke bank sampah. Dana ditahan di escrow sampai donatur menilai buktinya.",
      location: "Surabaya, Jawa Timur, Indonesia",
      stages: [],
    },
    vi: {
      title: "Găng tay, vợt và thuyền cho buổi dọn sông sáng thứ Bảy",
      summary: "Sáng thứ Bảy nào cũng có khoảng 25 người chúng mình vớt rác nhựa khỏi con kênh chảy qua kampung ở Surabaya.",
      story: "Sáng thứ Bảy nào cũng có khoảng 25 người chúng mình vớt rác nhựa khỏi con kênh chảy qua kampung ở Surabaya. Phần lớn là sinh viên và tài xế xe ôm. Từ tháng Tám tới nay chúng mình đã dọn 14 lần bằng cào đi mượn và tay không, gom được hơn 900 kg rác, nhưng chỗ tệ nhất lại trôi giữa kênh, nơi chúng mình không với tới.\n\nĐợt gây quỹ này giúp chúng mình có đồ nghề đàng hoàng: 30 đôi găng cao su dày ($60), 10 cây vợt và cào cán dài ($75), 40 bao tải loại bền ($25), áo phao cho hai tình nguyện viên ở dưới nước ($60), và thuê một chiếc thuyền composite nhỏ trong tám thứ Bảy ($90). Tổng cộng $310.\n\nThời gian: đồ nghề được mua trước thứ Bảy đầu tiên sau khi kết thúc gây quỹ, và thuyền được đặt liền tám tuần.\n\nBằng chứng: hóa đơn cửa hàng, giấy thuê thuyền, và nhật ký ảnh từng thứ Bảy kèm cân nặng các bao rác chúng mình giao cho ngân hàng rác. Tiền được giữ trong ký quỹ cho đến khi người quyên góp đánh giá bằng chứng.",
      location: "Surabaya, Đông Java, Indonesia",
      stages: [],
    },
  },
  // Not from the seed pack: Salapi's own example cause on Cause v4 (its first), created in the app on 20 Dec 2026.
  "garut-school-garden": {
    en: {
      title: "Seed packets for a school garden in Garut",
      summary: "Behind our village primary school in Garut there is a strip of land nobody has used for years. This term, 28 fourth graders and their teacher want to turn it into a vegetable garden they look after themselves.",
      story: "Behind our village primary school in Garut there is a strip of land nobody has used for years. This term, 28 fourth graders and their teacher want to turn it into a vegetable garden they look after themselves.\n\nYour gift buys what they still need to start:\n- Seed packets for spinach, chili and tomato, one row for every student\n- Six small watering cans\n- Bamboo stakes and string for the tomato rows\n\nEach child plants a row, waters it before class and keeps a simple growth diary. What they harvest goes home to their families, and the class learns where food comes from by growing it.\n\nOnce the seeds and tools are bought, I will post the receipts and photos of planting day as proof, and you rate it before the funds are released.\n\nIllustrative example cause on Stellar Testnet. Photos are AI concept scenes.",
      location: "Garut, Indonesia",
      stages: [],
    },
    tl: {
      title: "Mga binhi para sa taniman ng paaralan sa Garut",
      summary: "Sa likod ng elementary school ng village namin sa Garut, may kapirasong lupa na ilang taon nang walang gumagamit. Ngayong term, gusto ng 28 fourth grader at ng guro nila na gawin itong taniman ng gulay na sila mismo ang mag-aalaga.",
      story: "Sa likod ng elementary school ng village namin sa Garut, may kapirasong lupa na ilang taon nang walang gumagamit. Ngayong term, gusto ng 28 fourth grader at ng guro nila na gawin itong taniman ng gulay na sila mismo ang mag-aalaga.\n\nBibilhin ng ambag mo ang mga kailangan pa nila para makapagsimula:\n- Mga pakete ng binhi ng spinach, sili at kamatis, isang hanay para sa bawat estudyante\n- Anim na maliliit na regadera\n- Mga tulos na kawayan at tali para sa mga hanay ng kamatis\n\nMagtatanim ang bawat bata ng isang hanay, didiligan ito bago magklase, at isusulat ang paglaki nito sa isang simpleng diary. Iuuwi nila sa pamilya ang ani, at matututunan ng klase kung saan galing ang pagkain sa pamamagitan ng pagtatanim nito.\n\nKapag nabili na ang mga binhi at gamit, ipo-post ko ang mga resibo at litrato ng araw ng pagtatanim bilang patunay, at ire-rate mo ito bago ilabas ang pondo.\n\nHalimbawang cause lang ito sa Stellar Testnet. Mga eksenang konsepto na gawa ng AI ang mga litrato.",
      location: "Garut, Indonesia",
      stages: [],
    },
    id: {
      title: "Benih sayur untuk kebun sekolah di Garut",
      summary: "Di belakang SD desa kami di Garut ada sebidang tanah yang sudah bertahun-tahun tidak dipakai. Semester ini, 28 siswa kelas empat dan guru mereka ingin mengubahnya menjadi kebun sayur yang mereka rawat sendiri.",
      story: "Di belakang SD desa kami di Garut ada sebidang tanah yang sudah bertahun-tahun tidak dipakai. Semester ini, 28 siswa kelas empat dan guru mereka ingin mengubahnya menjadi kebun sayur yang mereka rawat sendiri.\n\nDonasimu dipakai untuk membeli yang masih mereka butuhkan:\n- Benih bayam, cabai, dan tomat, satu baris untuk setiap siswa\n- Enam gembor kecil\n- Ajir bambu dan tali untuk barisan tomat\n\nSetiap anak menanam satu baris, menyiramnya sebelum pelajaran dimulai, dan mencatat pertumbuhannya di buku harian sederhana. Hasil panennya dibawa pulang untuk keluarga, dan seluruh kelas belajar dari mana makanan berasal dengan menanamnya sendiri.\n\nSetelah benih dan alatnya dibeli, aku akan mengunggah nota dan foto hari menanam sebagai bukti, lalu kamu menilainya sebelum dana dicairkan.\n\nIni contoh galang dana di Stellar Testnet. Fotonya adegan konsep buatan AI.",
      location: "Garut, Indonesia",
      stages: [],
    },
    vi: {
      title: "Hạt giống cho vườn rau của trường học ở Garut",
      summary: "Phía sau trường tiểu học của làng chúng mình ở Garut có một dải đất nhiều năm nay không ai dùng. Học kỳ này, 28 em học sinh lớp bốn cùng giáo viên của các em muốn biến nơi đó thành vườn rau do chính các em chăm sóc.",
      story: "Phía sau trường tiểu học của làng chúng mình ở Garut có một dải đất nhiều năm nay không ai dùng. Học kỳ này, 28 em học sinh lớp bốn cùng giáo viên của các em muốn biến nơi đó thành vườn rau do chính các em chăm sóc.\n\nKhoản quyên góp của bạn mua những thứ các em còn thiếu để bắt đầu:\n- Các gói hạt giống rau bina, ớt và cà chua, mỗi học sinh một luống\n- Sáu bình tưới nhỏ\n- Cọc tre và dây buộc cho các luống cà chua\n\nMỗi em trồng một luống, tưới nước trước giờ học và ghi nhật ký đơn giản về cây lớn lên. Rau thu hoạch được các em mang về cho gia đình, và cả lớp học được thức ăn đến từ đâu khi tự tay trồng.\n\nKhi đã mua hạt giống và dụng cụ, mình sẽ đăng hóa đơn và ảnh ngày trồng cây làm bằng chứng, và bạn đánh giá trước khi tiền được giải ngân.\n\nĐây là ví dụ minh họa trên Stellar Testnet. Ảnh là cảnh ý tưởng do AI tạo.",
      location: "Garut, Indonesia",
      stages: [],
    },
  },
} as const satisfies Record<string, Record<Locale, SeedText>>;

export type SeedCauseSlug = keyof typeof SEED_CAUSE_CONTENT;

/** The Cause v2 (XLM), v3 and v4 (USDC) Testnet contracts the seed causes live on (`lib/server/stellar.ts`). */
export const SEED_CAUSE_CONTRACTS = {
  v2: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
  v3: "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH",
  v4: "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55",
} as const;

type SeedDeployment = keyof typeof SEED_CAUSE_CONTRACTS;

/**
 * Which seeded story each campaign id holds, read on chain on 7 Dec 2026 (seed logs `scripts/seed/seed-log-usdc.json`,
 * `xlm-copies-log.json`). Cause v2 also holds 11 seeded stories without a translation yet (v2-18, 19, 21-29); they and
 * every other id read as written.
 */
const SEED_CAUSE_IDS: Readonly<Record<SeedDeployment, Readonly<Record<string, SeedCauseSlug>>>> = {
  v4: { 1: "garut-school-garden" },
  v3: {
    1: "lombok-solar-lamps", 2: "iloilo-waiting-shed", 3: "tegal-cataract-surgery", 4: "hue-physiotherapy",
    5: "garut-flood-cleanup", 6: "guiuan-storm-relief", 7: "kupang-school-kits", 8: "benguet-reading-corner",
    9: "medan-twins-support", 10: "quezon-sari-sari-restock", 11: "penjaringan-elderly-meals", 12: "cianjur-toddler-breakfast",
    13: "surabaya-river-cleanup", 14: "lombok-solar-lamps", 15: "cianjur-toddler-breakfast", 16: "surabaya-river-cleanup",
  },
  v2: {
    6: "lombok-solar-lamps", 7: "iloilo-waiting-shed", 8: "tegal-cataract-surgery", 9: "hue-physiotherapy",
    10: "garut-flood-cleanup", 11: "guiuan-storm-relief", 12: "kupang-school-kits", 13: "benguet-reading-corner",
    14: "medan-twins-support", 15: "quezon-sari-sari-restock", 16: "penjaringan-elderly-meals", 17: "cianjur-toddler-breakfast",
    20: "surabaya-river-cleanup",
    30: "lombok-solar-lamps", 31: "iloilo-waiting-shed", 32: "tegal-cataract-surgery", 33: "hue-physiotherapy",
    34: "garut-flood-cleanup", 35: "guiuan-storm-relief", 36: "kupang-school-kits", 37: "benguet-reading-corner",
    38: "medan-twins-support", 39: "quezon-sari-sari-restock", 40: "penjaringan-elderly-meals", 41: "cianjur-toddler-breakfast",
    42: "garut-flood-cleanup", 43: "penjaringan-elderly-meals", 44: "cianjur-toddler-breakfast", 45: "lombok-solar-lamps",
    46: "kupang-school-kits", 47: "tegal-cataract-surgery", 48: "medan-twins-support", 49: "iloilo-waiting-shed",
    50: "guiuan-storm-relief", 51: "benguet-reading-corner", 52: "quezon-sari-sari-restock", 53: "hue-physiotherapy",
    54: "surabaya-river-cleanup", 55: "lombok-solar-lamps", 56: "tegal-cataract-surgery", 57: "garut-flood-cleanup",
    58: "kupang-school-kits", 59: "medan-twins-support", 60: "penjaringan-elderly-meals", 61: "cianjur-toddler-breakfast",
    62: "iloilo-waiting-shed", 63: "guiuan-storm-relief", 64: "benguet-reading-corner", 65: "quezon-sari-sari-restock",
    66: "hue-physiotherapy",
  },
};

/** A cause as a screen knows it: a route id (`"v3-12"`, `"v2-61"`), or its contract and bare campaign id. */
export type SeedCauseRef = { routeId: string } | { contractId: string; id: string };

export type SeedCauseText = Readonly<{
  title: string; summary: string; story: string; location: string;
  /** A recurring cause's stage title in this language, or the given title when it is not one of the seeded stages. */
  stage: (title: string) => string;
  /** An illustrated disaster's cover photo, its other photos and its video (lib/disaster-showcase.ts), drawn over the cause's
   *  own; absent otherwise. */
  cover?: string; morePhotos?: string[]; video?: string;
}>;

function seedSlug(ref: SeedCauseRef, englishTitle: string): SeedCauseSlug | null {
  let deployment: SeedDeployment | null = null;
  let id: string | null = null;
  if ("routeId" in ref) {
    const match = /^(v[234])-([1-9]\d{0,19})$/.exec(ref.routeId);
    if (match) { deployment = match[1] as SeedDeployment; id = match[2]; }
  } else {
    deployment = (Object.keys(SEED_CAUSE_CONTRACTS) as SeedDeployment[]).find(key => SEED_CAUSE_CONTRACTS[key] === ref.contractId) ?? null;
    id = /^[1-9]\d{0,19}$/.test(ref.id) ? ref.id : null;
  }
  if (!deployment || !id) return null;
  const slug = Object.hasOwn(SEED_CAUSE_IDS[deployment], id) ? SEED_CAUSE_IDS[deployment][id] : null;
  // The id alone is not enough: a cause that reuses it with other text keeps its own text.
  return slug && SEED_CAUSE_CONTENT[slug].en.title === englishTitle ? slug : null;
}

/** The budget lines the illustrated disasters hold on chain, in tl, id and vi (no other example cause has a budget). */
const SEED_BUDGET_ITEMS: Readonly<Record<string, readonly [tl: string, id: string, vi: string]>> = {
  "Pack: masks, eye drops, water": ["Pack: mask, eye drops, tubig", "Paket: masker, obat tetes mata, air", "Gói: khẩu trang, thuốc nhỏ mắt, nước"],
  "Transport from Pontianak": ["Biyahe mula Pontianak", "Ongkos angkut dari Pontianak", "Vận chuyển từ Pontianak"],
  "Pack: tarp, family kit, water": ["Pack: tarpaulin, family kit, tubig", "Paket: terpal, paket keluarga, air", "Gói: bạt, bộ đồ dùng gia đình, nước"],
};
const seedBudgetItem = (item: string, locale: Locale | string | undefined) => {
  const row = Object.hasOwn(SEED_BUDGET_ITEMS, item) ? SEED_BUDGET_ITEMS[item] : null;
  return (locale === "tl" ? row?.[0] : locale === "id" ? row?.[1] : locale === "vi" ? row?.[2] : null) ?? item;
};

/** The seeded cause's text in `locale`, or null: English, an unknown cause, or a title that is not the seeded one. */
export function seedCauseText(ref: SeedCauseRef, englishTitle: string, locale: Locale | string | undefined): SeedCauseText | null {
  // Row I (owner, 13 Dec 2026): an illustrated disaster cause reads its illustration in every language, English too.
  const showcase = disasterShowcase(ref, englishTitle);
  if (showcase) {
    const { title, summary, story, location } = showcase.text[showcaseLocale(locale)];
    return { title, summary, story, location, stage: stage => stage, cover: showcase.photos[0].src,
      morePhotos: showcase.photos.slice(1).map(photo => photo.src), video: showcase.video.src };
  }
  if (locale !== "tl" && locale !== "id" && locale !== "vi") return null;
  const slug = seedSlug(ref, englishTitle);
  if (!slug) return null;
  const english = SEED_CAUSE_CONTENT[slug].en;
  const text = SEED_CAUSE_CONTENT[slug][locale];
  return {
    title: text.title, summary: text.summary, story: text.story, location: text.location,
    stage: title => {
      const index = (english.stages as readonly string[]).indexOf(title);
      return index >= 0 ? text.stages[index] ?? title : title;
    },
  };
}

/** The title a screen shows for a cause: the seeded translation, else the title as given. */
export function seedCauseTitle(ref: SeedCauseRef, title: string, locale: Locale | string | undefined): string {
  return seedCauseText(ref, title, locale)?.title ?? title;
}

/** The cover that goes with `seedCauseTitle`, the same in every language: an illustrated disaster's own, else `coverSrc`.
 *  For where a row is made with its title still as the cause has it. */
export function seedCauseCover(ref: SeedCauseRef, title: string, coverSrc: string | null): string | null {
  return seedCauseText(ref, title, "en")?.cover ?? coverSrc;
}

/** A cause row (catalog card, Home pick) with its title, summary and place in `locale`; the same row when not seeded. */
export function localizeSeedCause<T extends { title: string; summary?: string; location?: string; place?: string; coverSrc?: string | null; morePhotos?: string[]; video?: string }>(
  ref: SeedCauseRef, row: T, locale: Locale | string | undefined): T {
  const text = seedCauseText(ref, row.title, locale);
  if (!text) return row;
  return {
    ...row, title: text.title,
    ...(typeof row.summary === "string" ? { summary: text.summary } : {}),
    ...(typeof row.location === "string" ? { location: text.location } : {}),
    ...(typeof row.place === "string" ? { place: text.location } : {}),
    ...(text.cover && "coverSrc" in row ? { coverSrc: text.cover } : {}),
    ...(text.morePhotos && "morePhotos" in row ? { morePhotos: text.morePhotos } : {}),
    ...(text.video && "video" in row ? { video: text.video } : {}),
  };
}

/**
 * A Home cause row (Home picks, Quick donate) with its title, cover and organizer place in `locale`, the same text the
 * cause and donate pages show (an illustrated disaster's own title in English too); the same row when not seeded.
 * Localizing twice is harmless: a translated title no longer matches the English or chain title.
 */
export function localizeHomeCause<T extends { id: string; title: string; coverSrc: string | null; morePhotos?: string[]; video?: string; organizer?: { place: string } }>(
  cause: T, locale: Locale | string | undefined): T {
  const text = seedCauseText({ routeId: cause.id }, cause.title, locale);
  if (!text) return cause;
  // An illustrated disaster shows its own photos after the cover too, never the chain cause's (Quick donate's story).
  return { ...cause, title: text.title, ...(text.cover ? { coverSrc: text.cover, morePhotos: text.morePhotos, video: text.video } : {}),
    ...(cause.organizer ? { organizer: { ...cause.organizer, place: text.location } } : {}) };
}

/**
 * A cause page's record (title, summary, stage titles) and its verified publication (place, story) in `locale`, for
 * the cause detail and donate screens. The same objects when the cause is not a seeded one. An illustrated disaster
 * (lib/disaster-showcase.ts) also shows its own photos and clip in place of the cause's.
 */
export function localizeSeedCampaign<C extends { title: string; summary: string; stages: ReadonlyArray<{ title: string }> },
  D extends { place: string; story?: string; coverSrc?: string; media?: Array<{ url: string; type: string; cover: boolean }>; budget?: ReadonlyArray<{ item: string }> | null }>(
  routeId: string, campaign: C, display: D | undefined, locale: Locale | string | undefined) {
  const text = seedCauseText({ routeId }, campaign.title, locale);
  if (!text) return { campaign, display };
  const showcase = disasterShowcase({ routeId }, campaign.title);
  const media = showcase ? {
    coverSrc: showcase.photos[0].src,
    media: [...showcase.photos.map((photo, index) => ({ url: photo.src, type: "image", cover: index === 0 })),
      { url: showcase.video.src, type: "video", cover: false }],
  } : {};
  return {
    campaign: { ...campaign, title: text.title, summary: text.summary,
      stages: campaign.stages.map(stage => ({ ...stage, title: text.stage(stage.title) })) } as C,
    display: display ? { ...display, place: text.location, story: text.story, ...media,
      ...(display.budget ? { budget: display.budget.map(line => ({ ...line, item: seedBudgetItem(line.item, locale) })) } : {}) } as D : display,
  };
}
