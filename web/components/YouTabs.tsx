"use client";

// You's News, Supported and Saved tabs (owner pick, board Y1v3, 14 Dec 2026), under Your giving. Only the account sees
// them. News: the supported causes' updates, proofs and payouts (lib/organizer-activity.ts rules), each under the cause
// it belongs to, with its exact local time. A green check only where Stellar confirms something.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { RiArrowRightSLine, RiArrowRightUpLine, RiCheckboxCircleFill, RiFileTextLine, RiMegaphoneLine, RiNotification3Line } from "@remixicon/react";
import { setShownCauses } from "@/app/account-details-actions";
import AccountAvatar from "@/components/AccountAvatar";
import { useClientReady } from "@/components/cause/CauseParts";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { monthOf } from "@/components/YouProfile";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import type { Locale } from "@/lib/i18n/config";
import type { YouPhrase } from "@/lib/i18n/you-profile";
import type { OrganizerActivityItem } from "@/lib/organizer-activity";
import { formatUsdcList } from "@/lib/usdc-money";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { newsTime, supportedCauses, YOU_TAB_CAUSES, type YouCause, type YouTabsResult } from "@/lib/you-causes";
import type { YouGift } from "@/lib/you-profile";
import profileStyles from "./YouProfile.module.css";
import styles from "./YouTabs.module.css";

type Copy = (phrase: YouPhrase, vars?: Record<string, string | number>) => string;
type Tab = "news" | "supported" | "saved";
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
    : item.kind === "proof" ? c("Posted proof for stage {n}", { n: item.stage ?? 1 })
      : item.cause.asset === "USDC" ? c("Withdrew {amount}", { amount: formatUsdcList(item.amountUnits ?? "0") }) : c("Payout for stage {n}", { n: item.stage ?? 1 });
  return <article className={styles.card} data-news-kind={item.kind}>
    <Link className={styles.banner} href={causeHref(cause.route)}>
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
          {c(item.kind === "update" ? "Update" : item.kind === "proof" ? "Proof" : "Payout")}</span>
      </div>
      {headline ? <h3 className={styles.headline}>{headline}</h3> : null}
      {item.kind === "update" && item.body ? <p className={styles.text}>{item.body}</p> : null}
      {item.kind === "update" && item.media?.length ? <Media media={item.media} /> : null}
      {item.transactionHash ? <a className={styles.onChain} href={txLink(item.transactionHash)} target="_blank" rel="noopener noreferrer">
        <RiCheckboxCircleFill size={16} aria-hidden="true" />{c("View on Stellar")}</a> : null}
    </div>
  </article>;
}

/** Cause rows that open the cause; also the public profile's "Causes @x supports" (board Y6v2). `end`: a control
 *  beside the row (the Supported switch), drawn outside the link. `head`: a first row of the card (Supported's "Show all"). */
export function CauseRows({ rows, openLabel, locale, head }: { rows: Array<{ cause: YouCause; sub: string; end?: ReactNode }>; openLabel: string; locale: Locale; head?: ReactNode }) {
  return <ul className={styles.rows}>
    {head ? <li className={styles.head}>{head}</li> : null}
    {rows.map(({ cause, sub, end }) => <li key={cause.route} className={end ? styles.withEnd : undefined}>
      <Link className={styles.row} href={causeHref(cause.route)} aria-label={`${seedCauseTitle({ routeId: cause.route }, cause.title, locale)}. ${openLabel}`}>
        <Thumb cause={cause} />
        <span className={styles.rowCopy}><strong>{seedCauseTitle({ routeId: cause.route }, cause.title, locale)}</strong><small>{sub}</small></span>
        {end ? null : <RiArrowRightSLine size={20} aria-hidden="true" />}
      </Link>
      {end}
    </li>)}
  </ul>;
}

function Skeleton({ card }: { card?: boolean }) {
  return <div className={styles.skeleton} aria-hidden="true">
    {[0, 1].map(index => <span key={index} className={`${card ? styles.skelCard : styles.skelRow} sl-skel`} />)}
  </div>;
}

/** `gifts`: the account's confirmed gifts (null while unread or unreadable). `tabs`: null while it is being read.
 *  `shown`: the supported causes its public profile names (board Y2); null while unread. */
