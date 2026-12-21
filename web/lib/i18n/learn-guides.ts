import type { Locale } from "./config";

// "How Salapi works", after the prototype's Learn13 (src/screens/Learn13.tsx): one question per
// pool, the rules in plain words, then the way in. The cause answer states Cause v2, the rules new
// causes run under (own escrow, 1% Vault + 1% Salapi + 0–5% organizer, proof after the goal or
// deadline, three distinct donor ratings, staged payout, refunds of unpaid stages). The Disaster
// Vault answer keeps the deployed v4 rule rather than the prototype's NGO sentence, because no
// verified NGO registry exists yet. Smart Savings is "Coming soon" in the source, so it has no link.
// The last four answer tester questions of 19 Dec 2026 (C38, C41) from the deployed Cause v2/v3 contract
// (contracts/cause-campaign-v2: RATINGS_REQUIRED 3, REVIEW_WINDOW_SECONDS 7 days, refund signed by each donor) and
// Circle Testnet USDC (docs/operations/deployments.md). Rewrite them when a new Cause contract ships. "What is USDC?" links to the
// USDC FAQ (/learn/usdc, lib/i18n/usdc-faq.ts).

export type LearnGuide = { title: string; body: string[]; bullets?: string[]; link?: string; href?: string };
export type LearnGuidesCopy = { title: string; privacy: string; terms: string; guides: LearnGuide[] };

