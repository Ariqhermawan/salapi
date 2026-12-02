import type { Locale } from "./config";

// Disaster Vault screen copy in Tagalog, Indonesian and Vietnamese.
// The rules this screen states are contract rules: keep every condition, every
// threshold and every "does not prove" caveat intact in each language.
// Protocol and network nouns stay as the team writes them: Disaster Vault,
// Testnet, Stellar, XLM, stroop, Cause v2, D3, v4, escrow, ledger, guardian,
// NGO, pool, wallet. Tagalog also keeps "Relief" and "Vault" as the prototype does.
export const DISASTER_VAULT_COPY = {
  "Disaster Vault sections": ["Mga seksyon ng Disaster Vault", "Bagian Disaster Vault", "Các phần của Disaster Vault"],
  "Vault": ["Vault", "Vault", "Kho quỹ"],
  "Activity": ["Aktibidad", "Aktivitas", "Hoạt động"],

  "Disaster response": ["Pagtugon sa sakuna", "Tanggap bencana", "Ứng phó thiên tai"],
  "No active verified disaster response yet": ["Wala pang aktibo at beripikadong pagtugon sa sakuna", "Belum ada tanggap bencana terverifikasi yang aktif", "Chưa có hoạt động ứng phó thiên tai nào được xác minh và đang diễn ra"],
  "Checking the disaster response feed": ["Sinusuri ang feed ng pagtugon sa sakuna", "Memeriksa feed tanggap bencana", "Đang kiểm tra bảng tin ứng phó thiên tai"],
  "Disaster response feed unavailable": ["Hindi available ang feed ng pagtugon sa sakuna", "Feed tanggap bencana tidak tersedia", "Không tải được bảng tin ứng phó thiên tai"],
  "Published, active Disaster relief causes will appear here with their verified campaign details.": ["Lalabas dito ang mga nailathala at aktibong fundraiser para sa tulong sa sakuna, kasama ang beripikadong detalye ng campaign nila.", "Galang dana bantuan bencana yang sudah terbit dan aktif akan muncul di sini beserta detail kampanye terverifikasinya.", "Các mục đích cứu trợ thiên tai đã xuất bản và đang hoạt động sẽ xuất hiện ở đây cùng thông tin chiến dịch đã xác minh."],
  "The verified disaster response feed is temporarily unavailable. Try again.": ["Pansamantalang hindi available ang beripikadong feed ng pagtugon sa sakuna. Subukan muli.", "Feed tanggap bencana terverifikasi sedang tidak tersedia. Coba lagi.", "Bảng tin ứng phó thiên tai đã xác minh tạm thời không khả dụng. Hãy thử lại."],
  "Loading the verified disaster response feed…": ["Nilo-load ang beripikadong feed ng pagtugon sa sakuna…", "Memuat feed tanggap bencana terverifikasi…", "Đang tải bảng tin ứng phó thiên tai đã xác minh…"],
  "Try again": ["Subukan muli", "Coba lagi", "Thử lại"],
  "Explore disaster relief causes": ["Tuklasin ang mga fundraiser para sa tulong sa sakuna", "Jelajahi galang dana bantuan bencana", "Khám phá các mục đích cứu trợ thiên tai"],

  "How the vault pays out": ["Paano nagbabayad ang vault", "Bagaimana vault mencairkan dana", "Cách kho quỹ chi trả"],
  "New Cause v2 donations include a 1% Vault fee in the amount entered. That fee stays refundable in Cause escrow until an approved stage is released, then transfers into this pool. Direct Vault contributions are separate Testnet transactions.": ["Kasama na sa halagang inilagay ang 1% na Vault fee sa bawat bagong donasyon sa Cause v2. Nananatiling maaaring i-refund ang fee na iyon sa escrow ng Cause hanggang mailabas ang isang aprubadong yugto, saka ito lumilipat sa pool na ito. Hiwalay na Testnet transaction ang mga direktang kontribusyon sa Vault.", "Donasi Cause v2 yang baru sudah memuat biaya Vault 1% di dalam nominal yang dimasukkan. Biaya itu tetap bisa dikembalikan di escrow Cause sampai satu tahap yang disetujui dicairkan, lalu dipindahkan ke pool ini. Kontribusi langsung ke Vault adalah transaksi Testnet terpisah.", "Khoản quyên góp Cause v2 mới đã gồm phí Vault 1% trong số tiền bạn nhập. Phí đó vẫn có thể hoàn lại trong escrow của Cause cho đến khi một giai đoạn được duyệt giải ngân, rồi mới chuyển vào pool này. Đóng góp trực tiếp cho Vault là giao dịch Testnet riêng."],
  "Once two assigned partner wallets accept, a guardian can create a release proposal. The contract snapshots 20% of the current pool balance, splits it equally between those wallets, and locks the destinations and amounts into one proposal. Two of the three configured guardians approve; execution waits 20 Stellar ledgers.": ["Kapag tinanggap na ng dalawang itinalagang partner wallet, puwede nang gumawa ng release proposal ang isang guardian. Kinukuhanan ng contract ng snapshot ang 20% ng kasalukuyang balanse ng pool, pinaghahati ito nang pantay sa dalawang wallet na iyon, at nila-lock ang mga destinasyon at halaga sa iisang proposal. Dalawa sa tatlong naka-configure na guardian ang mag-aapruba; naghihintay ng 20 Stellar ledger bago maisagawa.", "Setelah dua wallet mitra yang ditugaskan menerima, seorang guardian bisa membuat proposal pencairan. Kontrak mengambil snapshot 20% dari saldo pool saat itu, membaginya rata ke dua wallet tersebut, dan mengunci tujuan serta nominalnya dalam satu proposal. Dua dari tiga guardian yang dikonfigurasi menyetujui; eksekusi menunggu 20 ledger Stellar.", "Sau khi hai ví đối tác được chỉ định chấp nhận, một guardian có thể tạo đề xuất giải ngân. Hợp đồng chụp lại 20% số dư pool hiện tại, chia đều cho hai ví đó, rồi khóa địa chỉ nhận và số tiền vào một đề xuất. Hai trong ba guardian đã cấu hình phê duyệt; việc thực thi chờ 20 ledger Stellar."],
  "20% of current pool balance": ["20% ng kasalukuyang balanse ng pool", "20% dari saldo pool saat ini", "20% số dư pool hiện tại"],
  "Equal shares · odd stroop to second wallet": ["Pantay na hati · sa pangalawang wallet ang labis na stroop", "Bagian sama rata · stroop ganjil ke wallet kedua", "Chia đều · stroop lẻ cho ví thứ hai"],
  "Available under rolling 24-hour cap": ["Puwedeng ilabas sa ilalim ng 24-oras na rolling cap", "Tersedia di bawah batas bergulir 24 jam", "Khả dụng trong hạn mức luân phiên 24 giờ"],
  "Unavailable": ["Hindi available", "Tidak tersedia", "Không khả dụng"],
  "Contributions stay open while payouts are paused. The rolling cap is checked once against the pool balance before either transfer; both transfers execute in one contract transaction.": ["Nananatiling bukas ang mga kontribusyon habang naka-pause ang mga payout. Isang beses lang sinusuri ang rolling cap laban sa balanse ng pool bago ang alinman sa dalawang paglilipat; pareho silang isinasagawa sa iisang contract transaction.", "Kontribusi tetap terbuka selama pencairan dijeda. Batas bergulir diperiksa sekali terhadap saldo pool sebelum kedua transfer; kedua transfer dijalankan dalam satu transaksi kontrak.", "Việc đóng góp vẫn mở trong khi các khoản chi trả bị tạm dừng. Hạn mức luân phiên được đối chiếu một lần với số dư pool trước cả hai lần chuyển; cả hai lần chuyển được thực thi trong một giao dịch hợp đồng."],
  "Reading the configured v4 Testnet pool…": ["Binabasa ang naka-configure na v4 Testnet pool…", "Membaca pool v4 Testnet yang dikonfigurasi…", "Đang đọc pool v4 Testnet đã cấu hình…"],

  "Original D3 pool": ["Orihinal na D3 pool", "Pool D3 asli", "Pool D3 ban đầu"],
  "The original D3 balance, recent contribution history, and any unsettled proposals remain on their original contract. No funds or obligations move to v4.": ["Nananatili sa orihinal nitong contract ang balanse ng D3, ang kamakailang kasaysayan ng kontribusyon, at ang anumang hindi pa natatapos na proposal. Walang pondo o obligasyong lumilipat sa v4.", "Saldo D3 asli, riwayat kontribusi terbaru, dan proposal yang belum selesai tetap berada di kontrak aslinya. Tidak ada dana atau kewajiban yang berpindah ke v4.", "Số dư D3 ban đầu, lịch sử đóng góp gần đây và mọi đề xuất chưa hoàn tất vẫn nằm trên hợp đồng gốc của chúng. Không có khoản tiền hay nghĩa vụ nào chuyển sang v4."],
  "Review original D3 balance, history and guardian controls": ["Suriin ang orihinal na balanse ng D3, ang kasaysayan nito at ang guardian controls", "Tinjau saldo D3 asli, riwayatnya, dan kontrol guardian", "Xem số dư D3 ban đầu, lịch sử và quyền điều khiển của guardian"],
  "Separate pool · legacy proposals · recent activity": ["Hiwalay na pool · lumang proposal · kamakailang aktibidad", "Pool terpisah · proposal lama · aktivitas terbaru", "Pool riêng · đề xuất cũ · hoạt động gần đây"],
  "Public proof on Stellar Testnet.": ["Pampublikong patunay sa Stellar Testnet.", "Bukti publik di Stellar Testnet.", "Bằng chứng công khai trên Stellar Testnet."],

  "Disaster response partners": ["Mga katuwang sa pagtugon sa sakuna", "Mitra tanggap bencana", "Đối tác ứng phó thiên tai"],
  "Partner assignments appear when the v4 Testnet contract is configured.": ["Lalabas ang mga partner assignment kapag naka-configure na ang v4 Testnet contract.", "Penugasan mitra muncul setelah kontrak v4 Testnet dikonfigurasi.", "Việc chỉ định đối tác xuất hiện khi hợp đồng v4 Testnet đã được cấu hình."],
  "Two distinct Testnet wallet owners must accept before a release proposal can be created. The ledger records wallet addresses; this view does not identify an organization from its wallet.": ["Kailangang tanggapin ito ng dalawang magkaibang may-ari ng Testnet wallet bago makagawa ng release proposal. Itinatala ng ledger ang mga wallet address; hindi tinutukoy ng view na ito kung anong organisasyon ang nasa likod ng isang wallet.", "Dua pemilik wallet Testnet yang berbeda harus menerima sebelum proposal pencairan bisa dibuat. Ledger mencatat alamat wallet; tampilan ini tidak mengidentifikasi organisasi dari wallet-nya.", "Hai chủ ví Testnet khác nhau phải chấp nhận trước khi có thể tạo đề xuất giải ngân. Ledger ghi lại địa chỉ ví; giao diện này không xác định tổ chức nào đứng sau một ví."],
  "Disaster reference": ["Reference ng sakuna", "Referensi bencana", "Mã tham chiếu thiên tai"],
  "Check": ["Tingnan", "Periksa", "Kiểm tra"],
  "Checking…": ["Tinitingnan…", "Memeriksa…", "Đang kiểm tra…"],
  "Use the same reference for assignment, partner acceptance, and the one release.": ["Gamitin ang parehong reference para sa assignment, sa pagtanggap ng partner, at sa iisang release.", "Gunakan referensi yang sama untuk penugasan, penerimaan mitra, dan satu pencairan itu.", "Dùng cùng một mã tham chiếu cho việc chỉ định, đối tác chấp nhận và lần giải ngân duy nhất."],

  "All NGOs": ["Lahat ng NGO", "Semua LSM", "Tất cả NGO"],
  "Who the vault pays out through": ["Kung kanino idinadaan ang payout ng vault", "Lewat siapa dana bencana dicairkan", "Kho quỹ chi trả thông qua ai"],
  "NGO category": ["Kategorya ng NGO", "Kategori LSM", "Danh mục NGO"],
  "All": ["Lahat", "Semua", "Tất cả"],
  "Relief": ["Relief", "Tanggap darurat", "Cứu trợ"],
  "Food": ["Pagkain", "Pangan", "Thực phẩm"],
  "Medical": ["Medikal", "Kesehatan", "Y tế"],
  "Shelter": ["Tirahan", "Hunian", "Nơi ở"],
  "No official registry entry is linked to an organization-held Testnet wallet in Salapi yet. Wallet acceptance alone does not verify an NGO or aid delivery.": ["Wala pang opisyal na registry entry na naka-link sa isang Testnet wallet na hawak ng organisasyon sa Salapi. Hindi pa patunay ang pagtanggap ng wallet na beripikado ang isang NGO o may naihatid na tulong.", "Belum ada entri registri resmi yang tertaut ke wallet Testnet milik organisasi di Salapi. Penerimaan wallet saja tidak memverifikasi sebuah LSM atau penyaluran bantuan.", "Chưa có mục đăng ký chính thức nào được liên kết với ví Testnet do một tổ chức nắm giữ trong Salapi. Việc một ví chấp nhận không chứng minh rằng một NGO đã được xác minh hay viện trợ đã được chuyển đến."],
  "Check current Philippine SWDA listings and donation eligibility in the Department of Social Welfare and Development’s Kaagapay portal.": ["Tingnan ang kasalukuyang listahan ng SWDA sa Pilipinas at ang pagiging kuwalipikado para sa donasyon sa Kaagapay portal ng Department of Social Welfare and Development.", "Periksa daftar SWDA Filipina terkini dan kelayakan donasi di portal Kaagapay milik Department of Social Welfare and Development.", "Hãy tra cứu danh sách SWDA hiện hành của Philippines và điều kiện nhận quyên góp trên cổng Kaagapay của Department of Social Welfare and Development."],
  "Check the DSWD Kaagapay directory": ["Tingnan ang DSWD Kaagapay directory", "Buka direktori DSWD Kaagapay", "Xem danh bạ DSWD Kaagapay"],
} as const satisfies Record<string, readonly [string, string, string]>;

// Category names arrive as plain strings from the NGO catalog, so an unlisted
// phrase falls back to its English self rather than failing to render.
export function disasterVaultCopy(locale: Locale | undefined) {
  const index = locale === "tl" ? 0 : locale === "id" ? 1 : locale === "vi" ? 2 : null;
  return (phrase: string): string => {
    const row = DISASTER_VAULT_COPY[phrase as keyof typeof DISASTER_VAULT_COPY];
    return row && index !== null ? row[index] : phrase;
  };
}
