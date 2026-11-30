"use client";

import { useRouter } from "next/navigation";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { AppBar, Card, IconButton, PoweredByStellar, Ico } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { LEARN } from "@/lib/learn-content";
import { LOCALES, LOCALE_META, type Locale } from "@/lib/i18n/config";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./PrototypeLearnScreen.module.css";

const COPY: Record<Locale, {
  title: string;
  language: string;
  titles: [string, string, string, string, string];
  vault: string[];
  receipts: string;
  links: [string, string, string, string, string];
}> = {
  en: {
    title: "How Salapi works", language: "Language",
    titles: ["How do causes work?", "How does the Disaster Vault work?", "How does Arisan work?", "How does Smart Savings work?", "How do public receipts work?"],
    vault: ["The original D3 Disaster Vault keeps its own balance and settlement history. D4 cause donations do not automatically send a share to D3 or the separate v4 Testnet pool; every contribution is a separate transaction.", "For a v4 payout, two of three guardians approve an immutable proposal that fixes 20% of the pool and an even split between two distinct partner wallets. Both wallets accept the assignment first. The payout waits 20 ledgers and must pass the rolling cap of 20% of the current balance over 24 hours. A Testnet receipt confirms a ledger transfer, not an organization's identity or aid delivery."],
    receipts: "Cause payouts or refunds, Disaster Vault deposits and payouts, and Arisan draws can leave public Stellar records. A receipt shows what happened on-chain; it does not prove aid reached people or verify an organization.",
    links: ["Read donation guide", "Open Disaster Vault", "Read Arisan guide", "Read Smart Savings guide", "View public activity"],
  },
  id: {
    title: "Cara kerja Salapi", language: "Bahasa",
    titles: ["Bagaimana cara kerja galang dana?", "Bagaimana Disaster Vault bekerja?", "Bagaimana Arisan bekerja?", "Bagaimana Smart Savings bekerja?", "Bagaimana bukti transaksi publik bekerja?"],
    vault: ["Disaster Vault D3 lama tetap menyimpan saldo dan riwayat settlement sendiri. Donasi Cause D4 tidak otomatis mengirim bagian ke D3 atau pool Testnet v4 yang terpisah; setiap kontribusi adalah transaksi terpisah.", "Untuk payout v4, dua dari tiga guardian menyetujui proposal yang mengunci 20% saldo pool dan membagi rata ke dua wallet partner yang berbeda. Kedua wallet harus menerima assignment lebih dulu. Payout menunggu 20 ledger dan mematuhi batas bergulir sebesar 20% saldo saat ini selama 24 jam. Receipt Testnet mengonfirmasi transfer on-chain, bukan identitas organisasi atau penyaluran bantuan."],
    receipts: "Pencairan atau pengembalian galang dana, setoran dan pencairan Disaster Vault, serta undian Arisan dapat meninggalkan catatan publik di Stellar. Resi menunjukkan aktivitas on-chain, bukan bukti bantuan sudah sampai atau organisasi telah terverifikasi.",
    links: ["Baca panduan donasi", "Buka Disaster Vault", "Baca panduan Arisan", "Baca panduan Smart Savings", "Lihat aktivitas publik"],
  },
  tl: {
    title: "Paano gumagana ang Salapi", language: "Wika",
    titles: ["Paano gumagana ang donation campaign?", "Paano gumagana ang Disaster Vault?", "Paano gumagana ang Arisan?", "Paano gumagana ang Smart Savings?", "Paano gumagana ang public receipts?"],
    vault: ["May sariling balanse at settlement history ang lumang D3 Disaster Vault. Hindi awtomatikong nagpapadala ng bahagi ang mga D4 donation sa D3 o sa hiwalay na v4 Testnet pool; magkakahiwalay na Testnet transaction ang mga ambag.", "Para sa v4 payout, dalawang guardian sa tatlo ang dapat mag-apruba sa proposal na nagtatakda ng 20% ng pool at pantay na hati sa dalawang magkaibang partner wallet. Dapat munang tumanggap ng assignment ang dalawang wallet. Naghihintay ito ng 20 ledger at sumusunod sa 24-oras na cap na 20% ng kasalukuyang balanse. Pinatutunayan ng Testnet receipt ang ledger transfer, hindi ang pagkakakilanlan ng organisasyon o paghahatid ng tulong."],
    receipts: "Maaaring magkaroon ng public Stellar record ang campaign payout o refund, deposito at payout ng Disaster Vault, at draw ng Arisan. Ipinapakita ng resibo ang on-chain na nangyari; hindi nito pinatutunayang nakarating ang tulong o beripikado ang organisasyon.",
    links: ["Basahin ang donation guide", "Buksan ang Disaster Vault", "Basahin ang Arisan guide", "Basahin ang Smart Savings guide", "Tingnan ang public activity"],
  },
  vi: {
    title: "Cách Salapi hoạt động", language: "Ngôn ngữ",
    titles: ["Chiến dịch quyên góp hoạt động thế nào?", "Disaster Vault hoạt động thế nào?", "Arisan hoạt động thế nào?", "Smart Savings hoạt động thế nào?", "Biên lai công khai hoạt động thế nào?"],
    vault: ["Disaster Vault D3 cũ giữ số dư và lịch sử thanh toán riêng. Quyên góp cho Cause D4 không tự động chuyển một phần vào D3 hay pool Testnet v4 riêng; mỗi khoản đóng góp là một giao dịch riêng.", "Để chi trả v4, hai trong ba guardian phê duyệt đề xuất cố định 20% pool và chia đều cho hai ví đối tác khác nhau. Cả hai ví phải chấp nhận phân công trước. Giao dịch chờ 20 ledger và phải tuân theo giới hạn 20% số dư hiện tại trong 24 giờ. Biên lai Testnet xác nhận chuyển tiền trên sổ cái, không xác minh tổ chức hay việc cứu trợ đã đến nơi."],
    receipts: "Khoản chi trả hoặc hoàn tiền của chiến dịch, tiền nạp và chi trả của Disaster Vault, cùng lượt rút thăm Arisan có thể để lại hồ sơ công khai trên Stellar. Biên lai ghi lại hoạt động on-chain; nó không chứng minh hỗ trợ đã đến nơi hay tổ chức đã được xác minh.",
    links: ["Đọc hướng dẫn quyên góp", "Mở Disaster Vault", "Đọc hướng dẫn Arisan", "Đọc hướng dẫn Smart Savings", "Xem hoạt động công khai"],
  },
};

