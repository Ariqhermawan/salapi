import type { Locale } from "./config";

/** The web version's Causes page (components/web/WebCauses, owner's Galeri v2.6 mockup, 16 Dec 2026). English is the
 *  key; each row is [Tagalog, Indonesian, Vietnamese]. `{n}`, `{name}` and `{amount}` are filled by `webCausesCopy`.
 *  Words already in another dictionary (Causes, Trending, Donate, Organizer…) are read from there. */
export const WEB_CAUSES_COPY = {
  "Causes in numbers": ["Mga cause sa bilang", "Galang dana dalam angka", "Các chiến dịch qua con số"],
  "Live on Stellar Testnet": ["Live sa Stellar Testnet", "Live di Stellar Testnet", "Trực tiếp trên Stellar Testnet"],
  "Raised for causes": ["Nalikom para sa mga cause", "Terkumpul untuk galang dana", "Đã quyên cho các chiến dịch"],
  "Donors": ["Mga donor", "Donatur", "Nhà hảo tâm"],
  "Registered organizers": ["Mga rehistradong organizer", "Penggalang terdaftar", "Người gây quỹ đã đăng ký"],
  "Browse": ["Mag-browse", "Jelajahi", "Duyệt"],
  "Highlights": ["Mga tampok", "Sorotan", "Nổi bật"],
  "From live numbers": ["Mula sa live na bilang", "Dari angka live", "Theo số liệu trực tiếp"],
  "Closest to goal": ["Pinakamalapit sa target", "Paling dekat target", "Gần mục tiêu nhất"],
  "Most donors this week": ["Pinakamaraming donor ngayong linggo", "Donatur terbanyak minggu ini", "Nhiều nhà hảo tâm nhất tuần này"],
  "Started in the last 14 days": ["Nagsimula sa nakaraang 14 na araw", "Dimulai dalam 14 hari terakhir", "Bắt đầu trong 14 ngày qua"],
  // The phone's Donate tabs say the rule their list follows.
  "Based on causes you helped": ["Batay sa mga natulungan mong cause", "Dari galang dana yang pernah kamu bantu", "Dựa trên chiến dịch bạn đã giúp"],
  "3 or more donors in 7 days": ["3 o higit pang donor sa 7 araw", "3 donatur atau lebih dalam 7 hari", "Từ 3 nhà hảo tâm trong 7 ngày"],
  "Halfway or more, closest first": ["Lampas kalahati, pinakamalapit muna", "Sudah separuh lebih, terdekat dulu", "Đã quá nửa, gần nhất trước"],
  "Still taking gifts, closest to goal first": ["Tumatanggap pa ng donasyon, nauuna ang pinakamalapit sa target",
    "Masih menerima donasi, yang paling dekat target lebih dulu", "Vẫn đang nhận quyên góp, gần mục tiêu nhất xếp trước"],
  "{n} donor this week": ["{n} donor ngayong linggo", "{n} donatur minggu ini", "{n} nhà hảo tâm tuần này"],
  "{n} donors this week": ["{n} donor ngayong linggo", "{n} donatur minggu ini", "{n} nhà hảo tâm tuần này"],
  "Started today": ["Nagsimula ngayon", "Dimulai hari ini", "Bắt đầu hôm nay"],
  "Started {n} day ago": ["Nagsimula {n} araw na ang nakalipas", "Dimulai {n} hari lalu", "Bắt đầu {n} ngày trước"],
  "Started {n} days ago": ["Nagsimula {n} araw na ang nakalipas", "Dimulai {n} hari lalu", "Bắt đầu {n} ngày trước"],
  "{amount} to go": ["{amount} pa ang kulang", "Kurang {amount}", "Còn thiếu {amount}"],
  "+{amount} just now": ["+{amount} ngayon lang", "+{amount} baru saja", "+{amount} vừa xong"],
  "Spotlight": ["Tampok", "Sorotan utama", "Tiêu điểm"],
  "Trending first, then closest to goal": ["Trending muna, saka ang pinakamalapit sa target", "Trending dulu, lalu yang paling dekat target",
    "Thịnh hành trước, rồi gần mục tiêu nhất"],
  "The one {name} cause still taking gifts": ["Ang nag-iisang {name} cause na tumatanggap pa ng donasyon",
    "Satu-satunya galang dana {name} yang masih menerima donasi", "Chiến dịch {name} duy nhất còn nhận quyên góp"],
  "Raised so far": ["Nalikom na", "Terkumpul sejauh ini", "Đã quyên được"],
  "Funding now": ["Nangangalap ngayon", "Sedang menggalang", "Đang gây quỹ"],
  "Browse {name} causes": ["Tingnan ang mga {name} cause", "Jelajahi galang dana {name}", "Xem các chiến dịch {name}"],
  "Your picks": ["Mga pinili para sa iyo", "Pilihanmu", "Lựa chọn của bạn"],
  "Explore": ["Tingnan", "Jelajahi", "Khám phá"],
  "Only one {name} cause so far": ["Iisa pa lang ang {name} cause", "Baru ada satu galang dana {name}", "Mới có một chiến dịch {name}"],
  "Know a group doing this kind of work? Their cause can be the next one here.": [
    "May kilala ka bang grupong gumagawa nito? Puwedeng sila ang susunod na cause dito.",
    "Kenal kelompok yang melakukan hal seperti ini? Galang dana mereka bisa jadi yang berikutnya di sini.",
    "Bạn biết nhóm nào đang làm việc này? Chiến dịch của họ có thể là chiến dịch tiếp theo ở đây.",
  ],
  "Previous photo": ["Naunang larawan", "Foto sebelumnya", "Ảnh trước"],
  "Next photo": ["Susunod na larawan", "Foto berikutnya", "Ảnh tiếp theo"],
  "Open {name}": ["Buksan ang {name}", "Buka {name}", "Mở {name}"],
  "Picked for you": ["Pinili para sa iyo", "Dipilih untukmu", "Chọn cho bạn"],
  "Causes close to the ones you helped, and a few that still need a first push.": [
    "Mga cause na kahawig ng mga natulungan mo, at ilang nangangailangan pa ng unang tulak.",
    "Galang dana yang mirip dengan yang pernah kamu bantu, dan beberapa yang masih butuh dorongan pertama.",
    "Những chiến dịch gần với những gì bạn đã giúp, và vài chiến dịch còn cần cú hích đầu tiên.",
  ],
  // Each category page opens with a line of its own (Galeri v2 mockup), in the create wizard's order.
  "Fix the small things a neighbourhood needs": ["Ayusin ang maliliit na kailangan ng kapitbahayan", "Benahi hal kecil yang dibutuhkan lingkungan",
    "Sửa những điều nhỏ khu phố cần"],
  "Lamps, sheds and shared spaces a whole lane or village uses every day.": [
    "Mga ilaw, silungan at pinagsasaluhang lugar na ginagamit ng buong eskinita o baryo araw-araw.",
    "Lampu, halte dan ruang bersama yang dipakai satu gang atau desa setiap hari.",
    "Đèn, mái che và không gian chung cả con hẻm hay ngôi làng dùng mỗi ngày.",
  ],
  "Help someone get the care they need": ["Tulungan ang isang tao na makuha ang pangangalagang kailangan niya", "Bantu seseorang mendapat perawatan yang ia butuhkan",
    "Giúp một người được chăm sóc như họ cần"],
  "Surgery, therapy and recovery for people who can't cover it alone.": [
    "Operasyon, therapy at paggaling para sa mga hindi kayang bayaran ito nang mag-isa.",
    "Operasi, terapi dan pemulihan bagi orang yang tak sanggup menanggungnya sendiri.",
    "Phẫu thuật, trị liệu và hồi phục cho những người không thể tự lo.",
  ],
  "Help families recover after a disaster": ["Tulungang makabangon ang mga pamilya pagkatapos ng sakuna", "Bantu keluarga pulih setelah bencana",
    "Giúp các gia đình hồi phục sau thiên tai"],
  "Tarps, food, water and clean-up kits for homes hit by storms and floods.": [
    "Mga trapal, pagkain, tubig at panlinis para sa mga bahay na tinamaan ng bagyo at baha.",
    "Terpal, makanan, air dan perlengkapan bersih-bersih untuk rumah yang terkena badai dan banjir.",
    "Bạt, thức ăn, nước và bộ dọn dẹp cho những ngôi nhà bị bão lũ.",
  ],
  "Give a child what they need to learn": ["Ibigay sa bata ang kailangan niya para matuto", "Beri anak apa yang ia butuhkan untuk belajar",
    "Cho trẻ những gì các em cần để học"],
  "Books, school kits and reading corners for kids who go without.": [
    "Mga libro, gamit sa eskwela at reading corner para sa mga batang wala nito.",
    "Buku, perlengkapan sekolah dan pojok baca untuk anak-anak yang tak punya.",
    "Sách, đồ dùng học tập và góc đọc cho những em còn thiếu.",
  ],
  "Help a family get back on its feet": ["Tulungang makabangon muli ang isang pamilya", "Bantu keluarga bangkit kembali", "Giúp một gia đình đứng dậy"],
  "Rent, stock and daily basics for families going through a hard stretch.": [
    "Upa, paninda at pang-araw-araw na pangangailangan ng mga pamilyang dumaraan sa mahirap na panahon.",
    "Sewa, stok dagangan dan kebutuhan harian untuk keluarga yang sedang melewati masa sulit.",
    "Tiền thuê nhà, hàng hóa và nhu yếu phẩm cho những gia đình đang gặp khó khăn.",
  ],
  "Put a warm meal on someone's table": ["Maghain ng mainit na pagkain sa mesa ng iba", "Hadirkan makanan hangat di meja seseorang",
    "Mang bữa ăn nóng đến bàn ai đó"],
  "Regular meals for toddlers and elders, cooked by people who know them.": [
    "Regular na pagkain para sa mga bata at nakatatanda, niluto ng mga taong kilala sila.",
    "Makan rutin untuk balita dan lansia, dimasak oleh orang yang mengenal mereka.",
    "Bữa ăn đều đặn cho trẻ nhỏ và người già, do những người quen biết họ nấu.",
  ],
  "Give an animal a safe place to heal": ["Bigyan ang hayop ng ligtas na lugar para gumaling", "Beri hewan tempat aman untuk pulih",
    "Cho động vật một nơi an toàn để hồi phục"],
  "Food, vets and shelter for strays and rescued animals.": [
    "Pagkain, beterinaryo at tirahan para sa mga ligaw at nasagip na hayop.",
    "Makanan, dokter hewan dan tempat berteduh untuk hewan liar dan hewan yang diselamatkan.",
    "Thức ăn, bác sĩ thú y và chỗ ở cho động vật hoang và được cứu hộ.",
  ],
  "Back the people who show up": ["Suportahan ang mga taong laging nandiyan", "Dukung orang-orang yang turun tangan", "Ủng hộ những người luôn có mặt"],
  "Neighbours giving their weekends. Help them with the gear the work needs.": [
    "Mga kapitbahay na nagbibigay ng kanilang weekend. Tulungan sila sa gamit na kailangan ng trabaho.",
    "Tetangga yang menyisihkan akhir pekannya. Bantu mereka dengan perlengkapan yang dibutuhkan.",
    "Những người hàng xóm dành cả cuối tuần. Giúp họ có dụng cụ cho công việc.",
  ],
  "Back the people who make things": ["Suportahan ang mga taong lumilikha", "Dukung orang-orang yang berkarya", "Ủng hộ những người sáng tạo"],
  "Tools, materials and time for local makers, artists and writers.": [
    "Mga gamit, materyales at oras para sa mga lokal na gumagawa, artist at manunulat.",
    "Alat, bahan dan waktu untuk perajin, seniman dan penulis lokal.",
    "Dụng cụ, vật liệu và thời gian cho thợ thủ công, nghệ sĩ và người viết địa phương.",
  ],
  "Help a family keep a roof overhead": ["Tulungan ang isang pamilya na may bubong sa ulo", "Bantu keluarga tetap punya atap", "Giúp một gia đình giữ mái nhà"],
  "Repairs, rent and safer homes for families who need them.": [
    "Pagkukumpuni, upa at mas ligtas na tahanan para sa mga pamilyang nangangailangan.",
    "Perbaikan, sewa dan rumah yang lebih aman untuk keluarga yang membutuhkan.",
    "Sửa chữa, tiền thuê và nhà an toàn hơn cho những gia đình cần.",
  ],
  "Look after the place we all share": ["Alagaan ang lugar na pinagsasaluhan natin", "Rawat tempat yang kita tinggali bersama", "Chăm sóc nơi chúng ta cùng sống"],
  "Clean-ups, trees and care for rivers, coasts and green spaces.": [
    "Paglilinis, pagtatanim at pag-aalaga sa mga ilog, baybayin at luntiang lugar.",
    "Bersih-bersih, pohon dan perawatan sungai, pantai dan ruang hijau.",
    "Dọn dẹp, trồng cây và chăm sóc sông, bờ biển và mảng xanh.",
  ],
  "Bring clean water closer to home": ["Ilapit ang malinis na tubig sa tahanan", "Dekatkan air bersih ke rumah", "Đưa nước sạch đến gần nhà hơn"],
  "Wells, filters and water points for families who walk far for it.": [
    "Mga balon, filter at igiban para sa mga pamilyang malayo ang nilalakad para rito.",
    "Sumur, saringan dan titik air untuk keluarga yang berjalan jauh untuk mendapatkannya.",
    "Giếng, bộ lọc và điểm lấy nước cho những gia đình phải đi xa để có nước.",
  ],
  // Quick donate's story mode (WebQuickStory, Galeri v2.6).
  "Photos": ["Mga larawan", "Foto", "Ảnh"],
  "Full page": ["Buong page", "Halaman lengkap", "Trang đầy đủ"],
  "Raised by": ["Nilikom ni", "Digalang oleh", "Gây quỹ bởi"],
  "Goes to": ["Mapupunta kay", "Untuk", "Dành cho"],
  "Recipient": ["Tatanggap", "Penerima", "Người nhận"],
  "Story": ["Kuwento", "Cerita", "Câu chuyện"],
  "Recent donations": ["Mga bagong donasyon", "Donasi terbaru", "Quyên góp gần đây"],
  "{name} gave {amount}": ["Nagbigay si {name} ng {amount}", "{name} berdonasi {amount}", "{name} đã tặng {amount}"],
  "A donor": ["Isang donor", "Seorang donatur", "Một nhà hảo tâm"],
  "No gifts in the last few days. Yours can be the first.": [
    "Walang donasyon nitong mga nakaraang araw. Puwedeng ikaw ang mauna.",
    "Belum ada donasi beberapa hari ini. Jadilah yang pertama.",
    "Chưa có quyên góp nào trong vài ngày qua. Bạn có thể là người đầu tiên.",
  ],
} as const satisfies Record<string, readonly [string, string, string]>;

