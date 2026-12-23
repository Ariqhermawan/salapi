"use client";

import { longTitle } from "@/lib/ui/web-title";
import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiBookmarkFill } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { causeHref } from "@/components/screens/PrototypeCausesScreen";
import { WebCauseCard } from "@/components/web/WebCauseParts";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import type { PrototypeCause } from "@/lib/prototype-causes";
import type { useSavedCauses } from "@/lib/ui/useSavedCauses";
import causes from "./WebCauses.module.css";
import styles from "./WebSavedCauses.module.css";

type SavedStatus = ReturnType<typeof useSavedCauses>["status"];

/**
 * Saved causes across a computer's window (owner, 20 Dec 2026: "jangan seperti tampilan hp"): the web pages' title row,
 * then the saved causes as Donate's own cards (WebCauseCard: Donate and Read story open Quick donate), each with its
 * bookmark to take it off the list. A saved cause that left the catalog keeps a plain card that opens its page. Every
 * state, read and action is the phone screen's (PrototypeCausesScreen), which stays underneath out of sight.
 */
export default function WebSavedCauses({ catalogLoading, catalogError, onRetryCatalog, status, onRetrySaved, saved, offCatalog, pending, live,
  onRemove, archiveLink, onBack }: {
  catalogLoading: boolean; catalogError: boolean; onRetryCatalog?: () => void; status: SavedStatus; onRetrySaved: () => void;
  saved: PrototypeCause[]; offCatalog: { id: string; title: string | null }[]; pending: string | null; live: boolean;
  onRemove: (id: string) => void; archiveLink: boolean; onBack: () => void;
}) {
  const { locale } = useT();
  const copy = (phrase: string) => causesCopy(locale, phrase);
  const ready = !catalogLoading && !catalogError;
  const waiting = catalogLoading || ready && (status === "loading" || status === "guest");
  const listed = ready && status === "ready" && (saved.length > 0 || offCatalog.length > 0);

  // Donate's cards rise in as the page shows them; here they are all in place at once (no Browse rail to follow).
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { page.current?.querySelectorAll<HTMLElement>("[data-reveal]:not([data-in])").forEach(card => { card.dataset.in = ""; }); });

  const remove = (id: string, name: string) => <button type="button" className={styles.save} aria-pressed="true" aria-busy={pending === id || undefined}
    aria-label={copy("Remove {title} from saved causes").replace("{title}", name)} onClick={() => onRemove(id)}>
    <RiBookmarkFill size={18} aria-hidden="true" /></button>;
  const notice = (line: string, action: ReactNode = null, alert = false) => <section className={styles.notice} role={alert ? "alert" : "status"}>
    <p>{line}</p>{action}</section>;
  const retry = (onClick: () => void) => <button type="button" className={styles.action} onClick={onClick}>{copy("Try again")}</button>;

  return <div ref={page} className={`${causes.page} ${styles.page}`} data-web-only data-web-wide data-web-saved>
    <header className={styles.head}>
      <button type="button" className={styles.back} aria-label={copy("Back")} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <h1 data-long={longTitle(copy("Saved causes"))}>{copy("Saved causes")}</h1>
      {listed ? <small>{(saved.length + offCatalog.length).toLocaleString("en-US")}</small> : null}
    </header>
    {catalogError ? notice(copy("The Causes catalog is unavailable. Refresh and try again."), onRetryCatalog ? retry(onRetryCatalog) : null, true) : null}
    {waiting ? <div className={styles.grid} role="status" aria-busy="true">
      <span className="sr-only">{copy(catalogLoading ? "Loading Testnet causes…" : "Loading saved causes…")}</span>
      {[0, 1, 2].map(key => <i key={key} className={`${styles.skel} sl-skel`} aria-hidden="true" />)}
    </div> : null}
    {ready && status === "unverified" ? notice(copy("Verify your account email to save causes.")) : null}
    {ready && status === "failed" ? notice(copy("Saved causes could not load. Try again."), retry(onRetrySaved), true) : null}
    {listed ? <div className={styles.grid}>
      {saved.map(cause => <WebCauseCard key={cause.id} cause={cause}>{remove(cause.id, cause.title)}</WebCauseCard>)}
      {offCatalog.map(row => {
        const name = row.title ?? copy("Cause");
        return <article key={row.id} className={styles.elsewhere}>
          <Link href={causeHref(row.id, live)} prefetch={false}>
            <strong>{name}</strong>
            <span>{copy("This cause is no longer listed")}</span>
            <span>{copy("Open it to follow its proof and payout.")}</span>
          </Link>
          {remove(row.id, name)}
        </article>;
      })}
    </div> : null}
    {ready && status === "ready" && !listed ? <section className={styles.empty}>
      <span className={styles.emptyMark} aria-hidden="true"><RiBookmarkFill size={40} /></span>
      <h2>{copy("No saved causes")}</h2>
      <p>{copy("Tap the bookmark on a cause to keep it here.")}</p>
      <Link href="/causes" className={styles.action}>{copy("Browse causes")}</Link>
    </section> : null}
    {archiveLink && ready && status === "ready" ? <Link href="/campaigns?mode=testnet&saved=1" className={styles.archive}>{copy("View earlier saved Testnet causes")}</Link> : null}
  </div>;
}
