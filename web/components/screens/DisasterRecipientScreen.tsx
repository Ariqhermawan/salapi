"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Flag } from "@phosphor-icons/react/dist/csr/Flag";
import { useGoBack } from "@/lib/ui/useGoBack";
import { disasterEvents } from "@/app/disaster-actions";
import { disasterV4Events } from "@/app/disaster-v4-actions";
import { ngoVaultPayouts } from "@/app/ngo-actions";
import { VAULT_FACTS, type VaultKey } from "@/lib/vault-key";
import { formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { CauseScreenHeader } from "./CauseOrganizerParts";
import { RiFlagLine, RiTimeLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue } from "@/lib/market-prices";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { VAULT_REPORT_SCOPE } from "@/lib/cause-reports";
import { CauseV1ReportSheet, submitCauseV1Report } from "./CauseV1DetailScreen";
import { formatStroops } from "@/lib/format-stroops";
import { DISASTER_NGO_CATEGORIES, findDisasterNgo } from "@/lib/disaster-ngos";
import { Ico, PoweredByStellar } from "@/components/ui/kit";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable, xlmNowFigure } from "@/lib/xlm-dollars";
import { failureSentence } from "@/lib/spend-check";
import styles from "./DisasterRecipientScreen.module.css";

/** `amount` is in the paying vault's own units: stroops for XLM, USDC units for the USDC vault. */
type Payout = { id: string; amount: string; link: string; time: string | null; reference?: string; asset: "XLM" | "USDC" };
type UsdcLine = { state: string; own: boolean } | null;
type Feed = { ok: true; payouts: Payout[]; complete: boolean; usdcLine: UsdcLine } | { ok: false; error: string; usdcLine?: UsdcLine };
type PairEvent = { id: string; link: string; time: string | null; recipients: { wallet: string; amount: string }[] };
const EXPLORER = "https://stellar.expert/explorer/testnet";

