"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, CalendarBlank, Clock, Info, LockSimple, MapPin, Minus, Plus } from "@phosphor-icons/react";
import { arisanCreate, type ArisanCadence } from "@/app/actions";
import { Btn } from "@/components/ui/kit";
import { useT } from "@/components/I18nProvider";
import { PinnedBar } from "@/components/VaultParts";
import { isLocalPreview } from "@/lib/local-preview";
import { formatIllustrativeUsd, moneyInputToStroops } from "@/lib/money";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { parseArisanZonedDateTime } from "@/lib/arisan-schedule";
import { validArisanMapsUrl } from "@/lib/arisan-gatherings";
import { arisanCopy } from "@/lib/i18n/arisan-parity";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { useGoBack } from "@/lib/ui/useGoBack";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import type { AvailableBalance } from "@/lib/available-balance";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import { commitPreviewArisanSession, previewArisanRoomKey } from "./arisan-preview";
import styles from "./PrototypeArisanCreateScreen.module.css";

// Source INTERVALS: the chip shows the first part ("Every 2 weeks"); the contract keeps the cadence name.
const INTERVAL_LABELS = ["Weekly", "Every 2 weeks", "Monthly"];
const INTERVAL_NAMES: ArisanCadence[] = ["Weekly", "Biweekly", "Monthly"];
const INTERVAL_DAYS = [7, 14, 30];
const ZONES = ["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"];
const MIN_SHARE_STROOPS = 89_230_769n;
const MAX_SHARE_STROOPS = 89_230_769_231n;
const USD_TO_XLM = 8.92307692;
const STEP_NAMES = ["Set the terms", "Set the schedule", "Review"];
const FORM_PATH = "/arisan/new";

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

