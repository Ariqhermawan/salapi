"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CheckCircle, FileText, Flag, GridFour, ImageSquare, Info, ListBullets, Star, X } from "@phosphor-icons/react";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { FeaturedCard, SmallCard } from "./PrototypeCausesScreen";
import { CauseV1ReportSheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { causeAmountDisplay, formatUsdCents } from "@/lib/ui/cause-amounts";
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
// A cause's currency on this profile is the catalog's: USDC at the current
// quote, never a raw XLM figure. Totals convert once, from the summed stroops.
const amount = (stroops: bigint, prices: MarketPriceResult | null) => {
  const estimate = prices ? estimateUsdc(stroops.toString(), prices) : null;
  return estimate === null || !Number.isFinite(estimate * 100)
    ? "Market estimate unavailable" : `≈ ${formatUsdCents(Math.round(estimate * 100))} USDC`;
};
const previewAmount = (cents: bigint) => `$${(Number(cents) / 100).toFixed(2)}`;

function publicCard(cause: OrganizerCause, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null): ProfileCause {
  const status = causeBrowseStatus(cause, now);
  const id = cause.version === "v1" ? cause.id : `v2-${cause.id}`;
  const href = cause.version === "v1" ? causeV1DetailPath(id) : `/cause/${id}`;
  const goal = BigInt(cause.goal);
  const raised = BigInt(cause.netTotal);
  const amounts = causeAmountDisplay(cause, prices);
  return {
    version: cause.version, href, raised, finished: status === "Released" || status === "Closed", proofDocumented: cause.proofDocumented,
    reportId: cause.version === "v2" ? `v2-${cause.id}` : cause.version === "v1" ? cause.id : undefined,
    donate: status === "Funding" ? (cause.version === "v1" ? causeV1DonationPath(id) : `${href}?donate=1`) : null,
    card: {
      id, title: cause.title, category: cause.category, organizer: `@${handle}`, place: cause.location,
      organizerRating: rating?.figure, organizerRatingCount: rating?.count,
      image: cause.coverSrc, status, raised: amounts.raisedCents, target: amounts.targetCents,
      raisedDisplay: amounts.raisedDisplay, targetDisplay: amounts.targetDisplay,
      progressPercentOverride: goal > 0n ? Number((raised * 10_000n) / goal) / 100 : undefined,
      donors: cause.donorCount, organizerFeeBps: 0,
    },
  };
}

function legacyCard(cause: LegacyCampaign, handle: string, now: string, prices: MarketPriceResult | null,
  rating?: { figure: string | null; count: number } | null): ProfileCause {
  const text = d4CampaignStatus(cause, BigInt(now));
  const status = (text === "Ended" || text === "Ready to close" ? "Closed" : text) as PrototypeCause["status"];
  const href = `/campaigns?id=${encodeURIComponent(cause.id)}`;
  const raised = BigInt(cause.total);
  const amounts = causeAmountDisplay({ netTotal: cause.total, goal: "0", goalUsdCents: null }, prices);
  return {
    version: "legacy", href, raised, finished: cause.state === "Closed" || cause.state === "Released",
    proofDocumented: !!cause.proofHash && (cause.approvals.length >= 2 || cause.state === "Released"),
    donate: status === "Funding" ? href : null,
    card: { id: `legacy-${cause.id}`, title: cause.title, category: "Testnet cause", organizer: `@${handle}`, place: "",
      organizerRating: rating?.figure, organizerRatingCount: rating?.count, status,
      raised: amounts.raisedCents, target: 0, raisedDisplay: amounts.raisedDisplay, donors: 0, organizerFeeBps: 0 },
  };
}

function previewCards(handle: string): ProfileCause[] {
  return PROTOTYPE_CAUSES.filter(cause => cause.organizer === `@${handle}`).map(cause => ({
    version: "preview",
    card: cause,
    href: `/cause/${cause.id}`,
    donate: cause.status === "Funding" ? `/donate/${cause.id}` : null,
    raised: BigInt(cause.raised),
    finished: cause.status === "Released",
    proofDocumented: cause.status === "Released" && !!cause.proofNote,
  }));
}

function TotalRaisedSheet({ causes, total, format, onClose }: {
  causes: ProfileCause[]; total: bigint; format: (value: bigint) => string; onClose: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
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
    <section className={styles.totalSheet}>
      <header><h2 id={id}>Total raised</h2><button type="button" aria-label="Close" onClick={onClose}><X size={20} aria-hidden="true" /></button></header>
      <p>What each cause shown on this profile has raised.</p>
      <ul className={styles.totalRows}>
        {causes.map(({ card, href, raised, finished }) => <li key={card.id}>
          <Link href={href} onClick={onClose}>
            {card.image ? <Image src={card.image} width={40} height={40} alt="" unoptimized />
              : <span className={styles.thumbnail} aria-hidden="true"><ImageSquare size={18} /></span>}
            <span className={styles.totalRowCopy}><strong className="sl-cause-title">{card.title}</strong><small>{finished ? "Completed" : "Running"}</small></span>
            <span className={styles.totalAmount}>{format(raised)}</span>
          </Link>
        </li>)}
      </ul>
      <div className={styles.totalSum}><strong>Total · {causes.length} {causes.length === 1 ? "cause" : "causes"}</strong><strong>{format(total)}</strong></div>
      <Btn onClick={onClose}>Got it</Btn>
    </section>
  </dialog>;
}

export default function OrganizerProfileScreen({ handle, address, preview = false }: { handle: string; address: string | null; preview?: boolean }) {
  const back = useGoBack("/causes");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { prices } = useMarketPrices();
  const [attempt, setAttempt] = useState(0);
  const organizer = usePublicCauseOrganizer(address, "profile", attempt);
  const [legacy, setLegacy] = useState<LegacyCampaign[]>([]);
  const [legacyClock, setLegacyClock] = useState("0");
  const [legacyCursor, setLegacyCursor] = useState<string | null>(null);
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState(false);
  const [shown, setShown] = useState(0);
  const [following, setFollowing] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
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
  const savedKey = preview ? "salapi.local-preview.prototype-causes.v1" : "salapi.cause-v1.saved.v1";
  const followKey = `salapi.organizer.follow.${handle}`;

  const loadLegacy = useCallback(async (before: string, signal?: AbortSignal) => {
    if (!address || preview) return;
    setLegacyLoading(true);
    setLegacyError(false);
    try {
      const result = await readPublicCampaigns(before);
      if (!result.ok) throw new Error(result.error);
      if (signal?.aborted) return;
      setLegacyClock(result.now);
      const next = result.campaigns.filter(item => item.config.creator === address);
      setLegacy(previous => before === "0" ? next : [...previous, ...next.filter(item => !previous.some(existing => existing.id === item.id))]);
      const last = result.campaigns.at(-1)?.id;
      setLegacyCursor(result.campaigns.length >= 10 && last && last !== before ? last : null);
    } catch {
      if (!signal?.aborted) setLegacyError(true);
    } finally {
      if (!signal?.aborted) setLegacyLoading(false);
    }
  }, [address, preview]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void loadLegacy("0", controller.signal); }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [loadLegacy]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setFollowing(localStorage.getItem(followKey) === "1");
        const data: unknown = JSON.parse(localStorage.getItem(savedKey) ?? "[]");
        if (Array.isArray(data)) setSaved(data.filter((value): value is string => typeof value === "string"));
      } catch { /* These preferences are available until the page closes. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [followKey, savedKey]);

  const rating = preview ? sampleOrganizerRating(`@${handle}`) : organizer?.rating;
  const profile = organizer?.profile;
  const quote = validateMarketPrices(prices);
  const quoted = quote.status === "unavailable" ? null : quote;
  const causes = preview ? previewCards(handle) : [
    ...(profile?.causes.map(cause => publicCard(cause, handle, profile.now, quoted, rating)) ?? []),
    ...legacy.map(cause => legacyCard(cause, handle, legacyClock, quoted, rating)),
  ];
  const running = causes.filter(cause => !cause.finished);
  const completed = causes.filter(cause => cause.finished);
  const current = running[Math.min(shown, running.length - 1)];
  const reportId = current?.reportId ?? causes.find(cause => cause.reportId)?.reportId;
  const total = causes.reduce((sum, cause) => sum + cause.raised, 0n);
  const proofs = causes.filter(cause => cause.proofDocumented).length;
  const format = preview ? previewAmount : (stroops: bigint) => amount(stroops, quoted);
  const hasData = preview || Boolean(profile) || legacy.length > 0;
  const loading = Boolean(address) && organizer === null;
  const tally = { "": running.length, completed: completed.length, trust: 0 };

  const openReport = useCallback(async (causeId: string, returning = false) => {
    setReportChecking(true);
    setReportError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error("Sign-in status could not be verified. Try opening the report again.");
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
      if (!layer) throw new Error("The report form could not be opened.");
      next.delete("report");
      window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
      setReport({ layer, causeId });
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "The report form could not be opened.");
    } finally { setReportChecking(false); }
  }, [pathname, router]);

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
    try {
      if (next) localStorage.setItem(followKey, "1");
      else localStorage.removeItem(followKey);
    } catch { /* Following still applies for this visit. */ }
  }

  function toggleSave(id: string) {
    const next = saved.includes(id) ? saved.filter(item => item !== id) : [id, ...saved];
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
    } catch { /* The bookmark remains unchanged when storage is unavailable. */ }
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

  return <div className={styles.screen}>
    <header className={styles.header}>
      <button type="button" className={styles.back} aria-label="Back" onClick={back}><ArrowLeft size={20} aria-hidden="true" /></button>
      <h1>Organizer</h1>
    </header>

    <section className={styles.identity} aria-label="Organizer profile">
      <div className={styles.identityTop}>
        <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={preview ? causes.find(cause => cause.card.avatar)?.card.avatar ?? null : null} size={72} alt="" />
        <div className={styles.identityCopy}>
          <p className={styles.identityBadge}>{preview ? "Example organizer" : address ? "Stellar Testnet" : "Organizer"}</p>
          <h2>@{handle}</h2>
          {(preview || address) && causes[0]?.card.place && <p>{causes[0].card.place}</p>}
          {address && <a href={`https://stellar.expert/explorer/testnet/account/${address}`} target="_blank" rel="noreferrer">View organizer wallet</a>}
        </div>
      </div>
      {address || preview ? <div className={styles.actions}>
        <button type="button" className={styles.follow} aria-pressed={following} onClick={follow}>{following ? "Following" : "Follow"}</button>
        {current?.donate && <Link className={styles.donate} href={current.donate}>Donate</Link>}
        {reportId && address && <button type="button" className={styles.flag} aria-label="Report this organizer" aria-haspopup="dialog"
          aria-busy={reportChecking} disabled={reportChecking} onClick={() => void openReport(reportId)}><Flag size={18} aria-hidden="true" /></button>}
      </div> : <p className={styles.notice}>No public Testnet wallet is linked to this username.</p>}
      {reportError && <p role="alert" className={styles.notice}>{reportError}</p>}
      {(address || preview) && <>
        <p className={styles.followNote} role="status">{following ? "Following on this device" : "Follow on this device"}</p>
        <dl className={styles.figures}>
          <div className={styles.leadFigure}>
            <dt>Total raised {hasData && <button type="button" aria-label="How Total raised adds up" aria-haspopup="dialog" onClick={() => setOption("total", "open")}><Info size={17} weight="fill" aria-hidden="true" /></button>}</dt>
            <dd>{hasData ? format(total) : "—"}</dd>
            <small>{preview ? "Across the example causes shown" : "Across the public causes shown"}</small>
          </div>
          <div><dd>{hasData ? completed.length : "—"}</dd><dt>Causes finished</dt></div>
          <div><dd>{hasData ? proofs : "—"}</dd><dt>Proofs documented</dt></div>
          <div><dd>{rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} /> : "—"}</dd><dt>Rating</dt></div>
        </dl>
      </>}
    </section>

    {(address || preview) && <>
      <div className={styles.tabs} role="tablist" aria-label="Organizer" onKeyDown={event => {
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
          {label}{tally[key] ? ` · ${tally[key]}` : ""}
        </button>)}
      </div>

      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tabs.findIndex(tab => tab.key === currentTab)}`}>
        {currentTab === "trust" ? <section className={styles.trust}>
          <h2>Why this profile can be trusted</h2>
          <ul>
            <li><CheckCircle size={22} aria-hidden="true" /><span><strong>{preview ? "Example profile" : "Stellar username registered"}</strong><small>{preview ? "This profile contains sample data." : "The username resolves to the organizer’s public wallet."}</small></span></li>
            {hasData && <li><FileText size={22} aria-hidden="true" /><span><strong>{proofs ? `${proofs} documented ${proofs === 1 ? "proof" : "proofs"}` : "No documented proof yet"}</strong><small>{preview ? "Example proof records." : "Proof commitments appear on each cause’s public payout history."}</small></span></li>}
            {rating && <li><Star size={22} aria-hidden="true" /><span><strong>{rating.figure ? `Rated ${rating.figure} · ${rating.count} donor ${rating.count === 1 ? "rating" : "ratings"}` : "No donor ratings yet"}</strong><small>{preview ? "Example donor ratings." : "Eligible donors rate the proof for each payout stage on Stellar."}</small></span></li>}
          </ul>
        </section> : currentTab === "completed" ? <section>
          {completed.length ? <>
            <div className={styles.layout} role="group" aria-label="Cause layout">
              <button type="button" aria-label="Grid view" aria-pressed={!list} onClick={() => setOption("view")}><GridFour size={18} aria-hidden="true" /></button>
              <button type="button" aria-label="List view" aria-pressed={list} onClick={() => setOption("view", "list")}><ListBullets size={18} aria-hidden="true" /></button>
            </div>
            <div className={styles.completed} data-list={list || undefined}>
              {completed.map(cause => <SmallCard key={cause.card.id} cause={cause.card} href={cause.href} byline={false} live={!preview} list={list} />)}
            </div>
          </> : !loading && <p className={styles.empty}>No completed causes to show.</p>}
        </section> : <section>
          <header className={styles.sectionHeader}><h2>Work being supported now</h2><p>See how funds, proof, and donor ratings are tracked before you give.</p></header>
          {running.length ? <>
            <div ref={rail} className={styles.rail} data-one={running.length === 1 || undefined} onScroll={updateSlide}
              role="group" aria-roledescription="carousel" aria-label="Running causes" tabIndex={running.length > 1 ? 0 : undefined}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                goToSlide(Math.max(0, Math.min(running.length - 1, shown + (event.key === "ArrowLeft" ? -1 : 1))));
              }}>
              {running.map(cause => <div key={cause.card.id} className={styles.slide}>
                <FeaturedCard cause={cause.card} href={cause.href} live={!preview} saved={saved.includes(cause.card.id)}
                  onSave={cause.version === "legacy" ? undefined : () => toggleSave(cause.card.id)} />
              </div>)}
            </div>
            {running.length > 1 && <div className={styles.dots} role="group" aria-label="Choose a running cause">
              {running.map((cause, index) => <button type="button" key={cause.card.id} aria-label={`Cause ${index + 1} of ${running.length}`}
                aria-current={index === shown || undefined} onClick={() => goToSlide(index)} />)}
            </div>}
          </> : !loading && <p className={styles.empty}>No running causes to show.</p>}
        </section>}
      </div>

      {loading && <p className={styles.notice} role="status">Loading organizer causes…</p>}
      {profile?.partial && <p className={styles.notice} role="status">Showing part of this organizer’s public cause history. The totals cover only the causes shown and an overall rating is unavailable.</p>}
      {organizer && !profile && <div className={styles.notice} role="status">Published cause history is temporarily unavailable. <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button></div>}
      {legacyError && <div className={styles.notice} role="status">Earlier Testnet causes could not be loaded. <button type="button" onClick={() => void loadLegacy(legacyCursor ?? "0")}>Retry</button></div>}
      {legacyLoading && !loading && <p className={styles.notice} role="status">Loading earlier Testnet causes…</p>}
      {legacyCursor && !legacyLoading && !legacyError && <button type="button" className={styles.loadMore} onClick={() => void loadLegacy(legacyCursor)}>Load older causes</button>}

      <section className={styles.reviews} aria-label="Reviews">
        <h2>Reviews{profile?.reviews?.length ? ` · ${profile.reviews.length}` : ""}</h2>
        <div className={styles.reviewCard}>
          {profile?.reviews?.map(review => <article key={review.id}>
            <header><strong>{review.by}</strong><OrganizerRating figure={String(review.stars)} /></header>
            {review.text && <p>{review.text}</p>}
            <Link href={causeV1DetailPath(review.causeId, { tab: "reviews" })}>{profile.causes.find(cause => cause.version === "v1" && cause.id === review.causeId)?.title}</Link>
          </article>)}
          {profile?.reviews === null && <p>Written reviews are temporarily unavailable.</p>}
          {profile?.causes.filter(cause => cause.version === "v2" && cause.ratings.count > 0).map(cause => <article key={cause.id}>
            <header><strong>{cause.ratings.count} confirmed donor {cause.ratings.count === 1 ? "rating" : "ratings"}</strong>
              <OrganizerRating figure={(cause.ratings.sum / cause.ratings.count).toFixed(1)} count={cause.ratings.count} /></header>
            <Link href={`/cause/v2-${cause.id}?tab=proof`}>{cause.title}</Link>
          </article>)}
          {!profile?.reviews?.length && !profile?.causes.some(cause => cause.version === "v2" && cause.ratings.count) && profile?.reviews !== null &&
            <p>{loading ? "Loading reviews…" : "No public reviews to show."}</p>}
        </div>
      </section>
    </>}

    {totalOpen && hasData && <TotalRaisedSheet causes={[...running, ...completed]} total={total} format={format} onClose={() => setOption("total")} />}
    {report && address && <CauseV1ReportSheet layer={report.layer} open causeId={report.causeId} name={`@${handle}`} organizerWallet={address}
      onClose={() => setReport(null)} onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} />}
    <footer className={styles.powered}><PoweredByStellar /></footer>
  </div>;
}
