"use client";

// "Where the money went" (board Y4): the Proof tab of a Cause v5's page (DonorScreen.tsx) and of its card in the web
// Activity (components/web/WebActivityCause.tsx).
import { useState } from "react";
import { RiArrowRightUpLine } from "@remixicon/react";
import { CauseGallery, LocalDate } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import MediaImg from "@/components/ui/MediaImg";
import styles from "@/components/cause/CauseSource.module.css";
import type { CauseV5PublicProof, CauseV5PublicView, CauseV5PublicWithdrawal } from "@/lib/cause-v5-view";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";
import { formatUsdcList } from "@/lib/usdc-money";
import own from "./CauseV5.module.css";

const SHOWN = 4;

export function galleryLabels(t: ReturnType<typeof useCauseCopy>, dialog: string, video?: string) {
  return { dialog, close: t("Close photos"), previous: t("Previous photo"), next: t("Next photo"), ...(video ? { video } : {}),
    count: (n: number, total: number) => t("{n} of {total}", { n, total }), photo: (n: number, total: number) => t("Photo {n} of {total}", { n, total }) };
}

/** Board Y4: every withdrawal and every set of photos, newest first. The money in another currency is not shown: the
 *  receipt in the photos has it, and Salapi does not read it. */
export default function MoneyWent({ view, className = "" }: { view: CauseV5PublicView; className?: string }) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const v = causeV5GiveCopy(locale), b = causeV5ReturnsCopy(locale);
  const [all, setAll] = useState(false);
  const [gallery, setGallery] = useState<{ photos: string[]; at: number | null }>({ photos: [], at: null });
  const rows: ({ proof: CauseV5PublicProof; at: number } | { out: CauseV5PublicWithdrawal; at: number })[] = [
    ...(view.proofs ?? []).map(proof => ({ proof, at: proof.at })), ...(view.withdrawals ?? []).map(out => ({ out, at: out.at })),
  ].sort((a, b) => b.at - a.at);
  const explorer = `https://stellar.expert/explorer/${view.network === "mainnet" ? "public" : "testnet"}/tx/`;
  const day = (at: number) => <LocalDate seconds={Math.floor(at / 1000)} locale={locale} withYear={false} />;
  return <section className={`${styles.card} ${className}`} aria-labelledby="cause-v5-money" data-testid="cause-v5-money">
    <h2 id="cause-v5-money" className={styles.cardTitle}>{v("Where the money went")}</h2>
    <p className={`${styles.paraSm} ${styles.sub}`}>{v("The organizer withdraws to an exchange to get local money, then posts photos of what it bought.")}</p>
    <div className={`${styles.proofStats} ${styles.mt3}`}>
      <div className={styles.stat}><p className={styles.statLabel}>{v("In the cause now")}</p><p className={styles.statTotal}>{formatUsdcList(view.poolUnits)}</p></div>
      <div className={styles.stat}><p className={styles.statLabel}>{v("Withdrawn so far")}</p><p className={styles.statTotal}>{formatUsdcList(view.withdrawnUnits)}</p>
        {view.withdrawnUnits !== "0" && <p className={styles.statLine}>{v("Fees included")}</p>}</div>
    </div>
    {view.withdrawals === null && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`} role="status">{v("The withdrawals could not be read. Refresh the page in a moment.")}</p>}
    {view.proofs === null && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`} role="status">{v("The photos could not be read. Refresh the page in a moment.")}</p>}
    {view.withdrawals?.length === 0 && view.withdrawnUnits === "0" && <p className={`${styles.paraSm} ${styles.sub} ${styles.mt3}`}>{v("Nothing has been withdrawn yet.")}</p>}
    {rows.length > 0 && <ul className={own.went}>{(all ? rows : rows.slice(0, SHOWN)).map(row => "proof" in row
      ? <li key={`p${row.proof.index}`}>
        <span className={own.text}><b>{v("Photos of what it bought")}</b><small>{day(row.at)}</small></span>
        {row.proof.photos.length > 0 ? <div className={styles.thumbs}>{row.proof.photos.map((src, index) => <button key={src} type="button" onClick={() => setGallery({ photos: row.proof.photos, at: index })}
          aria-label={t("Open proof photo {n} of {total}", { n: index + 1, total: row.proof.photos.length })}><MediaImg src={src} alt="" loading="lazy" sizes="72px" maxWidth={256} /></button>)}</div>
          : <small className={own.small}>{v("These photos can't be shown right now.")}</small>}
      </li>
      : <li key={`w${row.out.index}`}>
        <span className={own.text}><b>{row.out.stopped ? b("{amount} goes back to donors", { amount: formatUsdcList(row.out.arriveUnits) })
          : v(row.out.forwarded ? "{amount} withdrawn" : "{amount} on its way", { amount: formatUsdcList(row.out.arriveUnits) })}</b>
          <small>{row.out.note}{row.out.note && " · "}{row.out.stopped ? b("Salapi stopped it before it reached the organizer")
            : row.out.forwarded ? day(row.at) : v("Not with the organizer yet")}</small></span>
        <a className={own.link} href={`${explorer}${row.out.hash}`} target="_blank" rel="noopener noreferrer" aria-label={v("See on Stellar")}><RiArrowRightUpLine size={20} aria-hidden="true" /></a>
      </li>)}</ul>}
    {!all && rows.length > SHOWN && <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull} ${styles.mt3}`} onClick={() => setAll(true)}>
      {v("Show all {n}", { n: rows.length })}</button>}
    <CauseGallery photos={gallery.photos} at={gallery.at} onClose={() => setGallery(current => ({ ...current, at: null }))} labels={galleryLabels(t, v("Photos of what it bought"))} />
  </section>;
}
