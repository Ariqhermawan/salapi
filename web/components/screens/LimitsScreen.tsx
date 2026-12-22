"use client";

// Limits (v4.2 source: Tiers64 in You57.tsx) — the level this account is on,
// what the next levels need, and the way into the identity check. Reached from
// Account details (/settings/account), the back target the source itself uses.
//
// Level 0 is the level every account starts on and the only level the product
// grants today, so it is shown for a signed-in account and never for a guest.
// The identity-check row is read from the server-verified Sumsub status route,
// never from client state, and its wording stays sandbox-honest.

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useT } from "@/components/I18nProvider";
import { T, Btn, Card, Chip, Row } from "@/components/ui/kit";
import { hasAuthCookie } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { ScreenHeader } from "./AccountKit";
import { limitsCopy } from "@/lib/i18n/limits";
import { useGoBack } from "@/lib/ui/useGoBack";

type KycStatus = "not_started" | "pending" | "approved" | "retry" | "rejected";
type View = { kind: "loading" } | { kind: "guest" } | { kind: "unavailable" } | { kind: "ready"; status: KycStatus };

const APPLICANT_TYPES = ["individual", "company"] as const;
// The furthest-along check an account holds is the one Limits reports, so an
// NGO account that verified as a company is never shown as "Not verified".
const RANK: Record<KycStatus, number> = { not_started: 0, rejected: 1, retry: 2, pending: 3, approved: 4 };
const isStatus = (value: unknown): value is KycStatus =>
  value === "not_started" || value === "pending" || value === "approved" || value === "retry" || value === "rejected";

const STATUS_LABEL: Record<KycStatus, "statusNotStarted" | "statusPending" | "statusApproved" | "statusRetry" | "statusRejected"> = {
  not_started: "statusNotStarted", pending: "statusPending", approved: "statusApproved", retry: "statusRetry", rejected: "statusRejected",
};
// Didit live (local only, `NEXT_PUBLIC_DIDIT_ENVIRONMENT=live`): the check is real, so the Sandbox wording would be untrue.
const DIDIT_LIVE = process.env.NEXT_PUBLIC_KYC_PROVIDER === "didit" && process.env.NEXT_PUBLIC_DIDIT_ENVIRONMENT === "live";
const DIDIT_LIVE_APPROVED: Record<string, string> = { en: "Identity check passed", tl: "Pasado ang identity check", id: "Pemeriksaan identitas lolos", vi: "Đã qua kiểm tra danh tính" };
const DIDIT_LIVE_NOTE: Record<string, string> = {
  en: "Didit checks your real ID and selfie. Salapi still runs on Stellar Testnet, so a pass does not raise your level yet.",
  tl: "Sinusuri ng Didit ang totoong ID at selfie mo. Nasa Stellar Testnet pa rin ang Salapi, kaya hindi pa nito tinataasan ang level mo.",
  id: "Didit memeriksa kartu identitas dan selfie aslimu. Salapi masih berjalan di Stellar Testnet, jadi hasil lolos belum menaikkan level kamu.",
  vi: "Didit kiểm tra giấy tờ và ảnh selfie thật của bạn. Salapi vẫn chạy trên Stellar Testnet nên kết quả đạt chưa nâng cấp tài khoản của bạn.",
};
const STATUS_TONE: Record<KycStatus, "neutral" | "warn" | "success"> = {
  not_started: "neutral", pending: "warn", approved: "success", retry: "warn", rejected: "neutral",
};

/** `kycReady`: the identity provider is connected (the server's kycReady(), as Create and Manage take it). Until then no
 *  check can start, so Verify stays off here too and says it opens soon (owner decision 13 Dec 2026, #405). */