export function YouTabs({ gifts, tabs, ownerId, shown, onShown, toast, locale, c }: { gifts: YouGift[] | null; tabs: YouTabsResult | null;
  ownerId: string | null; shown: string[] | null; onShown: (next: string[]) => void; toast: (text: string) => void; locale: Locale; c: Copy }) {
  const [tab, setTab] = useState<Tab>("news");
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
  const failedNote = (text: YouPhrase) => <p className={styles.note} role="status">{c(text)}</p>;

  const tabButton = (id: Tab, label: string, top: ReactNode) => <button type="button" role="tab" id={`you-tab-${id}`} aria-controls={`you-panel-${id}`}
    aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={styles.tab} onClick={() => setTab(id)}
    onKeyDown={event => {
      const order: Tab[] = ["news", "supported", "saved"];
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      const next = order[(order.indexOf(id) + step + order.length) % order.length];
      setTab(next);
      document.getElementById(`you-tab-${next}`)?.focus();
    }}>
    <span className={styles.tabTop}>{top}</span><span>{label}</span>
  </button>;

  let panel: ReactNode;
  if (tab === "news") {
    const items = read?.news?.filter(item => byRoute.has(`${item.cause.version}-${item.cause.id}`)) ?? null;
    panel = <>
      <h2 className={styles.title}>{c("News from causes you support")}</h2>
      <p className={styles.lead}>{c("Updates, proofs and payouts, newest first. Only you see this list.")}</p>
      {loading ? <Skeleton card /> : !items ? failedNote("News couldn't be loaded right now.")
        : !items.length ? failedNote("No news yet. Updates from causes you support show here.")
          : <div className={styles.feed}>{items.map(item => {
            const cause = byRoute.get(`${item.cause.version}-${item.cause.id}`)!;
            return <NewsCard key={item.id} item={item} cause={cause} photo={photos.get(cause.organizer.wallet) ?? null} now={ready ? now : null} locale={locale} c={c} />;
          })}</div>}
    </>;
  } else if (tab === "supported") {
    const rows = (supported ?? []).slice(0, YOU_TAB_CAUSES).flatMap(row => {
      const cause = byRoute.get(row.route);
      if (!cause) return [];
      const on = shown?.includes(row.route) ?? false;
      const title = seedCauseTitle({ routeId: cause.route }, cause.title, locale);
      return [{ cause, sub: `${monthOf(row.firstAt, locale)} · ${c(on ? "On profile" : "Only you")}`,
        end: <button type="button" className={profileStyles.switch} role="switch" aria-checked={on} aria-label={c("Show {title} on your profile", { title })}
          aria-busy={savingRoute === row.route || undefined} disabled={!ownerId || !shown || Boolean(savingRoute)}
          onClick={event => void switchShown([row.route], !on, row.route, event.currentTarget)} /> }];
    });
    // "Show all" (owner request 14 Dec 2026): on when every listed row is; one tap switches them all, on or off.
    const routes = rows.map(row => row.cause.route);
    const onCount = routes.filter(route => shown?.includes(route)).length;
    const allOn = routes.length > 0 && onCount === routes.length;
    const head = rows.length > 1 ? <>
      <span className={styles.headCopy}><strong>{c("Show all on profile")}</strong>
        <small>{c("{count} of {total} on profile", { count: onCount, total: routes.length })}</small></span>
      <button type="button" className={profileStyles.switch} role="switch" aria-checked={allOn} aria-label={c("Show all on profile")}
        aria-busy={savingRoute === "all" || undefined} disabled={!ownerId || !shown || Boolean(savingRoute)}
        onClick={event => void switchShown(routes, !allOn, "all", event.currentTarget)} data-testid="you-shown-all" />
    </> : null;
    panel = <>
      <h2 className={styles.title}>{c("Causes you supported")}</h2>
      <p className={styles.lead}>{c("Switch on the ones you want on your profile. Others see the name and month, never the amount.")}</p>
      {loading ? <Skeleton /> : !read || !supported ? failedNote("These causes couldn't be loaded right now.")
        : !supported.length ? failedNote("No causes yet. Causes you give to show here.")
          : <CauseRows rows={rows} openLabel={c("Open cause")} locale={locale} head={head} />}
      {read && supported && supported.length > YOU_TAB_CAUSES ? <p className={styles.note}>{c("Showing your {count} most recent.", { count: YOU_TAB_CAUSES })}</p> : null}
      {read && supported && Math.min(supported.length, YOU_TAB_CAUSES) > rows.length
        ? <p className={styles.note}>{c("{count} earlier causes can't be shown here.", { count: Math.min(supported.length, YOU_TAB_CAUSES) - rows.length })}</p> : null}
    </>;
  } else {
    const rows = (saved ?? []).flatMap(route => {
      const cause = byRoute.get(route);
      return cause ? [{ cause, sub: cause.organizer.handle ? `@${cause.organizer.handle}` : c("Saved") }] : [];
    });
    panel = <>
      <h2 className={styles.title}>{c("Saved causes")}</h2>
      <p className={styles.lead}>{c("Only you see this list.")}</p>
      {loading ? <Skeleton /> : !saved ? failedNote("These causes couldn't be loaded right now.")
        : !saved.length ? failedNote("Nothing saved yet. Tap the bookmark on a cause to keep it here.")
          : <CauseRows rows={rows} openLabel={c("Open cause")} locale={locale} />}
      {saved?.length ? <Link className={styles.seeAll} href="/saved">{c("See all saved")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link> : null}
    </>;
  }

  const count = (value: number | null | undefined) => <strong><MoneyFlow value={loading || value === null || value === undefined ? "—" : String(value)} /></strong>;
  return <section className={styles.tabs} aria-label={c("Your causes")} data-testid="you-tabs">
    <div className={styles.tabList} role="tablist" aria-label={c("Your causes")}>
      {tabButton("news", c("News"), <RiNotification3Line size={22} aria-hidden="true" />)}
      {tabButton("supported", c("Supported"), count(supported?.length))}
      {tabButton("saved", c("Saved"), count(saved?.length))}
    </div>
    <div className={styles.panel} role="tabpanel" id={`you-panel-${tab}`} aria-labelledby={`you-tab-${tab}`}>{panel}</div>
  </section>;
}
