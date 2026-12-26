"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowDownSLine, RiArrowRightSLine, RiCheckLine, RiHandHeartLine, RiUser3Line } from "@remixicon/react";
import {
  disasterV4Approve,
  type disasterV4Events,
  disasterV4Execute,
  disasterV4Proposals,
  disasterV4Control,
  type disasterV4State,
} from "@/app/disaster-v4-actions";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { vaultDollarRow, vaultExactAmount, vaultListAmount, vaultRowAmount } from "@/lib/vault-activity-amounts";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue } from "@/lib/market-prices";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { Btn, Ico, T } from "@/components/ui/kit";
import { vaultPartStyles as parts } from "@/components/VaultParts";
import styles from "./screens/VaultsRevamp.module.css";
import { Guarded } from "@/components/PressGuard";
import vault from "./screens/VaultScreen.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { findOwnVaultContribution } from "@/lib/ui/wallet-activity-read";
import { VAULT_FACTS, type VaultKey } from "@/lib/vault-key";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { isVaultUsdcLineRefusal, VAULT_USDC_PAYOUT_FAILED, vaultUsdcLineText } from "@/lib/vault-usdc";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import MoneyFlow from "@/components/ui/MoneyFlow";
import VaultPiggyScene from "@/components/vault/VaultPiggyScene";
import VaultPoolPending, { VaultFacts } from "@/components/vault/VaultPoolPending";
import AccountAvatar from "@/components/AccountAvatar";
import MediaImg from "@/components/ui/MediaImg";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { ContributeButton } from "@/components/web/WebContribute";
import { useXlmValuesAtTime, type XlmMovement } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable, xlmNowFigure } from "@/lib/xlm-dollars";
import { steadyVaultMonths, withConfirmedVaultContributions } from "@/lib/vault-confirmed-contributions";
import type { VaultCauseFee, VaultMonth } from "@/lib/vault-ledger";
import { localizeSeedCause, seedCauseTitle } from "@/lib/i18n/cause-seed-content";

type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type Proposals = Awaited<ReturnType<typeof disasterV4Proposals>>;
type EventFeed = Awaited<ReturnType<typeof disasterV4Events>>;
/** The last public feed this tab read per vault (the same for every visitor; memory only): a return to the vault shows it
 *  at once instead of skeleton rows, and the read that follows replaces it. */
const keptFeeds = new Map<string, EventFeed>();
// A contribution this tab just confirmed sits on top until the (edge-cached) feed lists it.
const withConfirmed = (vaultKey: string, feed: EventFeed | null) => feed?.ok ? withConfirmedVaultContributions(vaultKey, feed) : feed;
type Review =
  | { method: "control"; action: "Pause" | "Unpause"; summary: string }
  | { method: "approve" | "execute"; id: string; summary: string };
/** What this instance shows: the guardian controls ("vault"), or one public part of the vault feed: the pool card
 *  (Vault tab), the test payouts (Progress tab) or the contributions (Activity tab). */
type Tab = "vault" | "balance" | "progress" | "activity";
const REPORT =
  "https://github.com/Ariqhermawan/salapi/blob/98a4a701b3fbd6d71a55c346c06d76c0001bc37e/docs/instawards/week-3-d3.md";
const DATE_LOCALES = { en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const;

/** The vault's public event feed (app/api/public/disaster-vault/events), the same answer the Server Action gave. */
async function readVaultEvents(vaultKey: VaultKey, at: string): Promise<EventFeed> {
  const response = await fetch(`/api/public/disaster-vault/events?vault=${encodeURIComponent(vaultKey)}${at}`, {
    method: "GET", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { Accept: "application/json" },
  });
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("ok" in result)) throw new Error("The Vault's latest activity could not be loaded. Try again in a moment.");
  return result as EventFeed;
}

type MonthsFeed = { ok: true; months: VaultMonth[]; partial: boolean; causeFees: VaultCauseFee[] | null } | { ok: false; error: string };
const keptMonths = new Map<string, MonthsFeed>();
// Vaults this tab has read a complete months answer for. Until then a partial one (the live window unread, so only the
// stored history, hours old) is not shown as the month's total: on 16 Dec 2026 a first read showed $835.95 for a
// month at $854.95. Activity shows its 7-day count instead, as when the read fails.
const completeMonths = new Set<string>();
// ponytail: one more read this long after a first read that failed or came back partial, never more than one; the
// 30-second read covers anything longer.
const RETRY_MS = 4_000;

/** "Collected in <month>" per WIB month and the 1% Cause fees on their way (app/api/public/disaster-vault/months). */
async function readVaultMonths(vaultKey: VaultKey, at: string): Promise<MonthsFeed> {
  const response = await fetch(`/api/public/disaster-vault/months?vault=${encodeURIComponent(vaultKey)}${at}`, {
    method: "GET", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { Accept: "application/json" },
  });
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("ok" in result)) throw new Error("Monthly totals are unavailable.");
  return result as MonthsFeed;
}

/** `&at=<ms>` once a gift was confirmed (`live`, TransparencyScreen's mark), so the feed and the month total skip the
 *  edge copy (up to 30 s old) that the read just after a gift would otherwise get; "" before any gift. */
function liveQuery(live: string) {
  const ms = Date.parse(live);
  return Number.isFinite(ms) && ms > 0 ? `&at=${ms}` : "";
}

function shortAddress(address: string | null) {
  return address ? `${address.slice(0, 8)}…${address.slice(-5)}` : null;
}

