"use client";

import { RiArrowRightSLine, RiCheckboxCircleFill, RiMegaphoneLine, RiRefreshLine, RiUser3Line } from "@remixicon/react";
import { memo, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AccountAvatar from "@/components/AccountAvatar";
import PersonLink from "@/components/ui/PersonLink";
import MediaImg from "@/components/ui/MediaImg";
import { publicAccountPhotoUrl } from "@/lib/public-account-photo";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatUsdcList } from "@/lib/usdc-money";
import { CAUSE_DATE_LOCALES, formatCauseDate } from "@/lib/cause-date";
import type { Locale } from "@/lib/i18n/config";
import { CAUSE_V2_ACTIVITY_DONATIONS, causeV2ActivityDays, type CauseV2Activity, type CauseV2ActivityDonation } from "@/lib/cause-v2-activity";
import { askedGift, askGift, takeCauseV2Donation, withJustDonated } from "@/lib/cause-v2-just-donated";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { CauseSheet, LocalDate, useClientReady } from "./CauseParts";
import { CauseRowComment, useCauseRowComments } from "./CauseDonorComments";
import { useCauseCopy, useCauseLocale } from "./useCauseCopy";
import styles from "./CauseSource.module.css";

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const usd = (amount: string) => `$${Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const time = (iso: string, locale: Locale) => new Date(iso).toLocaleTimeString(CAUSE_DATE_LOCALES[locale], { hour: "2-digit", minute: "2-digit" });
type Money = { asset: "XLM" | "USDC"; dollarsOnly: boolean };
/** The amount a donation row and its Details sheet lead with; null keeps the XLM display (an XLM viewer, an XLM cause). */
const dollars = (row: CauseV2ActivityDonation, { asset, dollarsOnly }: Money, t: ReturnType<typeof useCauseCopy>) => asset === "USDC" ? formatUsdcList(row.grossStroops)
  : dollarsOnly ? row.amountUsd ? `≈ ${usd(row.amountUsd)}` : t("Value unavailable") : null;

/** The least a donation takes with the gap to the next (CauseSource.module.css .caItem, .caRail), in px. */
const ROW_PX = 98;

/**
 * One side of a cause's activity (prototype `ActivityTimeline`), in one card: the confirmed donations grouped by day
 * (the Activity tab) or the organizer's updates (the Proof tab). The prototype's switch between them is gone (owner,
 * 22 Dec 2026). Donors read "Anonymous" unless that donation showed
 * their @username (Review's toggle, on by default for a donor with one since 4 Dec 2026). Days and times are written in
 * the viewer's own zone once the page hydrates.
 */
export default function CauseActivityFeed({ causeId, routeId, donorCount, activity, organizer, onRefresh, refreshing = false, asset = "XLM", dollarsOnly = false, only: source, outsideUrl, whole = true }: {
  /** The Cause v2 id: a donation this tab just confirmed to it is listed even when the page is a copy from before it. */
  causeId?: string;
  /** The cause's route id (`v3-12`): donor comments show under their donation, and the viewer's own rows can take one. */
  routeId?: string;
  /** The confirmed on-chain donor count, so an empty list never reads as "nobody gave". */
  donorCount: number;
  activity: CauseV2Activity;
  organizer: string;
  onRefresh: () => void;
  refreshing?: boolean;
  /** The cause's token. A USDC (v3) donation's units are dollars exactly: "$2.00", never "2.00 XLM". */
  asset?: "XLM" | "USDC";
  /** A USDC viewer on an XLM cause (owner decision, 7 Dec 2026): only the dollar value at the time of the donation, or
   *  "Value unavailable", never its XLM. */
  dollarsOnly?: boolean;
  /** Which side: donations or updates. */
  only: "User" | "Organizer";
  /** The cause's contract on Stellar, once funding is over: donors with no row here (a gift made outside the app, or
   *  by an account since deleted) are pointed there instead of to a list that never comes. */
  outsideUrl?: string;
  /** False while the page comes in (useLowOnPage): only as many donations as a window can hold, so none is missing
   *  wherever the list begins. */
  whole?: boolean;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const ready = useClientReady();
  const [detail, setDetail] = useState<CauseV2ActivityDonation | null>(null);
  const [justDonated, setJustDonated] = useState<CauseV2ActivityDonation | null>(null);
  const router = useRouter();
  const comments = useCauseRowComments(routeId);
  // After Done or Back from a donation, this page can be the router's copy from before it ("No donations yet"). The
  // donation this tab just confirmed (lib/cause-v2-just-donated) is listed at once, as the donor chose to appear, and
  // the page is read again from the server, whose rows then replace it. Taken once; a frame later, so a remount in
  // development (Strict Mode) does not lose it.
  useEffect(() => {
    if (!causeId) return;
    let active = true;
    const frame = window.requestAnimationFrame(() => {
      void sessionOwnerId().then(ownerId => {
        if (!active) return;
        let row: CauseV2ActivityDonation | null = null;
        try { row = takeCauseV2Donation(window.sessionStorage, causeId, ownerId, Date.now()); } catch { /* Storage blocked: the server read decides. */ }
        if (!row) return;
        setJustDonated(row);
        startTransition(() => router.refresh());
      });
    });
    return () => { active = false; window.cancelAnimationFrame(frame); };
  }, [causeId, router]);
  const { donations, updates } = withJustDonated(activity, justDonated);
  // The viewer's own gifts past the newest 50: their comments (to remove), and the newest one that can still take one.
  const listed = new Set(donations.map(row => row.transactionHash)), { own, free } = comments.standing;
  const older = donations.length < CAUSE_V2_ACTIVITY_DONATIONS ? [] : [
    ...[...comments.byHash.values()].filter(comment => own.includes(comment.id) && !listed.has(comment.transactionHash)).map(comment => comment.transactionHash),
    ...free.filter(hash => !listed.has(hash)).slice(0, 1)];
  const days = useMemo(() => ready ? causeV2ActivityDays(withJustDonated(activity, justDonated).donations.slice(0, whole ? undefined : Math.ceil(window.innerHeight / ROW_PX)),
    iso => formatCauseDate(seconds(iso), locale).toLocaleUpperCase()) : [], [ready, whole, activity, justDonated, locale]);
  const amount = detail && dollars(detail, { asset, dollarsOnly }, t);

  // Under the Proof tab's card, which already says when nothing was shown yet: a second "nothing" is not drawn. A failed read is.
  if (source === "Organizer" && activity.updatesAvailable && updates.length === 0) return null;
  return <>
    <div className={styles.feed} data-testid="cause-activity-feed">
      {source === "User" && donations.length > 0 && <header className={styles.caHead}>
        <div>
          <h3 className={styles.labelLg}>{t("Donor activity")}</h3>
          <p className={`${styles.paraSm} ${styles.sub}`}>{t("Confirmed app donations · Testnet")}</p>
          <p className={`${styles.paraXs} ${styles.sub} ${styles.tabular}`} style={{ marginTop: 8 }}>
            {/* The read stops at the newest 50, so a full list never reads as every donation. */}
            {donations.length >= CAUSE_V2_ACTIVITY_DONATIONS ? t("Latest {n} donations", { n: donations.length })
              : donations.length === 1 ? t("1 record shown") : t("{n} records shown", { n: donations.length })}</p>
        </div>
        <button type="button" className={styles.caRefresh} data-busy={refreshing || undefined} aria-label={t("Refresh activity")}
          disabled={refreshing} onClick={onRefresh}><RiRefreshLine size={20} aria-hidden="true" /></button>
      </header>}

      {source === "User" && donations.length === 0 && <div className={styles.empty}>
        <h3>{!activity.donationsAvailable && donorCount > 0 ? t("Donations couldn't be loaded right now.")
          : donorCount > 0 ? t(outsideUrl ? "Donations aren't listed here" : "No donations listed yet") : t("No donations yet")}</h3>
        {donorCount > 0 && activity.donationsAvailable && (outsideUrl ? <p>{donorCount === 1
          ? t("1 donor gave, confirmed on Stellar.")
          : t("{n} donors gave, confirmed on Stellar.", { n: donorCount.toLocaleString("en-US") })}{" "}
          <a className={styles.textLink} href={outsideUrl} target="_blank" rel="noreferrer">{t("See on Stellar")}</a></p> : <p>{donorCount === 1
          ? t("1 donor gave, confirmed on Stellar. Each donation will be listed here.")
          : t("{n} donors gave, confirmed on Stellar. Each donation will be listed here.", { n: donorCount.toLocaleString("en-US") })}</p>)}
        {!activity.donationsAvailable && donorCount > 0 && <button type="button" className={`${styles.link} ${styles.mt3}`} disabled={refreshing}
          onClick={onRefresh}>{t("Try again")}</button>}
      </div>}

      {source === "User" && days.map(({ day, rows }) => <section key={day}>
        <h4 className={styles.caDay}>{day}</h4>
        <div className={styles.caRail}>
          {rows.map(row => <DonationRow key={row.id} row={row} routeId={routeId} asset={asset} dollarsOnly={dollarsOnly} comment={comments.byHash.get(row.transactionHash)}
            mine={own.includes(comments.byHash.get(row.transactionHash)?.id ?? "")} free={free.includes(row.transactionHash)} onDetails={setDetail} onChange={comments.reload} />)}
        </div>
      </section>)}
      {source === "User" && routeId && whole && older.length > 0 && <section data-testid="cause-activity-older-comment">
        <h4 className={styles.caDay}>{t("Your comment")}</h4>
        {/* Whether those gifts were anonymous is not read here, so no `anonymous`: the sheet says the general rule. */}
        {older.map(hash => <CauseRowComment key={hash} routeId={routeId} transactionHash={hash} comment={comments.byHash.get(hash)} mine
          free={free.includes(hash)} who={{ handle: "you" }} onChange={() => void comments.reload()} />)}
      </section>}

      {source === "Organizer" && <header className={styles.caHead}><h3 className={styles.labelLg}>{t("Updates from the organizer")}</h3></header>}
      {source === "Organizer" && updates.length === 0 && <p className={`${styles.paraSm} ${styles.sub}`}>{t("Updates couldn't be loaded right now.")}</p>}
      {source === "Organizer" && updates.length > 0 && <div className={styles.caRail}>
        {updates.map(update => <article key={update.id} className={styles.caItem} data-testid="cause-activity-update">
          <span className={`${styles.caFace} ${styles.caOrg}`} aria-hidden="true"><RiMegaphoneLine size={18} /></span>
          <div className={styles.caMain}>
            <p className={styles.labelSm}>{organizer}<span className={`${styles.paraXs} ${styles.sub}`}>{" · "}
              <LocalDate seconds={seconds(update.createdAt)} locale={locale} /></span></p>
            <p className={styles.paraSm}>{update.title}</p>
            <p className={`${styles.caBubble} ${styles.paraSm}`}>{update.body}</p>
            {update.media.length > 0 && <div className={styles.pfPhotos}>
              {update.media.map(item => item.type === "video"
                ? <video key={item.url} src={item.url} muted playsInline controls />
                : <MediaImg key={item.url} src={item.url} alt="" loading="lazy" sizes="88px" maxWidth={256} />)}
            </div>}
          </div>
        </article>)}
      </div>}
    </div>

    <CauseSheet open={detail !== null} onClose={() => setDetail(null)} title={t("Donation")} closeLabel={t("Close")}>
      {detail && <dl className={styles.caRows}>
        <div><dt>{t("From")}</dt><dd>{detail.donor ?? t("Anonymous")}<PersonLink handle={detail.donor} /></dd></div>
        {amount !== null ? <div><dt>{t("Amount")}</dt><dd>{amount}</dd></div> : <>
          {detail.amountUsd && <div><dt>{t("Amount")}</dt><dd>{usd(detail.amountUsd)}</dd></div>}
          <div><dt>{t("In XLM")}</dt><dd>{formatXlmDisplay(detail.grossStroops)} XLM</dd></div></>}
        <div><dt>{t("When")}</dt><dd>{formatCauseDate(seconds(detail.confirmedAt), locale)}, {time(detail.confirmedAt, locale)}</dd></div>
        <div><dt>{t("Status")}</dt><dd>{t("Confirmed")}</dd></div>
        <div><dt>{t("Network")}</dt><dd>Stellar Testnet</dd></div>
        {/* An Anonymous donation has no receipt link here (Privacy): only a donor shown by @username links to Stellar. */}
        {detail.donor && <div><dt>{t("Transaction")}</dt><dd><a href={`https://stellar.expert/explorer/testnet/tx/${detail.transactionHash}`} target="_blank" rel="noreferrer">
          {`${detail.transactionHash.slice(0, 6)}…${detail.transactionHash.slice(-4)}`}</a></dd></div>}
      </dl>}
    </CauseSheet>
  </>;
}

