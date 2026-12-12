"use client";

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowRightSLine, RiBankLine, RiHandHeartLine, RiInformationFill, RiUser3Line } from "@remixicon/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { sumStroops, vaultDollarRow, vaultExactAmount, vaultRowAmount } from "@/lib/vault-activity-amounts";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue } from "@/lib/market-prices";
import { splitStroopsEqually } from "@/lib/split-stroops";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { vaultTabFromParams } from "@/lib/vault-flow";
import { Btn, Ico, T } from "@/components/ui/kit";
import { VaultSheet, vaultPartStyles as parts } from "@/components/VaultParts";
import styles from "./screens/VaultsRevamp.module.css";
import vault from "./screens/VaultScreen.module.css";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { VAULT_FACTS, type VaultKey } from "@/lib/vault-key";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { isVaultUsdcLineRefusal, VAULT_USDC_PAYOUT_FAILED, vaultUsdcLineText } from "@/lib/vault-usdc";
import { SkeletonRows } from "@/components/ui/LoadingSkeleton";
import MoneyFlow from "@/components/ui/MoneyFlow";
import AccountAvatar from "@/components/AccountAvatar";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useXlmValuesAtTime, type XlmMovement } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable, xlmNowFigure } from "@/lib/xlm-dollars";

type Pool = Awaited<ReturnType<typeof disasterV4State>>;
type Proposals = Awaited<ReturnType<typeof disasterV4Proposals>>;
type EventFeed = Awaited<ReturnType<typeof disasterV4Events>>;
/** The last public feed this tab read per vault (the same for every visitor; memory only): a return to the vault shows it
 *  at once instead of skeleton rows, and the read that follows replaces it. */
const keptFeeds = new Map<string, EventFeed>();
type Review =
  | { method: "control"; action: "Pause" | "Unpause"; summary: string }
  | { method: "approve" | "execute"; id: string; summary: string };
type Tab = "vault" | "activity";
type ActivityFilter = "all" | "in" | "out";
const REPORT =
  "https://github.com/Ariqhermawan/salapi/blob/98a4a701b3fbd6d71a55c346c06d76c0001bc37e/docs/instawards/week-3-d3.md";
const VAULT_NOTES = [45, 50, 42, 52, 47, 40, 49, 44, 53, 46, 41, 51, 43, 48, 52, 45];

/** The vault's public event feed (app/api/public/disaster-vault/events), the same answer the Server Action gave. */
async function readVaultEvents(vaultKey: VaultKey): Promise<EventFeed> {
  const response = await fetch(`/api/public/disaster-vault/events?vault=${encodeURIComponent(vaultKey)}`, {
    method: "GET", credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    headers: { Accept: "application/json" },
  });
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("ok" in result)) throw new Error("Recent transactions are temporarily unavailable.");
  return result as EventFeed;
}

function shortAddress(address: string | null) {
  return address ? `${address.slice(0, 8)}…${address.slice(-5)}` : null;
}

