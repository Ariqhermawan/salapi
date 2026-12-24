import type { Locale } from "./config";
import { causeV5Rules } from "./cause-v5-rules.ts";

// Terms and Privacy, after the prototype's Terms67 and Privacy68 (src/screens/You57.tsx).
// The rules sections describe Cause v2, the rules new causes run under; older causes settle
// under their own original rules. Terms keeps its draft notice until the operator and jurisdiction are
// decided; Privacy names the Salapi team and hallo@salapi.app (owner decisions, 12 December 2026). Order of translations: en, tl, id, vi.

export type LegalSection = { heading: string; paragraphs: string[]; notice?: string };
export type LegalPage = { title: string; draft: string; sections: LegalSection[] };
export type LegalDoc = "terms" | "privacy";

/** The day each text last changed. Both were rewritten for Cause v2 on 2 December 2026; Privacy changed on
 *  4 December 2026, when a donation started showing the donor's @username by default, and again that day for
 *  organizer follows (only the count is public) and written review comments. Both changed on 5 December 2026 for
 *  the one-time 100 Testnet USDC grant (a server-added Circle trustline; Circle can freeze USDC), and on 12 December
 *  2026 for account deletion, the hallo@salapi.app contact and the analytics tools (Google Play's listing rules). Both
 *  changed on 17 December 2026, when the You tab they point to became Profile. Terms changed on 22 December 2026:
 *  Arisan is closed to new rooms. Privacy changed that day too: the welcome USDC is one per Google account, so a
 *  deleted account leaves a coded fingerprint with its grant record. Both changed on 24 December 2026: the Disaster Vault
 *  is hidden (lib/vault-key.ts), so its 1% is named for disaster relief and direct contributions are closed. Privacy changed
 *  that day too: an organizer sees who follows them, everyone who already did included (owner decision); and Didit runs the identity
 *  check in place of Sumsub: what it receives, what Salapi keeps, and that deleting an account has it deleted there too. */