const COPY: Record<Locale, LearnGuidesCopy> = {
  en: {
    title: "How Salapi works", privacy: "Privacy", terms: "Terms",
    guides: [
      { title: "How do causes work?", link: "Browse causes", href: "/causes", body: [
        "Each cause keeps its donations in its own escrow. Every gift includes 1% for the Disaster Vault, 1% for Salapi and the organizer fee of 0–5% set at launch; the rest goes to the cause. When the goal is reached or the deadline passes, the organizer posts proof and three different donors rate it. Once approved, the money is paid out stage by stage to the recipient set at launch. If proof isn't posted or approved in time, donors can claim back their share of any stage not yet paid, fees included. Older causes settle under the rules they started with.",
      ] },
      { title: "How does the Disaster Vault work?", link: "Open Disaster Vault", href: "/vault", body: [
        "The original D3 Disaster Vault keeps its own balance and settlement history. New Cause v2 donations include 1% of the amount entered for the current v4 Testnet pool. That share stays refundable in cause escrow until an approved payout stage is released. Direct Vault contributions are separate Testnet transactions. Salapi no longer prepares new donations for legacy Cause v1; its existing on-chain records and refund or payout flows remain available.",
        "For a v4 payout, two of three guardians approve an immutable proposal that fixes 20% of the pool and an even split between two distinct partner wallets. Both wallets accept the assignment first. The payout waits 20 ledgers and must pass the rolling cap of 20% of the current balance over 24 hours. A Testnet receipt confirms a ledger transfer, not an organization's identity or aid delivery.",
      ] },
      { title: "How does Arisan work?", link: "See rooms", href: "/vaults", body: [
        "Every member pays for all rounds up front. Each round, one member is drawn to receive the pot. Rooms pay no interest. Rooms opened before v4.2 keep the rules they started with.",
      ] },
      { title: "How will Smart Savings work?", body: [
        "You'll set a goal and lock money toward it. The money unlocks when you reach the goal.",
      ] },
      { title: "How do receipts work?", link: "See your receipts", href: "/activity", body: [
        "Every donation, payout and draw leaves a public receipt on Stellar that anyone can check. A receipt shows what moved on-chain; it does not prove aid reached people or verify an organization.",
      ] },
      { title: "What is USDC?", link: "More USDC questions", href: "/learn/usdc", body: [
        "USDC is a digital dollar issued by Circle: on Stellar's main network, 1 USDC is meant to be worth about 1 US dollar. Salapi runs on the Stellar Testnet, so the USDC here is Circle's Testnet USDC and has no real value. Amounts in other currencies, like pesos or rupiah, are estimates at the current rate; the USDC amount is what moves.",
      ] },
      { title: "What if a cause never gets three ratings?", body: [
        "After the organizer posts proof, three different donors have 7 days to rate it. If fewer than three rate it in time, or no proof is posted within 7 days after a stage is due, refunds open: donors can claim back their share of every stage not yet paid, fees included.",
      ] },
      { title: "Are refunds automatic?", body: [
        "No. When refunds open, each donor claims their own on the cause's page. You get back your share of every stage not yet paid, fees included; stages already paid out stay paid. Nobody else can claim it for you.",
      ] },
      { title: "What is Organizer activity?", body: [
        "On an organizer's profile, Activity lists what they did across their causes: starting a cause, posting updates, posting proof and getting paid, plus the tips they received. A green check marks what Stellar confirms, a proof or a payout; updates are the organizer's own words.",
      ] },
    ],
  },
  tl: {
    title: "Paano gumagana ang Salapi", privacy: "Privacy", terms: "Mga tuntunin",
    guides: [
      { title: "Paano gumagana ang mga cause?", link: "Tingnan ang mga cause", href: "/causes", body: [
        "May sariling escrow ang bawat cause para sa donations nito. Kasama sa bawat donation ang 1% para sa Disaster Vault, 1% para sa Salapi at ang 0–5% na organizer fee na na-set pag-launch; ang matitira ay para sa cause. Kapag naabot ang goal o lumipas ang deadline, magpo-post ng proof ang organizer at ire-rate ito ng tatlong magkakaibang donor. Kapag na-approve, stage by stage na ibabayad ang pera sa recipient na na-set pag-launch. Kung hindi na-post o na-approve ang proof sa tamang oras, puwedeng bawiin ng donors ang share nila sa anumang stage na hindi pa nababayaran, kasama ang fees. Ang mas lumang cause ay sumusunod pa rin sa orihinal nilang rules.",
      ] },
      { title: "Paano gumagana ang Disaster Vault?", link: "Buksan ang Disaster Vault", href: "/vault", body: [
        "May sariling balance at settlement history ang lumang D3 Disaster Vault. Kasama sa halagang inilagay ang 1% na Vault fee ng mga bagong Cause v2 donation para sa kasalukuyang v4 Testnet pool. Refundable pa rin sa cause escrow ang bahaging iyon hanggang ma-release ang na-approve na payout stage. Hiwalay na Testnet transaction ang direktang Vault contributions. Hindi na naghahanda ang Salapi ng bagong donation para sa lumang Cause v1; available pa rin ang dati nitong on-chain records at refund o payout flow.",
        "Para sa v4 payout, dalawa sa tatlong guardian ang kailangang mag-approve sa proposal na naglalaan ng 20% ng pool, hati nang pantay sa dalawang magkaibang partner wallet. Kailangan munang tanggapin ng dalawang wallet ang assignment. Naghihintay ito ng 20 ledger at sumusunod sa 24-oras na cap na 20% ng kasalukuyang balance. Pinapatunayan ng Testnet receipt ang ledger transfer, hindi ang identity ng organisasyon o na naihatid ang tulong.",
      ] },
      { title: "Paano gumagana ang Arisan?", link: "Tingnan ang mga room", href: "/vaults", body: [
        "Sa simula pa lang, bayad na ng bawat member ang lahat ng round. Kada round, may isang member na mabubunot para matanggap ang pot. Walang interest ang mga room. Ang mga room na binuksan bago ang v4.2 ay sumusunod pa rin sa orihinal na rules.",
      ] },
      { title: "Paano gagana ang Smart Savings?", body: [
        "Magse-set ka ng goal at ila-lock ang pera para dito. Mau-unlock ang pera kapag naabot mo ang goal.",
      ] },
      { title: "Paano gumagana ang mga resibo?", link: "Tingnan ang mga resibo mo", href: "/activity", body: [
        "Bawat donation, payout at bunutan ay may public na resibo sa Stellar na puwedeng i-check ng kahit sino. Ipinapakita ng resibo kung ano ang gumalaw on-chain; hindi nito pinapatunayan na nakarating ang tulong o na verified ang organisasyon.",
      ] },
      { title: "Ano ang USDC?", link: "Iba pang tanong tungkol sa USDC", href: "/learn/usdc", body: [
        "Ang USDC ay digital na dolyar na inilalabas ng Circle: sa main network ng Stellar, ang 1 USDC ay dinisenyong katumbas ng mga 1 US dollar. Tumatakbo ang Salapi sa Stellar Testnet, kaya Testnet USDC ng Circle ang USDC dito at wala itong tunay na halaga. Ang halaga sa ibang currency, gaya ng piso o rupiah, ay tantiya sa kasalukuyang rate; ang USDC ang talagang gumagalaw.",
      ] },
      { title: "Paano kung hindi makakuha ng tatlong rating ang isang cause?", body: [
        "Pagka-post ng proof ng organizer, may 7 araw ang tatlong magkakaibang donor para i-rate ito. Kung kulang sa tatlo ang nag-rate sa tamang oras, o walang proof na na-post sa loob ng 7 araw matapos ang due date ng isang stage, magbubukas ang refund: puwedeng bawiin ng donors ang share nila sa bawat stage na hindi pa nababayaran, kasama ang fees.",
      ] },
      { title: "Awtomatiko ba ang refund?", body: [
        "Hindi. Kapag bukas na ang refund, bawat donor ang mag-claim ng sarili niyang refund sa page ng cause. Babalik sa iyo ang share mo sa bawat stage na hindi pa nababayaran, kasama ang fees; hindi na binabawi ang mga stage na nabayaran na. Walang ibang puwedeng mag-claim nito para sa iyo.",
      ] },
      { title: "Ano ang Activity ng organizer?", body: [
        "Sa profile ng organizer, ipinapakita ng Activity ang ginawa nila sa lahat ng cause nila: pagsimula ng cause, pag-post ng update, pag-post ng proof at pagtanggap ng payout, pati ang tips na natanggap nila. May berdeng check ang kinukumpirma ng Stellar, gaya ng proof o payout; ang update ay sariling salita ng organizer.",
      ] },
    ],
  },
  id: {
    title: "Cara kerja Salapi", privacy: "Privasi", terms: "Ketentuan",
    guides: [
      { title: "Bagaimana cara kerja galang dana?", link: "Lihat galang dana", href: "/causes", body: [
        "Setiap galang dana menyimpan donasinya di escrow sendiri. Setiap donasi sudah termasuk 1% untuk Disaster Vault, 1% untuk Salapi, dan bagian penggalang dana 0–5% yang ditetapkan saat peluncuran; sisanya untuk galang dana. Setelah target tercapai atau tenggat lewat, penggalang mengunggah bukti dan tiga donatur berbeda memberi nilai. Setelah disetujui, dana dicairkan bertahap ke penerima yang ditetapkan saat peluncuran. Jika bukti tidak diunggah atau tidak disetujui tepat waktu, donatur dapat mengklaim kembali bagiannya dari tahap yang belum dicairkan, termasuk biaya. Galang dana lama diselesaikan menurut aturan awalnya.",
      ] },
      { title: "Bagaimana cara kerja Disaster Vault?", link: "Buka Disaster Vault", href: "/vault", body: [
        "Disaster Vault D3 lama tetap menyimpan saldo dan riwayat settlement sendiri. Donasi Cause v2 yang baru memasukkan 1% dari jumlah yang dimasukkan untuk pool Testnet v4 saat ini. Bagian itu tetap bisa di-refund di escrow galang dana sampai tahap payout disetujui dan dicairkan. Kontribusi Vault terpisah adalah transaksi Testnet langsung. Salapi tidak lagi menyiapkan donasi baru untuk Cause v1 lama; catatan on-chain dan alur refund atau payout yang sudah ada tetap tersedia.",
        "Untuk payout v4, dua dari tiga guardian menyetujui proposal yang mengunci 20% saldo pool dan membagi rata ke dua wallet partner yang berbeda. Kedua wallet harus menerima penunjukannya lebih dulu. Payout menunggu 20 ledger dan mematuhi batas bergulir sebesar 20% saldo saat ini selama 24 jam. Bukti transaksi Testnet mengonfirmasi transfer on-chain, bukan identitas organisasi atau penyaluran bantuan.",
      ] },
      { title: "Bagaimana cara kerja Arisan?", link: "Lihat room", href: "/vaults", body: [
        "Setiap anggota membayar semua putaran di awal. Setiap putaran, satu anggota dikocok untuk menerima pot. Room tidak memberi bunga. Room yang dibuka sebelum v4.2 tetap memakai aturan awalnya.",
      ] },
      { title: "Nanti Smart Savings bekerja seperti apa?", body: [
        "Kamu akan menetapkan target dan mengunci uang untuk mencapainya. Uangnya bisa diambil begitu target tercapai.",
      ] },
      { title: "Bagaimana cara kerja bukti transaksi?", link: "Lihat bukti transaksimu", href: "/activity", body: [
        "Setiap donasi, pencairan, dan kocokan meninggalkan bukti publik di Stellar yang bisa diperiksa siapa saja. Bukti ini menunjukkan dana yang berpindah on-chain, tapi tidak membuktikan bantuan sudah sampai atau organisasinya sudah terverifikasi.",
      ] },
      { title: "Apa itu USDC?", link: "Tanya jawab USDC lainnya", href: "/learn/usdc", body: [
        "USDC adalah dolar digital yang diterbitkan Circle: di jaringan utama Stellar, 1 USDC dirancang bernilai sekitar 1 dolar AS. Salapi berjalan di Stellar Testnet, jadi USDC di sini adalah USDC Testnet dari Circle dan tidak bernilai uang. Nominal dalam mata uang lain, seperti rupiah atau peso, adalah perkiraan dengan kurs saat ini; yang berpindah adalah jumlah USDC-nya.",
      ] },
      { title: "Bagaimana kalau galang dana tidak mendapat tiga penilaian?", body: [
        "Setelah penggalang mengunggah bukti, tiga donatur berbeda punya waktu 7 hari untuk memberi nilai. Jika kurang dari tiga yang menilai tepat waktu, atau bukti tidak diunggah dalam 7 hari setelah tahap jatuh tempo, refund dibuka: donatur bisa mengklaim kembali bagiannya dari setiap tahap yang belum dicairkan, termasuk biaya.",
      ] },
      { title: "Apakah refund otomatis?", body: [
        "Tidak. Saat refund dibuka, setiap donatur mengklaim sendiri di halaman galang dana. Kamu mendapat kembali bagianmu dari setiap tahap yang belum dicairkan, termasuk biaya; tahap yang sudah dicairkan tidak ditarik kembali. Tidak ada orang lain yang bisa mengklaimnya untukmu.",
      ] },
      { title: "Apa itu Aktivitas penggalang dana?", body: [
        "Di profil penggalang dana, Aktivitas menampilkan yang mereka lakukan di semua galang dananya: memulai galang dana, mengunggah kabar terbaru, mengunggah bukti, dan menerima pencairan, juga tip yang mereka terima. Centang hijau menandai yang dikonfirmasi Stellar, yaitu bukti atau pencairan; kabar terbaru adalah tulisan penggalang sendiri.",
      ] },
    ],
  },
  vi: {
    title: "Cách Salapi hoạt động", privacy: "Quyền riêng tư", terms: "Điều khoản",
    guides: [
      { title: "Mục đích gây quỹ hoạt động thế nào?", link: "Xem các mục đích gây quỹ", href: "/causes", body: [
        "Mỗi mục đích gây quỹ giữ tiền quyên góp trong escrow riêng. Mỗi khoản quyên góp đã gồm 1% cho Disaster Vault, 1% cho Salapi và phí người tổ chức 0–5% được đặt khi ra mắt; phần còn lại dành cho mục đích gây quỹ. Khi đạt mục tiêu hoặc hết hạn, người tổ chức đăng bằng chứng và ba người quyên góp khác nhau đánh giá. Khi được duyệt, tiền được chi trả theo từng giai đoạn cho người nhận đã đặt khi ra mắt. Nếu bằng chứng không được đăng hoặc không được duyệt đúng hạn, người quyên góp có thể nhận lại phần của mình ở các giai đoạn chưa chi trả, kể cả phí. Các mục đích gây quỹ cũ được tất toán theo quy tắc ban đầu.",
      ] },
      { title: "Disaster Vault hoạt động thế nào?", link: "Mở Disaster Vault", href: "/vault", body: [
        "Disaster Vault D3 cũ giữ số dư và lịch sử thanh toán riêng. Khoản quyên góp Cause v2 mới bao gồm 1% trên số tiền nhập vào dành cho quỹ Testnet v4 hiện tại. Phần này vẫn có thể hoàn lại trong escrow của mục đích gây quỹ cho đến khi một giai đoạn chi trả được duyệt và giải ngân. Đóng góp Vault trực tiếp là giao dịch Testnet riêng. Salapi không còn chuẩn bị khoản quyên góp mới cho Cause v1 cũ; hồ sơ on-chain và quy trình hoàn tiền hoặc chi trả hiện có vẫn được giữ lại.",
        "Để chi trả v4, hai trong ba guardian phê duyệt đề xuất chi cố định 20% quỹ và chia đều cho hai ví đối tác khác nhau. Cả hai ví phải chấp nhận phân công trước. Giao dịch chờ 20 ledger và phải tuân theo giới hạn 20% số dư hiện tại trong 24 giờ. Biên lai Testnet chỉ xác nhận việc chuyển tiền trên sổ cái, không xác minh tổ chức hay việc cứu trợ đã đến nơi.",
      ] },
      { title: "Arisan hoạt động thế nào?", link: "Xem các room", href: "/vaults", body: [
        "Mỗi thành viên góp đủ cho mọi vòng ngay từ đầu. Mỗi vòng, một thành viên được rút thăm để nhận tiền. Room không có lãi. Các room mở trước v4.2 giữ quy tắc ban đầu.",
      ] },
      { title: "Smart Savings sẽ hoạt động thế nào?", body: [
        "Bạn sẽ đặt mục tiêu và khóa tiền cho mục tiêu đó. Tiền được mở khóa khi bạn đạt mục tiêu.",
      ] },
      { title: "Biên lai hoạt động thế nào?", link: "Xem biên lai của bạn", href: "/activity", body: [
        "Mỗi khoản quyên góp, chi trả và lượt rút thăm đều để lại biên lai công khai trên Stellar mà ai cũng kiểm tra được. Biên lai cho thấy những gì đã chuyển on-chain, nhưng không chứng minh hỗ trợ đã đến nơi hay tổ chức đã được xác minh.",
      ] },
      { title: "USDC là gì?", link: "Thêm câu hỏi về USDC", href: "/learn/usdc", body: [
        "USDC là đồng đô la kỹ thuật số do Circle phát hành: trên mạng chính của Stellar, 1 USDC được thiết kế để có giá trị khoảng 1 đô la Mỹ. Salapi chạy trên Stellar Testnet, nên USDC ở đây là USDC Testnet của Circle và không có giá trị thật. Số tiền bằng đơn vị khác, như peso hay rupiah, chỉ là ước tính theo tỷ giá hiện tại; thứ được chuyển là số USDC.",
      ] },
      { title: "Nếu mục đích gây quỹ không nhận đủ ba đánh giá thì sao?", body: [
        "Sau khi người tổ chức đăng bằng chứng, ba người quyên góp khác nhau có 7 ngày để đánh giá. Nếu có ít hơn ba người đánh giá đúng hạn, hoặc không có bằng chứng trong vòng 7 ngày sau khi một giai đoạn đến hạn, việc hoàn tiền sẽ mở: người quyên góp có thể nhận lại phần của mình ở mọi giai đoạn chưa chi trả, kể cả phí.",
      ] },
      { title: "Hoàn tiền có tự động không?", body: [
        "Không. Khi việc hoàn tiền mở, mỗi người quyên góp tự nhận lại trên trang của mục đích gây quỹ. Bạn nhận lại phần của mình ở mọi giai đoạn chưa chi trả, kể cả phí; các giai đoạn đã chi trả thì không bị thu hồi. Không ai khác có thể nhận thay bạn.",
      ] },
      { title: "Hoạt động của người tổ chức là gì?", body: [
        "Trên hồ sơ của người tổ chức, mục Hoạt động liệt kê những gì họ đã làm ở mọi mục đích gây quỹ: bắt đầu một mục đích, đăng cập nhật, đăng bằng chứng và nhận chi trả, cùng các khoản tip họ nhận được. Dấu tích xanh đánh dấu những gì Stellar xác nhận, như bằng chứng hoặc khoản chi trả; cập nhật là lời của chính người tổ chức.",
      ] },
    ],
  },
};

export function learnGuidesCopy(locale: Locale): LearnGuidesCopy {
  return COPY[locale] ?? COPY.en;
}
