"use client";

// Limits (v4.2 source: Tiers64 in You57.tsx) — the level this account is on,
// what the next levels need, and the way into the identity check. Reached from
// Account details (/settings/account), the back target the source itself uses.
//
// Level 0 is the level every account starts on and the only level the product
// grants today, so it is shown for a signed-in account and never for a guest.
// The identity-check row is read from the server-verified Didit status route,
// never from client state; the furthest-along of a person's and an NGO's check
// counts, so an account that verified as an NGO is never shown "Not verified".

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { T, Btn, Card, Chip, Row } from "@/components/ui/kit";
import WebSettings, { webSettingsStyles as web } from "@/components/web/WebSettings";
import { KYC_LIVE as LIVE, readCauseKyc, type CauseKyc } from "@/lib/cause-v2-manage";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { ScreenHeader } from "./AccountKit";
import { limitsCopy } from "@/lib/i18n/limits";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useGrowingPoll } from "@/lib/ui/useGrowingPoll";

type View = { kind: "loading" } | { kind: "guest" } | { kind: "unavailable" } | { kind: "ready"; status: CauseKyc };

const STATUS_LABEL = {
  none: "statusNotStarted", pending: "statusPending", approved: LIVE ? "statusPassed" : "statusApproved", retry: "statusRetry", rejected: "statusRejected",
} as const satisfies Record<CauseKyc, string>;
const STATUS_TONE: Record<CauseKyc, "neutral" | "warn" | "success"> = {
  none: "neutral", pending: "warn", approved: "success", retry: "warn", rejected: "neutral",
};

/** `kycReady`: the identity provider is connected (the server's kycReady(), as Create and Manage take it). Until then no
 *  check can start, so Verify stays off here too and says it opens soon (owner decision 13 Dec 2026, #405). */
