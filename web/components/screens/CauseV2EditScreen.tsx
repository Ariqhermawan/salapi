"use client";

// v4.2 source Manage32 EditCause32b (Details tab) and EditGoal32c for a Cause v2 campaign. What donors see can
// change for 15 minutes after launch; the escrow terms cannot. Every save is Prepare → Confirm → Reconcile on
// the contract's own `edit_metadata` / `update_goal`, and a saved hash is never resubmitted.

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { RiArrowRightSLine } from "@remixicon/react";
import { causeRaisedUnits, causeStorageId, causeV2LinkId } from "@/lib/cause-deployment";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_V2_EDIT_WINDOW_SECONDS, CAUSE_V2_STORY_MAX, CAUSE_V2_STORY_MIN, CAUSE_V2_TITLE_MAX } from "@/lib/cause-v2-edit";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { useT } from "@/components/I18nProvider";
import { useWebView } from "@/components/WebView";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { estimateUsdc } from "@/lib/market-prices";
import { formatUsdCents } from "@/lib/ui/cause-amounts";
import { amountChange } from "@/lib/ui/amount-input";
import { useGoBack } from "@/lib/ui/useGoBack";
import { textBytes } from "@/lib/text-bytes";
import { photoProblemText, shrinkPhoto } from "@/lib/ui/campaign-photo-preparation";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeOrganizerCopy, causeOrganizerText, type CauseOrganizerCopy } from "@/lib/i18n/cause-organizer";
import { usdcUnitsToCents, usdcUnitsToCentsExact } from "@/lib/usdc-money";
import { peopleFailure } from "@/lib/spend-check";
import { causeV2CheckEdit, causeV2ConfirmGoalEdit, causeV2ConfirmMetadataEdit, causeV2CreateCoverEditTicket,
  causeV2DiscardCoverEditAsset, causeV2PendingEdit, causeV2PrepareGoalEdit, causeV2PrepareMetadataEdit } from "@/app/cause-v2-edit-actions";
import PrototypeDoodle from "./PrototypeDoodle";
import { CauseScreenHeader, CauseSheet, useCauseToast } from "./CauseOrganizerParts";
import styles from "./CauseV2ManageScreen.module.css";

type Field = "title" | "story";
const flashKey = (id: string) => `salapi:cause-v2-edit-flash:${id}`;

