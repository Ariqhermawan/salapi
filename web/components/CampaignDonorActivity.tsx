"use client";

import Image from "next/image";
import { ArrowsClockwise } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckCircle } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CaretRight } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ArrowUpRight } from "@phosphor-icons/react/dist/csr/ArrowUpRight";
import { User } from "@phosphor-icons/react/dist/csr/User";
import { Shield } from "@phosphor-icons/react/dist/csr/Shield";
import { useEffect, useId, useRef, useState } from "react";
import { readPublicCampaignDonors } from "@/lib/ui/public-read";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { activityStroopsToXlm } from "@/lib/wallet-activity";
import { estimateUsdc, validateMarketPrices } from "@/lib/market-prices";
import { formatIllustrativeUsd } from "@/lib/money";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable } from "@/lib/xlm-dollars";
import type { CampaignDonorCode, CampaignDonorEntry, CampaignDonorFeedResult } from "@/lib/campaign-donor";
import PersonLink from "@/components/ui/PersonLink";
import styles from "./CampaignDonorActivity.module.css";

const MAX_VISIBLE = 50;
const COPY = {
  en: { title: "Testnet donor activity", about: "Confirmed app donations only. This is not the complete historical blockchain ledger.", badge: "Confirmed Testnet", anonymous: "Anonymous", publicDonor: "Public donor", loading: "Loading confirmed donor records…", refresh: "Refresh donor activity", retry: "Try again", more: "Load older records", empty: "No confirmed app donor records yet.", emptyNote: "Older donations can exist on Stellar without an entry here. This does not mean the cause received no funds.", unavailable: "Donor records are temporarily unavailable.", setup: "Donor log setup is pending.", errorNote: "This screen cannot confirm whether donor records exist. Check cause totals and transaction receipts separately.", receipt: "View receipt", privacy: "About anonymous display", privacyNote: "Anonymous hides your name, photo, wallet and receipt link in this feed. Stellar transactions remain public; amounts or timing can still identify a donation.", limit: "Showing the latest 50 app records. Refresh to see newer donations.", wallet: "Wallet", count: "records shown" },
  id: { title: "Aktivitas donatur Testnet", about: "Hanya donasi lewat aplikasi yang sudah terkonfirmasi. Ini bukan seluruh riwayat blockchain.", badge: "Testnet terkonfirmasi", anonymous: "Anonim", publicDonor: "Donatur publik", loading: "Memuat catatan donatur terkonfirmasi…", refresh: "Muat ulang aktivitas donatur", retry: "Coba lagi", more: "Muat catatan lebih lama", empty: "Belum ada catatan donatur yang terkonfirmasi di aplikasi.", emptyNote: "Donasi lama bisa saja ada di Stellar tanpa tercatat di sini. Bukan berarti galang dana ini belum menerima dana.", unavailable: "Catatan donatur sedang tidak tersedia.", setup: "Konfigurasi log donatur belum selesai.", errorNote: "Halaman ini belum bisa memastikan catatan donatur. Cek total galang dana dan bukti transaksinya secara terpisah.", receipt: "Lihat bukti transaksi", privacy: "Tentang tampilan anonim", privacyNote: "Anonim menyembunyikan nama, foto, wallet, dan link transaksi di feed ini. Transaksi Stellar tetap publik; nominal atau waktunya masih bisa dipakai untuk mengenali donasi.", limit: "Menampilkan 50 catatan aplikasi terbaru. Muat ulang untuk melihat donasi baru.", wallet: "Wallet", count: "catatan ditampilkan" },
  tl: { title: "Testnet donor activity", about: "Confirmed na donations sa app lang. Hindi ito ang buong blockchain history.", badge: "Confirmed sa Testnet", anonymous: "Anonymous", publicDonor: "Public na donor", loading: "Kinukuha ang confirmed donor records…", refresh: "I-refresh ang donor activity", retry: "Subukan ulit", more: "Mas lumang records", empty: "Wala pang confirmed na donor records sa app.", emptyNote: "Puwedeng may lumang donations sa Stellar na walang record dito. Hindi ibig sabihin nito na walang natanggap na pondo.", unavailable: "Hindi makuha ang donor records sa ngayon.", setup: "Hindi pa ready ang donor log.", errorNote: "Hindi masabi dito kung may donor records. I-check nang hiwalay ang fundraiser totals at transaction receipts.", receipt: "Tingnan ang resibo", privacy: "Tungkol sa anonymous display", privacyNote: "Sa Anonymous, nakatago ang pangalan, photo, wallet at resibo sa feed. Public pa rin ang Stellar transactions; puwedeng makilala ang donation sa amount o oras.", limit: "Huling 50 app records ang ipinapakita. I-refresh para sa bagong donations.", wallet: "Wallet", count: "records na ipinapakita" },
  vi: { title: "Lượt quyên góp Testnet", about: "Chỉ gồm các lượt quyên góp đã xác nhận trong app. Đây không phải toàn bộ lịch sử blockchain.", badge: "Testnet đã xác nhận", anonymous: "Ẩn danh", publicDonor: "Người quyên góp công khai", loading: "Đang tải các lượt quyên góp đã xác nhận…", refresh: "Làm mới danh sách quyên góp", retry: "Thử lại", more: "Xem lượt cũ hơn", empty: "Chưa có lượt quyên góp nào được xác nhận trong app.", emptyNote: "Có thể vẫn có khoản quyên góp cũ trên Stellar chưa được ghi ở đây. Điều này không có nghĩa là mục đích gây quỹ chưa nhận được tiền.", unavailable: "Tạm thời chưa tải được danh sách quyên góp.", setup: "Nhật ký quyên góp chưa được thiết lập.", errorNote: "Màn hình này chưa xác nhận được có lượt quyên góp nào hay không. Hãy xem riêng tổng tiền của mục đích gây quỹ và biên lai giao dịch.", receipt: "Xem biên lai", privacy: "Về chế độ ẩn danh", privacyNote: "Khi ẩn danh, tên, ảnh, ví và liên kết biên lai của bạn sẽ được ẩn trong danh sách này. Giao dịch Stellar vẫn công khai; số tiền hoặc thời gian vẫn có thể giúp người khác nhận ra khoản quyên góp.", limit: "Đang hiện 50 lượt mới nhất trong app. Làm mới để xem lượt quyên góp mới.", wallet: "Ví", count: "lượt đang hiện" },
} as const;
const MARKET_COPY = {
  en: { note: "Current USDC estimates follow CoinGecko prices. Donations remain Testnet XLM.", stale: "Last known price", unavailable: "USDC estimate unavailable", fullWallet: "Full wallet address", reference: "Market reference" },
  id: { note: "Estimasi USDC saat ini mengikuti harga CoinGecko. Donasinya tetap berupa XLM Testnet.", stale: "Harga terakhir yang tercatat", unavailable: "Estimasi USDC belum tersedia", fullWallet: "Alamat wallet lengkap", reference: "Referensi pasar" },
  tl: { note: "Base sa kasalukuyang CoinGecko price ang USDC estimate. Testnet XLM pa rin ang donations.", stale: "Huling alam na presyo", unavailable: "Hindi available ang USDC estimate", fullWallet: "Buong wallet address", reference: "Market reference" },
  vi: { note: "Giá trị USDC ước tính theo giá CoinGecko hiện tại. Khoản quyên góp vẫn là XLM Testnet.", stale: "Giá cập nhật gần nhất", unavailable: "Chưa có ước tính USDC", fullWallet: "Địa chỉ ví đầy đủ", reference: "Tham chiếu thị trường" },
} as const;
const TIMELINE_COPY = {
  en: { title: "Donor activity", about: "Confirmed app donations · Testnet", donated: "Donated", details: "Details", hidden: "Identity hidden", note: "Testnet XLM · Currency values are estimates." },
  id: { title: "Aktivitas donatur", about: "Donasi aplikasi terkonfirmasi · Testnet", donated: "Berdonasi", details: "Detail", hidden: "Identitas disembunyikan", note: "XLM Testnet · Nilai mata uang hanya perkiraan." },
  tl: { title: "Donor activity", about: "Confirmed na donations sa app · Testnet", donated: "Nag-donate", details: "Details", hidden: "Nakatago ang identity", note: "Testnet XLM · Estimate lang ang mga peso/dollar value." },
  vi: { title: "Lượt quyên góp", about: "Quyên góp đã xác nhận trong app · Testnet", donated: "Đã quyên góp", details: "Chi tiết", hidden: "Đã ẩn danh tính", note: "XLM Testnet · Giá trị quy đổi chỉ là ước tính." },
} as const;
/** A viewer whose money is USDC (owner decision, 7 Dec 2026): each gift reads its dollars at its own time, never XLM. */
const DOLLARS_NOTE = {
  en: "Testnet · Each donation shows its dollar value at the time it was made.",
  id: "Testnet · Setiap donasi menampilkan nilai dolarnya pada saat donasi dibuat.",
  tl: "Testnet · Ipinapakita ng bawat donasyon ang halaga nito sa dolyar noong ginawa ito.",
  vi: "Testnet · Mỗi khoản quyên góp hiển thị giá trị bằng đô la tại thời điểm thực hiện.",
} as const;
type FeedState = { scope: string; entries: CampaignDonorEntry[]; cursor: string | null; error: CampaignDonorCode | null; loaded: boolean; loadingMore: boolean };

