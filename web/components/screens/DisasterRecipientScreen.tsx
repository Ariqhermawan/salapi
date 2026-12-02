"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Flag } from "@phosphor-icons/react/dist/csr/Flag";
import { useGoBack } from "@/lib/ui/useGoBack";
import { disasterEvents } from "@/app/disaster-actions";
import { disasterV4Events } from "@/app/disaster-v4-actions";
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

type Payout = { id: string; amount: string; link: string; time: string | null };
type Feed = { ok: true; payouts: Payout[] } | { ok: false; error: string };
const EXPLORER = "https://stellar.expert/explorer/testnet";

export default function DisasterRecipientScreen({ address, slug }: { address?: string; slug?: string }) {
  const back = useGoBack("/vault");
  const router = useRouter();
  const { locale, currency } = useT();
  const copy = disasterVaultCopy(locale);
  const { prices } = useMarketPrices();
  const [feed, setFeed] = useState<Feed | null>(null);

  useEffect(() => {
    if (!address) return;
    let active = true;
    // v4 pair payouts name both partner wallets; the original D3 contract paid one recipient.
    void Promise.allSettled([disasterV4Events(), disasterEvents()]).then(([v4, d3]) => {
      if (!active) return;
      const rows: Payout[] = [];
      if (v4.status === "fulfilled" && v4.value.ok) for (const event of v4.value.events) {
        if (event.kind !== "payout") continue;
        const recipients = "recipients" in event && Array.isArray(event.recipients) ? event.recipients as { wallet: string; amount: string }[] : [];
        for (const partner of recipients) if (partner.wallet === address && /^\d{1,30}$/.test(partner.amount))
          rows.push({ id: `${event.id}:${partner.wallet}`, amount: partner.amount, link: event.link, time: event.time ?? null });
        if (!recipients.length && event.counterparty === address && event.amount)
          rows.push({ id: event.id, amount: event.amount, link: event.link, time: event.time ?? null });
      }
      if (d3.status === "fulfilled" && d3.value.ok) for (const event of d3.value.events)
        if (event.kind === "payout" && event.counterparty === address && event.amount)
          rows.push({ id: `d3:${event.id}`, amount: event.amount, link: event.link, time: event.time ?? null });
      const failed = (v4.status === "rejected" || !v4.value.ok) && (d3.status === "rejected" || !d3.value.ok);
      setFeed(failed && rows.length === 0 ? { ok: false, error: "Recent activity could not be loaded." } : { ok: true, payouts: rows });
    });
    return () => { active = false; };
  }, [address]);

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
    <header className={styles.header}>
      <button type="button" aria-label={copy("Back to Disaster Vault")} className={styles.back} onClick={back}>{Ico.back({ size: 20 })}</button>
      <h1>NGO</h1>
      <span className={styles.spacer} aria-hidden="true" />
    </header>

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
              <span><strong>{copy("Pair payout")}</strong><small>{event.time ? new Date(event.time).toLocaleDateString(({ en: "en-GB", tl: "fil-PH", id: "id-ID", vi: "vi-VN" } as const)[locale], { day: "numeric", month: "short", year: "numeric" }) : copy("Paid from the Disaster Vault")}</small></span>
              <b>{formatStroops(event.amount)} XLM</b>
            </a>
          </li>)}</ul>}
    <p className={styles.note}>{copy("This activity covers the recent ledger window available from Stellar RPC. It does not verify an organization’s identity or the real-world delivery of aid.")}</p>
    <footer className={styles.ogPowered}><PoweredByStellar /></footer>
  </main>;
}
