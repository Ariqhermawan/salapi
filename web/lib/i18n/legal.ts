import type { Locale } from "./config";

// Terms and Privacy, after the prototype's Terms67 and Privacy68 (src/screens/You57.tsx).
// The rules sections describe Cause v2, the rules new causes run under; older causes settle
// under their own original rules. The draft and legal-pending notices stay until the operator,
// contact and jurisdiction details are decided. Order of translations: en, tl, id, vi.

export type LegalSection = { heading: string; paragraphs: string[]; notice?: string };
export type LegalPage = { title: string; draft: string; sections: LegalSection[] };
export type LegalDoc = "terms" | "privacy";

/** The day each text last changed. Both were rewritten for Cause v2 on 2 December 2026; Privacy changed on
 *  4 December 2026, when a donation started showing the donor's @username by default, and again that day for
 *  organizer follows (only the count is public) and written review comments. Both changed on 5 December 2026 for
 *  the one-time 100 Testnet USDC grant (a server-added Circle trustline; Circle can freeze USDC). */
export const LEGAL_UPDATED: Record<LegalDoc, string> = { terms: "2026-12-05", privacy: "2026-12-05" };

const UPDATED_LABEL: Record<Locale, string> = {
  en: "Last updated {date}",
  tl: "Huling na-update {date}",
  id: "Terakhir diperbarui {date}",
  vi: "Cập nhật lần cuối {date}",
};

/** "Last updated 2 December 2026", in the reader's language. */
export function legalUpdatedLine(locale: Locale, doc: LegalDoc): string {
  const [year, month, day] = LEGAL_UPDATED[doc].split("-").map(Number);
  const date = new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale === "en" ? "en-GB" : locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day)));
  return (UPDATED_LABEL[locale] ?? UPDATED_LABEL.en).replace("{date}", date);
}