export default function LimitsScreen({ kycReady }: { kycReady: boolean }) {
  const { locale } = useT();
  const c = limitsCopy(locale);
  const router = useRouter();
  const goBack = useGoBack("/settings/account");
  const [view, setView] = useState<View>({ kind: "loading" });

  const read = useCallback(async (signal?: AbortSignal) => {
    setView({ kind: "loading" });
    try {
      // No session on this device: the guest state, without two status calls that can only answer 401. Read from the
      // cookie, not getSession(): that answers null when a refresh merely failed, and the server decides those (401 below).
      if (supabaseConfigured() && !hasAuthCookie()) {
        if (!signal?.aborted) setView({ kind: "guest" });
        return;
      }
      const responses = await Promise.all(APPLICANT_TYPES.map(type =>
        fetch(`/api/verification/${process.env.NEXT_PUBLIC_KYC_PROVIDER === "didit" ? "didit" : "sumsub"}/status?applicantType=${type}`, { cache: "no-store", signal })
          .then(async response => ({ response, body: await response.json().catch(() => null) as { ok?: boolean; status?: unknown } | null }))));
      if (signal?.aborted) return;
      if (responses.some(({ response }) => response.status === 401)) { setView({ kind: "guest" }); return; }
      const statuses = responses.map(({ response, body }) => response.ok && body?.ok === true && isStatus(body.status) ? body.status : null);
      if (statuses.some(status => status === null)) { setView({ kind: "unavailable" }); return; }
      setView({ kind: "ready", status: (statuses as KycStatus[]).reduce((best, status) => RANK[status] > RANK[best] ? status : best, "not_started") });
    } catch {
      if (!signal?.aborted) setView({ kind: "unavailable" });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => read(controller.signal));
    return () => controller.abort();
  }, [read]);

  // The identity check opens the existing wizard; its Back returns here.
  // The check ends back here with "Done" (source Verify63).
  const verify = () => router.push(`/you/kyc-tier?returnTo=${encodeURIComponent("/you/tiers")}`);
  const soon = !kycReady && view.kind === "ready" && (view.status === "not_started" || view.status === "retry");
  const signIn = () => router.push(`/signin?next=${encodeURIComponent("/you/tiers")}`);

  const statusChip = view.kind === "ready"
    ? <Chip kind={STATUS_TONE[view.status]}>{DIDIT_LIVE && view.status === "approved" ? DIDIT_LIVE_APPROVED[locale] ?? DIDIT_LIVE_APPROVED.en : c[STATUS_LABEL[view.status]]}</Chip>
    : <Chip kind="neutral">{view.kind === "loading" ? c.statusChecking : c.statusUnavailable}</Chip>;

  const levels: { name: string; rows: [string, string][] }[] = [
    { name: c.level1, rows: [[c.needs, c.basicIdCheck], [c.organizerFee, c.feeUpTo5]] },
    { name: c.level2, rows: [[c.needs, c.enhancedIdCheck], [c.completedCauses, c.completedCausesValue], [c.organizerFee, c.feeUpTo5]] },
  ];

  return (
    <div style={{ fontFamily: T.fontSans, color: T.ink, minHeight: "100%", padding: "0 16px" }}>
      {/* Source ScreenHeader: the round back button and a left 24/32 title (Tiers64). */}
      <ScreenHeader title={c.title} onBack={goBack} backLabel={c.back} />

      {/* 110px clears the floating tab bar, as on the other tabbed screens. */}
      <div style={{ padding: "0 0 110px", display: "flex", flexDirection: "column", gap: 16 }}>
        {view.kind === "guest" ? (
          <Card p={18}>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: T.slate }}>{c.guest}</p>
          </Card>
        ) : (
          <Card p={18}>
            <p style={{ margin: 0, fontSize: 12.5, color: T.slate }}>{c.yourLevel}</p>
            <h2 style={{ margin: "4px 0 10px", fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" }}>{c.level0}</h2>
            <Row title={c.organizerFee} trailing={<span style={{ fontSize: 14, fontWeight: 600 }}>{c.feeNone}</span>} style={{ padding: "12px 0", minHeight: 0 }} />
            <Row title={c.identityCheck} trailing={statusChip} divider={false} style={{ padding: "12px 0 0", minHeight: 0 }} />
            {view.kind === "unavailable" ? (
              <p role="alert" style={{ margin: "12px 0 0", fontSize: 13, lineHeight: 1.5, color: T.slate }}>{c.unavailable}</p>
            ) : null}
            <p style={{ margin: "12px 0 0", fontSize: 12.5, lineHeight: 1.5, color: T.slate }}>{soon ? c.opensSoon : process.env.NEXT_PUBLIC_KYC_PROVIDER !== "didit" ? c.sandboxNote : DIDIT_LIVE ? DIDIT_LIVE_NOTE[locale] ?? DIDIT_LIVE_NOTE.en : c.sandboxNote.replaceAll("Sumsub", "Didit")}</p>
          </Card>
        )}

        <section aria-labelledby="limits-next-levels" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 id="limits-next-levels" style={{ margin: 0, fontSize: 13, fontWeight: 650, color: T.slate }}>{c.nextLevels}</h2>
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
          <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: T.slate }}>{c.nextLevelsNote}</p>
        </section>

        {view.kind === "guest" ? (
          <Btn onClick={signIn}>{c.signIn}</Btn>
        ) : view.kind === "unavailable" ? (
          <Btn kind="secondary" onClick={() => void read()}>{c.retry}</Btn>
        ) : (
          <Btn disabled={view.kind === "loading" || soon} onClick={verify}>
            {view.kind === "ready" && view.status !== "not_started" ? c.viewIdentityCheck : c.verifyIdentity}
          </Btn>
        )}
      </div>
    </div>
  );
}
