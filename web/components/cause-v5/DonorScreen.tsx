"use client";

// The page donors read for a Cause v5 (/cause/v5-<n>): the live cause page's parts and layout (components/screens/
// CauseV2DetailScreen.tsx) with "Where the money went" (board Y4) as its Proof tab and no escrow or ratings. It never
// names the exchange, its address or a memo (they are not in the view), never calls money on its way paid out, and
// speaks of refunds only once they are open (RefundCard.tsx).
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { RiArrowRightSLine, RiArrowRightUpLine, RiBookmarkFill, RiBookmarkLine, RiFlagLine, RiMoreFill, RiPlayFill, RiSettings3Line, RiShareLine } from "@remixicon/react";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import CauseActivityFeed from "@/components/cause/CauseActivityFeed";
import CauseBudget from "@/components/cause/CauseBudget";
import CauseDonorComments from "@/components/cause/CauseDonorComments";
import { CauseFeeRow, CauseOrganizerCard } from "@/components/cause/CauseFacts";
import { CauseGallery, CauseSheet, CauseToast, LastDayClock, LocalDate, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import CausePartnerCard from "@/components/cause/CausePartner";
import CausePosterSheet from "@/components/cause/CausePosterSheet";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { CauseV1ReportSheet, submitCauseV1Report } from "@/components/screens/CauseV1DetailScreen";
import CauseOrganizerRow from "@/components/ui/CauseOrganizerRow";
import FloatingCauseHeader, { CausePageTitle } from "@/components/ui/FloatingCauseHeader";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { WebColumn, useWebLayoutShown, useWebView } from "@/components/WebView";
import { PoweredBy } from "@/components/wallet/WalletKit";
import styles from "@/components/cause/CauseSource.module.css";
import { drawCausePoster } from "@/lib/cause-poster";
import type { CauseV5PublicProof, CauseV5PublicView, CauseV5PublicWithdrawal, CauseV5RefundActions } from "@/lib/cause-v5-view";
import { causeDaysLeft, causeV2StoryText } from "@/lib/cause-v2-view";
import { categorySlug } from "@/lib/donate-catalog";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "@/lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";
import { keepCauseCard } from "@/lib/ui/cause-card-handoff";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useSavedCauses } from "@/lib/ui/useSavedCauses";
import { formatUsdcList, usdcUnitsToCentsExact } from "@/lib/usdc-money";
import own from "./CauseV5.module.css";
import RefundCard, { type RefundStatus } from "./RefundCard";

const TABS = ["Activity", "Proof"] as const;
const SHOWN = 4;
const usdc = (units: string) => formatUsdcList(units).replace("$", "");

/** `now`: the server's clock in milliseconds, so the first client frame matches the markup. `isOwner`: the reader runs it.
 *  `refund`: what this reader can take back, once refunds are open. */