export default function DisasterControls({
  pool,
  vaultKey,
  onRefresh,
  publicProof,
  hideTabs = false,
  tab: shownTab,
  onContribute,
  plainCauseLabel = false,
}: {
  pool: Pool | null;
  /** The vault every read and guardian action below names [C3]. */
  vaultKey: VaultKey;
  onRefresh: () => Promise<void>;
  publicProof?: ReactNode;
  hideTabs?: boolean;
  /** The tab this instance renders; defaults to the address's tab. */
  tab?: Tab;
  onContribute?: () => void;
  /** Under the USDC rollout a cause fee row reads "Cause #N"; while it is off, "Cause v2 #N" as before (#209 → PR-10). */
  plainCauseLabel?: boolean;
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
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: Tab = shownTab ?? vaultTabFromParams(searchParams);
  const requestedFilter = searchParams.get("filter");
  const activityFilter: ActivityFilter = requestedFilter === "in" || requestedFilter === "contributions"
    ? "in"
    : requestedFilter === "out" || requestedFilter === "payouts"
      ? "out"
      : "all";
  const [list, setList] = useState<Proposals | null>(null);
  const [feed, setFeed] = useState<EventFeed | null>(() => keptFeeds.get(vaultKey) ?? null);
  const [before, setBefore] = useState("0");
  const [review, setReview] = useState<Review | null>(null);
  const [submittingBusy, setBusy] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const busy = submittingBusy || submission.locked;
  // Each earlier XLM row's dollars at its time, read only for a dollars-only viewer (nothing is read otherwise).
  const valued = useXlmValuesAtTime(dollarsOnly && feed?.ok ? feed.events.flatMap((event): XlmMovement[] => {
    const recipients = "recipients" in event && Array.isArray(event.recipients) ? event.recipients as { wallet: string; amount: string }[] : [];
    return [...(event.amount ? [{ key: event.id, stroops: event.amount, at: event.time }] : []),
      ...recipients.map((partner, index) => ({ key: `${event.id}:${index}`, stroops: partner.amount, at: event.time }))];
  }) : [], dollarsOnly);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const contractId = pool?.ok ? pool.contractId : null;
  function setView(nextTab: Tab, nextFilter: ActivityFilter = "all") {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tab");
    params.delete("filter");
    params.set("tab", nextTab);
    if (nextTab === "activity" && nextFilter !== "all") params.set("filter", nextFilter);
    const query = params.toString();
    router.replace(`${pathname}${query ? `?${query}` : ""}`, { scroll: false });
  }
  // Proposals wait for the pool (guardian controls need it); the Activity feed does not, so on Activity the pool's
  // arrival never restarts this read.
  const proposalsGate = tab === "vault" ? contractId : "activity";
  const refresh = useCallback(async () => {
    if (!proposalsGate) return;
    try {
      // Read only what this tab shows: proposals on the guardian Vault tab, the feed on Activity. The feed is a GET
      // (perf round 3), so it starts at once beside the pool's Server Action instead of queueing behind it.
      const results = await Promise.allSettled([
        tab === "vault" ? disasterV4Proposals(before, vaultKey) : Promise.resolve(null),
        tab === "activity" ? readVaultEvents(vaultKey) : Promise.resolve(null),
      ]);
      if (tab === "vault") setList(
        results[0].status === "fulfilled" && results[0].value
          ? results[0].value
          : { ok: false, error: "Connection lost. Refresh before taking any signer action." },
      );
      if (tab === "activity") {
        const next = results[1].status === "fulfilled" && results[1].value ? results[1].value : null;
        if (next?.ok) keptFeeds.set(vaultKey, next);
        // A failed refresh keeps a feed already shown (still real); with none it says so.
        setFeed(current => next ?? (current?.ok ? current : { ok: false, error: "Recent transactions are temporarily unavailable." }));
      }
    } catch {
      setList({ ok: false, error: "Connection lost. Refresh before taking any signer action." });
    }
  }, [proposalsGate, before, tab, vaultKey]);
  useEffect(() => {
    const initialLoad = setTimeout(() => void refresh(), 0);
    const interval = setInterval(() => {
      if (document.hidden) return;
      void refresh();
      void onRefresh();
    }, 30_000);
    return () => {
      clearTimeout(initialLoad);
      clearInterval(interval);
    };
  }, [refresh, onRefresh]);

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

  const activityHeader = <>
    <div className={styles.vaultActivityHeading}><h2 id="vault-activity-heading">{copy("Activity")}</h2></div>
    <div className={vault.segmented} role="tablist" aria-label="Filter activity">
      {([["all", copy("All")], ["in", copy("Contributions")], ["out", copy("Test payouts")]] as const).map(([value, label]) => (
        <button key={value} type="button" role="tab" aria-selected={activityFilter === value} onClick={() => setView("activity", value)}>{label}</button>
      ))}
    </div>
  </>;
  const payoutsHeader = (total?: string) => <header>
    <span className={styles.vaultPayoutsMark} aria-hidden="true"><RiBankLine size={18} /></span>
    {/* ponytail: every payout reads as a test payout while no verified aid group exists (plan-v42 Disaster Vault: QA
        wallets are never shown as NGOs, owner decision 12 Dec 2026). Label by a verified registry once one lands. */}
    <span className={styles.vaultPayoutsTitle}><strong>{copy("Test payouts")}</strong><small>{copy("Sent to test wallets. No aid group has been paid yet.")}</small></span>
    {total ? <b>{total}</b> : null}
  </header>;
  const contributionsHeader = <div className={styles.vaultContributionHeading}><h3>{copy("Contributions")}</h3><span>{usdc ? copy("Direct deposits and cause fees") : copy("Direct deposits and Cause v2 fees")}</span></div>;

  if ((!pool || !pool.ok) && tab === "activity") {
    // Loading is not a failure: a first read shows a placeholder, and only a
    // completed read that failed says the pool is unavailable.
    const loading = !pool;
    return (
      <section aria-label="Disaster Vault controls">
        <SubmissionStatusPanel guard={submission} onRefresh={onRefresh} />
        <div role="tabpanel" id="disaster-panel-activity" aria-labelledby="disaster-tab-activity" className={`${styles.panel} ${styles.activityPanel}`}>
          <section className={`${styles.vaultBank} sl-enter-rise`} aria-label="Shared pool balance" aria-busy={loading || undefined}>
            {/* The empty piggy means a verified zero balance (source Vault44), so a pool not read yet, or not
                readable, never draws it: the same space waits, plain. */}
            <div className={styles.vaultScene} aria-hidden="true"><span className={`${styles.vaultScenePending} sl-skel`} /></div>
            <div className={styles.vaultSummary}>
              <p className={vault.poolCaption}>{copy("Shared pool balance")}</p>
              {loading ? <>
                <span className={vault.loadingLine} aria-hidden="true" />
                <p className={styles.vaultNativeValue} role="status"><span className="sr-only">{copy("Reading the configured v4 Testnet pool…")}</span><span className="sl-skel" style={{ display: "inline-block", width: 120, height: 12, borderRadius: 6, verticalAlign: "middle" }} aria-hidden="true" /></p>
                <p className={styles.activityContributionMeta} aria-hidden="true">{"\u00a0"}</p>
              </> : <>
                <p className={styles.vaultMarketValue}>—</p>
                <p className={styles.vaultNativeValue}>{copy("Testnet balance unavailable")}</p>
                <p className={styles.activityContributionMeta}>{copy("Waiting for verified pool activity")}</p>
              </>}
              <button type="button" className={`${parts.button} ${parts.primary}`} style={{ marginTop: 16 }} disabled={!pool?.ok || !onContribute} onClick={onContribute}>{copy("Contribute")}</button>
            </div>
          </section>
          {activityHeader}
          {(activityFilter === "all" || activityFilter === "out") && (
            <section className={styles.vaultPayouts} aria-label={copy("Test payouts")}>
              {payoutsHeader()}
              {loading ? <SkeletonRows label={copy("Loading activity…")} rows={1} /> : <p className={styles.activityEmpty}>{copy("Payout history is unavailable until the Testnet pool is verified.")}</p>}
            </section>
          )}
          {(activityFilter === "all" || activityFilter === "in") && (
            <>
              {contributionsHeader}
              <section className={styles.vaultContributions} aria-label={copy("Contributions")}>
                {loading ? <SkeletonRows label={copy("Loading activity…")} rows={3} /> : <p className={styles.activityEmpty}>{copy("Contribution history is unavailable until the Testnet pool is verified.")}</p>}
              </section>
            </>
          )}
          {!loading ? <details className={styles.technicalDetails}>
            <summary>{copy("On-chain records and technical documentation")}</summary>
            <p role="status" className={styles.activityFeedback}>{pool.error}</p>
            <Link className={styles.receiptLink} href="/docs">{copy("Read the public technical documentation")} {Ico.link({ size: 17, c: T.action })}</Link>
            {publicProof}
          </details> : null}
        </div>
      </section>
    );
  }

  if (!pool || !pool.ok)
    return (
      <section aria-label="Disaster Vault controls" className={styles.detailCard} style={{ marginTop: 20 }}>
        <SubmissionStatusPanel guard={submission} onRefresh={onRefresh} />
        <h3>{copy("Checking the public pool")}</h3>
        <p role="status">{pool ? pool.error : copy("Reading the configured Testnet contract…")}</p>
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
  const shares = splitStroopsEqually(state.cap) ?? [0n, 0n] as const;
  const releaseEstimate = usdc ? null : formatMarketValue(state.cap, prices, currency);
  const shareEstimate = usdc ? null : formatMarketValue(shares[0].toString(), prices, currency);
  const even = shares[0] === shares[1];
  const today = state.cap === "0" ? "" : dollarsOnly
    // The halves differ by a stroop at most, so one "≈" figure each.
    ? ` ${t("Today that is {total}, or {each} for each partner.", { total: now(state.cap), each: now(shares[0]) })}`
    : usdc ? (even
    ? ` ${t("Today that is {total}, or {each} for each partner.", { total: formatUsdcList(state.cap), each: formatUsdcList(shares[0]) })}`
    : ` ${t("Today that is {total}: {first} for one partner and {second} for the other.", { total: formatUsdcList(state.cap), first: formatUsdcList(shares[0]), second: formatUsdcList(shares[1]) })}`)
    : even
    ? ` ${t("Today that is {total}, or {each} for each partner.", { total: releaseEstimate ? `≈ ${releaseEstimate}` : `${formatXlmDisplay(state.cap)} XLM`, each: shareEstimate ? `≈ ${shareEstimate}` : `${formatXlmDisplay(shares[0])} XLM` })}`
    : ` ${t("Today that is {total}: {first} for one partner and {second} for the other.", { total: releaseEstimate ? `≈ ${releaseEstimate}` : `${formatXlmDisplay(state.cap)} XLM`, first: `${formatXlmDisplay(shares[0])} XLM`, second: `${formatXlmDisplay(shares[1])} XLM` })}`;
  // Source payout rows carry their date ("12 Oct 2026"); contribution rows do not.
  const dayOf = (event: { time?: string | null; ledger: number }) => event.time
    ? new Date(event.time).toLocaleDateString(({ en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const)[locale], { day: "numeric", month: "short", year: "numeric" })
    : t("Ledger {n}", { n: event.ledger });
  const tabs: { id: Tab; label: string }[] = [
    { id: "vault", label: "Vault" },
    { id: "activity", label: "Activity" },
  ];

  return (
    <section aria-label="Disaster Vault controls">
      <SubmissionStatusPanel guard={submission} onRefresh={async () => { await Promise.all([refresh(), onRefresh()]); }} />
      {!hideTabs && <div
        role="tablist"
        aria-label="Disaster Vault details"
        className={vault.segmented}
        onKeyDown={(event) => {
          const i = tabs.findIndex((item) => item.id === tab);
          const next =
            event.key === "ArrowRight" ? (i + 1) % tabs.length
              : event.key === "ArrowLeft" ? (i + tabs.length - 1) % tabs.length
                : event.key === "Home" ? 0
                  : event.key === "End" ? tabs.length - 1 : null;
          if (next !== null) {
            event.preventDefault();
            setView(tabs[next].id);
            document.getElementById(`disaster-tab-${tabs[next].id}`)?.focus();
          }
        }}
      >
        {tabs.map((item) => (
          <button key={item.id} id={`disaster-tab-${item.id}`} type="button" role="tab" aria-selected={tab === item.id}
            aria-controls={`disaster-panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1} onClick={() => setView(item.id)}>
            {copy(item.label)}
          </button>
        ))}
      </div>}
      {tab === "vault" && (
        <div role="tabpanel" id="disaster-panel-vault" aria-labelledby="disaster-tab-vault" className={styles.panel}>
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
      )}

      {tab === "vault" && (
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
              <div className={styles.actionPair}>
                <Btn size="sm" disabled={busy || !member} loading={busy} onClick={confirm}>
                  {copy(review.method === "control" ? "Confirm control" : review.method === "approve" ? "Confirm approve" : "Confirm execute")}
                </Btn>
                <Btn kind="ghost" size="sm" disabled={busy} onClick={() => setReview(null)}>{copy("Cancel")}</Btn>
              </div>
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
              <div role="alert" className={styles.errorText}>{list.error}</div>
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
      )}

      {tab === "activity" && (
        <div role="tabpanel" id="disaster-panel-activity" aria-labelledby="disaster-tab-activity" className={`${styles.panel} ${styles.activityPanel}`}>
          <section className={`${styles.vaultBank} sl-enter-rise`} aria-label="Shared pool balance">
            <div className={styles.vaultScene} aria-hidden="true">
              <svg width="0" height="0" className={styles.vaultOptics} aria-hidden="true">
                <filter id="disaster-vault-rim" colorInterpolationFilters="sRGB">
                  <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -3 0 3 0 0" result="cool" />
                  <feFlood style={{ floodColor: "var(--sl-primary, #3155dc)" }} />
                  <feComposite in2="cool" operator="in" />
                  <feComposite in2="SourceGraphic" operator="atop" />
                </filter>
              </svg>
              {funded && (
                <div className={styles.vaultNotes}>
                  {VAULT_NOTES.map((left, index) => (
                    <span key={index} className={styles.vaultBanknote} style={{
                      left: `${left}%`,
                      "--delay": `${-index * 210}ms`,
                      "--drift": `${(left - 46) * 13}%`,
                      "--tilt": `${(index % 5 - 2) * 8}deg`,
                    } as CSSProperties} />
                  ))}
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.vaultArt} src={vaultPoster} alt="" width={720} height={480} />
              {!funded && <><div className={styles.vaultGlassShimmer} /><div className={styles.vaultTwinkles}><i /><i /><i /></div></>}
              {funded && <><div className={styles.vaultCashHighlights} style={{ backgroundImage: `url("${vaultPoster}")` }} /><div className={styles.vaultTwinkles}><i /><i /><i /></div></>}
            </div>
            <div className={styles.vaultSummary}>
              <div className={vault.poolCaption}>
                {copy("Shared pool balance")}
                <button type="button" className={vault.info} aria-label={copy("How the vault pays out")} aria-haspopup="dialog" onClick={() => setInfoOpen(true)}>
                  <RiInformationFill size={16} aria-hidden="true" />
                </button>
              </div>
              <p className={marketEstimate || usdc ? styles.vaultMarketValue : `${styles.vaultMarketValue} ${styles.vaultMarketUnavailable}`} aria-live="polite">
                {/* A re-read that moves the pool rolls the figure (MoneyFlow, source Vault44 `<Money id="vault">`); the first value,
                    kept or read, is drawn still, and so is a currency switch (key). */}
                {usdc ? <MoneyFlow value={formatUsdcList(state.balance)} /> : marketEstimate ? <>≈ <MoneyFlow key={currency} value={marketEstimate} /></> : copy("Market estimate unavailable")}
              </p>
              {/* Pool summary, so the source's rounded XLM applies. The guardian
                  controls, proposals and activity rows below stay exact. The USDC pool is exact dollars above. */}
              {usdc ? <p className={styles.vaultNativeValue}>{copy("Testnet USDC")}</p>
                : dollarsOnly ? <p className={styles.vaultNativeValue}>{copy("Earlier Testnet vault")}</p>
                : <p className={styles.vaultNativeValue}>{funded ? "≈ " : ""}{formatXlmDisplay(state.balance)} XLM</p>}
              <p className={styles.activityContributionMeta}>
                {!feed ? copy("Checking contributions…")
                  : !feed.ok ? copy("Contribution history unavailable")
                    : feed.complete
                      ? feed.counts.contributions === 0 ? copy("Nothing has come in yet")
                        : t(feed.counts.contributions === 1 ? "From {n} contribution" : "From {n} contributions", { n: feed.counts.contributions })
                      // The RPC keeps a few days of events; never call an older balance "nothing".
                      : feed.counts.contributions === 0 ? t("No contributions in the last {days} days", { days: feed.windowDays })
                        : t(feed.counts.contributions === 1 ? "{n} contribution in the last {days} days" : "{n} contributions in the last {days} days", { n: feed.counts.contributions, days: feed.windowDays })}
              </p>
              {!funded && <div className={styles.vaultEmptyState}>
                <strong>{copy("Unfortunately, the vault is empty right now.")}</strong>
                <p>{copy("Nothing can be released from it today. If people need help now, start an urgent cause and donors can give to it directly.")}</p>
              </div>}
              <div className={vault.poolStack}>
                {!funded && <Link className={`${parts.button} ${parts.primary}`} href="/create?category=Disaster%20relief">{copy("Create an urgent cause")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link>}
                <button type="button" className={`${parts.button} ${funded ? parts.primary : parts.secondary}`} disabled={!onContribute} onClick={onContribute}>{copy("Contribute")}</button>
              </div>
            </div>
          </section>
          {activityHeader}
          {!feed ? <SkeletonRows label={copy("Loading activity…")} rows={3} testId="vault-activity-loading" /> : !feed.ok ? (
            <p role="alert" className={styles.activityFeedback}>{copy(feed.error)}</p>
          ) : (
            <>
              {(activityFilter === "all" || activityFilter === "out") && (
                <section className={styles.vaultPayouts} aria-label={copy("Test payouts")}>
                  {payoutsHeader(payoutEvents.length && !dollarsOnly ? (usdc ? formatUsdcList(sumStroops(payoutEvents.map(event => event.amount)))
                    : `${formatXlmDisplay(sumStroops(payoutEvents.map(event => event.amount)))} XLM`) : undefined)}
                  {payoutEvents.length === 0 ? <p className={styles.activityEmpty}>{feed.complete ? copy("No payouts yet") : t("No payouts in the last {days} days", { days: feed.windowDays })}</p> : payoutEvents.map(event => {
                    const recipients = "recipients" in event && event.recipients?.length ? event.recipients
                      : event.counterparty ? [{ wallet: event.counterparty, amount: event.amount ?? "0" }] : [];
                    // A list row reads like money (two decimals); the exact amount is on Stellar Expert.
                    const amount = (dollarsOnly && event.amount ? vaultDollarRow(valued.figure(event.id), "out", copy("Value unavailable"))
                      : vaultRowAmount(event.amount, "out", asset)) ?? `${event.hash.slice(0, 9)}…`;
                    // Source .vault-payout: the label and its line on the left, the amount over its date on the right.
                    return <div key={event.id} className={vault.payoutRow} aria-label={t("Test payout. Two test wallets, not aid groups. {amount}.", { amount })}>
                      <div className={vault.payoutHead}>
                        <span><strong>{copy("Test payout")}</strong><small>{copy("Two test wallets, not aid groups")}</small></span>
                        <span className={vault.payoutAmount}><b title={dollarsOnly ? undefined : vaultExactAmount(event.amount, asset) ?? undefined}>{amount}</b><small>{dayOf(event)}</small></span>
                      </div>
                      {recipients.map((partner, index) => <Link key={partner.wallet} className={vault.payoutPartner} href={`/ngo/${partner.wallet}`}
                        aria-label={usdc || dollarsOnly ? t("Test wallet {n} · {wallet} · {amount}", { n: index + 1, wallet: shortAddress(partner.wallet) ?? "", amount: dollarsOnly ? dollarsOrUnavailable(valued.figure(`${event.id}:${index}`), locale) : formatUsdcList(partner.amount) })
                          : t("Test wallet {n} · {wallet} · {amount} XLM", { n: index + 1, wallet: shortAddress(partner.wallet) ?? "", amount: formatXlmDisplay(partner.amount) })}>
                        <em>{copy("Test wallet")}</em><span>{t("To {wallet}", { wallet: shortAddress(partner.wallet) ?? "" })} · {usdc ? formatUsdcList(partner.amount) : dollarsOnly ? dollarsOrUnavailable(valued.figure(`${event.id}:${index}`), locale) : `${formatXlmDisplay(partner.amount)} XLM`}</span>
                        <RiArrowRightSLine size={16} className={vault.chev} aria-hidden="true" />
                      </Link>)}
                    </div>;
                  })}
                </section>
              )}
              {(activityFilter === "all" || activityFilter === "in") && (
                <>
                  {contributionsHeader}
                  <section className={styles.vaultContributions} aria-label={copy("Contributions")}>
                    {contributionEvents.length === 0 ? <p className={styles.activityEmpty}>{feed.complete ? copy("No contributions yet") : t("No contributions in the last {days} days", { days: feed.windowDays })}</p> : contributionEvents.map(event => {
                      const causeFee = "causeId" in event && typeof event.causeId === "string";
                      // #209 → PR-10: "Cause #N" under the USDC rollout (users never see "v3"); "Cause v2 #N" while it is off.
                      // A direct contributor the username registry names shows as @username with their photo (lib/vault-contributors.ts).
                      const contributor = !causeFee && "contributor" in event ? event.contributor : undefined;
                      const donor = causeFee ? (plainCauseLabel ? t("Cause #{id}", { id: event.causeId as string }) : `Cause v2 #${event.causeId}`)
                        : contributor ? `@${contributor.handle}` : shortAddress(event.counterparty) ?? t("Ledger {n}", { n: event.ledger });
                      const detail = causeFee
                        ? t("1% fee · Stage {n} released to the Vault", { n: (event.stageIndex ?? 0) + 1 })
                        : copy("Given straight to the vault");
                      const amount = (dollarsOnly && event.amount ? vaultDollarRow(valued.figure(event.id), "in", copy("Value unavailable"))
                        : vaultRowAmount(event.amount, "in", asset)) ?? `${event.hash.slice(0, 9)}…`;
                      // A USDC row is already exact dollars: no market estimate under it. A dollars-only row is its value at
                      // its time, never today's estimate.
                      const estimate = event.amount && !usdc && !dollarsOnly ? formatMarketValue(event.amount, prices, currency) : null;
                      const face = <i className={styles.vaultContributorFace} aria-hidden="true">{contributor
                        ? <AccountAvatar name={contributor.handle} photoUrl={contributor.photoUrl} size={40} alt="" />
                        : causeFee ? <RiHandHeartLine size={18} /> : <RiUser3Line size={18} />}</i>;
                      const content = <>{face}<span><strong>{donor}</strong><small>{detail}</small></span><b title={dollarsOnly ? undefined : vaultExactAmount(event.amount, asset) ?? undefined}>{amount}{estimate ? <small className={vault.rowEstimate}>≈ {estimate}</small> : null}</b></>;
                      const causeLink = causeFee ? `/cause/${causeKey}-${event.causeId}` : null;
                      return causeLink
                        ? <Link key={event.id} className={styles.vaultActivityRow} href={causeLink} aria-label={`${donor}. ${detail}. ${amount}.`}>{content}</Link>
                        : event.link
                          ? <a key={event.id} className={styles.vaultActivityRow} href={event.link} target="_blank" rel="noopener noreferrer" aria-label={t("Contribution from {donor}. {detail}. {amount}.", { donor, detail, amount })}>{content}</a>
                          : <div key={event.id} className={styles.vaultActivityRow} aria-label={t("Contribution from {donor}. {detail}. {amount}.", { donor, detail, amount })}>{content}</div>;
                    })}
                  </section>
                </>
              )}
              {!feed.complete ? <p className={styles.activityWindow}>
                {t("Activity shows the last {days} days.", { days: feed.windowDays })}{" "}
                <a href={`https://stellar.expert/explorer/testnet/contract/${pool.contractId}`} target="_blank" rel="noopener noreferrer">{copy("See the full record on Stellar Expert")}</a>
              </p> : null}
            </>
          )}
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
          <VaultSheet open={infoOpen} onClose={() => setInfoOpen(false)} title={copy("How the vault pays out")}>
            <p className={parts.sheetText}>{copy("When a disaster strikes, 20% of the pool goes to two partners working on that disaster, half to each.")}{today} {copy("The rest stays in the vault for the next one.")}</p>
            <p className={parts.sheetText}>{copy("Once two assigned partner wallets accept, a guardian can create a release proposal. The contract snapshots 20% of the current pool balance, splits it equally between those wallets, and locks the destinations and amounts into one proposal. Two of the three configured guardians approve; execution waits 20 Stellar ledgers.")}</p>
            <p className={parts.sheetText}>{state.paused ? copy("Payouts are paused.") : copy("Payouts are active.")} {t("Two of three configured guardians approve. Payouts wait {ledgers} ledgers and stay within a {cap}% rolling 24-hour cap.", { ledgers: pool.config.timelock_ledgers, cap: pool.config.cap_bps / 100 })} {usdc
              ? <>{copy("Cause donations include a 1% Vault fee in the entered total; it stays refundable in Cause escrow until an approved stage is released.")} {copy("Amounts are Testnet USDC, shown in dollars (1 USDC = $1). Testnet USDC has no cash value.")}</>
              : <>{copy("Cause v2 donations include a 1% Vault fee in the entered total; it stays refundable in Cause escrow until an approved stage is released.")} {dollarsOnly
                ? copy("Amounts are dollar estimates: the pool at today's price, each past movement at its own time. Testnet tokens have no cash value.")
                : copy("Any displayed fiat value is a market estimate; Testnet XLM has no cash value.")}</>}</p>
            <div className={parts.sheetActions}><button type="button" className={`${parts.button} ${parts.primary}`} onClick={() => setInfoOpen(false)}>{copy("Got it")}</button></div>
          </VaultSheet>
        </div>
      )}
    </section>
  );
}
