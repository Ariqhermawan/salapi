"use client";

// The organizer profile's transparent tip history (owner request, 5 Dec 2026; lib/organizer-tip.ts), in the Activity tab's
// Tips view since the owner's pick of 13 Dec 2026 (POV 7 board G7): the cause page's Activity template, so each tip is a
// donor-style row grouped by day. @username with their photo, or "Anonymous" with no name, photo or wallet; the amount in
// its own asset (USDC to the cent, rounded down; XLM as Activity writes it). A tip given with a donation to a Cause v5 names
// its cause and says when the organizer gets it: the contract holds it until then. Until the organizer_tips table exists
// the public read answers "unavailable" and nothing is drawn.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RiArrowRightSLine, RiCheckboxCircleFill, RiRefreshLine, RiUser3Line } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import PersonLink from "@/components/ui/PersonLink";
import { useT } from "@/components/I18nProvider";
import { CauseSheet, useClientReady } from "@/components/cause/CauseParts";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { formatCauseDate } from "@/lib/cause-date";
import { causeV2ActivityDays } from "@/lib/cause-v2-activity";
import { seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { parseOrganizerTipsPage, takeOrganizerTip, tipAmountText, tipTotalText, withJustTipped, type OrganizerTipRow, type OrganizerTipsPage } from "@/lib/organizer-tip";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable } from "@/lib/xlm-dollars";
import styles from "@/components/cause/CauseSource.module.css";

type Loaded = Extract<OrganizerTipsPage, { ok: true }>;
const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

