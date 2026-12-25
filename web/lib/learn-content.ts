import type { Locale } from "./i18n/config";
export type LearnTopicId = "fund" | "circle" | "grow";
export const LEARN_TOPICS: LearnTopicId[] = ["fund", "circle", "grow"];
export type LearnCard = { id: LearnTopicId; pose: "wave" | "point" | "cheer" | "think"; kicker: string; title: string; blurb: string; mins: number };
type Case = { flag: string; country: string; story: string; source: string; url?: string };
type BaseTopic = { eyebrow: string; title: string; lede: string; p1: string; p2: string; p3: string; promise: string };
export type LearnLang = {
  nav: { home: string; vaults: string; learn: string; activity: string; you: string };
  indexEyebrow: string; indexTitle: string; indexSub: string; readTime: string; cards: LearnCard[];
  fund: BaseTopic & { cases: Case[]; stats: { k: string; v: string }[] };
  circle: BaseTopic & { cases: Case[]; glossary: { lang: string; word: string }[] };
  grow: BaseTopic & { apy: { label: string; value: string }; stack: { t: string; s: string }[] };
};
type Step = { icon: string; t: string; s: string };
type XTopic = { steps: Step[]; cta: { label: string; sub: string; icon: string } };
export type LearnXLang = { howHeading: string; fund: XTopic; circle: XTopic; grow: XTopic };
type Copy = { intro: [string,string,string,string]; titles: [string,string,string]; fund: [string,string,string,string,string]; circle: [string,string,string,string,string]; grow: [string,string,string,string,string]; soon: string; how: string; actions: [string,string,string];
  /** fund[1]'s asset sentence as written, and its words for a viewer whose money is USDC (no XLM, owner decision 7 Dec 2026). */
  usdcAsset: [string, string] };
