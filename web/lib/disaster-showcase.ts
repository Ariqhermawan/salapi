import type { Locale } from "./i18n/config";

/**
 * Row I (owner, 13 Dec 2026): two seeded Cause v3 disaster causes are shown as an illustration of real disasters, so
 * people can picture how the Disaster Vault helps. Owner decision: a display layer only. The causes, their donors and
 * every amount stay as they are on Stellar; only what the app shows over them changes (title, story, place, photos, a
 * video, news and two aid groups), and every screen that shows the extras labels them "Illustration · Testnet".
 *
 * A showcase is known by its cause contract, its campaign id AND the English title on chain (as
 * lib/i18n/cause-seed-content.ts knows a seeded cause), so a later cause that reuses the id keeps its own content.
 *
 * 22 Dec 2026: the two v3 causes closed on 21 Dec, so the same two disasters have new causes on Cause v4, written for them
 * from the start. A list of disasters shows each one once, by its newer cause (`oncePerDisaster`); the v3 causes keep
 * their pages, with their own state.
 *
 * Photos and videos are free to reuse (Wikimedia Commons, CC0, CC BY 4.0 or public domain; credits below). News photos
 * are not copied: each news item links to its article. The aid groups are real organisations, shown with facts from
 * their own websites; they are not Salapi partners and have not been invited or paid.
 */

type Text = Readonly<{ title: string; summary: string; story: string; location: string; short: string }>;

/** `date`: the day it was published, ISO ("2026-08-10"), drawn in the viewer's language (components/vault/DisasterShowcase.tsx `NewsDay`).
 *  `logo`: the publisher's own favicon, kept in /public/news-outlets (scripts/showcase-news-from-url.mts makes the entry
 *  from a pasted link); `mark` and `tone` draw a letter mark where there is none. */
export type ShowcaseNews = Readonly<{ outlet: string; mark: string; tone: string; logo?: string; date: string; headline: string; url: string }>;

export type AidGroup = Readonly<{
  slug: AidGroupSlug;
  name: string;
  logo: string;
  website: string;
  /** A street address from the group's own site, or null where only its city is known. */
  address: string | null;
  city: string;
  mapsQuery: string;
  /** Its own published work on this disaster, when there is one. */
  work: Readonly<{ headline: string; url: string; date: string }> | null;
  /** One line under its name on a disaster page. */
  line: Readonly<Record<Locale, string>>;
  about: Readonly<Record<Locale, string>>;
}>;

export type DisasterShowcase = Readonly<{
  routeId: `v3-${number}` | `v4-${number}`;
  /** The disaster itself: two causes for one disaster share it. */
  disaster: "karhutla-kalbar-2026" | "tsunami-aceh-2004";
  /** The cause's English title on chain; the layer shows only while the chain still holds exactly it. */
  chainTitle: string;
  text: Readonly<Record<Locale, Text>>;
  /** "Forest and land fires · 2026" over the news card. */
  tag: Readonly<Record<Locale, string>>;
  /** A disaster from years ago (the 2004 tsunami): its appeal is open, but it is never "Happening now". */
  past: boolean;
  video: Readonly<{ src: string; poster: string; position: string; label: string }>;
  /** A wide photo (one of `photos`) for a short banner: the web Home's Happening now card. */
  banner: Readonly<{ src: string; position: string }>;
  photos: ReadonlyArray<Readonly<{ src: string; alt: string }>>;
  credit: string;
  news: readonly [ShowcaseNews, ShowcaseNews];
  groups: readonly [AidGroupSlug, AidGroupSlug];
}>;

/** The USDC Testnet contracts these causes live on, by route prefix (lib/server/stellar.ts CONTRACTS). */
export const SHOWCASE_CONTRACTS = {
  v3: "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH",
  v4: "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55",
} as const;

const CNN = { outlet: "CNN Indonesia", mark: "CNN", tone: "#cc0000", logo: "/news-outlets/cnnindonesia-com.png" } as const;

