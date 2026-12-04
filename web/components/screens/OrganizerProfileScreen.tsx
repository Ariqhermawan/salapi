"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { CheckCircle, FileText, Flag, GridFour, ImageSquare, Info, ListBullets, Star } from "@phosphor-icons/react";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { CatalogSkeleton, FeaturedCard, SmallCard } from "./PrototypeCausesScreen";
import { SkeletonLine, SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { CauseV1ReportSheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { causeCardAmounts, formatUsdCents } from "@/lib/ui/cause-amounts";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { estimateUsdc, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import { readPublicCampaigns } from "@/lib/ui/public-read";
import { useGoBack } from "@/lib/ui/useGoBack";
import { causeV1DetailPath, causeV1DonationPath } from "@/lib/cause-v1-route";
import type { OrganizerCause } from "@/lib/cause-organizer";
import type { Campaign } from "@/lib/campaign";
import { d4CampaignStatus } from "@/lib/campaign-discovery";
import { causeBrowseStatus } from "@/lib/donate-catalog";
import { PROTOTYPE_CAUSES, sampleOrganizerRating, type PrototypeCause } from "@/lib/prototype-causes";
import { useT } from "@/components/I18nProvider";
import { organizerProfileCopy, type OrganizerProfileCopy, type OrganizerProfilePhrase } from "@/lib/i18n/organizer-profile";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { useSavedCauses, type SavedCauseToggle } from "@/lib/ui/useSavedCauses";
import { CauseScreenHeader, useCauseToast } from "./CauseOrganizerParts";
import styles from "./OrganizerProfileScreen.module.css";

type LegacyCampaign = Omit<Campaign, "contribution">;
type ProfileCause = {
  card: PrototypeCause;
  href: string;
  donate: string | null;
  raised: bigint;
  finished: boolean;
  proofDocumented: boolean;
  reportId?: string;
  version: "v1" | "v2" | "legacy" | "preview";
};

const tabs = [{ key: "", label: "Running" }, { key: "completed", label: "Completed" }, { key: "trust", label: "Trust" }] as const;
// The D4 archive is read a page of 10 at a time; this organizer's legacy causes are gathered from up to 10 pages
// in the background, so there is no "Load older causes" control (the source has none).
const LEGACY_PAGES = 10;
const SAVE_TOAST: Partial<Record<SavedCauseToggle, OrganizerProfilePhrase>> = {
  saved: "Saved. It is in You, Saved causes", removed: "Removed from saved",
  error: "Saved causes could not be updated. Try again.", unverified: "Verify your account email to save causes.",
};
// Total raised as the prototype writes it (`usd(raised)`: "$3,872.53"), converted once from the summed stroops at
// the current quote. The live figure is a market estimate, said to assistive technology (owner decision, 3 Dec
// 2026: the prototype's look). Without a quote the on-chain XLM is shown, as on the cards, never a dropped figure.
const amount = (stroops: bigint, prices: MarketPriceResult | null) => {
  const estimate = prices ? estimateUsdc(stroops.toString(), prices) : null;
  return estimate === null || !Number.isFinite(estimate * 100)
    ? { text: `${formatXlmDisplay(stroops)} XLM`, estimate: false }
    : { text: formatUsdCents(Math.round(estimate * 100)), estimate: stroops > 0n };
};
const previewAmount = (cents: bigint) => ({ text: formatUsdCents(Number(cents)), estimate: false });

function publicCard(cause: OrganizerCause, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null, avatar?: string | null): ProfileCause {
  const status = causeBrowseStatus(cause, now);
  const id = cause.version === "v1" ? cause.id : `v2-${cause.id}`;
  const href = cause.version === "v1" ? causeV1DetailPath(id) : `/cause/${id}`;
  const goal = BigInt(cause.goal);
  const raised = BigInt(cause.netTotal);
  const amounts = causeCardAmounts(cause, prices);
  const finished = status === "Released" || status === "Closed";
  return {
    version: cause.version, href, raised, finished, proofDocumented: cause.proofDocumented,
    reportId: cause.version === "v2" ? `v2-${cause.id}` : cause.version === "v1" ? cause.id : undefined,
    // Prototype Organizer30: Donate gives to the running cause in view, whatever its stage; the donate page says
    // when that cause no longer takes donations (v1 is closed to new donations and opens its own page).
    donate: finished ? null : cause.version === "v1" ? causeV1DonationPath(id) : causeV2DonatePath(cause.id),
    card: {
      id, title: cause.title, category: cause.category, organizer: `@${handle}`, place: cause.location, avatar: avatar ?? undefined,
      organizerRating: rating?.figure, organizerRatingCount: rating?.count,
      image: cause.coverSrc, status, raised: amounts.raisedCents, target: amounts.targetCents,
      raisedDisplay: amounts.raisedDisplay, targetDisplay: amounts.targetDisplay, raisedEstimate: amounts.raisedEstimate,
      progressPercentOverride: goal > 0n ? Number((raised * 10_000n) / goal) / 100 : undefined,
      donors: cause.donorCount, organizerFeeBps: 0,
    },
  };
}

function legacyCard(cause: LegacyCampaign, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null, avatar?: string | null): ProfileCause {
  const text = d4CampaignStatus(cause, BigInt(now));
  const status = (text === "Ended" || text === "Ready to close" ? "Closed" : text) as PrototypeCause["status"];
  const href = `/campaigns?id=${encodeURIComponent(cause.id)}`;
  const raised = BigInt(cause.total);
  const amounts = causeCardAmounts({ netTotal: cause.total, goal: "0", goalUsdCents: null }, prices);
  const finished = cause.state === "Closed" || cause.state === "Released";
  return {
    version: "legacy", href, raised, finished,
    proofDocumented: !!cause.proofHash && (cause.approvals.length >= 2 || cause.state === "Released"),
    donate: finished ? null : href,
    card: { id: `legacy-${cause.id}`, title: cause.title, category: "Testnet cause", organizer: `@${handle}`, place: "", avatar: avatar ?? undefined,
      organizerRating: rating?.figure, organizerRatingCount: rating?.count, status,
      raised: amounts.raisedCents, target: 0, raisedDisplay: amounts.raisedDisplay, donors: 0, organizerFeeBps: 0 },
  };
}

function previewCards(handle: string): ProfileCause[] {
  return PROTOTYPE_CAUSES.filter(cause => cause.organizer === `@${handle}`).map(cause => ({
    version: "preview",
    card: cause,
    href: `/cause/${cause.id}`,
    donate: cause.status === "Released" ? null : `/donate/${cause.id}`,
    raised: BigInt(cause.raised),
    finished: cause.status === "Released",
    proofDocumented: cause.status === "Released" && !!cause.proofNote,
  }));
}

/** Source Organizer30 "Total raised" BottomSheet: a handle, what each cause raised in one bordered list, the
 *  sum, and Got it. The sheet itself takes focus, so no control shows a focus ring when it opens. */
function TotalRaisedSheet({ causes, total, format, onClose, c }: {
  causes: ProfileCause[]; total: bigint; format: (value: bigint) => ReactNode; onClose: () => void; c: OrganizerProfileCopy;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    const sheet = ref.current;
    if (!sheet) return;
    const opener = document.activeElement;
    const frame = sheet.closest<HTMLElement>(".sl-app-frame");
    function align() {
      const bounds = frame?.getBoundingClientRect();
      if (!bounds || !sheet) return;
      sheet.style.setProperty("--sheet-center", `${bounds.left + bounds.width / 2}px`);
      sheet.style.setProperty("--sheet-width", `${bounds.width}px`);
      sheet.style.setProperty("--sheet-bottom", `${Math.max(0, window.innerHeight - bounds.bottom)}px`);
    }
    align();
    sheet.showModal();
    body.current?.focus({ preventScroll: true });
    window.addEventListener("resize", align);
    return () => {
      window.removeEventListener("resize", align);
      sheet.close();
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={ref} className={styles.totalDialog} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={body} tabIndex={-1} className={styles.totalSheet}>
      <span className={styles.totalHandle} aria-hidden="true" />
      <h2 id={id}>{c("Total raised")}</h2>
      <p>{c("What each cause on this page has raised, and the sum.")}</p>
      <div className={styles.totalCard}>
        <ul className={styles.totalRows}>
          {causes.map(({ card, href, raised, finished }) => <li key={card.id}>
            <Link href={href} onClick={onClose}>
              {card.image ? <Image src={card.image} width={40} height={40} alt="" unoptimized />
                : <span className={styles.thumbnail} aria-hidden="true"><ImageSquare size={18} /></span>}
              <span className={styles.totalRowCopy}><strong className="sl-cause-title">{card.title}</strong><small>{finished ? c("Completed") : c("Running")}</small></span>
              <span className={styles.totalAmount}>{format(raised)}</span>
            </Link>
          </li>)}
        </ul>
        <div className={styles.totalSum}><strong>{c(causes.length === 1 ? "Total · {count} cause" : "Total · {count} causes", { count: causes.length })}</strong><strong>{format(total)}</strong></div>
      </div>
      <Btn onClick={onClose}>{c("Got it")}</Btn>
    </section>
  </dialog>;
}

export default function OrganizerProfileScreen({ handle, address, preview = false, unavailable = false }: {
  handle: string; address: string | null; preview?: boolean; unavailable?: boolean;
}) {
  const back = useGoBack("/causes");
  const { locale } = useT();
  const c = useMemo(() => organizerProfileCopy(locale), [locale]);
  const [toastNode, toast] = useCauseToast();
  const savedCauses = useSavedCauses(!preview);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { prices } = useMarketPrices();
  const [attempt, setAttempt] = useState(0);
  const organizer = usePublicCauseOrganizer(address, "profile", attempt);
  const [legacy, setLegacy] = useState<LegacyCampaign[]>([]);
  const [legacyClock, setLegacyClock] = useState("0");
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState(false);
  const [shown, setShown] = useState(0);
  const [following, setFollowing] = useState(false);
  const [report, setReport] = useState<{ layer: HTMLElement; causeId: string } | null>(null);
  const [reportChecking, setReportChecking] = useState(false);
  const [reportError, setReportError] = useState("");
  const reopenReport = useRef(false);
  const rail = useRef<HTMLDivElement>(null);
  const tabsId = useId();
  const currentTab = params.get("tab") === "trust" ? "trust" : params.get("tab") === "completed" ? "completed" : "";
  const list = params.get("view") === "list";
  const returnToReport = params.get("report") === "1";
  const totalOpen = params.get("total") === "open";
  const followKey = `salapi.organizer.follow.${handle}`;

  const loadLegacy = useCallback(async (signal?: AbortSignal) => {
    if (!address || preview) return;
    setLegacyLoading(true);
    setLegacyError(false);
    try {
      const found: LegacyCampaign[] = [];
      let before = "0";
      let clock = "0";
      for (let page = 0; page < LEGACY_PAGES; page += 1) {
        const result = await readPublicCampaigns(before);
        if (!result.ok) throw new Error(result.error);
        if (signal?.aborted) return;
        clock = result.now;
        found.push(...result.campaigns.filter(item => item.config.creator === address && !found.some(existing => existing.id === item.id)));
        const last = result.campaigns.at(-1)?.id;
        if (result.campaigns.length < 10 || !last || last === before) break;
        before = last;
      }
      setLegacyClock(clock);
      setLegacy(found);
    } catch {
      if (!signal?.aborted) setLegacyError(true);
    } finally {
      if (!signal?.aborted) setLegacyLoading(false);
    }
  }, [address, preview]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void loadLegacy(controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadLegacy]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setFollowing(localStorage.getItem(followKey) === "1");
      } catch { /* Following is available until the page closes. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [followKey]);

  const rating = preview ? sampleOrganizerRating(`@${handle}`) : organizer?.rating;
  const profile = organizer?.profile;
  const quote = validateMarketPrices(prices);
  const quoted = quote.status === "unavailable" ? null : quote;
  const causes = preview ? previewCards(handle) : [
    ...(profile?.causes.map(cause => publicCard(cause, handle, profile.now, quoted, rating, organizer?.photoUrl)) ?? []),
    ...legacy.map(cause => legacyCard(cause, handle, legacyClock, quoted, rating, organizer?.photoUrl)),
  ];
  const running = causes.filter(cause => !cause.finished);
  const completed = causes.filter(cause => cause.finished);
  const current = running[Math.min(shown, running.length - 1)];
  const reportId = current?.reportId ?? causes.find(cause => cause.reportId)?.reportId;
  const total = causes.reduce((sum, cause) => sum + cause.raised, 0n);
  const proofs = causes.filter(cause => cause.proofDocumented).length;
  const format = (stroops: bigint): ReactNode => {
    const figure = preview ? previewAmount(stroops) : amount(stroops, quoted);
    return <>{figure.text}{figure.estimate && <span className="sr-only">, {c("market estimate")}</span>}</>;
  };
  const ratedCauses = profile?.causes.filter(cause => cause.version === "v2" && cause.ratings.count > 0) ?? [];
  const reviewCount = (profile?.reviews?.length ?? 0) + ratedCauses.length;
  const hasData = preview || Boolean(profile) || legacy.length > 0;
  const loading = Boolean(address) && organizer === null;
  const tally = { "": running.length, completed: completed.length, trust: 0 };

  const openReport = useCallback(async (causeId: string, returning = false) => {
    setReportChecking(true);
    setReportError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error(c("Sign-in status could not be verified. Try opening the report again."));
      const next = new URLSearchParams(window.location.search);
      if (!auth.signedIn) {
        next.set("report", "1");
        const destination = `${pathname}?${next}`;
        const signIn = `/signin?next=${encodeURIComponent(destination)}`;
        if (returning) router.replace(signIn);
        else router.push(signIn);
        return;
      }
      const layer = document.getElementById("phone-layer");
      if (!layer) throw new Error(c("The report form could not be opened."));
      next.delete("report");
      window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
      setReport({ layer, causeId });
    } catch (error) {
      setReportError(error instanceof Error ? error.message : c("The report form could not be opened."));
    } finally { setReportChecking(false); }
  }, [pathname, router, c]);

  useEffect(() => {
    if (!returnToReport || !reportId || reopenReport.current) return;
    const timer = window.setTimeout(() => {
      reopenReport.current = true;
      void openReport(reportId, true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [openReport, reportId, returnToReport]);

  function setOption(name: string, value?: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(name, value);
    else next.delete(name);
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  }

  function changeTab(next: string) {
    setShown(0);
    setOption("tab", next);
  }

  function follow() {
    const next = !following;
    setFollowing(next);
    toast(next ? c("Following @{handle} on this device", { handle }) : c("Unfollowed"));
    try {
      if (next) localStorage.setItem(followKey, "1");
      else localStorage.removeItem(followKey);
    } catch { /* Following still applies for this visit. */ }
  }

  /** Bookmarks belong to the signed-in account (useSavedCauses); a guest's tap goes to sign-in and comes back. */
  async function toggleSave(id: string) {
    const phrase = SAVE_TOAST[await savedCauses.toggle(id)];
    if (phrase) toast(c(phrase));
  }

  function updateSlide() {
    const track = rail.current;
    if (!track) return;
    const first = track.firstElementChild as HTMLElement | null;
    const second = first?.nextElementSibling as HTMLElement | null;
    if (!first || !second) return;
    const step = second.offsetLeft - first.offsetLeft;
    if (step > 0) setShown(Math.max(0, Math.min(running.length - 1, Math.round(track.scrollLeft / step))));
  }

  function goToSlide(index: number) {
    const track = rail.current;
    const slide = track?.children[index] as HTMLElement | undefined;
    if (!track || !slide) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const first = track.firstElementChild as HTMLElement | null;
    track.scrollTo({ left: slide.offsetLeft - (first?.offsetLeft ?? 0), behavior: reduce ? "instant" : "smooth" });
  }

  if (unavailable) return <div className={styles.screen}>
    <CauseScreenHeader title={c("Organizer")} onBack={back} backLabel={c("Back")} />
    <section className={styles.emptyCard} role="alert">
      <h2>{c("This organizer can't be loaded right now.")}</h2>
      <p>{c("The username registry on Stellar Testnet did not answer. Try again in a moment.")}</p>
      <button type="button" className={styles.emptyAction} onClick={() => router.refresh()}>{c("Try again")}</button>
    </section>
    <footer className={styles.powered}><PoweredByStellar /></footer>
  </div>;

  return <div className={styles.screen}>
    <CauseScreenHeader title={c("Organizer")} onBack={back} backLabel={c("Back")} />

    <section className={styles.identity} aria-label={c("Organizer profile")}>
      <div className={styles.identityTop}>
        <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={preview ? causes.find(cause => cause.card.avatar)?.card.avatar ?? null
          : organizer?.photoUrl ?? null} size={72} alt="" />
        <div className={styles.identityCopy}>
          <p className={styles.identityBadge}>{preview ? c("Example organizer") : c("Stellar Testnet")}</p>
          <h2>@{handle}</h2>
          {(preview || address) && causes[0]?.card.place && <p>{causes[0].card.place}</p>}
          {address && <a className={styles.walletLink} href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer">{c("View organizer wallet")}</a>}
        </div>
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.follow} aria-pressed={following} onClick={follow}>{following ? c("Following") : c("Follow")}</button>
        {current?.donate && <Link className={styles.donate} href={current.donate}>{c("Donate")}</Link>}
        {reportId && address && <button type="button" className={styles.flag} aria-label={c("Report this organizer")} aria-haspopup="dialog"
          aria-busy={reportChecking} disabled={reportChecking} onClick={() => void openReport(reportId)}><Flag size={18} aria-hidden="true" /></button>}
      </div>
      {reportError && <p role="alert" className={styles.notice}>{reportError}</p>}
      <dl className={styles.figures}>
        <div className={styles.leadFigure}>
          <dt>{c("Total raised")} {hasData && <button type="button" aria-label={c("How Total raised adds up")} aria-haspopup="dialog" onClick={() => setOption("total", "open")}><Info size={17} weight="fill" aria-hidden="true" /></button>}</dt>
          <dd>{hasData ? format(total) : loading ? <SkeletonLine width={120} height={32} center /> : "—"}</dd>
          <small>{preview ? c("Across the example causes shown") : c("Across every cause on this page")}</small>
        </div>
        <div><dd>{hasData ? completed.length : loading ? <SkeletonLine width={32} height={24} center /> : "—"}</dd><dt>{c("Causes finished")}</dt></div>
        <div><dd>{hasData ? proofs : loading ? <SkeletonLine width={32} height={24} center /> : "—"}</dd><dt>{c("Proofs documented")}</dt></div>
        <div><dd>{rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} /> : hasData ? c("None") : loading ? <SkeletonLine width={48} height={24} center /> : "—"}</dd><dt>{c("Rating")}</dt></div>
      </dl>
    </section>

    <>
      <div className={styles.tabs} role="tablist" aria-label={c("Organizer")} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const at = tabs.findIndex(tab => tab.key === currentTab);
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
          : (at + (event.key === "ArrowLeft" ? -1 : 1) + tabs.length) % tabs.length;
        changeTab(tabs[next].key);
        document.getElementById(`${tabsId}-${next}`)?.focus();
      }}>
        {tabs.map(({ key, label }, index) => <button key={key} type="button" role="tab" id={`${tabsId}-${index}`}
          aria-controls={`${tabsId}-panel`} aria-selected={currentTab === key} tabIndex={currentTab === key ? 0 : -1} onClick={() => changeTab(key)}>
          {c(label)}{tally[key] ? ` · ${tally[key]}` : ""}
        </button>)}
      </div>

      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tabs.findIndex(tab => tab.key === currentTab)}`}>
        {currentTab === "trust" ? <section className={styles.trust}>
          <h2>{c("Why this profile can be trusted")}</h2>
          <ul>
            <li><CheckCircle size={22} aria-hidden="true" /><span><strong>{preview ? c("Example profile") : c("Stellar username registered")}</strong><small>{preview ? c("This profile contains sample data.") : c("The username resolves to the organizer’s public wallet.")}</small></span></li>
            {hasData && <li><FileText size={22} aria-hidden="true" /><span><strong>{proofs === 0 ? c("No proof documented yet") : proofs === 1 ? c("1 proof documented") : c("{count} proofs documented", { count: proofs })}</strong><small>{preview ? c("Example proof records.") : c("Proof commitments appear on each cause’s public payout history.")}</small></span></li>}
            {rating && <li><Star size={22} aria-hidden="true" /><span><strong>{rating.figure ? c(rating.count === 1 ? "Rated {figure} · {count} donor rating" : "Rated {figure} · {count} donor ratings", { figure: rating.figure, count: rating.count }) : c("No donor ratings yet")}</strong><small>{preview ? c("Example donor ratings.") : c("Eligible donors rate the proof for each payout stage on Stellar.")}</small></span></li>}
          </ul>
        </section> : currentTab === "completed" ? <section>
          {completed.length ? <>
            <div className={styles.layout} role="group" aria-label={c("Cause layout")}>
              <button type="button" aria-label={c("Grid view")} aria-pressed={!list} onClick={() => setOption("view")}><GridFour size={18} aria-hidden="true" /></button>
              <button type="button" aria-label={c("List view")} aria-pressed={list} onClick={() => setOption("view", "list")}><ListBullets size={18} aria-hidden="true" /></button>
            </div>
            <div className={styles.completed} data-list={list || undefined}>
              {completed.map(cause => <SmallCard key={cause.card.id} cause={cause.card} href={cause.href} byline={false} live={!preview} list={list} />)}
            </div>
          </> : loading ? <CatalogSkeleton part="grid" label={c("Loading organizer causes…")} />
            : <div className={styles.emptyCard}><h2>{c("No completed causes yet")}</h2></div>}
        </section> : <section>
          <header className={styles.sectionHeader}><h2>{c("Work being supported now")}</h2><p>{c("Funds, the organizer benefit, proof and donor comments can be read before you give.")}</p></header>
          {running.length ? <>
            <div ref={rail} className={styles.rail} data-one={running.length === 1 || undefined} onScroll={updateSlide}
              role="group" aria-roledescription="carousel" aria-label={c("Running causes")} tabIndex={running.length > 1 ? 0 : undefined}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                goToSlide(Math.max(0, Math.min(running.length - 1, shown + (event.key === "ArrowLeft" ? -1 : 1))));
              }}>
              {running.map(cause => <div key={cause.card.id} className={styles.slide}>
                <FeaturedCard cause={cause.card} href={cause.href} live={!preview} saved={savedCauses.ids.includes(cause.card.id)}
                  busy={savedCauses.pending === cause.card.id}
                  onSave={cause.version === "legacy" ? undefined : () => void toggleSave(cause.card.id)} />
              </div>)}
            </div>
            {running.length > 1 && <div className={styles.dots} role="group" aria-label={c("Choose a running cause")}>
              {running.map((cause, index) => <button type="button" key={cause.card.id} aria-label={c("Cause {n} of {total}", { n: index + 1, total: running.length })}
                aria-current={index === shown || undefined} onClick={() => goToSlide(index)} />)}
            </div>}
          </> : loading ? <CatalogSkeleton part="featured" label={c("Loading organizer causes…")} />
            : <div className={styles.emptyCard}><h2>{c("No live causes")}</h2><p>{c("Nothing from this organizer is open right now.")}</p></div>}
        </section>}
      </div>

      {loading && currentTab === "trust" && <p className={styles.notice} role="status">{c("Loading organizer causes…")}</p>}
      {profile?.partial && <p className={styles.notice} role="status">{c("Showing part of this organizer’s public cause history. The totals cover only the causes shown and an overall rating is unavailable.")}</p>}
      {organizer && !profile && <div className={styles.notice} role="status">{c("Published cause history is temporarily unavailable.")} <button type="button" onClick={() => setAttempt(value => value + 1)}>{c("Retry")}</button></div>}
      {legacyError && <div className={styles.notice} role="status">{c("Earlier Testnet causes could not be loaded.")} <button type="button" onClick={() => void loadLegacy()}>{c("Retry")}</button></div>}
      {legacyLoading && !loading && <p className={`${styles.notice} sl-pulse`} role="status">{c("Loading earlier Testnet causes…")}</p>}

      <section className={styles.reviews} aria-label={c("Reviews")}>
        <h2>{reviewCount ? c("Reviews · {count}", { count: reviewCount }) : c("Reviews")}</h2>
        <div className={styles.reviewCard}>
          {profile?.reviews?.map(review => <article key={review.id}>
            <header><strong>{review.by}</strong><OrganizerRating figure={String(review.stars)} /></header>
            {review.text && <p>{review.text}</p>}
            <Link href={causeV1DetailPath(review.causeId, { tab: "reviews" })}>{profile.causes.find(cause => cause.version === "v1" && cause.id === review.causeId)?.title}</Link>
          </article>)}
          {profile?.reviews === null && <p>{c("Written reviews are temporarily unavailable.")}</p>}
          {ratedCauses.map(cause => <article key={cause.id}>
            <header><strong>{c(cause.ratings.count === 1 ? "{count} confirmed donor rating" : "{count} confirmed donor ratings", { count: cause.ratings.count })}</strong>
              <OrganizerRating figure={(cause.ratings.sum / cause.ratings.count).toFixed(1)} count={cause.ratings.count} /></header>
            <Link href={`/cause/v2-${cause.id}?tab=proof`}>{cause.title}</Link>
          </article>)}
          {!reviewCount && profile?.reviews !== null && (loading ? <SkeletonRows label={c("Loading reviews…")} rows={1} />
            : <div className={styles.reviewEmpty}><strong>{c("No reviews yet")}</strong><p>{c("Donors can rate a cause once it is finished.")}</p></div>)}
        </div>
      </section>
    </>

    {totalOpen && hasData && <TotalRaisedSheet causes={[...running, ...completed]} total={total} format={format} onClose={() => setOption("total")} c={c} />}
    {report && address && <CauseV1ReportSheet layer={report.layer} open causeId={report.causeId} name={`@${handle}`} organizerWallet={address}
      onClose={() => setReport(null)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />}
    <footer className={styles.powered}><PoweredByStellar /></footer>
    {toastNode}
  </div>;
}