/** Seconds left to edit by this device's clock (source `editLeft`); the server re-checks on the ledger clock. */
export function useCauseV2EditLeft(campaign: Pick<CauseV2Campaign, "state" | "createdAt" | "fundingClosedAt">) {
  const open = campaign.state === "Funding" && campaign.fundingClosedAt === null;
  const closesAt = Number((BigInt(campaign.createdAt) + CAUSE_V2_EDIT_WINDOW_SECONDS) * 1000n);
  const [now, setNow] = useState<number | null>(null);
  const left = open && now !== null ? Math.max(0, Math.ceil((closesAt - now) / 1000)) : 0;
  const ticking = open && (now === null || closesAt > now);
  useEffect(() => {
    if (!ticking) return;
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return { left, known: now !== null || !open };
}

export function causeV2EditStatus(left: number, c: CauseOrganizerCopy) {
  return left > 0 ? c("Time left to edit: {time}", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` })
    : c("Closed 15 minutes after launch");
}

/** Source EditTabs: Details and Settings are two tabs of one Edit cause screen. */
export function CauseV2EditTabs({ hubPath, active, c }: { hubPath: string; active: "details" | "settings"; c: CauseOrganizerCopy }) {
  const router = useRouter();
  return <div className={styles.tabs} role="tablist">
    <button type="button" role="tab" aria-selected={active === "details"} onClick={() => router.replace(`${hubPath}/edit`)}>{c("Details")}</button>
    <button type="button" role="tab" aria-selected={active === "settings"} onClick={() => router.replace(`${hubPath}/settings`)}>{c("Settings")}</button>
  </div>;
}

const isAmountDraft = (text: string) => /^\d{0,9}(?:\.\d{0,2})?$/.test(text);
function parseCents(text: string): number | null {
  if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export default function CauseV2EditScreen({ routeId: routeIdProp, campaign, section, goalUsdCents, payoutUsername, story, owner, asset = "XLM" }: {
  /** The cause in full (`v2-5`, `v3-5`) for every edit, link and flash note [C2]. */
  routeId: string;
  campaign: CauseV2Campaign; section: "edit" | "goal"; goalUsdCents: number | null; payoutUsername: string | null; story: string | null;
  owner: boolean;
  /** The cause's asset (its deployment's). A USDC goal is exact: what donors gave is read in cents, with no quote. */
  asset?: "XLM" | "USDC";
}) {
  const router = useRouter();
  const { locale } = useT();
  const c = useMemo(() => causeOrganizerCopy(locale), [locale]);
  const known = (text: string) => causeOrganizerText(locale, text);
  const { prices } = useMarketPrices();
  const routeId = causeV2LinkId(routeIdProp);
  const storageId = causeStorageId(routeId);
  const hubPath = `/manage/${routeId}`;
  const back = useGoBack(section === "goal" ? `${hubPath}/edit` : hubPath);
  // A saved goal goes back to Details (source EditGoal32c `back()`), not a second Details on top of the goal form.
  const exitFlow = useExitFlow();
  const { left, known: windowKnown } = useCauseV2EditLeft(campaign);
  const [toastNode, toast] = useCauseToast();
  const [field, setField] = useState<Field | null>(null);
  const [text, setText] = useState("");
  const [goalText, setGoalText] = useState(() => goalUsdCents === null ? "" : (goalUsdCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pendingHash, setPendingHash] = useState("");
  const [pendingLink, setPendingLink] = useState("");
  const [pendingNote, setPendingNote] = useState("");
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const web = useWebView() ? { "data-web-wide": "", "data-web-manage": "" } : {};
  const file = useRef<HTMLInputElement>(null);

  const staged = campaign.config.recurring;
  const ended = !(campaign.state === "Funding" && campaign.fundingClosedAt === null);
  // Only the organizer edits; anyone else sees the same rows, read-only.
  const locked = left <= 0 || !owner;
  const storyText = story ?? campaign.summary;

  useEffect(() => { setFrame(document.querySelector<HTMLElement>(".sl-app-frame")); }, []);
  useEffect(() => {
    try {
      const flash = sessionStorage.getItem(flashKey(storageId));
      sessionStorage.removeItem(flashKey(storageId));
      if (flash) toast(flash);
    } catch { /* optional */ }
  }, [storageId, toast]);

  // An edit left in flight blocks a second one until its ledger result is read back.
  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    void causeV2PendingEdit(routeId).then(result => {
      if (cancelled || !result.ok || !result.pending) return;
      setPendingHash(result.pending.transactionHash); setPendingLink(result.pending.link);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [routeId, owner]);

  const done = useCallback((message: string) => { toast(message); router.refresh(); }, [router, toast]);

  useEffect(() => {
    if (!pendingHash) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const result = await causeV2CheckEdit(pendingHash).catch(() => null);
      if (cancelled) return;
      if (!result) { setPendingNote(c("Transaction status is temporarily unavailable. Do not submit again.")); timer = setTimeout(() => void check(), 5000); return; }
      if (result.ok) { setPendingHash(""); setPendingLink(""); setPendingNote(""); done(c("Cause updated")); return; }
      if ("failed" in result && result.failed) { setPendingHash(""); setPendingLink(""); setPendingNote(""); setError(causeOrganizerText(locale, result.error)); router.refresh(); return; }
      if ("link" in result && result.link) setPendingLink(result.link);
      setPendingNote(result.error);
      timer = setTimeout(() => void check(), 5000);
    };
    void check();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [pendingHash, c, done, router, locale]);

  // Source EditGoal32c: a recurring cause's goal is fixed by its stages, and the goal closes with the window.
  useEffect(() => {
    if (section === "goal" && windowKnown && (locked || staged || goalUsdCents === null)) router.replace(`${hubPath}/edit`);
  }, [section, windowKnown, locked, staged, goalUsdCents, router, hubPath]);

  function settle(result: { ok: boolean; error?: string; pending?: boolean; hash?: string; link?: string }, success: string) {
    if (result.ok) { done(success); return true; }
    if (result.pending && result.hash) {
      setPendingHash(result.hash); setPendingLink(result.link ?? ""); setPendingNote(result.error ?? ""); return true;
    }
    setError(known(result.error ?? "The cause could not be edited."));
    return false;
  }

  async function saveText() {
    if (!field || busy || pendingHash) return;
    setBusy(true); setError("");
    try {
      const prepared = await causeV2PrepareMetadataEdit(routeId, field === "title" ? { title: text } : { story: text });
      if (!prepared.ok) { setError(known(prepared.error)); return; }
      const result = await causeV2ConfirmMetadataEdit(prepared.intentId);
      if (settle(result, field === "title" ? c("Title updated") : c("Story updated"))) setField(null);
    } catch {
      setError(c("Cause details could not be updated. Refresh and try again."));
    } finally { setBusy(false); }
  }

  async function pickCover(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked || busy || pendingHash || locked) return;
    setBusy(true); setError("");
    let uploaded = "";
    try {
      // Any size: the cover is shrunk on this device first.
      const photo = await shrinkPhoto(picked).catch(failure => { throw new Error(photoProblemText(failure)); });
      const ticket = await causeV2CreateCoverEditTicket(routeId, photo.type, photo.size);
      if (!ticket.ok) throw new Error(ticket.error);
      uploaded = ticket.path;
      const sent = await createSupabaseBrowser().storage.from("cause-campaign-v1-media")
        .uploadToSignedUrl(ticket.path, ticket.token, photo, { contentType: photo.type, upsert: false });
      if (sent.error) throw new Error("The cause cover could not be uploaded. Try again.");
      const prepared = await causeV2PrepareMetadataEdit(routeId, {}, { path: ticket.path, type: ticket.type, size: ticket.size });
      uploaded = "";
      if (!prepared.ok) throw new Error(prepared.error);
      settle(await causeV2ConfirmMetadataEdit(prepared.intentId), c("Cover photo updated"));
    } catch (failure) {
      if (uploaded) await causeV2DiscardCoverEditAsset(routeId, uploaded).catch(() => undefined);
      setError(known(peopleFailure(failure instanceof Error ? failure.message : "The cause cover could not be updated.").error));
    } finally { setBusy(false); }
  }

  const goalCents = parseCents(goalText);
  const raisedUsd = asset === "USDC" ? null : estimateUsdc(causeRaisedUnits(campaign), prices);
  // USDC: the smallest whole-cent goal that is not under what donors gave (the server checks the exact units again).
  const raisedCents = asset === "USDC" ? Number(usdcUnitsToCents(causeRaisedUnits(campaign), "floor")
    + (usdcUnitsToCentsExact(causeRaisedUnits(campaign)) === null ? 1n : 0n)) : raisedUsd === null ? null : Math.round(raisedUsd * 100);
  const goalProblem = goalText === "" ? null
    : goalCents === null || goalCents < 100 ? c("Enter a goal of at least $1.")
      : raisedCents !== null && goalCents < raisedCents ? c("Donors already gave {amount}. Set the goal at or above that.", { amount: formatUsdCents(raisedCents) })
        : null;

  async function saveGoal() {
    if (busy || pendingHash || goalCents === null || goalProblem) return;
    setBusy(true); setError("");
    try {
      const prepared = await causeV2PrepareGoalEdit(routeId, goalText);
      if (!prepared.ok) { setError(known(prepared.error)); return; }
      const result = await causeV2ConfirmGoalEdit(prepared.intentId);
      if (result.ok) {
        try { sessionStorage.setItem(flashKey(storageId), c("Goal is now {goal}", { goal: formatUsdCents(prepared.goalUsdCents) })); } catch { /* optional */ }
        exitFlow(FLOW_EXITS.step(`${hubPath}/edit`, window.location.pathname), { refresh: true }); return;
      }
      settle(result, "");
    } catch {
      setError(c("The cause goal could not be updated. Refresh and check its status before trying again."));
    } finally { setBusy(false); }
  }

  const value = text.trim();
  // Past the field's own maxLength only bytes can be over (lib/text-bytes.ts), so the line names accents and emoji.
  const problem = field === "title" ? value.length === 0 ? c("Add a title.") : value.length < 3 ? c("Use at least 3 characters.")
    : textBytes(value) > CAUSE_V2_TITLE_MAX ? c("This is a little too long. Shorten it by a few words. Letters with accents and emoji take more space.") : null
    : field === "story" ? value.length < CAUSE_V2_STORY_MIN ? c("Write at least {min} characters.", { min: CAUSE_V2_STORY_MIN })
      : textBytes(value) > CAUSE_V2_STORY_MAX ? c("This is a little too long. Shorten it by a few words. Letters with accents and emoji take more space.") : null : null;
  const pendingLine = pendingHash && <p className={styles.reason} role="status">{known(pendingNote) || c("Cause edit is being confirmed.")} {c("Do not submit again.")} {pendingLink && <a href={pendingLink} target="_blank" rel="noreferrer">{c("Check transaction")}</a>}</p>;

  if (section === "goal") return <>
    <main className={styles.screen} {...web}>
      <CauseScreenHeader title={c("Edit goal")} onBack={back} backLabel={c("Back")} />
      <div className={styles.goalBody}>
        <section className={styles.card}>
          <label className={styles.fieldLabel} htmlFor="cause-v2-goal">{c("Goal amount · USD")}</label>
          <input id="cause-v2-goal" className={styles.input} inputMode="decimal" autoComplete="off" value={goalText}
            aria-invalid={goalProblem ? true : undefined} onChange={amountChange(goalText, text => { if (isAmountDraft(text)) setGoalText(text); })} />
          <p className={styles.fieldHint} data-tone={goalProblem ? "error" : undefined}>{goalProblem ?? c("Donors see the new goal right away. Money already given stays in escrow.")}</p>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {pendingLine}
        </section>
        <PrototypeDoodle kind="coins" />
      </div>
    </main>
    {frame && createPortal(<div className={styles.cta}>
      <button type="button" className={styles.primaryButton} disabled={busy || !!pendingHash || locked || goalCents === null || !!goalProblem
        || goalCents === goalUsdCents} onClick={() => void saveGoal()}>{busy ? c("Saving…") : c("Save")}</button>
    </div>, frame)}
    {toastNode}
  </>;

  const photos = campaign.photoCount;
  const target = goalUsdCents !== null ? formatUsdCents(goalUsdCents) : c("Not set");
  type Row = "title" | "target" | "story" | "cover";
  const rows: Array<{ key: Row; label: string; shown: string }> = [
    { key: "title", label: c("Title"), shown: campaign.title },
    ...(!staged ? [{ key: "target" as const, label: c("Target"), shown: target }] : []),
    { key: "story", label: c("Story"), shown: storyText },
    { key: "cover", label: c("Cover"), shown: c(photos === 1 ? "{count} photo" : "{count} photos", { count: photos }) },
  ];
  function openRow(row: Row) {
    setError("");
    if (row === "target") router.push(`${hubPath}/goal`);
    else if (row === "cover") file.current?.click();
    else { setText(row === "title" ? campaign.title : storyText); setField(row); }
  }
  const fee = `${(campaign.config.organizerFeeBps / 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  const terms: Array<[string, string]> = [
    ...(staged ? [[c("Target"), target], [c("Payout"), c("{count} stages", { count: campaign.stages.length })]] as Array<[string, string]> : []),
    [c("Receives"), payoutUsername ? `@${payoutUsername}` : c("Your Salapi account")],
    [c("Organizer fee"), fee],
    [c("Release"), staged ? c("In stages, after each proof") : c("After proof review")],
  ];
  const disabled = locked || busy || !!pendingHash;

  return <>
    <main className={styles.screen} {...web}>
      <CauseScreenHeader title={c("Edit cause")} onBack={back} backLabel={c("Back")} />
      <CauseV2EditTabs hubPath={hubPath} active="details" c={c} />
      <section className={styles.card}>
        {!owner ? <p className={styles.reason}>{c("Only the verified cause organizer can edit this cause.")}</p>
          : locked ? windowKnown && <p className={styles.reason}>{ended ? c("This cause has ended, so it can no longer be edited.") : c("Closed 15 minutes after launch")}</p>
            : <p className={styles.reason} role="timer">{causeV2EditStatus(left, c)}</p>}
        {rows.map(({ key, label, shown }) => <button key={key} type="button" className={styles.editRow}
          disabled={disabled || key === "story" && story === null} onClick={() => openRow(key)}>
          <span>{label}</span>
          <span className={styles.editValue}><strong>{shown}</strong>{!locked && <RiArrowRightSLine size={20} aria-hidden="true" />}</span>
        </button>)}
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden onChange={event => void pickCover(event)} />
        {busy && !field && <p className={styles.reason} role="status">{c("Saving…")}</p>}
        {error && !field && <p className={styles.error} role="alert">{error}</p>}
        {pendingLine}
      </section>
      <section className={styles.card}>
        <h2 className={styles.termsTitle}>{c("Terms")}</h2>
        {terms.map(([label, shown]) => <div key={label} className={styles.row}><span>{label}</span><strong>{shown}</strong></div>)}
      </section>
    </main>

    <CauseSheet open={!locked && field !== null} onClose={() => { if (!busy) setField(null); }} title={field === "story" ? c("Edit story") : c("Edit title")} closeLabel={c("Close")}>
      {field === "story"
        ? <textarea className={styles.textarea} aria-label={c("Story")} maxLength={CAUSE_V2_STORY_MAX} value={text}
          aria-invalid={problem ? true : undefined} onChange={event => setText(event.target.value)} />
        : <input className={styles.input} aria-label={c("Title")} maxLength={CAUSE_V2_TITLE_MAX} value={text}
          aria-invalid={problem ? true : undefined} onChange={event => setText(event.target.value)} />}
      <p className={styles.fieldHint} data-tone={problem ? "error" : undefined}>
        {problem ?? c("{count} / {max} characters", { count: value.length, max: field === "story" ? CAUSE_V2_STORY_MAX.toLocaleString("en-US") : CAUSE_V2_TITLE_MAX })}
      </p>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.sheetGrid}>
        <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => setField(null)}>{c("Cancel")}</button>
        <button type="button" className={styles.primaryButton} disabled={busy || !!problem || !!pendingHash
          || value === (field === "title" ? campaign.title : storyText)} onClick={() => void saveText()}>{busy ? c("Saving…") : c("Save")}</button>
      </div>
    </CauseSheet>
    {toastNode}
  </>;
}