const TERMS: Record<Locale, LegalPage> = {
  en: {
    title: "Terms",
    draft: "Informational draft. Legal operator details, effective date and jurisdiction are pending review.",
    sections: [
      { heading: "What Salapi does", paragraphs: [
        "Salapi lets you donate to causes, start a cause, join rotating community pools (Arisan) and send money to a username. Each transaction leaves a public receipt on the Stellar network. No real funds are held or moved.",
        "Card, bank, QRIS and GCash methods are not live payment connections.",
      ] },
      { heading: "Causes and pools", paragraphs: [
        "New causes run on Cause v2. Each cause keeps its donations in its own escrow and locks its recipient, organizer fee and deadlines when it launches. Every donation includes a 1% Disaster Vault fee and a 1% platform fee, plus the organizer fee of 0–5% set at launch; the rest goes to the cause.",
        "When the goal is reached or the funding deadline passes, the organizer posts proof and three different donors rate it. Approved stages are paid out in order to the recipient set at launch. If proof is not posted or approved in time, donors claim back their share of any stage not yet paid, fees included; stages already paid out are final. Approval is not evidence that a real-world promise was kept.",
        "Causes started before Cause v2 settle under their own original rules. Salapi no longer prepares new donations for legacy Cause v1, while its existing on-chain records and refund or payout flows remain available. Older D4 causes keep their approver and refund rules.",
        "The original D3 Disaster Vault keeps its balance and settlement history; the v4 Vault is a separate pool. New Cause v2 donations include a 1% Vault fee in the amount entered. It stays refundable in cause escrow until an approved stage is released, then transfers to v4; direct Vault contributions are separate transactions. A v4 payout requires two of three guardian approvals after two distinct assigned partner wallets accept. The proposal locks 20% of the pool, split evenly between those wallets, waits 20 ledgers and is checked against the rolling 24-hour cap of 20% of the current balance. A receipt does not verify an organization or prove aid delivery.",
        "Arisan rooms require full upfront funding and every member taking part in the draw. Rooms opened before v4.2 keep the rules they started with. Read the rules that apply before you confirm an action.",
      ] },
      { heading: "Wallets and receipts", paragraphs: [
        "Salapi manages the signing keys for your wallet. Public receipts confirm network activity, not independent custody, an external audit or a guarantee of safety.",
        "Salapi can add the Circle Testnet USDC trustline to your wallet and send it 100 Testnet USDC once, from Salapi's Testnet treasury, which also pays that transaction's network costs. Testnet USDC has no real-world value and can be wiped when the Testnet is reset. Circle, its issuer, can freeze any USDC balance.",
        "Review the recipient, amount, deadlines and role before you confirm. Network transactions can be irreversible once accepted. After an interruption, check the receipt before you try again.",
        "Do not submit private documents, credentials or another person's sensitive information as public proof for a cause.",
      ] },
      { heading: "Draft status and contact", paragraphs: [
        "Contact the Salapi team through the project's existing communication channel with questions. A dedicated legal contact has not been specified yet.",
      ], notice: "Before publication, the legal operator, effective date, contact details, jurisdiction, dispute process and any participant restrictions still need to be completed. This page describes the current product and does not present those terms as final." },
    ],
  },
  tl: {
    title: "Mga tuntunin",
    draft: "Impormasyonal na draft. Hinihintay pa ang review ng legal operator, petsa ng bisa at hurisdiksyon.",
    sections: [
      { heading: "Ano ang ginagawa ng Salapi", paragraphs: [
        "Sa Salapi, puwede kang mag-donate sa mga cause, magsimula ng cause, sumali sa umiikot na community pool (Arisan) at magpadala ng pera sa isang username. Bawat transaksyon ay nag-iiwan ng pampublikong resibo sa Stellar network. Walang totoong pondong hinahawakan o inililipat.",
        "Hindi pa live na koneksyon sa pagbabayad ang mga paraan ng card, bangko, QRIS at GCash.",
      ] },
      { heading: "Mga cause at pool", paragraphs: [
        "Tumatakbo sa Cause v2 ang mga bagong cause. May sariling escrow ang bawat cause at naka-lock ang recipient, organizer fee at mga deadline nito sa paglunsad. Kasama sa bawat donasyon ang 1% na Disaster Vault fee at 1% na platform fee, pati ang organizer fee na 0–5% na itinakda sa paglunsad; ang natitira ay para sa cause.",
        "Kapag naabot ang goal o lumipas ang funding deadline, magpo-post ng proof ang organizer at ire-rate ito ng tatlong magkakaibang donor. Ibinabayad nang sunud-sunod sa recipient na itinakda sa paglunsad ang mga stage na naaprubahan. Kung hindi na-post o naaprubahan ang proof sa tamang oras, maaaring bawiin ng mga donor ang bahagi nila sa anumang stage na hindi pa nababayaran, kasama ang fees; pinal na ang mga stage na nabayaran na. Hindi patunay ang approval na natupad ang pangako sa totoong buhay.",
        "Sumusunod sa sarili nilang orihinal na patakaran ang mga cause na nagsimula bago ang Cause v2. Hindi na naghahanda ang Salapi ng bagong donasyon para sa lumang Cause v1; available pa rin ang dati nitong on-chain records at refund o payout flow. Pinapanatili ng mas lumang D4 cause ang patakaran nila sa approver at refund.",
        "May sariling balanse at settlement history ang lumang D3 Disaster Vault; hiwalay na pool ang v4 Vault. Kasama sa halagang inilagay ang 1% na Vault fee ng mga bagong Cause v2 donation. Nananatili itong refundable sa cause escrow hanggang mailabas ang inaprubahang stage, saka ito lilipat sa v4; hiwalay na transaksyon ang direktang Vault contribution. Para sa v4 payout, kailangan ang approval ng dalawa sa tatlong guardian matapos tumanggap ang dalawang magkaibang partner wallet na naka-assign. Nila-lock ng proposal ang 20% ng pool, hinahati nang pantay sa dalawang wallet, naghihintay ng 20 ledger at sinusuri laban sa 24-oras na cap na 20% ng kasalukuyang balanse. Hindi bine-verify ng resibo ang organisasyon o pinatutunayan ang paghahatid ng tulong.",
        "Kailangan ng Arisan room ang buong bayad sa simula at paglahok ng bawat miyembro sa bunutan. Sumusunod pa rin sa orihinal na patakaran ang mga room na binuksan bago ang v4.2. Basahin ang patakarang naaangkop bago kumpirmahin ang isang aksyon.",
      ] },
      { heading: "Mga wallet at resibo", paragraphs: [
        "Pinamamahalaan ng Salapi ang signing keys ng wallet mo. Kinukumpirma ng pampublikong resibo ang aktibidad sa network, hindi independiyenteng custody, external audit o garantiya ng kaligtasan.",
        "Maaaring idagdag ng Salapi ang Circle Testnet USDC trustline sa wallet mo at magpadala rito ng 100 Testnet USDC nang isang beses, mula sa Testnet treasury ng Salapi, na siya ring nagbabayad ng network cost ng transaksyong iyon. Walang totoong halaga ang Testnet USDC at maaari itong mabura kapag na-reset ang Testnet. Maaaring i-freeze ng Circle, ang issuer nito, ang anumang USDC balance.",
        "Suriin ang recipient, halaga, mga deadline at papel mo bago kumpirmahin. Maaaring hindi na maibalik ang transaksyon sa network kapag natanggap na. Kapag naantala, tingnan muna ang resibo bago sumubok ulit.",
        "Huwag magsumite ng pribadong dokumento, credentials o sensitibong impormasyon ng ibang tao bilang pampublikong proof para sa isang cause.",
      ] },
      { heading: "Status ng draft at contact", paragraphs: [
        "Kontakin ang Salapi team sa kasalukuyang communication channel ng proyekto para sa mga tanong. Wala pang itinakdang hiwalay na legal contact.",
      ], notice: "Bago ilathala, kailangan pang kumpletuhin ang legal operator, petsa ng bisa, contact details, hurisdiksyon, proseso ng dispute at anumang limitasyon sa kalahok. Inilalarawan ng pahinang ito ang kasalukuyang produkto at hindi itinuturing na pinal ang mga tuntuning iyon." },
    ],
  },
  id: {
    title: "Ketentuan",
    draft: "Draf informasional. Detail operator hukum, tanggal berlaku, dan yurisdiksi masih menunggu peninjauan.",
    sections: [
      { heading: "Apa yang dilakukan Salapi", paragraphs: [
        "Salapi memungkinkanmu berdonasi ke galang dana, memulai galang dana, ikut arisan bergilir, dan mengirim uang ke username. Setiap transaksi meninggalkan bukti publik di jaringan Stellar. Tidak ada dana sungguhan yang disimpan atau dipindahkan.",
        "Metode kartu, bank, QRIS, dan GCash belum terhubung ke pembayaran sungguhan.",
      ] },
      { heading: "Galang dana dan pool", paragraphs: [
        "Galang dana baru berjalan di Cause v2. Setiap galang dana menyimpan donasinya di escrow sendiri dan mengunci penerima, biaya penggalang, dan tenggatnya saat diluncurkan. Setiap donasi sudah termasuk biaya Disaster Vault 1% dan biaya platform 1%, ditambah biaya penggalang 0–5% yang ditetapkan saat peluncuran; sisanya untuk galang dana.",
        "Setelah target tercapai atau tenggat penggalangan lewat, penggalang mengunggah bukti dan tiga donatur berbeda memberi nilai. Tahap yang disetujui dicairkan berurutan ke penerima yang ditetapkan saat peluncuran. Jika bukti tidak diunggah atau tidak disetujui tepat waktu, donatur dapat mengklaim kembali bagiannya dari tahap yang belum dicairkan, termasuk biaya; tahap yang sudah dicairkan bersifat final. Persetujuan bukan bukti bahwa janji di dunia nyata telah ditepati.",
        "Galang dana yang dimulai sebelum Cause v2 diselesaikan menurut aturan aslinya. Salapi tidak lagi menyiapkan donasi baru untuk Cause v1 lama; catatan on-chain serta alur refund atau pencairan yang sudah ada tetap tersedia. Galang dana D4 yang lebih lama tetap memakai aturan approver dan refund-nya.",
        "Disaster Vault D3 lama tetap menyimpan saldo dan riwayat settlement-nya; Vault v4 adalah pool terpisah. Donasi Cause v2 yang baru sudah memasukkan biaya Vault 1% dalam jumlah yang dimasukkan. Biaya itu tetap dapat di-refund di escrow galang dana sampai tahap yang disetujui dicairkan, lalu dipindahkan ke v4; kontribusi Vault langsung adalah transaksi terpisah. Pencairan v4 memerlukan persetujuan dua dari tiga guardian setelah dua wallet partner berbeda yang ditugaskan menerima penugasan. Proposal mengunci 20% saldo pool, dibagi rata ke kedua wallet, menunggu 20 ledger, dan diperiksa terhadap batas bergulir 24 jam sebesar 20% saldo saat ini. Bukti transaksi tidak memverifikasi organisasi atau membuktikan bantuan sudah tersalurkan.",
        "Room arisan mewajibkan setoran penuh di awal dan keikutsertaan setiap anggota dalam kocokan. Room yang dibuka sebelum v4.2 tetap memakai aturan awalnya. Baca aturan yang berlaku sebelum mengonfirmasi tindakan.",
      ] },
      { heading: "Wallet dan bukti transaksi", paragraphs: [
        "Salapi mengelola kunci penandatanganan wallet-mu. Bukti publik mengonfirmasi aktivitas jaringan, bukan kustodi independen, audit eksternal, atau jaminan keamanan.",
        "Salapi dapat menambahkan trustline USDC Testnet Circle ke wallet kamu dan mengirim 100 USDC Testnet satu kali dari treasury Testnet Salapi, yang juga membayar biaya jaringan transaksi itu. USDC Testnet tidak punya nilai uang sungguhan dan bisa terhapus saat Testnet di-reset. Circle, penerbitnya, dapat membekukan saldo USDC mana pun.",
        "Periksa penerima, jumlah, tenggat, dan peranmu sebelum mengonfirmasi. Transaksi jaringan bisa tidak dapat dibatalkan setelah diterima. Setelah ada gangguan, periksa bukti transaksi sebelum mencoba lagi.",
        "Jangan mengirim dokumen pribadi, kredensial, atau informasi sensitif orang lain sebagai bukti publik untuk galang dana.",
      ] },
      { heading: "Status draf dan kontak", paragraphs: [
        "Hubungi tim Salapi melalui saluran komunikasi proyek yang ada untuk pertanyaan. Kontak hukum khusus belum ditetapkan.",
      ], notice: "Sebelum dipublikasikan, operator hukum, tanggal berlaku, detail kontak, yurisdiksi, proses sengketa, dan batasan peserta yang berlaku masih harus dilengkapi. Halaman ini menjelaskan produk saat ini dan tidak menyajikan ketentuan tersebut sebagai final." },
    ],
  },
  vi: {
    title: "Điều khoản",
    draft: "Bản nháp mang tính thông tin. Thông tin về đơn vị vận hành pháp lý, ngày hiệu lực và thẩm quyền xét xử vẫn đang chờ xem xét.",
    sections: [
      { heading: "Salapi làm gì", paragraphs: [
        "Salapi cho phép bạn quyên góp cho các mục đích gây quỹ, khởi tạo mục đích gây quỹ, tham gia quỹ cộng đồng luân phiên (Arisan) và gửi tiền đến một tên người dùng. Mỗi giao dịch để lại một biên lai công khai trên mạng Stellar. Không có tiền thật nào được giữ hoặc chuyển.",
        "Các phương thức thẻ, ngân hàng, QRIS và GCash chưa phải là kết nối thanh toán thật.",
      ] },
      { heading: "Mục đích gây quỹ và quỹ chung", paragraphs: [
        "Các mục đích gây quỹ mới chạy trên Cause v2. Mỗi mục đích gây quỹ giữ tiền quyên góp trong escrow riêng và khóa người nhận, phí người tổ chức và các thời hạn khi ra mắt. Mỗi khoản quyên góp đã gồm phí Disaster Vault 1% và phí nền tảng 1%, cùng phí người tổ chức 0–5% được đặt khi ra mắt; phần còn lại dành cho mục đích gây quỹ.",
        "Khi đạt mục tiêu hoặc hết hạn gây quỹ, người tổ chức đăng bằng chứng và ba nhà tài trợ khác nhau đánh giá. Các giai đoạn được duyệt sẽ được chi trả lần lượt cho người nhận đã đặt khi ra mắt. Nếu bằng chứng không được đăng hoặc không được duyệt đúng hạn, nhà tài trợ có thể nhận lại phần của mình ở các giai đoạn chưa chi trả, kể cả phí; các giai đoạn đã chi trả là cuối cùng. Việc duyệt không chứng minh lời hứa ngoài đời thực đã được thực hiện.",
        "Các mục đích gây quỹ bắt đầu trước Cause v2 được tất toán theo quy tắc ban đầu của chúng. Salapi không còn chuẩn bị khoản quyên góp mới cho Cause v1 cũ; hồ sơ on-chain và quy trình hoàn tiền hoặc chi trả hiện có vẫn được giữ lại. Các mục đích gây quỹ D4 cũ hơn giữ nguyên quy tắc người duyệt và hoàn tiền.",
        "Disaster Vault D3 ban đầu giữ số dư và lịch sử thanh toán riêng; Vault v4 là một quỹ riêng biệt. Khoản quyên góp Cause v2 mới đã gồm phí Vault 1% trong số tiền nhập vào. Phần phí này vẫn có thể hoàn lại trong escrow của mục đích gây quỹ cho đến khi một giai đoạn được duyệt được giải ngân, sau đó chuyển sang v4; đóng góp Vault trực tiếp là giao dịch riêng. Chi trả v4 cần hai trong ba guardian phê duyệt sau khi hai ví đối tác khác nhau được phân công chấp nhận. Đề xuất khóa 20% quỹ, chia đều cho hai ví đó, chờ 20 ledger và được kiểm tra theo giới hạn 20% số dư hiện tại trong 24 giờ. Biên lai không xác minh tổ chức hay chứng minh cứu trợ đã đến nơi.",
        "Room Arisan yêu cầu góp đủ từ đầu và mọi thành viên tham gia rút thăm. Các room mở trước v4.2 giữ quy tắc ban đầu. Hãy đọc quy tắc áp dụng trước khi xác nhận một thao tác.",
      ] },
      { heading: "Ví và biên lai", paragraphs: [
        "Salapi quản lý khóa ký cho ví của bạn. Biên lai công khai xác nhận hoạt động trên mạng, không phải lưu ký độc lập, kiểm toán bên ngoài hay bảo đảm an toàn.",
        "Salapi có thể thêm trustline USDC Testnet của Circle vào ví của bạn và gửi 100 USDC Testnet một lần từ kho Testnet của Salapi, kho này cũng trả phí mạng của giao dịch đó. USDC Testnet không có giá trị thực và có thể bị xóa khi Testnet được đặt lại. Circle, đơn vị phát hành, có thể đóng băng bất kỳ số dư USDC nào.",
        "Hãy kiểm tra người nhận, số tiền, thời hạn và vai trò trước khi xác nhận. Giao dịch trên mạng có thể không đảo ngược được sau khi được chấp nhận. Sau khi bị gián đoạn, hãy kiểm tra biên lai trước khi thử lại.",
        "Không gửi tài liệu riêng tư, thông tin đăng nhập hoặc thông tin nhạy cảm của người khác làm bằng chứng công khai cho một mục đích gây quỹ.",
      ] },
      { heading: "Trạng thái bản nháp và liên hệ", paragraphs: [
        "Liên hệ nhóm Salapi qua kênh liên lạc hiện có của dự án nếu có câu hỏi. Chưa có đầu mối pháp lý riêng.",
      ], notice: "Trước khi công bố, vẫn cần hoàn thiện đơn vị vận hành pháp lý, ngày hiệu lực, thông tin liên hệ, thẩm quyền xét xử, quy trình giải quyết tranh chấp và mọi giới hạn đối với người tham gia. Trang này mô tả sản phẩm hiện tại và không coi các điều khoản đó là cuối cùng." },
    ],
  },
};

