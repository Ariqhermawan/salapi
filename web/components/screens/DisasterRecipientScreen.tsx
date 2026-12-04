"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Flag } from "@phosphor-icons/react/dist/csr/Flag";
import { useGoBack } from "@/lib/ui/useGoBack";
import { disasterEvents } from "@/app/disaster-actions";
import { disasterV4Events } from "@/app/disaster-v4-actions";
import { ngoVaultPayouts } from "@/app/ngo-actions";
import type { VaultKey } from "@/lib/vault-key";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import { CauseScreenHeader } from "./CauseOrganizerParts";
import { RiFlagLine, RiTimeLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue } from "@/lib/market-prices";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { formatStroops } from "@/lib/format-stroops";
import { DISASTER_NGO_CATEGORIES, findDisasterNgo } from "@/lib/disaster-ngos";
import { Ico, PoweredByStellar } from "@/components/ui/kit";
import styles from "./DisasterRecipientScreen.module.css";

type Payout = { id: string; amount: string; link: string; time: string | null; reference?: string };
type Feed = { ok: true; payouts: Payout[]; complete: boolean } | { ok: false; error: string };
const EXPLORER = "https://stellar.expert/explorer/testnet";

export default function DisasterRecipientScreen({ address, slug, vaultKey }: { address?: string; slug?: string;
  /** The v4 vault whose event feed adds links and dates to the payouts [C3]. */
  vaultKey: VaultKey }) {
  // Source Ngo: Back with no history returns to the vault's Activity, where the NGO payouts are listed.
  const back = useGoBack("/vault?tab=activity");
  const router = useRouter();
  const { locale, currency } = useT();
  const copy = disasterVaultCopy(locale);
  const c = organizerProfileCopy(locale);
  const { prices } = useMarketPrices();
  const [feed, setFeed] = useState<Feed | null>(null);

  useEffect(() => {
    if (!address) return;
    let active = true;
    // The vault's own proposal storage lists every v4 pair payout for good; the event feed adds the transaction
    // link and the date for the ones still inside the RPC window. The original D3 contract paid one recipient.
    void Promise.allSettled([ngoVaultPayouts(address), disasterV4Events(vaultKey), disasterEvents()]).then(([stored, v4, d3]) => {
      if (!active) return;
      const rows: Payout[] = [];
      type PairEvent = { id: string; link: string; time: string | null; recipients: { wallet: string; amount: string }[] };
      const pairs: PairEvent[] = [];
      if (v4.status === "fulfilled" && v4.value.ok) for (const event of v4.value.events) {
        if (event.kind !== "payout") continue;
        const recipients = "recipients" in event && Array.isArray(event.recipients) ? event.recipients as { wallet: string; amount: string }[] : [];
        if (recipients.length === 2) pairs.push({ id: event.id, link: event.link, time: event.time ?? null, recipients });
        else if (event.counterparty === address && event.amount)
          rows.push({ id: event.id, amount: event.amount, link: event.link, time: event.time ?? null });
      }
      const used = new Set<string>();
      const storedPayouts = stored.status === "fulfilled" ? stored.value.payouts : [];
      for (const payout of storedPayouts) {
        const event = pairs.find(item => !used.has(item.id)
          && item.recipients[0].wallet === payout.first && item.recipients[0].amount === payout.firstAmount
          && item.recipients[1].wallet === payout.second && item.recipients[1].amount === payout.secondAmount);
        if (event) used.add(event.id);
        rows.push({ id: `v4:${payout.proposalId}`, amount: payout.amount, reference: payout.releaseId,
          link: event?.link ?? `${EXPLORER}/account/${address}`, time: event?.time ?? null });
      }
      // A pair payout the proposal read missed (it failed or stopped early) still shows from the event feed.
      for (const event of pairs) if (!used.has(event.id)) for (const partner of event.recipients)
        if (partner.wallet === address && /^\d{1,30}$/.test(partner.amount))
          rows.push({ id: `${event.id}:${partner.wallet}`, amount: partner.amount, link: event.link, time: event.time });
      if (d3.status === "fulfilled" && d3.value.ok) for (const event of d3.value.events)
        if (event.kind === "payout" && event.counterparty === address && event.amount)
          rows.push({ id: `d3:${event.id}`, amount: event.amount, link: event.link, time: event.time ?? null });
      const failed = (stored.status === "rejected" || !stored.value.ok) && (v4.status === "rejected" || !v4.value.ok)
        && (d3.status === "rejected" || !d3.value.ok);
      const complete = stored.status === "fulfilled" && stored.value.ok && stored.value.complete;
      setFeed(failed && rows.length === 0 ? { ok: false, error: "Recent activity could not be loaded." } : { ok: true, payouts: rows, complete });
    });
    return () => { active = false; };
  }, [address, vaultKey]);

  const payouts = feed?.ok ? feed.payouts : [];

  const previewNgo = findDisasterNgo(slug);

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
        <button type="button" className={styles.reportButton} aria-label="Send feedback about this NGO" onClick={() => router.push("/you/feedback")}><Flag size={17} aria-hidden="true" /></button>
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

  const received = payouts.reduce((sum, event) => sum + BigInt(event.amount), 0n);
  const receivedEstimate = formatMarketValue(received.toString(), prices, currency);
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
        <button type="button" className={styles.ogDonate} onClick={() => router.push(contributeHref)}>{copy("Donate")}</button>
        <button type="button" className={styles.ogFlag} aria-label={copy("Report this NGO")} onClick={() => router.push(`/you/feedback?${new URLSearchParams({ about: address ? `ngo:${address}` : "ngo" })}`)}><RiFlagLine size={18} aria-hidden="true" /></button>
      </div>
      <p className={styles.ogNote}>{copy("Donations go to the shared Disaster Vault.")}</p>
      <div className={styles.ogFigs}>
        <div className={styles.ogFigWide}><span>{copy("From the vault")}</span><strong>{feed === null ? "…" : receivedEstimate ? `≈ ${receivedEstimate}` : `${formatXlmDisplay(received.toString())} XLM`}</strong>{receivedEstimate ? <small>{formatStroops(received.toString())} XLM</small> : null}</div>
        <div><span>{copy("Payouts")}</span><strong>{feed === null ? "…" : payouts.length}</strong></div>
        <div><span>{copy("People reached")}</span><strong className={styles.ogNotTracked}>{copy("Not tracked")}</strong></div>
      </div>
      {address ? <a className={styles.ogWallet} href={`${EXPLORER}/account/${address}`} target="_blank" rel="noopener noreferrer">{copy("View wallet on Stellar")} {Ico.link({ size: 14 })}</a> : null}
    </section>

    <header className={styles.ogSec}><h2 id="recipient-activity-title">{copy("Vault activity")}{payouts.length > 0 ? ` · ${payouts.length}` : ""}</h2></header>
    {feed === null ? <p className={styles.message} role="status">{copy("Loading payout activity…")}</p>
      : !feed.ok && payouts.length === 0 ? <p className={styles.message} role="alert">{copy(feed.error)}</p>
        : payouts.length === 0 ? <section className={styles.ogEmpty}><h3>{copy("No vault payouts yet")}</h3><p>{copy("Money the vault sends to this NGO shows here.")}</p></section>
          : <ul className={styles.ogRows} aria-labelledby="recipient-activity-title">{payouts.map(event => <li key={event.id}>
            <a href={event.link} target="_blank" rel="noopener noreferrer">
              <span><strong>{copy("Pair payout")}</strong><small>{[event.reference ? c("Release {reference}", { reference: event.reference }) : null,
                event.time ? new Date(event.time).toLocaleDateString(({ en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const)[locale], { day: "numeric", month: "short", year: "numeric" }) : null]
                .filter(Boolean).join(" · ") || copy("Paid from the Disaster Vault")}</small></span>
              <b>{formatStroops(event.amount)} XLM</b>
            </a>
          </li>)}</ul>}
    <p className={styles.note}>{feed?.ok && feed.complete
      ? c("Every payout the current Disaster Vault sent to this wallet, read from the vault contract on Stellar Testnet. It does not verify an organization’s identity or the real-world delivery of aid.")
      : copy("This activity covers the recent ledger window available from Stellar RPC. It does not verify an organization’s identity or the real-world delivery of aid.")}</p>
    <footer className={styles.ogPowered}><PoweredByStellar /></footer>
  </main>;
}