export default function LimitsScreen({ kycReady }: { kycReady: boolean }) {
  const { locale } = useT();
  const c = limitsCopy(locale);
  const router = useRouter();
  const goBack = useGoBack("/settings/account");
  const webView = useWebView();
  const [view, setView] = useState<View>({ kind: "loading" });

  /** `saved`: Salapi's own record, at once; without it the server asks Didit first. */
  const read = useCallback(async (saved = false, signal?: AbortSignal) => {
    // No session on this device: the guest state, without two status calls that can only answer 401. Read from the
    // cookie, not getSession(): that answers null when a refresh merely failed, and the server decides those (401 below).
    const answer = supabaseConfigured() && !hasAuthCookie() ? "guest" : await readCauseKyc(fetch, signal, saved);
    if (signal?.aborted) return null;
    if (answer === "guest") setView({ kind: "guest" });
    // A status already on the screen stays when a later read fails; the saved one failing leaves it to the live one.
    else if (answer === "unavailable" || answer === "loading") setView(shown => saved || shown.kind === "ready" ? shown : { kind: "unavailable" });
    else setView({ kind: "ready", status: answer });
    return answer;
  }, [setView]);

  // What Salapi already knows shows at once; then Didit is asked, unless there is nothing left to learn.
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const saved = await read(true, controller.signal);
      if (saved && saved !== "approved" && saved !== "guest") await read(false, controller.signal);
    })();
    return () => controller.abort();
  }, [read]);
  useGrowingPoll(read, view.kind === "ready" && view.status === "pending");

  // The identity check opens the existing wizard; its Back returns here.
  // The check ends back here with "Done" (source Verify63).
  const verify = () => router.push(`/you/kyc-tier?returnTo=${encodeURIComponent("/you/tiers")}`);
  const soon = !kycReady && view.kind === "ready" && (view.status === "none" || view.status === "retry");
  const signIn = () => router.push(`/signin?next=${encodeURIComponent("/you/tiers")}`);

  const statusChip = view.kind === "ready"
    ? <Chip kind={STATUS_TONE[view.status]}>{c[STATUS_LABEL[view.status]]}</Chip>
    : <Chip kind="neutral">{view.kind === "loading" ? c.statusChecking : c.statusUnavailable}</Chip>;

  const levels: { name: string; rows: [string, string][] }[] = [
    { name: c.level1, rows: [[c.needs, c.basicIdCheck], [c.organizerFee, c.feeUpTo5]] },
    { name: c.level2, rows: [[c.needs, c.enhancedIdCheck], [c.completedCauses, c.completedCausesValue], [c.organizerFee, c.feeUpTo5]] },
  ];

  /** `wide`: in the settings page's pane, where the two next levels stand side by side. */
  const content = (wide: boolean) => <>
    {view.kind === "guest" ? (
      <Card p={18}>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: T.slate }}>{c.guest}</p>
      </Card>
    ) : (
      <Card p={18}>
        <p style={{ margin: 0, fontSize: 12.5, color: T.slate }}>{c.yourLevel}</p>
        <h2 style={{ margin: "4px 0 10px", fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" }}>{c.level0}</h2>
        <Row title={c.organizerFee} trailing={<span style={{ fontSize: 14, fontWeight: 600 }}>{c.feeUpTo5}</span>} style={{ padding: "12px 0", minHeight: 0 }} />
        <Row title={c.identityCheck} trailing={statusChip} divider={false} style={{ padding: "12px 0 0", minHeight: 0 }} />
        {view.kind === "unavailable" ? (
          <p role="alert" style={{ margin: "12px 0 0", fontSize: 13, lineHeight: 1.5, color: T.slate }}>{c.unavailable}</p>
        ) : null}
        <p style={{ margin: "12px 0 0", fontSize: 12.5, lineHeight: 1.5, color: T.slate }}>{soon ? c.opensSoon : LIVE ? c.checkNote : c.sandboxNote}</p>
      </Card>
    )}

    <section aria-label={c.nextLevels} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 13, fontWeight: 650, color: T.slate }}>{c.nextLevels}</h2>
      <div className={wide ? web.options : undefined} style={wide ? undefined : { display: "contents" }}>
        {levels.map(level => (
          <Card key={level.name} p={0}>
            <div style={{ padding: "14px 16px 2px", fontSize: 14, fontWeight: 650 }}>{level.name}</div>
            {level.rows.map(([label, value], index) => (
              <Row
                key={label}
                title={label}
                trailing={<span style={{ fontSize: 14, fontWeight: 600 }}>{value}</span>}
                divider={index < level.rows.length - 1}
                style={{ padding: "12px 16px", minHeight: 0 }}
              />
            ))}
          </Card>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: T.slate }}>{c.nextLevelsNote}</p>
    </section>

    {view.kind === "guest" ? (
      <Btn className={web.action} onClick={signIn}>{c.signIn}</Btn>
    ) : view.kind === "unavailable" ? (
      <Btn className={web.action} kind="secondary" onClick={() => { setView({ kind: "loading" }); void read(); }}>{c.retry}</Btn>
    ) : (
      <Btn className={web.action} disabled={view.kind === "loading" || soon} onClick={verify}>
        {view.kind === "ready" && view.status !== "none" ? c.viewIdentityCheck : c.verifyIdentity}
      </Btn>
    )}
  </>;

  const phone = (
    <div style={{ fontFamily: T.fontSans, color: T.ink, minHeight: "100%", padding: "0 16px" }}>
      {/* Source ScreenHeader: the round back button and a left 24/32 title (Tiers64). */}
      <ScreenHeader title={c.title} onBack={goBack} backLabel={c.back} />

      {/* 110px clears the floating tab bar, as on the other tabbed screens. */}
      <div style={{ padding: "0 0 110px", display: "flex", flexDirection: "column", gap: 16 }}>{content(false)}</div>
    </div>
  );
  // The web version on a computer: the same cards in the settings page, the phone screen kept out of sight.
  if (!webView) return phone;
  return <><WebSettings current="limits" onBack={goBack}>{content(true)}</WebSettings>{phone}</>;
}
