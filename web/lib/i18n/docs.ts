import type { Locale } from "./config";
import { hiddenVaultRoute, VAULT_HIDDEN } from "../vault-key.ts";

// The public reviewer guide at /docs (owner decision, 10 Dec 2026: option B). Source v4.2 has no Docs screen and
// routes /docs to /learn; the owner kept /docs because the README sends grant reviewers here. It reuses the v4.2
// account kit, and its facts follow the deployed contracts: USDC causes and vault since 7 Dec 2026 (the same
// bytecode as Cause v2 and Vault v4), the XLM deployments kept as archives (docs/operations/deployments.md).

export type DocsContractKey =
  | "causesV5" | "causesSplit" | "causesUsdc" | "vaultUsdc" | "tips" | "usernames" | "usdc"
  | "causesXlm" | "vaultXlm" | "causesV1" | "vaultD3" | "d4" | "d5"
  | "arisanRooms" | "arisanScheduled" | "arisanDemo" | "arisanLong" | "paluwagan" | "savings"
  | "disasterHero" | "baseVaultFixed" | "baseVaultPreFix";
export type DocsEvidenceKey = "release" | "fee" | "paths" | "log" | "security" | "payout";
export type DocsMilestoneKey =
  | "d1Report" | "d1Pr" | "d1Tx" | "d2Report" | "d2Normal" | "d2Timeout" | "d2Fallback"
  | "d3Report" | "d3Pr" | "d4Report" | "d4Pr" | "d4Browser" | "d4Payout" | "d4Causes" | "d5Causes";

type Rule = { title: string; body: string[] };
type LinkedRule = Rule & { link: string; href: string };

export type DocsCopy = {
  title: string; back: string; chip: string; lead: string; intro: string; preview: string;
  /** The web version's section menu (owner, 20 Dec 2026). */
  onThisPage: string;
  howItWorks: string; transparency: string;
  rulesLabel: string; rules: (Rule | LinkedRule)[];
  contractsLabel: string; inUse: string; archive: (count: number) => string; copied: string; copyFailed: string;
  copyLabel: (name: string) => string; openLabel: (name: string) => string;
  /** [name, what it does] */
  contracts: Record<DocsContractKey, [string, string]>;
  evidenceLabel: string; evidence: Record<DocsEvidenceKey, [string, string]>;
  milestones: string; milestonesNote: string; milestone: Record<DocsMilestoneKey, string>;
  limitsLabel: string; limits: string[];
  privacy: string; terms: string; github: string;
};

