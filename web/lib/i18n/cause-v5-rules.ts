import type { Locale } from "./config";
import type { LearnGuide } from "./learn-guides";
import type { LegalSection } from "./legal";

// Learn and Terms for Cause v5 (withdraw any time), drawn only for a viewer who sees Cause v5 (lib/server/causeV5Rollout.ts,
// causeV5ShownTo). Every sentence is a rule of contracts/cause-campaign-v5/src/lib.rs, or of the server where it says so:
// - `donate` until the deadline, past the goal; `withdraw` any amount before refunds open, each with Salapi's signed permission
//   and a public note, Salapi's 2% off (the contract's two parts of 1%, both paid to Salapi wallets), the organizer fee held.
// - `post_proof` unlocks everything held so far. Nobody approves it; the server refuses one while a report is open, for at most
//   23 days from the oldest (proofBlock). It signs and sends no withdrawal while the team reviews a report (sendBlock).
// - `refund` from 60 days after the deadline (an early `end` moves it) for 365 days, less Salapi's 2%, never a tip. After `freeze`
//   at once, for 365 days, nothing more off, with the held tips and fee. A withdrawal still in the cause wallet then goes back to
//   the donors whose money was in it, less the 2% it already paid and with no deadline (lib/server/causeV5Returns.ts). `sweep` sends what is left to Salapi.
// Rewrite them with the contract. Causes that need three donor ratings (v2 to v4) keep the words they had, under titles that
// say which causes they are about.

export type CauseV5Rules = {
  guides: LearnGuide[];
  /** The two older guides that would otherwise speak for every cause: "How do causes work?" and "Are refunds automatic?". */
  olderTitles: readonly [string, string];
  /** Added to the Disaster Vault guide, whose 1% is part of each gift to the older causes only. */
  vault: string;
  /** Added to the USDC FAQ's answer on fees (lib/i18n/usdc-faq.ts), which tells those of the older causes. */
  usdcFees: string;
  terms: LegalSection;
  /** Opens the older causes' Terms in place of "New causes run on Salapi's current cause contract…". */
  olderTerms: string;
};

