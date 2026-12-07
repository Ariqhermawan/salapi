"use client";

// The organizer profile's transparent tip history (owner request, 5 Dec 2026; lib/organizer-tip.ts): the totals, then
// each tip, newest first, a page at a time: @username with their photo, or "Anonymous" with no name, photo or wallet;
// the amount in its own asset (USDC to the cent, rounded down; XLM as Activity writes it) and how long ago. Until the
// organizer_tips table exists the public read answers "unavailable" and nothing is drawn.
import { useCallback, useEffect, useState } from "react";
import { RiUser3Line } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import { useT } from "@/components/I18nProvider";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { tipRelativeDate } from "@/lib/i18n/organizer-tip";
import { parseOrganizerTipsPage, takeOrganizerTip, tipAmountText, tipTotalText, withJustTipped, type OrganizerTipRow, type OrganizerTipsPage } from "@/lib/organizer-tip";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable } from "@/lib/xlm-dollars";
import styles from "./OrganizerTipsSection.module.css";

type Loaded = Extract<OrganizerTipsPage, { ok: true }>;

async function readTips(wallet: string, before: string | null): Promise<OrganizerTipsPage> {
  const query = before ? `?${new URLSearchParams({ before })}` : "";
  const response = await fetch(`/api/public/organizer-tips/${wallet}${query}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { Accept: "application/json" },
  });
  if (!response.ok) return { ok: false, code: "unavailable" };
  return parseOrganizerTipsPage(await response.json());
}

/** `onAvailability`: whether tips can be told apart now (the history read answered). The profile offers Tip only then. */
export default function OrganizerTipsSection({ wallet, handle, onAvailability }: { wallet: string; handle: string; onAvailability?: (ready: boolean) => void }) {
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const [page, setPage] = useState<Loaded | null | "hidden">(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const photos = usePublicAccountPhotos(page && page !== "hidden" ? page.tips.map(tip => tip.tipper?.wallet ?? null) : []);
  // A viewer whose money is USDC (owner decision, 7 Dec 2026): an earlier XLM tip reads its dollars at its own time
  // ([C16]) or "Value unavailable", and the XLM part of the total today's "≈" estimate; never XLM. USDC tips are exact.
  const xlm = useLegacyXlmDollars();
  const atTime = useXlmValuesAtTime(xlm.dollarsOnly && page && page !== "hidden" ? page.tips.filter(tip => tip.asset === "XLM")
    .map(tip => ({ key: tip.id, stroops: tip.amountUnits, at: tip.confirmedAt })) : [], xlm.dollarsOnly);
  const totalText = (totals: Loaded["totals"]) => !xlm.dollarsOnly || totals.xlmStroops === "0" ? tipTotalText(totals)
    : [totals.usdcUnits !== "0" ? tipTotalText({ ...totals, xlmStroops: "0" }) : null, xlm.now(totals.xlmStroops)].filter(Boolean).join(" + ");

  useEffect(() => {
    let active = true;
    void Promise.all([readTips(wallet, null).catch((): OrganizerTipsPage => ({ ok: false, code: "unavailable" })), sessionOwnerId()]).then(([first, owner]) => {
      if (!active) return;
      onAvailability?.(first.ok);
      if (!first.ok) { setPage("hidden"); return; }
      // The tip this tab just confirmed is listed at once, for the account that made it (PR #204's pattern).
      let just: OrganizerTipRow | null = null;
      try { just = takeOrganizerTip(window.sessionStorage, wallet, owner, Date.now()); } catch { just = null; }
      setPage(withJustTipped(first, just));
    });
    return () => { active = false; };
  }, [wallet, onAvailability]);

  const loadMore = useCallback(async () => {
    if (!page || page === "hidden" || !page.nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const next = await readTips(wallet, page.nextCursor);
      if (!next.ok) { setMoreError(true); return; }
      setPage(current => current && current !== "hidden" ? { ...current, nextCursor: next.nextCursor,
        tips: [...current.tips, ...next.tips.filter(tip => !current.tips.some(seen => seen.id === tip.id))] } : current);
    } catch { setMoreError(true); }
    finally { setLoadingMore(false); }
  }, [page, wallet, loadingMore]);

  if (page === "hidden") return null;
  const count = page?.totals.count ?? 0;
  return <section className={styles.tips} aria-label={c("Tips")} data-testid="organizer-tips">
    <h2>{count ? `${c("Tips")} · ${count}` : c("Tips")}</h2>
    <div className={styles.card}>
      {page === null ? <SkeletonRows label={c("Loading tips…")} rows={2} /> : <>
        <dl className={styles.totals}>
          <div><dt>{c("Total tips")}</dt><dd data-testid="organizer-tips-total">{totalText(page.totals)}</dd></div>
          <div><dt>{c("Tips received")}</dt><dd data-testid="organizer-tips-count">{c(count === 1 ? "1 tip" : "{count} tips", { count: count.toLocaleString("en-US") })}</dd></div>
        </dl>
        <p className={styles.note}>{c("Tips go straight to @{handle}’s own wallet, not to a cause. Every tip is on Stellar Testnet.", { handle })}</p>
        {page.totals.partial ? <p className={styles.note}>{c("Totals cover the latest {count} tips.", { count: count.toLocaleString("en-US") })}</p> : null}
        {page.tips.length ? <ol className={styles.list}>
          {page.tips.map(tip => <li key={tip.id} data-tip-anonymous={tip.tipper ? undefined : ""}>
            {tip.tipper ? <AccountAvatar name={tip.tipper.username} photoUrl={photos.get(tip.tipper.wallet) ?? null} size={40} alt="" />
              : <span className={styles.anonymous} aria-hidden><RiUser3Line size={18} /></span>}
            <span className={styles.who}>
              <strong>{tip.tipper ? `@${tip.tipper.username}` : c("Anonymous")}</strong>
              <time dateTime={tip.confirmedAt}>{tipRelativeDate(tip.confirmedAt, locale)}</time>
            </span>
            <span className={styles.amount}>{xlm.dollarsOnly && tip.asset === "XLM" ? dollarsOrUnavailable(atTime.figure(tip.id), locale) : tipAmountText(tip)}</span>
          </li>)}
        </ol> : <div className={styles.empty}><strong>{c("No tips yet")}</strong><p>{c("Be the first to thank @{handle} with a tip.", { handle })}</p></div>}
        {page.nextCursor ? <button type="button" className={styles.more} disabled={loadingMore} aria-busy={loadingMore || undefined}
          onClick={() => void loadMore()}>{c("Load older tips")}</button> : null}
        {moreError ? <p className={styles.note} role="status">{c("Older tips could not be loaded.")}</p> : null}
      </>}
    </div>
  </section>;
}