const COPY: Record<Locale, Copy> = {
  en: {
    intro: ["Learn","Clear rules. Confident steps.","Three short guides to the current Testnet experience."," min read"],
    titles: ["Give with clarity.","Save together, with clear rules.","A goal of your own."],
    fund: ["Choose a cause and read its terms before giving.",
      "New causes run on Salapi's current cause contract. It holds each cause's donations in escrow, counted apart from every other cause, and locks the recipient, organizer fee of 0–5% and deadlines at launch. Every gift also includes Salapi's fee of 2%, and half of that goes to Salapi's disaster aid fund. The current network uses valueless Stellar Testnet XLM.",
      "Proof opens when the goal is reached or the deadline passes. Three different donors rate it, and the third rating approves it. Approved stages are paid out in order to the recipient set at launch. Ratings do not prove real-world delivery.",
      "The shared disaster relief fund uses different rules: two of three guardians approve a proposal, followed by a 20-ledger wait and a rolling 24-hour cap rechecked at execution. Keys are currently managed Testnet wallets.",
      "If proof is not posted or approved in time, donors claim back their share of any unpaid stage, fees included; paid stages are final. Refunds are not automatic and exclude network fees. Older causes settle under the rules they started with."],
    circle: ["A familiar saving tradition, with the rules visible.",
      "Upfront rooms: when a member joins, their full-cycle obligation (member count × share) is transferred into contract escrow. Review the total first. Start is available only after every seat is filled and everyone has funded.",
      "Installment rooms: joining transfers no contribution. Each later payment moves into contract escrow only when the member confirms it; members can pay in voluntary parts until the same full-cycle amount is funded by the deadline. No automatic debit is set up.",
      "Scheduled rooms also join without a deposit and use confirmed partial deposits, with draw dates and intervals agreed in advance. The host can Start only when every seat is filled and every member has funded the full cycle. The contract then holds the pool and pays one winner after each finalized round.",
      "These are separate room modes. Start is blocked until the full roster and funding are ready; the contract controls each draw. Testnet XLM has no monetary value. Check the room type and deadlines before joining."],
    grow: ["Available as an experimental Testnet feature. No real-money savings.",
      "The contract holds valueless Testnet XLM in one vault per wallet. Withdrawal follows its on-chain target or unlock condition; displayed fiat amounts are illustrative.",
      "Additional goal cards are local planning envelopes of one vault. They are not separate contracts or locks. The contract target still controls release.",
      "Yield, USDC conversion, bank withdrawals and independent audit are not integrated. Launch details and availability must be confirmed before using real funds.",
      "The redesigned app offers experimental Smart Savings to signed-in Testnet wallet owners. Read the public documentation for contract details and current limits."],
    soon: "Experimental Testnet", how: "Current rules", actions: ["View public transparency","Explore Arisan Rooms","See Smart Savings"],
    usdcAsset: ["The current network uses valueless Stellar Testnet XLM.", "The current network uses valueless Circle-issued Testnet USDC on Stellar."],
  },
  id: {
    intro: ["Pelajari","Aturan jelas. Langkah lebih yakin.","Tiga panduan singkat untuk Testnet saat ini."," menit baca"],
    titles: ["Donasi dengan jelas.","Menabung bersama, aturan jelas.","Tujuan tabunganmu sendiri."],
    fund: ["Pilih tujuan dan baca syarat sebelum menyumbang.",
      "Galang dana baru berjalan di kontrak galang dana Salapi saat ini. Kontrak itu menahan donasi tiap galang dana di escrow, dihitung terpisah dari galang dana lain, dan mengunci penerima, bagian penggalang dana 0–5%, serta tenggat saat diluncurkan. Setiap donasi juga sudah termasuk biaya Salapi 2%, dan separuhnya masuk ke dana bantuan bencana Salapi. Jaringan saat ini memakai XLM Stellar Testnet tanpa nilai uang.",
      "Bukti dibuka setelah target tercapai atau tenggat lewat. Tiga donatur berbeda memberi nilai, dan nilai ketiga menyetujuinya. Tahap yang disetujui dicairkan berurutan ke penerima yang ditetapkan saat peluncuran. Nilai tidak membuktikan bantuan nyata sudah sampai.",
      "Dana bersama untuk bantuan bencana memiliki aturan berbeda: dua dari tiga guardian menyetujui proposal, dilanjutkan waktu tunggu 20 ledger dan batas 24 jam yang diperiksa ulang saat eksekusi. Key Testnet dikelola layanan.",
      "Jika bukti tidak diunggah atau disetujui tepat waktu, donatur mengklaim kembali bagiannya dari tahap yang belum dicairkan, termasuk biaya; tahap yang sudah dicairkan bersifat final. Refund tidak otomatis dan tidak mencakup biaya jaringan. Galang dana lama diselesaikan menurut aturan awalnya."],
    circle: ["Tradisi menabung bersama dengan aturan yang terlihat.",
      "Mode setoran penuh: saat anggota bergabung, seluruh kewajiban siklusnya (jumlah anggota × bagian) langsung ditransfer ke escrow kontrak. Tinjau totalnya dulu. Room baru bisa dimulai setelah semua kursi terisi dan semua anggota sudah menyetor.",
      "Mode cicilan: saat bergabung belum ada kontribusi yang ditransfer. Setiap pembayaran berikutnya masuk ke escrow kontrak hanya setelah dikonfirmasi anggota; setoran sukarela dapat dicicil sampai kewajiban satu siklus terpenuhi sebelum tenggat. Tidak ada debit otomatis.",
      "Mode terjadwal juga bergabung tanpa setoran dan memakai setoran sebagian yang dikonfirmasi, dengan tanggal serta jarak kocokan yang disepakati lebih dulu. Host hanya bisa memulai setelah kursi penuh dan semua anggota melunasi kewajiban siklus. Setelah itu kontrak menahan pool dan membayar satu pemenang di tiap ronde yang difinalisasi.",
      "Ketiganya adalah mode room terpisah. Mulai terkunci sampai roster dan pendanaan lengkap; kontrak mengatur setiap kocokan. XLM Testnet tidak bernilai uang. Periksa jenis room dan tenggat sebelum bergabung."],
    grow: ["Tersedia sebagai fitur Testnet eksperimental. Tidak ada tabungan dengan uang nyata.",
      "Kontrak menyimpan XLM Testnet tanpa nilai uang dalam satu vault per wallet. Penarikan mengikuti target atau kondisi unlock on-chain; nilai fiat yang ditampilkan hanya ilustrasi.",
      "Kartu tujuan tambahan adalah envelope perencanaan lokal dari satu vault. Kartu itu bukan kontrak atau kunci terpisah. Target kontrak tetap menentukan pencairan.",
      "Yield, konversi USDC, penarikan bank dan audit independen belum terintegrasi. Pastikan detail peluncuran dan ketersediaan sebelum memakai dana nyata.",
      "Aplikasi Salapi menyediakan Smart Savings eksperimental untuk pemilik wallet Testnet yang sudah masuk. Baca dokumentasi publik untuk detail kontrak dan batasannya."],
    soon: "Testnet eksperimental", how: "Aturan saat ini", actions: ["Lihat transparansi publik","Jelajahi Arisan Rooms","Lihat Smart Savings"],
    usdcAsset: ["Jaringan saat ini memakai XLM Stellar Testnet tanpa nilai uang.", "Jaringan saat ini memakai USDC Testnet dari Circle di Stellar, tanpa nilai uang."],
  },
  tl: {
    intro: ["Alamin","Malinaw na patakaran. Tiyak na hakbang.","Tatlong gabay sa kasalukuyang Testnet."," min basa"],
    titles: ["Magbigay nang malinaw.","Sama-samang ipon, malinaw na patakaran.","Layunin para sa iyong ipon."],
    fund: ["Basahin ang kondisyon bago magbigay.",
      "Tumatakbo sa kasalukuyang cause contract ng Salapi ang mga bagong cause. Hawak nito sa escrow ang donations ng bawat cause, hiwalay ang bilang sa ibang cause, at naka-lock sa paglunsad ang recipient, organizer fee na 0–5% at mga deadline. Kasama rin sa bawat bigay ang 2% na fee ng Salapi, at kalahati nito ang napupunta sa pondo ng Salapi para sa tulong sa sakuna. Walang tunay na halaga ang Testnet XLM.",
      "Bubukas ang proof kapag naabot ang goal o lumipas ang deadline. Ire-rate ito ng tatlong magkakaibang donor, at ang ikatlong rating ang mag-aapruba. Ibinabayad nang sunud-sunod sa recipient na itinakda sa paglunsad ang mga naaprubahang stage. Hindi katibayan ng aktuwal na delivery ang rating.",
      "Iba ang shared na pondo para sa mga sakuna: dalawa sa tatlong guardian ang mag-aapruba ng proposal, may 20-ledger wait at rolling 24-hour cap na sinusuri sa execution. Managed Testnet keys ang ginagamit.",
      "Kung hindi na-post o naaprubahan ang proof sa tamang oras, babawiin ng mga donor ang bahagi nila sa stage na hindi pa nababayaran, kasama ang fees; pinal na ang mga nabayarang stage. Hindi automatic at hindi kasama ang network fee. Sumusunod sa orihinal na patakaran ang mas lumang cause."],
    circle: ["Pamilyar na tradisyon na may nakikitang patakaran.",
      "Upfront na room: kapag sumali ang miyembro, inililipat agad sa contract escrow ang buong obligasyon para sa cycle (dami ng miyembro × share). Suriin muna ang kabuuan. Makakapag-Start lang kapag puno ang roster at bayad na ang lahat.",
      "Installment na room: walang contribution na inililipat sa pagsali. Mapupunta lang sa contract escrow ang bawat kasunod na hulog kapag kinumpirma ito ng miyembro; puwedeng hulugan hanggang mabuo ang buong cycle bago ang deadline. Walang automatic debit.",
      "Scheduled na room: walang deposit sa pagsali at gumagamit din ng mga hulog na kinukumpirma ng miyembro; pinagkakasunduan muna ang mga petsa at pagitan ng bunutan. Makakapag-Start lang ang host kapag puno ang roster at fully funded ang bawat cycle. Pagkatapos, hahawakan ng contract ang pool at babayaran ang isang winner sa bawat finalized na round.",
      "Magkakaibang room mode ang mga ito. Naka-lock ang Start hangga't hindi kumpleto ang roster at pondo; ang contract ang nagpapatakbo sa bawat bunutan. Walang halagang pera ang Testnet XLM. Suriin ang mode at deadline bago sumali."],
    grow: ["Available bilang experimental Testnet feature. Walang real-money savings.",
      "Valueless Testnet XLM ang nasa iisang vault bawat wallet. Target o unlock condition sa kontrata ang batayan ng withdrawal; halimbawa lang ang fiat values.",
      "Local envelopes lang ang dagdag na goals. Hindi hiwalay na kontrata o lock. Contract target pa rin ang basehan ng release.",
      "Wala pang yield, USDC conversion, bank withdrawal o independent audit. Kumpirmahin ang availability bago gumamit ng tunay na pondo.",
      "May experimental Smart Savings ang Salapi para sa naka-sign-in na may-ari ng Testnet wallet. Basahin ang public documentation para sa detalye at limitasyon."],
    soon: "Experimental Testnet", how: "Kasalukuyang patakaran", actions: ["Tingnan ang transparency","Tingnan ang Arisan Rooms","Tingnan ang Smart Savings"],
    usdcAsset: ["Walang tunay na halaga ang Testnet XLM.", "Walang tunay na halaga ang Circle-issued na Testnet USDC sa Stellar."],
  },
  vi: {
    intro: ["Tìm hiểu","Quy tắc rõ ràng. Bước đi tự tin.","Ba hướng dẫn về Testnet hiện tại."," phút đọc"],
    titles: ["Quyên góp minh bạch.","Tiết kiệm chung với quy tắc rõ ràng.","Mục tiêu tiết kiệm của bạn."],
    fund: ["Đọc điều kiện trước khi đóng góp.",
      "Các mục đích gây quỹ mới chạy trên hợp đồng gây quỹ hiện tại của Salapi. Hợp đồng giữ tiền quyên góp của từng mục đích trong escrow, tính riêng với các mục đích khác, và khóa người nhận, phí người tổ chức 0–5% và thời hạn khi ra mắt. Mỗi khoản quyên góp cũng gồm phí Salapi 2%, và một nửa trong đó vào quỹ cứu trợ thiên tai của Salapi. XLM Testnet không có giá trị tiền thật.",
      "Bằng chứng mở khi đạt mục tiêu hoặc hết hạn. Ba nhà tài trợ khác nhau đánh giá, và lượt đánh giá thứ ba sẽ duyệt. Các giai đoạn được duyệt được chi trả lần lượt cho người nhận đã đặt khi ra mắt. Đánh giá không chứng minh hỗ trợ thực tế đã đến nơi.",
      "Quỹ chung cứu trợ thiên tai có quy tắc khác: hai trong ba guardian duyệt đề xuất, chờ 20 ledger và hạn mức 24 giờ kiểm tra lại khi thực thi. Khóa Testnet do dịch vụ quản lý.",
      "Nếu bằng chứng không được đăng hoặc duyệt đúng hạn, nhà tài trợ nhận lại phần của mình ở giai đoạn chưa chi trả, kể cả phí; giai đoạn đã chi trả là cuối cùng. Không tự động và không hoàn network fee. Các mục đích gây quỹ cũ được tất toán theo quy tắc ban đầu."],
    circle: ["Truyền thống tiết kiệm với quy tắc minh bạch.",
      "Room trả trước: khi tham gia, thành viên chuyển toàn bộ nghĩa vụ cả chu kỳ (số thành viên × phần góp) vào escrow của hợp đồng. Hãy kiểm tra tổng trước. Chỉ được Start khi đủ chỗ và mọi người đã góp đủ.",
      "Room trả góp: khi tham gia chưa chuyển khoản góp nào. Mỗi lần nạp sau đó chỉ vào escrow khi thành viên xác nhận; có thể nạp từng phần cho đến khi đủ nghĩa vụ cả chu kỳ trước hạn. Không tự động trừ tiền.",
      "Room theo lịch cũng tham gia không cần deposit và dùng các khoản nạp từng phần có xác nhận; ngày và khoảng cách giữa các lượt được thống nhất trước. Host chỉ Start khi đủ chỗ và mọi thành viên đã góp đủ cả chu kỳ. Sau đó hợp đồng giữ pool và trả một người thắng sau mỗi vòng được chốt.",
      "Đây là các loại room riêng. Start bị khóa đến khi đủ thành viên và đủ tiền; hợp đồng điều khiển từng lượt quay. XLM Testnet không có giá trị tiền tệ. Hãy kiểm tra loại room và hạn góp trước khi tham gia."],
    grow: ["Đang có dưới dạng tính năng Testnet thử nghiệm. Không dùng tiền thật.",
      "Hợp đồng giữ XLM Testnet không có giá trị trong một vault mỗi ví. Target hoặc unlock on-chain quyết định rút tiền; số tiền fiat chỉ để minh họa.",
      "Goal bổ sung là envelope cục bộ. Không phải hợp đồng hay lock độc lập. Contract target vẫn quyết định release.",
      "Yield, USDC conversion, rút ngân hàng và kiểm toán độc lập chưa tích hợp. Xác nhận availability trước khi dùng tiền thật.",
      "Salapi cung cấp Smart Savings thử nghiệm cho chủ ví Testnet đã đăng nhập. Xem tài liệu công khai để biết chi tiết và giới hạn."],
    soon: "Testnet thử nghiệm", how: "Quy tắc hiện tại", actions: ["Xem minh bạch","Khám phá Arisan Rooms","Xem Smart Savings"],
    usdcAsset: ["XLM Testnet không có giá trị tiền thật.", "USDC Testnet do Circle phát hành trên Stellar không có giá trị tiền thật."],
  },
};
function base(title: string, eyebrow: string, p: string[]): BaseTopic { return { title, eyebrow, lede: p[0], p1: p[1], p2: p[2], p3: p[3], promise: p[4] }; }
function build(c: Copy): LearnLang {
  return { nav: { home: "Home", vaults: "Vaults", learn: c.intro[0], activity: "Activity", you: "Profile" }, indexEyebrow: c.intro[0], indexTitle: c.intro[1], indexSub: c.intro[2], readTime: c.intro[3],
    cards: LEARN_TOPICS.map((id,i) => ({ id, pose: i === 0 ? "point" : i === 1 ? "wave" : "think", kicker: ["DONATIONS","ARISAN / PALUWAGAN","SMART SAVINGS"][i], title: c.titles[i], blurb: [c.fund[0],c.circle[0],c.grow[0]][i], mins: 2 })),
    fund: { ...base(c.titles[0],"TESTNET · DONATIONS",c.fund), cases: [], stats: [{ k: "Donor ratings",v:"3" }, { k: "Disaster wait",v:"20 ledgers" }, { k:"Network",v:"Testnet" }] },
    circle: { ...base(c.titles[1],"TESTNET · ARISAN / PALUWAGAN",c.circle), cases: [], glossary: [{ lang:"EN",word:"Saving circle" },{ lang:"TL",word:"Paluwagan" },{ lang:"ID",word:"Arisan" },{ lang:"VI",word:"Chơi hụi" }] },
    grow: { ...base(c.titles[2],"SMART SAVINGS · " + c.soon.toUpperCase(),c.grow), apy:{label:"Availability",value:c.soon}, stack:[{t:"One Testnet vault",s:c.grow[1]},{t:"Local goal envelopes",s:c.grow[2]},{t:"Current limits",s:c.grow[3]}] },
  };
}
function extra(c: Copy): LearnXLang {
  const steps = (p:string[],icons:string[]) => [1,2,3].map((i) => ({icon:icons[i-1],t:String(i).padStart(2,"0"),s:p[i]}));
  return { howHeading:c.how, fund:{steps:steps(c.fund,["hand","jar","ledger"]),cta:{label:c.actions[0],sub:"Stellar Testnet",icon:"jar"}},circle:{steps:steps(c.circle,["handshake","calendar","padlock"]),cta:{label:c.actions[1],sub:"Stellar Testnet",icon:"handshake"}},grow:{steps:steps(c.grow,["vault","sprout","flag"]),cta:{label:c.actions[2],sub:c.soon,icon:"sprout"}} };
}
export const LEARN: Record<Locale,LearnLang> = { en:build(COPY.en),tl:build(COPY.tl),id:build(COPY.id),vi:build(COPY.vi) };
export const LEARN_X: Record<Locale,LearnXLang> = { en:extra(COPY.en),tl:extra(COPY.tl),id:extra(COPY.id),vi:extra(COPY.vi) };
// A viewer whose money is USDC (useXlmDollarsOnly) reads the donations guide with USDC as the asset; the Arisan and
// Smart Savings guides stay XLM, because those contracts really hold XLM. Nothing else changes.
function forUsdc(c: Copy): Copy {
  const [xlm, usdc] = c.usdcAsset;
  return { ...c, fund: [c.fund[0], c.fund[1].replace(xlm, usdc), c.fund[2], c.fund[3], c.fund[4]] };
}
export const LEARN_USDC: Record<Locale,LearnLang> = { en:build(forUsdc(COPY.en)),tl:build(forUsdc(COPY.tl)),id:build(forUsdc(COPY.id)),vi:build(forUsdc(COPY.vi)) };
export const LEARN_X_USDC: Record<Locale,LearnXLang> = { en:extra(forUsdc(COPY.en)),tl:extra(forUsdc(COPY.tl)),id:extra(forUsdc(COPY.id)),vi:extra(forUsdc(COPY.vi)) };