export const AID_GROUPS = {
  "dompet-dhuafa": {
    slug: "dompet-dhuafa", name: "Dompet Dhuafa", logo: "/aid-groups/dompet-dhuafa.png", website: "https://www.dompetdhuafa.org",
    address: "Jl. Warung Jati Barat No. 14, Jakarta Selatan 12540, Indonesia", city: "Jakarta Selatan",
    mapsQuery: "Dompet Dhuafa, Jl. Warung Jati Barat No. 14, Jakarta Selatan",
    work: { headline: "DMC helps overcome forest and land fires in West Kalimantan", url: "https://www.dompetdhuafa.org/?p=50683", date: "2024-07-29" },
    line: {
      en: "Its disaster team put out land fires in West Kalimantan",
      tl: "Pinatay ng disaster team nito ang mga sunog sa lupa sa West Kalimantan",
      id: "Tim bencananya ikut memadamkan kebakaran lahan di Kalimantan Barat",
      vi: "Đội ứng phó thiên tai của tổ chức đã dập cháy đất ở Tây Kalimantan",
    },
    about: {
      en: "An Indonesian zakat and humanitarian foundation. Its Disaster Management Center helped put out forest and land fires in West Kalimantan.",
      tl: "Isang Indonesian na zakat at humanitarian foundation. Tumulong ang Disaster Management Center nito na patayin ang mga sunog sa gubat at lupa sa West Kalimantan.",
      id: "Lembaga zakat dan kemanusiaan Indonesia. Disaster Management Center-nya ikut memadamkan kebakaran hutan dan lahan di Kalimantan Barat.",
      vi: "Một quỹ zakat và nhân đạo của Indonesia. Trung tâm Quản lý Thiên tai của quỹ đã giúp dập cháy rừng và đất ở Tây Kalimantan.",
    },
  },
  "pmi-kalbar": {
    slug: "pmi-kalbar", name: "PMI Kalimantan Barat", logo: "/aid-groups/pmi.png", website: "https://www.pmi.or.id",
    address: null, city: "Pontianak", mapsQuery: "PMI Provinsi Kalimantan Barat, Pontianak",
    work: { headline: "Layanan Kesehatan Gratis untuk Warga Terdampak Karhutla", url: "https://health.detik.com/fotohealth/d-8672399/layanan-kesehatan-gratis-untuk-warga-terdampak-karhutla", date: "2026-09-21" },
    line: {
      en: "Free health checks for haze-hit residents, Sep 2026",
      tl: "Libreng health check para sa mga residenteng tinamaan ng usok, Set 2026",
      id: "Layanan kesehatan gratis untuk warga terdampak asap, Sep 2026",
      vi: "Khám sức khỏe miễn phí cho người dân bị ảnh hưởng bởi khói mù, 9/2026",
    },
    about: {
      en: "The Indonesian Red Cross in West Kalimantan, based in Pontianak. In September 2026 it ran free health checks for residents hit by the haze.",
      tl: "Ang Indonesian Red Cross sa West Kalimantan, nakabase sa Pontianak. Noong Setyembre 2026, nagbigay ito ng libreng health check sa mga residenteng tinamaan ng usok.",
      id: "Palang Merah Indonesia di Kalimantan Barat, berkantor di Pontianak. Pada September 2026 PMI membuka layanan kesehatan gratis untuk warga terdampak asap.",
      vi: "Hội Chữ thập đỏ Indonesia tại Tây Kalimantan, đặt tại Pontianak. Tháng 9/2026, hội đã khám sức khỏe miễn phí cho người dân bị ảnh hưởng bởi khói mù.",
    },
  },
  "mdmc": {
    slug: "mdmc", name: "MDMC Muhammadiyah", logo: "/aid-groups/mdmc.png", website: "https://mdmc.or.id",
    address: "Jalan KH. Ahmad Dahlan No. 103, Yogyakarta 55262, Indonesia", city: "Yogyakarta",
    mapsQuery: "MDMC Muhammadiyah, Jalan KH. Ahmad Dahlan No. 103, Yogyakarta", work: null,
    line: {
      en: "Its disaster work grew out of the 2004 Aceh tsunami",
      tl: "Nagsimula ang gawain nito sa sakuna mula sa tsunami sa Aceh noong 2004",
      id: "Kerja kebencanaannya berawal dari tsunami Aceh 2004",
      vi: "Công tác cứu trợ thiên tai của tổ chức bắt đầu từ trận sóng thần Aceh năm 2004",
    },
    about: {
      en: "Muhammadiyah Disaster Management Center, the disaster response arm of Muhammadiyah, one of Indonesia's largest Islamic organisations.",
      tl: "Ang Muhammadiyah Disaster Management Center, ang sangay sa pagtugon sa sakuna ng Muhammadiyah, isa sa pinakamalalaking Islamic organization sa Indonesia.",
      id: "Muhammadiyah Disaster Management Center, lembaga penanggulangan bencana milik Muhammadiyah, salah satu organisasi Islam terbesar di Indonesia.",
      vi: "Trung tâm Quản lý Thiên tai Muhammadiyah, bộ phận ứng phó thiên tai của Muhammadiyah, một trong những tổ chức Hồi giáo lớn nhất Indonesia.",
    },
  },
  "pmi-aceh": {
    slug: "pmi-aceh", name: "PMI Aceh", logo: "/aid-groups/pmi.png", website: "https://www.pmi.or.id",
    address: null, city: "Banda Aceh", mapsQuery: "PMI Provinsi Aceh, Banda Aceh", work: null,
    line: {
      en: "Indonesian Red Cross, Aceh chapter",
      tl: "Indonesian Red Cross, sangay sa Aceh",
      id: "Palang Merah Indonesia, Provinsi Aceh",
      vi: "Hội Chữ thập đỏ Indonesia, chi hội Aceh",
    },
    about: {
      en: "The Indonesian Red Cross in Aceh, based in Banda Aceh.",
      tl: "Ang Indonesian Red Cross sa Aceh, nakabase sa Banda Aceh.",
      id: "Palang Merah Indonesia di Aceh, berkantor di Banda Aceh.",
      vi: "Hội Chữ thập đỏ Indonesia tại Aceh, đặt tại Banda Aceh.",
    },
  },
} as const satisfies Record<string, Omit<AidGroup, "slug"> & { slug: string }>;

