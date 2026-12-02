"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, CalendarBlank, Clock, Info, LockSimple, Minus, Plus } from "@phosphor-icons/react";
import { arisanCreate, type ArisanCadence } from "@/app/actions";
import { Btn, PoweredByStellar } from "@/components/ui/kit";
import { isLocalPreview } from "@/lib/local-preview";
import { moneyInputToStroops } from "@/lib/money";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatArisanScheduleTime, parseArisanZonedDateTime } from "@/lib/arisan-schedule";
import { validArisanMapsUrl } from "@/lib/arisan-gatherings";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import type { AvailableBalance } from "@/lib/available-balance";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { commitPreviewArisanSession, previewArisanRoomKey } from "./arisan-preview";
import styles from "./PrototypeArisanCreateScreen.module.css";

const INTERVALS = ["Weekly, every 7 days", "Every 2 weeks, every 14 days", "Monthly, every 30 days"];
const INTERVAL_NAMES: ArisanCadence[] = ["Weekly", "Biweekly", "Monthly"];
const INTERVAL_DAYS = [7, 14, 30];
const ZONES = ["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"];
const MIN_SHARE_STROOPS = 89_230_769n;
const MAX_SHARE_STROOPS = 89_230_769_231n;
const USD_TO_XLM = 8.92307692;

type Step = 1 | 2 | 3;
type Moment = { date: string; time: string };
type SpendingResponse = { ok: true; ownerId: string; balance: AvailableBalance };

function validSpendingResponse(value: unknown): value is SpendingResponse {
  if (!value || typeof value !== "object") return false;
  const response = value as SpendingResponse;
  return response.ok === true && typeof response.ownerId === "string" && !!response.balance
    && [response.balance.availableStroops, response.balance.nativeStroops, response.balance.reserveStroops, response.balance.liabilitiesStroops].every(amount => typeof amount === "string" && /^\d{1,20}$/.test(amount));
}

