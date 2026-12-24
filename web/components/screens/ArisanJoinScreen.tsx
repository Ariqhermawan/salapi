"use client";
import { announceSuccessMotion } from "@/lib/ui/success-feedback";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { arisanJoin, arisanResolveCode, arisanRoomState } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import { T, Ico, Card, Btn } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import { isLocalPreview } from "@/lib/local-preview";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import styles from "./CampaignArisan.module.css";
import { commitPreviewArisanSession, readPreviewArisanRoom, savePreviewArisanRoom } from "./arisan-preview";
import { PREVIEW_WALLET } from "@/lib/local-preview";
import type { ArisanReviewedInvitation } from "@/lib/arisan-invitation";
import { formatIllustrativeUsd, pesosToStroopsExact } from "@/lib/money";
import { formatArisanScheduleTime } from "@/lib/arisan-schedule";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import { arisanCopy } from "@/lib/i18n/arisan-parity";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { FieldHint, PinnedBar, ScreenHeaderBar, ShortDoodle, TwoLine, VaultSheet } from "@/components/VaultParts";
import type { AvailableBalance } from "@/lib/available-balance";
import parity from "./ArisanParity.module.css";

// Source ROOM_CODE (store.ts): six uppercase letters or digits, with no O or I.
const INVITE_CODE = /^[A-HJ-NP-Z0-9]{6}$/;
/** Source `often`: an interval shown by its name ("Weekly"), never as seconds. */
function cadenceName(cadence: string, cadenceSecs: number | undefined, copy: (phrase: string) => string): string {
  const days = cadenceSecs && cadenceSecs % 86400 === 0 ? cadenceSecs / 86400 : null;
  if (days === 7 || (!cadenceSecs && cadence === "Weekly")) return copy("Weekly");
  if (days === 14 || (!cadenceSecs && cadence === "Biweekly")) return copy("Every 2 weeks");
  if (days === 30 || (!cadenceSecs && cadence === "Monthly")) return copy("Monthly");
  // Only an old fast-demo room has a non-standard interval; say exactly what it is.
  return cadenceSecs ? `${cadenceSecs} seconds between rounds (${isLocalPreview ? "local example" : "Testnet"})` : cadence;
}
const subscribeHydration = () => () => {};
const clientHydrationSnapshot = () => true;
const serverHydrationSnapshot = () => false;
type JoinRoom = { id: number; contractId?: string; name: string; memberTarget: number; memberCount: number; sharePesos: number; cadence: string; cadenceSecs?: number; status: string; isMember: boolean; joinDeadline: number; firstKocok?: number; timeZone?: string | null; shareStroops?: string; depositStroops?: string; viewer?: string | null };
type ReviewedInvite = Readonly<{ room: Readonly<JoinRoom>; invitation: Readonly<ArisanReviewedInvitation> }>;
type SpendingResponse = { ok: true; ownerId: string; balance: AvailableBalance };
function validSpendingResponse(value: unknown): value is SpendingResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as SpendingResponse;
  return response.ok === true && typeof response.ownerId === "string" && !!response.balance
    && typeof response.balance.availableStroops === "string" && /^\d{1,20}$/.test(response.balance.availableStroops);
}
function formatXlm(stroops: string) {
  const value = BigInt(stroops);
  return `${value / 10_000_000n}.${(value % 10_000_000n).toString().padStart(7, "0")}`;
}