export const LEGAL_UPDATED: Record<LegalDoc, string> = { terms: "2026-12-24", privacy: "2026-12-24" };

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
        "Salapi lets you donate to causes, start a cause and send money to a username. Each transaction leaves a public receipt on the Stellar network. No real funds are held or moved.",
        "Card, bank, QRIS and GCash methods are not live payment connections.",
      ] },
      { heading: "Causes and pools", paragraphs: [
        "New causes run on Salapi's current cause contract, in Testnet USDC. It holds each cause's donations in escrow, counted apart from every other cause, and locks the recipient, organizer fee and deadlines at launch. While funding is open, the organizer can edit the story and photos, change a one-time goal, pause donations or end funding early. Every donation includes 1% for disaster relief and a 1% platform fee, plus the organizer fee of 0–5% set at launch; the rest goes to the cause.",
        "When the goal is reached or the funding deadline passes, the organizer posts proof and three different donors rate it. Approved stages are paid out in order to the recipient set at launch. If proof is not posted or approved in time, donors claim back their share of any stage not yet paid, fees included; stages already paid out are final. Approval is not evidence that a real-world promise was kept.",
        "Causes started before Cause v2 settle under their own original rules. Salapi no longer prepares new donations for legacy Cause v1, while its existing on-chain records and refund or payout flows remain available. Older D4 causes keep their approver and refund rules.",
        "The 1% for disaster relief is part of the amount entered. It stays refundable in cause escrow until an approved stage is released, then transfers to a shared disaster relief fund, the v4 contract. Direct contributions to that fund are closed for now. The original D3 fund keeps its own balance and settlement history. A v4 payout requires two of three guardian approvals after two distinct assigned partner wallets accept. The proposal locks 20% of the pool, split evenly between those wallets, waits 20 ledgers and is checked against the rolling 24-hour cap of 20% of the current balance. A receipt does not verify an organization or prove aid delivery.",
        "Arisan is closed to new rooms. Existing rooms keep their rules. Read the rules that apply before you confirm an action.",
      ] },
      { heading: "Wallets and receipts", paragraphs: [
        "Salapi manages the signing keys for your wallet. Public receipts confirm network activity, not independent custody, an external audit or a guarantee of safety.",
        "Salapi can add the Circle Testnet USDC trustline to your wallet and send it 100 Testnet USDC once, from Salapi's Testnet treasury, which also pays that transaction's network costs. Testnet USDC has no real-world value and can be wiped when the Testnet is reset. Circle, its issuer, can freeze any USDC balance.",
        "Review the recipient, amount, deadlines and role before you confirm. Network transactions can be irreversible once accepted. After an interruption, check the receipt before you try again.",
        "Do not submit private documents, credentials or another person's sensitive information as public proof for a cause.",
        "You can delete your account in Profile, under Delete account. If you have launched a cause, email hallo@salapi.app instead. Any Testnet USDC left in your wallet goes back to Salapi first, and the Privacy page explains what is deleted and what stays.",
      ] },
      { heading: "Draft status and contact", paragraphs: [
        "For questions, email the Salapi team at hallo@salapi.app.",
      ], notice: "Before publication, the legal operator, effective date, jurisdiction, dispute process and any participant restrictions still need to be completed. This page describes the current product and does not present those terms as final." },
    ],
  },
  tl: {
    title: "Mga tuntunin",
    draft: "Draft para sa impormasyon. Hinihintay pa ang review ng legal operator, effective date at hurisdiksyon.",
    sections: [
      { heading: "Ano ang ginagawa ng Salapi", paragraphs: [
        "Sa Salapi, puwede kang mag-donate sa mga cause, magsimula ng cause at magpadala ng pera sa isang username. Bawat transaction ay may public na resibo sa Stellar network. Walang totoong pondong hinahawakan o inililipat.",
        "Hindi pa live na payment connection ang card, bank, QRIS at GCash.",
      ] },
      { heading: "Mga cause at pool", paragraphs: [
        "Tumatakbo ang mga bagong cause sa kasalukuyang cause contract ng Salapi, sa Testnet USDC. Hawak nito sa escrow ang donations ng bawat cause, hiwalay ang bilang sa ibang cause, at naka-lock na pag-launch ang recipient, organizer fee at mga deadline. Habang bukas ang funding, puwedeng i-edit ng organizer ang kuwento at photos, baguhin ang goal ng one-time na cause, i-pause ang donations o tapusin nang maaga ang funding. Kasama sa bawat donation ang 1% para sa tulong sa sakuna at 1% na platform fee, pati ang 0–5% na organizer fee na na-set pag-launch; ang matitira ay para sa cause.",
        "Kapag naabot ang goal o lumipas ang funding deadline, magpo-post ng proof ang organizer at ire-rate ito ng tatlong magkakaibang donor. Isa-isang ibinabayad ang mga na-approve na stage sa recipient na na-set pag-launch. Kung hindi na-post o na-approve ang proof sa tamang oras, puwedeng bawiin ng donors ang share nila sa anumang stage na hindi pa nababayaran, kasama ang fees; final na ang mga stage na nabayaran na. Hindi patunay ang approval na natupad ang pangako sa totoong buhay.",
        "Ang mga cause na nagsimula bago ang Cause v2 ay sumusunod pa rin sa orihinal nilang rules. Hindi na naghahanda ang Salapi ng bagong donation para sa lumang Cause v1; available pa rin ang dati nitong on-chain records at refund o payout flow. Ang mas lumang D4 cause ay may sarili pa ring rules sa approver at refund.",
        "Kasama sa halagang inilagay ang 1% para sa tulong sa sakuna. Nananatili itong refundable sa cause escrow hanggang mailabas ang inaprubahang stage, saka ito lilipat sa shared na pondo para sa sakuna, ang v4 contract. Sarado muna ang direktang ambag sa pondong iyon. May sariling balance at settlement history ang orihinal na D3 na pondo. Para sa v4 payout, kailangan ang approval ng dalawa sa tatlong guardian matapos tumanggap ang dalawang magkaibang partner wallet na naka-assign. Nila-lock ng proposal ang 20% ng pool, hinahati nang pantay sa dalawang wallet, naghihintay ng 20 ledger at sinusuri laban sa 24-oras na cap na 20% ng kasalukuyang balanse. Hindi vine-verify ng resibo ang organisasyon at hindi nito pinapatunayan na naihatid ang tulong.",
        "Sarado na ang Arisan sa mga bagong room. Sumusunod pa rin ang mga dating room sa rules nila. Basahin ang rules na applicable bago mag-confirm ng anumang action.",
      ] },
      { heading: "Mga wallet at resibo", paragraphs: [
        "Ang Salapi ang nagma-manage ng signing keys ng wallet mo. Kinukumpirma ng public na resibo ang activity sa network; hindi ito patunay ng independent custody, external audit o garantiya ng safety.",
        "Maaaring idagdag ng Salapi ang Circle Testnet USDC trustline sa wallet mo at magpadala rito ng 100 Testnet USDC nang isang beses, mula sa Testnet treasury ng Salapi, na siya ring nagbabayad ng network cost ng transaksyong iyon. Walang totoong halaga ang Testnet USDC at maaari itong mabura kapag na-reset ang Testnet. Maaaring i-freeze ng Circle, ang issuer nito, ang anumang USDC balance.",
        "I-check ang recipient, amount, mga deadline at role mo bago mag-confirm. Puwedeng hindi na maibalik ang transaction kapag natanggap na ito ng network. Kapag na-delay, tingnan muna ang resibo bago sumubok ulit.",
        "Huwag mag-submit ng pribadong dokumento, credentials o sensitibong impormasyon ng ibang tao bilang public proof para sa isang cause.",
        "Puwede mong i-delete ang account mo sa Profile, sa I-delete ang account. Kung nag-launch ka na ng cause, mag-email sa hallo@salapi.app. Ibabalik muna sa Salapi ang natitirang Testnet USDC sa wallet mo, at nasa Privacy page kung ano ang mabubura at ano ang mananatili.",
      ] },
      { heading: "Status ng draft at contact", paragraphs: [
        "Para sa mga tanong, mag-email sa Salapi team sa hallo@salapi.app.",
      ], notice: "Bago ilathala, kailangan pang kumpletuhin ang legal operator, petsa ng bisa, hurisdiksyon, proseso ng dispute at anumang limitasyon sa kalahok. Inilalarawan ng pahinang ito ang kasalukuyang produkto at hindi itinuturing na pinal ang mga tuntuning iyon." },
    ],
  },
  id: {
    title: "Ketentuan",
    draft: "Draf informasional. Detail operator hukum, tanggal berlaku, dan yurisdiksi masih menunggu peninjauan.",
    sections: [
      { heading: "Apa yang dilakukan Salapi", paragraphs: [
        "Dengan Salapi, kamu bisa berdonasi ke galang dana, memulai galang dana, dan mengirim uang ke username. Setiap transaksi meninggalkan bukti publik di jaringan Stellar. Tidak ada dana sungguhan yang disimpan atau dipindahkan.",
        "Metode kartu, bank, QRIS, dan GCash belum terhubung ke pembayaran sungguhan.",
      ] },
      { heading: "Galang dana dan pool", paragraphs: [
        "Galang dana baru berjalan di kontrak galang dana Salapi saat ini, dalam USDC Testnet. Kontrak itu menahan donasi tiap galang dana di escrow, dihitung terpisah dari galang dana lain, dan mengunci penerima, bagian penggalang dana, serta tenggatnya saat diluncurkan. Selama pendanaan masih dibuka, penggalang bisa mengubah cerita dan foto, mengubah target galang dana satu kali (tidak bertahap), menjeda donasi, atau mengakhiri pendanaan lebih awal. Setiap donasi sudah termasuk 1% untuk bantuan bencana dan biaya platform 1%, ditambah bagian penggalang dana 0–5% yang ditetapkan saat peluncuran; sisanya untuk galang dana.",
        "Setelah target tercapai atau tenggat penggalangan lewat, penggalang mengunggah bukti dan tiga donatur berbeda memberi nilai. Tahap yang disetujui dicairkan berurutan ke penerima yang ditetapkan saat peluncuran. Jika bukti tidak diunggah atau tidak disetujui tepat waktu, donatur dapat mengklaim kembali bagiannya dari tahap yang belum dicairkan, termasuk biaya; tahap yang sudah dicairkan bersifat final. Persetujuan bukan bukti bahwa janji di dunia nyata telah ditepati.",
        "Galang dana yang dimulai sebelum Cause v2 diselesaikan menurut aturan aslinya. Salapi tidak lagi menyiapkan donasi baru untuk Cause v1 lama; catatan on-chain serta alur refund atau pencairan yang sudah ada tetap tersedia. Galang dana D4 yang lebih lama tetap memakai aturan approver dan refund-nya.",
        "1% untuk bantuan bencana sudah termasuk dalam jumlah yang dimasukkan. Bagian itu tetap dapat di-refund di escrow galang dana sampai tahap yang disetujui dicairkan, lalu dipindahkan ke dana bersama untuk bantuan bencana, yaitu kontrak v4. Kontribusi langsung ke dana itu ditutup dulu. Dana D3 yang asli tetap menyimpan saldo dan riwayat settlement-nya sendiri. Pencairan v4 memerlukan persetujuan dua dari tiga guardian setelah dua wallet partner berbeda yang ditunjuk menerima penunjukannya. Proposal mengunci 20% saldo pool, dibagi rata ke kedua wallet, menunggu 20 ledger, dan diperiksa terhadap batas bergulir 24 jam sebesar 20% saldo saat ini. Bukti transaksi tidak memverifikasi organisasi atau membuktikan bantuan sudah tersalurkan.",
        "Arisan ditutup untuk room baru. Room yang sudah ada tetap memakai aturannya. Baca aturan yang berlaku sebelum mengonfirmasi tindakan.",
      ] },
      { heading: "Wallet dan bukti transaksi", paragraphs: [
        "Salapi mengelola kunci penandatanganan wallet-mu. Bukti publik mengonfirmasi aktivitas jaringan, bukan kustodi independen, audit eksternal, atau jaminan keamanan.",
        "Salapi dapat menambahkan trustline USDC Testnet Circle ke wallet kamu dan mengirim 100 USDC Testnet satu kali dari treasury Testnet Salapi, yang juga membayar biaya jaringan transaksi itu. USDC Testnet tidak punya nilai uang sungguhan dan bisa terhapus saat Testnet di-reset. Circle, penerbitnya, dapat membekukan saldo USDC mana pun.",
        "Periksa penerima, jumlah, tenggat, dan peranmu sebelum mengonfirmasi. Transaksi di jaringan mungkin tidak bisa dibatalkan setelah diterima. Kalau ada gangguan, periksa bukti transaksi sebelum mencoba lagi.",
        "Jangan mengirim dokumen pribadi, kredensial, atau informasi sensitif orang lain sebagai bukti publik untuk galang dana.",
        "Kamu bisa menghapus akun di Profil, lewat Hapus akun. Jika kamu pernah meluncurkan galang dana, kirim email ke hallo@salapi.app. Sisa USDC Testnet di wallet-mu dikembalikan ke Salapi lebih dulu, dan halaman Privasi menjelaskan apa yang dihapus dan apa yang tetap ada.",
      ] },
      { heading: "Status draf dan kontak", paragraphs: [
        "Kalau ada pertanyaan, kirim email ke Tim Salapi di hallo@salapi.app.",
      ], notice: "Sebelum dipublikasikan, operator hukum, tanggal berlaku, yurisdiksi, proses sengketa, dan batasan peserta yang berlaku masih harus dilengkapi. Halaman ini menjelaskan produk saat ini dan tidak menyajikan ketentuan tersebut sebagai final." },
    ],
  },
  vi: {
    title: "Điều khoản",
    draft: "Bản nháp để tham khảo. Thông tin về pháp nhân vận hành, ngày hiệu lực và thẩm quyền xét xử vẫn đang chờ rà soát.",
    sections: [
      { heading: "Salapi làm gì", paragraphs: [
        "Salapi cho phép bạn quyên góp cho các mục đích gây quỹ, khởi tạo mục đích gây quỹ và gửi tiền cho người khác qua tên người dùng. Mỗi giao dịch để lại một biên lai công khai trên mạng Stellar. Không có tiền thật nào được giữ hoặc chuyển.",
        "Thẻ, ngân hàng, QRIS và GCash hiện chưa phải là kết nối thanh toán thật.",
      ] },
      { heading: "Mục đích gây quỹ và quỹ chung", paragraphs: [
        "Các mục đích gây quỹ mới chạy trên hợp đồng gây quỹ hiện tại của Salapi, bằng USDC Testnet. Hợp đồng giữ tiền quyên góp của từng mục đích trong escrow, tính riêng với các mục đích khác, và khóa người nhận, phí người tổ chức và các thời hạn khi ra mắt. Khi còn đang gây quỹ, người tổ chức có thể sửa câu chuyện và ảnh, đổi mục tiêu của mục đích gây quỹ loại một lần, tạm dừng nhận quyên góp hoặc kết thúc gây quỹ sớm. Mỗi khoản quyên góp đã gồm 1% cho cứu trợ thiên tai và phí nền tảng 1%, cùng phí người tổ chức 0–5% được đặt khi ra mắt; phần còn lại dành cho mục đích gây quỹ.",
        "Khi đạt mục tiêu hoặc hết hạn gây quỹ, người tổ chức đăng bằng chứng và ba người quyên góp khác nhau đánh giá. Các giai đoạn được duyệt sẽ được chi trả lần lượt cho người nhận đã đặt khi ra mắt. Nếu bằng chứng không được đăng hoặc không được duyệt đúng hạn, người quyên góp có thể nhận lại phần của mình ở các giai đoạn chưa chi trả, kể cả phí; các giai đoạn đã chi trả là cuối cùng. Việc được duyệt không chứng minh rằng cam kết ngoài đời thực đã được thực hiện.",
        "Các mục đích gây quỹ bắt đầu trước Cause v2 được tất toán theo quy tắc ban đầu của chúng. Salapi không còn chuẩn bị khoản quyên góp mới cho Cause v1 cũ; hồ sơ on-chain và quy trình hoàn tiền hoặc chi trả hiện có vẫn được giữ lại. Các mục đích gây quỹ D4 cũ hơn giữ nguyên quy tắc người duyệt và hoàn tiền.",
        "1% cho cứu trợ thiên tai nằm trong số tiền nhập vào. Phần này vẫn có thể hoàn lại trong escrow của mục đích gây quỹ cho đến khi một giai đoạn được duyệt được giải ngân, sau đó chuyển vào quỹ chung cứu trợ thiên tai, tức hợp đồng v4. Tạm đóng nhận đóng góp trực tiếp vào quỹ đó. Quỹ D3 ban đầu giữ số dư và lịch sử thanh toán riêng. Chi trả v4 cần hai trong ba guardian phê duyệt sau khi hai ví đối tác khác nhau được phân công chấp nhận. Đề xuất khóa 20% quỹ, chia đều cho hai ví đó, chờ 20 ledger và được kiểm tra theo giới hạn 20% số dư hiện tại trong 24 giờ. Biên lai không xác minh tổ chức hay chứng minh cứu trợ đã đến nơi.",
        "Arisan đã đóng với room mới. Các room hiện có giữ quy tắc của mình. Hãy đọc quy tắc áp dụng trước khi xác nhận một thao tác.",
      ] },
      { heading: "Ví và biên lai", paragraphs: [
        "Salapi quản lý khóa ký cho ví của bạn. Biên lai công khai chỉ xác nhận hoạt động trên mạng; đó không phải là lưu ký độc lập, kiểm toán bên ngoài hay cam kết bảo đảm an toàn.",
        "Salapi có thể thêm trustline USDC Testnet của Circle vào ví của bạn và gửi 100 USDC Testnet một lần từ kho Testnet của Salapi, kho này cũng trả phí mạng của giao dịch đó. USDC Testnet không có giá trị thực và có thể bị xóa khi Testnet được đặt lại. Circle, đơn vị phát hành, có thể đóng băng bất kỳ số dư USDC nào.",
        "Hãy kiểm tra người nhận, số tiền, thời hạn và vai trò trước khi xác nhận. Giao dịch trên mạng có thể không đảo ngược được sau khi được chấp nhận. Sau khi bị gián đoạn, hãy kiểm tra biên lai trước khi thử lại.",
        "Không gửi tài liệu riêng tư, thông tin đăng nhập hoặc thông tin nhạy cảm của người khác làm bằng chứng công khai cho một mục đích gây quỹ.",
        "Bạn có thể xóa tài khoản ở mục Hồ sơ, phần Xóa tài khoản. Nếu bạn đã phát động một mục đích gây quỹ, hãy gửi email đến hallo@salapi.app. Số USDC Testnet còn trong ví được trả về Salapi trước, và trang Quyền riêng tư giải thích những gì bị xóa và những gì được giữ lại.",
      ] },
      { heading: "Trạng thái bản nháp và liên hệ", paragraphs: [
        "Nếu có câu hỏi, hãy gửi email cho đội ngũ Salapi tại hallo@salapi.app.",
      ], notice: "Trước khi công bố, vẫn cần hoàn thiện đơn vị vận hành pháp lý, ngày hiệu lực, thẩm quyền xét xử, quy trình giải quyết tranh chấp và mọi giới hạn đối với người tham gia. Trang này mô tả sản phẩm hiện tại và chưa phải là bản cuối cùng của các điều khoản đó." },
    ],
  },
};