function dateIn(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function usd(amount: number) {
  return `$${Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function xlm(amount: number) {
  return `${(amount * USD_TO_XLM).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} XLM`;
}

function dateLabel(value: string) {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function pickerDateLabel(value: string) {
  if (!value) return "Select date";
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function nextDraws(value: string, days: number) {
  if (!value) return "";
  return [1, 2, 3].map((n) => {
    const date = new Date(`${value}T00:00:00`);
    date.setDate(date.getDate() + n * days);
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }).join(", ");
}

function placeLabel(value: string) {
  try {
    const url = new URL(value);
    const query = url.searchParams.get("q") ?? url.pathname.match(/\/place\/([^/]+)/)?.[1];
    return query ? decodeURIComponent(query.replaceAll("+", " ")) : "Pinned place";
  } catch {
    return "Pinned place";
  }
}

function PickerField({ type, label, value, onChange }: { type: "date" | "time"; label: string; value: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const shown = type === "date" ? pickerDateLabel(value) : value || "Select time";
  const Icon = type === "date" ? CalendarBlank : Clock;
  function openPicker() {
    const control = input.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (control?.showPicker) control.showPicker();
    else control?.click();
  }
  return <span className={styles.pickerWrap}>
    <button type="button" className={styles.pickerField} aria-label={`${label}: ${shown}`} onClick={openPicker}>
      <span>{shown}</span><Icon size={18} aria-hidden="true" />
    </button>
    <input ref={input} className={styles.hiddenPicker} type={type} value={value} aria-label={label} tabIndex={-1} onChange={(event) => onChange(event.target.value)} />
  </span>;
}

export default function ArisanCreateScreen() {
  const router = useRouter();
  const back = useGoBack("/arisan");
  const submission = useUnresolvedSubmission("arisan:rooms");
  const spending = useOwnedAccountRead("/api/account/spending", validSpendingResponse);
  const [transitionPending, startTransition] = useTransition();
  const [step, setStep] = useState<Step>(1);
  const portalHost = useSyncExternalStore(
    () => () => {},
    () => typeof document === "undefined" ? null : document.getElementById("phone-layer"),
    () => null,
  );
  const [name, setName] = useState("");
  const [membersText, setMembersText] = useState("4");
  const [shareText, setShareText] = useState("10");
  const [firstDraw, setFirstDraw] = useState<Moment>({ date: dateIn(5), time: "19:00" });
  const [joinCloses, setJoinCloses] = useState<Moment>({ date: dateIn(3), time: "19:00" });
  const [cadence, setCadence] = useState<ArisanCadence>("Weekly");
  const [timeZone, setTimeZone] = useState("UTC");
  const [placeKind, setPlaceKind] = useState<"remote" | "place">("remote");
  const [mapsUrl, setMapsUrl] = useState("");
  const [editable, setEditable] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState(false);
  const pending = transitionPending || busy || submission.locked;

  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30_000);
    return () => clearInterval(timer);
  }, []);

  const members = Number(membersText);
  const share = Number(shareText);
  const memberCountOk = Number.isInteger(members) && members >= 4 && members <= 20;
  const shareStroops = moneyInputToStroops({ amount: shareText, currency: "en" });
  const shareOk = Number.isFinite(share) && share >= 1 && share <= 1000 && /^\d+(?:\.\d{1,2})?$/.test(shareText)
    && shareStroops !== null && shareStroops >= MIN_SHARE_STROOPS && shareStroops <= MAX_SHARE_STROOPS;
  const nameOk = name.trim().length >= 2 && name.trim().length <= 40 && new TextEncoder().encode(name.trim()).length <= 40;
  const basicsOk = nameOk && memberCountOk && shareOk;
  const deposit = members * share;
  const depositStroops = shareStroops === null ? null : shareStroops * BigInt(memberCountOk ? members : 0);
  const availableStroops = spending.value?.balance.availableStroops;
  const balanceShort = availableStroops !== undefined && depositStroops !== null && depositStroops > BigInt(availableStroops);
  const canCreateWithBalance = isLocalPreview || availableStroops !== undefined && depositStroops !== null && !balanceShort;
  const firstKocok = parseArisanZonedDateTime(firstDraw.date, firstDraw.time, timeZone);
  const joinDeadline = parseArisanZonedDateTime(joinCloses.date, joinCloses.time, timeZone);
  const placeOk = placeKind === "remote" || Boolean(mapsUrl.trim() && validArisanMapsUrl(mapsUrl.trim()));
  const scheduleOk = firstKocok !== null && joinDeadline !== null && joinDeadline > now && firstKocok > joinDeadline
    && firstKocok - now <= 365 * 86_400 && placeOk;
  const oftenIndex = Math.max(0, INTERVAL_NAMES.indexOf(cadence));
  const oftenDays = INTERVAL_DAYS[oftenIndex];
  const placeName = useMemo(() => placeKind === "remote" ? "Remote" : placeLabel(mapsUrl), [placeKind, mapsUrl]);
  // The USD figure is what the member agrees to; these are its XLM estimate, so
  // they follow the source's two decimals. The available-balance warning below
  // stays exact, because it is the limit the deposit is checked against.
  const shareXlm = shareStroops === null ? null : formatXlmDisplay(shareStroops, 2);
  const depositXlm = depositStroops === null ? null : formatXlmDisplay(depositStroops, 2);
  const scheduleError = firstKocok === null || joinDeadline === null
    ? "Choose a valid date, time and timezone."
    : joinDeadline <= now
      ? "The join deadline must be in the future."
      : firstKocok <= joinDeadline
        ? "The first draw comes after the join deadline."
        : firstKocok - now > 365 * 86_400
          ? "Choose a first draw within one year."
          : placeKind === "place" && !placeOk
            ? "Paste a supported Google Maps link starting with https://."
            : "";

  function backFromStep() {
    if (step === 1) back();
    else setStep((current) => (current - 1) as Step);
  }

  function createRoom() {
    if (!scheduleOk || !basicsOk || !canCreateWithBalance || firstKocok === null || joinDeadline === null || pending) return;
    setError("");
    setBusy(true);
    startTransition(async () => {
      if (isLocalPreview) {
        try {
          const draft = JSON.stringify({ id: 9001, name: name.trim(), members, share, sharePesos: share * 58, currency: "en", cadence, firstKocok, joinDeadline, timeZone, editable, placeKind, mapsUrl: mapsUrl.trim() });
          if (!commitPreviewArisanSession([{ key: previewArisanRoomKey(9001), value: null }, { key: "salapi.preview.arisan-cancelled.9001", value: null }, { key: "salapi.preview.arisan-draft", value: draft }])) throw new Error("Preview room could not be saved.");
          router.replace("/arisan/9001");
        } catch {
          setBusy(false);
          setError("Browser storage could not confirm the local room save. No room was opened. Try again.");
        }
        return;
      }
      try {
        const result = await submission.run(() => arisanCreate({
          name: name.trim(),
          memberTarget: members,
          share: { amount: shareText, currency: "en" },
          cadence,
          firstKocok,
          joinDeadline,
          timeZone,
          editable,
          placeKind,
          mapsUrl: placeKind === "place" ? mapsUrl.trim() : "",
        }));
        if (!result) { setBusy(false); return; }
        if (result.ok) {
          const query = new URLSearchParams();
          if (result.contractId) query.set("contract", result.contractId);
          if (!result.locationSaved) query.set("location", "needs-setup");
          router.replace(`/arisan/${result.id}${query.size ? `?${query.toString()}` : ""}`);
        } else {
          setBusy(false);
          setError(result.error || "Room creation could not be confirmed. Check your rooms before retrying.");
        }
      } catch {
        setBusy(false);
        setError("Room creation was interrupted. Check your rooms before retrying.");
      }
    });
  }

  const header = <header className={styles.header}>
    <button type="button" aria-label="Back" onClick={backFromStep}><ArrowLeft size={18} aria-hidden="true" /></button>
    <h1>Create a room</h1>
  </header>;

  return <div className={styles.screen} data-testid="arisan-create">
    <SubmissionStatusPanel guard={submission} />
    {header}
    <div className={styles.stepBar} role="group" aria-label={`Step ${step} / 3: ${["Set the terms", "Set the schedule", "Review"][step - 1]}`}>
      <div className={styles.stepMeta}><span>Step {step} / 3</span><span>{["Set the terms", "Set the schedule", "Review"][step - 1]}</span></div>
      <div className={styles.stepTrack} aria-hidden="true">{[1, 2, 3].map((number) => <span key={number} data-on={number <= step || undefined} />)}</div>
    </div>

    <header className={styles.intro}>
      <div>
        <h2>{step === 1 ? "Start something together." : step === 2 ? "Agree on the draw schedule." : "Check your circle."}</h2>
        <p>{step === 1 ? "Create a room, then invite people you know." : step === 2 ? "Everyone joins before the deadline. The first draw comes after it." : "Read the terms once more. Then invite people you know."}</p>
      </div>
      <Image src="/prototype-arisan/room-head.png" width={96} height={66} alt="" />
    </header>

    {step === 1 ? <>
      <section className={styles.formCard} aria-label="Room terms">
        <label className={styles.label} htmlFor="arisan-room-name">Room name</label>
        <input id="arisan-room-name" className={styles.textInput} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="off" placeholder="Enter room name" aria-invalid={name.length > 0 && !nameOk} />
        {name.length > 0 && !nameOk ? <p className={styles.errorHint}>Use 2 to 40 characters.</p> : null}
        <label className={`${styles.label} ${styles.membersLabel}`} htmlFor="arisan-room-members">Members</label>
        <div className={styles.stepper}>
          <button type="button" aria-label="One member fewer" disabled={members <= 4} onClick={() => setMembersText(String(Math.max(4, (Number.isInteger(members) ? members : 4) - 1)))}><Minus size={18} aria-hidden="true" /></button>
          <input id="arisan-room-members" value={membersText} inputMode="numeric" aria-invalid={membersText !== "" && !memberCountOk} onChange={(event) => /^\d{0,2}$/.test(event.target.value) && setMembersText(event.target.value)} />
          <button type="button" aria-label="One member more" disabled={members >= 20} onClick={() => setMembersText(String(Math.min(20, (Number.isInteger(members) ? members : 4) + 1)))}><Plus size={18} aria-hidden="true" /></button>
          <span>4 to 20</span>
        </div>
        {membersText !== "" && !memberCountOk ? <p className={styles.errorHint}>A room has 4 to 20 members.</p> : null}
        <label className={`${styles.label} ${styles.shareLabel}`} htmlFor="arisan-room-share">Share per round · USD</label>
        <div className={styles.moneyInput}><span>$</span><input id="arisan-room-share" className={styles.textInput} value={shareText} maxLength={12} inputMode="decimal" aria-invalid={shareText !== "" && !shareOk} onChange={(event) => setShareText(event.target.value)} /></div>
        <div className={styles.presets} aria-label="Share per round presets">
          {["10", "25", "50", "100"].map((value) => <button type="button" key={value} aria-pressed={shareText === value} onClick={() => setShareText(value)}>${value}</button>)}
        </div>
        {shareOk && shareXlm ? <p className={styles.xlmHint}>≈ {shareXlm} XLM per round</p> : <p className={styles.errorHint}>A share is $1 to $1,000.</p>}
      </section>
      {memberCountOk && shareOk ? <section className={styles.lockCard} aria-label="Deposit amount">
        <LockSimple size={20} aria-hidden="true" />
        <div><p className={styles.eyebrow}>You will lock</p><p className={styles.lockAmount}><strong>{usd(deposit)}</strong><span>({members} × {usd(share)})</span></p>
          <p className={styles.lockCopy}>Every member locks {members} × the share up front. Each round the whole pot goes to one member, picked at random, until all {members} have had a turn.</p>
          <p className={styles.lockCopy}>The deposit pays for every round, so nobody can take a pot and leave.</p>
        </div>
      </section> : null}
    </> : step === 2 ? <section className={styles.formCard} aria-label="Draw schedule">
      <div className={styles.dateGrid}>
        <div><label className={styles.label}>First draw date</label><PickerField type="date" label="First draw date" value={firstDraw.date} onChange={(date) => setFirstDraw((old) => ({ ...old, date }))} /></div>
        <div><label className={styles.label}>Draw time</label><PickerField type="time" label="Draw time" value={firstDraw.time} onChange={(time) => setFirstDraw((old) => ({ ...old, time }))} /></div>
      </div>
      <p className={`${styles.label} ${styles.fieldGroupLabel}`}>How often</p>
      <div className={styles.cadences} role="group" aria-label="How often">
        {INTERVALS.map((value, index) => <button type="button" key={value} aria-pressed={cadence === INTERVAL_NAMES[index]} onClick={() => setCadence(INTERVAL_NAMES[index])}>{INTERVAL_NAMES[index]}</button>)}
      </div>
      <p className={styles.scheduleHint}>{INTERVAL_NAMES[oftenIndex]}. Next draws: {nextDraws(firstDraw.date, oftenDays)}</p>
      <div className={`${styles.dateGrid} ${styles.deadlineGrid}`}>
        <div><label className={styles.label}>Join deadline</label><PickerField type="date" label="Join deadline" value={joinCloses.date} onChange={(date) => setJoinCloses((old) => ({ ...old, date }))} /></div>
        <div><label className={styles.label}>Deadline time</label><PickerField type="time" label="Deadline time" value={joinCloses.time} onChange={(time) => setJoinCloses((old) => ({ ...old, time }))} /></div>
      </div>
      <p className={styles.fieldHint}><Info size={15} weight="fill" aria-hidden="true" /><span>Every member joins and locks their deposit before this. After it, no one else can come in.</span></p>
      {scheduleError ? <p className={styles.errorHint} role="alert">{scheduleError}</p> : null}
      <label className={`${styles.label} ${styles.zoneLabel}`} htmlFor="arisan-room-zone">Agreed timezone</label>
      <select id="arisan-room-zone" className={`${styles.textInput} ${styles.zoneSelect}`} value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>{ZONES.map((zone) => <option key={zone}>{zone}</option>)}</select>
      <p className={`${styles.label} ${styles.fieldGroupLabel}`}>Where you meet</p>
      <div className={styles.meetingOptions} role="tablist" aria-label="Where you meet">
        <button type="button" role="tab" aria-selected={placeKind === "remote"} onClick={() => setPlaceKind("remote")}>Remote</button>
        <button type="button" role="tab" aria-selected={placeKind === "place"} onClick={() => setPlaceKind("place")}>In person</button>
      </div>
      {placeKind === "place" ? <><label className={`${styles.label} ${styles.zoneLabel}`} htmlFor="arisan-room-map">Maps link</label><input id="arisan-room-map" className={styles.textInput} value={mapsUrl} inputMode="url" placeholder="Paste a Google Maps link" onChange={(event) => setMapsUrl(event.target.value)} />{mapsUrl && !placeOk ? <p className={styles.errorHint}>Use an HTTPS Google Maps link.</p> : placeOk ? <p className={styles.scheduleHint}>{placeName}</p> : null}</> : null}
      <label className={styles.checkboxRow}><input type="checkbox" checked={editable} onChange={(event) => setEditable(event.target.checked)} /><span><strong>Editable later</strong><small>You can change the schedule until the room starts. Members are told when you do.</small></span></label>
    </section> : <>
      <section className={styles.reviewCard} aria-label="Room terms summary">
        <h3>{name.trim()}</h3>
        <dl>
          <div><dt>Members</dt><dd>{members}</dd></div>
          <div><dt>Share per round</dt><dd><strong>{usd(share)}</strong><small>≈ {shareXlm ? `${shareXlm} XLM` : xlm(share)}</small></dd></div>
          <div><dt>Payout per draw</dt><dd>{usd(share * members)}</dd></div>
          <div><dt>First draw</dt><dd>{firstKocok ? formatArisanScheduleTime(firstKocok, timeZone) : `${dateLabel(firstDraw.date)}, ${firstDraw.time}`}</dd></div>
          <div><dt>How often</dt><dd>{INTERVAL_NAMES[oftenIndex]}</dd></div>
          <div><dt>Join deadline</dt><dd>{joinDeadline ? formatArisanScheduleTime(joinDeadline, timeZone) : `${dateLabel(joinCloses.date)}, ${joinCloses.time}`}</dd></div>
          <div><dt>Timezone</dt><dd>{timeZone}</dd></div>
          <div><dt>Location</dt><dd>{placeName}</dd></div>
          <div><dt>Schedule</dt><dd>{editable ? "Editable later" : "Fixed"}</dd></div>
          <div><dt>Network fee</dt><dd>Free for now</dd></div>
          <div className={styles.total}><dt>Your upfront deposit</dt><dd>{usd(deposit)}{depositXlm ? <small>≈ {depositXlm} Testnet XLM</small> : null}</dd></div>
        </dl>
      </section>
      {isLocalPreview ? <p className={styles.fieldHint}>Creating locks your full deposit, {usd(deposit)} from your Salapi balance. You get it back if you cancel the room before it starts.</p>
        : balanceShort ? <p className={styles.errorHint} role="alert">That is more than your available balance of {availableStroops ? `${formatStroops(BigInt(availableStroops))} XLM` : "0 XLM"}. <Link className={styles.topUpLink} href="/receive">Add money</Link></p>
        : spending.status === "loading" ? <p className={styles.fieldHint} role="status">Checking your available Testnet XLM balance…</p>
        : spending.status === "guest" ? <p className={styles.errorHint} role="alert">Sign in to create a room. <Link className={styles.topUpLink} href="/signin">Sign in</Link></p>
        : spending.status === "unavailable" ? <p className={styles.errorHint} role="alert">Available balance is unavailable. <button type="button" className={styles.topUpLink} onClick={spending.refresh}>Refresh balance</button></p>
        : <p className={styles.fieldHint}>Creating locks your full deposit, {usd(deposit)} from your Salapi balance. You get it back if you cancel the room before it starts.</p>}
    </>}

    <footer className={styles.powered}><PoweredByStellar /></footer>
    {error ? <p className={styles.errorHint} role="alert">{error}</p> : null}
    {portalHost ? createPortal(<div className={`${styles.cta} ${step === 3 ? styles.ctaDouble : ""}`}>
      {step === 1 ? <Btn disabled={!basicsOk} onClick={() => setStep(2)} trailing={<ArrowRight size={17} aria-hidden="true" />}>Continue</Btn> : null}
      {step === 2 ? <Btn disabled={!scheduleOk} onClick={() => { spending.refresh(); setStep(3); }} trailing={<ArrowRight size={17} aria-hidden="true" />}>Review room terms</Btn> : null}
      {step === 3 ? <><Btn kind="secondary" disabled={pending} onClick={() => setStep(1)}>Edit terms</Btn><Btn disabled={pending || !basicsOk || !scheduleOk || !canCreateWithBalance} loading={pending} onClick={createRoom}>Create room</Btn></> : null}
    </div>, portalHost) : null}
  </div>;
}
