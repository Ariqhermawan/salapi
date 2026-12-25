"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiArrowRightSLine, RiStairsLine, RiTimeLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { WebColumn } from "@/components/WebView";
import { Ico } from "@/components/ui/kit";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { causeV1DraftReturnPath } from "@/lib/cause-v1-route";
import {
  CAUSE_KYC_APPLICANT_TYPES, KYC_LIVE as LIVE, furthestIdentityCheck, readIdentityCheck, type IdentityApplicant, type IdentityStatus,
} from "@/lib/cause-v2-manage";
import { DELETE_ACCOUNT_EMAIL as SUPPORT_EMAIL } from "@/lib/i18n/account-delete";
import { accountCopy, accountText, type AccountCopyKey } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { useGrowingPoll } from "@/lib/ui/useGrowingPoll";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import type { DiditStartCode } from "@/lib/server/diditKyc";
import styles from "./KycTierRevamp.module.css";

type CheckId = "identity" | "selfie" | "registration" | "representative";

const DIDIT_ORIGIN = "https://verify.didit.me";
// The two pages Didit asks an app to link before its camera opens (docs.didit.me, web redirect).
const DIDIT_PRIVACY = "https://didit.me/terms/verification-privacy-notice";
const DIDIT_TERMS = "https://didit.me/terms/identity-verification";
/** Why a check could not start: every code of the session route, with its words (`approved` shows the result instead). `auth` is a 401. */
const REFUSED = {
  auth: "kycSignInRequired", not_configured: "kycNotConfigured", too_many: "kycTooMany", no_credit: "kycNoCredit", unavailable: "kycUnavailable",
} as const satisfies Record<"auth" | Exclude<DiditStartCode, "approved">, AccountCopyKey>;
type Refused = keyof typeof REFUSED;
/** Back from Didit, the result can take a few seconds. Until this many reads, the screen waits rather than say "not finished". */
const READS_BEFORE_UNFINISHED = 3;

const PAINTS = /^(IMG|svg|INPUT|TEXTAREA|BUTTON|SELECT|VIDEO|CANVAS)$/;

