"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import CauseActivityFeed from "@/components/cause/CauseActivityFeed";
import CauseProofOfDelivery from "@/components/cause/CauseProofOfDelivery";
import { useCauseCopy } from "@/components/cause/useCauseCopy";
import MoneyWent from "@/components/cause-v5/MoneyWent";
import { useT } from "@/components/I18nProvider";
import { catalogCauseViews, readCausesCatalog } from "@/components/screens/CauseV1CausesScreen";
import { WebCauseCard } from "@/components/web/WebCauseParts";
import { catalogStale, noteLiveGift, readPastWarmCopies } from "@/lib/catalog-fresh";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { causeApiNamespace } from "@/lib/cause-deployment";
import type { CauseV2Activity } from "@/lib/cause-v2-activity";
import { causeV5Activity, causeV5CatalogCause } from "@/lib/cause-v5-card";
import type { CauseV5PublicView } from "@/lib/cause-v5-view";
import { webCopy } from "@/lib/i18n/web-version";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { causeV5Now, readWebCauseV5View } from "@/lib/web-cause-v5";
import styles from "./WebActivity.module.css";

type Catalog = Awaited<ReturnType<typeof readCausesCatalog>>;
type UsdcKey = "v3" | "v4" | "v5";
/** A cause's donations, and what its Proof & news is drawn from. */
type Feed = { donorCount: number; activity: CauseV2Activity } & ({ campaign: CauseV2Campaign; contractId?: string; held: boolean; now: string } | { view: CauseV5PublicView; now: string });
const TABS = ["gifts", "activity", "proof"] as const;
type Tab = typeof TABS[number];

// One catalog read serves the causes picked within a minute (the same read and card as web Causes); a live gift reads again.
const CATALOG_MS = 60_000;
let shared: { at: string; read: Promise<Catalog>; since: number } | null = null;
function causesCatalog(at: string): Promise<Catalog> {
  if (shared?.at === at && Date.now() - shared.since < CATALOG_MS) return shared.read;
  if (at) noteLiveGift(at);
  const once = () => readCausesCatalog(AbortSignal.timeout(20_000), { archive: false });
  // A stale warm copy reads once more past the warm copies, as Causes and Home do (#492).
  const read = once().then(first => {
    if (!catalogStale(first.now)) return first;
    readPastWarmCopies();
    return once().catch(() => first);
  });
  shared = { at, read, since: Date.now() };
  read.catch(() => { if (shared?.read === read) shared = null; });
  return read;
}

async function causeFeed(key: UsdcKey, id: string, at: string, signal: AbortSignal): Promise<Feed | null> {
  if (key === "v5") {
    const view = await readWebCauseV5View(`${key}-${id}`, at);
    return view && { view, now: causeV5Now(view), donorCount: view.donorCount, activity: causeV5Activity(view) };
  }
  const response = await fetch(`/api/public/${causeApiNamespace(key)}/${id}/activity${at ? `?at=${at}` : ""}`, { signal, cache: "no-store" });
  const value = await response.json() as { ok?: unknown; contractId?: string; campaign?: CauseV2Campaign; activity?: CauseV2Activity; held?: unknown } | null;
  return value?.ok === true && value.campaign && Array.isArray(value.activity?.donations) && Array.isArray(value.activity?.updates)
    ? { campaign: value.campaign, contractId: value.contractId, held: value.held === true, now: String(Math.floor(Date.now() / 1000)), donorCount: value.campaign.donorCount, activity: value.activity } : null;
}

/**
 * A gift's cause in the web Activity's right panel (owner, 16 Dec 2026): the Causes card (WebCauseCard: photo story,
 * organizer, raised, Read story and Donate), then Your gifts (the History's list), the cause's live Activity and the
 * organizer's Proof & news, read from the cause page's own parts. A Cause v5 is one read for all of them, its card too, as
 * no catalog lists it in `preview` nor once it is hidden. Until the card is read, or for a cause with none, the History's
 * own head stands in its place.
 */