/** Source `day`: "8 Dec 2026", the style the review and the date fields share. */
function dateLabel(value: string) {
  if (!value) return "";
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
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

function PickerField({ type, label, value, empty, onChange }: { type: "date" | "time"; label: string; value: string; empty: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const shown = !value ? empty : type === "date" ? dateLabel(value) : value;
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

/** Source `MapPreview`: a drawn map tile, the place, the link, and a chevron. */
function MapPreview({ link, place }: { link: string; place: string }) {
  return <a className={styles.mapPreview} href={link} target="_blank" rel="noopener noreferrer">
    <span className={styles.mapTile} aria-hidden="true"><MapPin size={24} weight="fill" /></span>
    <span className={styles.mapText}><strong>{place}</strong><small>{link.replace(/^https?:\/\//, "")}</small></span>
    <ArrowRight size={16} aria-hidden="true" />
  </a>;
}

export default function ArisanCreateScreen() {
  const router = useRouter();
  const back = useGoBack("/arisan");
  const { locale } = useT();
  const copy = arisanCopy(locale);
  const submission = useUnresolvedSubmission("arisan:rooms");
  const spending = useOwnedAccountRead("/api/account/spending", validSpendingResponse);
  const [transitionPending, startTransition] = useTransition();
  // Back from adding money, the form is as it was left and opens on the review (source useKept).
  const [kept] = useState(() => isLocalPreview ? undefined : takeKept(typeof window === "undefined" ? FORM_PATH : window.location.pathname));
  const [step, setStep] = useState<Step>(kept ? 3 : 1);
  const [name, setName] = useState(kept?.name ?? "");
  const [membersText, setMembersText] = useState(kept?.members ?? "4");
  const [shareText, setShareText] = useState(kept?.share ?? "10");
  const [firstDraw, setFirstDraw] = useState<Moment>({ date: kept?.drawDate ?? dateIn(5), time: kept?.drawTime ?? "19:00" });
  const [joinCloses, setJoinCloses] = useState<Moment>({ date: kept?.closesDate ?? dateIn(3), time: kept?.closesTime ?? "19:00" });
  const [cadence, setCadence] = useState<ArisanCadence>(INTERVAL_NAMES.find(item => item === kept?.cadence) ?? "Weekly");
  const [timeZone, setTimeZone] = useState(ZONES.find(zone => zone === kept?.zone) ?? "UTC");
  const [placeKind, setPlaceKind] = useState<"remote" | "place">(kept?.placeKind === "place" ? "place" : "remote");
  const [mapsUrl, setMapsUrl] = useState(kept?.mapsUrl ?? "");
  const [editable, setEditable] = useState(kept ? kept.editable === "yes" : true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState(false);
  const pending = transitionPending || busy || submission.locked;
  const addMoney = useAddMoney(() => ({
    name, members: membersText, share: shareText, drawDate: firstDraw.date, drawTime: firstDraw.time,
    closesDate: joinCloses.date, closesTime: joinCloses.time, cadence, zone: timeZone, placeKind, mapsUrl, editable: editable ? "yes" : "",
  }));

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
  const mapsLinkOk = Boolean(mapsUrl.trim() && validArisanMapsUrl(mapsUrl.trim()));
  const placeOk = placeKind === "remote" || mapsLinkOk;
  const scheduleOk = firstKocok !== null && joinDeadline !== null && joinDeadline > now && firstKocok > joinDeadline
    && firstKocok - now <= 365 * 86_400 && placeOk;
  const oftenIndex = Math.max(0, INTERVAL_NAMES.indexOf(cadence));
  const oftenDays = INTERVAL_DAYS[oftenIndex];
  const oftenLabel = copy(INTERVAL_LABELS[oftenIndex]);
  const placeName = placeKind === "remote" ? copy("Remote") : placeLabel(mapsUrl);
  // The USD figure is what the member agrees to; these are its XLM estimate, so
  // they follow the source's two decimals.
  const shareXlm = shareStroops === null ? null : formatXlmDisplay(shareStroops, 2);
  const depositXlm = depositStroops === null ? null : formatXlmDisplay(depositStroops, 2);
  // A cleared date or time is empty, not wrong: Continue is off and an order error waits until all four are set.
  const allSet = Boolean(firstDraw.date && firstDraw.time && joinCloses.date && joinCloses.time);
  const scheduleError = !allSet ? ""
    : firstKocok === null || joinDeadline === null ? copy("Choose a valid date, time and timezone.")
      : joinDeadline <= now ? copy("The join deadline must be in the future.")
        : firstKocok <= joinDeadline ? copy("The first draw comes after the join deadline.")
          : firstKocok - now > 365 * 86_400 ? copy("Choose a first draw within one year.") : "";

  function backFromStep() {
    if (pending) return;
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
          setError(balanceMessage(locale, result.error) || copy("Room creation could not be confirmed. Check your rooms before retrying."));
        }
      } catch {
        setBusy(false);
        setError(copy("Room creation was interrupted. Check your rooms before retrying."));
      }
    });
  }

  const stepName = copy(STEP_NAMES[step - 1]);
  const stepLabel = copy("Step {n} / 3").replace("{n}", String(step));
  // The available balance in the deposit's own unit, with the exact limit it is checked against.
  const balanceLabel = availableStroops !== undefined ? `${formatIllustrativeUsd(availableStroops)} (${formatStroops(BigInt(availableStroops))} XLM)` : "";

  return <div className={styles.screen} data-testid="arisan-create">
    <SubmissionStatusPanel guard={submission} />
    <header className={styles.header}>
      <button type="button" aria-label={copy("Back")} onClick={backFromStep}><ArrowLeft size={18} aria-hidden="true" /></button>
      <h1>{copy("Create a room")}</h1>
    </header>
    <div className={styles.stepBar} role="group" aria-label={`${stepLabel}: ${stepName}`}>
      <div className={styles.stepMeta}><span>{stepLabel}</span><span>{stepName}</span></div>
      <div className={styles.stepTrack} aria-hidden="true">{[1, 2, 3].map((number) => <span key={number} data-on={number <= step || undefined} />)}</div>
    </div>

    <header className={styles.intro}>
      <div>
        <h2>{copy(step === 1 ? "Start something together." : step === 2 ? "Agree on the draw schedule." : "Check your circle.")}</h2>
        <p>{copy(step === 1 ? "Create a room, then invite people you know." : step === 2 ? "Everyone joins before the deadline. The first draw comes after it." : "Read the terms once more. Then invite people you know.")}</p>
      </div>
      <Image src="/prototype-arisan/room-head.png" width={96} height={66} alt="" />
    </header>

    {step === 1 ? <>
      <section className={styles.formCard} aria-label={copy("Room terms")}>
        <label className={styles.label} htmlFor="arisan-room-name">{copy("Room name")}</label>
        <input id="arisan-room-name" className={styles.textInput} value={name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="off" placeholder={copy("Enter room name")} />
        <label className={`${styles.label} ${styles.membersLabel}`} htmlFor="arisan-room-members">{copy("Members")}</label>
        <div className={styles.stepper}>
          <button type="button" aria-label={copy("One member fewer")} disabled={members <= 4} onClick={() => setMembersText(String(Math.max(4, (Number.isInteger(members) ? members : 4) - 1)))}><Minus size={18} aria-hidden="true" /></button>
          <input id="arisan-room-members" value={membersText} inputMode="numeric" autoComplete="off" aria-invalid={membersText !== "" && !memberCountOk} onChange={(event) => /^\d{0,2}$/.test(event.target.value) && setMembersText(event.target.value)} />
          <button type="button" aria-label={copy("One member more")} disabled={members >= 20} onClick={() => setMembersText(String(Math.min(20, (Number.isInteger(members) ? members : 4) + 1)))}><Plus size={18} aria-hidden="true" /></button>
          <span>{copy("4 to 20")}</span>
        </div>
        <label className={`${styles.label} ${styles.shareLabel}`} htmlFor="arisan-room-share">{copy("Share per round · USD")}</label>
        <div className={styles.moneyInput}><span>$</span><input id="arisan-room-share" className={styles.textInput} value={shareText} inputMode="decimal" autoComplete="off" aria-invalid={shareText !== "" && !shareOk} onChange={(event) => /^\d{0,4}(?:\.\d{0,2})?$/.test(event.target.value) && setShareText(event.target.value)} /></div>
        <div className={styles.presets} aria-label={copy("Share per round presets")}>
          {["10", "25", "50", "100"].map((value) => <button type="button" key={value} aria-pressed={shareText === value} onClick={() => setShareText(value)}>${value}</button>)}
        </div>
        {shareOk && shareXlm ? <p className={styles.xlmHint}>{copy("≈ {amount} XLM per round").replace("{amount}", shareXlm)}</p> : null}
        {membersText !== "" && !memberCountOk ? <p className={styles.errorHint} role="alert">{copy("A room has 4 to 20 members.")}</p> : null}
        {shareText !== "" && !shareOk ? <p className={styles.errorHint} role="alert">{copy("A share is $1 to $1,000.")}</p> : null}
      </section>
      {memberCountOk && shareOk ? <section className={styles.lockCard} aria-label={copy("Deposit amount")}>
        <LockSimple size={20} aria-hidden="true" />
        <div><p className={styles.eyebrow}>{copy("You will lock")}</p><p className={styles.lockAmount}><strong>{usd(deposit)}</strong><span>({members} × {usd(share)})</span></p>
          <p className={styles.lockCopy}>{copy("Every member locks {n} × the share up front. Each round the whole pot goes to one member, picked at random, until all {n} have had a turn.").replaceAll("{n}", String(members))}</p>
          <p className={styles.lockCopy}>{copy("The deposit pays for every round, so nobody can take a pot and leave.")}</p>
        </div>
      </section> : null}
    </> : step === 2 ? <section className={styles.formCard} aria-label={copy("Draw schedule")}>
      <div className={styles.dateGrid}>
        <div><label className={styles.label}>{copy("First draw date")}</label><PickerField type="date" label={copy("First draw date")} empty={copy("Select date")} value={firstDraw.date} onChange={(date) => setFirstDraw((old) => ({ ...old, date }))} /></div>
        <div><label className={styles.label}>{copy("Draw time")}</label><PickerField type="time" label={copy("Draw time")} empty={copy("Select time")} value={firstDraw.time} onChange={(time) => setFirstDraw((old) => ({ ...old, time }))} /></div>
      </div>
      <p className={`${styles.label} ${styles.fieldGroupLabel}`}>{copy("How often")}</p>
      <div className={styles.cadences} role="group" aria-label={copy("How often")}>
        {INTERVAL_NAMES.map((value, index) => <button type="button" key={value} aria-pressed={cadence === value} onClick={() => setCadence(value)}>{copy(INTERVAL_LABELS[index])}</button>)}
      </div>
      {firstDraw.date ? <p className={styles.scheduleHint}>{copy("{often}. Next draws: {dates}").replace("{often}", oftenLabel).replace("{dates}", nextDraws(firstDraw.date, oftenDays))}</p> : null}
      <div className={`${styles.dateGrid} ${styles.deadlineGrid}`}>
        <div><label className={styles.label}>{copy("Join deadline")}</label><PickerField type="date" label={copy("Join deadline")} empty={copy("Select date")} value={joinCloses.date} onChange={(date) => setJoinCloses((old) => ({ ...old, date }))} /></div>
        <div><label className={styles.label}>{copy("Deadline time")}</label><PickerField type="time" label={copy("Deadline time")} empty={copy("Select time")} value={joinCloses.time} onChange={(time) => setJoinCloses((old) => ({ ...old, time }))} /></div>
      </div>
      <p className={styles.fieldHint}><Info size={15} weight="fill" aria-hidden="true" /><span>{copy("Every member joins and locks their deposit before this. After it, no one else can come in.")}</span></p>
      {scheduleError ? <p className={styles.errorHint} role="alert">{scheduleError}</p> : null}
      <label className={`${styles.label} ${styles.zoneLabel}`} htmlFor="arisan-room-zone">{copy("Agreed timezone")}</label>
      <select id="arisan-room-zone" className={`${styles.textInput} ${styles.zoneSelect}`} value={timeZone} onChange={(event) => setTimeZone(event.target.value)}>{ZONES.map((zone) => <option key={zone}>{zone}</option>)}</select>
      <p className={`${styles.label} ${styles.fieldGroupLabel}`}>{copy("Where you meet")}</p>
      <div className={styles.meetingOptions} role="tablist" aria-label={copy("Where you meet")}>
        <button type="button" role="tab" aria-selected={placeKind === "remote"} onClick={() => setPlaceKind("remote")}>{copy("Remote")}</button>
        <button type="button" role="tab" aria-selected={placeKind === "place"} onClick={() => setPlaceKind("place")}>{copy("In person")}</button>
      </div>
      {placeKind === "place" ? <>
        <label className={`${styles.label} ${styles.mapLabel}`} htmlFor="arisan-room-map">{copy("Maps link")}</label>
        <input id="arisan-room-map" className={styles.textInput} value={mapsUrl} inputMode="url" autoComplete="off" placeholder={copy("Paste a Google Maps link")} aria-invalid={mapsUrl !== "" && !mapsLinkOk} onChange={(event) => setMapsUrl(event.target.value)} />
        {/* One hint, under the field, only once something was typed. Google Maps links only: the server keeps that allowlist. */}
        {mapsUrl !== "" && !mapsLinkOk ? <p className={styles.errorHint} role="alert">{copy("Paste the full Google Maps link, starting with https://")}</p> : null}
        {mapsLinkOk ? <MapPreview link={mapsUrl.trim()} place={placeName} /> : null}
      </> : null}
      <label className={styles.checkboxRow}><input type="checkbox" checked={editable} onChange={(event) => setEditable(event.target.checked)} /><span><strong>{copy("Editable later")}</strong><small>{copy("You can change the schedule until the room starts. Members are told when you do.")}</small></span></label>
    </section> : <>
      <section className={styles.reviewCard} aria-label={copy("Room terms summary")}>
        <h3>{name.trim()}</h3>
        <dl>
          <div><dt>{copy("Members")}</dt><dd>{members}</dd></div>
          <div><dt>{copy("Share per round")}</dt><dd><strong>{usd(share)}</strong><small>≈ {shareXlm ? `${shareXlm} XLM` : xlm(share)}</small></dd></div>
          <div><dt>{copy("Payout per draw")}</dt><dd>{usd(share * members)}</dd></div>
          <div><dt>{copy("First draw")}</dt><dd>{`${dateLabel(firstDraw.date)}, ${firstDraw.time}`}</dd></div>
          <div><dt>{copy("How often")}</dt><dd>{oftenLabel}</dd></div>
          <div><dt>{copy("Join deadline")}</dt><dd>{`${dateLabel(joinCloses.date)}, ${joinCloses.time}`}</dd></div>
          <div><dt>{copy("Timezone")}</dt><dd>{timeZone}</dd></div>
          <div><dt>{copy("Location")}</dt><dd>{placeName}</dd></div>
          <div><dt>{copy("Schedule")}</dt><dd>{editable ? copy("Editable later") : copy("Fixed")}</dd></div>
          <div><dt>{copy("Network fee")}</dt><dd>{copy("Free for now")}</dd></div>
          <div className={styles.total}><dt>{copy("Your upfront deposit")}</dt><dd>{usd(deposit)}{depositXlm ? <small>≈ {depositXlm} Testnet XLM</small> : null}</dd></div>
        </dl>
      </section>
      {!isLocalPreview && balanceShort ? <p className={styles.errorHint} role="alert">{copy("That is more than your balance of {amount}.").replace("{amount}", balanceLabel)}</p>
        : !isLocalPreview && spending.status === "loading" ? <p className={styles.fieldHint} role="status">{copy("Checking your available balance…")}</p>
        : !isLocalPreview && spending.status === "guest" ? <p className={styles.errorHint} role="alert">{copy("Sign in to create a room.")} <Link className={styles.topUpLink} href={`/signin?next=${encodeURIComponent(FORM_PATH)}`}>{copy("Sign in")}</Link></p>
        : !isLocalPreview && spending.status === "unavailable" ? <p className={styles.errorHint} role="alert">{copy("Your balance could not be loaded.")} <button type="button" className={styles.topUpLink} onClick={spending.refresh}>{copy("Try again")}</button></p>
        : <p className={styles.fieldHint}><Info size={15} weight="fill" aria-hidden="true" /><span>{copy("Creating locks your full deposit, {deposit} from your Salapi balance. You get it back if you cancel the room before it starts.").replace("{deposit}", usd(deposit))}</span></p>}
    </>}

    {error ? <p className={styles.errorHint} role="alert">{error}</p> : null}
    <PinnedBar>
      {step === 1 ? <Btn disabled={!basicsOk} onClick={() => setStep(2)} trailing={<ArrowRight size={17} aria-hidden="true" />}>{copy("Continue")}</Btn> : null}
      {step === 2 ? <Btn disabled={!scheduleOk} onClick={() => { spending.refresh(); setStep(3); }} trailing={<ArrowRight size={17} aria-hidden="true" />}>{copy("Review room terms")}</Btn> : null}
      {step === 3 ? <Btn kind="secondary" disabled={pending} onClick={() => setStep(1)}>{copy("Edit terms")}</Btn> : null}
      {step === 3 ? !isLocalPreview && balanceShort
        ? <Btn onClick={addMoney} trailing={<ArrowRight size={17} aria-hidden="true" />}>{copy("Add money")}</Btn>
        : <Btn disabled={pending || !basicsOk || !scheduleOk || !canCreateWithBalance} loading={pending} onClick={createRoom}>{pending ? copy("Creating…") : copy("Create room")}</Btn> : null}
    </PinnedBar>
  </div>;
}