const COPY: Record<Locale, DocsCopy> = {
  en: {
    title: "Docs", back: "Back", chip: "Stellar Testnet", onThisPage: "On this page",
    lead: "Rules you can read. Proof you can check.",
    intro: "How Salapi's contracts hold and release money, where they live and how to check them yourself. Test money only.",
    preview: "Local design preview: example data. No deployed contract is read or changed.",
    howItWorks: "How Salapi works", transparency: "Transparency",
    rulesLabel: "The rules",
    rules: [
      { title: "How causes pay out", link: "Browse causes", href: "/causes", body: [
        "The contract holds each cause's gifts in escrow, counted apart from every other cause, in Testnet USDC: the exact amount you enter, from $1. Every gift sets aside Salapi's fee of 2% and the organizer fee of 0–5% fixed at launch; the rest goes to the cause. The raised figure counts every gift in full. On these causes, half of that 2% goes to Salapi's disaster aid fund.",
        "Funding ends when what is left after the fees reaches the goal, a little after the raised figure does, or at the deadline or an early close. The organizer then has 7 days to post proof, and three different donors to that stage rate it within 7 days; the third rating approves the stage. Any rating counts, even 1 star, and the third one unlocks the money. If the proof looks wrong, do not rate it. Report the cause. A staged cause repeats this for each stage in order; a stage opens at its due date or after the previous one is released, whichever is later.",
        "Only the organizer can claim an approved stage, with a KYC pass signed by the attestation key fixed in the contract, or the Testnet-only waiver, which verifies no identity. On new causes, one claim pays the beneficiary and Salapi's 2%, and the organizer claims the fee in a second transaction. On earlier causes, the fee is paid in the same claim. Salapi opens a claim 24 hours after the third rating, and an open report about the cause holds it until Salapi closes the report, for at most 23 days.",
        "If proof or the third rating is late, or a stage has neither a KYC pass nor a waiver within 30 days of approval, donors claim back their full share of unreleased stages, fees included. After the first refund the cause can no longer release; released stages stay paid.",
        "The contract stores a SHA-256 hash of each proof record. A matching hash shows the record has not changed since it was published. It does not prove aid was delivered, and donor ratings are not an audit.",
      ] },
      { title: "How the disaster relief fund pays out", link: "Open Disaster Vault", href: "/vault", body: [
        "Each released cause stage sends its 1% to the shared disaster relief fund. Guardians assign two distinct partner wallets with two approvals, and both wallets must accept. A guardian then proposes one payout that locks 20% of the current balance, both amounts and both wallets. Two of three guardians approve it, and after 20 ledgers a guardian can send it, unless the fund is paused.",
        "Before either transfer, the payout is checked once against a rolling cap of 20% of the balance per 24 hours; then both wallets are paid in one transaction. The contract splits the 20% evenly, the odd smallest unit going to the second wallet. A different split is still an open product decision and would need a new contract.",
        "Pausing and unpausing need a guardian quorum; the 1% keeps arriving while it is paused. Direct contributions in the app are closed for now.",
      ] },
      { title: "Older contracts and pools", body: [
        "Since 7 Dec 2026 new causes and gifts use the USDC contracts. The Testnet XLM cause and disaster relief contracts stay live as archives for refunds, payouts, proof and history. The original D3 fund keeps its own balance and history; no funds moved to v4.",
        "Cause v1 takes no new donations; its records, refunds and payouts remain. D4 causes keep their rules: three approvers fixed at launch, two of them approving the same proof, a 0–10% creator share, and full donor refunds if the review deadline passes with fewer than two approvals. In D5 recurring causes, contributions fill scheduled payout stages in order; a fully funded stage releases after its due date once two of three reviewers approve its proof, and after the last review deadline donors can reclaim stages not yet released.",
        "Arisan is closed to new rooms. Existing rooms keep their rules: a room can be left or cancelled before it starts, and once it runs, members who have not won get their money back only if a draw stalls.",
      ] },
      { title: "How amounts are handled", body: [
        "The server checks every amount and converts it once into whole on-chain units (7 decimal places) before it reaches Stellar. No floating-point money value is passed to a contract. Testnet USDC and XLM have no real-world value.",
        "The contracts are written in Rust with Soroban SDK 22.",
      ] },
    ],
    contractsLabel: "Contracts", inUse: "In use", archive: count => `Archive · ${count} contracts`, copied: "Address copied", copyFailed: "Could not copy. Use the explorer link.",
    copyLabel: name => `Copy the ${name} address`, openLabel: name => `Open ${name} on Stellar Expert`,
    contracts: {
      causesV5: ["Causes · USDC · withdraw any time", "New causes, 2% to Salapi"],
      causesUsdc: ["Causes · USDC · earlier", "Earlier causes and their gifts"],
      causesSplit: ["Causes · USDC", "New causes, organizer fee claimed apart"],
      vaultUsdc: ["Disaster relief · USDC", "Its part of earlier causes' fee"],
      tips: ["Tips · USDC", "98% organizer, 2% Salapi"],
      usernames: ["Usernames", "Links an @name to a wallet"],
      usdc: ["Testnet USDC", "Circle's token contract"],
      causesXlm: ["Causes · XLM", "Refunds, payouts and history"],
      vaultXlm: ["Disaster relief v4 · XLM", "Partners and history"],
      causesV1: ["Causes v1", "No new donations"],
      vaultD3: ["Disaster relief D3", "Original balance and history"],
      d4: ["Causes D4", "Legacy causes"],
      d5: ["Recurring causes D5", "Legacy recurring causes"],
      arisanRooms: ["Arisan rooms", "Existing rooms only"],
      arisanScheduled: ["Scheduled Arisan", "Existing rooms only"],
      arisanDemo: ["Arisan D2 · 30 s reveal", "Instawards Week 2 demo"],
      arisanLong: ["Arisan D2 · 24 h reveal", "Long-cadence deployment"],
      paluwagan: ["Paluwagan", "Week 2 deployment"],
      savings: ["Smart Savings", "Week 2 deployment"],
      disasterHero: ["Disaster, single admin", "First pool, superseded"],
      baseVaultFixed: ["Base vault, fixed", "Smoke test, not used by the app"],
      baseVaultPreFix: ["Base vault, pre-fix", "Historical, not for new flows"],
    },
    evidenceLabel: "Evidence",
    evidence: {
      release: ["Cause release, 20 Dec 2026", "$50.22 recipient, $1.08 Salapi's 2% fee"],
      fee: ["Organizer fee claim, 20 Dec 2026", "$2.70, in its own transaction"],
      payout: ["Archive: XLM payout, 1 Dec 2026", "Three donors, proof, ratings, release"],
      paths: ["Payout paths and refund rules", "Cause v2 attestation notes"],
      log: ["Deployment evidence log", "Hashes of deploys, setup and test flows"],
      security: ["Security policy", "Custody trade-offs and the Mainnet checklist"],
    },
    milestones: "Instawards milestones D1–D5",
    milestonesNote: "These archive past acceptance runs. They do not verify every current session.",
    milestone: {
      d1Report: "Week 1 · D1 report", d1Pr: "Week 1 · D1 pull request", d1Tx: "Example 6.50 PHP contribution",
      d2Report: "Week 2 · D2 commit-reveal report", d2Normal: "D2 round with three reveals",
      d2Timeout: "D2 round with one non-revealer", d2Fallback: "D2 no-reveal fallback",
      d3Report: "D3 controls, tests and deployment status", d3Pr: "D3 pull request #10",
      d4Report: "D4 release and refund evidence", d4Pr: "D4 pull request #11", d4Browser: "D4 browser acceptance, PR #13",
      d4Payout: "D4 cause #5 payout: 0.05 + 0.95 XLM", d4Causes: "D4 causes (archive)", d5Causes: "D5 recurring causes (archive)",
    },
    limitsLabel: "Limits",
    limits: [
      "Stellar Testnet only. No real donations, fiat payments or Mainnet funds.",
      "No independent security audit yet. Each contract's asset, fee receivers and attestation key are fixed at deployment.",
      "Since 24 Dec 2026, Didit checks an organizer's real ID and selfie before a new cause starts. Earlier causes started without that check, and their payouts can use the Testnet waiver, which verifies no identity. A passed check is about the organizer. It does not verify who receives the help.",
      "Wallets are managed by Salapi. Three signer wallets do not mean three independent organizations or key holders.",
      "A receipt shows what moved on-chain. It does not prove aid arrived or verify an organization.",
      "Independent signer custody and real bank, card or e-wallet payments are outside this Testnet build. Where Add money or Withdraw offers a local currency, it is a simulation with the Stellar test anchor.",
    ],
    privacy: "Privacy", terms: "Terms", github: "GitHub",
  },
  tl: {
    title: "Docs", back: "Bumalik", chip: "Stellar Testnet", onThisPage: "Sa page na ito",
    lead: "Rules na mababasa mo. Proof na mache-check mo.",
    intro: "Paano hinahawakan at nire-release ng mga contract ng Salapi ang pera, nasaan sila, at paano mo sila mache-check. Test money lang.",
    preview: "Local design preview: sample data. Walang contract na binabasa o binabago.",
    howItWorks: "Paano gumagana ang Salapi", transparency: "Transparency",
    rulesLabel: "Ang rules",
    rules: [
      { title: "Paano nagbabayad ang mga cause", link: "Tingnan ang mga cause", href: "/causes", body: [
        "Nasa escrow ng contract ang donations ng bawat cause, hiwalay ang bilang sa ibang cause, sa Testnet USDC: eksaktong halagang inilagay mo, simula $1. Bawat donation ay may 2% na fee ng Salapi at ang 0–5% na organizer fee na naka-set pag-launch; ang natitira ay para sa cause. Buong halaga ng bawat donation ang bilang sa nalikom. Sa mga cause na ito, kalahati ng 2% na iyon ang napupunta sa pondo ng Salapi para sa tulong sa sakuna.",
        "Natatapos ang funding kapag umabot sa goal ang natitira pagkatapos ng fees, na medyo huli kaysa sa halagang nalikom, o kapag lumipas ang deadline o maagang isinara. May 7 araw ang organizer para mag-post ng proof, at ire-rate ito ng tatlong magkakaibang donor ng stage na iyon sa loob ng 7 araw; ang ikatlong rating ang nag-a-approve sa stage. Binibilang ang bawat rating, kahit 1 star, at ang ikatlo ang nagbubukas sa pera. Kung mukhang mali ang proof, huwag itong i-rate. I-report ang cause. Inuulit ito ng staged cause sa bawat stage nang sunod-sunod; nagbubukas ang isang stage sa due date nito o pagka-release ng naunang stage, alinman ang mas huli.",
        "Organizer lang ang puwedeng mag-claim ng approved stage, gamit ang KYC pass na pinirmahan ng attestation key na naka-fix sa contract, o ang Testnet-only waiver na walang vine-verify na identity. Sa mga bagong cause, isang claim ang nagbabayad sa beneficiary at ng 2% ng Salapi, at kine-claim ng organizer ang fee sa pangalawang transaction. Sa mga naunang cause, kasama ang fee sa parehong claim. Binubuksan ng Salapi ang claim 24 oras pagkatapos ng ikatlong rating, at pinipigil ito ng bukas na report tungkol sa cause hanggang isara ng Salapi ang report, nang hindi hihigit sa 23 araw.",
        "Kapag na-late ang proof o ang ikatlong rating, o walang KYC pass o waiver ang stage sa loob ng 30 araw mula approval, puwedeng i-claim pabalik ng donors ang buong share nila sa mga stage na hindi pa nare-release, kasama ang fees. Pagkatapos ng unang refund, hindi na makakapag-release ang cause; bayad na ang mga stage na na-release na.",
        "Nag-iimbak ang contract ng SHA-256 hash ng bawat proof record. Kapag tugma ang hash, hindi nabago ang record mula nang i-publish. Hindi nito pinapatunayan na nakarating ang tulong, at hindi audit ang ratings ng donors.",
      ] },
      { title: "Paano nagbabayad ang pondo para sa sakuna", link: "Buksan ang Disaster Vault", href: "/vault", body: [
        "Ipinapadala ng bawat na-release na stage ang 1% nito sa shared na pondo para sa sakuna. Nag-a-assign ang guardians ng dalawang magkaibang partner wallet gamit ang dalawang approval, at kailangang tanggapin ito ng parehong wallet. Pagkatapos, magpo-propose ang isang guardian ng payout na nagla-lock ng 20% ng kasalukuyang balance, ng dalawang halaga at ng dalawang wallet. Dalawa sa tatlong guardian ang mag-a-approve, at pagkalipas ng 20 ledger puwede itong ipadala ng isang guardian, maliban kung naka-pause ang pondo.",
        "Bago ang anumang transfer, isang beses itong chine-check laban sa rolling cap na 20% ng balance kada 24 oras; saka babayaran ang dalawang wallet sa isang transaction. Hinahati ng contract ang 20% nang pantay, at napupunta sa ikalawang wallet ang sobrang pinakamaliit na unit. Product decision pa ang ibang hatian at kakailanganin nito ng bagong contract.",
        "Kailangan ng guardian quorum para mag-pause at mag-unpause; patuloy na dumarating ang 1% habang naka-pause. Sarado muna sa app ang direktang ambag.",
      ] },
      { title: "Mga lumang contract at pool", body: [
        "Mula 7 Dis 2026, USDC contracts na ang gamit ng mga bagong cause at donation. Live pa rin ang Testnet XLM contracts ng cause at tulong sa sakuna bilang archive para sa refunds, payouts, proof at history. May sariling balance at history ang orihinal na D3 na pondo; walang pondong inilipat sa v4.",
        "Hindi na tumatanggap ng bagong donation ang Cause v1; nandiyan pa rin ang records, refunds at payouts nito. Sumusunod pa rin ang D4 causes sa rules nila: tatlong approver na naka-set pag-launch, dalawa sa kanila ang nag-a-approve ng parehong proof, 0–10% na creator share, at buong refund sa donors kapag lumipas ang review deadline na kulang sa dalawa ang approval. Sa D5 recurring causes, pinupuno ng contributions ang mga naka-schedule na payout stage nang sunod-sunod; nare-release ang fully funded stage pagkalipas ng due date nito kapag in-approve ng dalawa sa tatlong reviewer ang proof, at pagkalipas ng huling review deadline, puwedeng i-reclaim ng donors ang mga stage na hindi pa nare-release.",
        "Sarado na ang Arisan sa mga bagong room. Sumusunod pa rin ang mga dating room sa rules nila: puwedeng umalis o mag-cancel bago magsimula ang room, at kapag tumatakbo na, maibabalik lang ang pera ng mga hindi pa nananalo kung huminto ang draw.",
      ] },
      { title: "Paano hinahawakan ang mga halaga", body: [
        "Chine-check ng server ang bawat halaga at isang beses itong kino-convert sa buong on-chain units (7 decimal) bago umabot sa Stellar. Walang floating-point na halaga ng pera ang ipinapasa sa contract. Walang real-world value ang Testnet USDC at XLM.",
        "Nakasulat ang mga contract sa Rust gamit ang Soroban SDK 22.",
      ] },
    ],
    contractsLabel: "Mga contract", inUse: "Gamit ngayon", archive: count => `Archive · ${count} contract`, copied: "Nakopya ang address", copyFailed: "Hindi nakopya. Gamitin ang explorer link.",
    copyLabel: name => `Kopyahin ang address ng ${name}`, openLabel: name => `Buksan ang ${name} sa Stellar Expert`,
    contracts: {
      causesV5: ["Mga cause · USDC · withdraw anumang oras", "Mga bagong cause, 2% sa Salapi"],
      causesUsdc: ["Mga cause · USDC · nauna", "Mga naunang cause at ang mga donation nila"],
      causesSplit: ["Mga cause · USDC", "Mga bagong cause, hiwalay na kinukuha ang organizer fee"],
      vaultUsdc: ["Tulong sa sakuna · USDC", "Parte nito sa fee ng mga naunang cause"],
      tips: ["Mga tip · USDC", "98% organizer, 2% Salapi"],
      usernames: ["Usernames", "Ikinokonekta ang @name sa wallet"],
      usdc: ["Testnet USDC", "Token contract ng Circle"],
      causesXlm: ["Mga cause · XLM", "Refunds, payouts at history"],
      vaultXlm: ["Tulong sa sakuna v4 · XLM", "Partners at history"],
      causesV1: ["Mga cause v1", "Walang bagong donation"],
      vaultD3: ["Tulong sa sakuna D3", "Orihinal na balance at history"],
      d4: ["Mga cause D4", "Lumang causes"],
      d5: ["Recurring causes D5", "Lumang recurring causes"],
      arisanRooms: ["Mga Arisan room", "Mga dating room lang"],
      arisanScheduled: ["Scheduled Arisan", "Mga dating room lang"],
      arisanDemo: ["Arisan D2 · 30 s reveal", "Instawards Week 2 demo"],
      arisanLong: ["Arisan D2 · 24 h reveal", "Long-cadence deployment"],
      paluwagan: ["Paluwagan", "Week 2 deployment"],
      savings: ["Smart Savings", "Week 2 deployment"],
      disasterHero: ["Disaster, isang admin", "Unang pool, napalitan na"],
      baseVaultFixed: ["Base vault, naayos", "Smoke test, hindi gamit ng app"],
      baseVaultPreFix: ["Base vault, bago ayusin", "Historical, hindi para sa bagong flow"],
    },
    evidenceLabel: "Ebidensya",
    evidence: {
      release: ["Cause release, 20 Dis 2026", "$50.22 recipient, $1.08 na 2% fee ng Salapi"],
      fee: ["Claim ng organizer fee, 20 Dis 2026", "$2.70, sa sarili nitong transaction"],
      payout: ["Archive: XLM payout, 1 Dis 2026", "Tatlong donor, proof, ratings, release"],
      paths: ["Payout paths at refund rules", "Cause v2 attestation notes"],
      log: ["Deployment evidence log", "Mga hash ng deploy, setup at test flow"],
      security: ["Security policy", "Custody trade-offs at Mainnet checklist"],
    },
    milestones: "Instawards milestones D1–D5",
    milestonesNote: "Archive ito ng mga nakaraang acceptance run. Hindi nito vine-verify ang bawat kasalukuyang session.",
    milestone: {
      d1Report: "Week 1 · D1 report", d1Pr: "Week 1 · D1 pull request", d1Tx: "Halimbawang 6.50 PHP contribution",
      d2Report: "Week 2 · D2 commit-reveal report", d2Normal: "D2 round na may tatlong reveal",
      d2Timeout: "D2 round na may isang hindi nag-reveal", d2Fallback: "D2 no-reveal fallback",
      d3Report: "D3 controls, tests at deployment status", d3Pr: "D3 pull request #10",
      d4Report: "D4 release at refund evidence", d4Pr: "D4 pull request #11", d4Browser: "D4 browser acceptance, PR #13",
      d4Payout: "D4 cause #5 payout: 0.05 + 0.95 XLM", d4Causes: "D4 causes (archive)", d5Causes: "D5 recurring causes (archive)",
    },
    limitsLabel: "Mga limitasyon",
    limits: [
      "Stellar Testnet lang. Walang totoong donation, fiat payment o Mainnet funds.",
      "Wala pang independent security audit. Naka-fix pag-deploy ang asset, fee receivers at attestation key ng bawat contract.",
      "Mula 24 Dis 2026, chine-check ng Didit ang totoong ID at selfie ng organizer bago magsimula ang bagong cause. Nagsimula ang mga naunang cause nang wala ang check na iyon, at puwedeng gumamit ang payout nila ng Testnet waiver, na walang vine-verify na identity. Tungkol sa organizer ang pumasang check. Hindi nito vine-verify kung sino ang tumatanggap ng tulong.",
      "Salapi ang nagma-manage ng wallets. Hindi ibig sabihin ng tatlong signer wallet na may tatlong independent na organisasyon o key holder.",
      "Ipinapakita ng resibo kung ano ang gumalaw on-chain. Hindi nito pinapatunayan na nakarating ang tulong o na verified ang organisasyon.",
      "Labas sa Testnet build na ito ang independent signer custody at totoong bayad sa bangko, card o e-wallet. Kapag may lokal na currency sa Mag-top up o Mag-withdraw, simulation ito kasama ang Stellar test anchor.",
    ],
    privacy: "Privacy", terms: "Mga tuntunin", github: "GitHub",
  },
  id: {
    title: "Docs", back: "Kembali", chip: "Stellar Testnet", onThisPage: "Di halaman ini",
    lead: "Aturan yang bisa dibaca. Bukti yang bisa dicek.",
    intro: "Cara kontrak Salapi menyimpan dan mencairkan dana, alamat kontraknya, dan cara mengeceknya sendiri. Hanya uang uji coba.",
    preview: "Pratinjau desain lokal: data contoh. Tidak ada kontrak yang dibaca atau diubah.",
    howItWorks: "Cara kerja Salapi", transparency: "Transparansi",
    rulesLabel: "Aturan",
    rules: [
      { title: "Cara galang dana dicairkan", link: "Lihat galang dana", href: "/causes", body: [
        "Kontrak menahan donasi tiap galang dana di escrow, dihitung terpisah dari galang dana lain, dalam USDC Testnet: persis jumlah yang kamu masukkan, mulai dari $1. Setiap donasi menyisihkan biaya Salapi 2% dan biaya penggalang 0–5% yang ditetapkan saat peluncuran; sisanya untuk galang dana itu. Angka terkumpul menghitung setiap donasi secara penuh. Di galang dana ini, separuh dari 2% itu masuk ke dana bantuan bencana Salapi.",
        "Pendanaan berakhir saat sisa setelah biaya mencapai target, sedikit setelah angka terkumpul mencapainya, atau saat tenggat lewat atau ditutup lebih awal. Penggalang lalu punya 7 hari untuk mengunggah bukti, dan tiga donatur berbeda dari tahap itu menilainya dalam 7 hari; nilai ketiga menyetujui tahap itu. Semua penilaian dihitung, termasuk bintang 1, dan penilaian ketiga membuka dananya. Kalau buktinya terlihat salah, jangan beri nilai. Laporkan galang dananya. Galang dana bertahap mengulanginya untuk tiap tahap secara berurutan; sebuah tahap dibuka pada tanggal jatuh temponya atau setelah tahap sebelumnya cair, mana yang lebih lambat.",
        "Hanya penggalang yang bisa mengklaim tahap yang disetujui, dengan KYC lulus yang ditandatangani kunci atestasi yang terpasang di kontrak, atau waiver khusus Testnet yang tidak memverifikasi identitas. Di galang dana baru, satu klaim membayar penerima dan 2% untuk Salapi, lalu penggalang mengklaim biayanya di transaksi kedua. Di galang dana sebelumnya, biaya itu dibayar dalam klaim yang sama. Salapi membuka klaim 24 jam setelah nilai ketiga, dan laporan yang masih terbuka tentang galang dana itu menahannya sampai Salapi menutup laporannya, paling lama 23 hari.",
        "Jika bukti atau nilai ketiga terlambat, atau sebuah tahap belum punya KYC lulus maupun waiver dalam 30 hari setelah disetujui, donatur dapat mengklaim kembali seluruh bagiannya dari tahap yang belum cair, termasuk biaya. Setelah refund pertama, galang dana itu tidak bisa mencairkan dana lagi; tahap yang sudah cair tetap dibayar.",
        "Kontrak menyimpan hash SHA-256 dari setiap catatan bukti. Hash yang cocok menunjukkan catatannya tidak berubah sejak diterbitkan. Ini tidak membuktikan bantuan sudah sampai, dan nilai dari donatur bukan audit.",
      ] },
      { title: "Cara dana bantuan bencana membayar", link: "Buka Disaster Vault", href: "/vault", body: [
        "Setiap tahap galang dana yang cair mengirim 1%-nya ke dana bersama untuk bantuan bencana. Guardian menunjuk dua wallet partner yang berbeda dengan dua persetujuan, dan kedua wallet harus menerimanya. Lalu satu guardian mengajukan satu payout yang mengunci 20% saldo saat ini, kedua jumlah, dan kedua wallet. Dua dari tiga guardian menyetujuinya, dan setelah 20 ledger seorang guardian bisa mengirimnya, kecuali dana itu sedang dijeda.",
        "Sebelum transfer apa pun, payout dicek sekali terhadap batas bergulir 20% saldo per 24 jam; lalu kedua wallet dibayar dalam satu transaksi. Kontrak membagi 20% itu sama rata, dan sisa satuan terkecilnya masuk ke wallet kedua. Pembagian lain masih menunggu keputusan produk dan butuh kontrak baru.",
        "Menjeda dan melanjutkan butuh kuorum guardian; 1%-nya tetap masuk saat dijeda. Kontribusi langsung lewat aplikasi ditutup dulu.",
      ] },
      { title: "Kontrak dan pool lama", body: [
        "Sejak 7 Des 2026, galang dana dan donasi baru memakai kontrak USDC. Kontrak galang dana dan bantuan bencana versi XLM Testnet tetap aktif sebagai arsip untuk refund, payout, bukti, dan riwayat. Dana D3 asli menyimpan saldo dan riwayatnya sendiri; tidak ada dana yang dipindah ke v4.",
        "Cause v1 tidak menerima donasi baru; catatan, refund, dan payout-nya tetap ada. Galang dana D4 tetap memakai aturannya: tiga approver yang ditetapkan saat peluncuran, dua di antaranya menyetujui bukti yang sama, bagian kreator 0–10%, dan refund penuh untuk donatur jika tenggat review lewat dengan kurang dari dua persetujuan. Pada galang dana berulang D5, kontribusi mengisi tahap pembayaran terjadwal secara berurutan; tahap yang terdanai penuh cair setelah tanggal jatuh temponya begitu dua dari tiga reviewer menyetujui buktinya, dan setelah tenggat review terakhir donatur bisa mengambil kembali bagian tahap yang belum cair.",
        "Arisan ditutup untuk room baru. Room yang sudah ada tetap memakai aturannya: room bisa ditinggalkan atau dibatalkan sebelum mulai, dan setelah berjalan, uang anggota yang belum menang hanya kembali jika undian macet.",
      ] },
      { title: "Cara jumlah uang diproses", body: [
        "Server memeriksa setiap jumlah dan mengubahnya sekali menjadi satuan on-chain bulat (7 desimal) sebelum dikirim ke Stellar. Tidak ada nilai uang floating-point yang dikirim ke kontrak. USDC dan XLM Testnet tidak punya nilai di dunia nyata.",
        "Kontrak ditulis dalam Rust dengan Soroban SDK 22.",
      ] },
    ],
    contractsLabel: "Kontrak", inUse: "Dipakai sekarang", archive: count => `Arsip · ${count} kontrak`, copied: "Alamat disalin", copyFailed: "Gagal menyalin. Pakai tautan explorer.",
    copyLabel: name => `Salin alamat ${name}`, openLabel: name => `Buka ${name} di Stellar Expert`,
    contracts: {
      causesV5: ["Galang dana · USDC · tarik kapan saja", "Galang dana baru, 2% untuk Salapi"],
      causesUsdc: ["Galang dana · USDC · sebelumnya", "Galang dana sebelumnya dan donasinya"],
      causesSplit: ["Galang dana · USDC", "Galang dana baru, bagian penggalang diklaim terpisah"],
      vaultUsdc: ["Bantuan bencana · USDC", "Bagiannya dari biaya galang dana sebelumnya"],
      tips: ["Tip · USDC", "98% penggalang, 2% Salapi"],
      usernames: ["Username", "Menghubungkan @nama ke wallet"],
      usdc: ["USDC Testnet", "Kontrak token Circle"],
      causesXlm: ["Galang dana · XLM", "Refund, payout, dan riwayat"],
      vaultXlm: ["Bantuan bencana v4 · XLM", "Partner dan riwayat"],
      causesV1: ["Galang dana v1", "Tidak menerima donasi baru"],
      vaultD3: ["Bantuan bencana D3", "Saldo dan riwayat asli"],
      d4: ["Galang dana D4", "Galang dana lama"],
      d5: ["Galang dana berulang D5", "Galang dana berulang lama"],
      arisanRooms: ["Room Arisan", "Hanya room yang sudah ada"],
      arisanScheduled: ["Arisan terjadwal", "Hanya room yang sudah ada"],
      arisanDemo: ["Arisan D2 · reveal 30 dtk", "Demo Instawards Minggu 2"],
      arisanLong: ["Arisan D2 · reveal 24 jam", "Deployment jangka panjang"],
      paluwagan: ["Paluwagan", "Deployment Minggu 2"],
      savings: ["Smart Savings", "Deployment Minggu 2"],
      disasterHero: ["Disaster, satu admin", "Pool pertama, sudah diganti"],
      baseVaultFixed: ["Base vault, diperbaiki", "Uji smoke, tidak dipakai app"],
      baseVaultPreFix: ["Base vault, sebelum perbaikan", "Historis, bukan untuk alur baru"],
    },
    evidenceLabel: "Bukti",
    evidence: {
      release: ["Pencairan galang dana, 20 Des 2026", "$50.22 penerima, $1.08 biaya 2% Salapi"],
      fee: ["Klaim bagian penggalang dana, 20 Des 2026", "$2.70, di transaksinya sendiri"],
      payout: ["Arsip: pencairan XLM, 1 Des 2026", "Tiga donatur, bukti, nilai, pencairan"],
      paths: ["Jalur payout dan aturan refund", "Catatan atestasi Cause v2"],
      log: ["Log bukti deployment", "Hash deploy, setup, dan alur uji"],
      security: ["Kebijakan keamanan", "Trade-off custody dan daftar cek Mainnet"],
    },
    milestones: "Milestone Instawards D1–D5",
    milestonesNote: "Ini arsip uji penerimaan sebelumnya. Arsip ini tidak memverifikasi setiap sesi saat ini.",
    milestone: {
      d1Report: "Minggu 1 · Laporan D1", d1Pr: "Minggu 1 · Pull request D1", d1Tx: "Contoh kontribusi 6,50 PHP",
      d2Report: "Minggu 2 · Laporan commit-reveal D2", d2Normal: "Putaran D2 dengan tiga reveal",
      d2Timeout: "Putaran D2 dengan satu yang tidak reveal", d2Fallback: "Fallback D2 tanpa reveal",
      d3Report: "D3: kontrol, tes, dan status deployment", d3Pr: "Pull request D3 #10",
      d4Report: "D4: bukti pencairan dan refund", d4Pr: "Pull request D4 #11", d4Browser: "Uji browser D4, PR #13",
      d4Payout: "Payout D4 cause #5: 0,05 + 0,95 XLM", d4Causes: "Galang dana D4 (arsip)", d5Causes: "Galang dana berulang D5 (arsip)",
    },
    limitsLabel: "Batasan",
    limits: [
      "Hanya Stellar Testnet. Tidak ada donasi sungguhan, pembayaran fiat, atau dana Mainnet.",
      "Belum ada audit keamanan independen. Aset, penerima biaya, dan kunci atestasi tiap kontrak ditetapkan saat deployment.",
      "Sejak 24 Des 2026, Didit memeriksa kartu identitas dan selfie asli penggalang sebelum galang dana baru dimulai. Galang dana sebelumnya dimulai tanpa pemeriksaan itu, dan pencairannya bisa memakai waiver Testnet, yang tidak memverifikasi identitas. Pemeriksaan yang lolos hanya soal penggalangnya. Itu tidak memverifikasi siapa yang menerima bantuan.",
      "Wallet dikelola Salapi. Tiga wallet penanda tangan tidak berarti tiga organisasi atau pemegang kunci yang independen.",
      "Bukti transaksi menunjukkan apa yang berpindah on-chain. Ini tidak membuktikan bantuan sampai atau memverifikasi organisasi.",
      "Custody penanda tangan independen dan pembayaran sungguhan lewat bank, kartu, atau e-wallet berada di luar build Testnet ini. Kalau Isi saldo atau Tarik dana menawarkan mata uang lokal, itu simulasi bersama Stellar test anchor.",
    ],
    privacy: "Privasi", terms: "Ketentuan", github: "GitHub",
  },
  vi: {
    title: "Tài liệu", back: "Quay lại", chip: "Stellar Testnet", onThisPage: "Trên trang này",
    lead: "Quy tắc đọc được. Bằng chứng kiểm tra được.",
    intro: "Cách các hợp đồng của Salapi giữ và giải ngân tiền, địa chỉ của chúng và cách tự kiểm tra. Chỉ là tiền thử nghiệm.",
    preview: "Bản xem trước thiết kế cục bộ: dữ liệu mẫu. Không hợp đồng nào được đọc hay thay đổi.",
    howItWorks: "Cách Salapi hoạt động", transparency: "Minh bạch",
    rulesLabel: "Quy tắc",
    rules: [
      { title: "Mục đích gây quỹ chi trả thế nào", link: "Xem các mục đích gây quỹ", href: "/causes", body: [
        "Hợp đồng giữ tiền quyên góp của từng mục đích trong escrow, tính riêng với các mục đích khác, bằng USDC Testnet: đúng số tiền bạn nhập, từ $1. Mỗi khoản quyên góp trích phí Salapi 2% và phí người tổ chức 0–5% được đặt khi ra mắt; phần còn lại dành cho mục đích đó. Số đã quyên góp tính đủ mọi khoản. Ở các mục đích này, một nửa của 2% đó vào quỹ cứu trợ thiên tai của Salapi.",
        "Gây quỹ kết thúc khi phần còn lại sau phí đạt mục tiêu, chậm hơn một chút so với số đã quyên góp, hoặc khi hết hạn hay đóng sớm. Người tổ chức có 7 ngày để đăng bằng chứng, và ba người khác nhau đã quyên góp cho giai đoạn đó đánh giá trong 7 ngày; lượt đánh giá thứ ba duyệt giai đoạn đó. Đánh giá nào cũng được tính, kể cả 1 sao, và đánh giá thứ ba sẽ mở khóa số tiền. Nếu bằng chứng có vẻ sai, đừng đánh giá. Hãy báo cáo mục đích gây quỹ đó. Mục đích gây quỹ nhiều giai đoạn lặp lại quy trình này theo thứ tự; một giai đoạn mở vào ngày đến hạn hoặc sau khi giai đoạn trước được giải ngân, tùy mốc nào muộn hơn.",
        "Chỉ người tổ chức mới nhận được giai đoạn đã duyệt, với KYC đạt được ký bởi khóa chứng thực cố định trong hợp đồng, hoặc miễn trừ chỉ dành cho Testnet, vốn không xác minh danh tính. Với mục đích gây quỹ mới, một lần nhận trả cho người thụ hưởng và 2% của Salapi, còn người tổ chức nhận phí trong giao dịch thứ hai. Với các mục đích trước đó, phí được trả trong cùng lần nhận đó. Salapi mở việc nhận tiền 24 giờ sau đánh giá thứ ba; một báo cáo còn mở về mục đích đó sẽ tạm giữ cho đến khi Salapi đóng báo cáo, tối đa 23 ngày.",
        "Nếu bằng chứng hoặc lượt đánh giá thứ ba đến muộn, hoặc một giai đoạn không có KYC đạt hay miễn trừ trong 30 ngày sau khi được duyệt, người quyên góp nhận lại toàn bộ phần của mình ở các giai đoạn chưa giải ngân, kể cả phí. Sau lần hoàn tiền đầu tiên, mục đích gây quỹ đó không thể giải ngân nữa; các giai đoạn đã giải ngân vẫn giữ nguyên.",
        "Hợp đồng lưu hash SHA-256 của mỗi hồ sơ bằng chứng. Hash khớp cho thấy hồ sơ không đổi kể từ khi đăng. Điều đó không chứng minh hỗ trợ đã đến nơi, và đánh giá của người quyên góp không phải là kiểm toán.",
      ] },
      { title: "Quỹ cứu trợ thiên tai chi trả thế nào", link: "Mở Disaster Vault", href: "/vault", body: [
        "Mỗi giai đoạn được giải ngân gửi 1% của nó vào quỹ chung cứu trợ thiên tai. Guardian chỉ định hai ví đối tác khác nhau với hai phê duyệt, và cả hai ví phải chấp nhận. Sau đó một guardian đề xuất một khoản chi khóa 20% số dư hiện tại, cả hai số tiền và cả hai ví. Hai trong ba guardian phê duyệt, và sau 20 ledger một guardian có thể gửi khoản chi, trừ khi quỹ đang tạm dừng.",
        "Trước mọi lần chuyển, khoản chi được kiểm tra một lần với giới hạn 20% số dư trong 24 giờ; sau đó cả hai ví được trả trong một giao dịch. Hợp đồng chia đều 20%, đơn vị nhỏ nhất còn dư thuộc về ví thứ hai. Cách chia khác vẫn là quyết định sản phẩm chưa chốt và sẽ cần hợp đồng mới.",
        "Tạm dừng và tiếp tục cần đủ số guardian; 1% vẫn tiếp tục chuyển vào khi tạm dừng. Tạm đóng nhận đóng góp trực tiếp trong ứng dụng.",
      ] },
      { title: "Hợp đồng và quỹ cũ", body: [
        "Từ 7/12/2026, mục đích gây quỹ và khoản quyên góp mới dùng hợp đồng USDC. Các hợp đồng gây quỹ và cứu trợ thiên tai bằng XLM Testnet vẫn hoạt động như kho lưu trữ cho hoàn tiền, chi trả, bằng chứng và lịch sử. Quỹ D3 ban đầu giữ số dư và lịch sử riêng; không có tiền nào được chuyển sang v4.",
        "Cause v1 không nhận quyên góp mới; hồ sơ, hoàn tiền và chi trả vẫn còn. Mục đích gây quỹ D4 giữ quy tắc riêng: ba người duyệt cố định khi ra mắt, hai người trong số đó duyệt cùng một bằng chứng, phần người tạo 0–10% và hoàn tiền đầy đủ cho người quyên góp nếu hết hạn xét duyệt mà chưa đủ hai phê duyệt. Ở mục đích gây quỹ định kỳ D5, khoản đóng góp lấp đầy các giai đoạn chi trả theo lịch theo thứ tự; giai đoạn đủ vốn được giải ngân sau ngày đến hạn khi hai trong ba người xét duyệt chấp thuận bằng chứng, và sau hạn xét duyệt cuối cùng, người quyên góp có thể lấy lại phần ở các giai đoạn chưa giải ngân.",
        "Arisan đã đóng với room mới. Các room hiện có giữ quy tắc của mình: có thể rời hoặc hủy trước khi room bắt đầu, còn khi đã chạy, thành viên chưa trúng chỉ được trả lại tiền nếu lượt quay bị kẹt.",
      ] },
      { title: "Số tiền được xử lý thế nào", body: [
        "Máy chủ kiểm tra mỗi số tiền và quy đổi một lần sang đơn vị on-chain nguyên (7 chữ số thập phân) trước khi gửi lên Stellar. Không có giá trị tiền dạng số thực dấu phẩy động nào được chuyển vào hợp đồng. USDC và XLM Testnet không có giá trị thực.",
        "Hợp đồng được viết bằng Rust với Soroban SDK 22.",
      ] },
    ],
    contractsLabel: "Hợp đồng", inUse: "Đang dùng", archive: count => `Lưu trữ · ${count} hợp đồng`, copied: "Đã sao chép địa chỉ", copyFailed: "Không sao chép được. Hãy dùng liên kết explorer.",
    copyLabel: name => `Sao chép địa chỉ ${name}`, openLabel: name => `Mở ${name} trên Stellar Expert`,
    contracts: {
      causesV5: ["Gây quỹ · USDC · rút bất cứ lúc nào", "Mục đích mới, 2% cho Salapi"],
      causesUsdc: ["Gây quỹ · USDC · trước đây", "Mục đích trước đây và quyên góp của chúng"],
      causesSplit: ["Gây quỹ · USDC", "Mục đích mới, phí người tổ chức được nhận riêng"],
      vaultUsdc: ["Cứu trợ thiên tai · USDC", "Phần từ phí của các mục đích trước đây"],
      tips: ["Tiền tip · USDC", "98% người tổ chức, 2% Salapi"],
      usernames: ["Tên người dùng", "Liên kết @tên với ví"],
      usdc: ["USDC Testnet", "Hợp đồng token của Circle"],
      causesXlm: ["Gây quỹ · XLM", "Hoàn tiền, chi trả và lịch sử"],
      vaultXlm: ["Cứu trợ thiên tai v4 · XLM", "Đối tác và lịch sử"],
      causesV1: ["Gây quỹ v1", "Không nhận quyên góp mới"],
      vaultD3: ["Cứu trợ thiên tai D3", "Số dư và lịch sử ban đầu"],
      d4: ["Gây quỹ D4", "Mục đích gây quỹ cũ"],
      d5: ["Gây quỹ định kỳ D5", "Gây quỹ định kỳ cũ"],
      arisanRooms: ["Room Arisan", "Chỉ room hiện có"],
      arisanScheduled: ["Arisan theo lịch", "Chỉ room hiện có"],
      arisanDemo: ["Arisan D2 · mở sau 30 giây", "Bản demo Instawards tuần 2"],
      arisanLong: ["Arisan D2 · mở sau 24 giờ", "Bản triển khai chu kỳ dài"],
      paluwagan: ["Paluwagan", "Triển khai tuần 2"],
      savings: ["Smart Savings", "Triển khai tuần 2"],
      disasterHero: ["Disaster, một quản trị viên", "Quỹ đầu tiên, đã được thay"],
      baseVaultFixed: ["Base vault, bản sửa", "Bản smoke test, app không dùng"],
      baseVaultPreFix: ["Base vault, trước bản sửa", "Lịch sử, không dùng cho luồng mới"],
    },
    evidenceLabel: "Bằng chứng",
    evidence: {
      release: ["Giải ngân, 20/12/2026", "$50.22 người nhận, $1.08 phí 2% của Salapi"],
      fee: ["Người tổ chức nhận phí, 20/12/2026", "$2.70, trong giao dịch riêng"],
      payout: ["Lưu trữ: chi trả XLM, 1/12/2026", "Ba người quyên góp, bằng chứng, đánh giá, giải ngân"],
      paths: ["Luồng chi trả và quy tắc hoàn tiền", "Ghi chú chứng thực Cause v2"],
      log: ["Nhật ký bằng chứng triển khai", "Hash triển khai, thiết lập và luồng thử nghiệm"],
      security: ["Chính sách bảo mật", "Đánh đổi về lưu ký và danh sách kiểm tra Mainnet"],
    },
    milestones: "Cột mốc Instawards D1–D5",
    milestonesNote: "Đây là lưu trữ các lần nghiệm thu trước. Chúng không xác minh mọi phiên hiện tại.",
    milestone: {
      d1Report: "Tuần 1 · Báo cáo D1", d1Pr: "Tuần 1 · Pull request D1", d1Tx: "Ví dụ đóng góp 6,50 PHP",
      d2Report: "Tuần 2 · Báo cáo commit-reveal D2", d2Normal: "Vòng D2 có ba lượt reveal",
      d2Timeout: "Vòng D2 có một người không reveal", d2Fallback: "Phương án dự phòng D2 khi không ai reveal",
      d3Report: "D3: kiểm soát, kiểm thử và trạng thái triển khai", d3Pr: "Pull request D3 #10",
      d4Report: "D4: bằng chứng giải ngân và hoàn tiền", d4Pr: "Pull request D4 #11", d4Browser: "Kiểm thử trình duyệt D4, PR #13",
      d4Payout: "Chi trả D4 cause #5: 0,05 + 0,95 XLM", d4Causes: "Gây quỹ D4 (lưu trữ)", d5Causes: "Gây quỹ định kỳ D5 (lưu trữ)",
    },
    limitsLabel: "Giới hạn",
    limits: [
      "Chỉ Stellar Testnet. Không có quyên góp thật, thanh toán fiat hay tiền Mainnet.",
      "Chưa có kiểm toán bảo mật độc lập. Tài sản, nơi nhận phí và khóa chứng thực của mỗi hợp đồng được cố định khi triển khai.",
      "Từ 24 thg 12, 2026, Didit kiểm tra giấy tờ và ảnh selfie thật của người tổ chức trước khi một mục đích gây quỹ mới bắt đầu. Các mục đích trước đó bắt đầu khi chưa có bước này, và việc chi trả của chúng có thể dùng miễn trừ Testnet, vốn không xác minh danh tính. Kết quả đạt chỉ nói về người tổ chức, không xác minh ai nhận được sự giúp đỡ.",
      "Ví do Salapi quản lý. Ba ví ký không có nghĩa là ba tổ chức hay ba người giữ khóa độc lập.",
      "Biên lai cho thấy những gì đã chuyển on-chain. Nó không chứng minh hỗ trợ đã đến nơi hay xác minh tổ chức.",
      "Lưu ký người ký độc lập và thanh toán thật qua ngân hàng, thẻ hoặc ví điện tử nằm ngoài bản Testnet này. Khi Nạp tiền hoặc Rút tiền có loại tiền địa phương, đó là mô phỏng với Stellar test anchor.",
    ],
    privacy: "Quyền riêng tư", terms: "Điều khoản", github: "GitHub",
  },
};