export default function WebActivityCause({ causeId, head, gifts, wait }: { causeId: string; head: ReactNode; gifts: ReactNode;
  /** The card's place, drawn alone until the catalog is read (and while this part loads). */
  wait: ReactNode }) {
  const { locale } = useT();
  const t = useCauseCopy();
  // The route names its deployment (v3, v4 or v5), and only that one is read: each of them has a cause 1 of its own.
  const [key, id] = causeId.split("-") as [UsdcKey, string];
  const [tab, setTab] = useState<Tab>("gifts");
  // null until the first read settles; false when it failed (the History's head then stands in, as for an unlisted cause).
  const [catalog, setCatalog] = useState<Catalog | false | null>(null);
  const [feed, setFeed] = useState<Feed | "failed" | null>(null);
  const [reading, setReading] = useState(false);
  const giftAt = useLiveGiftAt("web-activity-cause");
  useEffect(() => {
    let active = true;
    causesCatalog(giftAt).then(read => { if (active) setCatalog(read); }, () => { if (active) setCatalog(current => current || false); });
    return () => { active = false; };
  }, [giftAt]);
  // One read at a time: a newer gift or a Refresh aborts the one in flight, so older rows never land over newer ones.
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const at = Math.max(asked, Number(giftAt) || 0);
    // A failed read after a good one keeps what is on screen.
    const kept = (current: Feed | "failed" | null) => current && current !== "failed" ? current : "failed";
    causeFeed(key, id, at ? String(at) : "", controller.signal).then(read => { if (!controller.signal.aborted) setFeed(current => read ?? kept(current)); },
      () => { if (!controller.signal.aborted) setFeed(kept); }).finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [key, id, giftAt, asked]);
  function refresh() {
    setReading(true);
    setAsked(Date.now());
  }

  const shown = feed && feed !== "failed" ? feed : null;
  const v5 = shown && "view" in shown ? shown : null, own = v5 && causeV5CatalogCause(v5.view);
  const listed: Catalog["causes"] = [...(own ? [{ source: "v5" as const, role: "current" as const, cause: own }] : []), ...(catalog ? catalog.causes : [])];
  const row = listed.find(entry => entry.source === key && entry.cause.id === id);
  const photos = usePublicAccountPhotos([row?.cause.creatorWallet]);
  // The organizer's rating sums all their causes, as on the Causes card; with no catalog it is not known.
  const drawn = row && catalogCauseViews({ causes: listed.filter(entry => entry.cause.creatorWallet === row.cause.creatorWallet), now: v5?.now ?? (catalog ? catalog.now : "0") },
    null, photos, false, locale).find(view => view.id === causeId);
  const cause = drawn && { ...drawn, organizerRatingUnread: !catalog };
  const label = (key: Tab) => key === "gifts" ? webCopy(locale, "Your gifts") : key === "activity" ? t("Activity") : webCopy(locale, "Proof & news");
  function step(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const key = TABS[(next + TABS.length) % TABS.length];
    setTab(key);
    document.getElementById(`web-cause-tab-${key}`)?.focus();
  }
  const feedProps = shown ? { donorCount: shown.donorCount, activity: shown.activity, organizer: cause?.organizer ?? t("Organizer"),
    onRefresh: refresh, refreshing: reading, asset: "USDC" as const } : null;

  if (catalog === null || (key === "v5" && feed === null)) return wait;
  return <>
    {cause ? <div className={styles.causeCard}><WebCauseCard cause={cause} /></div> : head}
    <div className={styles.causeTabs} role="tablist" aria-label={cause?.title ?? webCopy(locale, "History")}>
      {TABS.map((key, index) => <button key={key} type="button" role="tab" id={`web-cause-tab-${key}`} aria-selected={tab === key}
        aria-controls="web-cause-pane" tabIndex={tab === key ? 0 : -1} title={label(key)} onClick={() => setTab(key)} onKeyDown={event => step(event, index)}>{label(key)}</button>)}
    </div>
    <div className={styles.causePane} role="tabpanel" id="web-cause-pane" aria-labelledby={`web-cause-tab-${tab}`} tabIndex={0}>
      {tab === "gifts" ? gifts
        : shown && feedProps ? tab === "activity" ? <CauseActivityFeed only="User" {...feedProps} />
          : "view" in shown ? <MoneyWent view={shown.view} now={Number(shown.now) * 1000} alone className={styles.causeProof} />
          : <><CauseProofOfDelivery campaign={shown.campaign} routeId={causeId} now={catalog ? catalog.now : shown.now} contractId={shown.contractId} held={shown.held} alone className={styles.causeProof} />
            <CauseActivityFeed only="Organizer" {...feedProps} /></>
          : <p className={styles.causeWait}>{feed === "failed" ? <>{t(tab === "activity" ? "Donations couldn't be loaded right now." : "Updates couldn't be loaded right now.")}{" "}
            <button type="button" onClick={refresh} disabled={reading}>{t("Try again")}</button></> : t("Loading activity…")}</p>}
    </div>
  </>;
}
