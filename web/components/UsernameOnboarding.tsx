"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiInformationFill } from "@remixicon/react";
import { completeUsername } from "@/app/username-onboarding-actions";
import { checkUsernameAvailability } from "@/app/username/actions";
import { checkSubmittedTransaction } from "@/app/actions";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { isLocalPreview, PREVIEW_USERNAME_KEY } from "@/lib/local-preview";
import { normalizedUsername, usernameNextPath, type UsernameStatus } from "@/lib/username-onboarding";
import { usernameOnboardingReader } from "@/lib/username-onboarding-client";
import { usernameOnboardingCopy } from "@/lib/i18n/username-onboarding";
import { entryCopy } from "@/lib/i18n/home-entry";
import { showToast } from "@/lib/entry-toast";
import { useGoBack } from "@/lib/ui/useGoBack";
import { noteUsernameAsked } from "@/lib/ui/username-ask";
import { track } from "@/lib/analytics";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import WebEntryCard from "@/components/web/WebEntryCard";
import styles from "./screens/EntryFlow.module.css";
import { invalidateCached, invalidateMoneyReads, PRIVATE_KEYS } from "@/lib/ui/private-cache";

type State = "idle" | "checking" | "ready" | "required" | "wallet_missing" | "unavailable" | "guest";
type Availability = "idle" | "checking" | "available" | "taken" | "invalid" | "unavailable";

/** The handle as typed: no spaces at the ends, one "@" taken off, lower case (source `cleanHandle`). */
export const cleanHandle = (text: string) => text.trim().replace(/^@/, "").toLowerCase();

/** In a sheet over another flow (Cause donate Review): the same claim, in place, drawn without the screen around it.
 *  Nothing navigates, and a guest is not sent to Sign in from a sheet. */
export type UsernameClaimSheet = {
  /** The registry's name for this owner. `submitted`: this sheet sent a registration from the account (its Stellar
   *  sequence moved, so a transaction prepared before it can no longer be sent); false when the account had it already. */
  onClaimed: (handle: string, submitted: boolean) => void;
  /** Cancel: the sheet closes with nothing claimed. `submitted` as above (a pending or failed claim may still have moved it). */
  onCancel: (submitted: boolean) => void;
  /** True while a claim is being written or checked: the flow underneath keeps the sheet open until the answer. */
  onBusy?: (busy: boolean) => void;
  /** Home's popup (components/UsernameOnHome.tsx): the account the registry just said has no name. The field is there at
   *  once, with no second read, and any other account signed in meanwhile closes the popup. */
  unnamed?: string;
  /** Home's popup draws the claim itself (components/UsernameAtWork.tsx) and stays open to say it worked. */
  Face?: ComponentType<UsernameClaim>;
};
/** The claim as a `Face` shows it. */
export type UsernameClaim = {
  text: string;
  onText: (text: string) => void;
  /** What is known about the name in the field; `typing`: nothing to say yet. */
  status: "typing" | "checking" | "available" | "taken" | "invalid" | "failed" | "passkey" | "unknown";
  busy: boolean;
  canClaim: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** Not now, and Done once claimed. */
  onClose: () => void;
  /** Stands in the field's place while the account or a sent claim cannot be read. */
  recovery: ReactNode | null;
  /** The registry's name for this account, and the confirmed transaction that registered it when this claim did. */
  claimed: { handle: string; hash: string | null } | null;
};

/** Figma v4.0 · 06 Claim username, at `/username` (source `Username06.tsx`). Optional: a signed-in account
 *  without a name uses the app as it is, and comes here from You, from Receive, or at the end of a sign-in
 *  (owner's call, 2026-12-04: unnamed donors showed as "Anonymous"). Claim registers the name on
 *  the existing registry, says "@x is yours" and goes on to `next` or back; a name already claimed is shown
 *  read-only. A guest is sent to Sign in. Every result is read back from the registry for this owner. */
