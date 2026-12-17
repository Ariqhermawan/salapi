"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import SumsubWebSdk from "@sumsub/websdk-react";
import type { ErrorHandler, MessageHandler } from "@sumsub/websdk";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiArrowRightSLine, RiStairsLine, RiTimeLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { Ico } from "@/components/ui/kit";
import { causeV1DraftReturnPath } from "@/lib/cause-v1-route";
import { accountCopy, accountText, type AccountCopyKey } from "@/lib/i18n/revamp-account";
import { accountParityCopy } from "@/lib/i18n/account-parity";
import { shellCopy } from "@/lib/i18n/app-shell";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import styles from "./KycTierRevamp.module.css";

type ApplicantKind = "individual" | "company";
type Status = "not_started" | "pending" | "approved" | "retry" | "rejected";
type CheckId = "identity" | "selfie" | "registration" | "representative";
type Failure = "auth" | "unavailable" | "not_configured";

// Sumsub unless `NEXT_PUBLIC_KYC_PROVIDER=didit` (local Didit Sandbox, see `lib/kyc-provider.ts`). Next inlines it.
const PROVIDER: "sumsub" | "didit" = process.env.NEXT_PUBLIC_KYC_PROVIDER === "didit" ? "didit" : "sumsub";
// Didit live (`NEXT_PUBLIC_DIDIT_ENVIRONMENT=live`, local only): Didit reviews a real ID and selfie, so the Sandbox lines
// would be untrue. Salapi itself stays on Stellar Testnet, so nothing here claims a tier change or real money.
const DIDIT_LIVE = PROVIDER === "didit" && process.env.NEXT_PUBLIC_DIDIT_ENVIRONMENT === "live";
const LOCALE_INDEX = { en: 0, tl: 1, id: 2, vi: 3 } as const;
const DIDIT_LIVE_COPY: Partial<Record<AccountCopyKey, readonly [string, string, string, string]>> = {
  sumsubSandbox: ["Didit · live check", "Didit · live check", "Didit · pemeriksaan sungguhan", "Didit · kiểm tra thật"],
  kycSandboxConnected: ["LIVE CHECK", "LIVE CHECK", "PEMERIKSAAN SUNGGUHAN", "KIỂM TRA THẬT"],
  kycNotConfigured: ["Didit live checks are not configured for this environment yet.", "Hindi pa naka-set up ang Didit live check sa environment na ito.", "Pemeriksaan Didit sungguhan belum diatur untuk environment ini.", "Kiểm tra Didit thật chưa được thiết lập cho môi trường này."],
  kycSandboxWarning: ["Didit reviews your real ID and selfie. Salapi still runs on Stellar Testnet, so a pass does not change your account tier.", "Sinusuri ng Didit ang totoong ID at selfie mo. Nasa Stellar Testnet pa rin ang Salapi, kaya hindi nito binabago ang account tier mo.", "Didit memeriksa kartu identitas dan selfie aslimu. Salapi masih berjalan di Stellar Testnet, jadi hasil lolos tidak mengubah level akunmu.", "Didit kiểm tra giấy tờ và ảnh selfie thật của bạn. Salapi vẫn chạy trên Stellar Testnet nên kết quả đạt không thay đổi cấp tài khoản của bạn."],
  kycSandboxFooter: ["Live identity check · Salapi runs on Stellar Testnet. No real money moves.", "Live identity check · Nasa Stellar Testnet ang Salapi. Walang totoong pera na gumagalaw.", "Pemeriksaan identitas sungguhan · Salapi berjalan di Stellar Testnet. Tidak ada uang sungguhan yang berpindah.", "Kiểm tra danh tính thật · Salapi chạy trên Stellar Testnet. Không có tiền thật được chuyển."],
  kycSandboxApproved: ["Identity check approved", "Approved ang identity check", "Pemeriksaan identitas disetujui", "Kiểm tra danh tính đã được duyệt"],
  kycSandboxResult: ["Didit approved your ID and selfie. Salapi runs on Stellar Testnet, so this does not change your account tier or move real money.", "In-approve ng Didit ang ID at selfie mo. Nasa Stellar Testnet ang Salapi, kaya hindi nito binabago ang account tier mo o naglilipat ng totoong pera.", "Didit menyetujui kartu identitas dan selfie-mu. Salapi berjalan di Stellar Testnet, jadi ini tidak mengubah level akunmu atau memindahkan uang sungguhan.", "Didit đã duyệt giấy tờ và ảnh selfie của bạn. Salapi chạy trên Stellar Testnet nên việc này không thay đổi cấp tài khoản hay chuyển tiền thật."],
  kycRejectedBody: ["Didit did not approve this check. Contact support if you think this is an error.", "Hindi in-approve ng Didit ang check na ito. Mag-message sa support kung sa tingin mo ay mali ito.", "Didit tidak menyetujui pemeriksaan ini. Hubungi dukungan kalau menurutmu ini keliru.", "Didit không duyệt lần kiểm tra này. Liên hệ hỗ trợ nếu bạn cho rằng đây là nhầm lẫn."],
  identityDocumentBody: ["A government-issued ID, photographed in the Didit step.", "Government-issued ID, kukunan sa Didit step.", "Kartu identitas resmi, difoto di langkah Didit.", "Giấy tờ tùy thân do nhà nước cấp, chụp ở bước Didit."],
  selfieBody: ["A face match in the Didit step.", "Face match sa Didit step.", "Pencocokan wajah di langkah Didit.", "Đối chiếu khuôn mặt ở bước Didit."],
  registrationBody: ["A registration document, photographed in the Didit step.", "Registration document, kukunan sa Didit step.", "Dokumen pendaftaran, difoto di langkah Didit.", "Giấy đăng ký, chụp ở bước Didit."],
  representativeBody: ["A check of the person who signs, in the Didit step.", "Check sa taong pipirma, sa Didit step.", "Pengecekan orang yang tanda tangan, di langkah Didit.", "Kiểm tra người ký, ở bước Didit."],
};
const DIDIT_ORIGIN = "https://verify.didit.me";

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

