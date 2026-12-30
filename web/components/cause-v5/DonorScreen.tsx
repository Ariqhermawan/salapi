"use client";

// The page donors read for a Cause v5 (/cause/v5-<n>): the live cause page's parts and layout (components/screens/
// CauseV2DetailScreen.tsx) with "Where the money went" (board Y4) as its Proof tab and no escrow or ratings. It never
// names the exchange, its address or a memo (they are not in the view), never calls money on its way paid out, and
// speaks of refunds only once they are open (RefundCard.tsx).
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { RiArrowRightSLine, RiBookmarkFill, RiBookmarkLine, RiFlagLine, RiMoreFill, RiPlayFill, RiSettings3Line, RiShareLine } from "@remixicon/react";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import CauseActivityFeed from "@/components/cause/CauseActivityFeed";
import CauseBudget from "@/components/cause/CauseBudget";
import CauseDonorComments from "@/components/cause/CauseDonorComments";
import { CauseFeeRow, CauseOrganizerCard } from "@/components/cause/CauseFacts";
import { CauseGallery, CauseSheet, CauseToast, LastDayClock, LocalDate, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import { useLowOnPage } from "@/components/cause/useLowOnPage";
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
import kit from "@/components/wallet/WalletKit.module.css";
import { drawCausePoster } from "@/lib/cause-poster";
import { causeV5Activity } from "@/lib/cause-v5-card";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { causeV5Refunding, type CauseV5PublicView, type CauseV5RefundActions } from "@/lib/cause-v5-view";
import { causeDaysLeft, causeStoryStart, causeV2StoryText } from "@/lib/cause-v2-view";
import { categorySlug } from "@/lib/donate-catalog";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "@/lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "@/lib/i18n/cause-v5-returns";
import { keepCauseCard, shownCover } from "@/lib/ui/cause-card-handoff";
import { connectionAllowsExtras } from "@/lib/ui/screen-settled";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
import { useGoBack } from "@/lib/ui/useGoBack";
import { readCauseV5 } from "@/lib/ui/useCauseAhead";
import { useNewest } from "@/lib/ui/useNewReads";
import { askedGift } from "@/lib/cause-v2-just-donated";
import { useSavedCauses } from "@/lib/ui/useSavedCauses";
import { formatUsdcList, usdcUnitsToCentsExact } from "@/lib/usdc-money";
import { failureSentence } from "@/lib/spend-check";
import MoneyWent, { galleryLabels } from "./MoneyWent";
import RefundCard, { refundUnits, type RefundStatus } from "./RefundCard";

const TABS = ["Activity", "Proof"] as const;
const usdc = (units: string) => formatUsdcList(units).replace("$", "");

/** `now`: the server's clock in milliseconds, so the first client frame matches the markup. `isOwner`: the reader runs it.
 *  `refund`: what this reader can take back, once refunds are open. */
export default function DonorScreen({ view: given, isOwner, now, refund }: { view: CauseV5PublicView; isOwner: boolean; now: number;
  refund?: { status: RefundStatus; actions: CauseV5RefundActions } }) {
  const view = useNewest(given.routeId, given, now, signal => readCauseV5(given.routeId, signal));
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
  const [tab, setTab] = useState<(typeof TABS)[number]>(!askedGift() && (search?.get("tab") !== "activity" && moved || search?.get("tab") === "proof") ? "Proof" : "Activity");
  const tabsRef = useRef<HTMLDivElement>(null);
  const drawn = useLowOnPage(tabsRef, { beside: web });
  const [refreshing, startRefresh] = useTransition();
  const [options, setOptions] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");
  // Money this reader can take back: it stands in the bar, where Donate was, as the card itself is under the first screen.
  const [read, setOwed] = useState<string | null>(null), owed = read ?? (refund ? refundUnits(refund.status) : "0");
  // Refunds opened after this page was fetched ahead: the server is asked once for what this reader can take back.
  const refundsOpened = causeV5Refunding(view) && !causeV5Refunding(given);
  useEffect(() => { if (refundsOpened) router.refresh(); }, [refundsOpened, router]);
  const takeBack = !barInCard && owed !== "0";
  const savedCauses = useSavedCauses(true);
  const saved = savedCauses.ids.includes(routeId);

  const photos = page?.photos.length ? page.photos : view.photoUrl ? [view.photoUrl] : [];
  const cover = photos[0] ?? null, thumbs = Math.max(0, photos.length - 1) + (page?.video ? 1 : 0);
  const organizer = page?.organizer ? `@${page.organizer}` : `${view.creator.slice(0, 6)}…${view.creator.slice(-4)}`;
  // The tapped card's photo stays behind the cover until the cover is in. Read once: the page keeps its own card below.
  const [shown] = useState(() => shownCover(routeId));
  // Donate's loading frame names the cause at once (lib/ui/cause-card-handoff.ts).
  useEffect(() => { keepCauseCard(routeId, { title, cover, organizer, thumbs }); }, [routeId, title, cover, organizer, thumbs]);

  const story = causeV2StoryText(page?.story, view.summary);
  const storyStart = causeStoryStart(story);
  const goal = BigInt(view.goalUnits), donated = BigInt(view.donatedUnits);
  const progress = goal > 0n ? Math.min(100, Number(donated * 10_000n / goal) / 100) : 0;
  const goalCents = usdcUnitsToCentsExact(view.goalUnits);
  // `open` by the cause's own clock; Salapi may still hold it, and then no donation is taken.
  const open = state === "Open" && view.deadlineAt > now, taking = open && !view.held;
  useEffect(() => { if (taking && connectionAllowsExtras()) loadDonateScreen(routeId); }, [taking, routeId]);
  const deadline = String(Math.floor(view.deadlineAt / 1000)), clock = String(Math.floor(now / 1000));
  const days = causeDaysLeft(deadline, clock), lastDay = open && days === 0 ? Number(BigInt(deadline) - BigInt(clock)) : null;
  const donors = view.donorCount === 0 ? t("No donors yet") : view.donorCount === 1 ? t("1 donor") : t("{n} donors", { n: view.donorCount.toLocaleString("en-US") });
  const daysLeft = days === 1 ? t("1 day left") : t("{n} days left", { n: days });
  const left = view.poolUnits !== "0", returning = !!view.withdrawals?.some(out => out.stopped);
  const standing = state === "Frozen" ? { chip: v("Stopped"), tone: "warning", line: returning
      ? causeV5ReturnsCopy(locale)("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of the money that never reached the organizer.")
      : left
      ? r("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of what was never withdrawn.")
      : v("Salapi stopped this cause. It takes no donations, and the organizer can't withdraw.") }
    : state === "Refunding" && left ? { chip: t("Refunds open"), tone: "warning", line: r("Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn.") }
      : state === "Refunding" || state === "Closed" ? { chip: t("Closed"), tone: "faded", line: v("Donations and withdrawals are closed.") }
        : view.held ? { chip: t("Paused"), tone: "warning", line: t(CAUSE_HELD) }
        : state !== "Paused" && !open ? { chip: t("Closed"), tone: "faded", line: left ? v("Donations are closed. The organizer can still withdraw what was raised.")
          : v("Donations are closed, and nothing is left to withdraw.") } : null;

  const path = `/cause/${routeId}`;
  const goalMet = taking && goal > 0n && donated >= goal;
  const drawPoster = useCallback(() => drawCausePoster({
    eyebrow: t("Organized by {name}", { name: organizer }), cover: cover ?? undefined, title, lines: [story.slice(0, 160)].filter(Boolean),
    progress: goal > 0n ? { part: progress / 100, text: t("{raised} raised of {goal}", { raised: formatUsdcList(view.donatedUnits), goal: formatUsdcList(view.goalUnits) }),
      note: [goalMet ? causesCopy(locale, "Goal met, still open") : "", donors, open && days > 0 ? daysLeft : ""].filter(Boolean).join(" · ") } : undefined,
    footer: t("Give on Salapi · Powered by Stellar"),
  }), [t, organizer, cover, title, story, goal, progress, view.donatedUnits, view.goalUnits, goalMet, locale, donors, open, days, daysLeft]);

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
      setReportError(failureSentence(error, t("The report form could not be opened.")));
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
  const paused = state === "Paused" || open && !taking;
  const ctaBar = <div className={styles.ctaBar} data-cause="" data-closed={(!taking && !paused && !takeBack) || undefined}>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnSave}`} aria-pressed={saved}
      aria-label={saved ? t("Remove from saved causes") : t("Save this cause")} aria-busy={savedCauses.pending === routeId || undefined} onClick={() => void toggleSaved()}>
      {saved ? <RiBookmarkFill size={20} aria-hidden="true" /> : <RiBookmarkLine size={20} aria-hidden="true" />}</button>
    <button type="button" className={`${styles.btn} ${styles.btnSecondary}`} onClick={() => setSharing(true)}>{t("Share")}</button>
    {taking ? <Link className={primary} href={`/donate/${routeId}`} data-testid="cause-v5-donate" data-quick-donate="">{donate}</Link>
      : paused ? <button type="button" className={primary} disabled>{donate}</button>
        : takeBack && <button type="button" className={primary} onClick={() => {
          const card = document.getElementById("cause-v5-refund")?.closest("section");
          card?.scrollIntoView({ block: "center" });
          card?.querySelector("button")?.focus({ preventScroll: true });
        }}>{r("Take back {amount}", { amount: formatUsdcList(owed) })}</button>}
    {paused && <p>{t("Donations are paused.")}</p>}
  </div>;

  const files = page?.helpsProofs ?? [], filePhotos = files.filter(item => item.mimeType.startsWith("image/")).map(item => item.url);
  const storyBlock = <>
    {!!page?.budget.length && <CauseBudget lines={page.budget} goalCents={goalCents === null ? null : Number(goalCents)} web={web} />}
    <section className={`${styles.card} ${styles.story}`}>
      <h2 className={styles.cardTitle}>{t("Story")}</h2>
      <p className={styles.storyBody}>{!more && storyStart || story}</p>
      {storyStart && <button type="button" className={`${styles.link} ${styles.mt3}`} onClick={() => setMore(value => !value)}>{more ? t("Read less") : t("Read more")}</button>}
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
  const gifts = useMemo(() => causeV5Activity(view), [view]);

  return <>
    <main className={styles.screen} data-testid="cause-v5-detail" data-web-wide={web || undefined} data-web-cause={web || undefined}>
      <FloatingCauseHeader title={title} onBack={back} overlay backLabel={t("Back")}
        trailing={<button type="button" className={styles.iconBtn} aria-label={t("Cause options")} aria-haspopup="dialog" aria-busy={reportBusy || undefined}
          onClick={() => setOptions(true)}><RiMoreFill size={20} aria-hidden="true" /></button>} />

      <div className={styles.hero}>
        {cover ? <>
          <MediaImg className={styles.heroImage} style={shown} src={cover} alt="" fetchPriority="high" minWidth={384}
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
          <div className={styles.fundingAmounts}>
            <p className={styles.raised}><MoneyFlow value={usdc(view.donatedUnits)} /> USDC <span>{t("raised")}</span></p>
            <p className={styles.goal}>{t("of {goal}", { goal: `${usdc(view.goalUnits)} USDC` })}</p>
          </div>
          {goal > 0n && <div className={styles.progress} role="img" aria-label={t("{n}% of goal", { n: progress })}><span style={{ translate: `${(progress - 100).toFixed(2)}% 0` }} /></div>}
          <p className={styles.reach}>
            {lastDay !== null ? <LastDayClock seconds={lastDay} label={(hours, minutes, left) => ({ text: t("{clock} left", { clock: left }), aria: t("{hours} hours {minutes} minutes left", { hours, minutes }) })} />
              : state !== "Frozen" && <span>{view.deadlineAt > now ? daysLeft : <>{t("Closed")} <LocalDate seconds={deadline} locale={locale} withYear={false} /></>}</span>}
            {state !== "Frozen" && <span aria-hidden="true">·</span>}<span>{donors}</span>
          </p>
          {goalMet && <p className={styles.reach}>{t("The goal is reached, and you can still give.")}</p>}
          {standing && <div className={styles.standing} role="status">
            <span className={`${styles.badge} ${styles.chip}`} data-tone={standing.tone}>{standing.chip}</span>
            <p className={`${styles.paraXs} ${styles.sub}`}>{standing.line}</p>
          </div>}
          {barInCard && ctaBar}
        </section>
        {refund && <RefundCard routeId={routeId} stopped={state === "Frozen"} quiet={isOwner || !left && !returning} status={refund.status} actions={refund.actions} onToast={toast.show}
          onStatus={next => setOwed(refundUnits(next))} />}
        {!web && !moved && storyBlock}
        <WebColumn className={styles.webFeed}>
          <div ref={tabsRef} className={`${styles.segmented} ${styles.causeTabs}`} role="tablist" aria-label={t("Cause details")}>
            {TABS.map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => setTab(item)}>{t(item)}</button>)}</div>
          {tab === "Proof" ? <MoneyWent view={view} /> : drawn !== "none" && <CauseActivityFeed only="User" donorCount={view.donorCount} activity={gifts} organizer={organizer} asset="USDC" causeId={routeId} routeId={routeId}
            refreshing={refreshing} onRefresh={() => startRefresh(() => router.refresh())} whole={drawn === "all"} />}
        </WebColumn>
        {!web && moved && storyBlock}
      </WebColumn>
      {web && storyBlock}
      <div className={kit.powered}><PoweredBy label={t("Powered by")} /></div>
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
