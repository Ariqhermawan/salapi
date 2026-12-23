"use client";

import { useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { SkeletonLine, SkeletonRows } from "@/components/ui/LoadingSkeleton";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { Ico } from "@/components/ui/kit";
import { ScreenHeaderBar, vaultPartStyles as parts } from "@/components/VaultParts";
import { disasterVaultCopy } from "@/lib/i18n/disaster-vault";
import { useGoBack } from "@/lib/ui/useGoBack";
import { VAULT_TABS, vaultTabFromParams } from "@/lib/vault-flow";
import VaultPoolPending, { VaultNewsPending, vaultNewsSlots } from "@/components/vault/VaultPoolPending";
import { useOnePageFit } from "@/lib/ui/useOnePageFit";
import screens from "@/components/screens/VaultsRevamp.module.css";
import vault from "@/components/screens/VaultScreen.module.css";
import web from "@/components/web/WebVault.module.css";
import styles from "./RouteLoading.module.css";

/** The Disaster Vault while the server picks the viewer's vault: its header (Back works), its four tabs and, on the
 *  Vault tab, the pool card and the news's place as the page itself first draws them (VaultPoolPending, VaultNewsPending),
 *  fitted to one screen as the page is (useOnePageFit), so the page lands without a jump.
 *  `/vault/contribute` draws Contribute's header and amount card instead, and the earlier vault (`/vault/legacy-v4`)
 *  its own title. The other pages this boundary wraps (the D3 archive, a contribution's receipt) are other screens, so
 *  they get no frame here. */
export default function VaultLoading() {
  const { t, locale } = useT();
  const copy = disasterVaultCopy(locale);
  const pathname = usePathname();
  const view = vaultTabFromParams(useSearchParams());
  const tabLabels = { vault: copy("Vault"), disasters: copy("Disasters"), progress: copy("Progress"), activity: copy("Activity") };
  const goBack = useGoBack(pathname === "/vault/contribute" ? "/vault" : "/");
  const webView = useWebView();
  const panelRef = useRef<HTMLDivElement>(null);
  useOnePageFit(panelRef, view === "vault");
  const status = <div role="status" aria-busy="true"><span className="sr-only">{t("common.loading")}</span></div>;
  if (pathname === "/vault/contribute") return <div className={parts.flow} data-testid="vault-loading">
    <ScreenHeaderBar title={copy("Contribute")} backLabel={copy("Back")} onBack={goBack} />
    {status}
    <div className={parts.shortBody}>
      <section className={`${parts.card} ${parts.amountCard} ${styles.lines}`} aria-hidden="true">
        <SkeletonLine width="40%" center /><SkeletonLine width="56%" height={40} center /><SkeletonLine width="32%" center />
      </section>
    </div>
  </div>;
  if (pathname !== "/vault" && pathname !== "/vault/legacy-v4") return null;
  // The web version (owner, 17 Dec 2026: the window became a phone column for a moment, then the board): the frame is
  // also the web Vault's own first look (components/web/WebVault.tsx, nothing read yet), so on a computer the window
  // keeps its width and the page lands in place. CSS shows it only on a computer, with the phone frame hidden (globals.css).
  const webFrame = webView && pathname === "/vault" ? <div className={web.page} data-web-only="" data-web-wide="" data-web-vault="" data-testid="vault-loading-web">
    <div className={web.main}>
      <header className={web.title}>
        <button type="button" className={web.back} aria-label={copy("Back")} onClick={goBack}>{Ico.back({ size: 20, c: "var(--sl-ink)" })}</button>
        <h1 data-long="">Disaster Vault</h1>
      </header>
      <div className={`${web.banner} sl-skel`} aria-hidden="true" />
    </div>
    <aside className={web.side} aria-hidden="true">
      <div className={`${screens.panel} ${screens.activityPanel}`}><VaultPoolPending copy={copy} /></div>
      <section className={web.feedCard}>
        <div className={web.tabs} role="tablist">
          <button type="button" role="tab" tabIndex={-1} aria-selected="true">{copy("Activity")}</button>
          <button type="button" role="tab" tabIndex={-1} aria-selected="false">{copy("Progress")}</button>
        </div>
        <div className={web.feed}><SkeletonRows label={copy("Loading activity…")} rows={3} /></div>
      </section>
    </aside>
  </div> : null;
  return <>{webFrame}<div className={`${screens.screen} ${screens.disasterScreen} ${screens.prototypeVault}`} data-testid="vault-loading">
    <div className={screens.vaultPageHeader}>
      <button type="button" className={screens.backLink} aria-label={copy("Back")} onClick={goBack}>{Ico.back({ size: 18, c: "var(--sl-ink)" })}</button>
      {pathname === "/vault" ? <h1>Disaster Vault</h1> : <h1>{copy("Earlier Disaster Vault")}</h1>}
      <span className={screens.headerSpacer} aria-hidden="true" />
    </div>
    {status}
    <div className={`${vault.segmented} ${vault.fourTabs}`} aria-hidden="true">
      {VAULT_TABS.map(tab => <button key={tab} type="button" tabIndex={-1} aria-pressed={view === tab}>{tabLabels[tab]}</button>)}
    </div>
    {/* ponytail: /vault is the USDC vault (v3 causes) for every viewer since the USDC default (7 Dec 2026). */}
    {view === "vault" ? <div ref={panelRef}>
      <div className={`${screens.panel} ${screens.activityPanel}`}><VaultPoolPending copy={copy} /></div>
      {pathname === "/vault" ? <VaultNewsPending slots={vaultNewsSlots("v3")} /> : null}
    </div>
      : <span className={`${styles.block} sl-skel`} style={{ height: 320 }} aria-hidden="true" />}
  </div></>;
}
