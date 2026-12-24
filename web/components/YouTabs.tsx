"use client";

// You's tabs under Your giving. Your causes (owner pick A, 24 Dec 2026; components/YourCauses.tsx) is an organizer's one
// list to manage from: first, open, and counting what waits for them. For an account without a cause it goes last, and
// News opens (board Y1v3, 14 Dec 2026). News: the supported causes' updates, proofs and payouts
// (lib/organizer-activity.ts rules), each under the cause it belongs to, with its exact local time. A green check only
// where Stellar confirms something. Only the account sees what News, Supported and Saved hold.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { RiArrowRightSLine, RiArrowRightUpLine, RiCheckboxCircleFill, RiFileTextLine, RiLockLine, RiMegaphoneLine, RiNotification3Line } from "@remixicon/react";
import { setShownCauses } from "@/app/account-details-actions";
import AccountAvatar from "@/components/AccountAvatar";
import { useClientReady } from "@/components/cause/CauseParts";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { useWebLayoutShown } from "@/components/WebView";
import { YourCauses } from "@/components/YourCauses";
import { monthOf } from "@/components/YouProfile";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { withdrawalNoteText } from "@/lib/i18n/cause-v5-note";
import { seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import type { Locale } from "@/lib/i18n/config";
import type { YouPhrase } from "@/lib/i18n/you-profile";
import type { OrganizerActivityItem } from "@/lib/organizer-activity";
import { byNextStep, hasOlderCauses, type OwnedCauses } from "@/lib/owned-causes";
import { formatUsdcList, formatXlmList } from "@/lib/usdc-money";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { newsTime, supportedCauses, YOU_TAB_CAUSES, type YouCause, type YouTabsResult } from "@/lib/you-causes";
import type { YouGift } from "@/lib/you-profile";
import profileStyles from "./YouProfile.module.css";
import styles from "./YouTabs.module.css";
import source from "@/components/cause/CauseSource.module.css";

type Copy = (phrase: YouPhrase, vars?: Record<string, string | number>) => string;
type Tab = "causes" | "news" | "supported" | "saved";
const KIND_ICON = { update: RiMegaphoneLine, proof: RiFileTextLine, release: RiArrowRightUpLine } as const;
const txLink = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const causeHref = (route: string) => /^\d+$/.test(route) ? causeV1DetailPath(route) : `/cause/${route}`;

function Thumb({ cause }: { cause: YouCause }) {
  return cause.coverSrc ? <MediaImg className={styles.thumb} src={cause.coverSrc} alt="" loading="lazy" sizes="48px" maxWidth={128} />
    : <span className={styles.thumb} aria-hidden="true" />;
}

/** Up to three tiles, the first large (board Y1v3); "+N" on the last when there are more. */
function Media({ media }: { media: NonNullable<OrganizerActivityItem["media"]> }) {
  const shown = media.slice(0, 3);
  return <div className={styles.media} data-count={shown.length}>
    {shown.map((file, index) => <span key={file.url} className={styles.tile}>
      {file.type === "video" ? <video src={file.url} muted playsInline controls preload="metadata" />
        : <MediaImg src={file.url} alt="" loading="lazy" sizes={index === 0 ? "(max-width: 640px) 66vw, 260px" : "120px"} maxWidth={index === 0 ? 640 : 256} />}
      {index === 2 && media.length > 3 ? <span className={styles.more}>+{media.length - 3}</span> : null}
    </span>)}
  </div>;
}

function NewsCard({ item, cause, photo, now, locale, c }: { item: OrganizerActivityItem; cause: YouCause; photo: string | null; now: number | null; locale: Locale; c: Copy }) {
  if (item.kind === "started") return null;
  const Icon = KIND_ICON[item.kind];
  const title = seedCauseTitle({ routeId: cause.route }, cause.title, locale);
  const handle = cause.organizer.handle;
  const headline = item.kind === "update" ? item.title
    : item.kind === "proof" ? item.stage ? c("Posted proof for stage {n}", { n: item.stage }) : c("Posted proof")
      : item.cause.asset === "USDC" ? c(item.returned ? "{amount} goes back to donors" : item.underway ? "{amount} on its way" : "Withdrew {amount}", { amount: formatUsdcList(item.amountUnits ?? "0") }) : c("Payout for stage {n}", { n: item.stage ?? 1 });
  return <article className={styles.card} data-news-kind={item.kind}>
    <Link className={styles.banner} href={causeHref(cause.route)} prefetch={false}>
      <Thumb cause={cause} />
      <span className={styles.bannerCopy}><small>{c("Cause you support")}</small><strong>{title}</strong></span>
      <RiArrowRightSLine size={20} aria-hidden="true" />
    </Link>
    <div className={styles.body}>
      <div className={styles.who}>
        <AccountAvatar name={handle ?? cause.organizer.wallet.slice(0, 1)} photoUrl={photo} size={36} alt="" />
        <span className={styles.whoCopy}>
          <strong>{handle ? `@${handle}` : `${cause.organizer.wallet.slice(0, 4)}…${cause.organizer.wallet.slice(-4)}`}</strong>
          {/* The phone's own clock and zone: written only once the page runs there. */}
          <time dateTime={item.at}>{now === null ? "\u00a0" : newsTime(item.at, now, locale)}</time>
        </span>
        <span className={styles.kind} data-kind={item.kind}><Icon size={14} aria-hidden="true" />
          {c(item.kind === "update" ? "Update" : item.kind === "proof" ? "Proof" : item.stage ? "Payout" : "Withdrawal")}</span>
      </div>
      {headline ? <h3 className={styles.headline}>{headline}</h3> : null}
      {item.kind === "update" && item.body ? <p className={styles.text}>{item.body}</p> : null}
      {item.note ? <p className={styles.text}>{withdrawalNoteText(item.note, locale)}</p> : null}
      {item.kind === "update" && item.media?.length ? <Media media={item.media} /> : null}
      {item.transactionHash ? <a className={styles.onChain} href={txLink(item.transactionHash)} target="_blank" rel="noopener noreferrer">
        <RiCheckboxCircleFill size={16} aria-hidden="true" />{c("View on Stellar")}</a> : null}
    </div>
  </article>;
}

/** Cause rows that open the cause; also the public profile's "Causes @x supports" (board Y6v2). `end`: a control
 *  beside the row (the Supported switch), drawn outside the link. */
export function CauseRows({ rows, openLabel, locale }: { rows: Array<{ cause: YouCause; sub: ReactNode; end?: ReactNode }>; openLabel: string; locale: Locale }) {
  return <ul className={styles.rows}>
    {rows.map(({ cause, sub, end }) => <li key={cause.route} className={end ? styles.withEnd : undefined}>
      {/* No prefetch: up to 24 rows each fetched every cause page twice as You opened, for a tap that may never come. */}
      <Link className={styles.row} href={causeHref(cause.route)} prefetch={false} aria-label={`${seedCauseTitle({ routeId: cause.route }, cause.title, locale)}. ${openLabel}`}>
        <Thumb cause={cause} />
        <span className={styles.rowCopy}><strong>{seedCauseTitle({ routeId: cause.route }, cause.title, locale)}</strong><small>{sub}</small></span>
        {end ? null : <RiArrowRightSLine size={20} aria-hidden="true" />}
      </Link>
      {end}
    </li>)}
  </ul>;
}

/** Opens the Supported tab from the card's Causes supported: picked, brought into view and holding the keyboard's focus.
 *  `web`: the computer layout, which already shows the tabs beside the card; a phone has them below it. */
export function showSupportedTab(web: boolean) {
  const tab = document.getElementById("you-tab-supported");
  if (!tab) return;
  // Drawn first, so the page is already as tall as it gets when it is scrolled.
  flushSync(() => tab.click());
  tab.focus({ preventScroll: true });
  // Smooth, or at once with reduced motion: the page's scroller decides (.sl-main).
  (web ? tab : tab.closest("section"))?.scrollIntoView({ block: web ? "nearest" : "start" });
}

/** `gifts`: the account's confirmed gifts (null while unread or unreadable). `tabs` and `owned` (the causes it launched):
 *  null while they are being read. `launched`: how many it launched, known sooner than the causes themselves.
 *  `shown`: the supported causes its public profile names (board Y2); null while unread. */
export function YouTabs({ gifts, tabs, owned, launched, onOwned, ownerId, shown, onShown, toast, locale, c }: { gifts: YouGift[] | null; tabs: YouTabsResult | null;
  owned: OwnedCauses | null; launched: number | null; onOwned: (next: OwnedCauses) => void;
  ownerId: string | null; shown: string[] | null; onShown: (next: string[]) => void; toast: (text: string) => void; locale: Locale; c: Copy }) {
  // Every link to the list of causes opens this tab (lib/ui/app-tabs.ts YOUR_CAUSES_PATH), whatever the account holds.
  const asked = useSearchParams().get("tab") === "causes";
  const [picked, setTab] = useState<Tab | null>(asked ? "causes" : null);
  const web = useWebLayoutShown();
  const [view, setView] = useState<"ongoing" | "done" | null>(null);
  const [savingRoute, setSavingRoute] = useState<string | null>(null);

  /** On or off for one cause (`key` its route) or for every listed row ("all"); drawn at once, with a spark when it
   *  turns on (React Bits ClickSpark), and put back with a note if the server says no. */
  async function switchShown(routes: string[], on: boolean, key: string, control: Element) {
    if (!ownerId || !shown || savingRoute || !routes.length) return;
    if (on) sparkAt(control);
    setSavingRoute(key);
    onShown(on ? [...new Set([...routes, ...shown])] : shown.filter(item => !routes.includes(item)));
    try {
      const result = await setShownCauses(ownerId, routes, on);
      if (result.ok) onShown(result.shown);
      else { onShown(shown); toast(c("Could not save. Try again.")); }
    } catch {
      onShown(shown);
      toast(c("Could not save. Try again."));
    } finally { setSavingRoute(null); }
  }
  const ready = useClientReady();
  const [now] = useState(() => Date.now());
  const read = tabs?.ok ? tabs : null;
  const byRoute = new Map(read?.causes.map(cause => [cause.route, cause]) ?? []);
  const photos = usePublicAccountPhotos(read?.causes.map(cause => cause.organizer.wallet) ?? [], Boolean(read));
  const supported = gifts ? supportedCauses(gifts) : null;
  const saved = read?.saved ?? null;
  const loading = tabs === null;
  // What waits for the organizer comes first; the tab counts it. A cause that could not be read, or is on a page not read
  // yet, is still theirs, so the tab leads then too, and says so. Until anything is known, a link to this tab keeps it first.
  const mine = owned ? byNextStep(owned.causes) : [], needs = mine.filter(cause => cause.step.need).length;
  const needText = needs === 1 ? c("1 needs you") : c("{count} need you", { count: needs });
  const unfinished = owned !== null && (owned.problem || hasOlderCauses(owned));
  const causeCount = owned && !unfinished ? mine.length : launched ?? (mine.length || null);
  const leads = owned ? mine.length > 0 || unfinished : launched === null ? asked : launched > 0;
  const order: Tab[] = leads ? ["causes", "news", "supported", "saved"] : ["news", "supported", "saved", "causes"];
  // An empty, loading or unread tab is one short line under the tabs, without its title and lead, so You still fits one
  // phone screen (owner, 14 Dec 2026: "no news yet, yet it still scrolls a little"; 74 px over at 390 x 788).
  const brief = (text: YouPhrase | null) => text === null
    ? <span className={`${styles.brief} sl-skel`} aria-hidden="true" />
    : <p className={styles.brief} role="status">{c(text)}</p>;
  // Ongoing and Done (owner, 14 Dec 2026), in one small row with the tab's own control, so the causes show at once.
  // The pick holds across News and Supported; before one, Ongoing, unless every listed cause is finished.
  const isDone = (route: string) => byRoute.get(route)?.done === true;
  const pick = (done: number, total: number) => view ?? (done > 0 && done === total ? "done" : "ongoing");
  const bar = (done: number, total: number, end: ReactNode) => <div className={styles.bar}>
    <div className={`${source.segmented} ${styles.filter}`} role="group" aria-label={c("Cause status")}>
      {(["ongoing", "done"] as const).map(id => <button key={id} type="button" aria-pressed={pick(done, total) === id} onClick={() => setView(id)}>
        {c(id === "ongoing" ? "Ongoing" : "Done")}<span>{id === "ongoing" ? total - done : done}</span></button>)}
    </div>
    {end}
  </div>;
  const none = (done: number, total: number) => brief(pick(done, total) === "done" ? "No finished causes yet." : "No ongoing causes right now.");
  // The web version (board C-You) opens Supported while there is no news, so its wide column is not left empty
  // (owner, 16 Dec 2026); a tab the person picks stays, and the phone keeps News first.
  const newsItems = read?.news?.filter(item => byRoute.has(`${item.cause.version}-${item.cause.id}`)) ?? null;
  const tab: Tab = picked ?? (leads ? "causes" : web && newsItems && !newsItems.length && supported?.length ? "supported" : "news");
  const onlyYou = (text: YouPhrase) => <span className={styles.private}><RiLockLine size={14} aria-hidden="true" />{c(text)}</span>;

  const tabButton = (id: Tab, label: string, top: ReactNode) => <button key={id} type="button" role="tab" id={`you-tab-${id}`} aria-controls={`you-panel-${id}`}
    aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={styles.tab} onClick={() => setTab(id)}
    onKeyDown={event => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = order[(order.indexOf(id) + step + order.length) % order.length];
      setTab(next);
      document.getElementById(`you-tab-${next}`)?.focus();
    }}>
    <span className={styles.tabTop}>{top}</span><span>{label}</span>
  </button>;

  let panel: ReactNode;
  if (tab === "causes") {
    const done = mine.filter(cause => cause.step.done).length, half = pick(done, mine.length), split = mine.length > 3;
    const rows = split ? mine.filter(cause => cause.step.done === (half === "done")) : mine;
    panel = <YourCauses owned={owned} rows={rows} half={half} count={causeCount} launched={launched} onOwned={onOwned} toast={toast} locale={locale} c={c} none={none(done, mine.length)}
      head={split ? bar(done, mine.length, needs && half === "ongoing" ? <span className={styles.private}>{needText}</span> : null) : null} />;
  } else if (tab === "news") {
    const items = newsItems;
    const done = items?.filter(item => isDone(`${item.cause.version}-${item.cause.id}`)).length ?? 0;
    const listed = items?.filter(item => isDone(`${item.cause.version}-${item.cause.id}`) === (pick(done, items.length) === "done")) ?? [];
    panel = loading ? brief(null) : !items ? brief("News couldn't be loaded right now.") : !items.length ? brief("No news yet. Updates from causes you support show here.") : <>
      {bar(done, items.length, onlyYou("Only you"))}
      {listed.length ? <div className={styles.feed}>{listed.map(item => {
        const cause = byRoute.get(`${item.cause.version}-${item.cause.id}`)!;
        return <NewsCard key={item.id} item={item} cause={cause} photo={photos.get(cause.organizer.wallet) ?? null} now={ready ? now : null} locale={locale} c={c} />;
      })}</div> : none(done, items.length)}
    </>;
  } else if (tab === "supported") {
    const all = (supported ?? []).slice(0, YOU_TAB_CAUSES).flatMap(row => {
      const cause = byRoute.get(row.route);
      if (!cause) return [];
      const on = shown?.includes(row.route) ?? false;
      const title = seedCauseTitle({ routeId: cause.route }, cause.title, locale);
      // What the account gave to it (owner only); the public profile row never carries an amount.
      const given = row.asset === "USDC" ? formatUsdcList(row.units) : formatXlmList(row.units);
      return [{ cause, sub: <><b className={styles.given}>{given}</b> · {monthOf(row.firstAt, locale)} · {c(on ? "On profile" : "Only you")}</>,
        end: <button type="button" className={profileStyles.switch} role="switch" aria-checked={on} aria-label={c("Show {title} on your profile", { title })}
          aria-busy={savingRoute === row.route || undefined} disabled={!ownerId || !shown || Boolean(savingRoute)}
          onClick={event => void switchShown([row.route], !on, row.route, event.currentTarget)} /> }];
    });
    const done = all.filter(row => isDone(row.cause.route)).length;
    const rows = all.filter(row => isDone(row.cause.route) === (pick(done, all.length) === "done"));
    // "Show all" (owner request 14 Dec 2026): on when every row in view is; one tap switches them all, on or off.
    const routes = rows.map(row => row.cause.route);
    const onCount = routes.filter(route => shown?.includes(route)).length;
    const allOn = routes.length > 0 && onCount === routes.length;
    const head = rows.length > 1 ? <span className={styles.allOn}>
      <span aria-hidden="true">{c("All on profile")}</span>
      <button type="button" className={profileStyles.switch} role="switch" aria-checked={allOn}
        aria-label={`${c("Show all on profile")} · ${c("{count} of {total} on profile", { count: onCount, total: routes.length })}`}
        aria-busy={savingRoute === "all" || undefined} disabled={!ownerId || !shown || Boolean(savingRoute)}
        onClick={event => void switchShown(routes, !allOn, "all", event.currentTarget)} data-testid="you-shown-all" />
    </span> : null;
    panel = loading ? brief(null) : !read || !supported ? brief("These causes couldn't be loaded right now.") : !supported.length ? brief("No causes yet. Causes you give to show here.") : <>
      {bar(done, all.length, head)}
      {rows.length ? <CauseRows rows={rows} openLabel={c("Open cause")} locale={locale} /> : none(done, all.length)}
      {read && supported && supported.length > YOU_TAB_CAUSES ? <p className={styles.note}>{c("Showing your {count} most recent.", { count: YOU_TAB_CAUSES })}</p> : null}
      {read && !read.kept && supported && Math.min(supported.length, YOU_TAB_CAUSES) > all.length
        ? <p className={styles.note}>{c("{count} earlier causes can't be shown here.", { count: Math.min(supported.length, YOU_TAB_CAUSES) - all.length })}</p> : null}
    </>;
  } else {
    const rows = (saved ?? []).flatMap(route => {
      const cause = byRoute.get(route);
      return cause ? [{ cause, sub: cause.organizer.handle ? `@${cause.organizer.handle}` : c("Saved") }] : [];
    });
    panel = loading ? brief(null) : !saved ? brief("These causes couldn't be loaded right now.") : !saved.length ? brief("Nothing saved yet. Tap the bookmark on a cause to keep it here.") : <>
      <div className={styles.bar}>{onlyYou("Only you see this list.")}</div>
      <CauseRows rows={rows} openLabel={c("Open cause")} locale={locale} />
      <Link className={styles.seeAll} href="/saved">{c("See all saved")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
    </>;
  }

  const count = (value: number | null | undefined) => <strong><MoneyFlow value={value === null || value === undefined ? "—" : String(value)} /></strong>;
  const tops: Record<Tab, [label: string, top: ReactNode]> = {
    causes: [c("Your causes"), <>{count(causeCount)}{needs ? <i className={styles.badge} role="img" aria-label={needText}>{needs}</i> : null}</>],
    news: [c("News"), <RiNotification3Line key="bell" size={22} aria-hidden="true" />],
    supported: [c("Supported"), count(loading ? null : supported?.length)],
    saved: [c("Saved"), count(loading ? null : saved?.length)],
  };
  return <section className={styles.tabs} aria-label={c("Your causes")} data-testid="you-tabs">
    <div className={styles.tabList} role="tablist" aria-label={c("Your causes")} data-leads={leads || undefined}>
      {order.map(id => tabButton(id, ...tops[id]))}
    </div>
    <div className={styles.panel} role="tabpanel" id={`you-panel-${tab}`} aria-labelledby={`you-tab-${tab}`}>{panel}</div>
  </section>;
}
