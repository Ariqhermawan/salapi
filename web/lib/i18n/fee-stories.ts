import type { Locale } from "./config";

// The donor's fee stories behind the i buttons on donate Review and the donation receipt (owner decision, 19-20 Dec
// 2026, canvas "Donate fee stories"): each fee row opens its own story. English is the key; each row is
// [Tagalog, Indonesian, Vietnamese]. Facts the copy relies on: contracts/cause-campaign-v2 (Salapi 1%, Disaster Vault
// 1%, organizer share at most 5% and fixed at create), the tip router (98% / 1% / 1%) and the network fee sponsor. The two
// parts of 1% are one Salapi fee of 2% on the screens (Ariq, 25 Dec 2026), and the platform story says where each half goes.
export const FEE_STORY_COPY = {
  "Why an organizer fee?": ["Bakit may organizer fee?", "Kenapa ada bagian penggalang dana?", "Vì sao có phí người tổ chức?"],
  "Why a platform fee?": ["Bakit may platform fee?", "Kenapa ada biaya platform?", "Vì sao có phí nền tảng?"],

  // Organizer fee
  "Helping is real work": ["Totoong trabaho ang pagtulong", "Membantu itu kerja nyata", "Giúp đỡ là việc thật sự"],
  "Before your gift becomes help, someone shops, packs, rides and hands it over, often after their own day's work.": [
    "Bago maging tulong ang regalo mo, may namimili, nag-iimpake, bumibiyahe at nag-aabot nito, madalas pagkatapos ng sarili nilang trabaho.",
    "Sebelum donasimu jadi bantuan, ada orang yang berbelanja, mengemas, mengantar, dan menyerahkannya, sering kali setelah pekerjaannya sendiri selesai.",
    "Trước khi món quà của bạn thành sự giúp đỡ, có người đi mua, đóng gói, chở đi và trao tận tay, thường là sau một ngày làm việc của chính họ."],
  "A small share for a big effort": ["Maliit na share para sa malaking pagod", "Bagian kecil untuk usaha yang besar", "Một phần nhỏ cho công sức lớn"],
  "It took initiative to start this cause. Then come the hours on the road, the late nights, the fuel, the phone data and the energy they could have spent on their own family. The organizer set their share for all of it, at most 5%, before this cause opened, and it can never go up.": [
    "Kailangan ng inisyatiba para simulan ang fundraiser na ito. Kasunod ang mga oras sa daan, ang mga puyat, ang gas, ang mobile data at ang lakas na sana'y para sa sarili nilang pamilya. Itinakda ng organizer ang share nila para sa lahat ng ito, hanggang 5%, bago mag-open ang fundraiser, at hindi na ito tataas.",
    "Butuh inisiatif untuk memulai galang dana ini. Lalu ada waktu di jalan, malam yang panjang, bensin, kuota, dan tenaga yang sebenarnya bisa mereka berikan untuk keluarganya sendiri. Penggalang dana menetapkan bagiannya untuk semua itu, maksimal 5%, sebelum galang dana ini dibuka, dan angkanya tidak bisa dinaikkan.",
    "Cần có sự chủ động để khởi động mục đích này. Rồi còn những giờ trên đường, những đêm thức khuya, tiền xăng, tiền mạng và sức lực lẽ ra họ dành cho gia đình mình. Người tổ chức đã đặt phần của mình cho tất cả những điều đó, tối đa 5%, trước khi mục đích này mở, và con số này không bao giờ tăng."],
  "Want to thank them more?": ["Gusto mo pa silang pasalamatan?", "Ingin berterima kasih lebih?", "Muốn cảm ơn họ nhiều hơn?"],
  "An extra tip is your own thank-you, on top of your donation. It's optional and sent as its own payment: they receive 98% and Salapi's fee is 2%.": [
    "Ang extra tip ay sarili mong pasasalamat, dagdag sa donation mo. Opsyonal ito at hiwalay na ipinapadala: 98% ang matatanggap nila at 2% ang fee ng Salapi.",
    "Tip tambahan adalah ucapan terima kasihmu sendiri, di luar donasi. Sifatnya pilihan dan dikirim sebagai pembayaran terpisah: mereka menerima 98% dan biaya Salapi 2%.",
    "Tip thêm là lời cảm ơn riêng của bạn, ngoài khoản quyên góp. Tip không bắt buộc và được gửi thành một khoản riêng: họ nhận 98%, còn 2% là phí của Salapi."],
  "One organizer inspires the next": ["Isang organizer, inspirasyon ng susunod", "Satu penggalang dana menginspirasi yang lain", "Một người tổ chức truyền cảm hứng cho người tiếp theo"],
  "A fair share turns helping into work people can live on. When others see that, they start causes too, and every new organizer on Salapi means more families get help.": [
    "Sa patas na share, nagiging trabahong nakabubuhay ang pagtulong. Kapag nakita ito ng iba, nagsisimula rin sila ng fundraiser, at bawat bagong organizer sa Salapi ay mas maraming pamilyang natutulungan.",
    "Bagian yang adil membuat membantu bisa jadi pekerjaan yang menghidupi. Saat orang lain melihatnya, mereka ikut membuka galang dana, dan setiap penggalang dana baru di Salapi berarti semakin banyak keluarga yang terbantu.",
    "Một phần công bằng biến việc giúp đỡ thành công việc có thể nuôi sống người làm. Khi người khác thấy điều đó, họ cũng mở mục đích của mình, và mỗi người tổ chức mới trên Salapi là thêm nhiều gia đình được giúp."],

  // Platform fee: on an earlier cause and on a tip before 25 Dec 2026, half of it goes to the Disaster Vault contract
  "Where the 2% goes": ["Saan napupunta ang 2%", "Ke mana 2% ini disalurkan", "2% này đi đâu"],
  "Half pays the team who build Salapi and the servers that keep every cause online. On this earlier cause, the other half goes to Salapi's disaster aid fund. Its contract fixed that, so it can't be changed.": [
    "Kalahati ang bayad sa team na bumubuo ng Salapi at sa mga server na nagpapanatiling online sa bawat fundraiser. Sa mas naunang fundraiser na ito, napupunta ang kalahati sa pondo ng Salapi para sa tulong sa sakuna. Nakatakda iyon sa contract nito, kaya hindi na mababago.",
    "Separuhnya untuk tim yang membangun Salapi dan server supaya setiap galang dana tetap online. Di galang dana versi lama ini, separuhnya lagi masuk ke dana bantuan bencana Salapi. Itu sudah ditetapkan di kontraknya, jadi tidak bisa diubah.",
    "Một nửa trả cho đội ngũ xây dựng Salapi và máy chủ giúp mọi mục đích luôn trực tuyến. Với mục đích mở từ trước này, nửa còn lại vào quỹ cứu trợ thiên tai của Salapi. Hợp đồng của mục đích đã cố định điều đó nên không thể thay đổi."],
  "Half pays the team who build Salapi and the servers that keep every cause online. On this earlier tip, the other half goes to Salapi's disaster aid fund. The tip contract fixed that, so it can't be changed.": [
    "Kalahati ang bayad sa team na bumubuo ng Salapi at sa mga server na nagpapanatiling online sa bawat fundraiser. Sa mas naunang tip na ito, napupunta ang kalahati sa pondo ng Salapi para sa tulong sa sakuna. Nakatakda iyon sa contract ng tip, kaya hindi na mababago.",
    "Separuhnya untuk tim yang membangun Salapi dan server supaya setiap galang dana tetap online. Untuk tip lama ini, separuhnya lagi masuk ke dana bantuan bencana Salapi. Itu sudah ditetapkan di kontrak tip, jadi tidak bisa diubah.",
    "Một nửa trả cho đội ngũ xây dựng Salapi và máy chủ giúp mọi mục đích luôn trực tuyến. Với khoản tip trước đây này, nửa còn lại vào quỹ cứu trợ thiên tai của Salapi. Hợp đồng tip đã cố định điều đó nên không thể thay đổi."],
  "It pays the developers and the team who build Salapi, so they can look after their own families too, and keeps the servers running so every cause stays online.": [
    "Pambayad ito sa mga developer at team na bumubuo ng Salapi, para maalagaan din nila ang sarili nilang pamilya, at pang-maintain ng mga server para laging online ang bawat fundraiser.",
    "Bagian ini membayar gaji developer dan tim yang membangun Salapi, supaya mereka juga bisa menghidupi keluarganya, dan merawat server supaya setiap galang dana tetap online.",
    "Khoản này trả lương cho các lập trình viên và đội ngũ xây dựng Salapi, để họ cũng lo được cho gia đình mình, và duy trì máy chủ để mọi mục đích luôn trực tuyến."],
  // True while NETWORK_FEE_SPONSOR_MODE=on (docs/usdc-migration/FEE-SPONSORSHIP.md): drop this slide if that ever ends.
  "We pay the network fee for you": ["Kami ang nagbabayad ng network fee mo", "Biaya jaringan kami yang bayar", "Chúng tôi trả phí mạng thay bạn"],
  "Every transfer on Stellar has a small network fee. Salapi pays it, so your whole gift moves, even if you hold no XLM.": [
    "May maliit na network fee ang bawat transfer sa Stellar. Salapi ang nagbabayad nito, kaya buo ang naipapadala mo, kahit wala kang XLM.",
    "Setiap transfer di Stellar ada biaya jaringan kecil. Salapi yang membayarnya, jadi donasimu terkirim utuh, walau kamu tidak punya XLM.",
    "Mỗi giao dịch trên Stellar có một khoản phí mạng nhỏ. Salapi trả khoản đó, nên toàn bộ món quà của bạn được chuyển đi, kể cả khi bạn không có XLM."],
  "Nothing hidden": ["Walang itinatago", "Tidak ada yang disembunyikan", "Không có gì che giấu"],
  "2% is all Salapi takes from your donation, and you see it before you donate. Every amount is public on Stellar.": [
    "2% lang ang kinukuha ng Salapi sa donation mo, at nakikita mo ito bago ka mag-donate. Public sa Stellar ang bawat halaga.",
    "2% adalah satu-satunya bagian Salapi dari donasimu, dan kamu melihatnya sebelum berdonasi. Setiap nominal tercatat terbuka di Stellar.",
    "Salapi chỉ lấy 2% từ khoản quyên góp của bạn, và bạn thấy rõ trước khi quyên góp. Mọi số tiền đều công khai trên Stellar."],

  // Cause receives
  "Most of it is for the cause": ["Halos lahat ay para sa fundraiser", "Sebagian besar untuk galang dana ini", "Phần lớn dành cho mục đích"],
  "After the organizer's share and 2% for Salapi, the rest of your donation is for this cause. It's recorded on Stellar, where anyone can check it.": [
    "Pagkatapos ng share ng organizer at 2% para sa Salapi, para sa fundraiser na ito ang natitira sa donation mo. Nakatala ito sa Stellar, kung saan puwedeng i-check ng kahit sino.",
    "Setelah bagian penggalang dana dan 2% untuk Salapi, sisa donasimu untuk galang dana ini. Semuanya tercatat di Stellar, dan siapa pun bisa mengeceknya.",
    "Sau phần của người tổ chức và 2% cho Salapi, phần còn lại của khoản quyên góp dành cho mục đích này. Mọi thứ được ghi trên Stellar, ai cũng có thể kiểm tra."],
  "Turned into real help": ["Nagiging totoong tulong", "Menjadi bantuan nyata", "Thành sự giúp đỡ thật sự"],
  // One of three, by the cause's payout route: unknown (a receipt), in stages, or straight to the family.
  "It becomes what the cause needs, like books, meals or medicine, and reaches the people waiting.": [
    "Nagiging kailangan ng fundraiser ito, gaya ng libro, pagkain o gamot, at umaabot sa mga naghihintay.",
    "Donasimu menjadi apa yang dibutuhkan galang dana ini, seperti buku, makanan, atau obat, lalu sampai ke orang yang menunggu.",
    "Khoản này trở thành thứ mục đích cần, như sách, bữa ăn hay thuốc men, và đến tay những người đang chờ."],
  "The organizer gets it in stages, each one unlocked by receipts for the last, and turns it into what the cause needs, like books, meals or medicine.": [
    "Paunti-unting natatanggap ito ng organizer, at bawat stage ay nabubuksan ng resibo ng nauna. Ginagawa nila itong kailangan ng fundraiser, gaya ng libro, pagkain o gamot.",
    "Penggalang dana menerimanya bertahap, tiap tahap terbuka setelah ada nota untuk tahap sebelumnya, lalu mengubahnya menjadi apa yang dibutuhkan, seperti buku, makanan, atau obat.",
    "Người tổ chức nhận khoản này theo từng giai đoạn, mỗi giai đoạn mở khi có hóa đơn của giai đoạn trước, rồi biến nó thành thứ mục đích cần, như sách, bữa ăn hay thuốc men."],
  "The family's part goes straight to them. The organizer's share waits until they prove the help arrived and donors like you rate it.": [
    "Diretso sa pamilya ang bahagi nila. Naghihintay ang share ng organizer hanggang may proof na dumating ang tulong at i-rate ito ng mga donor na tulad mo.",
    "Bagian keluarga langsung sampai ke mereka. Bagian penggalang dana menunggu sampai mereka membuktikan bantuan sudah sampai dan donatur sepertimu menilainya.",
    "Phần của gia đình được chuyển thẳng đến họ. Phần của người tổ chức chờ đến khi họ chứng minh sự giúp đỡ đã đến và những nhà hảo tâm như bạn đánh giá."],
  "See what your gift became": ["Tingnan kung ano ang kinahinatnan ng regalo mo", "Lihat donasimu jadi apa", "Xem món quà của bạn đã thành gì"],
  "Proof and updates are posted on the cause page, so you can see the difference you made.": [
    "Ipino-post sa page ng fundraiser ang mga proof at update, para makita mo ang naitulong mo.",
    "Bukti dan kabar terbaru diunggah di halaman galang dana, jadi kamu bisa melihat perubahan yang kamu bantu.",
    "Bằng chứng và cập nhật được đăng trên trang mục đích, để bạn thấy sự khác biệt mình đã tạo ra."],

  // The buttons under every story (components/screens/PrototypeFeeStory.tsx)
  "{n} of {total}": ["{n} sa {total}", "{n} dari {total}", "{n}/{total}"],
  "Slide {n} of {total}": ["Slide {n} sa {total}", "Slide {n} dari {total}", "Trang {n}/{total}"],
  "Slide {n}": ["Slide {n}", "Slide {n}", "Trang {n}"],
  "Got it": ["Gets ko", "Oke, paham", "Đã hiểu"],
  "Next": ["Next", "Lanjut", "Tiếp"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type FeeStoryPhrase = keyof typeof FEE_STORY_COPY;

const column = (locale: Locale | undefined) => locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : -1;

export function feeStoryCopy(locale: Locale | undefined): (phrase: FeeStoryPhrase, vars?: Record<string, number>) => string {
  const index = column(locale);
  return (phrase, vars = {}) => Object.entries(vars).reduce<string>((text, [key, value]) => text.replace(`{${key}}`, String(value)),
    index === -1 ? phrase : FEE_STORY_COPY[phrase][index]);
}