export default function UsernameOnboarding({ sheet }: { sheet?: UsernameClaimSheet } = {}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { locale } = useT();
  const web = useWebLayoutShown();
  const c = usernameOnboardingCopy(locale);
  const e = (phrase: Parameters<typeof entryCopy>[1], vars?: Record<string, string>) => entryCopy(locale, phrase, vars);
  const requestedNext = searchParams?.get("next") ?? null;
  const next = usernameNextPath(requestedNext);
  // Offered at the end of a sign-in (`signin`): Back skips the claim and goes on to `next`, where the sign-in
  // was going. Elsewhere Back keeps its fallback, Home (a screen that needs a name, such as
  // Receive, would only send the person back here).
  const atSignIn = searchParams?.get("signin") === "1";
  const back = useGoBack(atSignIn && next ? next : "/app");
  const enabled = !isLocalPreview && supabaseConfigured();
  const [state, setState] = useState<State>(isLocalPreview || sheet?.unnamed ? "required" : "idle");
  const [handle, setHandle] = useState<string | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<"invalid" | "taken" | "failed" | "passkey" | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const owner = useRef<string | null>(null);
  const version = useRef(0);
  const alive = useRef(false);
  const locked = useRef(false);
  const pendingHash = useRef<string | null>(null);
  const lookup = useRef(0);
  const redirected = useRef(false);
  const reported = useRef(false);
  const submitted = useRef(false);
  const inSheet = sheet !== undefined;
  const unnamed = useRef(sheet?.unnamed);
  const popupOwner = sheet?.unnamed;

  useEffect(() => { setLayer(document.getElementById("phone-layer")); }, []);
  // Offered at the end of a sign-in: whoever goes on without a name is not asked again on Home right after.
  useEffect(() => { if (atSignIn && !inSheet) noteUsernameAsked(); }, [atSignIn, inSheet]);

  // Local review: the name lives in this browser only and nothing reaches Auth or the registry.
  useEffect(() => {
    if (!isLocalPreview) return;
    try {
      const saved = normalizedUsername(window.localStorage.getItem(PREVIEW_USERNAME_KEY));
      if (saved) { setHandle(saved); setText(saved); setState("ready"); }
    } catch { /* The claim form stays available when preview storage is blocked. */ }
  }, []);

  const check = useCallback(async (refresh = false) => {
    const expected = owner.current;
    if (!expected || !alive.current) return;
    const request = ++version.current;
    setState("checking");
    try {
      const result: UsernameStatus = await usernameOnboardingReader.read(expected, refresh);
      if (!alive.current || request !== version.current || owner.current !== expected) return;
      if (!("ownerId" in result) || result.ownerId !== expected) { setState("unavailable"); return; }
      if (result.status === "ready" && normalizedUsername(result.handle)) {
        setUncertain(false); pendingHash.current = null; setHandle(result.handle); setText(result.handle); setState("ready");
        return result;
      } else if (result.status === "required" || result.status === "wallet_missing") setState(result.status);
      else setState("unavailable");
    } catch {
      if (alive.current && request === version.current && owner.current === expected) setState("unavailable");
    }
  }, [setText]);

  useEffect(() => {
    alive.current = true;
    const invalidate = () => { alive.current = false; version.current++; };
    if (isLocalPreview) return invalidate;
    if (!enabled) { setState("guest"); return invalidate; }
    let unsubscribe = () => {};
    try {
      const { data } = createSupabaseBrowser().auth.onAuthStateChange((event, session) => {
        if (!alive.current) return;
        const nextOwner = event === "SIGNED_OUT" || session?.user.is_anonymous !== false ? null : session.user.id;
        usernameOnboardingReader.setOwner(nextOwner);
        // Token refresh/focus does not repeat registry work; the first answer always settles the screen.
        if (nextOwner === owner.current && !(event === "INITIAL_SESSION" && nextOwner === null)) return;
        owner.current = nextOwner; version.current++; lookup.current++;
        setText(""); setHandle(null); setHash(null); setError(null); setUncertain(false); setBusy(false); setAvailability("idle"); pendingHash.current = null;
        if (!nextOwner || (popupOwner && nextOwner !== popupOwner)) { setState("guest"); return; }
        if (unnamed.current === nextOwner) { unnamed.current = undefined; setState("required"); return; }
        setState("checking");
        // Never await inside Supabase's Auth callback.
        queueMicrotask(() => { if (alive.current && owner.current === nextOwner) void check(); });
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { setState("unavailable"); }
    return () => { invalidate(); owner.current = null; unsubscribe(); };
  }, [enabled, check, popupOwner]);

  // The sign-in gate (source `Gated`): a guest gets Sign in in this screen's place, and comes back here.
  // In a sheet the flow underneath stays: the sheet says the account could not be read instead of leaving.
  useEffect(() => {
    if (inSheet || state !== "guest" || redirected.current) return;
    redirected.current = true;
    const here = `/username${next ? `?next=${encodeURIComponent(next)}` : ""}`;
    router.replace(`/signin?next=${encodeURIComponent(here)}`);
  }, [inSheet, state, router, next]);

  // In a sheet, the registry's name for this owner (just claimed, or already theirs) goes back to the flow, once.
  useEffect(() => {
    if (!sheet || reported.current || state !== "ready" || !handle) return;
    reported.current = true;
    sheet.onClaimed(handle, submitted.current);
  }, [sheet, state, handle]);
  // The flow underneath does not close the sheet over a claim that is still being written: its answer would be lost.
  useEffect(() => { sheet?.onBusy?.(busy); }, [sheet, busy]);
  // Signed out or another account meanwhile (another tab, a session that ended): Home's popup is that account's only, so
  // it closes.
  useEffect(() => { if (sheet?.unnamed && state === "guest") sheet.onCancel(submitted.current); }, [sheet, state]);

  const name = cleanHandle(text);
  const valid = normalizedUsername(name);
  // Nothing shows until something is typed, while one or two allowed characters are still being typed,
  // or when the field holds the name already claimed (source).
  const typing = /^[a-z0-9_]{0,2}$/.test(name) || (handle !== null && name === handle);

  // "Available" and "taken" are read from the registry as the person types; the claim checks again.
  useEffect(() => {
    const request = ++lookup.current;
    if (state !== "required" || typing || !valid) { setAvailability(typing || state !== "required" ? "idle" : "invalid"); return; }
    setAvailability("checking");
    const timer = window.setTimeout(() => {
      if (isLocalPreview) { if (request === lookup.current) setAvailability("available"); return; }
      void checkUsernameAvailability(valid).then(result => {
        if (alive.current && request === lookup.current) setAvailability(result);
      }, () => { if (alive.current && request === lookup.current) setAvailability("unavailable"); });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [state, typing, valid]);

  async function claim(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (locked.current || uncertain || state !== "required") return;
    if (!valid) { setError("invalid"); return; }
    if (isLocalPreview) {
      try {
        window.localStorage.setItem(PREVIEW_USERNAME_KEY, valid);
        if (window.localStorage.getItem(PREVIEW_USERNAME_KEY) !== valid) throw new Error("Preview username could not be saved.");
      } catch { setError("failed"); return; }
      finish(valid);
      return;
    }
    const expected = owner.current;
    if (!expected) return;
    locked.current = true; setBusy(true); setError(null);
    sheet?.onBusy?.(true);
    submitted.current = true;
    const request = ++version.current;
    try {
      const result = await completeUsername(expected, valid).finally(() => {
        invalidateMoneyReads();
        // The @username Home and You keep (no longer money keys) is the one thing this write changes.
        invalidateCached(key => key === PRIVATE_KEYS.homeHandle || key === PRIVATE_KEYS.you);
      });
      if (!alive.current || request !== version.current || owner.current !== expected) return;
      if (result.ok && result.ownerId === expected && normalizedUsername(result.handle)) { track("sign_up", { method: "username" }); finish(result.handle, result.hash); }
      else if (!result.ok && result.code === "pending") { pendingHash.current = result.hash ?? null; setUncertain(true); }
      else if (!result.ok && (result.code === "invalid" || result.code === "taken" || result.code === "failed" || result.code === "passkey")) {
        setError(result.code);
        if (result.code === "taken") setAvailability("taken");
      } else setState("unavailable");
    } catch {
      // Transport failure cannot prove that registration was not submitted.
      if (alive.current && request === version.current && owner.current === expected) setUncertain(true);
    } finally {
      locked.current = false;
      if (alive.current && request === version.current) setBusy(false);
      sheet?.onBusy?.(false);
    }
  }

  // No "ready" screen (06b, removed 2026-11-16): a toast says it, and the claim goes back where it began.
  // `next` is set only when a screen asked for the claim (Receive), and that screen opens instead.
  // In a sheet, the "ready" state hands the name back (effect above) and the flow underneath stays.
  // Home's popup says it itself, with the transaction to check it by.
  function finish(claimed: string, transaction?: string) {
    setHandle(claimed); setText(claimed); setHash(transaction && /^[0-9a-f]{64}$/i.test(transaction) ? transaction : null); setState("ready"); setUncertain(false); pendingHash.current = null;
    if (!sheet?.Face) showToast(e("@{name} is yours", { name: claimed }));
    if (inSheet) return;
    if (next) router.replace(next);
    else back();
  }

  async function retry() {
    if (locked.current) return;
    locked.current = true; setBusy(true);
    sheet?.onBusy?.(true);
    const expected = owner.current;
    let sent: string | undefined;
    try {
      if (pendingHash.current) {
        const result = await checkSubmittedTransaction(pendingHash.current);
        if (!alive.current || owner.current !== expected) return;
        if (!result.ok && !("pending" in result && result.pending)) { setUncertain(false); pendingHash.current = null; }
        if (result.ok) sent = result.hash;
      }
      const confirmed = await check(true);
      if (confirmed?.status === "ready" && alive.current && owner.current === expected) { track("sign_up", { method: "username" }); finish(confirmed.handle, confirmed.handle === valid ? sent : undefined); }
    } catch {
      if (alive.current && owner.current === expected) setState("unavailable");
    } finally { locked.current = false; if (alive.current && owner.current === expected) setBusy(false); sheet?.onBusy?.(false); }
  }

  const hint = (tone: "error" | "ok" | undefined, words: string) =>
    <p id="username-hint" className={styles.hint} data-tone={tone} role={tone === "error" ? "alert" : undefined}>
      <RiInformationFill size={16} aria-hidden="true" /><span>{words}</span>
    </p>;
  const fieldHint = error ? hint("error", error === "taken" && valid ? e("@{name} is taken. Try another.", { name: valid }) : c[error])
    : typing ? hint(undefined, handle !== null && name === handle ? e("@{name} is your username.", { name }) : e("3 to 32 letters, numbers or underscores."))
    : availability === "invalid" || !valid ? hint("error", e("Use 3–32 letters, numbers or underscores."))
    : availability === "taken" ? hint("error", e("@{name} is taken. Try another.", { name: valid }))
    : availability === "available" ? hint("ok", e("@{name} is available", { name: valid }))
    : availability === "checking" ? hint(undefined, e("Checking @{name}…", { name: valid }))
    : hint(undefined, e("3 to 32 letters, numbers or underscores."));
  const canClaim = state === "required" && !uncertain && !busy && !!valid && !typing
    && (availability === "available" || availability === "unavailable");
  const recovering = uncertain || state === "unavailable" || state === "wallet_missing" || (inSheet && state === "guest");

  if (state === "guest" && !inSheet) return null;
  const lead = <p className={styles.lead} style={{ marginBottom: 12 }}>
    {requestedNext === "/receive" && !inSheet ? e("You need a username to receive money. People send to it by name.") : e("People send you money by this name.")}
    {" "}<span id="username-notice">{e("You can't change your username after you claim it.")}</span>
  </p>;
  const card = <div className={styles.card}>
        {recovering ? <>
          <p className={styles.status} role="alert">{uncertain ? c.pending : state === "wallet_missing" ? c.wallet : c.unavailable}</p>
          {state === "wallet_missing" && !uncertain
            ? <a className={`${styles.btn} ${styles.btnTint} ${styles.btnFull}`} style={{ marginTop: 12 }} href={`/wallet/setup?next=${encodeURIComponent("/username")}`}>{c.setup}</a>
            : <button type="button" className={`${styles.btn} ${styles.btnTint} ${styles.btnFull}`} style={{ marginTop: 12 }} disabled={busy} onClick={() => void retry()}>{c.retry}</button>}
        </> : state === "checking" || state === "idle" ? <p className={styles.status} role="status">{c.checking}</p> : <>
          <div className={styles.atField}>
            <span className={styles.at} aria-hidden="true">@</span>
            <input id="username" className={styles.input} aria-label={e("Username")} aria-describedby="username-notice username-hint"
              readOnly={state === "ready"} placeholder={e("username")} autoComplete="off" autoCapitalize="none" spellCheck={false}
              maxLength={33} disabled={busy} value={text.replace(/^@/, "")} aria-invalid={!typing && (availability === "taken" || availability === "invalid" || !!error)}
              onChange={event => { setText(event.target.value); setError(null); }} />
          </div>
          {fieldHint}
        </>}
      </div>;
  if (sheet?.Face) return <sheet.Face text={text} onText={value => { setText(value); setError(null); }}
    status={error ?? (typing ? "typing" : !valid ? "invalid" : availability === "idle" || availability === "unavailable" ? "unknown" : availability)}
    busy={busy} canClaim={canClaim} onSubmit={event => void claim(event)} onClose={() => sheet.onCancel(submitted.current)}
    recovery={recovering || state === "checking" || state === "idle" ? card : null}
    claimed={state === "ready" && handle ? { handle, hash } : null} />;
  if (sheet) return <form id="username-form" className={styles.sheetForm} data-testid="username-sheet" onSubmit={claim} aria-busy={busy || state === "checking"}>
    {lead}
    {card}
    <div className={styles.sheetActions}>
      <button type="submit" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnFull}`} disabled={!canClaim} aria-busy={busy || undefined}>
        {busy ? <span className={styles.spinner} aria-label={c.saving} /> : e("Claim")}</button>
      <button type="button" className={`${styles.btn} ${styles.btnSecondary} ${styles.btnFull}`} disabled={busy} onClick={() => sheet.onCancel(submitted.current)}>{e("Cancel")}</button>
    </div>
  </form>;
  const claimButton = <button type="submit" form="username-form" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!canClaim} aria-busy={busy || undefined}>
    {busy ? <span className={styles.spinner} aria-label={c.saving} /> : e("Claim")}
  </button>;
  const screen = <form id="username-form" className={styles.screen} data-pinned data-web-card={web ? "" : undefined} data-testid="username-screen" onSubmit={claim} aria-busy={busy || state === "checking"}>
    <header className={styles.header}>
      <button type="button" className={styles.back} aria-label={e("Back")} onClick={back}><RiArrowLeftSLine size={24} aria-hidden="true" /></button>
      <h1 className={styles.headerTitle}>{e("Choose a username")}</h1>
    </header>
    <div className={styles.shortBody}>
      {lead}
      {card}
      {web && <div className={styles.webActions}>{claimButton}</div>}
      <div className={styles.shortDoodle} aria-hidden="true">
        {/* The people doodle, as on the source's short screens. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div><img src="/prototype-causes/doodle-people.png" alt="" /></div>
      </div>
    </div>
    {!web && layer && createPortal(<div className={styles.ctaBar} data-dock>{claimButton}</div>, layer)}
  </form>;
  // The web version on a computer: the same screen as a card on Sign in's stage, Claim right under the field.
  return web ? <WebEntryCard>{screen}</WebEntryCard> : screen;
}