const PRIVACY: Record<Locale, LegalPage> = {
  en: {
    title: "Privacy",
    draft: "Salapi runs on the Stellar Testnet. This policy describes the current Testnet app and will be updated before Salapi handles real money.",
    sections: [
      { heading: "Account and wallet data", paragraphs: [
        "Salapi uses Supabase for sign-in and account records. Depending on how you sign in, your account data can include an email address, profile information, a user ID and session cookies.",
        "Salapi manages your wallet. A wallet record links its public address to your user ID and keeps an encrypted signing secret on the server, so you do not hold the signing key yourself. No real funds are held in it.",
        "If you organize a cause and withdraw its money to an exchange, Salapi keeps the exchange, address and memo you give, so the money can go there. Salapi does not show them to donors, but the payment itself, with its address and memo, is public on Stellar.",
        "If Salapi sends your wallet its one-time 100 Testnet USDC, a server-only record links your user ID and wallet address to that transaction, so it is sent only once. The transaction itself is public on the Stellar network.",
        "The app uses cookies for sign-in, browser storage for preferences and some drafts, and a service worker for cached app files. Clearing them can remove preferences and drafts and sign you out.",
        "When you are signed in and have given to a cause, Donate shows a For you tab first. Each time you open Donate, Salapi's server sends your own confirmed donations and the organizers you follow to your device, which works out the order. The order is not stored or shown to anyone else. Tap Trending to go back to the general order; your choice stays on this device.",
      ] },
      { heading: "What becomes public", paragraphs: [
        "Stellar transactions, wallet addresses, registered usernames and cause terms can be seen by anyone. Proof links and document hashes submitted to a cause are public. Do not put private, financial or sensitive personal information in a public proof document.",
        "Your profile photo (one you choose, otherwise your Google photo) is visible to other people wherever you appear in Salapi: transfer receipts, Send, Arisan rooms, the causes you organize and your organizer profile, which anyone can open. To change it, tap your photo on Profile: choose another photo, or go back to your Google photo (without a Google photo, removing yours shows your initials). Custom photos are stored privately and Salapi serves a resized copy; copies people already loaded or saved cannot be recalled.",
        "On causes run on Cause v2 or later (every new cause), a donation shows your Salapi @username by default if you have one. You can turn it off on the donation's review to give anonymously, and a donation there from an account without a username is anonymous. Earlier Testnet causes keep the donor display choice offered on their own page. A donation shown with your @username also shows your profile photo in the cause's donor feed and on Home's live strip. An anonymous donation hides your name, photo, wallet and receipt link on screen, but the Stellar transaction itself stays public and can lead to your wallet and @username. An earlier gift made directly to the shared disaster relief fund has no anonymous option: it shows your @username and photo, or a short wallet address if you have no username. A tip to an organizer is listed on their profile with the amount, your @username and your photo. An anonymous tip, or one from an account without a username, is listed as Anonymous.",
        "If you follow an organizer or another account, Salapi stores that your account follows their wallet. Whoever you follow can see you in their own list of followers: your @username, your photo and the date. Without a username you show there only as Salapi user, with the date. This includes everyone who already followed them before 24 December 2026. Nobody else can see who follows whom: a public profile shows only how many. You can unfollow at any time, and you then leave their list. On causes run on Cause v2 or later, your rating is public on the organizer's profile: your stars, the cause and the date. If you add a comment, it is public with your stars on the cause page and the organizer's profile. Your rating and comment show your @username, and your photo on the organizer's profile, unless you gave to that cause anonymously (or have no username), in which case they show as Anonymous, with no name or photo. A comment can't be edited, and Salapi can hide one that breaks the rules. The rating itself is a public Stellar transaction.",
        "Deleting your account does not remove records already published on the network.",
        "If you gave to a cause run on Cause v2 or later, you can post one comment for each confirmed donation of at least 1 USDC, right after giving or later on that cause's page. Comments are public with your @username and photo, unless you gave to that cause anonymously (or have no username), in which case they show as Anonymous, with no name or photo. Salapi stores comments, not Stellar. A comment can't be edited; you can remove it, and Salapi can hide one that breaks the rules. A removed or hidden comment is no longer shown, but Salapi keeps its text until your account is deleted.",
      ] },
      { heading: "Service providers", paragraphs: [
        "Supabase stores sign-in and account records. Vercel hosts the app. Stellar network infrastructure and Stellar Expert receive the requests needed for transactions and receipts. Google receives your sign-in when you continue with Google. Resend sends cause update emails only if you subscribe to a cause's updates.",
        "Didit runs the identity check for people who start a cause, and receives something only once you open the check. You give Didit your ID photo and selfie, or for an organization its papers and the ID of the person who signs, on Didit's own page and under Didit's own privacy notice and terms, which the Verify identity page links to. Salapi sends Didit a coded reference, the Salapi page to bring you back to and the language to use, not your name or email. In its own records Salapi keeps the result, its dates and the link to the check, never the photos. The people who run Salapi's Didit account can open a check there, for example when you ask us to look at a result again.",
        "Google Analytics, the Meta Pixel and the X Pixel measure visits and actions such as signing up, donating (with the amount) and sending, so the team can see which links and ads bring people to Salapi. They use their own cookies and receive the pages you open, the link that brought you and your browser and device details, never your wallet key or your email address. Ad personalization is turned off for Google Analytics. X receives the full address of each page, which can include a username or transaction ID. Vercel also measures visits and page speed.",
        "The feedback and reports you send, with your @username, and the app's error reports reach the Salapi team through Telegram. Messages already sent there stay after you delete your account.",
      ] },
      { heading: "Keeping and deleting your data", paragraphs: [
        "Salapi keeps your account data for as long as your account exists. You can delete your account in Profile, under Delete account, or at salapi.app/delete-account, unless you have launched a cause (see below).",
        "Deleting your account removes your sign-in, profile, photo, wallet record and its encrypted key, saved causes, drafts, follows, invite code, feedback and the result of your identity check with its link. Salapi then asks Didit to delete what it holds from your checks. Your @username stays recorded on the Stellar network, so it cannot be claimed again, and Salapi no longer sends to it. Any Testnet USDC left in your wallet goes back to Salapi first. Salapi keeps, without your profile, records of Testnet USDC it sent to your wallet, network fees it paid for you, tips you sent, donation records on some causes, reports you filed about a cause and the app's error logs, which are deleted after 90 days. With the record of that USDC it also keeps a coded fingerprint of your Google account, only to give the welcome 100 Testnet USDC once per Google account; nobody can read your name or email from it. Some of these records keep your wallet address or user ID. Copies in a provider's backups expire on that provider's own schedule.",
        "If you have launched a cause, email hallo@salapi.app and your account is deleted once the cause's payouts and refunds are settled.",
      ] },
      { heading: "Who runs Salapi and how to reach us", paragraphs: [
        "Salapi is run by the Salapi team. For a privacy question or request, such as a copy or a correction of your data, email hallo@salapi.app from the address you sign in with.",
      ], notice: "This policy does not yet name a registered company, the governing law or set response times. It will be updated before Salapi handles real money." },
    ],
  },
  tl: {
    title: "Privacy",
    draft: "Tumatakbo ang Salapi sa Stellar Testnet. Inilalarawan ng policy na ito ang kasalukuyang Testnet app at ia-update ito bago humawak ang Salapi ng totoong pera.",
    sections: [
      { heading: "Data ng account at wallet", paragraphs: [
        "Gumagamit ang Salapi ng Supabase para sa sign-in at mga record ng account. Depende sa paraan ng pag-sign in mo, puwedeng kasama sa account data mo ang email address, profile info, user ID at session cookies.",
        "Ang Salapi ang nagma-manage ng wallet mo. Naka-link sa user ID mo ang public address ng wallet, at naka-store sa server ang encrypted na signing secret, kaya hindi ikaw ang may hawak ng signing key. Walang totoong pondo rito.",
        "Kung may cause ka at wini-withdraw mo ang pera nito sa isang exchange, sine-save ng Salapi ang exchange, address at memo na ibinigay mo, para makarating doon ang pera. Hindi ito ipinapakita ng Salapi sa mga donor, pero public sa Stellar ang mismong bayad, kasama ang address at memo.",
        "Kapag pinadala ng Salapi sa wallet mo ang one-time na 100 Testnet USDC, may record sa server lang na nagli-link ng user ID at wallet address mo sa transaction na iyon, para isang beses lang ito maipadala. Public sa Stellar network ang mismong transaction.",
        "Gumagamit ang app ng cookies para sa sign-in, browser storage para sa preferences at ilang draft, at service worker para sa naka-cache na app files. Kapag binura mo ang mga ito, puwedeng mawala ang preferences at drafts mo at ma-sign out ka.",
        "Kapag naka-sign in ka at nakapag-donate na sa isang cause, may Para sa'yo tab na mauuna sa Donate. Tuwing bubuksan mo ang Donate, ipinapadala ng server ng Salapi sa device mo ang sarili mong mga kumpirmadong donasyon at ang mga organizer na fina-follow mo, at ang device mo ang nag-aayos ng pagkakasunod. Hindi ito iniimbak o ipinapakita kaninuman. I-tap ang Patok para bumalik sa pangkalahatang pagkakasunod; mananatili ang pinili mo sa device na ito.",
      ] },
      { heading: "Ano ang nagiging public", paragraphs: [
        "Kita ng kahit sino ang mga transaction sa Stellar, wallet address, registered na username at rules ng cause. Public ang mga proof link at document hash na na-submit sa isang cause. Huwag maglagay ng pribado, financial o sensitibong personal na impormasyon sa public proof.",
        "Kita ng ibang tao ang profile photo mo (ang pinili mo, o kung wala, ang Google photo mo) kahit saan ka lumabas sa Salapi: transfer receipts, Send, mga Arisan room, mga cause na ino-organize mo at ang organizer profile mo, na puwedeng buksan ng kahit sino. Para palitan ito, i-tap ang photo mo sa Profile: pumili ng ibang photo, o bumalik sa Google photo mo (kung wala kang Google photo, initials mo ang lalabas kapag tinanggal mo ang sa iyo). Nasa private storage ang custom photo at resized na kopya ang ipinapakita ng Salapi; hindi na mababawi ang mga kopyang na-load o na-save na ng iba.",
        "Sa mga cause na nasa Cause v2 o mas bago (lahat ng bagong cause), ipinapakita ng donation mo ang Salapi @username mo bilang default kung mayroon ka nito. Puwede mo itong i-off sa donation review para mag-donate nang anonymous, at anonymous doon ang donation mula sa account na walang username. May sariling donor display option ang mga naunang Testnet cause sa page nila. Kapag ipinakita ang @username mo, lalabas din ang profile photo mo sa donor feed ng cause at sa live strip ng Home. Sa anonymous na donation, nakatago sa screen ang pangalan, photo, wallet at resibo link mo, pero public pa rin sa Stellar ang mismong transaction at puwede nitong ituro ang wallet at @username mo. Walang anonymous na option ang dating direktang ambag sa shared na pondo para sa sakuna: ipinapakita nito ang @username at photo mo, o ang pinaikling wallet address kung wala kang username. Nakalista sa profile ng organizer ang tip sa kanila, kasama ang halaga, ang @username mo at ang photo mo. Nakalista bilang Anonimo ang anonymous na tip, o ang tip mula sa account na walang username.",
        "Kapag nag-follow ka ng organizer o ibang account, nire-record ng Salapi na fina-follow ng account mo ang wallet nila. Makikita ka ng sinumang fina-follow mo sa sarili niyang listahan ng followers: ang @username mo, ang photo mo at ang petsa. Kung wala kang username, User ng Salapi at petsa lang ang lalabas. Kasama rito ang lahat ng naka-follow na sa kanila bago ang Disyembre 24, 2026. Walang ibang makakakita kung sino ang nagfo-follow kanino: bilang lang ang makikita sa public profile. Puwede kang mag-unfollow kahit kailan, at mawawala ka na sa listahan nila. Sa mga cause na nasa Cause v2 o mas bago, public ang rating mo sa profile ng organizer: ang stars mo, ang fundraiser at ang petsa. Kapag nag-comment ka, public ang comment kasama ng stars mo sa page ng fundraiser at sa profile ng organizer. Makikita sa rating at comment mo ang @username mo, at ang photo mo sa profile ng organizer, maliban kung nag-donate ka nang anonymous sa fundraiser na iyon (o wala kang username); sa ganoong kaso, lalabas itong Anonimo, walang pangalan o photo. Hindi na mae-edit ang comment, at puwedeng itago ng Salapi ang comment na lumalabag sa rules. Public na transaction sa Stellar ang mismong rating.",
        "Hindi matatanggal ang mga record na naka-publish na sa network kahit burahin mo ang account mo.",
        "Kung nag-donate ka sa cause na nasa Cause v2 o mas bago, puwede kang mag-post ng isang comment para sa bawat kumpirmadong donation mo na hindi bababa sa 1 USDC, pagkatapos mismo mag-donate o mamaya sa page ng fundraiser na iyon. Public ang comment kasama ang @username at photo mo, maliban kung nag-donate ka nang anonymous sa fundraiser na iyon (o wala kang username); sa ganoong kaso, lalabas itong Anonimo, walang pangalan o photo. Sa Salapi naka-store ang comment, hindi sa Stellar. Hindi na mae-edit ang comment; puwede mo itong tanggalin, at puwedeng itago ng Salapi ang comment na lumalabag sa rules. Hindi na ipinapakita ang comment na tinanggal o itinago, pero itinatago ng Salapi ang text nito hanggang mabura ang account mo.",
      ] },
      { heading: "Mga service provider", paragraphs: [
        "Sa Supabase naka-store ang mga record ng sign-in at account. Sa Vercel naka-host ang app. Natatanggap ng Stellar network infrastructure at ng Stellar Expert ang mga request na kailangan para sa mga transaction at resibo. Natatanggap ng Google ang sign-in mo kapag nag-continue ka gamit ang Google. Nagpapadala lang ang Resend ng email update ng cause kapag nag-subscribe ka sa updates ng isang cause.",
        "Didit ang nagpapatakbo ng identity check para sa mga nagsisimula ng cause, at may natatanggap lang ito kapag binuksan mo ang check. Ibinibigay mo sa Didit ang photo ng ID at selfie mo, o para sa organisasyon ang mga papeles nito at ang ID ng pipirma, sa sariling page ng Didit at sa ilalim ng sarili nitong privacy notice at terms, na naka-link sa page na I-verify ang identity mo. Naka-code na reference, ang page ng Salapi na babalikan mo at ang wikang gagamitin ang ipinapadala ng Salapi sa Didit, hindi ang pangalan o email mo. Sa sarili nitong records, ang resulta, mga petsa nito at ang link ng check lang ang itinatago ng Salapi, hindi ang photos. Puwedeng buksan ng mga nagpapatakbo ng Didit account ng Salapi ang isang check doon, halimbawa kapag hiniling mong tingnan ulit namin ang resulta.",
        "Sinusukat ng Google Analytics, Meta Pixel at X Pixel ang mga pagbisita at mga aksyon gaya ng pag-sign up, pag-donate (kasama ang halaga) at pagpapadala, para makita ng team kung aling mga link at ad ang nagdadala ng tao sa Salapi. Gumagamit sila ng sarili nilang cookies at natatanggap nila ang mga page na binubuksan mo, ang link na nagdala sa iyo at ang detalye ng browser at device mo, pero hindi kailanman ang wallet key o email address mo. Naka-off ang ad personalization para sa Google Analytics. Natatanggap ng X ang buong address ng bawat page, na puwedeng may username o transaction ID. Sinusukat din ng Vercel ang mga pagbisita at bilis ng page.",
        "Natatanggap ng Salapi team sa Telegram ang feedback at reports na ipinapadala mo, kasama ang @username mo, at ang mga error report ng app. Mananatili ang mga mensaheng naipadala na roon kahit i-delete mo ang account mo.",
      ] },
      { heading: "Pagtatago at pagbura ng data mo", paragraphs: [
        "Itinatago ng Salapi ang account data mo habang may account ka. Puwede mong i-delete ang account mo sa Profile, sa I-delete ang account, o sa salapi.app/delete-account, maliban kung nag-launch ka na ng cause (tingnan sa ibaba).",
        "Kapag na-delete ang account mo, mabubura ang sign-in, profile, photo, wallet record at ang encrypted key nito, mga naka-save na cause, draft, follow, invite code, feedback at ang resulta ng identity check mo kasama ang link nito. Pagkatapos, hihilingin ng Salapi sa Didit na burahin ang hawak nito mula sa mga check mo. Nananatiling nakatala ang @username mo sa Stellar network kaya hindi na ito makukuha ulit, at hindi na nagpapadala rito ang Salapi. Ibabalik muna sa Salapi ang natitirang Testnet USDC sa wallet mo. Itinatago ng Salapi, nang wala ang profile mo, ang record ng Testnet USDC na ipinadala nito sa wallet mo, ang network fee na binayaran nito para sa iyo, ang mga tip na ipinadala mo, ang mga record ng donation sa ilang cause, ang mga report na isinumite mo tungkol sa isang cause at ang mga error log ng app, na binubura pagkalipas ng 90 araw. Kasama ng record ng USDC na iyon, nagtatabi rin ito ng naka-code na fingerprint ng Google account mo, para isang beses lang maibigay sa bawat Google account ang welcome na 100 Testnet USDC; walang makakabasa ng pangalan o email mo mula rito. Nasa ilan sa mga record na ito ang wallet address o user ID mo. Nawawala ang mga kopya sa backup ng isang provider ayon sa sarili nitong iskedyul.",
        "Kung naglunsad ka ng cause, mag-email sa hallo@salapi.app at ide-delete ang account mo kapag naayos na ang mga payout at refund ng cause.",
      ] },
      { heading: "Sino ang nagpapatakbo ng Salapi at paano kami makontak", paragraphs: [
        "Pinapatakbo ang Salapi ng Salapi team. Para sa tanong o request tungkol sa privacy, gaya ng kopya o pagtatama ng data mo, mag-email sa hallo@salapi.app mula sa address na ginagamit mo sa pag-sign in.",
      ], notice: "Hindi pa pinapangalanan ng policy na ito ang isang rehistradong kumpanya, ang batas na sumasaklaw o ang takdang oras ng pagsagot. Ia-update ito bago humawak ang Salapi ng totoong pera." },
    ],
  },
  id: {
    title: "Privasi",
    draft: "Salapi berjalan di Stellar Testnet. Kebijakan ini menjelaskan aplikasi Testnet saat ini dan akan diperbarui sebelum Salapi mengelola uang sungguhan.",
    sections: [
      { heading: "Data akun dan wallet", paragraphs: [
        "Salapi memakai Supabase untuk masuk dan catatan akun. Tergantung cara masuk, data akunmu dapat mencakup alamat email, informasi profil, user ID, dan cookie sesi.",
        "Salapi mengelola wallet-mu. Catatan wallet menghubungkan alamat publiknya dengan user ID-mu dan menyimpan rahasia penandatanganan terenkripsi di server, jadi kamu tidak memegang kunci penandatanganan sendiri. Tidak ada dana sungguhan di dalamnya.",
        "Kalau kamu menggalang dana dan menariknya ke exchange, Salapi menyimpan exchange, alamat, dan memo yang kamu isi, supaya uangnya bisa dikirim ke sana. Salapi tidak menampilkannya ke donatur, tetapi pembayarannya sendiri, beserta alamat dan memonya, terbuka di Stellar.",
        "Jika Salapi mengirim 100 USDC Testnet satu kali ke wallet kamu, catatan yang hanya ada di server menghubungkan ID pengguna dan alamat wallet kamu ke transaksi itu, supaya USDC itu hanya dikirim sekali. Transaksinya sendiri publik di jaringan Stellar.",
        "Aplikasi memakai cookie untuk masuk, penyimpanan browser untuk preferensi dan sebagian draf, serta service worker untuk file aplikasi yang di-cache. Menghapusnya dapat menghilangkan preferensi dan draf serta membuatmu keluar.",
        "Jika kamu sudah masuk dan pernah berdonasi ke galang dana, Donasi menampilkan tab Untukmu paling depan. Setiap kali kamu membuka Donasi, server Salapi mengirim donasimu sendiri yang sudah terkonfirmasi dan penggalang dana yang kamu ikuti ke perangkatmu, lalu perangkatmu yang menyusun urutannya. Urutan itu tidak disimpan atau ditampilkan ke siapa pun. Ketuk Lagi ramai untuk kembali ke urutan umum; pilihanmu tersimpan di perangkat ini.",
      ] },
      { heading: "Apa yang menjadi publik", paragraphs: [
        "Transaksi Stellar, alamat wallet, username terdaftar, dan ketentuan galang dana dapat dilihat siapa saja. Tautan bukti dan hash dokumen yang dikirim ke galang dana bersifat publik. Jangan memasukkan informasi pribadi, keuangan, atau sensitif ke dokumen bukti publik.",
        "Foto profilmu (foto yang kamu pilih, atau foto Google-mu jika belum memilih) terlihat oleh orang lain di mana pun kamu muncul di Salapi: bukti transfer, Kirim, ruang Arisan, galang dana yang kamu selenggarakan, dan profil penyelenggaramu yang dapat dibuka siapa saja. Untuk menggantinya, ketuk fotomu di Profil: pilih foto lain, atau kembali ke foto Google (jika tidak punya foto Google, menghapus fotomu akan menampilkan inisialmu). Foto kustom disimpan secara privat dan Salapi menampilkan salinan yang sudah diperkecil; salinan yang sudah dimuat atau disimpan orang lain tidak dapat ditarik.",
        "Di galang dana yang berjalan di Cause v2 atau lebih baru (semua galang dana baru), donasimu menampilkan @username Salapi-mu secara default jika kamu punya. Kamu bisa mematikannya di halaman tinjauan donasi untuk berdonasi secara anonim, dan donasi di sana dari akun tanpa username tampil anonim. Galang dana Testnet sebelumnya punya pilihan tampilan donatur sendiri di halamannya. Donasi yang menampilkan @username juga menampilkan foto profilmu di feed donatur galang dana dan di strip live Beranda. Donasi anonim menyembunyikan nama, foto, wallet, dan tautan bukti di layar, tetapi transaksi Stellar-nya tetap publik dan bisa mengarah ke wallet dan @username-mu. Sumbangan langsung terdahulu ke dana bersama untuk bantuan bencana tidak punya pilihan anonim: yang tampil adalah @username dan fotomu, atau alamat wallet singkat jika kamu tidak punya username. Tip untuk penggalang tercantum di profil mereka dengan jumlah, @username, dan fotomu. Tip anonim, atau tip dari akun tanpa username, tercantum sebagai Anonim.",
        "Jika kamu mengikuti penggalang atau akun lain, Salapi mencatat bahwa akunmu mengikuti wallet mereka. Siapa pun yang kamu ikuti bisa melihatmu di daftar pengikutnya sendiri: @username-mu, fotomu, dan tanggalnya. Tanpa username, yang tampil hanya Pengguna Salapi dan tanggalnya. Ini termasuk semua orang yang sudah mengikuti mereka sebelum 24 Desember 2026. Orang lain tidak bisa melihat siapa mengikuti siapa: profil publik hanya menampilkan jumlahnya. Kamu bisa berhenti mengikuti kapan saja, dan setelah itu kamu hilang dari daftar mereka. Di galang dana yang berjalan di Cause v2 atau lebih baru, penilaianmu tampil publik di profil penggalang: bintangmu, galang dananya, dan tanggalnya. Jika kamu menambahkan komentar, komentar itu tampil publik bersama bintangmu di halaman galang dana dan profil penggalang. Penilaian dan komentarmu tampil dengan @username-mu, dan fotomu di profil penggalang, kecuali kamu berdonasi secara anonim ke galang dana itu (atau tidak punya username); kalau begitu, yang tampil adalah Anonim, tanpa nama atau foto. Komentar tidak bisa diubah, dan Salapi bisa menyembunyikan komentar yang melanggar aturan. Penilaiannya sendiri adalah transaksi Stellar yang publik.",
        "Menghapus akun tidak menghapus catatan yang sudah dipublikasikan di jaringan.",
        "Jika kamu berdonasi ke galang dana yang berjalan di Cause v2 atau lebih baru, kamu bisa menulis satu komentar untuk setiap donasimu yang sudah terkonfirmasi dan minimal 1 USDC, langsung setelah berdonasi atau nanti di halaman galang dana itu. Komentar tampil publik dengan @username dan fotomu, kecuali kamu berdonasi secara anonim ke galang dana itu (atau tidak punya username); kalau begitu, yang tampil adalah Anonim, tanpa nama atau foto. Komentar disimpan oleh Salapi, bukan di Stellar. Komentar tidak bisa diubah; kamu bisa menghapusnya, dan Salapi bisa menyembunyikan komentar yang melanggar aturan. Komentar yang dihapus atau disembunyikan tidak tampil lagi, tetapi Salapi tetap menyimpan teksnya sampai akunmu dihapus.",
      ] },
      { heading: "Penyedia layanan", paragraphs: [
        "Supabase menyimpan data masuk dan catatan akun. Vercel menjadi host aplikasi. Infrastruktur jaringan Stellar dan Stellar Expert menerima permintaan yang diperlukan untuk transaksi dan bukti transaksi. Google menerima proses masukmu saat kamu melanjutkan dengan Google. Resend mengirim email kabar galang dana hanya jika kamu berlangganan kabar dari sebuah galang dana.",
        "Didit menjalankan pemeriksaan identitas untuk orang yang memulai galang dana, dan baru menerima sesuatu saat kamu membuka pemeriksaannya. Foto kartu identitas dan selfie-mu, atau untuk organisasi dokumennya dan kartu identitas penanda tangannya, kamu berikan kepada Didit di halaman Didit sendiri, dengan pemberitahuan privasi dan ketentuan Didit yang tautannya ada di halaman Verifikasi identitasmu. Salapi mengirim kode rujukan, halaman Salapi tempat kamu kembali, dan bahasa yang dipakai ke Didit, bukan nama atau email-mu. Di catatannya sendiri Salapi hanya menyimpan hasil, tanggalnya, dan tautan pemeriksaannya, tidak pernah fotonya. Orang yang mengelola akun Didit milik Salapi bisa membuka sebuah pemeriksaan di sana, misalnya saat kamu meminta kami melihat ulang hasilnya.",
        "Google Analytics, Meta Pixel, dan X Pixel mengukur kunjungan dan tindakan seperti mendaftar, berdonasi (beserta nominalnya), dan mengirim, supaya tim bisa melihat tautan dan iklan mana yang membawa orang ke Salapi. Alat-alat ini memakai cookie sendiri dan menerima halaman yang kamu buka, tautan yang membawamu, serta detail browser dan perangkatmu, tetapi tidak pernah menerima kunci wallet atau alamat email-mu. Personalisasi iklan dimatikan untuk Google Analytics. X menerima alamat lengkap setiap halaman, yang bisa memuat username atau ID transaksi. Vercel juga mengukur kunjungan dan kecepatan halaman.",
        "Masukan dan laporan yang kamu kirim, beserta @username-mu, dan laporan error aplikasi sampai ke tim Salapi lewat Telegram. Pesan yang sudah terkirim ke sana tetap ada setelah akunmu dihapus.",
      ] },
      { heading: "Penyimpanan dan penghapusan data", paragraphs: [
        "Salapi menyimpan data akunmu selama akunmu masih ada. Kamu bisa menghapus akun di Profil, lewat Hapus akun, atau di salapi.app/delete-account, kecuali kamu pernah meluncurkan galang dana (lihat di bawah).",
        "Menghapus akun akan menghapus akses masuk, profil, foto, catatan wallet beserta kunci terenkripsinya, galang dana yang kamu simpan, draf, organizer yang kamu ikuti, kode undangan, masukanmu, serta hasil pemeriksaan identitasmu beserta tautannya. Setelah itu Salapi meminta Didit menghapus yang disimpannya dari pemeriksaanmu. @username-mu tetap tercatat di jaringan Stellar sehingga tidak bisa diklaim lagi, dan Salapi tidak lagi mengirim ke sana. Sisa USDC Testnet di wallet-mu dikembalikan ke Salapi lebih dulu. Tanpa profilmu, Salapi tetap menyimpan catatan USDC Testnet yang dikirim ke wallet-mu, biaya jaringan yang dibayarkan untukmu, tip yang kamu kirim, catatan donasi di sebagian galang dana, laporan yang kamu kirim tentang sebuah galang dana, dan log error aplikasi, yang dihapus setelah 90 hari. Bersama catatan USDC itu, Salapi juga menyimpan kode satu arah yang dibuat dari akun Google-mu, hanya supaya 100 USDC Testnet selamat datang diberikan sekali per akun Google; nama dan email-mu tidak bisa dibaca darinya. Sebagian catatan ini menyimpan alamat wallet atau ID pengguna-mu. Salinan di cadangan penyedia layanan kedaluwarsa sesuai jadwal penyedia itu.",
        "Kalau kamu pernah meluncurkan galang dana, kirim email ke hallo@salapi.app dan akunmu dihapus setelah pencairan dan refund galang dana itu beres.",
      ] },
      { heading: "Siapa yang menjalankan Salapi dan cara menghubungi kami", paragraphs: [
        "Salapi dijalankan oleh Tim Salapi. Untuk pertanyaan atau permintaan soal privasi, misalnya salinan atau koreksi datamu, kirim email ke hallo@salapi.app dari alamat yang kamu pakai untuk masuk.",
      ], notice: "Kebijakan ini belum menyebut perusahaan terdaftar, hukum yang berlaku, atau batas waktu tanggapan. Kebijakan ini akan diperbarui sebelum Salapi mengelola uang sungguhan." },
    ],
  },
  vi: {
    title: "Quyền riêng tư",
    draft: "Salapi chạy trên Stellar Testnet. Chính sách này mô tả ứng dụng Testnet hiện tại và sẽ được cập nhật trước khi Salapi xử lý tiền thật.",
    sections: [
      { heading: "Dữ liệu tài khoản và ví", paragraphs: [
        "Salapi dùng Supabase để đăng nhập và lưu hồ sơ tài khoản. Tùy cách đăng nhập, dữ liệu tài khoản có thể gồm địa chỉ email, thông tin hồ sơ, user ID và cookie phiên.",
        "Salapi quản lý ví của bạn. Hồ sơ ví liên kết địa chỉ công khai với user ID của bạn và lưu một khóa ký đã mã hóa trên máy chủ, nên bạn không tự giữ khóa ký. Ví không chứa tiền thật.",
        "Nếu bạn gây quỹ và rút tiền về sàn giao dịch, Salapi lưu tên sàn, địa chỉ và memo bạn đã nhập để gửi tiền đến đó. Salapi không hiển thị chúng cho người quyên góp, nhưng chính khoản thanh toán, cùng địa chỉ và memo, được công khai trên Stellar.",
        "Nếu Salapi gửi 100 USDC Testnet một lần vào ví của bạn, một bản ghi chỉ lưu trên máy chủ liên kết ID người dùng và địa chỉ ví của bạn với giao dịch đó, để nó chỉ được gửi một lần. Bản thân giao dịch được công khai trên mạng Stellar.",
        "Ứng dụng dùng cookie để đăng nhập, bộ nhớ trình duyệt cho tùy chọn và một số bản nháp, và service worker cho các tệp ứng dụng được lưu đệm. Nếu xóa, bạn có thể mất tùy chọn, bản nháp và bị đăng xuất.",
        "Khi bạn đã đăng nhập và từng ủng hộ một mục gây quỹ, mục Quyên góp hiển thị thẻ Dành cho bạn đầu tiên. Mỗi lần bạn mở Quyên góp, máy chủ Salapi gửi các khoản ủng hộ đã xác nhận của chính bạn và những người tổ chức bạn theo dõi đến thiết bị của bạn, và thiết bị tự sắp xếp thứ tự. Thứ tự này không được lưu hay hiển thị cho ai khác. Chạm Đang thịnh hành để quay lại thứ tự chung; lựa chọn của bạn được giữ trên thiết bị này.",
      ] },
      { heading: "Những gì được công khai", paragraphs: [
        "Giao dịch Stellar, địa chỉ ví, tên người dùng đã đăng ký và điều khoản của mục đích gây quỹ có thể được bất kỳ ai xem. Liên kết bằng chứng và mã băm tài liệu gửi cho mục đích gây quỹ là công khai. Đừng đưa thông tin riêng tư, tài chính hoặc nhạy cảm vào tài liệu bằng chứng công khai.",
        "Ảnh hồ sơ của bạn (ảnh bạn chọn, nếu chưa có thì là ảnh Google) hiển thị cho người khác ở mọi nơi bạn xuất hiện trên Salapi: biên lai chuyển tiền, Gửi, phòng Arisan, các mục gây quỹ bạn tổ chức và hồ sơ người tổ chức của bạn mà ai cũng mở được. Để đổi ảnh, chạm vào ảnh của bạn ở mục Hồ sơ: chọn ảnh khác, hoặc quay lại ảnh Google (nếu không có ảnh Google, xóa ảnh của bạn sẽ hiện chữ viết tắt tên bạn). Ảnh tùy chỉnh được lưu riêng tư và Salapi hiển thị một bản thu nhỏ; không thể thu hồi các bản người khác đã tải hoặc đã lưu.",
        "Với các mục đích gây quỹ chạy trên Cause v2 trở lên (mọi mục đích mới), khoản quyên góp sẽ hiện @username Salapi của bạn theo mặc định nếu bạn có. Bạn có thể tắt ở bước xem lại khoản quyên góp để quyên góp ẩn danh, và khoản quyên góp ở đó từ tài khoản chưa có tên người dùng sẽ ẩn danh. Các mục đích gây quỹ Testnet trước đây giữ lựa chọn hiển thị người quyên góp riêng trên trang của chúng. Khoản quyên góp hiện @username cũng hiện ảnh hồ sơ của bạn trong danh sách người quyên góp và trên dải trực tiếp ở Trang chủ. Khoản quyên góp ẩn danh sẽ ẩn tên, ảnh, ví và liên kết biên lai trên màn hình, nhưng giao dịch Stellar vẫn công khai và có thể dẫn đến ví và @username của bạn. Khoản ủng hộ trực tiếp trước đây vào quỹ chung cứu trợ thiên tai không có lựa chọn ẩn danh: nó hiện @username và ảnh của bạn, hoặc địa chỉ ví rút gọn nếu bạn chưa có tên người dùng. Khoản tip cho người tổ chức được liệt kê trên hồ sơ của họ cùng số tiền, @username và ảnh của bạn. Khoản tip ẩn danh, hoặc từ tài khoản chưa có tên người dùng, được liệt kê là Ẩn danh.",
        "Nếu bạn theo dõi một người tổ chức hoặc tài khoản khác, Salapi lưu việc tài khoản của bạn theo dõi ví của họ. Người mà bạn theo dõi có thể thấy bạn trong danh sách người theo dõi của riêng họ: @username, ảnh của bạn và ngày theo dõi. Nếu chưa có tên người dùng, bạn chỉ hiện là Người dùng Salapi kèm ngày. Điều này bao gồm cả những người đã theo dõi họ từ trước ngày 24 tháng 12 năm 2026. Không ai khác thấy được ai theo dõi ai: hồ sơ công khai chỉ hiện số lượng. Bạn có thể bỏ theo dõi bất cứ lúc nào, và khi đó bạn sẽ không còn trong danh sách của họ. Với các mục đích gây quỹ chạy trên Cause v2 trở lên, đánh giá của bạn công khai trên hồ sơ người tổ chức: số sao, mục đích và ngày đánh giá. Nếu bạn thêm bình luận, bình luận sẽ công khai cùng số sao của bạn trên trang mục đích và hồ sơ người tổ chức. Đánh giá và bình luận hiện kèm @username của bạn, và ảnh của bạn trên hồ sơ người tổ chức, trừ khi bạn đã quyên góp ẩn danh cho mục đích đó (hoặc chưa có tên người dùng); khi đó sẽ hiện là Ẩn danh, không có tên hay ảnh. Bình luận không thể sửa, và Salapi có thể ẩn bình luận vi phạm quy định. Bản thân đánh giá là một giao dịch Stellar công khai.",
        "Xóa tài khoản không xóa các hồ sơ đã công bố trên mạng.",
        "Nếu bạn đã quyên góp cho một mục đích gây quỹ chạy trên Cause v2 trở lên, bạn có thể đăng một bình luận cho mỗi khoản quyên góp đã xác nhận từ 1 USDC trở lên, ngay sau khi quyên góp hoặc sau đó trên trang của mục đích đó. Bình luận hiển thị công khai kèm @username và ảnh của bạn, trừ khi bạn đã quyên góp ẩn danh cho mục đích đó (hoặc chưa có tên người dùng); khi đó sẽ hiện là Ẩn danh, không có tên hay ảnh. Bình luận do Salapi lưu, không nằm trên Stellar. Bình luận không thể sửa; bạn có thể xóa, và Salapi có thể ẩn bình luận vi phạm quy định. Bình luận đã xóa hoặc bị ẩn sẽ không còn hiển thị, nhưng Salapi vẫn giữ nội dung cho đến khi tài khoản của bạn bị xóa.",
      ] },
      { heading: "Nhà cung cấp dịch vụ", paragraphs: [
        "Supabase lưu thông tin đăng nhập và hồ sơ tài khoản. Vercel lưu trữ ứng dụng. Hạ tầng mạng Stellar và Stellar Expert nhận các yêu cầu cần thiết cho giao dịch và biên lai. Google nhận thông tin đăng nhập khi bạn tiếp tục bằng Google. Resend chỉ gửi email cập nhật của mục đích gây quỹ nếu bạn đăng ký nhận cập nhật.",
        "Didit thực hiện việc kiểm tra danh tính cho người bắt đầu một mục đích gây quỹ, và chỉ nhận dữ liệu khi bạn mở lần kiểm tra. Bạn đưa ảnh giấy tờ và ảnh selfie, hoặc với tổ chức là giấy tờ của tổ chức và giấy tờ của người ký, cho Didit trên trang riêng của Didit, theo thông báo quyền riêng tư và điều khoản của Didit, có đường dẫn ở trang Xác minh danh tính. Salapi gửi cho Didit một mã tham chiếu, trang Salapi mà bạn sẽ quay lại và ngôn ngữ sử dụng, không gửi tên hay email của bạn. Trong hồ sơ của mình, Salapi chỉ giữ kết quả, ngày tháng và đường dẫn đến lần kiểm tra, không bao giờ giữ ảnh. Những người quản lý tài khoản Didit của Salapi có thể mở một lần kiểm tra ở đó, ví dụ khi bạn nhờ chúng tôi xem lại kết quả.",
        "Google Analytics, Meta Pixel và X Pixel đo lượt truy cập và các hành động như đăng ký, quyên góp (kèm số tiền) và gửi tiền, để đội ngũ biết liên kết và quảng cáo nào đưa mọi người đến Salapi. Các công cụ này dùng cookie riêng và nhận các trang bạn mở, liên kết đã đưa bạn đến và thông tin trình duyệt, thiết bị của bạn, nhưng không bao giờ nhận khóa ví hay địa chỉ email của bạn. Cá nhân hóa quảng cáo được tắt cho Google Analytics. X nhận địa chỉ đầy đủ của mỗi trang, có thể chứa tên người dùng hoặc mã giao dịch. Vercel cũng đo lượt truy cập và tốc độ trang.",
        "Góp ý và báo cáo bạn gửi, kèm @username của bạn, cùng báo cáo lỗi của ứng dụng được chuyển đến đội ngũ Salapi qua Telegram. Tin nhắn đã gửi đến đó vẫn còn sau khi bạn xóa tài khoản.",
      ] },
      { heading: "Lưu giữ và xóa dữ liệu của bạn", paragraphs: [
        "Salapi lưu dữ liệu tài khoản của bạn trong thời gian tài khoản còn tồn tại. Bạn có thể xóa tài khoản ở mục Hồ sơ, phần Xóa tài khoản, hoặc tại salapi.app/delete-account, trừ khi bạn đã phát động một mục đích gây quỹ (xem bên dưới).",
        "Khi xóa tài khoản, thông tin đăng nhập, hồ sơ, ảnh, hồ sơ ví cùng khóa đã mã hóa, các mục đích gây quỹ đã lưu, bản nháp, lượt theo dõi, mã mời, góp ý và kết quả kiểm tra danh tính cùng đường dẫn của bạn sẽ bị xóa. Sau đó Salapi yêu cầu Didit xóa những gì họ giữ từ các lần kiểm tra của bạn. @username của bạn vẫn được ghi trên mạng Stellar nên không thể đăng ký lại, và Salapi không gửi tiền đến đó nữa. Số USDC Testnet còn trong ví được trả về Salapi trước. Salapi vẫn giữ, không kèm hồ sơ của bạn, bản ghi USDC Testnet đã gửi vào ví bạn, phí mạng đã trả thay bạn, các khoản tip bạn đã gửi, hồ sơ quyên góp ở một số mục đích, các báo cáo bạn đã gửi về một mục đích gây quỹ và nhật ký lỗi của ứng dụng, được xóa sau 90 ngày. Cùng với bản ghi USDC đó, Salapi cũng giữ một dấu mã hóa của tài khoản Google của bạn, chỉ để tặng 100 USDC Testnet chào mừng một lần cho mỗi tài khoản Google; không ai đọc được tên hay email của bạn từ đó. Một số bản ghi này giữ địa chỉ ví hoặc ID người dùng của bạn. Bản sao trong bản sao lưu của nhà cung cấp hết hạn theo lịch của nhà cung cấp đó.",
        "Nếu bạn đã phát động một mục đích gây quỹ, hãy gửi email đến hallo@salapi.app và tài khoản sẽ được xóa khi các khoản chi trả và hoàn tiền của mục đích đó đã xong.",
      ] },
      { heading: "Ai vận hành Salapi và cách liên hệ", paragraphs: [
        "Salapi do đội ngũ Salapi vận hành. Nếu có câu hỏi hoặc yêu cầu về quyền riêng tư, chẳng hạn bản sao hoặc chỉnh sửa dữ liệu của bạn, hãy gửi email đến hallo@salapi.app từ địa chỉ bạn dùng để đăng nhập.",
      ], notice: "Chính sách này chưa nêu tên công ty đã đăng ký, luật áp dụng hay thời hạn phản hồi. Chính sách sẽ được cập nhật trước khi Salapi xử lý tiền thật." },
    ],
  },
};

/** `causeV5`: this viewer sees Cause v5 (causeV5ShownTo). Terms then has its section first, and the older causes' rules open by
 *  saying which causes they are for, in place of their first sentence ("New causes run on…"). */
export function legalPage(locale: Locale, doc: LegalDoc, causeV5 = false): LegalPage {
  const pages = doc === "terms" ? TERMS : PRIVACY, page = pages[locale] ?? pages.en;
  if (!causeV5 || doc !== "terms") return page;
  const rules = causeV5Rules(locale), [intro, causes, ...rest] = page.sections, [first, ...others] = causes.paragraphs;
  const older = `${rules.olderTerms}${first.slice(first.indexOf(". ") + 1)}`;
  return { ...page, sections: [intro, rules.terms, { ...causes, paragraphs: [older, ...others] }, ...rest] };
}