function DonorPhoto({ src, initial }: { src: string | null; initial: string }) {
  const [failed, setFailed] = useState(false);
  return <span className={styles.avatar} aria-hidden="true">{src && !failed
    ? <Image src={src} alt="" width={40} height={40} unoptimized onError={() => setFailed(true)} /> : initial}</span>;
}

export default function CampaignDonorActivity({ campaignId, refreshKey = "" }: { campaignId: string; refreshKey?: string | number }) {
  const { locale } = useT(), copy = COPY[locale], timelineCopy = TIMELINE_COPY[locale], titleId = useId();
  const { prices } = useMarketPrices();
  const quote = validateMarketPrices(prices), marketCopy = MARKET_COPY[locale];
  const [refresh, setRefresh] = useState(0), [state, setState] = useState<FeedState | null>(null);
  const scope = JSON.stringify([campaignId, refreshKey, refresh]);
  const current = state?.scope === scope ? state : null;
  const activeScope = useRef<string | null>(null), moreLock = useRef(false);
  const loading = current === null;
  // A viewer whose money is USDC sees each gift in its dollars at its own time ([C16]) or "Value unavailable"; never its
  // XLM, and never today's quote for a past gift. A viewer on XLM reads exactly as before, and nothing is valued.
  const dollarsOnly = useXlmDollarsOnly();
  const atTime = useXlmValuesAtTime((current?.entries ?? []).map(item => ({ key: item.id, stroops: item.amountStroops, at: item.createdAt })), dollarsOnly);

  useEffect(() => {
    let alive = true;
    activeScope.current = scope; moreLock.current = false;
    readPublicCampaignDonors(campaignId).then(result => {
      if (!alive || activeScope.current !== scope) return;
      const valid = result.campaignId === campaignId;
      setState({ scope, entries: valid && result.ok ? result.entries : [], cursor: valid && result.ok ? result.nextCursor : null,
        error: !valid ? "unavailable" : result.ok ? null : result.code, loaded: valid && result.ok, loadingMore: false });
    }).catch(() => {
      if (alive && activeScope.current === scope) setState({ scope, entries: [], cursor: null, error: "unavailable", loaded: false, loadingMore: false });
    });
    return () => { alive = false; if (activeScope.current === scope) activeScope.current = null; };
  }, [campaignId, scope]);

  async function older() {
    if (!current?.cursor || current.loadingMore || moreLock.current || current.entries.length >= MAX_VISIBLE) return;
    const cursor = current.cursor, requestedScope = scope;
    moreLock.current = true;
    setState(value => value?.scope === requestedScope ? { ...value, loadingMore: true, error: null } : value);
    let result: CampaignDonorFeedResult;
    try { result = await readPublicCampaignDonors(campaignId, cursor); }
    catch { result = { ok: false, campaignId, code: "unavailable" }; }
    if (activeScope.current !== requestedScope) return;
    moreLock.current = false;
    setState(value => {
      if (!value || value.scope !== requestedScope) return value;
      if (result.campaignId !== campaignId || !result.ok) return { ...value, loadingMore: false, error: result.ok ? "unavailable" : result.code };
      const seen = new Set(value.entries.map(item => item.id));
      return { ...value, entries: [...value.entries, ...result.entries.filter(item => !seen.has(item.id))].slice(0, MAX_VISIBLE),
        cursor: result.nextCursor, error: null, loadingMore: false };
    });
  }
  const dateLocale = { en: "en-GB", id: "id-ID", tl: "fil-PH", vi: "vi-VN" }[locale];
  const dateFormatter = new Intl.DateTimeFormat(dateLocale, { day: "numeric", month: "short", year: "numeric" });
  const timeFormatter = new Intl.DateTimeFormat(dateLocale, { hour: "2-digit", minute: "2-digit" });
  // Group adjacent receipts only, retaining the server's immutable cursor order.
  // Recomputing the combined entries also merges the same day across pages.
  const groups: { day: string; firstId: string; entries: CampaignDonorEntry[] }[] = [];
  for (const item of current?.entries ?? []) {
    const day = dateFormatter.format(new Date(item.createdAt)), previous = groups.at(-1);
    if (previous?.day === day) previous.entries.push(item);
    else groups.push({ day, firstId: item.id, entries: [item] });
  }
  const errorText = current?.error === "not_configured" ? copy.setup : copy.unavailable;
  return <section className={styles.feed} aria-labelledby={titleId} aria-busy={loading || current?.loadingMore}>
    <header className={styles.header}><div><h3 id={titleId}>{timelineCopy.title}</h3><p>{timelineCopy.about}</p></div>
      <button type="button" className={styles.refresh} aria-label={copy.refresh} disabled={loading || current?.loadingMore} onClick={() => setRefresh(value => value + 1)}><ArrowsClockwise size={23} weight="regular" aria-hidden="true" /></button></header>
    {loading ? <p className={styles.status} role="status">{copy.loading}</p> : null}
    {current?.entries.length ? <><p className={styles.count}>{current.entries.length} {copy.count}</p><div className={styles.groups}>{groups.map(group => <section className={styles.dateGroup} key={group.firstId} aria-label={group.day}>
      <h4 className={styles.dateHeading}>{group.day}</h4><ul className={styles.list}>{group.entries.map(item => {
      // Anonymous presentation deliberately ignores every identity field, even
      // if an incompatible response unexpectedly contained one.
      const name = item.anonymous ? copy.anonymous : item.donor?.handle ? `@${item.donor.handle}` : copy.publicDonor;
      const usdc = estimateUsdc(item.amountStroops, quote);
      const usdcText = usdc?.toLocaleString(dateLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return <li className={styles.entry} key={item.id}>
        {item.anonymous ? <span className={`${styles.avatar} ${styles.anonymousAvatar}`} aria-hidden="true"><User size={27} weight="regular" /><Shield className={styles.anonymousShield} size={15} weight="regular" /></span>
          : <DonorPhoto key={`${item.id}:${item.donor?.photoUrl ?? "initial"}`} src={item.donor?.photoUrl ?? null} initial={name.replace(/^@/, "")[0].toUpperCase()} />}
        <PersonLink handle={item.anonymous ? null : item.donor?.handle} photo={52} top={-2} />
        <div className={styles.body}><div className={styles.identity}><strong>{name}</strong><span className={styles.timeSeparator} aria-hidden="true">·</span>
          <time dateTime={item.createdAt} title={dateFormatter.format(new Date(item.createdAt))}>{timeFormatter.format(new Date(item.createdAt))}</time></div>
          {dollarsOnly ? <p className={styles.donation}>{timelineCopy.donated} <span className={styles.amount}>{dollarsOrUnavailable(atTime.figure(item.id), locale)}</span></p>
            : <p className={styles.donation}>{timelineCopy.donated} <span className={styles.amount}>{activityStroopsToXlm(item.amountStroops)} XLM</span> <span className={styles.estimate}>≈ {formatIllustrativeUsd(item.amountStroops)}</span></p>}
          {item.comment ? <p className={styles.comment}>{item.comment}</p> : null}
          {item.anonymous ? <div className={styles.anonymousFooter}><span className={styles.confirmation}><CheckCircle size={17} weight="fill" aria-hidden="true" />{copy.badge}</span><span className={styles.identityHidden}>{timelineCopy.hidden}</span></div>
            : <details className={styles.details}>
              <summary aria-label={timelineCopy.details}><span className={styles.confirmation}><CheckCircle size={17} weight="fill" aria-hidden="true" />{copy.badge}</span><span className={styles.detailsAction}>{timelineCopy.details}<CaretRight size={16} weight="bold" aria-hidden="true" /></span></summary>
              <div className={styles.detailsContent}>
                {dollarsOnly ? null : <p className={styles.marketReference}>{usdcText !== undefined ? <>{marketCopy.reference}: ≈ {usdcText} USDC</> : marketCopy.unavailable}{quote.status === "stale" ? <span className={styles.stale}> · {marketCopy.stale}</span> : null}</p>}
                {item.donor ? <details className={styles.address}>
                  <summary aria-label={`${marketCopy.fullWallet}: ${item.donor.address.slice(0, 6)}…${item.donor.address.slice(-6)}`}><span>{copy.wallet}</span> <code>{item.donor.address.slice(0, 6)}…{item.donor.address.slice(-6)}</code></summary>
                  <code className={styles.fullAddress}>{item.donor.address}</code>
                </details> : null}
                {item.link ? <a className={styles.receipt} href={item.link} target="_blank" rel="noopener noreferrer">{copy.receipt}<ArrowUpRight size={14} weight="bold" aria-hidden="true" /></a> : null}
              </div>
            </details>}
        </div>
      </li>;
    })}</ul></section>)}</div></> : null}
    {current?.loaded && !current.entries.length ? <div className={styles.empty}><strong>{copy.empty}</strong><p>{copy.emptyNote}</p></div> : null}
    {current?.error ? <div className={styles.error} role="status"><strong>{errorText}</strong><p>{copy.errorNote}</p>
      <button type="button" onClick={() => current.entries.length && current.cursor ? void older() : setRefresh(value => value + 1)}>{copy.retry}</button></div> : null}
    {current?.cursor && current.entries.length < MAX_VISIBLE && !current.error ? <button type="button" className={styles.more} disabled={current.loadingMore} onClick={() => void older()}>{current.loadingMore ? copy.loading : copy.more}</button> : null}
    {current && current.entries.length >= MAX_VISIBLE ? <p className={styles.status}>{copy.limit}</p> : null}
    {current?.entries.length ? <p className={styles.marketNote}>{dollarsOnly ? DOLLARS_NOTE[locale] : timelineCopy.note}</p> : null}
    <details className={styles.privacy}><summary>{copy.privacy}</summary><p>{copy.privacyNote}</p><p>{copy.about}</p>{dollarsOnly ? null : <p>{marketCopy.note}</p>}</details>
  </section>;
}