export type AidGroupSlug = keyof typeof AID_GROUPS;

const FIRES = "/disasters/karhutla-kalbar-2026";
const TSUNAMI = "/disasters/tsunami-aceh-2004";

const [HAZE_V3, TSUNAMI_V3]: readonly [DisasterShowcase, DisasterShowcase] = [
  {
    routeId: "v3-6",
    disaster: "karhutla-kalbar-2026",
    chainTitle: "Tarps, rice and water for 60 storm-hit families in Guiuan",
    text: {
      en: {
        title: "Masks and clean water for families in the West Kalimantan haze",
        summary: "Forest and peat fires burned across West Kalimantan this dry season, and haze hung over Pontianak for weeks.",
        story: "Forest and peat fires burned across West Kalimantan this dry season, from Laman Satong in Ketapang to the hills behind Sukadana, and haze hung over Pontianak and Kubu Raya through August and September.\n\nCNN Indonesia counted 107 thousand hectares burned across Indonesia by August. Gifts here buy N95 masks, eye drops and clean drinking water for families near the fires, handed out by the two aid groups below.",
        location: "West Kalimantan, Indonesia", short: "Forest fires",
      },
      tl: {
        title: "Mask at malinis na tubig para sa mga pamilya sa usok sa West Kalimantan",
        summary: "Nasunog ang mga gubat at peatland sa buong West Kalimantan ngayong tag-init, at ilang linggong nababalot ng usok ang Pontianak.",
        story: "Nasunog ang mga gubat at peatland sa buong West Kalimantan ngayong tag-init, mula Laman Satong sa Ketapang hanggang sa mga burol sa likod ng Sukadana, at nababalot ng usok ang Pontianak at Kubu Raya buong Agosto at Setyembre.\n\nAyon sa CNN Indonesia, 107 libong ektarya na ang nasunog sa buong Indonesia hanggang Agosto. Ang mga donasyon dito ay pambili ng N95 mask, eye drops at malinis na inuming tubig para sa mga pamilyang malapit sa sunog, na ipinamimigay ng dalawang aid group sa ibaba.",
        location: "West Kalimantan, Indonesia", short: "Sunog sa gubat",
      },
      id: {
        title: "Masker dan air bersih untuk keluarga di tengah kabut asap Kalimantan Barat",
        summary: "Kebakaran hutan dan lahan gambut melanda Kalimantan Barat musim kemarau ini, dan kabut asap menyelimuti Pontianak berminggu-minggu.",
        story: "Kebakaran hutan dan lahan gambut melanda Kalimantan Barat musim kemarau ini, dari Laman Satong di Ketapang sampai perbukitan di belakang Sukadana, dan kabut asap menyelimuti Pontianak dan Kubu Raya sepanjang Agustus dan September.\n\nCNN Indonesia mencatat 107 ribu hektare lahan terbakar di seluruh Indonesia hingga Agustus. Donasi di sini membeli masker N95, obat tetes mata, dan air minum bersih untuk keluarga di dekat titik api, dibagikan oleh dua lembaga bantuan di bawah.",
        location: "Kalimantan Barat, Indonesia", short: "Karhutla",
      },
      vi: {
        title: "Khẩu trang và nước sạch cho các gia đình giữa khói mù Tây Kalimantan",
        summary: "Cháy rừng và đất than bùn lan khắp Tây Kalimantan mùa khô này, và khói mù bao phủ Pontianak nhiều tuần liền.",
        story: "Cháy rừng và đất than bùn lan khắp Tây Kalimantan mùa khô này, từ Laman Satong ở Ketapang đến những ngọn đồi phía sau Sukadana, và khói mù bao phủ Pontianak và Kubu Raya suốt tháng Tám và tháng Chín.\n\nCNN Indonesia ghi nhận 107 nghìn héc-ta đã bị cháy trên khắp Indonesia tính đến tháng Tám. Tiền ủng hộ ở đây dùng để mua khẩu trang N95, thuốc nhỏ mắt và nước uống sạch cho các gia đình gần đám cháy, do hai tổ chức cứu trợ bên dưới phân phát.",
        location: "Tây Kalimantan, Indonesia", short: "Cháy rừng",
      },
    },
    tag: { en: "Forest and land fires · 2026", tl: "Sunog sa gubat at lupa · 2026", id: "Kebakaran hutan dan lahan · 2026", vi: "Cháy rừng và đất · 2026" },
    past: false,
    video: { src: `${FIRES}/video.mp4`, poster: `${FIRES}/poster.jpg`, position: "50% 86%", label: "Pontianak under haze, 26 Aug 2026" },
    banner: { src: `${FIRES}/photo-3.jpg`, position: "50% 62%" },
    photos: [
      { src: `${FIRES}/photo-1.jpg`, alt: "Land on fire in Sukadana, 27 Sep 2026" },
      { src: `${FIRES}/photo-2.jpg`, alt: "Bukit Peramas burning behind houses, Sukadana, 15 Sep 2026" },
      { src: `${FIRES}/photo-3.jpg`, alt: "Wildfire in Laman Satong, Ketapang, 6 Sep 2026" },
      { src: `${FIRES}/photo-4.jpg`, alt: "ASRI team in a burned area, 14 Sep 2026" },
      { src: `${FIRES}/photo-5.jpg`, alt: "Haze on the Kapuas 1 toll road, Pontianak, 10 Sep 2026" },
      { src: `${FIRES}/photo-6.jpg`, alt: "Traffic on the Kapuas 1 bridge in haze, 5 Sep 2026" },
      { src: `${FIRES}/photo-7.jpg`, alt: "Haze on Jalan Perdamaian, Pontianak, 31 Aug 2026" },
      { src: `${FIRES}/photo-8.jpg`, alt: "Haze in Kubu Raya, 6 Sep 2026" },
    ],
    credit: "Video and photos from Wikimedia Commons. CC0: Mie Kuah Kaldu (video), Zahwa Huwaidah, Katekuchan, Wayne riiney, Lulalull, Mx.Vain and one unnamed author. CC BY 4.0: Yayasan ASRI.",
    news: [
      { ...CNN, date: "2026-08-10", headline: "Karhutla di Indonesia Capai 107 Ribu Hektare hingga Agustus 2026",
        url: "https://www.cnnindonesia.com/nasional/20260810155105-20-1390678/karhutla-di-indonesia-capai-107-ribu-hektare-hingga-agustus-2026" },
      { outlet: "detikHealth", mark: "d", tone: "#1a5fb4", logo: "/news-outlets/health-detik-com.png", date: "2026-09-21", headline: "Layanan Kesehatan Gratis untuk Warga Terdampak Karhutla",
        url: "https://health.detik.com/fotohealth/d-8672399/layanan-kesehatan-gratis-untuk-warga-terdampak-karhutla" },
    ],
    groups: ["dompet-dhuafa", "pmi-kalbar"],
  },
  {
    routeId: "v3-5",
    disaster: "tsunami-aceh-2004",
    chainTitle: "Mud clean-up kits for 40 homes after a flash flood in Garut",
    text: {
      en: {
        title: "Aceh tsunami, 26 Dec 2004: shelter and clean water for coastal families",
        summary: "On 26 December 2004 a tsunami struck Banda Aceh and the west coast of Aceh.",
        story: "On 26 December 2004 a huge earthquake off Sumatra sent a tsunami into Banda Aceh and the west coast of Aceh. CNN Indonesia puts the death toll in Indonesia at no fewer than 160,000, and Aceh had no tsunami warning system then.\n\nThis page uses that day, 22 years on, to show how donations would answer a disaster like it: tarps, clean water and family kits for coastal families, through the two aid groups below.",
        location: "Banda Aceh, Aceh, Indonesia", short: "Tsunami Aceh",
      },
      tl: {
        title: "Tsunami sa Aceh, 26 Dis 2004: silungan at malinis na tubig para sa mga pamilya sa baybayin",
        summary: "Noong 26 Disyembre 2004, tinamaan ng tsunami ang Banda Aceh at ang kanlurang baybayin ng Aceh.",
        story: "Noong 26 Disyembre 2004, isang malakas na lindol sa laot ng Sumatra ang nagpadala ng tsunami sa Banda Aceh at sa kanlurang baybayin ng Aceh. Ayon sa CNN Indonesia, hindi bababa sa 160,000 ang nasawi sa Indonesia, at wala pang tsunami warning system ang Aceh noon.\n\nGinagamit ng page na ito ang araw na iyon, 22 taon na ang nakalipas, para ipakita kung paano tutugon ang mga donation sa ganitong sakuna: tarpaulin, malinis na tubig at family kit para sa mga pamilya sa baybayin, sa pamamagitan ng dalawang aid group sa ibaba.",
        location: "Banda Aceh, Aceh, Indonesia", short: "Tsunami sa Aceh",
      },
      id: {
        title: "Tsunami Aceh, 26 Des 2004: tempat berteduh dan air bersih untuk keluarga pesisir",
        summary: "Pada 26 Desember 2004 tsunami menerjang Banda Aceh dan pantai barat Aceh.",
        story: "Pada 26 Desember 2004 gempa besar di lepas pantai Sumatra memicu tsunami yang menerjang Banda Aceh dan pantai barat Aceh. CNN Indonesia mencatat korban meninggal di Indonesia sedikitnya 160 ribu orang, dan saat itu Aceh belum punya sistem peringatan dini tsunami.\n\nHalaman ini memakai hari itu, 22 tahun kemudian, untuk menunjukkan cara donasi menjawab bencana serupa: terpal, air bersih, dan paket keluarga untuk warga pesisir, lewat dua lembaga bantuan di bawah.",
        location: "Banda Aceh, Aceh, Indonesia", short: "Tsunami Aceh",
      },
      vi: {
        title: "Sóng thần Aceh, 26/12/2004: chỗ trú và nước sạch cho các gia đình ven biển",
        summary: "Ngày 26 tháng 12 năm 2004, sóng thần đổ vào Banda Aceh và bờ biển phía tây Aceh.",
        story: "Ngày 26 tháng 12 năm 2004, một trận động đất lớn ngoài khơi Sumatra đã tạo ra sóng thần đổ vào Banda Aceh và bờ biển phía tây Aceh. Theo CNN Indonesia, số người chết ở Indonesia không dưới 160.000, và khi đó Aceh chưa có hệ thống cảnh báo sóng thần.\n\nTrang này dùng ngày hôm đó, 22 năm sau, để cho thấy tiền quyên góp sẽ ứng phó với một thảm họa như vậy ra sao: bạt, nước sạch và bộ đồ dùng gia đình cho các gia đình ven biển, qua hai tổ chức cứu trợ bên dưới.",
        location: "Banda Aceh, Aceh, Indonesia", short: "Sóng thần Aceh",
      },
    },
    tag: { en: "Past disaster · 2004", tl: "Nakaraang sakuna · 2004", id: "Bencana masa lalu · 2004", vi: "Thảm họa trong quá khứ · 2004" },
    past: true,
    banner: { src: `${TSUNAMI}/photo-3.jpg`, position: "center" },
    video: { src: `${TSUNAMI}/video.mp4`, poster: `${TSUNAMI}/photo-2.jpg`, position: "center",
      label: "How the 2004 tsunami spread across the Indian Ocean (USGS simulation)" },
    photos: [
      { src: `${TSUNAMI}/photo-1.jpg`, alt: "Downtown Banda Aceh after the tsunami, Jan 2005" },
      { src: `${TSUNAMI}/photo-2.jpg`, alt: "Banda Aceh from the air, three weeks after the tsunami" },
      { src: `${TSUNAMI}/photo-3.jpg`, alt: "A large boat among the rubble, Banda Aceh, Jan 2005" },
      { src: `${TSUNAMI}/photo-4.jpg`, alt: "Fishing boats thrown ashore, Banda Aceh, Jan 2005" },
      { src: `${TSUNAMI}/photo-5.jpg`, alt: "A mosque left standing, Banda Aceh, Jan 2005" },
      { src: `${TSUNAMI}/photo-6.jpg`, alt: "Banda Aceh after the tsunami, 14 Jan 2005" },
      { src: `${TSUNAMI}/photo-7.jpg`, alt: "People of Banda Aceh rebuilding, 14 Jan 2005" },
      { src: `${TSUNAMI}/photo-8.jpg`, alt: "Children help unload relief supplies near Banda Aceh, Jan 2005" },
    ],
    credit: "Video and photos from Wikimedia Commons, all public domain: USGS (tsunami simulation and mosque photo) and the U.S. Navy (Banda Aceh, Jan 2005).",
    news: [
      { ...CNN, date: "2024-12-23", headline: "20 Tahun Tsunami Aceh: Tragedi Kelam dan Pelajaran Mahal dari Bencana",
        url: "https://www.cnnindonesia.com/nasional/20241223133132-20-1180262/20-tahun-tsunami-aceh-tragedi-kelam-dan-pelajaran-mahal-dari-bencana" },
      { outlet: "ReliefWeb · UN OCHA", mark: "RW", tone: "#0b6e99", logo: "/news-outlets/reliefweb-int.png", date: "2024-12-23", headline: "Indian Ocean tsunami 20 years on: communities have bounced back",
        url: "https://reliefweb.int/report/indonesia/indian-ocean-tsunami-20-years-destruction-was-nuclear-weapon-communities-have-bounced-back" },
    ],
    groups: ["mdmc", "pmi-aceh"],
  },
];