export type WebCausesPhrase = keyof typeof WEB_CAUSES_COPY;

export function webCausesCopy(locale: Locale | undefined, phrase: WebCausesPhrase, vars: Record<string, string | number> = {}): string {
  const row = WEB_CAUSES_COPY[phrase];
  const text = locale === "tl" ? row[0] : locale === "id" ? row[1] : locale === "vi" ? row[2] : phrase;
  return text.replace(/\{(\w+)\}/g, (hole, key: string) => (key in vars ? String(vars[key]) : hole));
}

/** Each category's opening line and its tone (Galeri v2: a category page wears its own colour). A category the list
 *  does not know yet opens with no line and the brand blue. */
export const WEB_CAUSE_CATEGORY: Record<string, { head: WebCausesPhrase; line: WebCausesPhrase; tone: string }> = {
  "Community": { head: "Fix the small things a neighbourhood needs", line: "Lamps, sheds and shared spaces a whole lane or village uses every day.", tone: "#8b5cf6" },
  "Medical": { head: "Help someone get the care they need", line: "Surgery, therapy and recovery for people who can't cover it alone.", tone: "#ef4444" },
  "Disaster relief": { head: "Help families recover after a disaster", line: "Tarps, food, water and clean-up kits for homes hit by storms and floods.", tone: "#14b8a6" },
  "Education": { head: "Give a child what they need to learn", line: "Books, school kits and reading corners for kids who go without.", tone: "#3b82f6" },
  "Family": { head: "Help a family get back on its feet", line: "Rent, stock and daily basics for families going through a hard stretch.", tone: "#ec4899" },
  "Care & meals": { head: "Put a warm meal on someone's table", line: "Regular meals for toddlers and elders, cooked by people who know them.", tone: "#f97316" },
  "Animal care": { head: "Give an animal a safe place to heal", line: "Food, vets and shelter for strays and rescued animals.", tone: "#84cc16" },
  "Volunteer action": { head: "Back the people who show up", line: "Neighbours giving their weekends. Help them with the gear the work needs.", tone: "#f59e0b" },
  "Creator support": { head: "Back the people who make things", line: "Tools, materials and time for local makers, artists and writers.", tone: "#a855f7" },
  "Housing": { head: "Help a family keep a roof overhead", line: "Repairs, rent and safer homes for families who need them.", tone: "#0ea5e9" },
  "Environment": { head: "Look after the place we all share", line: "Clean-ups, trees and care for rivers, coasts and green spaces.", tone: "#22c55e" },
  "Clean water": { head: "Bring clean water closer to home", line: "Wells, filters and water points for families who walk far for it.", tone: "#06b6d4" },
};