const PRIVACY: Record<Locale, LegalPage> = {
  en: {
    title: "Privacy",
    draft: "Informational draft. Operator and retention details are still to be completed before publication.",
    sections: [
      { heading: "Account and wallet data", paragraphs: [
        "Salapi uses Supabase for sign-in and account records. Depending on how you sign in, your account data can include an email address, profile information, a user ID and session cookies.",
        "Salapi manages your wallet. A wallet record links its public address to your user ID and keeps an encrypted signing secret on the server, so you do not hold the signing key yourself. No real funds are held in it.",
        "If Salapi sends your wallet its one-time 100 Testnet USDC, a server-only record links your user ID and wallet address to that transaction, so it is sent only once. The transaction itself is public on the Stellar network.",
        "The app uses cookies for sign-in, browser storage for preferences and some drafts, and a service worker for cached app files. Clearing them can remove preferences and drafts and sign you out.",
      ] },
      { heading: "What becomes public", paragraphs: [
        "Stellar transactions, wallet addresses, registered usernames and cause terms can be seen by anyone. Proof links and document hashes submitted to a cause are public. Do not put private, financial or sensitive personal information in a public proof document.",
        "Your profile photo (one you choose, otherwise your Google photo) is visible to other people wherever you appear in Salapi: transfer receipts, Send, Arisan rooms, the causes you organize and your organizer profile, which anyone can open. To change it, tap your photo on You: choose another photo, or go back to your Google photo (without a Google photo, removing yours shows your initials). Custom photos are stored privately and Salapi serves a resized copy; copies people already loaded or saved cannot be recalled.",
        "On causes run on Cause v2 (every new cause), a donation shows your Salapi @username by default if you have one. You can turn it off on the donation's review to give anonymously, and a Cause v2 donation from an account without a username is anonymous. Earlier Testnet causes keep the donor display choice offered on their own page. A donation shown with your @username also shows your profile photo in the cause's donor feed and on Home's live strip. An anonymous donation hides your name, photo, wallet and receipt link in the app, but the Stellar transaction itself stays public.",
        "If you follow an organizer, Salapi stores that your account follows their wallet. Only the number of followers is public, on the organizer's profile; who follows whom is never shown, and you can unfollow at any time. On a Cause v2 cause, a rating without a comment is only counted in the cause's totals. If you add a comment, the comment and your stars are public on the cause page and the organizer's profile, with your @username, unless you gave to that cause anonymously (or have no username), in which case they show as Anonymous, with no name or photo. A comment can't be edited, and Salapi can hide one that breaks the rules. The rating itself is a public Stellar transaction.",
        "Deleting your account does not remove records already published on the network.",
      ] },
      { heading: "Service providers", paragraphs: [
        "Supabase, Stellar network infrastructure and Stellar Expert receive the requests needed for sign-in, data reads and transaction receipts. Sumsub's test environment receives identity-check requests only when you start a check. Vercel traffic and performance tools load only when they are turned on for that environment.",
      ] },
      { heading: "Requests and unfinished details", paragraphs: [
        "For a privacy question, contact the Salapi team through the project's existing communication channel. A dedicated privacy contact and a verified operator address have not been specified yet.",
      ], notice: "Before publication, the legal operator, privacy contact, retention periods, request handling, provider disclosures and any regional requirements still need to be completed. This draft does not promise a deletion deadline or full legal compliance." },
    ],
  },
  tl: {
    title: "Privacy",
    draft: "Impormasyonal na draft. Kukumpletuhin pa ang detalye ng operator at retention bago ilathala.",
    sections: [
      { heading: "Data ng account at wallet", paragraphs: [
        "Gumagamit ang Salapi ng Supabase para sa sign-in at mga record ng account. Depende sa paraan ng pag-sign in, maaaring kasama sa data ng account mo ang email address, impormasyon ng profile, user ID at session cookies.",
        "Pinamamahalaan ng Salapi ang wallet mo. Iniuugnay ng wallet record ang pampublikong address nito sa user ID mo at nag-iimbak ng naka-encrypt na signing secret sa server, kaya hindi ikaw ang may hawak ng signing key. Walang totoong pondo rito.",
        "Kapag ipinadala ng Salapi sa wallet mo ang minsanang 100 Testnet USDC, iniuugnay ng isang record na nasa server lang ang user ID at wallet address mo sa transaksyong iyon, para isang beses lang ito maipadala. Pampubliko sa Stellar network ang mismong transaksyon.",
        "Gumagamit ang app ng cookies para sa sign-in, browser storage para sa preferences at ilang draft, at service worker para sa naka-cache na file ng app. Kapag binura ang mga ito, maaaring mawala ang preferences at draft at ma-sign out ka.",
      ] },
      { heading: "Ano ang nagiging pampubliko", paragraphs: [
        "Nakikita ng sinuman ang mga transaksyon sa Stellar, wallet address, rehistradong username at tuntunin ng cause. Pampubliko ang mga proof link at document hash na isinumite sa isang cause. Huwag maglagay ng pribado, pinansyal o sensitibong personal na impormasyon sa pampublikong proof.",
        "Nakikita ng ibang tao ang larawan ng profile mo (ang pinili mo, kung wala ay ang larawan mo sa Google) saanman ka lumabas sa Salapi: mga resibo ng transfer, Send, mga Arisan room, mga cause na inoorganisa mo at ang organizer profile mo, na mabubuksan ng sinuman. Para palitan ito, i-tap ang larawan mo sa Ikaw: pumili ng ibang larawan, o bumalik sa larawan mo sa Google (kung wala kang larawan sa Google, initials mo ang makikita kapag inalis mo ang sa iyo). Nasa pribadong storage ang custom photo at binabagong-laki na kopya ang ipinapakita ng Salapi; hindi na mababawi ang mga kopyang na-load o na-save na ng iba.",
        "Sa mga cause na tumatakbo sa Cause v2 (lahat ng bagong cause), ipinapakita ng donasyon mo ang iyong Salapi @username bilang default kung mayroon ka nito. Puwede mo itong i-off sa review ng donasyon para mag-donate nang anonymous, at anonymous ang donasyon sa Cause v2 mula sa account na walang username. Ang mga naunang Testnet cause ay may sariling pagpipilian sa pagpapakita ng donor sa kanilang pahina. Kapag ipinakita ang @username mo, makikita rin ang larawan ng profile mo sa donor feed ng cause at sa live strip ng Home. Itinatago ng anonymous na donasyon ang pangalan, larawan, wallet at link ng resibo mo sa app, pero nananatiling pampubliko ang mismong transaksyon sa Stellar.",
        "Kapag sinundan mo ang isang organizer, itinatala ng Salapi na sinusundan ng account mo ang wallet nila. Ang bilang lang ng tagasunod ang pampubliko, sa profile ng organizer; hindi kailanman ipinapakita kung sino ang sumusunod kanino, at puwede kang tumigil sa pagsunod anumang oras. Sa isang Cause v2 fundraiser, ang rating na walang komento ay binibilang lang sa kabuuan ng fundraiser. Kapag nagdagdag ka ng komento, pampubliko ang komento at ang rating mo sa pahina ng fundraiser at sa profile ng organizer, kasama ang @username mo, maliban kung nag-donate ka nang anonymous sa fundraiser na iyon (o wala kang username); sa ganoong kaso, lalabas itong Anonimo, walang pangalan o larawan. Hindi na mae-edit ang komento, at puwedeng itago ng Salapi ang komentong lumalabag sa patakaran. Ang mismong rating ay pampublikong transaksyon sa Stellar.",
        "Hindi natatanggal ang mga record na nailathala na sa network kapag binura mo ang account mo.",
      ] },
      { heading: "Mga service provider", paragraphs: [
        "Natatanggap ng Supabase, ng imprastraktura ng Stellar network at ng Stellar Expert ang mga request na kailangan para sa sign-in, pagbasa ng data at mga resibo ng transaksyon. Natatanggap lang ng test environment ng Sumsub ang mga request sa identity check kapag sinimulan mo ang isang check. Naglo-load lang ang mga tool ng Vercel para sa traffic at performance kapag naka-on ang mga ito sa environment na iyon.",
      ] },
      { heading: "Mga request at hindi pa tapos na detalye", paragraphs: [
        "Para sa tanong tungkol sa privacy, kontakin ang Salapi team sa kasalukuyang communication channel ng proyekto. Wala pang itinakdang privacy contact at beripikadong address ng operator.",
      ], notice: "Bago ilathala, kailangan pang kumpletuhin ang legal operator, privacy contact, tagal ng retention, proseso ng mga request, pagbubunyag ng provider at anumang rehiyonal na kinakailangan. Hindi nangangako ang draft na ito ng deadline sa pagbura o ganap na legal na pagsunod." },
    ],
  },
  id: {
    title: "Privasi",
    draft: "Draf informasional. Detail operator dan masa retensi masih harus dilengkapi sebelum dipublikasikan.",
    sections: [
      { heading: "Data akun dan wallet", paragraphs: [
        "Salapi memakai Supabase untuk masuk dan catatan akun. Tergantung cara masuk, data akunmu dapat mencakup alamat email, informasi profil, user ID, dan cookie sesi.",
        "Salapi mengelola wallet-mu. Catatan wallet menghubungkan alamat publiknya dengan user ID-mu dan menyimpan rahasia penandatanganan terenkripsi di server, jadi kamu tidak memegang kunci penandatanganan sendiri. Tidak ada dana sungguhan di dalamnya.",
        "Jika Salapi mengirim 100 USDC Testnet satu kali ke wallet kamu, catatan yang hanya ada di server menautkan ID pengguna dan alamat wallet kamu ke transaksi itu, agar hanya dikirim sekali. Transaksinya sendiri publik di jaringan Stellar.",
        "Aplikasi memakai cookie untuk masuk, penyimpanan browser untuk preferensi dan sebagian draf, serta service worker untuk file aplikasi yang di-cache. Menghapusnya dapat menghilangkan preferensi dan draf serta membuatmu keluar.",
      ] },
      { heading: "Apa yang menjadi publik", paragraphs: [
        "Transaksi Stellar, alamat wallet, username terdaftar, dan ketentuan galang dana dapat dilihat siapa saja. Tautan bukti dan hash dokumen yang dikirim ke galang dana bersifat publik. Jangan memasukkan informasi pribadi, keuangan, atau sensitif ke dokumen bukti publik.",
        "Foto profilmu (foto yang kamu pilih, atau foto Google-mu jika belum memilih) terlihat oleh orang lain di mana pun kamu muncul di Salapi: bukti transfer, Kirim, ruang Arisan, galang dana yang kamu selenggarakan, dan profil penyelenggaramu yang dapat dibuka siapa saja. Untuk menggantinya, ketuk fotomu di Akun: pilih foto lain, atau kembali ke foto Google (jika tidak punya foto Google, menghapus fotomu akan menampilkan inisialmu). Foto kustom disimpan secara privat dan Salapi menampilkan salinan yang sudah diperkecil; salinan yang sudah dimuat atau disimpan orang lain tidak dapat ditarik.",
        "Di galang dana yang berjalan di Cause v2 (semua galang dana baru), donasimu menampilkan @username Salapi-mu secara default jika kamu punya. Kamu bisa mematikannya di tinjauan donasi untuk berdonasi secara anonim, dan donasi Cause v2 dari akun tanpa username tampil anonim. Galang dana Testnet sebelumnya punya pilihan tampilan donatur sendiri di halamannya. Donasi yang menampilkan @username juga menampilkan foto profilmu di feed donatur galang dana dan di strip live Beranda. Donasi anonim menyembunyikan nama, foto, wallet, dan tautan bukti di aplikasi, tetapi transaksi Stellar-nya tetap publik.",
        "Jika kamu mengikuti penggalang, Salapi mencatat bahwa akunmu mengikuti wallet mereka. Hanya jumlah pengikut yang tampil publik, di profil penggalang; siapa mengikuti siapa tidak pernah ditampilkan, dan kamu bisa berhenti mengikuti kapan saja. Di galang dana Cause v2, penilaian tanpa komentar hanya dihitung dalam total galang dana. Jika kamu menambahkan komentar, komentar dan penilaianmu tampil publik di halaman galang dana dan profil penggalang dengan @username-mu, kecuali kamu berdonasi secara anonim ke galang dana itu (atau tidak punya username); dalam hal itu tampil sebagai Anonim, tanpa nama atau foto. Komentar tidak bisa diubah, dan Salapi bisa menyembunyikan komentar yang melanggar aturan. Penilaiannya sendiri adalah transaksi Stellar yang publik.",
        "Menghapus akun tidak menghapus catatan yang sudah dipublikasikan di jaringan.",
      ] },
      { heading: "Penyedia layanan", paragraphs: [
        "Supabase, infrastruktur jaringan Stellar, dan Stellar Expert menerima permintaan yang diperlukan untuk masuk, membaca data, dan bukti transaksi. Lingkungan uji Sumsub hanya menerima permintaan pemeriksaan identitas saat kamu memulai pemeriksaan. Alat trafik dan performa Vercel hanya dimuat jika diaktifkan untuk lingkungan tersebut.",
      ] },
      { heading: "Permintaan dan detail yang belum lengkap", paragraphs: [
        "Untuk pertanyaan privasi, hubungi tim Salapi melalui saluran komunikasi proyek yang ada. Kontak privasi khusus dan alamat operator terverifikasi belum ditetapkan.",
      ], notice: "Sebelum dipublikasikan, operator hukum, kontak privasi, masa retensi, proses permintaan, pengungkapan penyedia, dan persyaratan regional yang berlaku masih harus dilengkapi. Draf ini tidak menjanjikan tenggat penghapusan atau kepatuhan hukum yang lengkap." },
    ],
  },
  vi: {
    title: "Quyền riêng tư",
    draft: "Bản nháp mang tính thông tin. Thông tin về đơn vị vận hành và thời hạn lưu trữ vẫn cần hoàn thiện trước khi công bố.",
    sections: [
      { heading: "Dữ liệu tài khoản và ví", paragraphs: [
        "Salapi dùng Supabase để đăng nhập và lưu hồ sơ tài khoản. Tùy cách đăng nhập, dữ liệu tài khoản có thể gồm địa chỉ email, thông tin hồ sơ, user ID và cookie phiên.",
        "Salapi quản lý ví của bạn. Hồ sơ ví liên kết địa chỉ công khai với user ID của bạn và lưu một khóa ký đã mã hóa trên máy chủ, nên bạn không tự giữ khóa ký. Ví không chứa tiền thật.",
        "Nếu Salapi gửi 100 USDC Testnet một lần vào ví của bạn, một bản ghi chỉ lưu trên máy chủ liên kết ID người dùng và địa chỉ ví của bạn với giao dịch đó, để nó chỉ được gửi một lần. Bản thân giao dịch được công khai trên mạng Stellar.",
        "Ứng dụng dùng cookie để đăng nhập, bộ nhớ trình duyệt cho tùy chọn và một số bản nháp, và service worker cho các tệp ứng dụng được lưu đệm. Xóa chúng có thể làm mất tùy chọn, bản nháp và đăng xuất bạn.",
      ] },
      { heading: "Những gì trở thành công khai", paragraphs: [
        "Giao dịch Stellar, địa chỉ ví, tên người dùng đã đăng ký và điều khoản của mục đích gây quỹ có thể được bất kỳ ai xem. Liên kết bằng chứng và mã băm tài liệu gửi cho mục đích gây quỹ là công khai. Đừng đưa thông tin riêng tư, tài chính hoặc nhạy cảm vào tài liệu bằng chứng công khai.",
        "Ảnh hồ sơ của bạn (ảnh bạn chọn, nếu chưa có thì là ảnh Google) hiển thị cho người khác ở mọi nơi bạn xuất hiện trên Salapi: biên lai chuyển tiền, Gửi, phòng Arisan, các mục gây quỹ bạn tổ chức và hồ sơ người tổ chức của bạn mà ai cũng mở được. Để đổi ảnh, chạm vào ảnh của bạn ở mục Bạn: chọn ảnh khác, hoặc quay lại ảnh Google (nếu không có ảnh Google, xóa ảnh của bạn sẽ hiện chữ viết tắt tên bạn). Ảnh tùy chỉnh được lưu riêng tư và Salapi hiển thị một bản thu nhỏ; không thể thu hồi các bản người khác đã tải hoặc đã lưu.",
        "Với các mục đích gây quỹ chạy trên Cause v2 (mọi mục đích mới), khoản quyên góp sẽ hiện @username Salapi của bạn theo mặc định nếu bạn có. Bạn có thể tắt ở bước xem lại khoản quyên góp để quyên góp ẩn danh, và khoản quyên góp Cause v2 từ tài khoản chưa có tên người dùng sẽ ẩn danh. Các mục đích gây quỹ Testnet trước đây giữ lựa chọn hiển thị nhà tài trợ riêng trên trang của chúng. Khoản quyên góp hiện @username cũng hiện ảnh hồ sơ của bạn trong danh sách nhà tài trợ và trên dải trực tiếp ở Trang chủ. Khoản quyên góp ẩn danh sẽ ẩn tên, ảnh, ví và liên kết biên lai trong ứng dụng, nhưng giao dịch Stellar vẫn công khai.",
        "Nếu bạn theo dõi một người tổ chức, Salapi lưu việc tài khoản của bạn theo dõi ví của họ. Chỉ số người theo dõi được hiển thị công khai, trên hồ sơ người tổ chức; ai theo dõi ai không bao giờ được hiển thị, và bạn có thể bỏ theo dõi bất cứ lúc nào. Với mục đích gây quỹ chạy trên Cause v2, đánh giá không kèm bình luận chỉ được tính vào tổng của mục đích. Nếu bạn thêm bình luận, bình luận và số sao của bạn sẽ công khai trên trang mục đích và hồ sơ người tổ chức, kèm @username của bạn, trừ khi bạn đã quyên góp ẩn danh cho mục đích đó (hoặc chưa có tên người dùng); khi đó sẽ hiện là Ẩn danh, không có tên hay ảnh. Bình luận không thể sửa, và Salapi có thể ẩn bình luận vi phạm quy định. Bản thân đánh giá là một giao dịch Stellar công khai.",
        "Xóa tài khoản không xóa các hồ sơ đã công bố trên mạng.",
      ] },
      { heading: "Nhà cung cấp dịch vụ", paragraphs: [
        "Supabase, hạ tầng mạng Stellar và Stellar Expert nhận các yêu cầu cần thiết để đăng nhập, đọc dữ liệu và xem biên lai giao dịch. Môi trường thử nghiệm của Sumsub chỉ nhận yêu cầu xác minh danh tính khi bạn bắt đầu một lần kiểm tra. Công cụ đo lưu lượng và hiệu năng của Vercel chỉ được tải khi bật cho môi trường đó.",
      ] },
      { heading: "Yêu cầu và chi tiết chưa hoàn thiện", paragraphs: [
        "Nếu có câu hỏi về quyền riêng tư, hãy liên hệ nhóm Salapi qua kênh liên lạc hiện có của dự án. Chưa có đầu mối quyền riêng tư và địa chỉ đơn vị vận hành đã xác minh.",
      ], notice: "Trước khi công bố, vẫn cần hoàn thiện đơn vị vận hành pháp lý, đầu mối quyền riêng tư, thời hạn lưu trữ, quy trình xử lý yêu cầu, công bố nhà cung cấp và các yêu cầu theo khu vực. Bản nháp này không hứa hẹn thời hạn xóa dữ liệu hay tuân thủ pháp lý đầy đủ." },
    ],
  },
};

export function legalPage(locale: Locale, doc: LegalDoc): LegalPage {
  const pages = doc === "terms" ? TERMS : PRIVACY;
  return pages[locale] ?? pages.en;
}