/** The same disaster on its Cause v4 cause, which carries the English title itself and tells its own story: the plan its
 *  Budget adds up to. The rest (photos, clip, news, aid groups) is the illustration above. */
function onV4(earlier: DisasterShowcase, routeId: `v4-${number}`, story: Readonly<Record<Locale, string>>): DisasterShowcase {
  const text = (locale: Locale) => ({ ...earlier.text[locale], story: story[locale] });
  return { ...earlier, routeId, chainTitle: earlier.text.en.title, text: { en: text("en"), tl: text("tl"), id: text("id"), vi: text("vi") } };
}

/** The newer cause of a disaster first (`oncePerDisaster`), and a disaster of today before a past one. The English stories
 *  are the ones published with the causes, but they name donations, not the Vault (hidden, 24 Dec 2026). */
export const DISASTER_SHOWCASES: readonly DisasterShowcase[] = [
  onV4(HAZE_V3, "v4-2", {
    en: "Forest and peat fires burned across West Kalimantan this dry season, from Laman Satong in Ketapang to the hills behind Sukadana, and haze hung over Pontianak and Kubu Raya through August and September.\n\nCNN Indonesia counted 107 thousand hectares burned across Indonesia by August. Gifts here buy N95 masks, eye drops and clean drinking water for families near the fires.\n\nFor each of 60 families, a pack has a box of N95 masks ($6), eye drops ($4) and two 19-litre water refills ($5). That is $15 per family, or $900 for 60 families. Transport from Pontianak costs $100. Total $1,000.\n\nProof: the store receipts, the transport receipt and photos of the handover, with children's faces blurred.",
    tl: "Nasunog ang mga gubat at peatland sa buong West Kalimantan ngayong tag-init, mula Laman Satong sa Ketapang hanggang sa mga burol sa likod ng Sukadana, at nababalot ng usok ang Pontianak at Kubu Raya buong Agosto at Setyembre.\n\nAyon sa CNN Indonesia, 107 libong ektarya na ang nasunog sa buong Indonesia hanggang Agosto. Ang mga donasyon dito ay pambili ng N95 mask, eye drops at malinis na inuming tubig para sa mga pamilyang malapit sa sunog.\n\nPara sa bawat isa sa 60 pamilya, may isang kahon ng N95 mask ($6), eye drops ($4) at dalawang refill ng 19-litrong tubig ($5) ang isang pack. $15 iyon bawat pamilya, o $900 para sa 60 pamilya. $100 ang biyahe mula Pontianak. Kabuuan: $1,000.\n\nPatunay: ang mga resibo ng tindahan, ang resibo ng biyahe at mga litrato ng pamimigay, na naka-blur ang mukha ng mga bata.",
    id: "Kebakaran hutan dan lahan gambut melanda Kalimantan Barat musim kemarau ini, dari Laman Satong di Ketapang sampai perbukitan di belakang Sukadana, dan kabut asap menyelimuti Pontianak dan Kubu Raya sepanjang Agustus dan September.\n\nCNN Indonesia mencatat 107 ribu hektare lahan terbakar di seluruh Indonesia hingga Agustus. Donasi di sini membeli masker N95, obat tetes mata, dan air minum bersih untuk keluarga di dekat titik api.\n\nUntuk tiap keluarga dari 60 keluarga, satu paket berisi satu kotak masker N95 ($6), obat tetes mata ($4), dan dua isi ulang air 19 liter ($5). Jadi $15 per keluarga, atau $900 untuk 60 keluarga. Ongkos angkut dari Pontianak $100. Total $1,000.\n\nBukti: struk toko, nota ongkos angkut, dan foto saat paket dibagikan, dengan wajah anak-anak diburamkan.",
    vi: "Cháy rừng và đất than bùn lan khắp Tây Kalimantan mùa khô này, từ Laman Satong ở Ketapang đến những ngọn đồi phía sau Sukadana, và khói mù bao phủ Pontianak và Kubu Raya suốt tháng Tám và tháng Chín.\n\nCNN Indonesia ghi nhận 107 nghìn héc-ta đã bị cháy trên khắp Indonesia tính đến tháng Tám. Tiền ủng hộ ở đây dùng để mua khẩu trang N95, thuốc nhỏ mắt và nước uống sạch cho các gia đình gần đám cháy.\n\nMỗi gia đình trong 60 gia đình nhận một gói gồm một hộp khẩu trang N95 ($6), thuốc nhỏ mắt ($4) và hai bình nước 19 lít ($5). Như vậy là $15 mỗi gia đình, hay $900 cho 60 gia đình. Vận chuyển từ Pontianak tốn $100. Tổng cộng $1,000.\n\nBằng chứng: hóa đơn cửa hàng, hóa đơn vận chuyển và ảnh trao gói, với khuôn mặt trẻ em được làm mờ.",
  }),
  onV4(TSUNAMI_V3, "v4-3", {
    en: "On 26 December 2004 a huge earthquake off Sumatra sent a tsunami into Banda Aceh and the west coast of Aceh. CNN Indonesia puts the death toll in Indonesia at no fewer than 160,000, and Aceh had no tsunami warning system then.\n\nThis page uses that day, 22 years on, to show how donations would answer a disaster like it: tarps, clean water and family kits for coastal families.\n\nThe example plan covers 40 families: a tarp ($10), a family kit ($12) and clean water for a week ($8). That is $30 per family, or $1,200 in total.\n\nProof: the store receipts and photos of the handover.",
    tl: "Noong 26 Disyembre 2004, isang malakas na lindol sa laot ng Sumatra ang nagpadala ng tsunami sa Banda Aceh at sa kanlurang baybayin ng Aceh. Ayon sa CNN Indonesia, hindi bababa sa 160,000 ang nasawi sa Indonesia, at wala pang tsunami warning system ang Aceh noon.\n\nGinagamit ng page na ito ang araw na iyon, 22 taon na ang nakalipas, para ipakita kung paano tutugon ang mga donation sa ganitong sakuna: tarpaulin, malinis na tubig at family kit para sa mga pamilya sa baybayin.\n\nPara sa 40 pamilya ang halimbawang plano: isang tarpaulin ($10), isang family kit ($12) at malinis na tubig para sa isang linggo ($8). $30 iyon bawat pamilya, o $1,200 sa kabuuan.\n\nPatunay: ang mga resibo ng tindahan at mga litrato ng pamimigay.",
    id: "Pada 26 Desember 2004 gempa besar di lepas pantai Sumatra memicu tsunami yang menerjang Banda Aceh dan pantai barat Aceh. CNN Indonesia mencatat korban meninggal di Indonesia sedikitnya 160 ribu orang, dan saat itu Aceh belum punya sistem peringatan dini tsunami.\n\nHalaman ini memakai hari itu, 22 tahun kemudian, untuk menunjukkan cara donasi menjawab bencana serupa: terpal, air bersih, dan paket keluarga untuk warga pesisir.\n\nContoh rencananya untuk 40 keluarga: satu terpal ($10), satu paket keluarga ($12), dan air bersih untuk seminggu ($8). Jadi $30 per keluarga, atau $1,200 seluruhnya.\n\nBukti: struk toko dan foto saat paket dibagikan.",
    vi: "Ngày 26 tháng 12 năm 2004, một trận động đất lớn ngoài khơi Sumatra đã tạo ra sóng thần đổ vào Banda Aceh và bờ biển phía tây Aceh. Theo CNN Indonesia, số người chết ở Indonesia không dưới 160.000, và khi đó Aceh chưa có hệ thống cảnh báo sóng thần.\n\nTrang này dùng ngày hôm đó, 22 năm sau, để cho thấy tiền quyên góp sẽ ứng phó với một thảm họa như vậy ra sao: bạt, nước sạch và bộ đồ dùng gia đình cho các gia đình ven biển.\n\nKế hoạch mẫu dành cho 40 gia đình: một tấm bạt ($10), một bộ đồ dùng gia đình ($12) và nước sạch cho một tuần ($8). Như vậy là $30 mỗi gia đình, hay tổng cộng $1,200.\n\nBằng chứng: hóa đơn cửa hàng và ảnh trao gói.",
  }),
  HAZE_V3,
  TSUNAMI_V3,
];