const checksByKind: Record<ApplicantKind, CheckId[]> = {
  individual: ["identity", "selfie"],
  company: ["registration", "representative"],
};
const checkCopy: Record<CheckId, { title: AccountCopyKey; body: AccountCopyKey }> = {
  identity: { title: "identityDocument", body: "identityDocumentBody" },
  selfie: { title: "selfie", body: "selfieBody" },
  registration: { title: "registration", body: "registrationBody" },
  representative: { title: "representative", body: "representativeBody" },
};
// Verify63: a submitted check that is still under review is the step-3 result, as each final one is.
const terminalStatuses: Status[] = ["pending", "approved", "retry", "rejected"];
const validStatus = (value: unknown): value is Status =>
  value === "not_started" || value === "pending" || value === "approved" || value === "retry" || value === "rejected";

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

export default function KycTierScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A cold open goes back to Limits, where the check is offered (source Verify63, `useBack('/you/tiers')`).
  const goBack = useGoBack("/you/tiers");
  const exitFlow = useExitFlow();
  const { locale } = useT();
  // The provider's name is the same in all four languages, so the Didit copy is the Sumsub copy with the name swapped.
  const c = useMemo(() => {
    const copy = accountCopy(locale);
    if (PROVIDER !== "didit") return copy;
    const didit = Object.fromEntries(Object.entries(copy).map(([key, text]) => [key, typeof text === "string" ? text.replaceAll("Sumsub", "Didit") : text])) as typeof copy;
    if (!DIDIT_LIVE) return didit;
    const index = LOCALE_INDEX[locale as keyof typeof LOCALE_INDEX] ?? 0;
    return { ...didit, ...Object.fromEntries(Object.entries(DIDIT_LIVE_COPY).map(([key, texts]) => [key, texts![index]])) } as typeof copy;
  }, [locale]);
  const p = useMemo(() => {
    const copy = accountParityCopy(locale);
    return PROVIDER === "didit"
      ? Object.fromEntries(Object.entries(copy).map(([key, text]) => [key, typeof text === "string" ? text.replaceAll("Sumsub", "Didit") : text])) as typeof copy
      : copy;
  }, [locale]);
  const draftReturn = causeV1DraftReturnPath(searchParams.get("returnTo"));
  // Opened from Limits, a cause's payout or its claim, the check ends back there (source Verify63, comment 63).
  const flowReturn = draftReturn ? null : kycFlowReturnPath(searchParams.get("returnTo"));
  const returnTo = draftReturn ?? flowReturn;
  // Back from Didit's hosted page (a redirect, not a frame): resume at the hand-off and read the result.
  const diditReturn = PROVIDER === "didit" && searchParams.get("didit") === "return";
  const doodleRef = useRef<HTMLSpanElement>(null);
  const [kind, setKind] = useState<ApplicantKind>(diditReturn && searchParams.get("applicantType") === "company" ? "company" : "individual");
  const [acknowledged, setAcknowledged] = useState<CheckId[]>(() => diditReturn ? [...checksByKind[searchParams.get("applicantType") === "company" ? "company" : "individual"]] : []);
  const [stage, setStage] = useState<"prepare" | "handoff">(diditReturn ? "handoff" : "prepare");
  const [status, setStatus] = useState<Status | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [startError, setStartError] = useState<Failure | null>(null);
  const [starting, setStarting] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [sdkKey, setSdkKey] = useState(0);
  const [submitted, setSubmitted] = useState(diditReturn);
  const [sdkError, setSdkError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const checks = checksByKind[kind];
  const ready = checks.every((id) => acknowledged.includes(id));
  const step = retrying ? 2 : terminalStatuses.includes(status as Status) ? 3
    : stage === "handoff" ? 2 : 1;
  const stepName = step === 1 ? c.prepare : step === 2 ? c.providerReview : c.result;
  const stepLabel = accountText(locale, "kycStep", { step, total: 3 });

  const readStatus = useCallback(async (applicantType: ApplicantKind, signal?: AbortSignal) => {
    try {
      // No session on this device: the guest state, without a status call that can only answer 401.
      if (!await hasSession()) { setFailure("auth"); return null; }
      const response = await fetch(`/api/verification/${PROVIDER}/status?applicantType=${applicantType}`, {
        cache: "no-store",
        signal,
      });
      const body = await response.json().catch(() => null) as { ok?: boolean; status?: unknown } | null;
      if (!response.ok || !body?.ok || !validStatus(body.status)) {
        setFailure(response.status === 401 ? "auth" : "unavailable");
        return null;
      }
      setFailure(null);
      setStatus(body.status);
      if (body.status !== "retry") setRetrying(false);
      return body.status;
    } catch {
      if (!signal?.aborted) setFailure("unavailable");
      return null;
    } finally {
      if (!signal?.aborted) setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => readStatus(kind, controller.signal));
    return () => controller.abort();
  }, [kind, readStatus]);

  useEffect(() => {
    if (status !== "pending" && !(submitted && status === "not_started")) return;
    let polls = 0;
    const timer = window.setInterval(() => {
      polls += 1;
      if (polls > (PROVIDER === "didit" ? 120 : 24)) {
        window.clearInterval(timer);
        return;
      }
      void readStatus(kind);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [kind, readStatus, status, submitted]);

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
  }, []);

  // Sumsub answers a WebSDK access token, framed below; Didit a hosted session link the browser is sent to.
  const requestAccessToken = useCallback(async (applicantType: ApplicantKind) => {
    const didit = PROVIDER === "didit";
    const response = await fetch(didit ? "/api/verification/didit/session" : "/api/verification/sumsub/access-token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      cache: "no-store",
      body: JSON.stringify(didit ? { applicantType, language: locale, returnPath: diditReturnPath() } : { applicantType }),
    });
    const body = await response.json().catch(() => null) as { ok?: boolean; accessToken?: unknown; url?: unknown } | null;
    const handle = didit ? body?.url : body?.accessToken;
    const valid = typeof handle === "string" && handle.length > 0 && (!didit || handle.startsWith(`${DIDIT_ORIGIN}/`));
    if (!response.ok || !body?.ok || !valid) {
      const reason: Failure = response.status === 401 ? "auth" : response.status === 503 ? "not_configured" : "unavailable";
      throw Object.assign(new Error("KYC Sandbox session unavailable"), { reason });
    }
    return handle;
  }, [locale]);

  const startVerification = useCallback(async () => {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    setSdkError(false);
    try {
      const token = await requestAccessToken(kind);
      if (PROVIDER === "didit") {
        // A full-page redirect: Didit's own page owns the camera, and its callback brings the browser back here.
        window.location.assign(token);
        return;
      }
      setAccessToken(token);
      setSdkKey((key) => key + 1);
      setStarting(false);
    } catch (error) {
      const reason = error && typeof error === "object" && "reason" in error
        ? error.reason : "unavailable";
      setStartError(reason === "auth" || reason === "not_configured" ? reason : "unavailable");
      setStarting(false);
    }
  }, [kind, requestAccessToken, starting]);

  // Back from Didit with the browser's Back button, the page can come from the back-forward cache mid-"Connecting".
  useEffect(() => {
    if (PROVIDER !== "didit") return;
    const restored = (event: PageTransitionEvent) => { if (event.persisted) setStarting(false); };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  const expirationHandler = useCallback(() => requestAccessToken(kind), [kind, requestAccessToken]);
  const onMessage: MessageHandler = useCallback((type) => {
    if (type === "idCheck.onApplicantSubmitted" || type === "idCheck.onApplicantStatusChanged" || type === "idCheck.applicantStatus") {
      setSubmitted(true);
      void readStatus(kind);
    }
  }, [kind, readStatus]);
  const onError: ErrorHandler = useCallback(() => setSdkError(true), []);

  const back = () => {
    // Back to the screen that asked for the check (Create, Manage payout): pop to it rather than stack it again.
    if (returnTo) { exitFlow(FLOW_EXITS.verify(returnTo), { refresh: true }); return; }
    goBack();
  };
  const signIn = () => {
    const next = `${window.location.pathname}${window.location.search}`;
    router.push(`/signin?next=${encodeURIComponent(next)}`);
  };
  const done = () => exitFlow(FLOW_EXITS.verify(returnTo ?? "/you"), { refresh: true });
  const selectKind = (next: ApplicantKind) => {
    if (next === kind) return;
    setKind(next);
    setAcknowledged([]);
    setStage("prepare");
    setStatus(null);
    setStatusLoading(true);
    setFailure(null);
    setStartError(null);
    setAccessToken("");
    setSubmitted(false);
    setRetrying(false);
  };
  const toggleCheck = (id: CheckId) => setAcknowledged((current) =>
    current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const providerMessage = useMemo(() => {
    if (failure === "auth" || startError === "auth") return c.kycSignInRequired;
    if (startError === "not_configured") return c.kycNotConfigured;
    if (failure || startError || sdkError) return c.kycUnavailable;
    return null;
  }, [c.kycNotConfigured, c.kycSignInRequired, c.kycUnavailable, failure, sdkError, startError]);

  return <div className={styles.screen} data-kyc-screen="true">
    <header className={styles.top}>
      <button type="button" onClick={back} className={styles.back} aria-label={c.back}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <div className={styles.header}>
        <h1>{c.verifyIdentity}</h1>
        <p>{c.sumsubSandbox}</p>
      </div>
    </header>

    <div className={styles.stepBar} role="group" aria-label={`${stepLabel}: ${stepName}`}>
      <div><span>{stepLabel}</span><span>{stepName}</span></div>
      <div className={styles.progress} aria-hidden="true">{[1, 2, 3].map((item) => <span key={item} data-on={item <= step} />)}</div>
    </div>

    {statusLoading ? <p className={styles.statusMessage} role="status">{c.kycCheckingStatus}</p> : null}
    {providerMessage && !statusLoading ? <div className={styles.alert} role="alert">
      <p>{providerMessage}</p>
      {(failure === "auth" || startError === "auth") ? <button type="button" onClick={signIn}>{c.kycSignIn}</button> : null}
    </div> : null}

    {step === 1 ? <>
      <div className={styles.kindPicker} role="group" aria-label={c.applicantType}>
        <button type="button" className={styles.individual} disabled={statusLoading || starting} aria-pressed={kind === "individual"} onClick={() => selectKind("individual")}>
          <span><strong>{c.individual}</strong><small>{c.verifyPerson}</small></span>
        </button>
        <button type="button" className={styles.ngo} disabled={statusLoading || starting} aria-pressed={kind === "company"} onClick={() => selectKind("company")}>
          <span><strong>{c.ngo}</strong><small>{c.verifyOrganization}</small></span>
        </button>
      </div>
      <section className={`${styles.checklist} ${kind === "company" ? styles.ngoChecklist : ""}`}>
        <h2>{c.beforeBegin}</h2>
        <p>{accountText(locale, "previewChecks", { kind: kind === "company" ? c.ngo : c.individual })}</p>
        <div className={styles.checks}>
          {checks.map((id) => <button key={id} type="button" role="checkbox" aria-checked={acknowledged.includes(id)} className={styles.checkRow} disabled={failure === "auth"} onClick={() => toggleCheck(id)}>
            <span className={styles.checkBox} aria-hidden="true" />
            <span><strong>{c[checkCopy[id].title]}</strong><small>{c[checkCopy[id].body]}</small></span>
          </button>)}
        </div>
      </section>
      {/* A guest is asked to sign in first (source: Gated); the check cannot start without an account. */}
      <button type="button" className={styles.primary} disabled={!ready || statusLoading || failure === "auth"} onClick={() => setStage("handoff")}>
        {c.continueAction}
      </button>
      <span ref={doodleRef} className={styles.roomDoodle} aria-hidden="true" hidden><Image src="/prototype-causes/doodle-people.png" alt="" width={280} height={280} priority unoptimized /></span>
    </> : null}

    {step === 2 ? <>
      {/* Verify63's "What you send", before the provider step: the parts the check asks for, captured
          in the Sumsub step itself. Nothing is captured or sent by this screen. */}
      <section className={styles.sent} aria-label={p.whatYouSend}>
        <h2>{p.whatYouSend}</h2>
        <dl>
          <div><dt>{p.sendDocument}</dt><dd>{kind === "company" ? p.sendCompanyDocument : p.sendDocumentValue}</dd></div>
          <div><dt>{kind === "company" ? p.sendRepresentative : p.sendSelfie}</dt><dd>{kind === "company" ? p.sendRepresentativeValue : p.sendSelfieValue}</dd></div>
        </dl>
      </section>
      <section className={styles.handoff} aria-label={c.connectionStatus}>
        <div>
          <h2>{c.sumsubHandoff}</h2>
          <span className={styles.notConnected}>{accessToken || diditReturn ? c.kycSandboxConnected : c.notConnected}</span>
          <p>{c.kycDocumentDisclosure}</p>
        </div>
      </section>
      {accessToken && PROVIDER === "sumsub" ? <div className={styles.sdkFrame} aria-label={c.sumsubHandoff}>
        <SumsubWebSdk
          key={sdkKey}
          accessToken={accessToken}
          expirationHandler={expirationHandler}
          config={{ lang: locale, theme: "light" }}
          options={{ addViewportTag: false, adaptIframeHeight: true, enableScrollIntoView: true }}
          onMessage={onMessage}
          onError={onError}
          className={styles.sdk}
        />
      </div> : null}
      {accessToken || diditReturn ? <button type="button" className={styles.secondary} disabled={statusLoading} onClick={() => void readStatus(kind)}>{statusLoading ? c.loading : c.kycRefresh}</button> : null}
      <p className={styles.sandboxNote}>{c.kycSandboxWarning}</p>
      {!accessToken ? <button type="button" className={styles.primary} disabled={starting} onClick={() => void startVerification()}>
        {starting ? c.kycConnecting : c.kycOpenSumsub}
      </button> : null}
      <button type="button" className={styles.secondary} onClick={back}>{c.back}</button>
    </> : null}

    {step === 3 && status ? <section className={styles.outcome} role="status" data-status={status}>
      <span className={styles.outcomeIcon} aria-hidden="true">{status === "pending" ? <RiTimeLine size={28} /> : status === "approved" ? Ico.check({ size: 28, c: "#2563eb" }) : status === "retry" ? Ico.refresh({ size: 28, c: "#8a6422" }) : Ico.x({ size: 28, c: "#bb3939" })}</span>
      <h2>{status === "pending" ? c.underReview : status === "approved" ? c.kycSandboxApproved : status === "retry" ? c.retryRequired : c.notApproved}</h2>
      <p>{status === "pending" ? c.kycPendingBody : status === "approved" ? c.kycSandboxResult : status === "retry" ? c.kycRetryBody : c.kycRejectedBody}</p>
      <button type="button" className={styles.tierRow} onClick={() => router.push("/you/tiers")}>
        <span className={styles.tierIcon} aria-hidden="true"><RiStairsLine size={20} /></span>
        <span className={styles.tierCopy}><strong>{p.tierLadder}</strong><small>{p.tierLadderSub}</small></span>
        <RiArrowRightSLine size={20} aria-hidden="true" />
      </button>
      {status === "pending" ? <button type="button" className={styles.secondary} disabled={statusLoading} onClick={() => void readStatus(kind)}>{statusLoading ? c.loading : c.kycRefresh}</button> : null}
      {status === "retry" ? <button type="button" className={styles.primary} disabled={starting} onClick={() => {
        setStage("handoff"); setRetrying(true); setAccessToken(""); setSubmitted(false); void startVerification();
      }}>{starting ? c.kycConnecting : c.kycTryAgain}</button> : null}
      <button type="button" className={styles.secondary} onClick={done}>{draftReturn ? c.kycReturnToDraft : flowReturn ? shellCopy(locale, "Done") : c.returnSettings}</button>
    </section> : null}

    {step !== 1 ? <footer className={styles.footer}><span>{c.kycSandboxFooter}</span></footer> : null}
  </div>;
}