/**
 * What Docs says once new causes are Cause v5 for everyone (SALAPI_CAUSE_V5=default): its rules, a title that says which
 * causes the older rules are for, what the contract before it is now, and what its causes are called once they are not the
 * new ones (`since`: today's words, then those). Every sentence is a rule of contracts/cause-campaign-v5/src/lib.rs, with
 * both of its 1% cuts paid to Salapi, as the deployment opened to everyone has it.
 */
const CAUSE_V5: Record<Locale, { body: string[]; olderTitle: string; split: string; since: [string, string] }> = {
  en: {
    body: [
      "The contract keeps each cause's money apart from every other cause, in Testnet USDC. A gift is the exact amount you enter, from $1, and counts toward the goal in full. Donations stay open until the deadline, also past the goal, unless the organizer pauses or ends them. Launching a cause needs a KYC pass signed by the attestation key fixed in the contract, or the Testnet-only waiver, which verifies no identity.",
      "The organizer can withdraw any amount the cause holds until refunds open, with no donor rating first. Each withdrawal needs Salapi's signed permission, which it does not give while it reviews a report about the cause, and is public on Stellar with its note. It pays 2% to Salapi, holds back the organizer fee of 0 to 5% fixed at launch, and sends the rest to the cause's own wallet. From there it goes to the organizer's exchange account.",
      "A tip pays 2% to Salapi at once, and the contract holds the rest. The organizer can claim held tips and fees only after posting photos of what the money bought. Nobody approves the photos first. While a report about the cause is open, new photos have to wait, for at most 23 days.",
      "Refunds open 60 days after donations end and stay open for one year. Each donor claims their own part of what was never withdrawn, less 2% for Salapi; tips are not refunded. If Salapi stops a cause, refunds open at once for one year with nothing taken off, and the tips and fees still held go back too. The 2% a tip paid to Salapi when it was given is not refunded. What nobody claims within the year, and any tip or fee that photos never opened, goes to Salapi.",
      "The contract stores a SHA-256 hash of each proof record. A matching hash shows the record has not changed since it was published. It does not prove aid was delivered.",
    ],
    olderTitle: "How causes with three ratings pay out",
    split: "Causes with three ratings, organizer fee claimed apart",
    since: ["On new causes", "On causes launched since 20 Dec 2026"],
  },
  tl: {
    body: [
      "Hiwalay na iniingatan ng contract ang pera ng bawat cause, sa Testnet USDC. Ang donation ay eksaktong halagang inilagay mo, simula $1, at buo itong binibilang sa goal. Bukas ang donations hanggang deadline, kahit lampas na sa goal, maliban kung i-pause o tapusin ito ng organizer. Para makapag-launch ng cause, kailangan ng KYC pass na pinirmahan ng attestation key na naka-fix sa contract, o ang Testnet-only waiver na walang vine-verify na identity.",
      "Puwedeng i-withdraw ng organizer ang anumang halagang nasa cause hanggang magbukas ang refund, nang walang rating ng donor muna. Kailangan ng bawat withdrawal ang signed na pahintulot ng Salapi, na hindi nito ibinibigay habang nire-review ang isang report tungkol sa cause, at public ito sa Stellar kasama ang note. 2% nito ang napupunta sa Salapi, naka-hold muna ang 0 hanggang 5% na organizer fee na naka-set pag-launch, at ang matitira ay napupunta sa sariling wallet ng cause. Mula roon, ipinapadala ito sa exchange account ng organizer.",
      "Sa tip, 2% agad ang napupunta sa Salapi, at hawak ng contract ang matitira. Makukuha lang ng organizer ang naka-hold na tips at fee pagka-post ng photos ng nabili ng pera. Walang nag-a-approve ng photos bago i-post. Habang bukas ang isang report tungkol sa cause, kailangang maghintay ang bagong photos, hanggang 23 araw.",
      "Magbubukas ang refund 60 araw matapos magsara ang donations at bukas ito nang isang taon. Bawat donor ang kukuha ng sarili niyang parte sa hindi na-withdraw, bawas ang 2% para sa Salapi; hindi nare-refund ang tips. Kung itinigil ng Salapi ang isang cause, magbubukas agad ang refund nang isang taon na walang bawas, at maibabalik din ang tips at fee na naka-hold pa. Hindi nare-refund ang 2% na ibinayad ng tip sa Salapi noong ibinigay ito. Ang hindi nakuha sa loob ng isang taon, at ang tip o fee na hindi nabuksan ng photos, ay mapupunta sa Salapi.",
      "Nag-iimbak ang contract ng SHA-256 hash ng bawat proof record. Kapag tugma ang hash, hindi nabago ang record mula nang i-publish. Hindi nito pinapatunayan na nakarating ang tulong.",
    ],
    olderTitle: "Paano nagbabayad ang mga cause na may tatlong rating",
    split: "Mga cause na may tatlong rating, hiwalay na kinukuha ang organizer fee",
    since: ["Sa mga bagong cause", "Sa mga cause na na-launch mula 20 Dis 2026"],
  },
  id: {
    body: [
      "Kontrak menyimpan uang tiap galang dana terpisah dari galang dana lain, dalam USDC Testnet. Donasi masuk persis sejumlah yang kamu masukkan, mulai dari $1, dan dihitung utuh ke target. Donasi dibuka sampai tenggat, juga setelah target tercapai, kecuali penggalang menjeda atau mengakhirinya. Untuk meluncurkan galang dana dibutuhkan KYC lulus yang ditandatangani kunci atestasi yang terpasang di kontrak, atau waiver khusus Testnet yang tidak memverifikasi identitas.",
      "Penggalang bisa menarik berapa pun uang yang ada di galang dana itu sampai refund dibuka, tanpa penilaian donatur lebih dulu. Setiap penarikan butuh izin bertanda tangan dari Salapi, yang tidak diberikan selama Salapi memeriksa laporan tentang galang dana itu, dan terbuka di Stellar beserta catatannya. Sebanyak 2% masuk ke Salapi, biaya penggalang 0 sampai 5% yang ditetapkan saat peluncuran ditahan dulu, dan sisanya masuk ke wallet galang dana itu sendiri. Dari sana uangnya dikirim ke akun exchange penggalang.",
      "Dari sebuah tip, 2% langsung masuk ke Salapi dan kontrak menahan sisanya. Penggalang baru bisa mengklaim tip dan biaya yang ditahan setelah mengunggah foto hasil belanjanya. Tidak ada yang menyetujui foto itu lebih dulu. Selama laporan tentang galang dana itu masih terbuka, foto baru harus menunggu, paling lama 23 hari.",
      "Refund dibuka 60 hari setelah donasi berakhir dan berlaku satu tahun. Setiap donatur mengklaim sendiri bagiannya dari uang yang tidak pernah ditarik, dikurangi 2% untuk Salapi; tip tidak di-refund. Kalau Salapi menghentikan sebuah galang dana, refund langsung dibuka selama satu tahun tanpa potongan, dan tip serta biaya yang masih ditahan ikut kembali. Potongan 2% untuk Salapi saat tip diberikan tidak di-refund. Yang tidak diklaim dalam setahun, serta tip atau biaya yang tidak pernah dibuka oleh foto, masuk ke Salapi.",
      "Kontrak menyimpan hash SHA-256 dari setiap catatan bukti. Hash yang cocok menunjukkan catatannya tidak berubah sejak diterbitkan. Ini tidak membuktikan bantuan sudah sampai.",
    ],
    olderTitle: "Cara galang dana dengan tiga penilaian dicairkan",
    split: "Galang dana dengan tiga penilaian, bagian penggalang diklaim terpisah",
    since: ["Di galang dana baru", "Di galang dana yang diluncurkan sejak 20 Des 2026"],
  },
  vi: {
    body: [
      "Hợp đồng giữ tiền của từng mục đích gây quỹ tách riêng với các mục đích khác, bằng USDC Testnet. Khoản quyên góp là đúng số tiền bạn nhập, từ $1, và được tính trọn vào mục tiêu. Việc quyên góp mở đến hết hạn, kể cả khi đã vượt mục tiêu, trừ khi người tổ chức tạm dừng hoặc kết thúc. Muốn ra mắt mục đích gây quỹ cần có KYC đạt được ký bởi khóa chứng thực cố định trong hợp đồng, hoặc miễn trừ chỉ dành cho Testnet, vốn không xác minh danh tính.",
      "Người tổ chức có thể rút bất kỳ số tiền nào mục đích đang giữ cho đến khi mở hoàn tiền, không cần đánh giá của người quyên góp trước. Mỗi lần rút cần sự cho phép có chữ ký của Salapi, vốn không được cấp khi Salapi đang xem xét một báo cáo về mục đích đó, và được công khai trên Stellar kèm ghi chú. Trong đó 2% trả cho Salapi, phí người tổ chức 0 đến 5% được đặt khi ra mắt được giữ lại, và phần còn lại vào ví riêng của mục đích đó. Từ đó tiền được chuyển đến tài khoản sàn giao dịch của người tổ chức.",
      "Một khoản tip trả ngay 2% cho Salapi, và hợp đồng giữ phần còn lại. Người tổ chức chỉ nhận được tip và phí đang giữ sau khi đăng ảnh những gì đã mua. Không ai duyệt ảnh trước. Khi một báo cáo về mục đích đó còn mở, ảnh mới phải chờ, tối đa 23 ngày.",
      "Việc hoàn tiền mở 60 ngày sau khi kết thúc quyên góp và kéo dài một năm. Mỗi người quyên góp tự nhận phần của mình trong số tiền chưa bao giờ được rút, trừ 2% cho Salapi; tip không được hoàn lại. Nếu Salapi dừng một mục đích gây quỹ, việc hoàn tiền mở ngay trong một năm mà không trừ gì, và tip cùng phí còn đang giữ cũng được trả lại. Khoản 2% Salapi đã thu khi tip được gửi thì không được hoàn lại. Phần không ai nhận trong một năm, và tip hoặc phí chưa từng được ảnh mở khóa, sẽ thuộc về Salapi.",
      "Hợp đồng lưu hash SHA-256 của mỗi hồ sơ bằng chứng. Hash khớp cho thấy hồ sơ không đổi kể từ khi đăng. Điều đó không chứng minh hỗ trợ đã đến nơi.",
    ],
    olderTitle: "Mục đích gây quỹ cần ba đánh giá chi trả thế nào",
    split: "Mục đích cần ba đánh giá, phí người tổ chức được nhận riêng",
    since: ["Với mục đích gây quỹ mới", "Với mục đích gây quỹ ra mắt từ 20/12/2026"],
  },
};

/** `causeV5`: Docs lists Cause v5 among the contracts in use, so it also tells its rules. While the Disaster Vault is
 *  hidden, Docs does not explain how it pays out. */
export function docsCopy(locale: Locale, causeV5 = false, vaultHidden = VAULT_HIDDEN): DocsCopy {
  const all = COPY[locale] ?? COPY.en;
  const copy = { ...all, rules: all.rules.filter(rule => !("href" in rule && hiddenVaultRoute(rule.href, vaultHidden))) };
  if (!causeV5) return copy;
  const { body, olderTitle, split, since: [today, since] } = CAUSE_V5[locale] ?? CAUSE_V5.en;
  const [causes, ...rest] = copy.rules;
  return { ...copy, rules: [{ ...causes, body }, { title: olderTitle, body: causes.body.map(text => text.replace(today, since)) }, ...rest],
    contracts: { ...copy.contracts, causesSplit: [copy.contracts.causesSplit[0], split] } };
}
