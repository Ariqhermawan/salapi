"use client";

import { useRef, useState } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import MoneyFlow from "@/components/ui/MoneyFlow";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { welcomeCopy } from "@/lib/i18n/welcome";
import { WELCOME_AMOUNTS } from "@/lib/welcome";
import { GoogleMark } from "@/components/welcome/GoogleMark";
import styles from "./GuestDonate.module.css";

/**
 * Quick donate's donation column for a guest (Welcome A v2, Ariq 18 Dec 2026): the amount first, as the donate screen
 * asks it (chips $2, $5, $10, $20; Pay from is the Salapi balance after sign-in; the network fee is Salapi's), then Review
 * donation opens the sign-in gate. Nothing is prepared or sent here: Continue with Google opens Sign in with this cause's
 * donate page and the amount as where to come back to (lib/cause-v2-route.ts keeps a valid amount), and the gift then goes
 * through the signed-in Prepare → Confirm → Reconcile path as any other.
 */
export default function GuestDonate({ cause, onSignIn, mini = true, heading = true, photo = cause.coverSrc }: {
  cause: HomeCause; onSignIn: (amount: string) => void;
  /** The cause's small card above the amount (the popup on a computer); the phone's sheet shows the cause above instead. */
  mini?: boolean;
  /** The Donate heading over the amount; the phone's Amount sheet names its step instead (Usulan C, 20 Dec 2026). */
  heading?: boolean;
  /** The small card's photo: the one the popup shows beside it, as the Welcome A v2 mockup (19 Dec 2026), else the cover. */
  photo?: string | null;
}) {
  const { locale } = useT();
  const [amount, setAmount] = useState(0);
  const [gate, setGate] = useState(false);
  const google = useRef<HTMLButtonElement>(null);
  const figures = causePeekAmounts(cause, null, true);
  const raised = figures.unit === "USD" ? figures.raised : null;
  // A whole goal reads without its cents, as on the welcome's card ($1,450, not $1,450.00).
  const goal = figures.goal?.replace(/\.00$/, "") ?? null;

  if (gate) return <div className={styles.gate} data-testid="guest-donate-gate">
    <h3>{welcomeCopy(locale, "Sign in to donate {amount}", { amount: `$${amount}` })}</h3>
    <p>{welcomeCopy(locale, "Your wallet is created when you sign in, with no seed phrase to write down.")}</p>
    <button ref={google} type="button" className={styles.google}
      onClick={() => { sparkAt(google.current, { color: "#fff" }); onSignIn(String(amount)); }}>
      <span className={styles.gg} aria-hidden="true"><GoogleMark size={16} /></span>{welcomeCopy(locale, "Continue with Google")}</button>
    <button type="button" className={styles.link} onClick={() => setGate(false)}>{welcomeCopy(locale, "Back")}</button>
  </div>;

  return <div className={styles.donate} data-testid="guest-donate">
    {heading ? <div className={styles.head}><span className={styles.circle} aria-hidden="true"><RiArrowLeftSLine size={18} /></span>
      <h3>{welcomeCopy(locale, "Donate")}</h3></div> : null}
    {mini ? <div className={styles.mini}>
      {photo ? <MediaImg src={photo} alt="" sizes="80px" minWidth={128} /> : <span />}
      <div><b>{cause.title}</b>{cause.organizer?.handle ? <span>@{cause.organizer.handle}</span> : null}
        <span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, homeCauseProgress(cause))}%` }} /></span>
        {raised && goal ? <span>{raised} {causesCopy(locale, "raised of {goal}").replace("{goal}", goal)}</span> : null}</div>
    </div> : null}
    <div className={styles.amount}>
      <small>{welcomeCopy(locale, "Amount · USD")}</small>
      <div className={styles.big} aria-live="polite"><span>$</span><MoneyFlow value={String(amount)} /></div>
      <div className={styles.chips} role="group" aria-label={welcomeCopy(locale, "Choose an amount")}>
        {WELCOME_AMOUNTS.map(value => <button key={value} type="button" aria-pressed={value === amount}
          onClick={() => setAmount(value)}>${value}</button>)}
      </div>
    </div>
    <div className={styles.pay}><span>{welcomeCopy(locale, "Pay from")}</span><b>{welcomeCopy(locale, "Salapi balance · after sign-in")}</b></div>
    <p className={styles.fee}>{welcomeCopy(locale, "Network fee · Paid by Salapi")}</p>
    <div className={styles.go}>
      <button type="button" className={styles.review} aria-disabled={!amount} onClick={() => { if (amount) setGate(true); }}>
        {welcomeCopy(locale, "Review donation")}<RiArrowRightSLine size={18} aria-hidden="true" /></button>
    </div>
  </div>;
}