const RULES: Record<Locale, CauseV5Rules> = {
  en: {
    guides: [
      { title: "How do new causes work?", link: "Browse causes", href: "/causes", body: [
        "Donations stay open until the deadline, also after the goal is reached, unless the organizer pauses or ends them. The organizer can withdraw at any time, without waiting for the goal, the deadline or donor ratings. Each withdrawal is public on Stellar, with a note saying what it is for.",
        "Nothing comes off when you give. Each withdrawal pays 2% to Salapi, and holds back the organizer's fee of 0–5% set at launch. The rest goes to the cause's own wallet, and from there to the organizer's exchange account to become local money. Money already withdrawn can't be refunded, so check who runs the cause before you give.",
      ] },
      { title: "When does the organizer get their fee?", body: [
        "Only after they post photos of what the money bought. Until then the contract holds the fee and any tips. The photos open what is held so far, and the fee of a later withdrawal waits for the next photos.",
        "The photos are public on the cause's page, and nobody approves them first. If something looks wrong, report the cause: while a report is open, for at most 23 days, the organizer can't post photos, so the fee stays held. Withdrawals also wait while Salapi reviews a report.",
      ] },
      { title: "Can I take my donation back?", body: [
        "Only your part of what the organizer never withdrew. Refunds open 60 days after donations end and stay open for one year. They are not automatic: you take yours on the cause's page, less 2% for Salapi. Tips are not refunded.",
        "If Salapi stops a cause, refunds open at once, also for one year. Nothing more is taken off, and you also get back your tips and your part of the organizer's fee, if they were still held. A withdrawal that has not left for the organizer's exchange goes back too, to the donors whose money was in it, with no time limit. The 2% Salapi already took from that withdrawal, or from a tip when you gave it, does not come back. Of the rest, what nobody takes back within the year, and any fee or tip that photos never opened, goes to Salapi.",
      ] },
    ],
    olderTitles: ["How do causes with three ratings work?", "Are refunds automatic in causes with three ratings?"],
    vault: "That share comes from causes with three ratings. New causes add nothing to the pool: their 2% goes to Salapi.",
    usdcFees: "In new causes, where the organizer can withdraw any time, a donation and the tip sent with it pay 2% to Salapi instead, and nothing for disaster relief.",
    olderTerms: "Causes that need three donor ratings run on Salapi's earlier cause contracts, in Testnet USDC.",
    terms: { heading: "New causes: withdraw any time", paragraphs: [
      "New causes run on Salapi's newest cause contract, in Testnet USDC. Donations are open until the deadline, past the goal too, unless the organizer pauses or ends them. The organizer can withdraw any amount the cause holds until refunds open, with no proof or donor rating first. Each withdrawal needs Salapi's signed permission and is public, with its note. Salapi gives none while it reviews a report on the cause. Money already withdrawn can't be refunded.",
      "A donation goes in whole. Each withdrawal pays 2% to Salapi, and the contract holds the organizer fee of 0–5% set at launch. A tip pays 2% to Salapi at once, and the contract holds the rest. The organizer can claim what is held only after posting photos as proof. Nobody approves the photos first, and they are not evidence that a real-world promise was kept.",
      "Refunds open 60 days after donations end and stay open for one year. Each donor claims their own part of what was never withdrawn, less 2% for Salapi; tips are not refunded. Salapi can stop a cause for good. Donations, withdrawals and proofs then end, and refunds open at once for one year with no further fee, together with the tips and organizer fees still held. A withdrawal that has not left for the organizer's exchange is split among the donors whose money was in it, who can claim it with no time limit. The 2% already paid to Salapi, from that withdrawal or from a tip when it was given, is not refunded. Of the rest, what is not claimed within the year, and any fee or tip never opened by a proof, goes to Salapi.",
      "The rules on fees, stages, donor ratings and refunds in the next section are for causes that need three donor ratings, not for these.",
    ] },
  },
  tl: {
    guides: [
      { title: "Paano gumagana ang mga bagong cause?", link: "Tingnan ang mga cause", href: "/causes", body: [
        "Bukas ang donations hanggang deadline, kahit naabot na ang goal, maliban kung i-pause o tapusin ito ng organizer. Puwedeng mag-withdraw ang organizer anumang oras, nang hindi hinihintay ang goal, deadline o rating ng mga donor. Public sa Stellar ang bawat withdrawal, may note kung para saan ito.",
        "Walang bawas kapag nagbigay ka. Sa bawat withdrawal, 2% ang napupunta sa Salapi, at naka-hold muna ang 0–5% na fee ng organizer na na-set pag-launch. Ang matitira ay napupunta sa sariling wallet ng cause, at mula roon sa exchange account ng organizer para maging lokal na pera. Hindi na mare-refund ang perang na-withdraw na, kaya tingnan muna kung sino ang nagpapatakbo ng cause bago ka magbigay.",
      ] },
      { title: "Kailan makukuha ng organizer ang fee nila?", body: [
        "Pagka-post lang nila ng photos ng nabili ng pera. Hanggang doon, hawak ng contract ang fee at ang anumang tip. Binubuksan ng photos ang lahat ng naka-hold hanggang sa oras na iyon, at ang fee ng susunod na withdrawal ay maghihintay ng susunod na photos.",
        "Public ang photos sa page ng cause, at walang nag-a-approve nito bago i-post. Kung may mukhang mali, i-report ang cause: habang bukas ang report, hanggang 23 araw, hindi makakapag-post ng photos ang organizer, kaya naka-hold pa rin ang fee. Naghihintay rin ang withdrawals habang nire-review ng Salapi ang isang report.",
      ] },
      { title: "Puwede ko bang bawiin ang donation ko?", body: [
        "Ang parte mo lang sa hindi na-withdraw ng organizer. Magbubukas ang refund 60 araw matapos magsara ang donations at bukas ito nang isang taon. Hindi ito awtomatiko: ikaw ang kukuha ng sa iyo sa page ng cause, bawas ang 2% para sa Salapi. Hindi nare-refund ang tips.",
        "Kung itinigil ng Salapi ang isang cause, magbubukas agad ang refund, isang taon din. Wala nang dagdag na bawas, at maibabalik din sa iyo ang tips mo at ang parte mo sa fee ng organizer kung naka-hold pa ang mga ito. Ibabalik din ang withdrawal na hindi pa naipapadala sa exchange ng organizer, sa mga donor na may pera roon, at walang deadline ang pagkuha nito. Hindi na maibabalik ang 2% na nakuha na ng Salapi sa withdrawal na iyon, o sa tip noong ibinigay mo ito. Sa natitira, ang hindi nabawi sa loob ng isang taon, at ang fee o tip na hindi nabuksan ng photos, ay mapupunta sa Salapi.",
      ] },
    ],
    olderTitles: ["Paano gumagana ang mga cause na may tatlong rating?", "Awtomatiko ba ang refund sa mga cause na may tatlong rating?"],
    vault: "Galing ang bahaging iyon sa mga cause na may tatlong rating. Walang naidaragdag sa pool ang mga bagong cause: sa Salapi napupunta ang 2% nila.",
    usdcFees: "Sa mga bagong cause, kung saan puwedeng mag-withdraw ang organizer anumang oras, 2% para sa Salapi ang bawas sa donation at sa kasama nitong tip, at walang bahagi para sa tulong sa sakuna.",
    olderTerms: "Tumatakbo ang mga cause na kailangan ng tatlong rating ng donor sa mga naunang cause contract ng Salapi, sa Testnet USDC.",
    terms: { heading: "Mga bagong cause: withdraw anumang oras", paragraphs: [
      "Tumatakbo ang mga bagong cause sa pinakabagong cause contract ng Salapi, sa Testnet USDC. Bukas ang donations hanggang deadline, kahit lampas na sa goal, maliban kung i-pause o tapusin ito ng organizer. Puwedeng i-withdraw ng organizer ang anumang halagang nasa cause hanggang magbukas ang refund, nang walang proof o rating ng donor muna. Kailangan ng bawat withdrawal ang signed na pahintulot ng Salapi, at public ito kasama ang note. Hindi ito ibinibigay ng Salapi habang nire-review nito ang isang report tungkol sa cause. Hindi na mare-refund ang perang na-withdraw na.",
      "Buong pumapasok ang donation. Sa bawat withdrawal, 2% ang napupunta sa Salapi, at hawak ng contract ang 0–5% na organizer fee na na-set pag-launch. Sa tip, 2% agad sa Salapi, at hawak ng contract ang matitira. Makukuha lang ng organizer ang naka-hold pagka-post ng photos bilang proof. Walang nag-a-approve ng photos bago i-post, at hindi ito patunay na natupad ang pangako sa totoong buhay.",
      "Magbubukas ang refund 60 araw matapos magsara ang donations at bukas ito nang isang taon. Bawat donor ang kukuha ng sarili niyang parte sa hindi na-withdraw, bawas ang 2% para sa Salapi; hindi nare-refund ang tips. Puwedeng itigil ng Salapi ang isang cause nang tuluyan. Matitigil noon ang donations, withdrawals at proof, at magbubukas agad ang refund nang isang taon na walang dagdag na fee, kasama ang tips at organizer fees na naka-hold pa. Ang withdrawal na hindi pa naipapadala sa exchange ng organizer ay hahatiin sa mga donor na may pera roon, at walang deadline ang pagkuha nito. Hindi nare-refund ang 2% na naibayad na sa Salapi, mula sa withdrawal na iyon o sa tip noong ibinigay ito. Sa natitira, ang hindi nakuha sa loob ng isang taon, at ang fee o tip na hindi nabuksan ng proof, ay mapupunta sa Salapi.",
      "Ang rules sa susunod na seksyon tungkol sa fees, mga stage, rating ng donor at refund ay para sa mga cause na kailangan ng tatlong rating, hindi para sa mga ito.",
    ] },
  },
  id: {
    guides: [
      { title: "Bagaimana cara kerja galang dana baru?", link: "Lihat galang dana", href: "/causes", body: [
        "Donasi dibuka sampai tenggat, juga setelah target tercapai, kecuali penggalang dana menjeda atau mengakhirinya. Penggalang dana bisa menarik dana kapan saja, tanpa menunggu target, tenggat, atau penilaian donatur. Setiap penarikan terbuka di Stellar, dengan catatan untuk apa uangnya.",
        "Tidak ada potongan saat kamu berdonasi. Setiap penarikan membayar 2% ke Salapi, lalu menahan biaya penggalang dana 0–5% yang ditetapkan saat peluncuran. Sisanya masuk ke wallet galang dana itu sendiri, lalu ke akun exchange penggalang dana untuk jadi uang lokal. Dana yang sudah ditarik tidak bisa di-refund, jadi cek dulu siapa penggalangnya sebelum berdonasi.",
      ] },
      { title: "Kapan penggalang dana menerima biayanya?", body: [
        "Hanya setelah mereka mengunggah foto hasil belanjanya. Sampai saat itu, kontrak menahan biaya dan semua tip. Foto membuka semua yang tertahan sampai saat itu, dan biaya dari penarikan berikutnya menunggu foto berikutnya.",
        "Fotonya terbuka di halaman galang dana, dan tidak ada yang menyetujuinya lebih dulu. Kalau ada yang terlihat salah, laporkan galang dananya: selama laporan masih dibuka, paling lama 23 hari, penggalang dana tidak bisa mengunggah foto, jadi biayanya tetap ditahan. Penarikan juga menunggu selama Salapi memeriksa sebuah laporan.",
      ] },
      { title: "Bisakah donasiku kembali?", body: [
        "Hanya bagianmu dari dana yang tidak pernah ditarik. Refund dibuka 60 hari setelah donasi berakhir dan berlaku satu tahun. Refund tidak otomatis: kamu mengambilnya sendiri di halaman galang dana, setelah dikurangi 2% untuk Salapi. Tip tidak di-refund.",
        "Kalau Salapi menghentikan sebuah galang dana, refund langsung dibuka, juga selama satu tahun. Tidak ada potongan tambahan, dan tipmu serta bagianmu dari biaya penggalang dana ikut kembali kalau masih ditahan. Penarikan yang belum dikirim ke exchange penggalang dana juga kembali, ke donatur yang uangnya ada di dalamnya, tanpa batas waktu. Potongan 2% yang sudah diambil Salapi dari penarikan itu, atau dari tip saat kamu memberinya, tidak kembali. Selebihnya, yang tidak diambil dalam setahun, serta biaya atau tip yang tidak pernah dibuka oleh foto, masuk ke Salapi.",
      ] },
    ],
    olderTitles: ["Bagaimana cara kerja galang dana dengan tiga penilaian?", "Apakah refund otomatis di galang dana dengan tiga penilaian?"],
    vault: "Bagian itu berasal dari galang dana dengan tiga penilaian. Galang dana baru tidak menambah pool ini: 2%-nya untuk Salapi.",
    usdcFees: "Di galang dana baru, yang dananya bisa ditarik penggalang kapan saja, donasi dan tip yang dikirim bersamanya dipotong 2% untuk Salapi, tanpa bagian untuk bantuan bencana.",
    olderTerms: "Galang dana yang butuh tiga penilaian donatur berjalan di kontrak galang dana Salapi yang lebih lama, dalam USDC Testnet.",
    terms: { heading: "Galang dana baru: tarik kapan saja", paragraphs: [
      "Galang dana baru berjalan di kontrak galang dana Salapi yang terbaru, dalam USDC Testnet. Donasi dibuka sampai tenggat, juga setelah target tercapai, kecuali penggalang dana menjeda atau mengakhirinya. Penggalang dana bisa menarik berapa pun dana yang ada di galang dana itu sampai refund dibuka, tanpa bukti atau penilaian donatur lebih dulu. Setiap penarikan butuh izin bertanda tangan dari Salapi dan terbuka untuk umum beserta catatannya. Salapi tidak memberikan izin itu selama memeriksa laporan tentang galang dananya. Dana yang sudah ditarik tidak bisa di-refund.",
      "Donasi masuk utuh. Setiap penarikan membayar 2% ke Salapi, dan kontrak menahan biaya penggalang dana 0–5% yang ditetapkan saat peluncuran. Tip langsung membayar 2% ke Salapi, dan kontrak menahan sisanya. Penggalang dana baru bisa mengklaim yang ditahan setelah mengunggah foto sebagai bukti. Tidak ada yang menyetujui foto itu lebih dulu, dan foto bukan bukti bahwa janji di dunia nyata telah ditepati.",
      "Refund dibuka 60 hari setelah donasi berakhir dan berlaku satu tahun. Setiap donatur mengklaim sendiri bagiannya dari dana yang tidak pernah ditarik, setelah dikurangi 2% untuk Salapi; tip tidak di-refund. Salapi bisa menghentikan sebuah galang dana untuk seterusnya. Donasi, penarikan, dan bukti lalu berakhir, dan refund langsung dibuka selama satu tahun tanpa biaya tambahan, beserta tip dan biaya penggalang dana yang masih ditahan. Penarikan yang belum dikirim ke exchange penggalang dana dibagi ke donatur yang uangnya ada di dalamnya, dan bisa diklaim tanpa batas waktu. Potongan 2% yang sudah dibayar ke Salapi, dari penarikan itu atau dari tip saat diberikan, tidak di-refund. Selebihnya, yang tidak diklaim dalam setahun, serta biaya atau tip yang tidak pernah dibuka oleh bukti, masuk ke Salapi.",
      "Aturan tentang biaya, tahap, penilaian donatur, dan refund di bagian berikutnya berlaku untuk galang dana yang butuh tiga penilaian donatur, bukan untuk yang ini.",
    ] },
  },
  vi: {
    guides: [
      { title: "Mục đích gây quỹ mới hoạt động thế nào?", link: "Xem các mục đích gây quỹ", href: "/causes", body: [
        "Việc quyên góp mở đến hết hạn, kể cả sau khi đạt mục tiêu, trừ khi người tổ chức tạm dừng hoặc kết thúc. Người tổ chức có thể rút tiền bất cứ lúc nào, không cần chờ đạt mục tiêu, hết hạn hay đánh giá của người quyên góp. Mỗi lần rút đều công khai trên Stellar, kèm ghi chú dùng để làm gì.",
        "Bạn quyên góp thì không bị trừ gì. Mỗi lần rút trả 2% cho Salapi, và giữ lại phí người tổ chức 0–5% được đặt khi ra mắt. Phần còn lại vào ví riêng của mục đích gây quỹ, rồi đến tài khoản sàn giao dịch của người tổ chức để đổi sang tiền địa phương. Tiền đã rút thì không hoàn lại được, nên hãy xem ai tổ chức trước khi quyên góp.",
      ] },
      { title: "Khi nào người tổ chức nhận được phí?", body: [
        "Chỉ sau khi họ đăng ảnh những gì đã mua. Trước đó, hợp đồng giữ khoản phí và mọi khoản tip. Ảnh mở khóa tất cả những gì đang được giữ đến lúc đó, và phí của lần rút sau phải chờ ảnh tiếp theo.",
        "Ảnh được công khai trên trang của mục đích gây quỹ và không ai duyệt trước. Nếu có gì đó không ổn, hãy báo cáo mục đích gây quỹ: khi báo cáo còn mở, tối đa 23 ngày, người tổ chức không thể đăng ảnh, nên khoản phí vẫn bị giữ. Việc rút tiền cũng phải chờ trong lúc Salapi xem xét một báo cáo.",
      ] },
      { title: "Tôi có lấy lại được khoản quyên góp không?", body: [
        "Chỉ phần của bạn trong số tiền người tổ chức chưa bao giờ rút. Việc hoàn tiền mở 60 ngày sau khi kết thúc quyên góp và kéo dài một năm. Việc này không tự động: bạn tự lấy lại trên trang của mục đích gây quỹ, sau khi trừ 2% cho Salapi. Tip không được hoàn lại.",
        "Nếu Salapi dừng một mục đích gây quỹ, việc hoàn tiền mở ngay, cũng trong một năm. Không trừ thêm gì nữa, và bạn còn nhận lại tip của mình cùng phần phí người tổ chức của bạn nếu chúng vẫn đang được giữ. Khoản rút chưa được gửi đến sàn giao dịch của người tổ chức cũng được trả lại cho những người có tiền trong đó, không giới hạn thời gian. Khoản 2% Salapi đã thu từ lần rút đó, hoặc từ tip khi bạn gửi, thì không được hoàn lại. Với phần còn lại, phần không ai lấy lại trong một năm, cùng khoản phí hoặc tip chưa từng được ảnh mở khóa, sẽ thuộc về Salapi.",
      ] },
    ],
    olderTitles: ["Mục đích gây quỹ cần ba đánh giá hoạt động thế nào?", "Hoàn tiền có tự động ở mục đích gây quỹ cần ba đánh giá không?"],
    vault: "Phần đó đến từ các mục đích gây quỹ cần ba đánh giá. Mục đích gây quỹ mới không góp gì vào quỹ này: 2% của chúng thuộc về Salapi.",
    usdcFees: "Ở các mục đích gây quỹ mới, nơi người tổ chức có thể rút tiền bất cứ lúc nào, khoản quyên góp và tip gửi kèm trả 2% cho Salapi và không có phần cho cứu trợ thiên tai.",
    olderTerms: "Các mục đích gây quỹ cần ba đánh giá của người quyên góp chạy trên các hợp đồng gây quỹ trước đây của Salapi, bằng USDC Testnet.",
    terms: { heading: "Mục đích gây quỹ mới: rút tiền bất cứ lúc nào", paragraphs: [
      "Các mục đích gây quỹ mới chạy trên hợp đồng gây quỹ mới nhất của Salapi, bằng USDC Testnet. Việc quyên góp mở đến hết hạn, kể cả khi đã vượt mục tiêu, trừ khi người tổ chức tạm dừng hoặc kết thúc. Người tổ chức có thể rút bất kỳ số tiền nào đang có trong mục đích gây quỹ cho đến khi việc hoàn tiền mở, không cần bằng chứng hay đánh giá của người quyên góp trước. Mỗi lần rút cần sự cho phép có chữ ký của Salapi và được công khai cùng ghi chú. Salapi không cho phép trong lúc xem xét một báo cáo về mục đích gây quỹ đó. Tiền đã rút thì không hoàn lại được.",
      "Khoản quyên góp vào trọn vẹn. Mỗi lần rút trả 2% cho Salapi, và hợp đồng giữ phí người tổ chức 0–5% được đặt khi ra mắt. Tip trả ngay 2% cho Salapi, và hợp đồng giữ phần còn lại. Người tổ chức chỉ nhận được phần đang giữ sau khi đăng ảnh làm bằng chứng. Không ai duyệt ảnh trước, và ảnh không chứng minh rằng cam kết ngoài đời thực đã được thực hiện.",
      "Việc hoàn tiền mở 60 ngày sau khi kết thúc quyên góp và kéo dài một năm. Mỗi người quyên góp tự nhận lại phần của mình trong số tiền chưa bao giờ được rút, sau khi trừ 2% cho Salapi; tip không được hoàn lại. Salapi có thể dừng hẳn một mục đích gây quỹ. Khi đó việc quyên góp, rút tiền và đăng bằng chứng kết thúc, và việc hoàn tiền mở ngay trong một năm, không mất thêm phí, cùng với các khoản tip và phí người tổ chức vẫn đang được giữ. Khoản rút chưa được gửi đến sàn giao dịch của người tổ chức được chia cho những người có tiền trong đó và có thể nhận không giới hạn thời gian. Khoản 2% đã trả cho Salapi, từ lần rút đó hoặc từ tip khi được gửi, thì không được hoàn lại. Với phần còn lại, phần không được nhận trong một năm, cùng khoản phí hoặc tip chưa từng được bằng chứng mở khóa, sẽ thuộc về Salapi.",
      "Các quy tắc về phí, giai đoạn, đánh giá của người quyên góp và hoàn tiền ở phần tiếp theo dành cho mục đích gây quỹ cần ba đánh giá, không áp dụng cho loại này.",
    ] },
  },
};

export function causeV5Rules(locale: Locale): CauseV5Rules {
  return RULES[locale] ?? RULES.en;
}
