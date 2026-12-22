"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiArrowRightSLine, RiInformationFill } from "@remixicon/react";
import { submitSignupSource } from "@/app/referral-actions";
import { lookupReferralCode } from "@/app/you/heard/actions";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import WebEntryCard from "@/components/web/WebEntryCard";
import { signupSourceCopy } from "@/lib/i18n/signup-source";
import { entryCopy } from "@/lib/i18n/home-entry";
import { REFERRAL_HIDDEN, SIGNUP_SOURCE_CHOICES, referralCode, type SignupSourceChoice } from "@/lib/referral";
import type { readSignupSource } from "@/lib/server/referrals";
import styles from "./EntryFlow.module.css";

type CodeCheck = { code: string; result: "checking" | "unknown" | "unavailable" | { username: string | null } };
/** A code is read in two groups of four. */
const grouped = (code: string) => code.replace(/^(.{4})(.+)$/, "$1 $2");

/** Figma v4.2 · 02 How did you hear, 02b with a referral code (source `Referral.tsx`, `Heard02`). Asked once, after
 *  the first sign-in, and never after a referral link, which answers it by itself. The code is checked as it is
 *  typed; "Continue" goes on to the screen the sign-in was for. Opened again, it shows the answer already given. */
export default function HeardScreen({ signup, destination }: {
  signup: Awaited<ReturnType<typeof readSignupSource>>;
  destination: string;
}) {
  const router = useRouter();
  const { locale } = useT();
  const web = useWebLayoutShown();
  const c = signupSourceCopy[locale];
  const e = (phrase: Parameters<typeof entryCopy>[1], vars?: Record<string, string>) => entryCopy(locale, phrase, vars);
  const source = signup.status === "ready" ? signup.source : null;
  const saved: SignupSourceChoice | null = source === "invite_link" ? "referral" : source && source !== "unanswered" ? source : null;
  const preview = signup.status === "preview";
  const canAnswer = source === "unanswered";
  const [choice, setChoice] = useState<SignupSourceChoice | null>(saved);
  const [text, setText] = useState("");
  const [check, setCheck] = useState<CodeCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"invalid" | "unavailable" | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  useEffect(() => { setLayer(document.getElementById("phone-layer")); }, []);

  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  const full = code.length === 8 ? referralCode(code) : null;
  // A full code is looked up as it is typed; the answer shows under the field (source 02b).
  useEffect(() => {
    if (!canAnswer || choice !== "referral" || !full) return;
    let alive = true;
    setCheck({ code: full, result: "checking" });
    const timer = window.setTimeout(() => {
      void lookupReferralCode(full).then(result => {
        if (alive) setCheck({ code: full, result: result.status === "found" ? { username: result.username } : result.status });
      }, () => { if (alive) setCheck({ code: full, result: "unavailable" }); });
    }, 250);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [canAnswer, choice, full]);
  const lookup = check && check.code === full ? check.result : null;
  // The code is optional. A full code that no one has is the only mistake; a shorter one is still being typed.
  const unknown = choice === "referral" && code.length === 8 && (!full || lookup === "unknown" || error === "invalid");
  const partial = choice === "referral" && code.length > 0 && code.length < 8;
  const by = lookup && typeof lookup === "object" ? lookup.username : null;
  // An account that answered already (or whose answer cannot be read) only goes on; it is never asked twice.
  const ok = canAnswer ? choice !== null && !unknown && !partial && lookup !== "checking" && !busy : !preview;

  async function next() {
    if (!ok) return;
    if (!canAnswer) { router.replace(destination); return; }
    setBusy(true); setError(null);
    try {
      const result = await submitSignupSource(choice, choice === "referral" ? code : "");
      if (result === "saved" || result === "alreadyAnswered") { router.replace(destination); return; }
      setError(result);
    } catch {
      setError("unavailable");
    } finally {
      setBusy(false);
    }
  }

  const hint = (tone: "error" | "ok" | undefined, words: string) => <p className={styles.hint} data-tone={tone} role={tone === "error" ? "alert" : undefined}>
    <RiInformationFill size={16} aria-hidden="true" /><span>{words}</span>
  </p>;

  const continueButton = <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!ok} aria-busy={busy || undefined} onClick={() => void next()}>
    {busy ? <span className={styles.spinner} aria-hidden="true" /> : <>{c.continue}<RiArrowRightSLine size={20} aria-hidden="true" /></>}
  </button>;
  const screen = <section className={styles.screen} data-pinned data-web-card={web ? "" : undefined} aria-labelledby="heard-title">
    <div className={styles.shortBody}>
      <h1 id="heard-title" className={styles.title}>{c.title}</h1>
      <div className={styles.options} role="radiogroup" aria-labelledby="heard-title" aria-readonly={!canAnswer && !preview || undefined}>
        {SIGNUP_SOURCE_CHOICES.map(option => <button key={option} type="button" role="radio" aria-checked={choice === option} className={styles.option}
          disabled={busy || (!canAnswer && !preview)} style={!canAnswer && !preview ? { opacity: 1, cursor: "default" } : undefined}
          onClick={() => { setChoice(option); setError(null); }}>
          <span style={{ minWidth: 0 }}>
            <span className={styles.optionName}>{c[option]}</span>
            <span className={styles.optionNote}>{c[`${option}Note`]}</span>
          </span>
          <span className={styles.optionDot} aria-hidden="true" />
        </button>)}
      </div>
      {choice === "referral" && canAnswer && !REFERRAL_HIDDEN && <div className={styles.card} style={{ marginTop: 12 }}>
        <label htmlFor="referral" className={styles.fieldLabel}>{c.code}</label>
        <input id="referral" className={styles.input} placeholder={e("8 characters")} autoComplete="off" autoCapitalize="characters" spellCheck={false}
          value={grouped(code)} aria-invalid={unknown} disabled={busy} onChange={event => { setText(event.target.value); setError(null); }} />
        {unknown ? hint("error", error === "invalid" && lookup !== "unknown" ? c.codeInvalid : e("No one has this code. Check it and try again."))
          : by ? hint("ok", e("@{name} invited you", { name: by }))
          : lookup === "checking" ? hint(undefined, e("Checking the code…"))
          : hint(undefined, c.codeHint)}
      </div>}
      {preview && <p className={styles.status} style={{ marginTop: 12 }}>{c.preview}</p>}
      {signup.status === "unavailable" && <p className={styles.status} role="status" style={{ marginTop: 12 }}>{e("We couldn't load your answer. You can continue.")}</p>}
      {error === "unavailable" && <p className={styles.status} role="alert" style={{ marginTop: 12 }}>{c.unavailable}</p>}
      {web && <div className={styles.webActions}>{continueButton}</div>}
      <div className={styles.shortDoodle} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div><img src="/prototype-causes/doodle-people.png" alt="" /></div>
      </div>
    </div>
    {!web && layer && createPortal(<div className={styles.ctaBar} data-dock>{continueButton}</div>, layer)}
  </section>;
  // The web version on a computer: the same question as a card on Sign in's stage, Continue right under the answers.
  return web ? <WebEntryCard>{screen}</WebEntryCard> : screen;
}
