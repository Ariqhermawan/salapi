"use client";

import { RiAddLine, RiHandHeartLine, RiTeamLine } from "@remixicon/react";
import { vaultPartStyles as parts } from "@/components/VaultParts";
import styles from "@/components/screens/VaultsRevamp.module.css";
import vault from "@/components/screens/VaultScreen.module.css";
import show from "@/components/vault/DisasterShowcase.module.css";
import { DISASTER_SHOWCASES, disasterShowcase } from "@/lib/disaster-showcase";
import { lastFeaturedDisaster } from "@/lib/featured-disaster";

type Copy = (phrase: string) => string;

/** The vault's three rules under its pool card (board H1). */
export function VaultFacts({ copy }: { copy: Copy }) {
  return <ul className={vault.facts}>
    <li><RiHandHeartLine size={16} aria-hidden="true" /><span>{copy("1% of every cause donation lands here once it is paid out.")}</span></li>
    <li><RiAddLine size={16} aria-hidden="true" /><span>{copy("Give to the vault with Contribute, or donate straight to a disaster below.")}</span></li>
    <li><RiTeamLine size={16} aria-hidden="true" /><span>{copy("When a disaster hits, 20% of the vault goes to two aid groups there, half each.")}</span></li>
  </ul>;
}

/** How many news cards the Vault tab draws: as many as it last drew, else one per illustrated disaster of the deployment.
 *  ponytail: an illustrated disaster that stopped running still counts until its first read; drop it from the registry. */
export function vaultNewsSlots(causeKey: "v2" | "v3") {
  const last = lastFeaturedDisaster(causeKey);
  return last ? last.disasters.filter(item => disasterShowcase({ routeId: `${causeKey}-${item.id}` }, item.title)).length
    : DISASTER_SHOWCASES.filter(item => item.routeId.startsWith(`${causeKey}-`)).length;
}

/** The news section while the running disasters are read, at its own size: owner (13 Dec 2026), "layarnya masi ada gerak
 *  dikit", the panel grew when the news came and the fit drew it smaller, so the page and its loading frame hold the
 *  place from the first paint. */
export function VaultNewsPending({ slots }: { slots: number }) {
  if (!slots) return null;
  return <section className={vault.now} aria-hidden="true">
    <span className={`${vault.newsPendingHead} sl-skel`} />
    {Array.from({ length: slots }, (_, index) => <span key={index} className={`${show.newsCard} ${vault.newsPendingCard}`}><span className="sl-skel" /></span>)}
  </section>;
}

/**
 * The pool card before its balance is known. The empty piggy means a verified zero (source Vault44), so the scene's
 * place waits plain; the figure shimmers while it is read, and a read that failed says so. The Vault tab draws it, and
 * so does the route's loading frame (VaultLoading): owner, 13 Dec 2026, "dari home terus klik disaster vault ... ga
 * smooth", the screen kept changing shape as the page arrived, so the frame is now the page's own first look.
 */
export default function VaultPoolPending({ copy, failed = false }: { copy: Copy; failed?: boolean }) {
  return <section className={`${styles.vaultBank} ${vault.bankCard} sl-enter-rise`} aria-label="Shared pool balance" aria-busy={!failed || undefined}>
    <div className={vault.bankTop}>
      <div className={styles.vaultScene} aria-hidden="true"><span className={`${styles.vaultScenePending} sl-skel`} /></div>
      <div className={styles.vaultSummary}>
        <p className={vault.poolCaption}>{copy("Shared pool balance")}</p>
        {failed ? <>
          <p className={`${styles.vaultMarketValue} ${vault.bankAmount}`}>—</p>
          <p className={`${styles.vaultNativeValue} ${vault.bankSub}`}>{copy("Testnet balance unavailable")}</p>
        </> : <>
          <span className={vault.loadingLine} aria-hidden="true" />
          <p className={`${styles.vaultNativeValue} ${vault.bankSub}`} role="status"><span className="sr-only">{copy("Reading the configured v4 Testnet pool…")}</span><span className="sl-skel" style={{ display: "inline-block", width: 96, height: 12, borderRadius: 6, verticalAlign: "middle" }} aria-hidden="true" /></p>
        </>}
        <button type="button" className={`${parts.button} ${parts.primary} ${vault.bankButton}`} disabled>{copy("Contribute")}</button>
      </div>
    </div>
    <VaultFacts copy={copy} />
  </section>;
}