export default function DonorScreen({ view, isOwner, now, refund }: { view: CauseV5PublicView; isOwner: boolean; now: number;
  refund?: { status: RefundStatus; actions: CauseV5RefundActions } }) {
  const { routeId, title, state, page } = view;
  const router = useRouter();
  const search = useSearchParams();
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const v = causeV5GiveCopy(locale), r = causeV5RefundCopy(locale);
  const web = useWebView(), barInCard = useWebLayoutShown();
  const frame = useAppFrame();
  const toast = useCauseToast();
  const back = useGoBack("/causes");
  const [more, setMore] = useState(false);
  const [photo, setPhoto] = useState<number | null>(null);
  const [file, setFile] = useState<number | null>(null);
  // Board Y4: once money has left the cause, where it went comes first, before the story on a phone.
  const moved = view.withdrawnUnits !== "0";
  const [tab, setTab] = useState<(typeof TABS)[number]>(search?.get("tab") !== "activity" && moved || search?.get("tab") === "proof" ? "Proof" : "Activity");
  const tabsRef = useRef<HTMLDivElement>(null);
  const [refreshing, startRefresh] = useTransition();
  const [options, setOptions] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  const savedCauses = useSavedCauses(true);
  const saved = savedCauses.ids.includes(routeId);

  const photos = page?.photos.length ? page.photos : view.photoUrl ? [view.photoUrl] : [];
  const cover = photos[0] ?? null;
  const organizer = page?.organizer ? `@${page.organizer}` : `${view.creator.slice(0, 6)}…${view.creator.slice(-4)}`;
  // Donate's loading frame names the cause at once (lib/ui/cause-card-handoff.ts).
  useEffect(() => { keepCauseCard(routeId, { title, cover, organizer }); }, [routeId, title, cover, organizer]);

  const story = causeV2StoryText(page?.story, view.summary);
  const long = story.length > 360;
  const goal = BigInt(view.goalUnits), donated = BigInt(view.donatedUnits);
  const progress = goal > 0n ? Math.min(100, Number(donated * 10_000n / goal) / 100) : 0;
  const goalCents = usdcUnitsToCentsExact(view.goalUnits);
  const taking = state === "Open" && view.deadlineAt > now;
  const deadline = String(Math.floor(view.deadlineAt / 1000)), clock = String(Math.floor(now / 1000));
  const days = causeDaysLeft(deadline, clock), lastDay = taking && days === 0 ? Number(BigInt(deadline) - BigInt(clock)) : null;
  const donors = view.donorCount === 0 ? t("No donors yet") : view.donorCount === 1 ? t("1 donor") : t("{n} donors", { n: view.donorCount.toLocaleString("en-US") });
  const daysLeft = days === 1 ? t("1 day left") : t("{n} days left", { n: days });
  const left = view.poolUnits !== "0", returning = !!view.withdrawals?.some(out => out.stopped);
  const standing = state === "Frozen" ? { chip: v("Stopped"), tone: "warning", line: returning
      ? causeV5ReturnsCopy(locale)("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of the money that never reached the organizer.")
      : left
      ? r("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of what was never withdrawn.")
      : v("Salapi stopped this cause. It takes no donations, and the organizer can't withdraw.") }
    : state === "Refunding" || state === "Closed" ? { chip: t("Closed"), tone: "faded", line: left && state === "Refunding"
      ? r("Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn.") : v("Donations and withdrawals are closed.") }
      : state !== "Paused" && !taking ? { chip: t("Closed"), tone: "faded", line: v("Donations are closed. The organizer can still withdraw what was raised.") } : null;

  const path = `/cause/${routeId}`;
  const drawPoster = useCallback(() => drawCausePoster({
    eyebrow: t("Organized by {name}", { name: organizer }), cover: cover ?? undefined, title, lines: [story.slice(0, 160)].filter(Boolean),
    progress: goal > 0n ? { part: progress / 100, text: t("{raised} raised of {goal}", { raised: formatUsdcList(view.donatedUnits), goal: formatUsdcList(view.goalUnits) }),
      note: [donors, taking && days > 0 ? daysLeft : ""].filter(Boolean).join(" · ") } : undefined,
    footer: t("Give on Salapi · Powered by Stellar"),
  }), [t, organizer, cover, title, story, goal, progress, view.donatedUnits, view.goalUnits, donors, taking, days, daysLeft]);

  async function toggleSaved() {
    const result = await savedCauses.toggle(routeId);
    if (result === "saved") toast.show(t("Saved. It is in Profile, Saved causes"));
    else if (result === "removed") toast.show(t("Removed from saved"));
    else if (result === "unverified") toast.show(t("Verify your account email to save causes."));
    else if (result === "error") toast.show(t("Saved causes could not be updated. Try again."));
  }

  /** A guest signs in first and comes back to the form (`?report=1`), as on every other cause. */
  const openReport = async (returning: boolean) => {
    setReportBusy(true); setReportError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error(t("Sign-in status could not be verified. Try opening the report again."));
      if (!auth.signedIn) {
        const signIn = `/signin?next=${encodeURIComponent(`${path}?report=1`)}`;
        if (returning) router.replace(signIn); else router.push(signIn);
        return;
      }
      setOptions(false); setReporting(true);
      window.history.replaceState(null, "", path);
    } catch (error) {
      setReportError(error instanceof Error ? error.message : t("The report form could not be opened."));
      setOptions(true);
    } finally { setReportBusy(false); }
  };
  const report = useRef(openReport);
  useEffect(() => { report.current = openReport; });
  const asked = useRef(false);
  const reportAsked = search?.get("report") === "1" && !isOwner;
  useEffect(() => {
    if (!reportAsked || asked.current) return;
    asked.current = true;
    void report.current(true);
  }, [reportAsked]);

  const manage = (onClick?: () => void) => <Link href={`/manage/${routeId}`} className={styles.navRow} onClick={onClick}>
    <span className={styles.methodBadge} aria-hidden="true"><RiSettings3Line size={20} /></span>
    <span className={styles.navRowText}><span className={styles.labelSm}>{t("Manage cause")}</span>
      <span className={`${styles.paraXs} ${styles.sub}`}>{t("You run this cause")}</span></span>
    <RiArrowRightSLine size={20} aria-hidden="true" />
  </Link>;
  const donate = <>{t("Donate")}<RiArrowRightSLine size={20} aria-hidden="true" /></>, primary = `${styles.btn} ${styles.btnPrimary}`;
  const paused = state === "Paused";
  const ctaBar = <div className={styles.ctaBar} data-cause="" data-closed={(!taking && !paused) || undefined}>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSave}`} aria-pressed={saved}
      aria-label={saved ? t("Remove from saved causes") : t("Save this cause")} aria-busy={savedCauses.pending === routeId || undefined} onClick={() => void toggleSaved()}>
      {saved ? <RiBookmarkFill size={20} aria-hidden="true" /> : <RiBookmarkLine size={20} aria-hidden="true" />}</button>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={() => setSharing(true)}>{t("Share")}</button>
    {taking ? <Link className={primary} href={`/donate/${routeId}`} data-testid="cause-v5-donate" data-quick-donate="">{donate}</Link>
      : paused && <button type="button" className={primary} disabled>{donate}</button>}
    {paused && <p>{t("Donations are paused.")}</p>}
  </div>;

  const files = page?.helpsProofs ?? [], filePhotos = files.filter(item => item.mimeType.startsWith("image/")).map(item => item.url);
  const storyBlock = <>
    {!!page?.budget.length && <CauseBudget lines={page.budget} goalCents={goalCents === null ? null : Number(goalCents)} web={web} />}
    <section className={`${styles.card} ${styles.story}`}>
      <h2 className={styles.cardTitle}>{t("Story")}</h2>
      <p className={styles.storyBody}>{!more && long ? `${story.slice(0, 360).trimEnd()}…` : story}</p>
      {long && <button type="button" className={`${styles.link} ${styles.mt3}`} onClick={() => setMore(value => !value)}>{more ? t("Read less") : t("Read more")}</button>}
      {!page && <p className={styles.storyMeta} role="status">{v("The full story can't be read right now.")}</p>}
      <p className={styles.storyMeta}>{t("Created")} <LocalDate seconds={Math.floor(view.createdAt / 1000)} locale={locale} /></p>
      {files.length > 0 && <div className={styles.needProof}>
        <h3>{t("Proof for the beneficiary")}</h3>
        {filePhotos.length > 0 && <div className={styles.thumbs}>{filePhotos.map((src, index) => <button key={src} type="button" onClick={() => setFile(index)}
          aria-label={t("Open proof photo {n} of {total}", { n: index + 1, total: filePhotos.length })}><MediaImg src={src} alt="" loading="lazy" sizes="72px" maxWidth={256} /></button>)}</div>}
        {files.filter(item => item.mimeType.startsWith("video/")).map(item => <video key={item.url} className={styles.needProofVideo} src={item.url} controls playsInline
          preload="metadata" aria-label={t("Proof video")} />)}
      </div>}
    </section>
    {/* The newest donor comments on a phone, as on every other cause (C14); See all opens Activity, where each sits under its donation. */}
    {!web && <CauseDonorComments routeId={routeId} preview={3} className={`${styles.card} ${styles.mt3} ${styles.comments}`}
      onSeeAll={() => { setTab("Activity"); tabsRef.current?.scrollIntoView({ block: "start" }); }} />}
  </>;
  const gifts = { donations: (view.gifts ?? []).map(gift => ({ id: gift.hash, donor: gift.donor, donorPhotoUrl: gift.donorPhotoUrl ?? undefined, grossStroops: gift.amountUnits,
    amountUsd: null, confirmedAt: new Date(gift.at).toISOString(), transactionHash: gift.hash })), donationsAvailable: view.gifts !== null, updates: [], updatesAvailable: true };

  return <>
    <main className={styles.screen} data-testid="cause-v5-detail" data-web-wide={web || undefined} data-web-cause={web || undefined}>
      <FloatingCauseHeader title={title} onBack={back} overlay backLabel={t("Back")}
        trailing={<button type="button" className={styles.iconBtn} aria-label={t("Cause options")} aria-haspopup="dialog" aria-busy={reportBusy || undefined}
          onClick={() => setOptions(true)}><RiMoreFill size={20} aria-hidden="true" /></button>} />

      <div className={styles.hero}>
        {cover ? <>
          <MediaImg className={styles.heroImage} src={cover} alt="" fetchPriority="high" minWidth={384}
            sizes={`${web ? "(min-width: 1024px) and (pointer: fine) 820px, " : ""}(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px`} />
          <button type="button" className={styles.heroOpen} onClick={() => setPhoto(0)} aria-label={page?.video
            ? t("Open photos and video, {n} in total", { n: photos.length + 1 }) : t("Open photos, {n} in total", { n: photos.length })} />
        </> : <div className={styles.coverEmpty} />}
        <div className={styles.heroBadges}><span className={`${styles.badge} ${styles.cat}`} data-cat={categorySlug(view.category)}>{t.text(view.category)}</span></div>
      </div>
      {(photos.length > 1 || page?.video) && <div className={styles.thumbs}>
        {photos.slice(1).map((src, index) => <button key={src} type="button" onClick={() => setPhoto(index + 1)}
          aria-label={t("Open photo {n} of {total}", { n: index + 2, total: photos.length })}><MediaImg src={src} alt="" loading="lazy" sizes="72px" maxWidth={256} /></button>)}
        {page?.video && <button type="button" className={styles.thumbVideo} aria-label={t("Open the cause video")} onClick={() => setPhoto(photos.length)}>
          <video src={`${page.video}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
          <span className={styles.thumbPlay} aria-hidden="true"><RiPlayFill size={16} /></span></button>}
      </div>}

      <CausePageTitle className={styles.title} title={title} />
      {isOwner && <section className={styles.rows}>{manage()}</section>}
      <CauseOrganizerCard>
        <CauseOrganizerRow wallet={view.creator} place={page?.location} handle={page?.organizer} />
        <CauseFeeRow bps={view.organizerFeeBps} />
      </CauseOrganizerCard>
      {page?.partner && <CausePartnerCard partner={{ ...page.partner, cause: title }} web={web} />}

      <WebColumn className={styles.webAside}>
        <section className={`${styles.card} ${styles.funding}`} aria-label={t("Cause funding")}>
          <div className={styles.fundingTop}>
            <p className={styles.raised}><MoneyFlow value={usdc(view.donatedUnits)} /> <span className={styles.unit}>USDC</span></p>
            <p className={styles.goal}>{t("of {goal}", { goal: `${usdc(view.goalUnits)} USDC` })}</p>
          </div>
          {goal > 0n && <div className={styles.progress} role="img" aria-label={t("{n}% of goal", { n: progress })}><span style={{ translate: `${(progress - 100).toFixed(2)}% 0` }} /></div>}
          <p className={styles.reach}>
            {lastDay !== null ? <LastDayClock seconds={lastDay} label={(hours, minutes, left) => ({ text: t("{clock} left", { clock: left }), aria: t("{hours} hours {minutes} minutes left", { hours, minutes }) })} />
              : standing?.tone !== "warning" && <span>{view.deadlineAt > now ? daysLeft : <>{t("Closed")} <LocalDate seconds={deadline} locale={locale} withYear={false} /></>}</span>}
            {standing?.tone !== "warning" && <span aria-hidden="true">·</span>}<span>{donors}</span>
          </p>
          {taking && goal > 0n && donated >= goal && <p className={styles.reach}>{v("The goal is reached, and you can still give.")}</p>}
          {standing && <div className={styles.standing} role="status">
            <span className={`${styles.badge} ${styles.chip}`} data-tone={standing.tone}>{standing.chip}</span>
            <p className={`${styles.paraXs} ${styles.sub}`}>{standing.line}</p>
          </div>}
          {barInCard && ctaBar}
        </section>
        {refund && <RefundCard routeId={routeId} stopped={state === "Frozen"} quiet={isOwner || !left && !returning} status={refund.status} actions={refund.actions} onToast={toast.show} />}
        {!web && !moved && storyBlock}
        <WebColumn className={styles.webFeed}>
          <div ref={tabsRef} className={`${styles.segmented} ${styles.causeTabs}`} role="tablist" aria-label={t("Cause details")}>
            {TABS.map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}</div>
          {tab === "Proof" ? <MoneyWent view={view} /> : <CauseActivityFeed only="User" donorCount={view.donorCount} activity={gifts} organizer={organizer} asset="USDC" causeId={routeId} routeId={routeId}
            refreshing={refreshing} onRefresh={() => startRefresh(() => router.refresh())} />}
        </WebColumn>
        {!web && moved && storyBlock}
      </WebColumn>
      {web && storyBlock}
      <PoweredBy label={t("Powered by")} />
    </main>

    {frame && !barInCard && createPortal(ctaBar, frame)}
    <CauseGallery photos={photos} video={page?.video ?? undefined} at={photo} onClose={() => setPhoto(null)}
      labels={galleryLabels(t, page?.video ? t("Photos and video") : t("Photos"), t("Cause video"))} />
    <CauseGallery photos={filePhotos} at={file} onClose={() => setFile(null)} labels={galleryLabels(t, t("Proof for the beneficiary"))} />
    <CausePosterSheet open={sharing} onClose={() => setSharing(false)} draw={drawPoster} fileName={`salapi-${routeId}.png`}
      text={typeof window === "undefined" ? path : `${window.location.origin}${path}`} onToast={toast.show} />
    <CauseV1ReportSheet layer={frame} open={reporting && !isOwner} causeId={routeId} name={title}
      onClose={() => setReporting(false)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />
    <CauseSheet open={options} onClose={() => setOptions(false)} title={t("Cause options")} closeLabel={t("Close")}>
      <section className={styles.rows} style={{ marginBottom: 0 }}>
        {isOwner && manage(() => setOptions(false))}
        <button type="button" className={styles.navRow} onClick={() => { setOptions(false); setSharing(true); }}>
          <span className={styles.methodBadge} aria-hidden="true"><RiShareLine size={20} /></span><span className={styles.labelSm}>{t("Share")}</span></button>
        <button type="button" className={styles.navRow} onClick={() => { setOptions(false); void toggleSaved(); }}>
          <span className={styles.methodBadge} aria-hidden="true">{saved ? <RiBookmarkFill size={20} /> : <RiBookmarkLine size={20} />}</span>
          <span className={styles.labelSm}>{saved ? t("Remove from saved") : t("Save this cause")}</span></button>
        {!isOwner && <button type="button" className={styles.navRow} aria-busy={reportBusy || undefined} disabled={reportBusy} onClick={() => void openReport(false)}>
          <span className={styles.methodBadge} aria-hidden="true"><RiFlagLine size={20} /></span><span className={styles.labelSm}>{t("Report this cause")}</span></button>}
      </section>
      {reportError && <p className={styles.error} role="status">{reportError}</p>}
    </CauseSheet>
    <CauseToast message={toast.message} open={toast.open} />
  </>;
}

function galleryLabels(t: ReturnType<typeof useCauseCopy>, dialog: string, video?: string) {
  return { dialog, close: t("Close photos"), previous: t("Previous photo"), next: t("Next photo"), ...(video ? { video } : {}),
    count: (n: number, total: number) => t("{n} of {total}", { n, total }), photo: (n: number, total: number) => t("Photo {n} of {total}", { n, total }) };
}

/** Board Y4: every withdrawal and every set of photos, newest first. The money in another currency is not shown: the
 *  receipt in the photos has it, and Salapi does not read it. */
function MoneyWent({ view }: { view: CauseV5PublicView }) {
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
  return <section className={styles.card} aria-labelledby="cause-v5-money" data-testid="cause-v5-money">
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