function visibleSpans(screen: HTMLElement, self: HTMLElement): [number, number][] {
  const box = screen.getBoundingClientRect();
  const spans: [number, number][] = [];
  for (const element of screen.querySelectorAll<HTMLElement>("*")) {
    if (self.contains(element) || (element.closest("svg") && element.tagName !== "svg")) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    let paints = PAINTS.test(element.tagName) || [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());
    if (!paints) {
      if (rect.height >= box.height * 0.6 && rect.width >= box.width * 0.9) continue;
      const style = getComputedStyle(element);
      paints = !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(style.backgroundColor) || style.backgroundImage !== "none"
        || style.boxShadow !== "none" || (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== "none");
    }
    if (paints && getComputedStyle(element).visibility !== "hidden") spans.push([rect.top, rect.bottom]);
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

const checksByKind: Record<IdentityApplicant, CheckId[]> = {
  individual: ["identity", "selfie"],
  company: ["registration", "representative"],
};
const checkCopy: Record<CheckId, { title: AccountCopyKey; body: AccountCopyKey }> = {
  identity: { title: "identityDocument", body: "identityDocumentBody" },
  selfie: { title: "selfie", body: "selfieBody" },
  registration: { title: "registration", body: "registrationBody" },
  representative: { title: "representative", body: "representativeBody" },
};
/** The screens that open the check and take the person back when it ends: Limits, and a Cause's payout or claim. */
export function kycFlowReturnPath(value: string | null): string | null {
  if (value === "/you/tiers") return value;
  return value && /^\/manage\/v[12]-[1-9]\d{0,19}\/(?:release|payout|claim)$/.test(value) ? value : null;
}

/** Whether this browser holds a signed-in session, read locally with no request. */
async function hasSession(): Promise<boolean> {
  if (!supabaseConfigured()) return true;
  // The auth cookie, not getSession(): that answers null when a refresh merely failed (no network yet), which is no verdict.
  return hasAuthCookie();
}

/** This screen's path and query for Didit's callback, without the markers of an earlier return. */
function diditReturnPath(): string {
  const here = new URL(window.location.href);
  for (const name of ["didit", "applicantType", "verificationSessionId", "status"]) here.searchParams.delete(name);
  return `${here.pathname}${here.search}`;
}

/** `connected`: the server holds Didit's keys (the page's kycReady()). Without them the screen says so. */
export default function KycTierScreen({ connected = true }: { connected?: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A cold open goes back to Limits, where the check is offered (source Verify63, `useBack('/you/tiers')`).
  const goBack = useGoBack("/you/tiers");
  const exitFlow = useExitFlow();
  const { locale } = useT();
  const c = useMemo(() => accountCopy(locale), [locale]);
  const p = useMemo(() => accountParityCopy(locale), [locale]);
  const draftReturn = causeV1DraftReturnPath(searchParams.get("returnTo"));
  // Opened from Limits, a cause's payout or its claim, the check ends back there (source Verify63, comment 63).
  const flowReturn = draftReturn ? null : kycFlowReturnPath(searchParams.get("returnTo"));
  const returnTo = draftReturn ?? flowReturn;
  const asked = CAUSE_KYC_APPLICANT_TYPES.find(type => type === searchParams.get("applicantType"));
  const doodleRef = useRef<HTMLSpanElement>(null);
  const [kind, setKind] = useState<IdentityApplicant>(asked ?? "individual");
  // The kind the URL or a tap chose. Opened without one (Limits, Create, Manage), the first answer chooses it.
  const chosenKind = useRef<IdentityApplicant | null>(asked ?? null);
  // Back from Didit's own page (a redirect): resume at the hand-off and wait for the result of that check.
  const returned = searchParams.get("didit") === "return" && kind === asked;
  const [acknowledged, setAcknowledged] = useState<CheckId[]>([]);
  const [chosen, setChosen] = useState<"prepare" | "handoff" | null>(null);
  // Kept with its kind, so an answer that lands after the other kind was picked is never drawn as that one's.
  const [answered, setAnswered] = useState<{ kind: IdentityApplicant; status: IdentityStatus; canContinue?: boolean } | null>(null);
  const status = answered?.kind === kind ? answered.status : null;
  const [failure, setFailure] = useState<"auth" | "unavailable" | null>(null);
  const [reads, setReads] = useState(0);
  const [refused, setRefused] = useState<Refused | null>(null);
  const [starting, setStarting] = useState(false);

  const checks = checksByKind[kind];
  // Someone who began goes on at the hand-off, without the list of what to prepare.
  const canContinue = answered?.kind === kind && answered.canContinue === true;
  const stage = chosen ?? (returned || canContinue ? "handoff" : "prepare");
  const ready = checks.every((id) => acknowledged.includes(id));
  // Every answer but "not started" is the step-3 result, a check still under review too (source Verify63).
  const outcome = status && status !== "not_started" ? status : null;
  const unread = failure === "unavailable" && !status;
  // The phone that scanned Didit's QR code lands here too, without this account's session.
  const otherDevice = returned && failure === "auth";
  const waiting = returned && stage === "handoff" && !outcome && !failure && reads < READS_BEFORE_UNFINISHED;
  const loading = !status && !failure && !waiting;
  const step = outcome || otherDevice || waiting ? 3 : stage === "handoff" ? 2 : 1;
  const stepName = step === 1 ? c.prepare : step === 2 ? c.providerReview : c.result;
  const stepLabel = accountText(locale, "kycStep", { step, total: 3 });

  const read = useCallback(async (saved = false, signal?: AbortSignal) => {
    // No session on this device: the guest state, without a status call that can only answer 401.
    const signedIn = await hasSession();
    const wanted = chosenKind.current;
    const check = furthestIdentityCheck(await Promise.all((wanted ? [wanted] : CAUSE_KYC_APPLICANT_TYPES).map(async type =>
      ({ kind: type, canContinue: false, ...(signedIn ? await readIdentityCheck(type, { saved, signal }) : { status: "guest" as const }) }))));
    const answer = check.status;
    // A kind tapped while this was on its way is never overruled by it.
    if (signal?.aborted || chosenKind.current !== wanted) return null;
    // Just back from Didit, an older "not started" or "try again" on record is not this check's result.
    if (saved && returned && (answer === "not_started" || answer === "retry" || answer === "rejected")) return answer;
    if (answer === "guest") setFailure("auth");
    // An answer already on the screen stays when a later read fails; the saved one failing leaves it to the live one.
    else if (answer === "unavailable") { if (!saved) setFailure("unavailable"); }
    else {
      setFailure(null);
      setAnswered({ kind: check.kind, status: answer, canContinue: check.canContinue });
      chosenKind.current = check.kind;
      // The organization's check is the furthest along: it shows now, and the reads start over for it.
      if (check.kind !== kind) { setKind(check.kind); return null; }
    }
    if (!saved) setReads((count) => count + 1);
    return answer;
  }, [kind, returned]);

  // What Salapi already knows shows at once; then Didit is asked, unless there is nothing left to learn.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const saved = await read(true, controller.signal);
      if (saved && saved !== "approved" && saved !== "guest") await read(false, controller.signal);
    })();
    return () => controller.abort();
  }, [read]);
  useGrowingPoll(read, status === "pending" || (returned && status === "not_started"));

  useLayoutEffect(() => {
    const doodle = doodleRef.current;
    const screen = doodle?.closest<HTMLElement>("[data-kyc-screen]");
    if (!doodle || !screen) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      doodle.hidden = true;
      if (screen.scrollHeight > screen.clientHeight + 1) return;
      const box = screen.getBoundingClientRect();
      const scale = box.height / screen.offsetHeight || 1;
      const screenStyle = getComputedStyle(screen);
      const top = box.top + parseFloat(screenStyle.paddingTop) * scale;
      const phone = screen.closest(".phone");
      const pinned = [...(phone?.querySelectorAll<HTMLElement>(".cta-bar, .tab") ?? [])]
        .map((element) => element.getBoundingClientRect().top).filter((y) => y > box.top);
      const indicator = phone?.querySelector<HTMLElement>(".home-indicator")?.getBoundingClientRect();
      const edge = pinned.length ? Math.min(...pinned)
        : indicator && indicator.height > 0 ? indicator.top
          : box.bottom - parseFloat(screenStyle.paddingBottom) * scale;
      const bottom = edge - 12 * scale;
      let end = top;
      let gap: [number, number] = [top, top];
      for (const [start, finish] of visibleSpans(screen, doodle)) {
        const from = Math.min(start, bottom);
        if (from - end > gap[1] - gap[0]) gap = [end, from];
        if (finish > end) end = Math.min(finish, bottom);
      }
      if (bottom - end > gap[1] - gap[0]) gap = [end, bottom];
      const room = (gap[1] - gap[0]) / scale;
      if (room < 130) return;
      const full = Math.floor(Math.min(280, screen.clientWidth - 64));
      const under = full + 32 > room && gap[1] >= bottom - 1;
      const side = under ? full : Math.floor(Math.min(full, room - 32));
      doodle.hidden = false;
      const host = (doodle.offsetParent as HTMLElement | null) ?? screen;
      const hostRect = host.getBoundingClientRect();
      const y = (value: number) => (value - hostRect.top) / scale - host.clientTop + (host === screen ? screen.scrollTop : 0);
      const start = under ? y(gap[0]) + 16 : y((gap[0] + gap[1]) / 2) - side / 2;
      const fade = y(edge) - start;
      doodle.style.setProperty("--side", `${side}px`);
      doodle.style.width = `${side}px`;
      doodle.style.height = `${under ? y(box.bottom) - start : side}px`;
      doodle.style.left = `${(box.left + box.width / 2 - hostRect.left) / scale - host.clientLeft - side / 2}px`;
      doodle.style.top = `${start}px`;
      doodle.style.maskImage = doodle.style.webkitMaskImage = under
        ? `linear-gradient(to bottom, #000 ${Math.max(0, fade - Math.min(90, room / 2))}px, transparent ${fade + 14}px)`
        : "";
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(fit); };
    fit();
    const later = [window.setTimeout(soon, 350), window.setTimeout(soon, 1_200)];
    const sizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(soon);
    sizeObserver?.observe(screen);
    const contentObserver = new MutationObserver(soon);
    contentObserver.observe(screen, { childList: true, subtree: true, characterData: true });
    return () => {
      later.forEach(window.clearTimeout);
      if (frame) cancelAnimationFrame(frame);
      sizeObserver?.disconnect();
      contentObserver.disconnect();
    };
  }, [step, loading, unread]);

  const startVerification = async () => {
    if (starting) return;
    setStarting(true);
    setRefused(null);
    let reason: Refused = "unavailable";
    try {
      const response = await fetch("/api/verification/didit/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        cache: "no-store",
        body: JSON.stringify({ applicantType: kind, language: locale, returnPath: diditReturnPath() }),
      });
      const body = await response.json().catch(() => null) as { ok?: unknown; url?: unknown; code?: unknown } | null;
      if (response.ok && body?.ok === true && typeof body.url === "string" && body.url.startsWith(`${DIDIT_ORIGIN}/`)) {
        // A full-page redirect: Didit's own page owns the camera, and its callback brings the browser back here.
        window.location.assign(body.url);
        return;
      }
      // Passed meanwhile, on another device or in another tab: there is nothing to start.
      if (body?.code === "approved") { await read(); setStarting(false); return; }
      if (response.status === 401) reason = "auth";
      else if (typeof body?.code === "string" && Object.hasOwn(REFUSED, body.code)) reason = body.code as Refused;
    } catch { /* No answer at all: the words for "couldn't reach". */ }
    setRefused(reason);
    setStarting(false);
  };

  // Back from Didit with the browser's Back button, the page can come from the back-forward cache mid-"Connecting".
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => { if (event.persisted) { setStarting(false); void read(); } };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, [read]);

  const back = () => {
    // Step 2 goes back to step 1, as in the source (Verify63); the check itself is left from step 1 or its result.
    if (step === 2) { setChosen("prepare"); setAcknowledged(checks); setRefused(null); return; }
    // Back to the screen that asked for the check (Create, Manage payout): pop to it rather than stack it again.
    if (returnTo) { exitFlow(FLOW_EXITS.verify(returnTo), { refresh: true }); return; }
    goBack();
  };
  const signIn = () => {
    const next = `${window.location.pathname}${window.location.search}`;
    router.push(`/signin?next=${encodeURIComponent(next)}`);
  };
  const done = () => exitFlow(FLOW_EXITS.verify(returnTo ?? "/you"), { refresh: true });
  const selectKind = (next: IdentityApplicant) => {
    chosenKind.current = next;
    if (next === kind) return;
    setKind(next);
    setAcknowledged([]);
    setChosen(null);
    setFailure(null);
    setRefused(null);
  };
  const toggleCheck = (id: CheckId) => setAcknowledged((current) =>
    current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const guest = failure === "auth" || refused === "auth";
  const message = otherDevice || loading ? null : guest ? c.kycSignInRequired : refused ? c[REFUSED[refused]]
    : unread ? connected ? c.kycUnreadable : c.kycNotConfigured : null;
  const result = waiting ? { title: c.kycCheckingResult, body: c.kycCheckingResultBody }
    : otherDevice ? { title: c.kycOtherDevice, body: c.kycOtherDeviceBody }
      : outcome === "pending" ? { title: c.underReview, body: c.kycPendingBody }
        : outcome === "approved" ? { title: LIVE ? c.kycApproved : c.kycApprovedTest, body: c.kycApprovedBody }
          : outcome === "retry" ? { title: c.retryRequired, body: c.kycRetryBody }
            : outcome === "rejected" ? { title: c.notApproved, body: c.kycRejectedBody } : null;
  const doneLabel = draftReturn ? c.kycReturnToDraft : flowReturn === "/you/tiers" ? c.kycBackLimits : flowReturn ? c.kycBackCause : c.kycBackProfile;

  return <WebColumn className={styles.stage}><div className={styles.screen} data-kyc-screen="true" data-web-wide="">
    <header className={styles.top}>
      <button type="button" onClick={back} className={styles.back} aria-label={c.back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <div className={styles.header}>
        <h1>{c.verifyIdentity}</h1>
        <p>{!connected ? c.kycOff : LIVE ? c.kycHeader : c.kycHeaderTest}</p>
      </div>
    </header>

    <div className={styles.stepBar} role="group" aria-label={`${stepLabel}: ${stepName}`}>
      <div><span>{stepLabel}</span><span>{stepName}</span></div>
      <div className={styles.progress} aria-hidden="true">{[1, 2, 3].map((item) => <span key={item} data-on={item <= step} />)}</div>
    </div>

    {message ? <div className={styles.alert} role="alert">
      <p>{message}</p>
      {guest ? <button type="button" onClick={signIn}>{c.kycSignIn}</button>
        : unread && connected ? <button type="button" onClick={() => void read()}>{c.kycTryAgain}</button> : null}
    </div> : null}

    {/* The first answer is on its way: the shape of a card, so a result never replaces a checklist someone started to read. */}
    {loading ? <section className={styles.checklist} role="status" aria-busy="true">
      <span className="sr-only">{c.kycCheckingStatus}</span>
      <SkeletonLine width="52%" height={22} /><SkeletonLine height={14} /><SkeletonLine width="78%" height={14} />
    </section> : null}

    {step === 1 && !loading && !unread ? <>
      <div className={styles.kindPicker} role="group" aria-label={c.applicantType}>
        <button type="button" className={styles.individual} aria-pressed={kind === "individual"} onClick={() => selectKind("individual")}>
          <span><strong>{c.individual}</strong><small>{c.verifyPerson}</small></span>
        </button>
        <button type="button" className={styles.ngo} aria-pressed={kind === "company"} onClick={() => selectKind("company")}>
          <span><strong>{c.ngo}</strong><small>{c.verifyOrganization}</small></span>
        </button>
      </div>
      <section className={`${styles.checklist} ${kind === "company" ? styles.ngoChecklist : ""}`}>
        <h2>{c.beforeBegin}</h2>
        <p>{kind === "company" ? c.kycNeedCompany : c.kycNeed}</p>
        <div className={styles.checks}>
          {checks.map((id) => <button key={id} type="button" role="checkbox" aria-checked={acknowledged.includes(id)} className={styles.checkRow} disabled={failure === "auth"} onClick={() => toggleCheck(id)}>
            <span className={styles.checkBox} aria-hidden="true" />
            <span><strong>{c[checkCopy[id].title]}</strong><small>{c[checkCopy[id].body]}</small></span>
          </button>)}
        </div>
      </section>
      {/* A guest is asked to sign in first (source: Gated); the check cannot start without an account. */}
      <button type="button" className={styles.primary} disabled={!ready || failure === "auth"} onClick={() => setChosen("handoff")}>
        {c.continueAction}
      </button>
      <span ref={doodleRef} className={styles.roomDoodle} aria-hidden="true" hidden><Image src="/prototype-causes/doodle-people.png" alt="" width={280} height={280} priority unoptimized /></span>
    </> : null}

    {step === 2 ? <>
      {returned || canContinue ? <p className={styles.statusMessage} role="status">{c.kycUnfinished}</p> : null}
      {/* Verify63's "What you send", before the provider step: the parts the check asks for, captured
          on Didit's own page. Nothing is captured or sent by this screen. */}
      <section className={styles.sent} aria-label={p.whatYouSend}>
        <h2>{p.whatYouSend}</h2>
        <dl>
          <div><dt>{p.sendDocument}</dt><dd>{kind === "company" ? p.sendCompanyDocument : p.sendDocumentValue}</dd></div>
          <div><dt>{kind === "company" ? p.sendRepresentative : p.sendSelfie}</dt><dd>{kind === "company" ? p.sendRepresentativeValue : p.sendSelfieValue}</dd></div>
        </dl>
      </section>
      <section className={styles.handoff} aria-label={c.kycHandoff}>
        <div>
          <h2>{c.kycHandoff}</h2>
          {connected && LIVE ? null : <span className={styles.notConnected}>{connected ? c.kycTestMode : c.notConnected}</span>}
          <p>{c.kycDocumentDisclosure}</p>
          <p className={styles.onComputer}>{c.kycOnComputer}</p>
          <p className={styles.links}>{c.kycReadFirst}{" "}
            <a href={DIDIT_PRIVACY} target="_blank" rel="noopener noreferrer">{c.kycDiditPrivacy}</a>{" "}
            <a href={DIDIT_TERMS} target="_blank" rel="noopener noreferrer">{c.kycDiditTerms}</a>
          </p>
        </div>
      </section>
      <button type="button" className={styles.primary} disabled={starting} onClick={() => void startVerification()}>
        {starting ? c.kycConnecting : c.kycOpen}
      </button>
      <button type="button" className={styles.secondary} onClick={back}>{c.back}</button>
    </> : null}

    {result ? <section className={styles.outcome} role="status" data-status={outcome ?? (otherDevice ? "done" : "waiting")}>
      <span className={styles.outcomeIcon} aria-hidden="true">{outcome === "approved" || otherDevice ? Ico.check({ size: 28, c: "#2563eb" }) : outcome === "retry" ? Ico.refresh({ size: 28, c: "var(--sl-warning)" }) : outcome === "rejected" ? Ico.x({ size: 28, c: "var(--sl-danger)" }) : <RiTimeLine size={28} />}</span>
      <h2>{result.title}</h2>
      <p>{result.body}</p>
      {/* An organization's check can wait for its people: say so, and let this person open their part again. */}
      {outcome === "pending" && canContinue && kind === "company" ? <p>{c.kycPendingCompany}</p> : null}
      {outcome && returnTo !== "/you/tiers" ? <button type="button" className={styles.tierRow} onClick={() => router.push("/you/tiers")}>
        <span className={styles.tierIcon} aria-hidden="true"><RiStairsLine size={20} /></span>
        <span className={styles.tierCopy}><strong>{p.tierLadder}</strong><small>{p.tierLadderSub}</small></span>
        <RiArrowRightSLine size={20} aria-hidden="true" />
      </button> : null}
      {outcome === "retry" ? <button type="button" className={styles.primary} disabled={starting} onClick={() => void startVerification()}>{starting ? c.kycConnecting : c.kycTryAgain}</button> : null}
      {outcome === "pending" && canContinue ? <button type="button" className={styles.secondary} disabled={starting} onClick={() => void startVerification()}>{starting ? c.kycConnecting : c.kycOpenAgain}</button> : null}
      {outcome === "rejected" ? <a className={styles.secondary} href={`mailto:${SUPPORT_EMAIL}`}>{c.kycWrite}</a> : null}
      {/* Who did not pass, or still waits, can have the other kind checked instead: their organization, or themselves. */}
      {outcome && outcome !== "approved" ? <button type="button" className={styles.secondary} disabled={starting} onClick={() => selectKind(kind === "individual" ? "company" : "individual")}>{kind === "individual" ? c.verifyOrganization : c.verifyPerson}</button> : null}
      {otherDevice ? <button type="button" className={styles.secondary} onClick={signIn}>{c.kycSignIn}</button> : null}
      {outcome ? <button type="button" className={outcome === "approved" ? styles.primary : styles.secondary} onClick={done}>{doneLabel}</button> : null}
    </section> : null}

    {step !== 1 ? <footer className={styles.footer}><span>{LIVE ? c.kycLiveFooter : c.kycSandboxWarning}</span></footer> : null}
  </div></WebColumn>;
}
