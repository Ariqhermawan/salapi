"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { RiCheckLine, RiCloseLine, RiExternalLinkLine, RiLockLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { cleanHandle, type UsernameClaim } from "@/components/UsernameOnboarding";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { entryCopy } from "@/lib/i18n/home-entry";
import { usernameOnboardingCopy } from "@/lib/i18n/username-onboarding";
import { atWorkCopy, type AtWorkPhrase } from "@/lib/i18n/username-at-work";
import { usernameProofUrl } from "@/lib/username-onboarding";
import entry from "./screens/EntryFlow.module.css";
import styles from "./UsernameAtWork.module.css";

const PAGE = "salapi.app/organizer/";

/** Home's username popup, mockup B "Your name at work" (Ariq, 23 Dec 2026): three places in the app show the name while it
 *  is typed, marked as an example. Once the registry gives the name back, a line runs down and switches them on one by
 *  one, each with what the name does there, and the last row opens the claim itself on Stellar Expert. */
export default function UsernameAtWork(claim: UsernameClaim) {
  const { locale } = useT();
  const t = (phrase: AtWorkPhrase, vars?: Record<string, string>) => atWorkCopy(locale, phrase, vars);
  const { claimed, status, busy, recovery } = claim;
  const done = claimed !== null;
  const typed = cleanHandle(claim.text);
  const name = claimed?.handle ?? (/^[a-z0-9_]{1,32}$/.test(typed) ? typed : t("yourname"));

  const root = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const height = useRef(0);
  const box = () => root.current?.closest<HTMLElement>('[role="dialog"]');
  useLayoutEffect(() => {
    if (!done) return;
    // The popup grows from the form's height to the success state's instead of jumping (the effect below kept it).
    const before = height.current, now = box()?.offsetHeight ?? 0;
    if (before && before !== now && !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      box()?.animate([{ height: `${before}px`, overflow: "hidden" }, { height: `${now}px`, overflow: "hidden" }], { duration: 420, easing: "cubic-bezier(.32,.72,0,1)" });
    // The field that had the focus is gone: a screen reader hears the result, and the next Tab is the link.
    title.current?.focus({ preventScroll: true });
    const spark = window.setTimeout(() => sparkAt(mark.current, { count: 12, offset: 24, radius: 24, size: 12, width: 2.5, duration: 620 }), 150);
    return () => window.clearTimeout(spark);
  }, [done]);
  useLayoutEffect(() => { height.current = box()?.offsetHeight ?? 0; });

  const words = status === "available" ? t("Available") : status === "checking" ? t("Checking…") : status === "taken" ? t("Taken. Try another.")
    : status === "failed" || status === "passkey" ? usernameOnboardingCopy(locale)[status]
    : entryCopy(locale, status === "invalid" ? "Use 3–32 letters, numbers or underscores." : "3 to 32 letters, numbers or underscores.");
  const tone = status === "available" ? "ok" : status === "taken" || status === "invalid" || status === "failed" || status === "passkey" ? "error" : undefined;
  const spot = (at: number, heading: AtWorkPhrase, why: AtWorkPhrase, line: ReactNode) =>
    <li className={styles.spot} style={{ "--i": at } as CSSProperties}>
      <span className={styles.node} aria-hidden="true"><RiCheckLine size={15} /></span>
      <p className={styles.heading}>{t(heading)}</p>
      <div className={styles.line}>{line}</div>
      {done && <div className={styles.why}><p>{t(why)}</p></div>}
    </li>;
  const hash = claimed?.hash ?? null;

  return <form ref={root} id="username-form" className={`${entry.tokens} ${styles.form}`} data-testid="username-sheet" data-state={done ? "done" : "ask"}
    onSubmit={claim.onSubmit} aria-busy={busy}>
    {done ? <div className={styles.hello}>
      <span ref={mark} className={styles.mark} aria-hidden="true"><i /><i /><b><svg viewBox="0 0 24 24" width="26" height="26"><path pathLength="1" d="m6 12.5 4 4 8-9" /></svg></b></span>
      <h3 ref={title} className={styles.title} tabIndex={-1}>{entryCopy(locale, "@{name} is yours", { name })}</h3>
    </div> : <div className={styles.ask}>
      {/* Read once, as the dialog's own name. */}
      <h3 className={styles.title} aria-hidden="true">{t("Choose your username")}</h3>
      <p className={styles.lead}>{t("See where it shows up as you type.")}</p>
      {recovery ?? <>
        <div className={styles.field} data-tone={tone}>
          <span aria-hidden="true">@</span>
          <input id="username" aria-label={entryCopy(locale, "Username")} aria-describedby="username-hint username-notice" aria-invalid={tone === "error"}
            placeholder={t("yourname")} autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" maxLength={33} readOnly={busy}
            value={claim.text.replace(/^@/, "")} onChange={event => claim.onText(event.target.value)} />
          <span className={styles.sign} aria-hidden="true">
            {status === "checking" ? <span className={entry.spinner} /> : status === "available" ? <RiCheckLine size={18} /> : tone && <RiCloseLine size={18} />}
          </span>
        </div>
        <p id="username-hint" className={styles.note} data-tone={tone} role="status">{words}</p>
      </>}
    </div>}
    {!recovery && <section className={styles.work} aria-label={t("Example")}>
      <small className={styles.example} aria-hidden="true">{t("Example")}</small>
      <span className={styles.rail} aria-hidden="true" />
      <ul className={styles.spots}>
        {spot(0, "A friend sends you money", "No wallet address to copy or share.", <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/prototype-causes/avatar-maria.png" alt="" width={28} height={28} />
          <span className={styles.name}>{t("To @{name}", { name })}</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <span className={styles.coin}><img src="/home-money/usdc.svg" alt="" width={18} height={18} />$20.00</span></>)}
        {spot(1, "You give to a cause", "Show your name, or stay anonymous.", <>
          <span className={styles.live}>{t("LIVE")}</span><span className={styles.name}>{`@${name}`}</span>
          <span className={styles.gave}>{t("gave {amount}", { amount: "$5.00" })}</span></>)}
        {spot(2, "You share your page", "One link to your profile and your causes.",
          <span className={`${styles.name} ${styles.url}`}>{PAGE}<b>{name}</b></span>)}
      </ul>
    </section>}
    {done ? <div className={styles.after}>
      <a className={styles.proof} href={usernameProofUrl(hash)} target="_blank" rel="noopener noreferrer">
        <span className={styles.star} aria-hidden="true"><span /></span>
        <span className={styles.proofText}><strong>{t("View on Stellar Expert")}</strong>
          <span>{hash ? t("Transaction {hash}", { hash: `${hash.slice(0, 8)}…${hash.slice(-8)}` }) : t("Salapi's username registry")}</span></span>
        <RiExternalLinkLine size={20} aria-hidden="true" />
      </a>
      <button type="button" className={`${entry.btn} ${entry.btnPrimary} ${entry.btnFull}`} onClick={claim.onClose}>{t("Done")}</button>
    </div> : <div className={styles.actions}>
      {!recovery && <>
        <p id="username-notice" className={styles.notice}><RiLockLine size={18} aria-hidden="true" /><span>{t("You can't change it after you claim it.")}</span></p>
        <button type="submit" className={`${entry.btn} ${entry.btnPrimary} ${entry.btnFull}`} disabled={!claim.canClaim} aria-busy={busy || undefined} data-busy={busy || undefined}>
          {busy ? <><span className={entry.spinner} aria-hidden="true" />{t("Claiming…")}</> : entryCopy(locale, "Claim")}</button></>}
      <button type="button" className={`${entry.btn} ${entry.btnSecondary} ${entry.btnFull}`} disabled={busy} onClick={claim.onClose}>{entryCopy(locale, "Not now")}</button>
    </div>}
  </form>;
}