async function readTips(wallet: string, before: string | null): Promise<OrganizerTipsPage> {
  const query = before ? `?${new URLSearchParams({ before })}` : "";
  const response = await fetch(`/api/public/organizer-tips/${wallet}${query}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" },
  });
  if (!response.ok) return { ok: false, code: "unavailable" };
  return parseOrganizerTipsPage(await response.json());
}

/** `onAvailability`: whether tips can be told apart now (the history read answered). The profile offers Tip only then.
 *  `hidden`: still read (the Tip button waits on it), drawn only while the Activity tab shows Tips. */
export default function OrganizerTipsSection({ wallet, handle, onAvailability, hidden = false }: {
  wallet: string; handle: string; onAvailability?: (ready: boolean) => void; hidden?: boolean;
}) {
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const ready = useClientReady();
  const [page, setPage] = useState<Loaded | null | "hidden">(null);
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [detail, setDetail] = useState<OrganizerTipRow | null>(null);
  const photos = usePublicAccountPhotos(page && page !== "hidden" ? page.tips.map(tip => tip.tipper?.wallet ?? null) : []);
  // A viewer whose money is USDC (owner decision, 7 Dec 2026): an earlier XLM tip reads its dollars at its own time
  // ([C16]) or "Value unavailable", and the XLM part of the total today's "≈" estimate; never XLM. USDC tips are exact.
  const xlm = useLegacyXlmDollars();
  const atTime = useXlmValuesAtTime(xlm.dollarsOnly && page && page !== "hidden" ? page.tips.filter(tip => tip.asset === "XLM")
    .map(tip => ({ key: tip.id, stroops: tip.amountUnits, at: tip.confirmedAt })) : [], xlm.dollarsOnly);
  const totalText = (totals: Loaded["totals"]) => !xlm.dollarsOnly || totals.xlmStroops === "0" ? tipTotalText(totals)
    : [totals.usdcUnits !== "0" ? tipTotalText({ ...totals, xlmStroops: "0" }) : null, xlm.now(totals.xlmStroops)].filter(Boolean).join(" + ");
  const amountText = (tip: OrganizerTipRow) => xlm.dollarsOnly && tip.asset === "XLM" ? dollarsOrUnavailable(atTime.figure(tip.id), locale) : tipAmountText(tip);
  const from = (tip: OrganizerTipRow) => tip.tipper ? `@${tip.tipper.username}` : c(tip.nameUnread ? "Name couldn't be loaded" : "Anonymous");
  const causeTitle = (cause: NonNullable<OrganizerTipRow["cause"]>) => seedCauseTitle({ routeId: cause.routeId }, cause.title, locale);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(locale === "en" ? "en-GB" : locale === "tl" ? "fil-PH" : locale === "id" ? "id-ID" : "vi-VN",
    { hour: "2-digit", minute: "2-digit" });

  useEffect(() => {
    let active = true;
    void Promise.all([readTips(wallet, null).catch((): OrganizerTipsPage => ({ ok: false, code: "unavailable" })), sessionOwnerId()]).then(([first, owner]) => {
      if (!active) return;
      setRefreshing(false);
      onAvailability?.(first.ok);
      if (!first.ok) { setPage("hidden"); return; }
      // The tip this tab just confirmed is listed at once, for the account that made it (PR #204's pattern).
      let just: OrganizerTipRow | null = null;
      try { just = takeOrganizerTip(window.sessionStorage, wallet, owner, Date.now()); } catch { just = null; }
      setPage(withJustTipped(first, just));
    });
    return () => { active = false; };
  }, [wallet, onAvailability, attempt]);

  const loadMore = useCallback(async () => {
    if (!page || page === "hidden" || !page.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const next = await readTips(wallet, page.nextCursor);
      if (!next.ok) { setMoreError(true); return; }
      setPage(current => current && current !== "hidden" ? { ...current, nextCursor: next.nextCursor, ...(next.incomplete ? { incomplete: true } : {}),
        tips: [...current.tips, ...next.tips.filter(tip => !current.tips.some(seen => seen.id === tip.id))] } : current);
    } catch { setMoreError(true); }
    finally { setLoadingMore(false); }
  }, [page, wallet, loadingMore]);

  // Each rule is said only beside a tip it is true for, and stays true after the photos: the list can't tell when they were posted.
  const given = c("A tip that names a cause came with a donation: @{handle} gets 98% once photos of what the money bought are posted, and 2% goes to Salapi.", { handle });
  const rules = !page || page === "hidden" ? [] : [
    ...(page.tips.some(tip => !tip.cause) ? [c("A tip sent straight to @{handle} goes to their own wallet, not to a cause: 98% to them and 2% to Salapi. Every tip is on Stellar Testnet.", { handle })] : []),
    ...(page.tips.some(tip => tip.cause) ? [given] : []),
  ];
  if (hidden) return null;
  if (page === "hidden") return <section aria-label={c("Tips")} data-testid="organizer-tips"><div className={styles.feed}><div className={styles.empty}>
    <h3>{c("Tips couldn't be loaded right now.")}</h3>
    <button type="button" className={`${styles.link} ${styles.mt3}`} onClick={() => { setPage(null); setAttempt(value => value + 1); }}>{c("Retry")}</button>
  </div></div></section>;
  const count = page?.totals.count ?? 0;
  const days = ready && page ? causeV2ActivityDays(page.tips, iso => formatCauseDate(seconds(iso), locale).toLocaleUpperCase()) : [];
  return <section aria-label={c("Tips")} data-testid="organizer-tips">
    <div className={styles.feed}>
      {page === null ? <SkeletonRows label={c("Loading tips…")} rows={2} /> : <>
        <header className={styles.caHead}>
          <div>
            <h3 className={styles.labelLg}>{count ? `${c("Tips")} · ${count}` : c("Tips")}</h3>
            <p className={`${styles.paraSm} ${styles.sub}`}>{c("Confirmed tips · Testnet")}</p>
            {count > 0 && <p className={`${styles.paraXs} ${styles.sub} ${styles.tabular}`} style={{ marginTop: 8 }} data-testid="organizer-tips-total">
              {c(page.tips.length === 1 ? "1 record shown · Total {total}" : "{n} records shown · Total {total}", { n: page.tips.length, total: totalText(page.totals) })}</p>}
          </div>
          <button type="button" className={styles.caRefresh} data-busy={refreshing || undefined} aria-label={c("Refresh activity")}
            disabled={refreshing} onClick={() => { setRefreshing(true); setAttempt(value => value + 1); }}><RiRefreshLine size={20} aria-hidden="true" /></button>
        </header>
        {page.totals.partial ? <p className={`${styles.paraXs} ${styles.sub}`}>{c("Totals cover the latest {count} tips.", { count: count.toLocaleString("en-US") })}</p> : null}
        {page.incomplete ? <p className={`${styles.paraXs} ${styles.sub}`} role="status">{c("Some tips couldn't be loaded right now.")}</p> : null}
        {page.tips.length === 0 && !page.incomplete && <div className={styles.empty}>
          <h3>{c("No tips yet")}</h3><p>{c("Be the first to thank @{handle} with a tip.", { handle })}</p>
        </div>}
        {days.map(({ day, rows }) => <section key={day}>
          <h4 className={styles.caDay}>{day}</h4>
          <div className={styles.caRail}>
            {rows.map(tip => <article key={tip.id} className={styles.caItem} data-tip-anonymous={tip.tipper || tip.nameUnread ? undefined : ""}>
              <span className={styles.caFace} aria-hidden="true">{tip.tipper
                ? <AccountAvatar name={tip.tipper.username} photoUrl={photos.get(tip.tipper.wallet) ?? null} size={40} alt="" /> : <RiUser3Line size={18} />}</span>
              <div className={styles.caMain}>
                <p className={styles.labelSm}>{from(tip)}
                  <span className={`${styles.paraXs} ${styles.sub}`}>{" · "}<time dateTime={tip.confirmedAt}>{time(tip.confirmedAt)}</time></span></p>
                <p className={`${styles.paraSm} ${styles.tabular}`}>{c("Tipped")} <b className={styles.caAmount}>{amountText(tip)}</b></p>
                {tip.cause ? <p className={`${styles.caBubble} ${styles.paraSm}`}>{causeTitle(tip.cause)}</p> : null}
                <p className={styles.caMeta}>
                  <span className={styles.caOk}><RiCheckboxCircleFill size={16} aria-hidden="true" />{c("Confirmed Testnet")}</span>
                  <button type="button" className={`${styles.link} ${styles.caMore}`} aria-haspopup="dialog" onClick={() => setDetail(tip)}>
                    {c("Details")}<RiArrowRightSLine size={16} aria-hidden="true" /></button>
                </p>
              </div>
              <PersonLink handle={tip.tipper?.username} photo={52} top={-2} />
            </article>)}
          </div>
        </section>)}
        {page.nextCursor ? <button type="button" className={`${styles.link} ${styles.mt3}`} disabled={loadingMore} aria-busy={loadingMore || undefined}
          onClick={() => void loadMore()}>{c("Load older tips")}</button> : null}
        {moreError ? <p className={`${styles.paraXs} ${styles.sub}`} role="status">{c("Older tips could not be loaded.")}</p> : null}
      </>}
    </div>
    {rules.length ? <p className={`${styles.paraXs} ${styles.sub}`} style={{ margin: "0 4px 12px" }}>{rules.join(" ")}</p> : null}

    <CauseSheet open={detail !== null} onClose={() => setDetail(null)} title={c("Tip")} closeLabel={c("Close")}>
      {detail && <dl className={styles.caRows}>
        <div><dt>{c("From")}</dt><dd>{from(detail)}<PersonLink handle={detail.tipper?.username} /></dd></div>
        <div><dt>{c("Amount")}</dt><dd>{amountText(detail)}</dd></div>
        {detail.cause && <div><dt>{c("Cause")}</dt><dd><Link href={`/cause/${detail.cause.routeId}`}>{causeTitle(detail.cause)}</Link></dd></div>}
        {/* A tip-router tip: the 98% that reached the organizer (2% is Salapi's fee). Older tips went whole. */}
        {detail.organizerUnits && <div><dt>{c("Organizer received")}</dt><dd>{tipAmountText({ asset: detail.asset, amountUnits: detail.organizerUnits })}</dd></div>}
        <div><dt>{c("When")}</dt><dd>{formatCauseDate(seconds(detail.confirmedAt), locale)}, {time(detail.confirmedAt)}</dd></div>
        <div><dt>{c("Status")}</dt><dd>{c("Confirmed")}</dd></div>
        <div><dt>{c("Network")}</dt><dd>Stellar Testnet</dd></div>
        {/* An Anonymous tip carries no hash (organizer_tips): only a tipper shown by @username links to Stellar. */}
        {detail.tipper && detail.transactionHash && <div><dt>{c("Transaction")}</dt><dd><a href={`https://stellar.expert/explorer/testnet/tx/${detail.transactionHash}`} target="_blank" rel="noreferrer">
          {`${detail.transactionHash.slice(0, 6)}…${detail.transactionHash.slice(-4)}`}</a></dd></div>}
      </dl>}
      {detail?.cause ? <p className={`${styles.paraXs} ${styles.sub}`} style={{ margin: "12px 4px 0" }}>{given}</p> : null}
    </CauseSheet>
  </section>;
}