export default function DisasterRecipientScreen({ address, slug, vaultKey, contribute }: { address?: string; slug?: string;
  /** The v4 vault whose event feed adds links and dates to the payouts [C3]; a vault that paid this wallet too is read
   *  as well once its stored payouts show it. */
  vaultKey: VaultKey;
  /** Offer a contribution to the pool. Not while the Vault is hidden: it takes none then. */
  contribute: boolean }) {
  // Source Ngo: Back with no history returns to the vault's Activity, where the NGO payouts are listed.
  const back = useGoBack("/vault?tab=activity");
  const router = useRouter();
  const { locale, currency } = useT();
  const copy = disasterVaultCopy(locale);
  const c = organizerProfileCopy(locale);
  const { prices } = useMarketPrices();
  const [feed, setFeed] = useState<Feed | null>(null);
  // Source `Ngo.tsx`: the flag opens ReportSheet subject "NGO" over the page, for a signed-in reporter (plan-v42 row 104).
  const [reportLayer, setReportLayer] = useState<HTMLElement | null>(null);
  const [reportError, setReportError] = useState("");

  useEffect(() => {
    if (!address) return;
    let active = true;
    // Each vault's own proposal storage lists every v4 pair payout for good ([C3]: CB76 in XLM, and the USDC vault where
    // the server says it is visible to this viewer, each payout tagged with its asset); its event feed adds the
    // transaction link and the date for the ones still inside the RPC window. The page's vault feed is read beside the
    // proposals, as before; every other vault the server read gets its own feed, whether or not its proposal read
    // answered, so one vault's failure never hides the other's payouts. The original D3 contract paid one recipient.
    const feeds = new Map<VaultKey, ReturnType<typeof disasterV4Events>>([[vaultKey, disasterV4Events(vaultKey)]]);
    void Promise.allSettled([ngoVaultPayouts(address), feeds.get(vaultKey)!, disasterEvents()]).then(async ([stored, , d3]) => {
      if (!active) return;
      const storedPayouts = stored.status === "fulfilled" ? stored.value.payouts : [];
      const visible = stored.status === "fulfilled" ? stored.value.vaults.map(read => read.vaultKey) : [];
      for (const key of new Set([...visible, ...storedPayouts.map(payout => payout.vaultKey)]))
        if (!feeds.has(key)) feeds.set(key, disasterV4Events(key));
      const v4 = new Map<VaultKey, Awaited<ReturnType<typeof disasterV4Events>> | null>();
      for (const [key, read] of feeds) v4.set(key, await read.catch(() => null));
      if (!active) return;
      const rows: Payout[] = [];
      const pairs = new Map<VaultKey, PairEvent[]>();
      for (const [key, feedResult] of v4) {
        const own: PairEvent[] = [];
        if (feedResult?.ok) for (const event of feedResult.events) {
          if (event.kind !== "payout") continue;
          const recipients = "recipients" in event && Array.isArray(event.recipients) ? event.recipients as { wallet: string; amount: string }[] : [];
          if (recipients.length === 2) own.push({ id: event.id, link: event.link, time: event.time ?? null, recipients });
          else if (event.counterparty === address && event.amount)
            rows.push({ id: event.id, amount: event.amount, link: event.link, time: event.time ?? null, asset: VAULT_FACTS[key].asset });
        }
        pairs.set(key, own);
      }
      const used = new Set<string>();
      for (const payout of storedPayouts) {
        const event = (pairs.get(payout.vaultKey) ?? []).find(item => !used.has(item.id)
          && item.recipients[0].wallet === payout.first && item.recipients[0].amount === payout.firstAmount
          && item.recipients[1].wallet === payout.second && item.recipients[1].amount === payout.secondAmount);
        if (event) used.add(event.id);
        // The XLM vault's ids stay `v4:<proposal>` as before; the USDC vault's are its own, since its proposals restart at 1.
        rows.push({ id: payout.vaultKey === "legacy-v4" ? `v4:${payout.proposalId}` : `${payout.vaultKey}:${payout.proposalId}`,
          amount: payout.amount, reference: payout.releaseId, asset: payout.asset,
          link: event?.link ?? `${EXPLORER}/account/${address}`, time: event?.time ?? null });
      }
      // A pair payout the proposal read missed (it failed or stopped early) still shows from the event feed.
      for (const [key, own] of pairs) for (const event of own) if (!used.has(event.id)) for (const partner of event.recipients)
        if (partner.wallet === address && /^\d{1,30}$/.test(partner.amount))
          rows.push({ id: `${event.id}:${partner.wallet}`, amount: partner.amount, link: event.link, time: event.time, asset: VAULT_FACTS[key].asset });
      if (d3.status === "fulfilled" && d3.value.ok) for (const event of d3.value.events)
        if (event.kind === "payout" && event.counterparty === address && event.amount)
          rows.push({ id: `d3:${event.id}`, amount: event.amount, link: event.link, time: event.time ?? null, asset: "XLM" });
      const failed = (stored.status === "rejected" || !stored.value.ok) && [...v4.values()].every(result => !result?.ok)
        && (d3.status === "rejected" || !d3.value.ok);
      const complete = stored.status === "fulfilled" && stored.value.ok && stored.value.complete;
      const usdcLine: UsdcLine = stored.status === "fulfilled" && stored.value.usdcLine
        ? { state: stored.value.usdcLine, own: stored.value.viewerIsWallet } : null;
      setFeed(failed && rows.length === 0 ? { ok: false, error: "The Vault's latest activity could not be loaded. Try again in a moment." } : { ok: true, payouts: rows, complete, usdcLine });
    });
    return () => { active = false; };
  }, [address, vaultKey]);

  const payouts = feed?.ok ? feed.payouts : [];
  // Owner decision (7 Dec 2026): for a viewer whose money is USDC an earlier XLM payout reads its dollars at its time, or
  // "Value unavailable", and the XLM total today's "≈" estimate; never an XLM amount. Nothing is read for anyone else.
  const dollarsOnly = useXlmDollarsOnly();
  const valued = useXlmValuesAtTime(dollarsOnly ? payouts.filter(event => event.asset === "XLM")
    .map(event => ({ key: event.id, stroops: event.amount, at: event.time })) : [], dollarsOnly);

  const previewNgo = findDisasterNgo(slug);

  // A guest signs in first and comes back with ?report=1, which opens the sheet again (as the organizer page does).
  async function openReport(returning = false) {
    if (!address) return;
    const words = causeCopy(locale);
    setReportError("");
    try {
      const auth = await causeV1SignedInState();
      if (!auth.ok || !auth.available) throw new Error(words("Sign-in status could not be verified. Try opening the report again."));
      const query = new URLSearchParams(window.location.search);
      if (!auth.signedIn) {
        query.set("report", "1");
        const signIn = `/signin?next=${encodeURIComponent(`${window.location.pathname}?${query}`)}`;
        if (returning) router.replace(signIn); else router.push(signIn);
        return;
      }
      const layer = document.getElementById("phone-layer");
      if (!layer) throw new Error(words("The report form could not be opened."));
      query.delete("report");
      window.history.replaceState(null, "", `${window.location.pathname}${query.size ? `?${query}` : ""}`);
      setReportLayer(layer);
    } catch (error) {
      setReportError(failureSentence(error, words("The report form could not be opened.")));
    }
  }
  const reopenReport = useRef(false);
  useEffect(() => {
    if (!address || reopenReport.current || new URLSearchParams(window.location.search).get("report") !== "1") return;
    // Marked inside the timer: a Strict Mode remount clears the first timer before it runs.
    const timer = window.setTimeout(() => { reopenReport.current = true; void openReport(true); }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, as the organizer page reopens its report
  }, [address]);

  if (previewNgo) {
    const category = DISASTER_NGO_CATEGORIES.find((item) => item.id === previewNgo.category)!;
    return <main className={styles.screen}>
    <header className={styles.header}>
      <button type="button" aria-label="Back to Disaster Vault" className={styles.back} onClick={back}>{Ico.back({ size: 20 })}</button>
      <h1>NGO</h1><span className={styles.spacer} aria-hidden="true" />
    </header>
    <section className={styles.previewNgoCard}>
      <div className={styles.previewNgoTop}>
        <span className={styles.previewNgoAvatar}><Image src={category.art} alt="" width={42} height={42} /></span>
        <div className={styles.previewNgoTitle}>
          <span className={styles.unverified}>Testnet example profile</span>
          <h2>{previewNgo.name}</h2>
          <p>{category.name} · {previewNgo.place} · {previewNgo.focus}</p>
        </div>
      </div>
      <p className={styles.previewNgoAbout}>{previewNgo.about}</p>
      <div className={styles.previewNgoActions}>
        <button type="button" className={styles.donateButton} onClick={() => router.push("/vault/contribute")}>Contribute to the vault</button>
        <button type="button" className={styles.reportButton} aria-label="Send feedback about this NGO" onClick={() => router.push("/you/feedback?about=ngo")}><Flag size={17} aria-hidden="true" /></button>
      </div>
      <p className={styles.sharedVaultNote}>This sample is not a real or verified organization. Testnet contributions go to the shared Disaster Vault, not directly to this profile.</p>
      <div className={styles.vaultTotal}><span>On-chain payouts linked</span><strong>None</strong></div>
      <div className={styles.previewNgoStats}>
        <div><span>Testnet payouts</span><strong>0</strong></div>
        <div><span>People reached</span><strong>Not tracked</strong></div>
      </div>
    </section>
    <section className={styles.previewActivity}>
      <h2>Vault activity · 0</h2>
      <p>No on-chain payouts are linked to this example profile.</p>
      <Link href="/vault?tab=activity" className={styles.previewActivityRow}>View Disaster Vault activity {Ico.chev({ size: 16 })}</Link>
    </section>
  </main>;
  }

  // Per asset: XLM stroops and USDC units never add up into one figure.
  const received = payouts.filter(event => event.asset === "XLM").reduce((sum, event) => sum + BigInt(event.amount), 0n);
  const receivedUsdc = payouts.filter(event => event.asset === "USDC").reduce((sum, event) => sum + BigInt(event.amount), 0n);
  const hasUsdc = payouts.some(event => event.asset === "USDC");
  const receivedEstimate = hasUsdc ? null : formatMarketValue(received.toString(), prices, currency);
  const usdcLine = feed?.usdcLine ?? null;
  const contributeHref = address ? `/vault/contribute?${new URLSearchParams({ from: `/ngo/${address}` })}` : "/vault/contribute";
  return <main className={styles.screen}>
    <CauseScreenHeader title={c("NGO")} onBack={back} backLabel={copy("Back to Disaster Vault")} />

    <section className={styles.ogCard} aria-label={copy("Partner wallet profile")}>
      <div className={styles.ogTop}>
        <span className={styles.ogFace} aria-hidden="true">{Ico.user({ size: 30 })}</span>
        <div className={styles.ogCopy}>
          <p className={styles.ogTier} data-off="true"><RiTimeLine size={14} aria-hidden="true" />{copy("Verification pending")}</p>
          <h2 className={styles.ogName}>{address ? `${address.slice(0, 6)}…${address.slice(-4)}` : copy("Disaster Vault recipient")}</h2>
          <p>{copy("Disaster Vault partner wallet · Stellar Testnet")}</p>
        </div>
      </div>
      <p className={styles.ogBio}>{copy("No verified organization profile is linked to this wallet yet. Wallet acceptance alone does not verify an NGO or aid delivery.")}</p>
      <div className={styles.ogActs}>
        {contribute ? <button type="button" className={styles.ogDonate} onClick={() => router.push(contributeHref)}>{copy("Donate")}</button> : null}
        <button type="button" className={styles.ogFlag} aria-label={copy("Report this NGO")} aria-haspopup="dialog" onClick={() => void openReport()}><RiFlagLine size={18} aria-hidden="true" />{contribute ? null : copy("Report this NGO")}</button>
      </div>
      {reportError ? <p className={styles.ogNote} role="alert">{reportError}</p> : null}
      {contribute ? <p className={styles.ogNote}>{copy("Donations go to the shared Disaster Vault.")}</p> : null}
      <div className={styles.ogFigs}>
        {hasUsdc
          ? <div className={styles.ogFigWide}><span>{copy("From the vault")}</span><strong>{formatUsdcList(receivedUsdc)}</strong>
            {received > 0n ? <small>{dollarsOnly ? copy("Also {amount} from the earlier Testnet vault").replace("{amount}", xlmNowFigure(received, prices, currency) ?? copy("Value unavailable"))
              : copy("Also {amount} in Testnet XLM").replace("{amount}", `${formatXlmDisplay(received.toString())} XLM`)}</small> : null}</div>
          : dollarsOnly ? <div className={styles.ogFigWide}><span>{copy("From the vault")}</span><strong>{feed === null ? "…" : xlmNowFigure(received, prices, currency) ?? copy("Value unavailable")}</strong></div>
          : <div className={styles.ogFigWide}><span>{copy("From the vault")}</span><strong>{feed === null ? "…" : receivedEstimate ? `≈ ${receivedEstimate}` : `${formatXlmDisplay(received.toString())} XLM`}</strong>{receivedEstimate ? <small>{formatStroops(received.toString())} XLM</small> : null}</div>}
        <div><span>{copy("Payouts")}</span><strong>{feed === null ? "…" : payouts.length}</strong></div>
        <div><span>{copy("People reached")}</span><strong className={styles.ogNotTracked}>{copy("Not tracked")}</strong></div>
      </div>
      {address ? <a className={styles.ogWallet} href={`${EXPLORER}/account/${address}`} target="_blank" rel="noopener noreferrer">{copy("View wallet on Stellar")} {Ico.link({ size: 14 })}</a> : null}
      {usdcLine && usdcLine.state !== "ok" ? <p className={styles.ogNote} role="status" data-testid="ngo-enable-usdc">
        {usdcLine.own ? copy("Enable USDC for this wallet so Disaster Vault payouts can reach it.") : copy("This partner wallet can't receive USDC payouts from the Disaster Vault yet.")}
        {usdcLine.own && usdcLine.state !== "unauthorized" ? <> <Link href="/receive">{copy("Enable USDC")}</Link></> : null}</p> : null}
    </section>

    <header className={styles.ogSec}><h2 id="recipient-activity-title">{copy("Vault activity")}{payouts.length > 0 ? ` · ${payouts.length}` : ""}</h2></header>
    {feed === null ? <p className={styles.message} role="status">{copy("Loading payout activity…")}</p>
      : !feed.ok && payouts.length === 0 ? <p className={styles.message} role="alert">{copy(feed.error)}</p>
        : payouts.length === 0 ? <section className={styles.ogEmpty}><h3>{copy("No vault payouts yet")}</h3><p>{copy("Money the vault sends to this NGO shows here.")}</p></section>
          : <ul className={styles.ogRows} aria-labelledby="recipient-activity-title">{payouts.map(event => <li key={event.id}>
            <a href={event.link} target="_blank" rel="noopener noreferrer">
              <span><strong>{copy("Test payout")}</strong><small>{[event.reference ? c("Release {reference}", { reference: event.reference }) : null,
                event.time ? new Date(event.time).toLocaleDateString(({ en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const)[locale], { day: "numeric", month: "short", year: "numeric" }) : null]
                .filter(Boolean).join(" · ") || copy("Paid from the Disaster Vault")}</small></span>
              <b>{event.asset === "USDC" ? formatUsdcExact(event.amount) : dollarsOnly ? dollarsOrUnavailable(valued.figure(event.id), locale) : `${formatStroops(event.amount)} XLM`}</b>
            </a>
          </li>)}</ul>}
    <p className={styles.note}>{feed?.ok && feed.complete
      ? c("Every payout the current Disaster Vault sent to this wallet, read from the vault contract on Stellar Testnet. It does not verify an organization’s identity or the real-world delivery of aid.")
      : copy("This activity covers the recent ledger window available from Stellar RPC. It does not verify an organization’s identity or the real-world delivery of aid.")}</p>
    <footer className={styles.ogPowered}><PoweredByStellar /></footer>
    {address ? <CauseV1ReportSheet layer={reportLayer} open={Boolean(reportLayer)} causeId={VAULT_REPORT_SCOPE} ngoWallet={address}
      name={`${address.slice(0, 6)}…${address.slice(-4)}`} onClose={() => setReportLayer(null)}
      onNotifications={() => router.push("/notifications")} onSubmit={submitCauseV1Report} /> : null}
  </main>;
}