export default function ArisanJoinScreen() {
  const submission = useUnresolvedSubmission("arisan:rooms");
  const { t, locale } = useT();
  const router = useRouter();
  const goBack = useGoBack("/arisan");
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrationSnapshot, serverHydrationSnapshot);
  const [code, setCode] = useState("");
  const reopened = useRef(false);
  const [, start] = useTransition();
  const [activeOperation, setActiveOperation] = useState<"review" | "join" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const operation = useRef<"review" | "join" | null>(null);
  const reviewRequest = useRef(0);
  const mounted = useRef(true);
  const reviewedRef = useRef<ReviewedInvite | null>(null);
  const pending = activeOperation !== null || submission.locked;
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState<ReviewedInvite | null>(null);
  const [reviewClock, setReviewClock] = useState(0);
  const room = reviewed?.room ?? null;

  const canSubmit = INVITE_CODE.test(code);
  const copy = arisanCopy(locale);
  const spending = useOwnedAccountRead(isLocalPreview ? null : "/api/account/spending", validSpendingResponse);
  const availableStroops = spending.status === "ready" && spending.value ? BigInt(spending.value.balance.availableStroops) : null;
  const balanceShort = !!reviewed && availableStroops !== null && BigInt(reviewed.invitation.depositStroops) > availableStroops;
  // Live, as the source: a character a code can never hold shows at once; the rest once all six are typed.
  const codeProblem = code.length > 0 && (/[^A-HJ-NP-Z0-9]/.test(code) || (code.length === 6 && !INVITE_CODE.test(code)));

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; operation.current = null; reviewedRef.current = null; };
  }, []);
  // Add money keeps the code: the top-up returns to /arisan/join?code=…, which reopens the invitation once.
  useEffect(() => {
    if (!hydrated || reopened.current || typeof window === "undefined") return;
    reopened.current = true;
    const kept = /[?&]code=([A-HJ-NP-Z0-9]{6})(?:&|$)/.exec(window.location?.search ?? "")?.[1];
    if (!kept) return;
    const timer = setTimeout(() => { setCode(kept); review(kept); }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  useEffect(() => {
    if (!room || room.joinDeadline <= reviewClock) return;
    const timer = setTimeout(() => { if (mounted.current) setReviewClock(Math.floor(Date.now() / 1000)); }, Math.min(2147483647, Math.max(0, room.joinDeadline * 1000 - Date.now())));
    return () => clearTimeout(timer);
  }, [room, reviewClock]);

  function resetReview() {
    if (!mounted.current || operation.current === "join" || submission.locked) return;
    reviewRequest.current++;
    operation.current = null;
    reviewedRef.current = null;
    setActiveOperation(null);
    setReviewed(null);
    setConfirming(false);
    setError(null);
  }

  function back() {
    if (!mounted.current || operation.current === "join" || submission.locked) return;
    if (confirming) { setConfirming(false); setError(null); return; }
    const wasReviewed = reviewedRef.current !== null;
    resetReview();
    if (!wasReviewed) goBack();
  }

  function clean(s: string): string {
    return s.toUpperCase().replace(/\s+/g, "").slice(0, 6);
  }

  function submit() {
    if (!mounted.current || operation.current || submission.locked || !reviewed || reviewedRef.current !== reviewed) return;
    const accepted = reviewed;
    const acceptedRoom = accepted.room;
    if (acceptedRoom.isMember || acceptedRoom.status !== "Open" || acceptedRoom.memberCount >= acceptedRoom.memberTarget) return;
    if (acceptedRoom.joinDeadline <= Math.floor(Date.now() / 1000)) {
      setReviewClock(Math.floor(Date.now() / 1000));
      setError("This invitation has expired. Use another invite or ask the host for an open room.");
      return;
    }
    operation.current = "join";
    setActiveOperation("join");
    setError(null);
    start(async () => {
      let joined = false;
      try {
        if (isLocalPreview) {
          try {
            const saved = readPreviewArisanRoom(acceptedRoom.id, true);
            const changes = [{ key: "salapi.preview.arisan-left", value: null }, { key: "salapi.preview.arisan-joined", value: "1" }];
            if (saved && !saved.isMember) {
              const seats = [...saved.seats.filter(seat => !seat.isYou), { addr: PREVIEW_WALLET.address, label: "Ariqhermawan", won: false, committed: false, revealed: false, isYou: true, fundedStroops: saved.depositStroops }];
              if (!savePreviewArisanRoom({ ...saved, seats, memberCount: seats.length, isMember: true, isHost: false, canUseDemoFriends: false, readyToStart: false, code: "FAM234" }, changes)) throw new Error("Preview membership could not be saved.");
            } else if (!commitPreviewArisanSession(changes)) throw new Error("Preview membership could not be saved.");
            if (!mounted.current) return;
            joined = true;
            reviewedRef.current = null;
            announceSuccessMotion("Arisan funding demo complete. No tokens moved."); router.replace(`/arisan/${acceptedRoom.id}`);
          } catch { if (mounted.current) setError("Browser storage could not confirm the local membership save. No room was opened and no tokens moved. Check the local room before retrying."); }
          return;
        }
        try {
          const r = await submission.run(() => arisanJoin(accepted.invitation));
          if (!mounted.current || reviewedRef.current !== accepted || !r) return;
          if (r.ok) {
            joined = true;
            reviewedRef.current = null;
            announceSuccessMotion("Arisan contribution confirmed on Testnet."); router.replace(`/arisan/${r.id}${r.contractId ? `?contract=${encodeURIComponent(r.contractId)}` : ""}`);
          } else {
            setError(balanceMessage(locale, r.error) || t("arisan.somethingWrong"));
          }
        } catch { if (mounted.current) setError("Joining was interrupted. Check whether you joined before retrying."); }
      } finally {
        if (!joined && mounted.current) { operation.current = null; setActiveOperation(null); }
      }
    });
  }
  function continueToConfirm() {
    if (!mounted.current || pending || !reviewed || reviewedRef.current !== reviewed) return;
    if (reviewed.room.isMember || balanceShort) return;
    setError(null);
    setConfirming(true);
  }
  function review(requestedCode: string = code) {
    if (!mounted.current || operation.current || submission.locked || !INVITE_CODE.test(requestedCode)) return;
    const request = ++reviewRequest.current;
    const isCurrent = () => mounted.current && reviewRequest.current === request && operation.current === "review";
    operation.current = "review";
    reviewedRef.current = null;
    setReviewed(null);
    setActiveOperation("review");
    setError(null);
    start(async () => {
      function accept(current: JoinRoom) {
        if (!isCurrent()) return;
        if (!Number.isSafeInteger(current.id) || current.id < 1 || !Number.isInteger(current.memberTarget) || current.memberTarget < 3 || current.memberTarget > 20 || !Number.isInteger(current.memberCount) || current.memberCount < 0 || current.memberCount > current.memberTarget || !Number.isFinite(current.sharePesos) || current.sharePesos <= 0 || !Number.isSafeInteger(current.joinDeadline) || current.joinDeadline < 0) {
          setError("Room terms could not be verified. Please retry.");
          return;
        }
        const shareStroops = isLocalPreview ? pesosToStroopsExact(String(current.sharePesos))?.toString() : current.shareStroops;
        const depositStroops = isLocalPreview && shareStroops ? (BigInt(shareStroops) * BigInt(current.memberTarget)).toString() : current.depositStroops;
        const viewer = isLocalPreview ? PREVIEW_WALLET.address : current.viewer;
        if (typeof shareStroops !== "string" || !/^[1-9]\d{0,38}$/.test(shareStroops) || typeof depositStroops !== "string" || !/^[1-9]\d{0,38}$/.test(depositStroops) || BigInt(depositStroops) !== BigInt(shareStroops) * BigInt(current.memberTarget) || typeof viewer !== "string" || !/^G[A-Z2-7]{55}$/.test(viewer)) {
          setError("Room terms could not be verified. Please retry.");
          return;
        }
        const accepted = Object.freeze({ room: Object.freeze({ ...current }), invitation: Object.freeze({ ...(current.contractId ? { contractId: current.contractId } : {}), code: requestedCode, roomId: current.id, memberTarget: current.memberTarget, shareStroops, depositStroops, viewer }) });
        reviewedRef.current = accepted;
        setReviewed(accepted);
        setReviewClock(Math.floor(Date.now() / 1000));
      }
      try {
        if (isLocalPreview) {
          if (requestedCode !== "FAM234") { setError("This local example uses invite code FAM234."); return; }
          const saved = readPreviewArisanRoom(1);
          if (saved) { accept(saved); return; }
          const now = Math.floor(Date.now()/1000);
          accept({ id: 1, name: "Family Circle", memberTarget: 4, memberCount: 2, sharePesos: 145, cadence: "Weekly", cadenceSecs: 604800, status: "Open", isMember: false, joinDeadline: now+86400, firstKocok: now+172800, timeZone: "UTC" }); return;
        }
        const resolved = await arisanResolveCode(requestedCode);
        if (!isCurrent()) return;
        if (!resolved.ok) { setError(resolved.error); return; }
        if (resolved.code !== requestedCode) { setError("The invitation changed. Please review it again."); return; }
        const current = await arisanRoomState(resolved.id, resolved.contractId);
        if (!isCurrent()) return;
        if (!current.ready || current.id !== resolved.id) { setError("Room terms could not load. Please retry."); return; }
        accept(current);
      } catch { if (isCurrent()) setError("Room terms could not load. Please retry."); }
      finally { if (isCurrent()) { operation.current = null; setActiveOperation(null); } }
    });
  }

  const when = (seconds?: number, zone?: string | null) => seconds && zone ? formatArisanScheduleTime(seconds, zone, ({ en: "en-GB", id: "id-ID", tl: "fil-PH", vi: "vi-VN" } as const)[locale]) : seconds ? new Date(seconds * 1000).toLocaleString() : copy("See the room schedule");
  const addMoney = () => router.push(`/topup?next=${encodeURIComponent(`/arisan/join?code=${code}`)}`);
  // The share the host set, in the same dollars the create screen showed (its fixed Testnet
  // equivalent), with the exact XLM the contract locks beside it.
  const usd = (stroops: string) => formatIllustrativeUsd(stroops);
  const amount = (stroops: string) => <TwoLine main={usd(stroops)} sub={`${formatXlm(stroops)} XLM`} />;
  const closedReason = !room || room.isMember ? null
    : room.status !== "Open" ? copy("This room is no longer open to join.")
      : room.memberCount >= room.memberTarget ? copy("This room is full.")
        : room.joinDeadline <= reviewClock ? copy("The join deadline has passed.") : null;
  return (
    <div className={parity.screen}>
      <SubmissionStatusPanel guard={submission} />
      <ScreenHeaderBar title={confirming ? copy("Confirm") : copy("Join a room")} backLabel="Back to arisan rooms" onBack={back} disabled={activeOperation === "join" || submission.locked} />

      {confirming && room && reviewed ? <div className={styles.body}>
        <header className={styles.confirmIntro}><span>{copy("Joining {name}").replace("{name}", room.name)}</span><h1>{copy("Lock your deposit.")}</h1><p>{copy("This is the last step. Your deposit leaves your balance when you confirm.")}</p></header>
        <section className={styles.lockCard} aria-label="Deposit to lock">
          <span className={styles.lockIcon} aria-hidden="true">{Ico.lock({ size: 19, c: T.action })}</span>
          <div><p className={styles.eyebrow}>{copy("You will lock")}</p><p className={styles.lockAmount}><strong>{usd(reviewed.invitation.depositStroops)}</strong><span>({room.memberTarget} × {usd(reviewed.invitation.shareStroops)}) · {formatXlm(reviewed.invitation.depositStroops)} Testnet XLM</span></p><p className={styles.lockCopy}>{copy("This covers your share across all {n} rounds. No additional deposit is due each round.").replace("{n}", String(room.memberTarget))}</p></div>
        </section>
        <dl className={styles.confirmRows}>
          <div><dt>{copy("Room")}</dt><dd>{room.name}</dd></div>
          <div><dt>{copy("First draw")}</dt><dd>{when(room.firstKocok, room.timeZone)}</dd></div>
          <div><dt>{copy("If the room is cancelled")}</dt><dd>{copy("Deposit returned")}</dd></div>
        </dl>
        <p className={styles.confirmHint}>{copy("The contract runs each draw after the entry and reveal windows close. If no member reveals, the contract uses a predictable fallback rather than a fresh random draw. Testnet XLM has no monetary value.")}</p>
        {closedReason ? <FieldHint tone="error">{closedReason}</FieldHint> : null}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <PinnedBar><Btn kind="secondary" onClick={back} disabled={pending}>{copy("Back")}</Btn><Btn onClick={submit} disabled={pending || !!closedReason} loading={pending}>{isLocalPreview ? "Join local example" : copy("Confirm and join")}</Btn></PinnedBar>
      </div> : <>
      <div className={parity.shortBody}>
        <Card p={20}>
          <label htmlFor="room-code" className={parity.fieldLabel}>{t("arisan.join.codeLabel")}</label>
          <input
            id="room-code"
            className={parity.codeInput}
            value={code}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            maxLength={6}
            placeholder={copy("Enter code")}
            aria-invalid={codeProblem}
            disabled={!hydrated || pending || !!reviewed}
            onChange={(e) => { if (!mounted.current || operation.current || submission.locked) return; reviewRequest.current++; reviewedRef.current = null; setReviewed(null); setCode(clean(e.target.value)); setError(null); }}
            onKeyDown={event => { if (event.key === "Enter") review(); }}
          />
          {codeProblem ? <FieldHint tone="error">{copy("Enter 6 uppercase letters or digits. No O or I.")}</FieldHint> : null}
          {isLocalPreview ? <p className={parity.hint}>Use FAM234 to try the local join flow. Example data only.</p> : null}
          {error && !reviewed ? <FieldHint tone="error">{error}</FieldHint> : null}
        </Card>
        <ShortDoodle kind="people" />
      </div>
      <PinnedBar>
        <Btn kind="primary" onClick={() => review()} disabled={!hydrated || !canSubmit || codeProblem || pending || !!reviewed} loading={pending}>{copy("Continue")}</Btn>
      </PinnedBar>
      <VaultSheet open={!!(room && reviewed)} onClose={resetReview} title={copy("Review invitation")}>
        {room && reviewed ? <>
          <dl className={styles.confirmRows}>
            <div><dt>{copy("Room")}</dt><dd>{room.name}</dd></div>
            <div><dt>{copy("Members")}</dt><dd>{copy("{joined} of {members} joined").replace("{joined}", String(room.memberCount)).replace("{members}", String(room.memberTarget))}</dd></div>
            <div><dt>{copy("Share per round")}</dt><dd>{amount(reviewed.invitation.shareStroops)}</dd></div>
            <div><dt>{copy("First draw")}</dt><dd>{when(room.firstKocok, room.timeZone)}</dd></div>
            <div><dt>{copy("How often")}</dt><dd>{cadenceName(room.cadence, room.cadenceSecs, copy)}</dd></div>
            <div><dt>{copy("Join deadline")}</dt><dd>{when(room.joinDeadline, room.timeZone)}</dd></div>
            <div><dt>{copy("Your deposit")}</dt><dd>{amount(reviewed.invitation.depositStroops)}</dd></div>
          </dl>
          {closedReason ? <FieldHint tone="error">{closedReason}</FieldHint>
            : balanceShort ? <FieldHint tone="error">{copy("That is more than your balance of {amount}.").replace("{amount}", usd(availableStroops!.toString()))}</FieldHint>
            : <FieldHint>{copy("Joining locks your full deposit, {deposit} from your Salapi balance. You get it back if the room is cancelled before it starts.").replace("{deposit}", usd(reviewed.invitation.depositStroops))}</FieldHint>}
          <div className={styles.reviewActions}>{room.isMember ? <Btn onClick={() => router.push(`/arisan/${room.id}`)}>{copy("View your room")}</Btn>
            : balanceShort && !closedReason ? <Btn onClick={addMoney}>{copy("Add money")}</Btn>
              : <Btn onClick={continueToConfirm} disabled={pending || !!closedReason}>{copy("Continue")}</Btn>}<Btn kind="secondary" onClick={resetReview} disabled={pending}>{copy("Cancel")}</Btn></div>
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </> : null}
      </VaultSheet>
      </>}
    </div>
  );
}