export default function PrototypeLearnScreen() {
  const router = useRouter();
  const back = useGoBack("/");
  const { locale, setLocale } = useT();
  const copy = COPY[locale] ?? COPY.en;
  const learn = LEARN[locale] ?? LEARN.en;
  const guides = [
    { title: copy.titles[0], body: [learn.fund.lede, learn.fund.p1, learn.fund.p2, learn.fund.promise], link: copy.links[0], href: "/learn/fund" },
    { title: copy.titles[1], body: copy.vault, link: copy.links[1], href: "/vault" },
    { title: copy.titles[2], body: [learn.circle.lede, learn.circle.p1, learn.circle.p2, learn.circle.p3], link: copy.links[2], href: "/learn/circle" },
    { title: copy.titles[3], body: [learn.grow.lede, learn.grow.p1, learn.grow.p3], link: copy.links[3], href: "/learn/grow" },
    { title: copy.titles[4], body: [copy.receipts], link: copy.links[4], href: "/activity" },
  ];

  return <div className={styles.screen}>
    <AppBar
      leading={<IconButton ariaLabel="Back" onClick={back}>{Ico.back({})}</IconButton>}
      title={copy.title}
      trailing={<label className={styles.localeControl}>
        <span className={styles.visuallyHidden}>{copy.language}</span>
        <select aria-label={copy.language} value={locale} onChange={event => setLocale(event.target.value as Locale)}>
          {LOCALES.map(code => <option key={code} value={code}>{LOCALE_META[code].native}</option>)}
        </select>
      </label>}
    />
    <Card p={0} className={styles.card}>
      {guides.map((guide, index) => <details className={styles.guide} key={guide.title} open={index === 0}>
        <summary>{guide.title}<CaretDown size={20} aria-hidden="true" /></summary>
        {guide.body.map((paragraph, paragraphIndex) => <p key={`${index}-${paragraphIndex}`}>{paragraph}</p>)}
        <button type="button" className={styles.link} onClick={() => router.push(guide.href)}>{guide.link}<CaretRight size={18} aria-hidden="true" /></button>
      </details>)}
    </Card>
    <div className={styles.legal}>
      <button type="button" onClick={() => router.push("/you/privacy")}>Privacy</button>
      <button type="button" onClick={() => router.push("/you/terms")}>Terms</button>
    </div>
    <div className={styles.powered}><PoweredByStellar /></div>
  </div>;
}