/** One donation in the list. Memoized: the comments, then the viewer's own gifts, are read once the page is in, and each
 *  answer drew all fifty rows again. */
const DonationRow = memo(function DonationRow({ row, routeId, comment, mine, free, onDetails, onChange, ...money }: Money &
  Pick<Parameters<typeof CauseRowComment>[0], "comment" | "mine" | "free"> & {
  row: CauseV2ActivityDonation; routeId?: string; onDetails: (row: CauseV2ActivityDonation) => void; onChange: () => Promise<void>;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const amount = dollars(row, money, t);
  // View your comment on Thank you: the page stands at that gift, once the router has put the page itself in place.
  const node = useRef<HTMLElement>(null);
  useEffect(() => {
    if (askedGift() !== row.transactionHash) return;
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => {
      askGift("");
      node.current?.scrollIntoView({ block: "center", behavior: "instant" });
      node.current?.focus({ preventScroll: true });
    }); });
    return () => cancelAnimationFrame(frame);
  }, [row.transactionHash]);
  return <article ref={node} tabIndex={-1} className={styles.caItem} data-testid="cause-activity-donation">
    <span className={styles.caFace} aria-hidden="true">{row.donor && publicAccountPhotoUrl(row.donorPhotoUrl, row.donor.slice(1))
      ? <AccountAvatar name={row.donor.slice(1)} photoUrl={row.donorPhotoUrl!} size={40} alt="" />
      : row.donor ? row.donor.slice(1, 3).toUpperCase() : <RiUser3Line size={18} />}</span>
    <div className={styles.caMain}>
      <p className={styles.labelSm}>{row.donor ?? t("Anonymous")}<span className={`${styles.paraXs} ${styles.sub}`}>{" · "}{time(row.confirmedAt, locale)}</span></p>
      <p className={`${styles.paraSm} ${styles.tabular}`}>{t("Donated")} <b className={styles.caAmount}>{amount ?? `${formatXlmDisplay(row.grossStroops)} XLM`}</b>
        {amount === null && row.amountUsd && <span className={styles.sub}>{` ≈ ${usd(row.amountUsd)}`}</span>}</p>
      <p className={styles.caMeta}>
        <span className={styles.caOk}><RiCheckboxCircleFill size={16} aria-hidden="true" />{t("Confirmed Testnet")}</span>
        <button type="button" className={`${styles.link} ${styles.caMore}`} aria-haspopup="dialog" onClick={() => onDetails(row)}>
          {t("Details")}<RiArrowRightSLine size={16} aria-hidden="true" /></button>
      </p>
      {routeId && <CauseRowComment routeId={routeId} transactionHash={row.transactionHash} comment={comment} mine={mine} free={free}
        who={{ handle: row.donor?.slice(1) ?? null, photoUrl: row.donorPhotoUrl, anonymous: !row.donor }} onChange={() => void onChange()} />}
    </div>
    <PersonLink handle={row.donor} photo={52} top={-2} />
  </article>;
});