export default function DisasterControls({
  pool,
  vaultKey,
  onRefresh,
  publicProof,
  tab,
  onContribute,
  plainCauseLabel = false,
  sentRows,
  live = "",
}: {
  pool: Pool | null;
  /** The vault every read and guardian action below names [C3]. */
  vaultKey: VaultKey;
  onRefresh: () => Promise<void>;
  publicProof?: ReactNode;
  tab: Tab;
  onContribute?: () => void;
  /** Under the USDC rollout a cause fee row reads "Cause #N"; while it is off, "Cause v2 #N" as before (#209 → PR-10). */
  plainCauseLabel?: boolean;
  /** Progress: the running disasters' rows (the screen's), drawn first in the Money sent card, its test payouts under them. */
  sentRows?: ReactNode;
  /** When money last came in anywhere (the landing snapshot's time, followed by the screen): each change reads this
   *  view's list and month total again at once, so a gift shows without waiting for the 30-second read. */
  live?: string;
}) {
  const submission = useUnresolvedSubmission("disaster:v4");
  // The vault's token and the cause deployment whose fees fund it: every figure and cause link below follows them.
  const { asset, causeKey } = VAULT_FACTS[vaultKey];
  const usdc = asset === "USDC";
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees the XLM vault (CB76) in dollars only, never an XLM
  // amount. Its current figures are the "≈" market estimate and its past rows their dollars at their own time ([C16]);
  // "Value unavailable" without a price. A release proposal reads as what the contract fixes it to: 20% of the pool when
  // it was proposed. False for a viewer on XLM, whose vault reads exactly as before.
  const dollarsOnly = useXlmDollarsOnly() && !usdc;
  const { currency, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const t = (phrase: string, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), copy(phrase));
  const { prices } = useMarketPrices();
  /** A current XLM figure for that viewer: "≈ $8.03", or "Value unavailable" without a quote. */
  const now = (units: string | bigint) => xlmNowFigure(units, prices, currency) ?? copy("Value unavailable");
  /** Exact figures (guardian controls, proposals): "8.0307692 XLM", or "$8.0307692" on the USDC vault. */
  const exact = (units: string) => usdc ? formatUsdcExact(units) : dollarsOnly ? now(units) : `${formatStroops(units)} XLM`;
  const [list, setList] = useState<Proposals | null>(null);
  const [feed, setFeed] = useState<EventFeed | null>(() => withConfirmed(vaultKey, keptFeeds.get(vaultKey) ?? null));
  const [months, setMonths] = useState<MonthsFeed | null>(() => keptMonths.get(vaultKey) ?? null);
  const [before, setBefore] = useState("0");
  const [review, setReview] = useState<Review | null>(null);
  const [submittingBusy, setBusy] = useState(false);
  const busy = submittingBusy || submission.locked;
  // Each earlier XLM row's dollars at its time, read only for a dollars-only viewer (nothing is read otherwise).
  const valued = useXlmValuesAtTime(dollarsOnly && feed?.ok ? feed.events.flatMap((event): XlmMovement[] =>
    event.amount ? [{ key: event.id, stroops: event.amount, at: event.time }] : []) : [], dollarsOnly);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  // Last of this screen's states (tests seed the others by order). Opened before the pool was read (no kept copy): the piggy and the figure come into focus where the placeholder stood
  // (.sl-arrive) instead of popping in. A kept pool is there from the first paint and stays still.
  const [arrive] = useState(() => pool ? "" : " sl-arrive");
  const contractId = pool?.ok ? pool.contractId : null;
  // The Vault's Contribute, when its answer was lost: looked up in this wallet's own Activity (TransparencyScreen's rule).
  const findContribution = contractId ? (record: { action: string; startedAt: number }) =>
    record.action === "contribute" ? findOwnVaultContribution(contractId, record.startedAt) : Promise.resolve(null) : undefined;
  // Proposals wait for the pool (guardian controls need it); the feed does not, so on a feed view the pool's arrival
  // never restarts this read.
  const proposalsGate = tab === "vault" ? contractId : "activity";
  /** True when everything this view reads came back whole (no failed feed, no partial month total). */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!proposalsGate) return true;
    try {
      // Read only what this view shows: proposals for the guardian controls, the feed for the pool card, the test
      // payouts and the contributions. The feed is a GET (perf round 3), so it starts at once beside the pool's Server
      // Action instead of queueing behind it.
      const results = await Promise.allSettled([
        tab === "vault" ? disasterV4Proposals(before, vaultKey) : Promise.resolve(null),
        tab !== "vault" ? readVaultEvents(vaultKey, liveQuery(live)) : Promise.resolve(null),
        tab === "activity" ? readVaultMonths(vaultKey, liveQuery(live)) : Promise.resolve(null),
      ]);
      // A failed read keeps the months already shown; with none, Activity falls back to its 7-day count. A partial one
      // never lowers a month already shown (steadyVaultMonths).
      const read = results[2].status === "fulfilled" ? results[2].value : null;
      if (read?.ok && !read.partial) completeMonths.add(vaultKey);
      const shown = keptMonths.get(vaultKey);
      const nextMonths = read?.ok ? steadyVaultMonths(shown?.ok ? shown : null, read) : null;
      if (nextMonths) { keptMonths.set(vaultKey, nextMonths); setMonths(nextMonths); }
      if (tab === "vault") setList(
        results[0].status === "fulfilled" && results[0].value
          ? results[0].value
          : { ok: false, error: "Connection lost. Refresh before taking any signer action." },
      );
      const next = results[1].status === "fulfilled" && results[1].value ? results[1].value : null;
      if (tab !== "vault") {
        if (next?.ok) keptFeeds.set(vaultKey, next);
        // A failed refresh keeps a feed already shown (still real); with none it says so.
        setFeed(current => withConfirmed(vaultKey, next) ?? (current?.ok ? current : { ok: false, error: "The Vault's latest activity could not be loaded. Try again in a moment." }));
      }
      return (tab === "vault" || next?.ok === true) && (tab !== "activity" || (read?.ok === true && !read.partial));
    } catch {
      setList({ ok: false, error: "Connection lost. Refresh before taking any signer action." });
      return false;
    }
  }, [proposalsGate, before, tab, vaultKey, live]);
  useEffect(() => {
    // The first read on open and the one just after a gift: if the RPC window did not answer (a failed feed, a partial
    // month total), it is read once more a few seconds later instead of waiting for the 30-second read.
    let retry: ReturnType<typeof setTimeout> | undefined;
    const initialLoad = setTimeout(() => void refresh().then(whole => {
      if (!whole) retry = setTimeout(() => void refresh(), RETRY_MS);
    }), 0);
    const interval = setInterval(() => {
      if (document.hidden) return;
      void refresh();
      void onRefresh();
    }, 30_000);
    return () => {
      clearTimeout(initialLoad);
      clearTimeout(retry);
      clearInterval(interval);
    };
  }, [refresh, onRefresh, live]);

  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    setReceipt(null);
    try {
      const result = await submission.run(() =>
        review.method === "control"
          ? disasterV4Control(review.action, vaultKey)
          : review.method === "approve"
            ? disasterV4Approve(review.id, vaultKey)
            : disasterV4Execute(review.id, vaultKey));
      if (!result) { setReview(null); return; }
      if (!result.ok) {
        // [C19] A USDC partner line refusal is typed, so it reads in the viewer's language.
        setError(isVaultUsdcLineRefusal(result) ? vaultUsdcLineText(copy, result)
          : result.error === VAULT_USDC_PAYOUT_FAILED ? copy(VAULT_USDC_PAYOUT_FAILED) : result.error);
        if ("pending" in result && result.pending) setReview(null);
      }
      else {
        setReceipt(result.link);
        setReview(null);
      }
      await Promise.all([refresh(), onRefresh()]);
    } catch {
      setError(copy("Connection interrupted. Refresh and check the proposal before retrying; the transaction may have been submitted."));
    } finally {
      setBusy(false);
    }
  }

  const contributionsHeader = <div className={vault.giftsHead}><h3>{copy("Latest gifts")}</h3><span>{copy("Newest first")}</span></div>;
  // Activity's count (board H4 "19 gifts in the last 7 days"): direct gifts and 1% cause fees alike.
  const count = feed?.ok ? feed.counts.contributions : 0;
  const giftLine = !feed ? copy("Checking contributions…")
    : !feed.ok ? copy("Contribution history unavailable")
      : feed.complete
        ? count === 0 ? copy("Nothing has come in yet") : count === 1 ? copy("1 gift so far") : t("{n} gifts so far", { n: count })
        // The RPC keeps a few days of events; never call an older balance "nothing".
        : count === 0 ? t("No gifts in the last {days} days", { days: feed.windowDays })
          : t(count === 1 ? "1 gift in the last {days} days" : "{n} gifts in the last {days} days", { n: count, days: feed.windowDays });
  // Row H (owner, 12 Dec 2026): three short rules under the pool. Each is a contract rule; the third says what a
  // payout does, not that one has happened (none has reached an aid group yet, and Progress says so).
  const activitySummary = (art: ReactNode) => <div className={vault.activitySummary}>
    {art}
    <span><strong>{giftLine}</strong><small>{usdc ? copy("Direct gifts and 1% cause fees") : copy("Direct gifts and 1% Cause v2 fees")}</small></span>
  </div>;
  // Progress (board H3; owner 13 Dec 2026, "money sent tapi gaada"): the running disasters, whose vault share has not
  // gone out, under Not sent yet; Money sent lists only transfers that happened (each test payout), or says none has.
  const moneySent = (rows: ReactNode) => <>
    {sentRows ? <section className={vault.sent} aria-labelledby="vault-not-sent">
      <h2 id="vault-not-sent" className={vault.sectionTitle}>{copy("Not sent yet")}</h2>
      <ul className={`${parts.card} ${vault.sentList}`}>{sentRows}</ul>
    </section> : null}
    <section className={vault.sent} aria-labelledby="vault-money-sent">
      <h2 id="vault-money-sent" className={vault.sectionTitle}>{copy("Money sent")}</h2>
      <ul className={`${parts.card} ${vault.sentList}`}>{rows}</ul>
    </section>
  </>;

  if ((!pool || !pool.ok) && tab !== "vault") {
    // Loading is not a failure: a first read shows a placeholder, and only a
    // completed read that failed says the pool is unavailable.
    const loading = !pool;
    return (
      <div className={`${styles.panel} ${styles.activityPanel}`}>
        {tab === "balance" && <>
          <SubmissionStatusPanel guard={submission} onRefresh={onRefresh} />
          <VaultPoolPending copy={copy} failed={!loading} />
        </>}
        {tab === "progress" && moneySent(<li>{loading ? <SkeletonRows label={copy("Loading activity…")} rows={1} />
          : <p className={styles.activityEmpty}>{copy("Payout history is unavailable until the Testnet pool is verified.")}</p>}</li>)}
        {tab === "activity" && <>
          {activitySummary(<span className={`${vault.summaryArt} sl-skel`} aria-hidden="true" />)}
          {contributionsHeader}
          <section className={styles.vaultContributions} aria-label={copy("Latest gifts")}>
            {loading ? <SkeletonRows label={copy("Loading activity…")} rows={3} /> : <p className={styles.activityEmpty}>{copy("Contribution history is unavailable until the Testnet pool is verified.")}</p>}
          </section>
          {!loading ? <details className={styles.technicalDetails}>
            <summary>{copy("On-chain records and technical documentation")}</summary>
            <p role="status" className={styles.activityFeedback}>{copy("The Vault could not be read right now. Try again in a moment.")}</p>
            <Link className={styles.receiptLink} href="/docs">{copy("Read the public technical documentation")} {Ico.link({ size: 17, c: T.action })}</Link>
            {publicProof}
          </details> : null}
        </>}
      </div>
    );
  }

  if (!pool || !pool.ok)
    return (
      <section aria-label="Disaster Vault controls" className={styles.detailCard} style={{ marginTop: 20 }}>
        <SubmissionStatusPanel guard={submission} onRefresh={onRefresh} />
        <h3>{copy("Checking the public pool")}</h3>
        <p role="status">{pool ? copy("The Vault could not be read right now. Try again in a moment.") : copy("Reading the configured Testnet contract…")}</p>
        <p>{copy("Guardian actions are available after the v4 contract configuration has been verified.")}</p>
        {pool && <Btn kind="quiet" size="sm" onClick={() => void onRefresh()}>{copy("Try again")}</Btn>}
      </section>
    );
  const viewer = list?.ok ? list.viewer : null;
  const member = viewer !== null && pool.config.signers.includes(viewer);
  const state = pool.status;
  const funded = state.balance !== "0";
  const vaultPoster = funded ? "/illustrations/disaster-vault-funded.webp" : "/illustrations/disaster-vault-empty.webp";
  const marketEstimate = usdc ? null : formatMarketValue(state.balance, prices, currency);
  const contributionEvents = feed?.ok ? feed.events.filter(event => event.kind === "contribution") : [];
  const payoutEvents = feed?.ok ? feed.events.filter(event => event.kind === "payout") : [];
  // A test payout's day ("7 Dec", board H3); a gift's day and time ("Today, 18:53", "12 Dec, 18:53", board H4), in
  // the reader's language and on their clock.
  const dayOf = (event: { time?: string | null; ledger: number }) => event.time
    ? new Date(event.time).toLocaleDateString(DATE_LOCALES[locale], { day: "numeric", month: "short" })
    : t("Ledger {n}", { n: event.ledger });
  const whenOf = (event: { time?: string | null; ledger: number }) => {
    if (!event.time) return t("Ledger {n}", { n: event.ledger });
    const at = new Date(event.time);
    const time = at.toLocaleTimeString(DATE_LOCALES[locale], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const daysAgo = Math.round((midnight(new Date()) - midnight(at)) / 86_400_000);
    return daysAgo === 0 ? t("Today, {time}", { time }) : daysAgo === 1 ? t("Yesterday, {time}", { time }) : `${dayOf(event)}, ${time}`;
  };
  // Owner (13 Dec 2026): Activity leads with what came into the vault this WIB month (it starts again on the 1st) and
  // opens every past month. Only money that arrived counts; a contribution this tab just confirmed counts at once, as
  // its row shows at once (lib/vault-confirmed-contributions.ts).
  const monthName = (month: string, withYear: boolean) => new Intl.DateTimeFormat(DATE_LOCALES[locale],
    { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const total = (units: string | bigint) => usdc ? formatUsdcList(units) : exact(String(units));
  const justConfirmed = contributionEvents.reduce((sum, event) =>
    event.id.startsWith("confirmed:") && event.amount ? sum + BigInt(event.amount) : sum, 0n);
  const monthRows = !months?.ok || (months.partial && !completeMonths.has(vaultKey)) ? [] : months.months.map((month, index) => index > 0 || !justConfirmed ? month : {
    ...month, collectedUnits: (BigInt(month.collectedUnits) + justConfirmed).toString(),
    giftUnits: (BigInt(month.giftUnits) + justConfirmed).toString(),
  });
  // The month's total rolls when money comes in, as the pool does (MoneyFlow); each language keeps its own word order.
  const collected = (units: string | bigint, month: string) => {
    const [before, after = ""] = t("{amount} collected in {month}", { month }).split("{amount}");
    return <>{before}<MoneyFlow value={total(units)} />{after}</>;
  };
  const monthSummary = (art: ReactNode) => !monthRows.length ? activitySummary(art) : <details className={vault.monthSummary}>
    <summary className={vault.activitySummary}>
      {art}
      <span><strong>{collected(monthRows[0].collectedUnits, monthName(monthRows[0].month, false))}</strong>
        <small>{usdc ? copy("Direct gifts, 1% cause fees and 1% of tips") : copy("Direct gifts and 1% Cause v2 fees")}</small></span>
      <RiArrowDownSLine className={vault.monthChevron} size={20} aria-hidden="true" />
    </summary>
    <ul className={`${parts.card} ${vault.monthList}`} aria-label={copy("Collected each month")}>
      {/* Owner (13 Dec 2026): each month is its name and total, then one small box per figure, never a wrapped line. */}
      {monthRows.map(month => <li key={month.month}>
        <div className={vault.monthHead}><strong>{monthName(month.month, true)}</strong><b>{total(month.collectedUnits)}</b></div>
        <dl className={vault.monthStats}>
          <div><dt>{copy("Gifts")}</dt><dd>{total(month.giftUnits)}</dd></div>
          <div><dt>{copy("1% cause fees")}</dt><dd>{total(month.causeFeeUnits)}</dd></div>
          {month.tipFeeUnits !== "0" && <div><dt>{copy("1% tip fees")}</dt><dd>{total(month.tipFeeUnits)}</dd></div>}
          {month.openingUnits !== "0" && <div><dt>{copy("Earlier")}</dt><dd>{total(month.openingUnits)}</dd></div>}
          <div><dt>{copy("Paid out")}</dt><dd>{total(month.paidOutUnits)}</dd></div>
        </dl>
      </li>)}
    </ul>
  </details>;
  // Owner (13 Dec 2026): each cause donation shows at once with its 1% on the way. The vault gets it when the cause's
  // stage is released, and then a "1% cause fee" row says it arrived. A donor is Anonymous unless they chose to show.
  const onTheWay = months?.ok && months.causeFees ? months.causeFees.filter(fee => fee.status === "on_the_way") : [];
  const listed: ({ at: number; fee: VaultCauseFee } | { at: number; event: (typeof contributionEvents)[number] })[] = [
    ...contributionEvents.map(event => ({ at: Date.parse(event.time ?? "") || 0, event })),
    ...onTheWay.map(fee => ({ at: Date.parse(fee.time) || 0, fee })),
  ].sort((a, b) => b.at - a.at);
  const feeRow = (gift: VaultCauseFee) => {
    const route = `${gift.causeKey ?? causeKey}-${gift.campaignId}`;
    // The title and cover its cause page shows: a seeded cause in this language, an illustrated disaster as its illustration.
    const cause = localizeSeedCause({ routeId: route }, { title: gift.causeTitle, coverSrc: gift.causeCover }, locale);
    const fee = { ...gift, causeTitle: cause.title, causeCover: cause.coverSrc };
    const donor = fee.donor ?? copy("Anonymous");
    const detail = t("1% heading to Vault · {time}", { time: whenOf({ time: fee.time, ledger: 0 }) });
    // No "+": the money has not reached the vault yet.
    const amount = vaultListAmount(fee.vaultFeeUnits, asset) ?? "";
    // Owner (13 Dec 2026): the donor's face (a named donor's public photo or initials; Anonymous keeps the hand) on the
    // cause's own cover, as the Activity tab draws a gift to a cause.
    return <Link key={fee.id} className={`${styles.vaultActivityRow} ${vault.onTheWay}`} href={`/cause/${route}`}
      data-cover={fee.causeCover ? "" : undefined} aria-label={`${donor}. ${fee.causeTitle}. ${detail}. ${amount}.`}>
      {fee.causeCover && <>
        <MediaImg className={vault.feeCover} src={fee.causeCover} alt="" loading="lazy" decoding="async" aria-hidden="true"
          sizes="(max-width: 639px) calc(100vw - 32px), (pointer: coarse) calc(100vw - 32px), 408px" minWidth={384} maxWidth={828} />
        <i className={vault.feeWash} aria-hidden="true" />
      </>}
      <i className={styles.vaultContributorFace} aria-hidden="true">{fee.donor
        ? <AccountAvatar name={fee.donor.replace(/^@/, "")} photoUrl={fee.donorPhotoUrl} size={36} alt="" /> : <RiHandHeartLine size={18} />}</i>
      <span><strong>{donor}</strong><small>{detail}</small></span><b>{amount}</b>
    </Link>;
  };
  const feedRows = (rows: ReactNode) => !feed ? <SkeletonRows label={copy("Loading activity…")} rows={3} testId="vault-activity-loading" />
    : !feed.ok ? <p role="alert" className={styles.activityFeedback}>{copy(feed.error)}</p> : rows;

  if (tab !== "vault") return (
    <div className={`${styles.panel} ${styles.activityPanel}`}>
      {tab === "balance" && <>
        <SubmissionStatusPanel guard={submission} onRefresh={async () => { await Promise.all([refresh(), onRefresh()]); }} findTransaction={findContribution} />
        <section className={`${styles.vaultBank} ${vault.bankCard} sl-enter-rise`} aria-label={copy("Shared pool balance")}>
          <div className={vault.bankTop}>
            <VaultPiggyScene funded={funded} className={arrive} />
            <div className={styles.vaultSummary}>
              {/* Board H1: no info button; the three rules under the card and Progress's "How the vault pays out" say it. */}
              <p className={vault.poolCaption}>{copy("Shared pool balance")}</p>
              <p className={(marketEstimate || usdc ? `${styles.vaultMarketValue} ${vault.bankAmount}` : `${styles.vaultMarketValue} ${styles.vaultMarketUnavailable}`) + arrive} aria-live="polite">
                {/* A re-read that moves the pool rolls the figure (MoneyFlow, source Vault44 `<Money id="vault">`); the first value,
                    kept or read, is drawn still, and so is a currency switch (key). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {usdc ? <><img className={vault.usdcMark} src="/home-money/usdc.svg" alt="" width={26} height={26} /><MoneyFlow value={formatUsdcList(state.balance)} /></>
                  : marketEstimate ? <>≈ <MoneyFlow key={currency} value={marketEstimate} /></> : copy("Market estimate unavailable")}
              </p>
              {/* Pool summary, so the source's rounded XLM applies. The guardian
                  controls, proposals and activity rows stay exact. The USDC pool is exact dollars above. */}
              {usdc ? <p className={`${styles.vaultNativeValue} ${vault.bankSub}${arrive}`}>{copy("Testnet USDC")}</p>
                : dollarsOnly ? <p className={`${styles.vaultNativeValue} ${vault.bankSub}${arrive}`}>{copy("Earlier Testnet vault")}</p>
                : <p className={`${styles.vaultNativeValue} ${vault.bankSub}${arrive}`}>{funded ? "≈ " : ""}{formatXlmDisplay(state.balance)} XLM</p>}
              <ContributeButton className={`${parts.button} ${funded ? parts.primary : parts.secondary} ${vault.bankButton}`} label={copy("Contribute")} onContribute={onContribute} />
            </div>
          </div>
          {!funded && <div className={`${styles.vaultEmptyState} ${vault.bankEmpty}`}>
            <strong>{copy("Unfortunately, the vault is empty right now.")}</strong>
            <p>{copy("Nothing can be released from it today. If people need help now, start an urgent cause and donors can give to it directly.")}</p>
            <Link className={`${parts.button} ${parts.primary}`} href="/create?category=Disaster%20relief">{copy("Create an urgent cause")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>
          </div>}
          <VaultFacts copy={copy} />
        </section>
      </>}

      {tab === "progress" && moneySent(!feed ? <li><SkeletonRows label={copy("Loading activity…")} rows={1} testId="vault-activity-loading" /></li>
        : !feed.ok ? <li><p role="alert" className={styles.activityFeedback}>{copy(feed.error)}</p></li>
        : payoutEvents.length === 0 ? <li><p className={styles.activityEmpty}>{feed.complete ? copy("No payouts yet") : t("No payouts in the last {days} days", { days: feed.windowDays })}</p></li>
        : payoutEvents.map(event => {
          const wallets = "recipients" in event && event.recipients?.length ? event.recipients.length : event.counterparty ? 1 : 0;
          // ponytail: every payout reads as a test payout while no verified aid group exists (plan-v42 Disaster Vault: QA
          // wallets are never shown as NGOs, owner decision 12 Dec 2026). Label by a verified registry once one lands.
          const to = wallets === 1 ? copy("To 1 test wallet, not an aid group.") : wallets > 1 ? t("To {n} test wallets, not aid groups.", { n: wallets })
            : copy("Sent to test wallets. No aid group has been paid yet.");
          // A list row reads like money (two decimals) with no sign: the card says it went out. Exact on Stellar Expert.
          const amount = (dollarsOnly && event.amount ? dollarsOrUnavailable(valued.figure(event.id), locale) : vaultListAmount(event.amount, asset))
            ?? `${event.hash.slice(0, 9)}…`;
          return <li key={event.id}>
            <div className={vault.sentRow}>
              <span className={vault.sentTile} aria-hidden="true"><RiCheckLine size={20} /></span>
              <span>
                <span className={vault.sentHead}><strong>{t("Test payout · {day}", { day: dayOf(event) })}</strong>
                  <b title={dollarsOnly ? undefined : vaultExactAmount(event.amount, asset) ?? undefined}>{amount}</b></span>
                <small>{to}{event.link ? <> <a href={event.link} target="_blank" rel="noopener noreferrer">{copy("See it on Stellar")}</a></> : null}</small>
              </span>
            </div>
          </li>;
        }))}

      {tab === "activity" && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {monthSummary(<img className={vault.summaryArt} src={vaultPoster} alt="" width={64} height={56} />)}
        {contributionsHeader}
        <section className={styles.vaultContributions} aria-label={copy("Latest gifts")}>
          {feedRows(feed?.ok && listed.length === 0 ? <p className={styles.activityEmpty}>{feed.complete ? copy("No contributions yet") : t("No contributions in the last {days} days", { days: feed.windowDays })}</p> : listed.map(item => {
            if ("fee" in item) return feeRow(item.fee);
            const { event } = item;
            const causeFee = "causeId" in event && typeof event.causeId === "string";
            // The tip router's 1% of a tip: no tipper and no transaction (an Anonymous tip stays untraceable from here).
            const tipFee = "tipFee" in event && event.tipFee === true;
            // #209 → PR-10: "Cause #N" under the USDC rollout (users never see "v3"); "Cause v2 #N" while it is off.
            // A direct contributor the username registry names shows as @username with their photo (lib/vault-contributors.ts).
            const contributor = !causeFee && "contributor" in event ? event.contributor : undefined;
            // Its cause's title, as the cause page shows it; the number stays only when the title could not be read.
            const route = causeFee ? `${"causeKey" in event && event.causeKey === "v4" ? "v4" : causeKey}-${event.causeId}` : null;
            const title = route && "causeTitle" in event && typeof event.causeTitle === "string" ? seedCauseTitle({ routeId: route }, event.causeTitle, locale) : null;
            const donor = title ? title : causeFee ? (plainCauseLabel ? t("Cause #{id}", { id: event.causeId as string }) : `Cause v2 #${event.causeId}`)
              : tipFee ? copy("A tip") : contributor ? `@${contributor.handle}` : shortAddress(event.counterparty) ?? t("Ledger {n}", { n: event.ledger });
            // Board H4: the row's day and time, and which gifts are a cause's 1% fee.
            const detail = causeFee ? t("1% cause fee · {time}", { time: whenOf(event) }) : tipFee ? copy("1% of a tip · {time}").replace("{time}", () => whenOf(event)) : whenOf(event);
            const amount = (dollarsOnly && event.amount ? vaultDollarRow(valued.figure(event.id), "in", copy("Value unavailable"))
              : vaultRowAmount(event.amount, "in", asset)) ?? `${event.hash.slice(0, 9)}…`;
            // A USDC row is already exact dollars: no market estimate under it. A dollars-only row is its value at
            // its time, never today's estimate.
            const estimate = event.amount && !usdc && !dollarsOnly ? formatMarketValue(event.amount, prices, currency) : null;
            const face = <i className={styles.vaultContributorFace} aria-hidden="true">{contributor
              ? <AccountAvatar name={contributor.handle} photoUrl={contributor.photoUrl} size={36} alt="" />
              : causeFee || tipFee ? <RiHandHeartLine size={18} /> : <RiUser3Line size={18} />}</i>;
            const content = <>{face}<span><strong>{donor}</strong><small>{detail}</small></span><b title={dollarsOnly ? undefined : vaultExactAmount(event.amount, asset) ?? undefined}>{amount}{estimate ? <small className={vault.rowEstimate}>≈ {estimate}</small> : null}</b></>;
            const causeLink = route ? `/cause/${route}` : null;
            return causeLink
              ? <Link key={event.id} className={styles.vaultActivityRow} href={causeLink} aria-label={`${donor}. ${detail}. ${amount}.`}>{content}</Link>
              : event.link
                ? <a key={event.id} className={styles.vaultActivityRow} href={event.link} target="_blank" rel="noopener noreferrer" aria-label={t("Contribution from {donor}. {detail}. {amount}.", { donor, detail, amount })}>{content}</a>
                : <div key={event.id} className={styles.vaultActivityRow} aria-label={t("Contribution from {donor}. {detail}. {amount}.", { donor, detail, amount })}>{content}</div>;
          }))}
        </section>
        {feed?.ok && !feed.complete ? <p className={styles.activityWindow}>
          {t("Activity shows the last {days} days.", { days: feed.windowDays })}{" "}
          <a href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer">{copy("See the full record on Stellar Expert")}</a>
        </p> : null}
        <details className={styles.technicalDetails}>
          <summary>{copy("On-chain records and technical documentation")}</summary>
          <a className={styles.receiptLink} href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer">
            <div>
              <strong>{copy("Active v4 pair-payout contract")}</strong>
              <span>{pool.contractId.slice(0, 12)}…{pool.contractId.slice(-7)}</span>
            </div>
            {Ico.link({ size: 17, c: T.action })}
          </a>
          {pool.legacyContractId && <a className={styles.receiptLink}
            href={`https://stellar.expert/explorer/testnet/contract/${pool.legacyContractId}`} target="_blank" rel="noopener noreferrer">
            <div><strong>{copy("Original D3 balance, proposals and receipts")}</strong><span>{pool.legacyContractId.slice(0, 12)}…{pool.legacyContractId.slice(-7)}</span></div>
            {Ico.link({ size: 17, c: T.action })}
          </a>}
          <details className={styles.technicalDetails}>
            <summary>{copy("Technical documentation and implementation")}</summary>
            <ul>
              <li><a href={REPORT} target="_blank" rel="noopener noreferrer">{copy("D3 report, controls and acceptance evidence")}</a></li>
              <li><a href="https://github.com/Ariqhermawan/salapi/pull/10" target="_blank" rel="noopener noreferrer">{copy("Implementation review · PR #10")}</a></li>
              <li><Link href="/docs">{copy("All Salapi Testnet contracts")}</Link></li>
            </ul>
            <p className={styles.amountNote}>{copy("Pair payouts use the separate v4 contract. Cause donations use separate campaign escrow and proof rules. The original D3 contract remains on Testnet with its own balance and history.")}</p>
          </details>
          {publicProof}
        </details>
      </>}
    </div>
  );

  return (
    <section aria-label="Disaster Vault controls">
      <SubmissionStatusPanel guard={submission} onRefresh={async () => { await Promise.all([refresh(), onRefresh()]); }} findTransaction={findContribution} />
      <div className={styles.panel}>
          <section className={styles.rulesSection}>
            <h2>{copy("How this vault works")}</h2>
            <ol className={styles.vaultSteps}>
              <li>
                <strong>{copy("Pool contributions")}</strong>
                <p>{copy("Contributions gather in one shared Testnet fund, separate from personal wallets.")}</p>
              </li>
              <li>
                <strong>{copy("Review a payout")}</strong>
                <p>{copy("A configured signer requests a payment. Two of the three different signer wallets must approve it.")}</p>
              </li>
              <li>
                <strong>{copy("Wait, then pay")}</strong>
                <p>{t("After the second approval, wait {ledgers} ledgers. Execution must fit the {cap}% rolling 24h spending cap.", { ledgers: pool.config.timelock_ledgers, cap: pool.config.cap_bps / 100 })}</p>
              </li>
            </ol>
            <p className={styles.pauseNote}>{copy("Two approvals can pause or resume payouts. Contributions stay open.")}</p>
          </section>
          <div className={styles.detailCard}>
            <h3>{copy("Available for payouts")}</h3>
            <p>{copy("The allowance is recalculated at execution. Approving a request does not reserve it.")}</p>
            <dl className={styles.statList}>
              <dt>{copy("Vault balance")}</dt>
              <dd>{exact(state.balance)}</dd>
              <dt>{copy("Paid out in the last 24h")}</dt>
              <dd>{exact(state.spent_24h)}</dd>
              <dt>{t("{cap}% of the current balance", { cap: pool.config.cap_bps / 100 })}</dt>
              <dd>{exact(state.cap)}</dd>
              <dt>{copy("Remaining allowance now")}</dt>
              <dd>{exact(state.allowance)}</dd>
            </dl>
            <p>{copy("Contributions remain open while payouts are paused. The wait is measured in ledgers, not fixed seconds.")}</p>
          </div>
          <div className={styles.readOnlyNotice}>
            {member
              ? copy("Your wallet is a configured guardian. Review partner assignments and payout proposals below.")
              : copy("Public view. Everyone can review the pool; guardian actions are limited to the three configured wallets.")}
            {!viewer && <Link href="/signin?next=%2Fvault">{copy("Sign in for signer access")}</Link>}
          </div>
          <details className={styles.technicalDetails}>
            <summary>{copy("The three signer wallets and custody details")}</summary>
            <ol>
              {pool.config.signers.map((signer, i) => (
                <li key={signer}>
                  {t("Signer {n}", { n: i + 1 })}{signer === viewer ? ` · ${copy("your wallet")}` : ""}
                  <a href={`https://stellar.expert/explorer/testnet/account/${signer}`} target="_blank" rel="noopener noreferrer" style={{ display: "block" }}>{signer}</a>
                </li>
              ))}
            </ol>
            <p className={styles.amountNote}>{copy("Current wallets are custodial Testnet wallets. Three wallet approvals do not mean independent key custody or an external audit.")}</p>
          </details>
        </div>
        <section aria-label="Payout requests" className={styles.panel}>
          {member && <section className={styles.detailCard}>
            <h3>{copy("Guardian controls")}</h3>
            <p>{copy("Partner assignment and release proposals are created above. Control actions need two approvals and take effect without a payout timelock.")}</p>
            <Btn kind="secondary" size="sm" disabled={busy} onClick={() => setReview({
              method: "control", action: state.paused ? "Unpause" : "Pause",
              summary: copy(state.paused ? "Unpause payouts. Contributions remain available." : "Pause payouts. Contributions remain available."),
            })}>{copy(state.paused ? "Propose unpause" : "Propose pause")}</Btn>
          </section>}
          {!member && <div className={styles.readOnlyNotice}>{copy("You can inspect every request and its approvals here. Only configured signers can take action.")}</div>}
          {review && (
            <div className={styles.reviewCard}>
              <h3>{copy(review.method === "control" ? "Confirm control" : review.method === "approve" ? "Confirm approve" : "Confirm execute")}</h3>
              <p>{review.summary}</p>
              <Guarded className={styles.actionPair} step={review.summary}>
                <Btn size="sm" disabled={busy || !member} loading={busy} onClick={confirm}>
                  {copy(review.method === "control" ? "Confirm control" : review.method === "approve" ? "Confirm approve" : "Confirm execute")}
                </Btn>
                <Btn kind="ghost" size="sm" disabled={busy} onClick={() => setReview(null)}>{copy("Cancel")}</Btn>
              </Guarded>
            </div>
          )}
          {error && <div role="alert" className={styles.errorText}>{error}</div>}
          {receipt && (
            <p role="status" className={styles.readOnlyNotice}>
              {copy("Transaction confirmed.")}{" "}
              <a href={receipt} target="_blank" rel="noopener noreferrer">{copy("View the receipt on Stellar Expert")}</a>
            </p>
          )}
          <section className={styles.detailCard}>
            <div className={styles.sectionHeading}>
              <h3>{copy("On-chain requests")}</h3>
              <button type="button" className={styles.textButton} disabled={busy} onClick={() => void Promise.all([refresh(), onRefresh()])}>
                {copy("Refresh")} {Ico.refresh({ size: 13, c: T.action })}
              </button>
            </div>
            {!list ? (
              <p role="status">{copy("Loading requests…")}</p>
            ) : !list.ok ? (
              <div role="alert" className={styles.errorText}>{copy("The payout requests could not be loaded. Refresh before you approve or pay anything.")}</div>
            ) : list.proposals.length === 0 ? (
              <p>{copy("No requests yet. Approved payouts will appear here with their review status.")}</p>
            ) : (
              list.proposals.map((proposal) => {
                const remaining = proposal.readyLedger === null ? null : Math.max(0, proposal.readyLedger - state.ledger);
                const stale = proposal.kind !== "Release" && proposal.epoch !== state.epoch;
                const canExecute =
                  !proposal.executed &&
                  !stale &&
                  proposal.approvals.length >= 2 &&
                  remaining === 0 &&
                  (proposal.kind !== "Release" ||
                    (!state.paused &&
                      BigInt(proposal.amount!) <= BigInt(state.allowance)));
                const status = proposal.executed
                  ? copy("Executed")
                  : stale
                    ? copy("Stale control request")
                    : remaining === null
                      ? copy("Awaiting two approvals")
                      : remaining > 0
                        ? t("Wait {n} ledgers", { n: remaining })
                        : proposal.kind === "Release" && state.paused
                          ? copy("Blocked: payouts paused")
                          : proposal.kind === "Release" && BigInt(proposal.amount!) > BigInt(state.allowance)
                            ? copy("Blocked: exceeds allowance")
                            : copy("Ready to execute");
                const summary = proposal.kind === "Release" && dollarsOnly
                  ? t("Proposal #{id}: release 20% of the pool as it stood when proposed ({amount}) for {reference} to {first} and {second}.", { id: proposal.id, amount: now(proposal.amount!), reference: proposal.releaseId ?? "", first: proposal.first ?? "", second: proposal.second ?? "" })
                  : proposal.kind === "Release" && usdc
                  ? t("Proposal #{id}: release {amount} for {reference} to {first} and {second}.", { id: proposal.id, amount: formatUsdcExact(proposal.amount!), reference: proposal.releaseId ?? "", first: proposal.first ?? "", second: proposal.second ?? "" })
                  : proposal.kind === "Release"
                  ? t("Proposal #{id}: release {amount} Testnet XLM for {reference} to {first} and {second}.", { id: proposal.id, amount: formatStroops(proposal.amount!), reference: proposal.releaseId ?? "", first: proposal.first ?? "", second: proposal.second ?? "" })
                  : proposal.kind === "AssignPartners"
                    ? t("Proposal #{id}: assign {first} and {second} to {reference}.", { id: proposal.id, first: proposal.first ?? "", second: proposal.second ?? "", reference: proposal.releaseId ?? "" })
                    : t("Proposal #{id}: {kind}.", { id: proposal.id, kind: proposal.kind });
                return (
                  <article key={proposal.id} className={styles.proposal}>
                    <div className={styles.proposalHeader}>
                      <h4>#{proposal.id} · {proposal.kind === "Release" ? copy("Pair payout") : proposal.kind === "AssignPartners" ? copy("Assign partners") : proposal.kind}</h4>
                      <span className={styles.proposalStatus}>{status}</span>
                    </div>
                    {proposal.kind === "Release" && proposal.first && proposal.second && proposal.firstAmount && proposal.secondAmount && (
                      dollarsOnly ? <div>
                        {/* The contract fixed it at 20% of the pool when proposed, split equally; today's estimate while it is
                            still to pay. An executed one is in Activity with its dollars at its time. */}
                        <p>{copy("20% of the pool when proposed")}{proposal.executed ? "" : ` · ${now(proposal.amount!)}`} · {proposal.releaseId}</p>
                        <p>{proposal.executed ? copy("Half") : now(proposal.firstAmount)} → <Link href={`/ngo/${proposal.first}`} style={{ color: T.action, overflowWrap: "anywhere" }}>{shortAddress(proposal.first)}</Link></p>
                        <p>{proposal.executed ? copy("Half") : now(proposal.secondAmount)} → <Link href={`/ngo/${proposal.second}`} style={{ color: T.action, overflowWrap: "anywhere" }}>{shortAddress(proposal.second)}</Link></p>
                      </div> : <div>
                        <p>{usdc ? `${formatUsdcExact(proposal.amount!)} · ${proposal.releaseId}` : <>{formatStroops(proposal.amount!)} Testnet XLM · {proposal.releaseId}</>}</p>
                        <p>{exact(proposal.firstAmount)} → <Link href={`/ngo/${proposal.first}`} style={{ color: T.action, overflowWrap: "anywhere" }}>{shortAddress(proposal.first)}</Link></p>
                        <p>{exact(proposal.secondAmount)} → <Link href={`/ngo/${proposal.second}`} style={{ color: T.action, overflowWrap: "anywhere" }}>{shortAddress(proposal.second)}</Link></p>
                      </div>
                    )}
                    {proposal.kind === "AssignPartners" && proposal.first && proposal.second && <div>
                      <p>{proposal.releaseId}</p>
                      <p>{copy("Partner wallets")}: <Link href={`/ngo/${proposal.first}`}>{shortAddress(proposal.first)}</Link> · <Link href={`/ngo/${proposal.second}`}>{shortAddress(proposal.second)}</Link></p>
                    </div>}
                    <div className={styles.approvalTrack} aria-label={t("{n} of 3 wallet approvals", { n: proposal.approvals.length })}>
                      {pool.config.signers.map((signer, i) => (
                        <span key={signer} className={styles.approvalChip} data-approved={proposal.approvals.includes(signer)}>
                          {proposal.approvals.includes(signer) ? "✓" : "○"} {t("Signer {n}", { n: i + 1 })}
                        </span>
                      ))}
                    </div>
                    <p>{t("{n}/3 approvals", { n: proposal.approvals.length })} · {status}</p>
                    {member && !proposal.executed && !stale && (
                      <div className={styles.actionPair}>
                        <Btn size="sm" kind="secondary" disabled={busy || proposal.approvals.includes(viewer!)}
                          onClick={() => setReview({ method: "approve", id: proposal.id, summary })}>
                          {t("Approve #{id}", { id: proposal.id })}
                        </Btn>
                        <Btn size="sm" disabled={busy || !canExecute} onClick={() => setReview({ method: "execute", id: proposal.id, summary })}>
                          {t("Execute #{id}", { id: proposal.id })}
                        </Btn>
                      </div>
                    )}
                  </article>
                );
              })
            )}
            <div className={styles.actionPair}>
              {before !== "0" && <Btn kind="ghost" size="sm" disabled={busy} onClick={() => setBefore("0")}>{copy("Newest requests")}</Btn>}
              {list?.ok && list.proposals.length > 0 && BigInt(list.proposals.at(-1)!.id) > 1n && (
                <Btn kind="ghost" size="sm" disabled={busy} onClick={() => setBefore(list.proposals.at(-1)!.id)}>{copy("Earlier requests")}</Btn>
              )}
            </div>
          </section>
        </section>
    </section>
  );
}