/** A cause as a screen knows it: its route id (`"v3-6"`), or its contract and bare campaign id. */
export type ShowcaseRef = { routeId: string } | { contractId: string; id: string };

/** The showcase drawn over this cause, or null: another cause, or one whose chain title is not the seeded one. */
export function disasterShowcase(ref: ShowcaseRef, chainTitle: string): DisasterShowcase | null {
  const routeId = "routeId" in ref ? ref.routeId
    : ref.contractId === SHOWCASE_CONTRACTS.v4 ? `v4-${ref.id}` : ref.contractId === SHOWCASE_CONTRACTS.v3 ? `v3-${ref.id}` : null;
  return DISASTER_SHOWCASES.find(item => item.routeId === routeId && item.chainTitle === chainTitle) ?? null;
}

/** A list of disaster causes with each illustrated disaster once, by its newer cause, in the order above. A cause with no
 *  illustration keeps its place ahead of them. */
export function oncePerDisaster<T extends { routeId: string; title: string }>(causes: readonly T[]): T[] {
  const rows = causes.map(cause => ({ cause, showcase: disasterShowcase({ routeId: cause.routeId }, cause.title) }));
  const told = new Set<string>();
  return [...rows.filter(row => !row.showcase).map(row => row.cause), ...DISASTER_SHOWCASES.flatMap(showcase => {
    const row = told.has(showcase.disaster) ? undefined : rows.find(item => item.showcase === showcase);
    if (!row) return [];
    told.add(showcase.disaster);
    return [row.cause];
  })];
}

export function showcaseLocale(locale: Locale | string | undefined): Locale {
  return locale === "tl" || locale === "id" || locale === "vi" ? locale : "en";
}

/** The aid group a page names, or null for any other slug. */
export function aidGroup(slug: string): AidGroup | null {
  return Object.hasOwn(AID_GROUPS, slug) ? AID_GROUPS[slug as AidGroupSlug] : null;
}

/** The showcase an aid group is shown for, with its number among the running showcases (1 or 2). */
export function aidGroupShowcase(slug: AidGroupSlug): { showcase: DisasterShowcase; number: number } | null {
  const index = DISASTER_SHOWCASES.findIndex(item => (item.groups as readonly string[]).includes(slug));
  return index < 0 ? null : { showcase: DISASTER_SHOWCASES[index], number: index + 1 };
}

export function googleMapsUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
