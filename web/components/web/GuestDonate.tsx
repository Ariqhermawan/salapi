"use client";

import { useId, useRef, useState } from "react";
import { RiArrowLeftSLine, RiArrowRightSLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import AmountTapArea from "@/components/ui/AmountTapArea";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { causeGoalMetStillOpen } from "@/lib/cause-deployment";
import { homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { DONATE_AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents } from "@/lib/cause-v2-route";
import { causePeekAmounts } from "@/lib/ui/cause-amounts";
import { usdShort } from "@/lib/ui/usd-short";
import { causesCopy } from "@/lib/i18n/causes-catalog";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { welcomeCopy } from "@/lib/i18n/welcome";
import { amountGo, amountInput } from "@/lib/ui/amount-input";
import { useLocalAmount, type AmountCarried } from "@/lib/ui/useLocalAmount";
import { formatLocalText, usdCentsToUsdcUnits } from "@/lib/usdc-money";
import { WELCOME_AMOUNTS } from "@/lib/welcome";
import TypeInRow from "@/components/wallet/TypeInRow";
import { GoogleMark } from "@/components/welcome/GoogleMark";
import styles from "./GuestDonate.module.css";

/**
 * Quick donate's donation column for a guest (Welcome A v2, Ariq 18 Dec 2026): the amount first, as the donate screen
 * asks it (chips $2, $5, $10, $20; Pay from is the Salapi balance after sign-in; the network fee is Salapi's), then Donate
 * opens the sign-in gate. C09 (tester feedback, 19 Dec 2026): any amount can be typed too, under the signed-in Donate's
 * rules (lib/cause-v2-route: up to nine dollars' digits and two cents, $1 or more), and the button reads Donate as that
 * screen's does since Review left it (K2, #585). Nothing is prepared or sent here: Continue with Google opens Sign in
 * with this cause's donate page and the amount as where to come back to (lib/cause-v2-route.ts keeps a valid amount), and
 * the gift then goes through the signed-in Prepare → Confirm → Reconcile path as any other.
 */
export default function GuestDonate({ cause, onSignIn, mini = true, heading = true, photo = cause.coverSrc }: {
  cause: HomeCause; /** The exact dollars, and what was typed when that was a local amount. */ onSignIn: (amount: AmountCarried) => void;
  /** The cause's small card above the amount (the popup on a computer); the phone's sheet shows the cause above instead. */
  mini?: boolean;
  /** The Donate heading over the amount; the phone's Amount sheet names its step instead (Usulan C, 20 Dec 2026). */
  heading?: boolean;
  /** The small card's photo: the one the popup shows beside it, as the Welcome A v2 mockup (19 Dec 2026), else the cover. */
  photo?: string | null;
}) {
  const { locale } = useT();
  const t = causeCopy(locale);
  const field = useId();
  // As on the signed-in Donate: typed in the Currency setting (K10), and `amount` is the exact dollars it makes, "" until
  // a digit, then whole cents through donateAmountCents.
  const typed = useLocalAmount(true);
  const amount = typed.usd;
  const cents = donateAmountCents(amount);
  const edit = (next: string) => { if (typed.accepts(next, text => DONATE_AMOUNT_DRAFT.test(text))) typed.edit(next); };
  const figure = amountInput(typed.text, typed.local, edit);
  const presets = typed.presets(null);
  const ready = cents !== null && cents >= DONATE_MIN_CENTS;
  const short = amount !== "" && !ready;
  const [gate, setGate] = useState(false);
  const google = useRef<HTMLButtonElement>(null);
  const figures = causePeekAmounts(cause, null, true);
  const raised = figures.unit === "USD" ? figures.raised : null;
  // A whole goal reads without its cents, as on the welcome's card ($1,450, not $1,450.00).
  const goal = figures.goal?.replace(/\.00$/, "") ?? null;

  if (gate) return <div className={styles.gate} data-testid="guest-donate-gate">
    <h3>{welcomeCopy(locale, "Sign in to donate {amount}", { amount: typed.local ? formatLocalText(typed.text, typed.local) : usdShort(amount) })}</h3>
    <p>{welcomeCopy(locale, "Your wallet is created when you sign in, with no seed phrase to write down.")}</p>
    <button ref={google} type="button" className={styles.google}
      onClick={() => { sparkAt(google.current, { color: "#fff" }); onSignIn(typed.carried); }}>
      <span className={styles.gg} aria-hidden="true"><GoogleMark size={16} /></span>{welcomeCopy(locale, "Continue with Google")}</button>
    <button type="button" className={styles.link} onClick={() => setGate(false)}>{welcomeCopy(locale, "Back")}</button>
  </div>;

  return <div className={styles.donate} data-testid="guest-donate">
    {heading ? <div className={styles.head}><span className={styles.circle} aria-hidden="true"><RiArrowLeftSLine size={18} /></span>
      <h3>{welcomeCopy(locale, "Donate")}</h3></div> : null}
    {mini ? <div className={styles.mini}>
      {photo ? <MediaImg src={photo} alt="" sizes="80px" minWidth={128} /> : <span />}
      <div><b className={styles.miniTitle}>{cause.title}</b>{cause.organizer?.handle ? <span className={styles.by}>@{cause.organizer.handle}</span> : null}
        <span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, homeCauseProgress(cause))}%` }} /></span>
        {raised && goal ? <span>{raised} {causeGoalMetStillOpen(cause) ? `${causesCopy(locale, "raised")} · ${causesCopy(locale, "Goal met, still open")}` : causesCopy(locale, "raised of {goal}").replace("{goal}", goal)}</span> : null}</div>
    </div> : null}
    <div className={styles.amount}>
      {/* Under $1 the field's own line says so, in Donate's error orange: the popup's column has no line to spare (C34). */}
      <label htmlFor={field} className={short ? styles.error : undefined} aria-live="polite">
        {short ? typed.minimum(t("Enter $1 or more.")) : welcomeCopy(locale, "Amount · USD").replace("USD", typed.code)}</label>
      <AmountTapArea className={styles.big} {...figure.row}><span>{typed.symbol}</span><input id={field} data-testid="guest-donate-amount" inputMode="decimal"
        autoComplete="off" placeholder="0" {...figure.field} {...amountGo(ready ? () => setGate(true) : null)} aria-invalid={short || undefined} /></AmountTapArea>
      <TypeInRow typed={typed} units={cents ? usdCentsToUsdcUnits(BigInt(cents)) : null} typing onFlip={() => typed.flip()} />
      <div className={styles.chips} role="group" aria-label={welcomeCopy(locale, "Choose an amount")} data-local={presets ? "" : undefined}>
        {presets ? presets.map(({ label, text }) => <button key={text} type="button" aria-pressed={typed.text === text}
          onClick={() => edit(text)}>{label}</button>) : WELCOME_AMOUNTS.map(value => <button key={value} type="button" aria-pressed={cents === value * 100}
          onClick={() => edit(String(value))}>${value}</button>)}
      </div>
    </div>
    <div className={styles.pay}><span>{welcomeCopy(locale, "Pay from")}</span><b>{welcomeCopy(locale, "Salapi balance · after sign-in")}</b></div>
    <p className={styles.fee}>{welcomeCopy(locale, "Network fee · Paid by Salapi")}</p>
    <div className={styles.go}>
      <button type="button" className={styles.review} aria-disabled={!ready} onClick={() => { if (ready) setGate(true); }}>
        {t("Donate")}<RiArrowRightSLine size={18} aria-hidden="true" /></button>
    </div>
  </div>;
}
