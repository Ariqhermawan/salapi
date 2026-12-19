"use client";

import { RiArrowRightSLine, RiBankLine, RiShieldCheckFill } from "@remixicon/react";
import { vaultPartStyles as parts } from "@/components/VaultParts";
import styles from "@/components/screens/VaultsRevamp.module.css";
import vault from "@/components/screens/VaultScreen.module.css";
import show from "@/components/vault/DisasterShowcase.module.css";
import { DISASTER_SHOWCASES, disasterShowcase } from "@/lib/disaster-showcase";
import { lastFeaturedDisaster } from "@/lib/featured-disaster";

type Copy = (phrase: string) => string;

/**
 * What goes in and out of the vault and who guards it, under its pool card (owner pick K6, board R2, 20 Dec 2026).
 * Contract rules (contracts/disaster-v4, contracts/cause-campaign-v2): 1% of a gift leaves the cause's escrow for the vault
 * when its stage is paid out; a release is balance / 5, halved between the two accepted partners; three distinct signers,
 * two approvals, then the release timelock. The rows read as the board does (owner, 20 Dec 2026: "buat seperti mockup dulu
 * saja"), though the live vault's three guardians are still Testnet keys Salapi's server holds until a new vault is deployed
 * with the leaders' addresses (plan-v42, 13 Dec 2026); no address shows here. Their chevrons open nothing yet. The web page
 * keeps its Aid groups strip instead of the partners row.
 */
export function VaultFacts({ copy }: { copy: Copy }) {
  return <div className={vault.facts}>
    <div className={vault.flows}>
      <p data-dir="in"><b>{copy("IN")}</b><strong>1%</strong><span>{copy("of every cause gift, once it is paid out")}</span></p>
      <p data-dir="out"><b>{copy("OUT")}</b><strong>20%</strong><span>{copy("to two aid groups when a disaster hits, half each")}</span></p>
    </div>
    <ul className={vault.keeps}>
      <li>
        <span className={vault.shields} aria-hidden="true">{[0, 1, 2].map(key => <i key={key}><RiShieldCheckFill size={14} /></i>)}</span>
        <span><strong>{copy("Guarded by 3 Salapi leaders")}</strong><small>{copy("2 of 3 sign each payout, then a wait")}</small></span>
        <RiArrowRightSLine className={vault.rowChev} size={20} aria-hidden="true" />
      </li>
      <li data-partners="">
        <span className={vault.partnerIcon} aria-hidden="true"><RiBankLine size={18} /></span>
        <span><strong>{copy("Partner NGOs")}</strong><small>{copy("None signed yet · logo and profile once signed")}</small></span>
        <RiArrowRightSLine className={vault.rowChev} size={20} aria-hidden="true" />
      </li>
    </ul>
  </div>;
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
