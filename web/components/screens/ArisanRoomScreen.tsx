"use client";
import SuccessMotion from "@/components/ui/SuccessMotion";

import { useEffect, useRef, useState, useTransition } from "react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  arisanRoomState,
  arisanStart,
  arisanCancel,
  arisanLeave,
  arisanCommit,
  arisanReveal,
  arisanFinalize,
  arisanFriendsCommit,
  arisanFriendsReveal,
  arisanFriendsJoin,
  arisanPostpone,
  arisanUpdateRoomSchedule,
  arisanSignDrawV42,
  arisanDrawV42,
  arisanReleaseFundV42,
  arisanCloseStalledV42,
} from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { VALUE_UNAVAILABLE, xlmNowFigure } from "@/lib/xlm-dollars";
import {
  T,
  Ico,
  AppBar,
  IconButton,
  Btn,
  Chip,
  PoweredByStellar,
} from "@/components/ui/kit";
import { formatLocal } from "@/lib/ui/currency";
import { isLocalPreview, PREVIEW_WALLET as PREVIEW_ACCOUNT } from "@/lib/local-preview";
import { useUnresolvedSubmission } from "@/lib/ui/useUnresolvedSubmission";
import SubmissionStatusPanel from "@/components/ui/SubmissionStatusPanel";
import styles from "./ArisanRoomRevamp.module.css";
import { accountCopy } from "@/lib/i18n/revamp-account";
import { choosePreviewArisanWinner, readPreviewArisanRoom, savePreviewArisanRoom, type PreviewArisanChange } from "./arisan-preview";
import { pesosToStroopsExact } from "@/lib/money";
import { formatArisanScheduleTime, parseArisanZonedDateTime } from "@/lib/arisan-schedule";
import { arisanDrawRecovery, arisanRoomCopy, arisanViewerIdentity, arisanViewerRole } from "@/lib/arisan-room-guidance";
import { arisanClosed, arisanHref } from "@/lib/arisan-availability";
import { arisanMemberName, type ArisanMemberIdentity as MemberIdentity } from "@/lib/arisan-member-identity";
import { useArisanMemberIdentities } from "@/lib/ui/useArisanMemberIdentities";
import { ArisanMemberAvatar, ArisanMemberIdentity } from "@/components/ArisanMemberIdentity";
import ArisanGatheringPanel from "./ArisanGatheringPanel";
import ArisanInboxLink from "@/components/ArisanInboxLink";
import { VaultSheet } from "@/components/VaultParts";
import { arisanCopy } from "@/lib/i18n/arisan-parity";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { failureSentence } from "@/lib/spend-check";
import parity from "./ArisanParity.module.css";
const PREVIEW_WALLET = PREVIEW_ACCOUNT.address;

type State = Awaited<ReturnType<typeof arisanRoomState>>;
type FinalizeResult = Awaited<ReturnType<typeof arisanFinalize>>;
type ReadyRoom = Extract<State, { ready: true }>;
type PreviewAction = "join" | "start" | "cancel" | "leave" | "commit" | "friendsCommit" | "reveal" | "friendsReveal" | "postpone";
type ScheduleDraft = { firstDate: string; firstTime: string; deadlineDate: string; deadlineTime: string; cadence: "Weekly" | "Biweekly" | "Monthly"; timeZone: string };
type PreviewScenario = "countdown" | "draw-member" | "draw-master" | "master-away";
const PREVIEW_SCENARIO_LABEL: Record<PreviewScenario, string> = {
  countdown: "Full room · Countdown",
  "draw-member": "Draw day · Member",
  "draw-master": "Draw day · Room Master",
  "master-away": "Room Master away",
};
function loadLocalRoom(roomId: number, scenario?: PreviewScenario): ReadyRoom {
  const saved = readPreviewArisanRoom(roomId);
  if (saved && !scenario) return saved;
  const time = Math.floor(Date.now()/1000);
  let draft: { id: number; name: string; members: number; share: number; sharePesos?: number; cadence: "Weekly" | "Biweekly" | "Monthly" } | null = null;
  try { draft = JSON.parse(sessionStorage.getItem("salapi.preview.arisan-draft") || "null"); } catch { /* A previous browser session may have stored an invalid draft. */ }
  const created = roomId === 9001 && draft?.id === 9001;
  let joined = false; let left = false; let cancelled = false;
  try {
    joined = roomId === 1 && sessionStorage.getItem("salapi.preview.arisan-joined") === "1";
    left = roomId === 1 && sessionStorage.getItem("salapi.preview.arisan-left") === "1";
    cancelled = sessionStorage.getItem(`salapi.preview.arisan-cancelled.${roomId}`) === "1";
  } catch { /* Initial restore remains tolerant; every mutation requires checked storage. */ }
  const active = roomId === 2;
  const target = created && draft && Number.isInteger(draft.members) && draft.members >= 3 && draft.members <= 20 ? draft.members : active ? 5 : 4;
  const draftShare = created && draft ? (draft.sharePesos ?? draft.share) : null;
  const share = draftShare !== null && Number.isFinite(draftShare) && draftShare > 0 ? draftShare : active ? 290 : 145;
  const shareStroops = pesosToStroopsExact(String(share)) ?? 0n;
  const isHost = !active && !joined && !left;
  const names = created ? ["Ariqhermawan"] : active ? ["Ariqhermawan", "Farrel", "Maya", "Rina", "Bayu"] : ["Ariqhermawan", "Farrel"];
  const seats = names.map((label,i) => ({ addr: i === 0 ? PREVIEW_WALLET : `LOCAL_MEMBER_${i}`, label, fundedStroops: (shareStroops * BigInt(target)).toString(), won: active && i === 1, committed: active && i === 2, revealed: false, isYou: i === 0 })).filter(seat => !left || !seat.isYou);
  const room: ReadyRoom = { ready: true, id: roomId, protocolVersion: 1, v42: null, viewer: PREVIEW_WALLET, viewerIdentity: "unverified", name: created && draft ? draft.name : active ? "Kapitbahay Circle" : "Family Circle", code: left ? null : created ? "NEW234" : active ? "DRW789" : "FAM234", host: joined || left || active ? "LOCAL_MEMBER_1" : PREVIEW_WALLET, hostLabel: joined || left || active ? "Farrel" : "Ariqhermawan", cadence: created && draft ? draft.cadence : active ? "Biweekly" : "Weekly", cadenceSecs: 604800, memberTarget: target, memberCount: seats.length, sharePesos: share, shareStroops: shareStroops.toString(), depositStroops: (shareStroops * BigInt(target)).toString(), sharePeso: String(share), potPesos: share*target, potPeso: String(share*target), status: cancelled ? "Dissolved" : active ? "Active" : "Open", round: active ? 2 : 0, drawPhase: active ? "Commit" : null, firstKocok: time+86400, joinDeadline: time+43200, timeZone: null, scheduleEditable: false, commitAt: time+3600, revealAt: time+7200, nextActionAt: time+3600, commitCount: active ? 1 : 0, revealCount: 0, eligibleCount: active ? 3 : target, seats, winners: active ? [{ round: 1, addr: "LOCAL_MEMBER_1", label: "Farrel", ts: time-604800 }] : [], isMember: !left, isHost, canUseDemoFriends: isHost, readyToStart: !cancelled && !active && !joined && !left && seats.length === target, canCommit: active, canReveal: false, canFinalize: false };
  if (!scenario) return room;
  if (scenario === "countdown") {
    const seats = [...room.seats];
    while (seats.length < room.memberTarget) {
      const index = seats.length;
      seats.push({ addr: `LOCAL_MEMBER_${index}`, label: ["Maya", "Rina", "Bayu", "Nadia", "Lila"][index % 5], fundedStroops: room.depositStroops, won: false, committed: false, revealed: false, isYou: false });
    }
    return { ...room, seats, memberCount: seats.length, status: "Open", drawPhase: null, round: 0, isHost: true, host: PREVIEW_WALLET, hostLabel: "Ariqhermawan", readyToStart: true, canCommit: false };
  }
  if (scenario === "draw-member") return { ...room, status: "Active", drawPhase: "Commit", round: 2, isHost: false, canCommit: true, canReveal: false, canFinalize: false };
  if (scenario === "master-away") return { ...room, status: "Active", drawPhase: "Reveal", round: 2, host: "LOCAL_MEMBER_1", hostLabel: "Farrel", isHost: false, canCommit: false, canReveal: false, canFinalize: false, nextActionAt: time - 60 };
  const resolvedSeats = room.seats.map(seat => ({ ...seat, committed: !seat.won, revealed: !seat.won }));
  return { ...room, status: "Active", drawPhase: "Finalizable", round: 2, host: PREVIEW_WALLET, hostLabel: "Ariqhermawan", isHost: true, seats: resolvedSeats, commitCount: resolvedSeats.filter(seat => seat.committed).length, revealCount: resolvedSeats.filter(seat => seat.revealed).length, canCommit: false, canReveal: false, canFinalize: true };
}

function formatXlm(stroops: string) {
  const value = BigInt(stroops);
  return `${value / 10_000_000n}.${(value % 10_000_000n).toString().padStart(7, "0")}`;
}

const RING = ["#FDE6D9", "#DCEAF8", "#E8E3FA", "#DDF1E5", "#FBEAE0", "#E1ECF6"];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function scheduleDraftFromRoom(room: ReadyRoom): ScheduleDraft {
  const timeZone = room.timeZone ?? "UTC";
  const fields = (seconds: number) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(seconds * 1000));
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? "";
    return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
  };
  const first = fields(room.firstKocok), deadline = fields(room.joinDeadline);
  return { firstDate: first.date, firstTime: first.time, deadlineDate: deadline.date, deadlineTime: deadline.time, cadence: room.cadence, timeZone };
}

function fmtCountdown(secs: number): string {
  if (secs <= 0) return "ready";
  const d = Math.floor(secs / 86_400);
  const h = Math.floor((secs % 86_400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m === 0) return `${Math.ceil(secs)}s`;
  return `${m}m`;
}

function ringPos(i: number, total: number, r: number, w: number) {
  const a = (i / total) * Math.PI * 2 - Math.PI / 2;
  return {
    left: `calc(50% + ${Math.cos(a) * r}px - ${w / 2}px)`,
    top: `calc(50% + ${Math.sin(a) * r}px - ${w / 2}px)`,
  };
}

// ─────────────────────────────────────────────────────────────
// Kocok roulette overlay — lands on the winner the contract returned.
// The animation is presentation only. finalize_draw combines the secrets
// revealed on-chain, pays the selected eligible member, and returns that
// address. The browser never supplies a winner or random index.
// ─────────────────────────────────────────────────────────────
function Roulette({
  seats,
  winnerIdx,
  onDone,
}: {
  seats: { addr: string; label: string; won: boolean; isYou: boolean; identity?: MemberIdentity }[];
  winnerIdx: number;
  onDone: () => void;
}) {
  const { t } = useT();
  const [phase, setPhase] = useState<"spin" | "land">("spin");
  const [pointer, setPointer] = useState(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let i = 0;
    tickRef.current = setInterval(() => {
      i++;
      setPointer((p) => (p + 1) % seats.length);
      // Decelerate then land on winnerIdx.
      if (i > 18) {
        if (tickRef.current) clearInterval(tickRef.current);
        setPointer(winnerIdx);
        setPhase("land");
        setTimeout(onDone, 1800);
      }
    }, 80);
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winnerIdx]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        background: "rgba(11,18,32,0.86)",
        backdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div style={{ color: "#fff", fontWeight: 700, letterSpacing: "0.16em", fontSize: 11, textTransform: "uppercase", opacity: 0.7 }}>
        {phase === "spin" ? t("arisan.kocok.spinning") : t("arisan.kocok.winner")}
      </div>
      <div style={{ position: "relative", width: 280, height: 280, marginTop: 14 }}>
        <div style={{ position: "absolute", inset: 0, borderRadius: 99, border: "2px dashed rgba(255,255,255,0.25)" }} />
        {seats.map((m, i) => {
          const pos = ringPos(i, seats.length, 110, 56);
          const active = i === pointer;
          return (
            <div
              key={m.addr}
              style={{
                position: "absolute",
                ...pos,
                width: 56,
                height: 56,
                borderRadius: 99,
                background: RING[i % RING.length],
                color: "#3d2a18",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: active ? 18 : 14,
                fontWeight: 700,
                transition: "all .25s",
                boxShadow: active
                  ? "0 0 0 4px #fff, 0 0 32px 8px rgba(255,255,255,.45)"
                  : "inset 0 0 0 1px rgba(255,255,255,0.2)",
                transform: active ? "scale(1.18)" : "scale(1)",
              }}
            >
              <ArisanMemberAvatar address={m.addr} identity={m.identity} previewLabel={m.label} size={56} />
            </div>
          );
        })}
        <div
          style={{
            position: "absolute",
            inset: "50% 50% auto auto",
            transform: "translate(50%, -50%)",
            width: 120,
            height: 120,
            borderRadius: 99,
            background: "rgba(255,255,255,0.07)",
            boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.18)",
            color: "#fff",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 9, letterSpacing: "0.16em", textTransform: "uppercase", opacity: 0.6 }}>
            {t("arisan.kocok.kocok")}
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {phase === "land" ? seats[winnerIdx]?.label.slice(0, 10) : "•••"}
          </div>
        </div>
      </div>
      <div style={{ marginTop: 18, color: "rgba(255,255,255,0.7)", fontSize: 12, textAlign: "center", maxWidth: 320, lineHeight: 1.5 }}>
        {phase === "spin"
          ? t("arisan.kocok.spinFooter")
          : t("arisan.kocok.landFooter")}
      </div>
    </div>
  );
}

/** Prototype #16 draw table. The winner address comes from a confirmed
 * contract draw; this animation only presents that recorded result. */
function DrawTableV42({
  seats,
  winner,
  onDone,
}: {
  seats: { addr: string; label: string; identity?: MemberIdentity }[];
  winner: string;
  onDone: () => void;
}) {
  const winnerIndex = seats.findIndex((seat) => seat.addr === winner);
  const stop = Math.max(0, winnerIndex);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  useEffect(() => {
    if (!seats.length || winnerIndex < 0) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hops = reduced ? 0 : seats.length * 3 + stop;
    let count = 0;
    let timer = 0;
    const hop = () => {
      if (count >= hops) {
        setAt(stop);
        setDone(true);
        timer = window.setTimeout(() => onDoneRef.current(), 1400);
        return;
      }
      count += 1;
      setAt(count % seats.length);
      timer = window.setTimeout(hop, 90 + Math.max(0, count - (hops - seats.length)) * 70);
    };
    timer = window.setTimeout(hop, 400);
    return () => window.clearTimeout(timer);
  }, [seats.length, stop, winnerIndex]);
  const winnerSeat = seats.find((seat) => seat.addr === winner);
  const winnerName = winnerSeat?.label ?? "Winner";
  return <div className={styles.tableWrap} aria-live="polite">
    <div className={styles.table} data-done={done || undefined}>
      <span className={styles.tableTop} aria-hidden="true">{done ? "Drawn" : "Drawing…"}</span>
      {seats.map((seat, index) => {
        const angle = (index / seats.length) * 2 * Math.PI - Math.PI / 2;
        return <span key={seat.addr} className={styles.tableSeat} data-on={index === at || undefined}
          style={{ left: `${50 + 42 * Math.cos(angle)}%`, top: `${50 + 42 * Math.sin(angle)}%` }} aria-hidden="true">
          <ArisanMemberAvatar address={seat.addr} identity={seat.identity} previewLabel={seat.label} size={44} />
        </span>;
      })}
    </div>
    <p>{done ? `${winnerName} gets this round's pot` : "Picking one member at random"}</p>
  </div>;
}

// ─────────────────────────────────────────────────────────────
// Main screen — polymorphic per RoomStatus.
// ─────────────────────────────────────────────────────────────
export default function ArisanRoomScreen({ roomId, contractId, previewScenario, locationSetupPending = false }: { roomId: number; contractId?: string; previewScenario?: PreviewScenario; locationSetupPending?: boolean }) {
  const submission = useUnresolvedSubmission("arisan:rooms");
  const { t, currency, locale } = useT();
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM amount here. A deposit the room holds reads as
  // its "≈" market estimate, or "Value unavailable"; for a viewer on XLM every figure reads exactly as before.
  const dollarsOnly = useXlmDollarsOnly();
  const { prices } = useMarketPrices();
  const held = (stroops: string) => xlmNowFigure(stroops, prices, currency) ?? VALUE_UNAVAILABLE[locale];
  const roomCopy = arisanRoomCopy(locale);
  const copy = arisanCopy(locale);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [shareNote, setShareNote] = useState("");
  const [place, setPlace] = useState<string | null>(null);
  const goBack = useGoBack(arisanHref("/arisan"));
  const router = useRouter();
  const [st, setSt] = useState<State | null>(null);
  const latestRoom = useRef<ReadyRoom | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string; link?: string } | null>(null);
  const [transitionPending, start] = useTransition();
  const pending = transitionPending || submission.locked;
  const [roulette, setRoulette] = useState<{
    winnerIdx: number;
    link?: string;
    winnerLabel: string;
  } | null>(null);
  const [v42Animation, setV42Animation] = useState<{ winner: string; link?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [roomTab, setRoomTab] = useState<"schedule" | "history">("schedule");
  const [fallbackConsent, setFallbackConsent] = useState<string | null>(null);
  const [editingSchedule, setEditingSchedule] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleDraft>({ firstDate: "", firstTime: "", deadlineDate: "", deadlineTime: "", cadence: "Weekly", timeZone: "UTC" });
  const [scheduleError, setScheduleError] = useState("");
  const scheduleDialog = useRef<HTMLDialogElement>(null);
  const history = useRef<HTMLDetailsElement>(null);
  const identities = useArisanMemberIdentities("upfront", roomId, st?.ready ? st.seats.map(seat => seat.addr) : [], st?.ready ? st.viewer : null, st?.ready ? st.contractId : contractId);
  const memberName = (address: string, previewLabel?: string) => arisanMemberName(address, identities.get(address), isLocalPreview ? previewLabel : undefined);

  useEffect(() => {
    latestRoom.current = st?.ready ? st : null;
    return () => { latestRoom.current = null; };
  }, [st]);

  useEffect(() => {
    const dialog = scheduleDialog.current;
    if (editingSchedule && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [editingSchedule]);

  async function readLatestRoom(): Promise<State | null> {
    if (isLocalPreview) return null;
    try {
      const room = await arisanRoomState(roomId, contractId);
      setSt(room);
      return room;
    } catch {
      setSt({ ready: false, error: "Room state could not be read. No operation was resubmitted." });
      return null;
    }
  }
  async function refresh() {
    await readLatestRoom();
  }

  function openScheduleEditor(room: ReadyRoom) {
    if (!room.isHost || room.status !== "Open" || !room.scheduleEditable) return;
    setScheduleDraft(scheduleDraftFromRoom(room));
    setScheduleError("");
    setEditingSchedule(true);
  }

  function saveSchedule() {
    if (!st?.ready || pending || !st.isHost || st.status !== "Open" || !st.scheduleEditable) return;
    const firstKocok = parseArisanZonedDateTime(scheduleDraft.firstDate, scheduleDraft.firstTime, scheduleDraft.timeZone);
    const joinDeadline = parseArisanZonedDateTime(scheduleDraft.deadlineDate, scheduleDraft.deadlineTime, scheduleDraft.timeZone);
    if (firstKocok === null || joinDeadline === null || joinDeadline <= now || firstKocok <= joinDeadline || firstKocok - now > 365 * 86400) {
      setScheduleError("Choose a future join deadline and a first draw within one year.");
      return;
    }
    setScheduleError("");
    start(async () => {
      try {
        const result = await submission.run(() => arisanUpdateRoomSchedule({ roomId, contractId: st.contractId, cadence: scheduleDraft.cadence, firstKocok, joinDeadline, timeZone: scheduleDraft.timeZone }));
        if (!result) return;
        if (!result.ok) {
          setScheduleError(balanceMessage(locale, result.error) || "The schedule could not be saved. Refresh the room before retrying.");
          return;
        }
        setEditingSchedule(false);
        setMsg({
          tone: result.notificationSaved ? "ok" : "err",
          text: result.notificationSaved ? "Schedule changed. Members were told." : "Schedule saved, but member notifications could not be confirmed. Do not save again; contact members directly.",
          link: result.link,
        });
        await refresh();
      } catch {
        setScheduleError("The schedule update was interrupted. Refresh the room before retrying.");
      }
    });
  }
  useEffect(() => {
    const initialLoad = setTimeout(() => { if (isLocalPreview) setSt(loadLocalRoom(roomId, previewScenario)); else void refresh(); }, 0);
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    const poll = isLocalPreview ? null : setInterval(() => void refresh(), 5000);
    return () => {
      clearInterval(tick);
      clearTimeout(initialLoad);
      if (poll) clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, contractId, previewScenario]);

  function run<
    T extends { ok: boolean; link?: string; error?: string; errorKey?: string; pending?: boolean },
  >(fn: () => Promise<T>, okText: string, previewAction?: PreviewAction) {
    if (pending) return;
    if ((previewAction === "join" || previewAction === "friendsCommit" || previewAction === "friendsReveal") && latestRoom.current?.canUseDemoFriends !== true) return;
    if (isLocalPreview) {
      try {
      if (!st?.ready) return;
      // Check storage before changing the in-memory example or claiming it saved.
      readPreviewArisanRoom(roomId, true);
      const changes: PreviewArisanChange[] = [];
      if (previewAction === "leave" || previewAction === "cancel") changes.push({ key: "salapi.preview.arisan-joined", value: null });
      if (previewAction === "leave" && roomId === 1) changes.push({ key: "salapi.preview.arisan-left", value: "1" });
      if (previewAction === "cancel") changes.push({ key: `salapi.preview.arisan-cancelled.${roomId}`, value: "1" });
        const room = { ...st, seats: st.seats.map(seat => ({ ...seat })) };
        if (previewAction === "join") { while (room.seats.length < room.memberTarget) room.seats.push({ addr: `LOCAL_MEMBER_${room.seats.length}`, label: ["Maya","Rina","Bayu","Nadia","Lila"][room.seats.length%5], fundedStroops: room.depositStroops, won: false, committed: false, revealed: false, isYou: false }); room.memberCount = room.seats.length; room.readyToStart = room.isHost; }
        if (previewAction === "start") { room.status = "Active"; room.round = 1; room.drawPhase = "Commit"; room.canCommit = true; room.readyToStart = false; }
        if (previewAction === "cancel") { room.status = "Dissolved"; room.readyToStart = false; }
        if (previewAction === "leave") { room.seats = room.seats.filter(seat => !seat.isYou); room.memberCount = room.seats.length; room.isMember = false; room.isHost = false; room.canUseDemoFriends = false; room.readyToStart = false; room.code = null; }
        if (previewAction === "commit" || previewAction === "friendsCommit") { room.seats = room.seats.map(seat => ({ ...seat, committed: !seat.won && (previewAction === "friendsCommit" || seat.isYou) || seat.committed })); room.commitCount = room.seats.filter(seat => seat.committed).length; room.canCommit = false; if (room.commitCount >= room.eligibleCount) { room.drawPhase = "Reveal"; room.canReveal = !!room.seats.find(seat => seat.isYou)?.committed; } }
        if (previewAction === "reveal" || previewAction === "friendsReveal") { room.seats = room.seats.map(seat => ({ ...seat, revealed: seat.committed && (previewAction === "friendsReveal" || seat.isYou) || seat.revealed })); room.revealCount = room.seats.filter(seat => seat.revealed).length; room.canReveal = false; if (room.revealCount >= room.commitCount) { room.drawPhase = "Finalizable"; room.canFinalize = true; } }
        if (previewAction === "postpone") { room.nextActionAt += 60; room.commitAt += 60; }
        if (!savePreviewArisanRoom(room, changes)) throw new Error("Preview room could not be saved.");
        setSt(room);
        setMsg({ tone: "ok", text: "Local example saved for this browser session. No transaction was sent." });
      } catch { setMsg({ tone: "err", text: "Browser storage could not confirm this local change. No tokens moved. Refresh the local room to inspect its saved state before retrying." }); }
      return;
    }
    start(async () => {
      setMsg(null);
      const before = st?.ready ? st : null;
      try {
        const r = await submission.run(fn);
        if (!r) return;
        if (r.ok) {
          setMsg({ tone: "ok", text: okText, link: r.link });
          await refresh();
        } else {
          // Prefer the i18n key the action attached (e.g. arisanPostpone maps
          // contract error codes to keys) so the toast is human-readable
          // instead of a raw HostError / XDR dump.
          const text = r.errorKey && r.errorKey !== "arisan.somethingWrong"
            ? t(r.errorKey)
            : r.errorKey === "arisan.somethingWrong" ? roomCopy.notConfirmed : r.error ? balanceMessage(locale, r.error) : roomCopy.notConfirmed;
          const refreshed = await readLatestRoom();
          const guidance = r.pending ? null : arisanDrawRecovery(previewAction, before, refreshed?.ready ? refreshed : null, locale);
          setMsg({ tone: "err", text: guidance ? `${text} ${guidance}` : text });
        }
      } catch (error) {
        setMsg({
          tone: "err",
          text: failureSentence(error, t("arisan.somethingWrong")),
        });
      }
    });
  }

  function doFinalize() {
    if (pending) return;
    if (!st?.ready || st.status !== "Active" || st.drawPhase !== "Finalizable" || !st.canFinalize) return;
    if (!isLocalPreview && st.eligibleCount > 1 && st.revealCount === 0 && fallbackConsent !== `${st.id}:${st.round}:${st.revealAt}:${st.viewer}:${st.viewerIdentity}`) return;
    if (isLocalPreview) {
      try {
        if (!st?.ready || st.status !== "Active" || st.drawPhase !== "Finalizable" || !st.canFinalize) return;
        readPreviewArisanRoom(roomId, true);
        const winner = choosePreviewArisanWinner(st.seats);
        if (!winner) {
          setMsg({ tone: "err", text: "The local draw could not select a valid entry. No payout was saved. Complete the entry steps or retry in a browser with secure randomness." });
          return;
        }
        const final = st.round >= st.memberTarget;
        const completedEntries = st.seats.filter(seat => !seat.won && seat.committed && seat.revealed).length;
        const room: ReadyRoom = { ...st, seats: st.seats.map(seat => ({ ...seat, won: seat.won || seat.addr === winner.addr, committed: false, revealed: false })), winners: [...st.winners, { round: st.round, addr: winner.addr, label: winner.label, ts: now }], round: st.round+1, status: final ? "Done" : "Active", drawPhase: final ? null : "Commit", commitCount: 0, revealCount: 0, eligibleCount: st.eligibleCount-1, canFinalize: false, canCommit: !final && winner.addr !== PREVIEW_WALLET && !st.seats.find(seat => seat.isYou)?.won, canReveal: false };
        if (!savePreviewArisanRoom(room)) throw new Error("Preview result could not be saved.");
        setSt(room);
        if (completedEntries > 1) setRoulette({ winnerIdx: st.seats.findIndex(seat => seat.addr === winner.addr), winnerLabel: winner.label });
        setMsg({ tone: "ok", text: `${completedEntries === 1 ? st.seats.filter(seat => !seat.won).length === 1 ? roomCopy.oneRemaining : roomCopy.singleEntry : roomCopy.localRandomNote} No transaction was sent.` });
      } catch { setMsg({ tone: "err", text: "Browser storage could not confirm this local result. No tokens moved. Refresh the local room to inspect its saved state before retrying." }); }
      return;
    }
    start(async () => {
      setMsg(null);
      try {
        const r: FinalizeResult | null = await submission.run(() => arisanFinalize(roomId, st.contractId));
        if (!r) return;
        if (!r.ok) {
          setMsg({ tone: "err", text: balanceMessage(locale, r.error) || t("arisan.somethingWrong") });
          return;
        }
        // A no-reveal fallback or a sole eligible recipient is not a fresh
        // random draw. Never dress either outcome in the roulette animation.
        if (st.ready && (st.revealCount <= 1 || st.eligibleCount <= 1)) {
          setMsg({ tone: "ok", text: t("arisan.kocok.wonText", { who: r.winnerLabel, pot: formatLocal(st.potPesos, currency) }), link: r.link });
          await refresh();
          return;
        }
        // Find winner index by address — the contract is the source of truth.
        const idx = st && st.ready ? st.seats.findIndex((s) => s.addr === r.winner) : -1;
        setRoulette({
          winnerIdx: Math.max(0, idx),
          link: r.link,
          winnerLabel: r.winnerLabel,
        });
      } catch (error) {
        setMsg({
          tone: "err",
          text: failureSentence(error, t("arisan.somethingWrong")),
        });
      }
    });
  }

  function doDrawV42() {
    if (pending || !st?.ready || st.protocolVersion !== 2 || !st.v42?.canDraw) return;
    start(async () => {
      setMsg(null);
      try {
        const result = await submission.run(() => arisanDrawV42(st.id, st.contractId));
        if (!result) return;
        if (!result.ok) {
          setMsg({ tone: "err", text: balanceMessage(locale, result.error) || roomCopy.notConfirmed });
          await refresh();
          return;
        }
        setV42Animation({ winner: result.winner, link: result.link });
        await refresh();
      } catch (error) {
        setMsg({ tone: "err", text: failureSentence(error, roomCopy.notConfirmed) });
      }
    });
  }

  const roomRead = st?.ready ? st : null;
  const gatheringKey = roomRead?.isMember && roomRead.contractId && !isLocalPreview ? `${roomRead.contractId}:${roomRead.id}` : null;
  useEffect(() => {
    if (!gatheringKey) return;
    const [contract, id] = gatheringKey.split(":");
    let active = true;
    // Source Schedule "Location" row: Remote, or the place a maps link names. Members only.
    void fetch(`/api/arisan/gatherings?kind=upfront&roomId=${id}&contractId=${encodeURIComponent(contract)}`, { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then((result: { ok?: boolean; gathering?: { mode?: string; mapsUrl?: string; venueName?: string } | null } | null) => {
        if (!active || !result?.ok) return;
        const gathering = result.gathering;
        if (!gathering) { setPlace(null); return; }
        if (gathering.mode === "online") { setPlace("Remote"); return; }
        let named = gathering.venueName || "";
        if (!named && gathering.mapsUrl) {
          try {
            const url = new URL(gathering.mapsUrl);
            const query = url.searchParams.get("q") ?? url.pathname.match(/\/place\/([^/]+)/)?.[1];
            named = query ? decodeURIComponent(query.replaceAll("+", " ")) : "Pinned place";
          } catch { named = "Pinned place"; }
        }
        setPlace(named || null);
      }).catch(() => {});
    return () => { active = false; };
  }, [gatheringKey]);

  async function shareCode() {
    if (!st || !st.ready || !st.code) return;
    const text = copy("Join {name} on Salapi with code {code}").replace("{name}", st.name).replace("{code}", st.code);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard?.writeText(text);
      setShareNote(copy("Code copied"));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareNote(copy("Could not share. Copy the code instead."));
    }
  }

  function copyCode() {
    if (!st || !st.ready || !st.code) return;
    navigator.clipboard?.writeText(st.code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  }

  if (st === null) {
    return <div className={styles.screen}><SubmissionStatusPanel guard={submission} onRefresh={refresh} /><AppBar leading={<IconButton ariaLabel={accountCopy(locale).back} onClick={goBack}>{Ico.back({})}</IconButton>} title={t("arisan.room.title")} /><div className={styles.content}><div className={styles.skeleton} aria-label={t("common.loading")} /></div></div>;
  }
  if (!st.ready) {
    // Source "Room not found": what is missing, one line, and the way back to the list.
    return <div className={styles.screen}><SubmissionStatusPanel guard={submission} onRefresh={refresh} /><AppBar leading={<IconButton ariaLabel={accountCopy(locale).back} onClick={goBack}>{Ico.back({})}</IconButton>} title={copy("Room")} /><section className={`${styles.errorState} ${parity.empty}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/illustrations/empty-missing.png" alt="" />
      <h1>{copy("Room not found")}</h1><p>{copy("This room was cancelled, or the link is old.")}</p>{st.error ? <p role="alert">{st.error}</p> : null}
      <Btn kind="secondary" full={false} onClick={() => router.replace(arisanHref("/arisan"))}>{arisanClosed ? roomCopy.home : copy("Back to Arisan")}</Btn>
      <Btn kind="quiet" full={false} onClick={() => void refresh()}>{copy("Try again")}</Btn></section></div>;
  }
  const viewerSeat = st.seats.find(seat => seat.isYou);
  const viewerAlreadyPaid = !!viewerSeat?.won;
  const staleOpen = st.status === "Open" && now >= st.firstKocok;
  const seatsFull = st.memberCount >= st.memberTarget;
  const joinWindowClosed = now >= st.joinDeadline;
  const awaitingMembers = st.status === "Open" && !seatsFull && !joinWindowClosed;
  const v42 = st.protocolVersion === 2 ? st.v42 : null;
  const countdownAt = st.status === "Open" ? awaitingMembers ? st.joinDeadline : st.firstKocok
    : v42 ? v42.held ? now : now < v42.drawAt ? v42.drawAt : v42.windowClosesAt
    : st.nextActionAt;
  const countdown = Math.max(0, countdownAt - now);
  const countdownLabel = st.status === "Open"
    ? staleOpen ? "Start window closed" : awaitingMembers ? "Join deadline in" : "First draw in"
    : st.status === "Done" || st.status === "Dissolved" ? "Room closed"
    : v42 ? v42.held ? "Fund held" : now < v42.drawAt ? "Draw opens in" : "Draw window closes in"
    : st.drawPhase === "Commit" ? t("arisan.draw.commitClosesIn")
    : st.drawPhase === "Reveal" ? t("arisan.draw.revealClosesIn") : t("arisan.draw.readyToFinalize");
  const countdownValue = st.status === "Done" || st.status === "Dissolved" || staleOpen ? "-"
    : v42?.held ? "Held"
    : st.drawPhase === "Finalizable" ? "Ready" : fmtCountdown(countdown);
  const clockSeconds = Math.max(0, countdown);
  const firstDrawClock: [string, string][] = [
    [String(Math.floor(clockSeconds / 86400)).padStart(2, "0"), "days"],
    [String(Math.floor(clockSeconds % 86400 / 3600)).padStart(2, "0"), "hours"],
    [String(Math.floor(clockSeconds % 3600 / 60)).padStart(2, "0"), "min"],
    [String(clockSeconds % 60).padStart(2, "0"), "sec"],
  ];
  const role = arisanViewerRole(st, isLocalPreview, locale);
  const viewerIdentity = arisanViewerIdentity(st);
  const identityNotice = isLocalPreview ? roomCopy.localNotice : viewerIdentity === "demo" ? roomCopy.demoNotice : viewerIdentity !== "personal" ? roomCopy.unverifiedNotice : null;
  const statusTitle = staleOpen ? "This room missed its start window."
    : st.status === "Open" ? seatsFull ? st.readyToStart ? st.isHost ? "Everyone is funded. Ready to start." : "Everyone is funded. Waiting for the host." : "The circle is full."
      : joinWindowClosed ? "Funding closed before the circle filled." : "Waiting for the circle to fill."
    : st.status === "Active" ? "Round " + st.round + " of " + st.memberTarget
    : st.status === "Done" ? "The circle is complete." : "This room has closed.";
  const recovery = staleOpen || st.status === "Open" && !seatsFull && joinWindowClosed;
  const statusCopy = recovery ? st.isHost ? "Cancel this open room to return deposits, then create a room with a new schedule." : "Ask the host to cancel this open room. Members can leave before it starts."
    : "Each member funds " + st.memberTarget + " × their share upfront. No interest or yield.";
  const memberSummary = st.status === "Open" ? seatsFull ? "All members funded" : (st.memberTarget - st.memberCount) + " places remaining"
    : st.status === "Active" ? st.eligibleCount + " eligible this round" : st.status === "Done" ? "Cycle complete" : "Room closed";
  const phaseSummary = st.drawPhase === "Commit" ? st.commitCount + "/" + st.eligibleCount + " committed"
    : st.drawPhase === "Reveal" ? st.revealCount + "/" + st.commitCount + " revealed" : st.drawPhase === "Finalizable" ? "Ready for payout" : "";
  const latestWinner = st.winners[st.winners.length - 1];
  const hasDemoControls = st.canUseDemoFriends === true && (st.status === "Open" && st.memberCount < st.memberTarget && !joinWindowClosed
    || st.status === "Active" && st.round <= st.memberTarget && (st.drawPhase === "Commit" || st.drawPhase === "Reveal"));
  const cadenceDays = st.cadenceSecs >= 86400 ? st.cadenceSecs / 86400 : null;
  // Source `often`: the interval by name. Only an old fast-demo room keeps its exact seconds.
  const scheduleLabel = cadenceDays === 7 ? copy("Weekly") : cadenceDays === 14 ? copy("Every 2 weeks") : cadenceDays === 30 ? copy("Monthly")
    : cadenceDays ? `${t("arisan.cadence." + st.cadence)} · every ${cadenceDays} days` : `${st.cadenceSecs} seconds between rounds`;
  const drawDay = st.status === "Active" && !!v42 && !v42.held && !v42.released && now >= v42.drawAt && now < v42.windowClosesAt;
  const editFirstKocok = parseArisanZonedDateTime(scheduleDraft.firstDate, scheduleDraft.firstTime, scheduleDraft.timeZone);
  const editJoinDeadline = parseArisanZonedDateTime(scheduleDraft.deadlineDate, scheduleDraft.deadlineTime, scheduleDraft.timeZone);
  const editScheduleValid = editFirstKocok !== null && editJoinDeadline !== null && editJoinDeadline > now
    && editFirstKocok > editJoinDeadline && editFirstKocok - now <= 365 * 86400;
  const canPostpone = st.protocolVersion !== 2 && st.status === "Active" && st.round <= st.memberTarget && st.isHost && st.drawPhase === "Commit" && st.commitCount === 0;
  const fallback = st.protocolVersion !== 2 && !isLocalPreview && st.status === "Active" && st.drawPhase === "Finalizable" && st.revealCount === 0 && st.eligibleCount > 1;
  const fallbackKey = `${st.id}:${st.round}:${st.revealAt}:${st.viewer}:${st.viewerIdentity}`;
  const completedEntries = isLocalPreview ? st.seats.filter(seat => !seat.won && seat.committed && seat.revealed).length : st.revealCount;
  const phaseLabels = { Commit: roomCopy.enterDraw, Reveal: roomCopy.completeEntry, Finalizable: roomCopy.drawWinner };
  const stepHelp = !st.isMember ? roomCopy.guestDraw
    : st.drawPhase === "Finalizable" ? `${roomCopy.drawHelp}${st.eligibleCount === 1 ? ` ${roomCopy.oneRemaining}` : completedEntries === 1 ? ` ${roomCopy.singleEntry}` : ""}`
    : viewerAlreadyPaid ? roomCopy.alreadyPaid
    : st.drawPhase === "Commit" ? viewerSeat?.committed ? roomCopy.entrySaved : roomCopy.enterHelp
    : st.drawPhase === "Reveal" ? !viewerSeat?.committed ? roomCopy.missedEntry : viewerSeat.revealed ? roomCopy.entryComplete : roomCopy.revealHelp : "";
  const timeLocale = { en: "en-US", id: "id-ID", tl: "fil-PH", vi: "vi-VN" }[locale];
  const dateTime = (seconds: number) => new Date(seconds * 1000).toLocaleString(timeLocale, { dateStyle: "medium", timeStyle: "medium" });
  const progressTotal = st.drawPhase === "Reveal" ? st.commitCount : st.eligibleCount;
  const progressDone = st.drawPhase === "Commit" ? st.commitCount : st.revealCount;
  const progressLabel = st.drawPhase === "Commit" ? `${st.commitCount} of ${st.eligibleCount} eligible members entered`
    : st.drawPhase === "Reveal" ? `${st.revealCount} of ${st.commitCount} entries completed`
    : `${st.revealCount} of ${st.eligibleCount} eligible members completed an entry`;
  function openHistory() {
    setRoomTab("history");
    setTimeout(() => {
      if (!history.current) return;
      history.current.open = true;
      history.current.querySelector("summary")?.focus();
      history.current.scrollIntoView({ block: "start", behavior: "instant" });
    }, 0);
  }

  return <div className={styles.screen}>
    <SubmissionStatusPanel guard={submission} onRefresh={refresh} />
    {roulette ? <Roulette seats={st.seats.map(seat => ({ ...seat, label: memberName(seat.addr, seat.label), identity: identities.get(seat.addr) }))} winnerIdx={roulette.winnerIdx} onDone={() => {
      const winner = st.seats[roulette.winnerIdx];
      setMsg({ tone: "ok", text: isLocalPreview ? `${winner ? memberName(winner.addr, winner.label) : "Example member"}: ${roomCopy.localRandomNote}` : t("arisan.kocok.wonText", { who: winner ? memberName(winner.addr, winner.label) : "Wallet user", pot: formatLocal(st.potPesos, currency) }), link: roulette.link });
      setRoulette(null); refresh();
    }} /> : null}
    <AppBar leading={<IconButton ariaLabel={accountCopy(locale).back} onClick={goBack}>{Ico.back({})}</IconButton>} title={st.name} trailing={<ArisanInboxLink locale={locale} />} />
    {locationSetupPending ? <div className={styles.error} role="alert">Room created, but the meeting location could not be saved. Do not create it again; add the location in <a href="#arisan-gathering">the room details</a>.</div> : null}
    {isLocalPreview && previewScenario ? <div className={styles.previewNotice} role="note">Sample state · {PREVIEW_SCENARIO_LABEL[previewScenario]}. No Testnet transaction is sent from this example.</div> : null}
    <div className={styles.content}>
      <section className={styles.summary} aria-label="Room overview">
        <div className={styles.badges}>
          <Chip kind={st.status === "Open" ? "action" : st.status === "Active" ? "success" : st.status === "Done" ? "neutral" : "warn"}>{st.status === "Open" && seatsFull ? copy("Full") : drawDay ? copy("Draw day") : t("arisan.status." + st.status)}</Chip>
          <Chip kind="neutral">{scheduleLabel}</Chip>{isLocalPreview ? <Chip kind="neutral">{roomCopy.localBadge}</Chip> : st.timeZone ? <Chip kind="neutral">{st.timeZone}</Chip> : null}
        </div>
        <div className={styles.hero}><div><span className={styles.role}>{role}</span><h1>{statusTitle}</h1><p>{statusCopy}</p>{identityNotice ? <p>{identityNotice}</p> : null}</div><Image className={styles.doodle} src="/illustrations/arisan.png" width={112} height={108} alt="Friends contributing to a shared arisan pool" /></div>
        <div className={styles.memberStrip}>
          <div className={styles.avatars} aria-hidden="true">{st.seats.slice(0,5).map(seat => <ArisanMemberAvatar key={seat.addr} address={seat.addr} identity={identities.get(seat.addr)} previewLabel={isLocalPreview ? seat.label : undefined} size={29} />)}{st.seats.length > 5 ? <span className={styles.moreAvatars}>+{st.seats.length-5}</span> : null}</div>
          <div><strong>{st.memberCount}/{st.memberTarget} {t("arisan.members")}</strong><span>{memberSummary}</span></div>
        </div>
        {st.status === "Active" && st.protocolVersion !== 2 ? <div className={styles.phaseRail} aria-label="Current draw phase">{(["Commit","Reveal","Finalizable"] as const).map((phase, index) => <span key={phase} className={st.drawPhase === phase ? styles.currentPhase : undefined}>{index + 1}. {phaseLabels[phase]}</span>)}</div> : null}
        <div className={styles.moneyBand} aria-label="Room amounts and timing">
          <div><span>{st.status === "Open" ? "Target round pot" : "Round pot"}</span><strong>{formatLocal(st.potPesos,currency)}</strong><small>{st.status === "Active" ? phaseSummary : st.memberCount + "/" + st.memberTarget + " members"}</small></div>
          <div><span>Share per round</span><strong>{formatLocal(st.sharePesos,currency)}</strong><small>{st.memberTarget} rounds</small></div>
          <div><span>{countdownLabel}</span><strong>{countdownValue}</strong><small>{st.status === "Active" ? "Round " + Math.min(st.round,st.memberTarget) + "/" + st.memberTarget : st.status === "Open" ? "Host starts the room" : "No active deadline"}</small></div>
        </div>
      </section>

      {st.status === "Open" && seatsFull && !staleOpen ? <section className={styles.clockStage} data-testid="arisan-first-draw-clock">
        <p className={styles.stageEyebrow}>Every member has joined</p><h2>First draw in</h2>
        <div className={styles.clock} role="timer" aria-label={`First draw in ${firstDrawClock.map(([value, unit]) => `${Number(value)} ${unit}`).join(" ")}`}>
          {firstDrawClock.map(([value, unit]) => <span key={unit}><b>{value}</b><i>{unit}</i></span>)}
        </div>
        <p>{st.timeZone ? formatArisanScheduleTime(st.firstKocok, st.timeZone, timeLocale) : dateTime(st.firstKocok)}. {st.protocolVersion === 2 ? "On draw day, two members sign and the Room Master starts the draw. The fund stays held until its separate release." : "The room can start at the scheduled time. Members then enter and reveal before the contract draws."}</p>
      </section> : null}

      {st.status === "Active" && st.protocolVersion === 2 && v42 ? <section className={styles.stage} data-testid="arisan-v42-stage" aria-labelledby="arisan-v42-title">
        {v42Animation ? <DrawTableV42
          seats={st.seats.filter(seat => !seat.won).map(seat => ({ ...seat, label: memberName(seat.addr, seat.label), identity: identities.get(seat.addr) }))}
          winner={v42Animation.winner}
          onDone={() => {
            const winner = st.seats.find(seat => seat.addr === v42Animation.winner);
            setV42Animation(null);
            setMsg({ tone: "ok", text: `${winner ? memberName(winner.addr, winner.label) : "The selected member"} is recorded as this round's winner. The fund remains held until Release fund is confirmed.`, link: v42Animation.link });
            void refresh();
          }}
        /> : v42.held ? <>
          <p className={styles.stageEyebrow}>Round {v42.heldRound} of {st.memberTarget}</p>
          <div className={styles.winner}>
            <ArisanMemberAvatar address={v42.heldWinner!} identity={identities.get(v42.heldWinner!)} size={44} />
            <span><strong>{v42.heldWinner === st.viewer ? "You won this round" : `${memberName(v42.heldWinner!, "Winner")} won this round`}</strong><small>{formatLocal(st.potPesos, currency)}{dollarsOnly ? " · Testnet" : " · Testnet XLM"}</small></span>
            <Chip kind="neutral">Held</Chip>
          </div>
          {v42.canRelease ? <div className={styles.v42Actions}><Btn kind="primary" onClick={() => run(() => arisanReleaseFundV42(st.id, st.contractId), "Fund release confirmed.")} disabled={pending} loading={pending}>Release fund</Btn></div> : null}
          {!v42.canRelease && !v42.canCloseStalled ? <p className={styles.away}>{v42.heldRecoveryMode ? "A draw signer can release this fund." : `Waiting for ${st.hostLabel} to release the fund.`}</p> : null}
          {v42.canCloseStalled ? <div className={styles.v42Actions}><Btn kind="secondary" onClick={() => run(() => arisanCloseStalledV42(st.id, st.contractId), "Room closed. Unwon member allocations were returned.")} disabled={pending} loading={pending}>Close room and return unwon deposits</Btn></div> : null}
          <p className={styles.stageFoot}>{v42.canRelease ? `Releasing sends the full pot to ${v42.heldWinner === st.viewer ? "your balance" : memberName(v42.heldWinner!, "the winner")}.` : `Draw opened ${dateTime(v42.drawAt)}. The room can close if this round remains stalled through ${dateTime(v42.windowClosesAt + 14 * 86400)}.`}</p>
        </> : v42.released ? <>
          <p className={styles.stageEyebrow}>Round {v42.heldRound} of {st.memberTarget}</p>
          <div className={styles.winner}>
            <ArisanMemberAvatar address={v42.heldWinner!} identity={identities.get(v42.heldWinner!)} size={44} />
            <span><strong>{v42.heldWinner === st.viewer ? "You won this round" : `${memberName(v42.heldWinner!, "Winner")} won this round`}</strong><small>{formatLocal(st.potPesos, currency)}{dollarsOnly ? " · Testnet" : " · Testnet XLM"}</small></span>
            <Chip kind="success">Released</Chip>
          </div>
          <p className={styles.stageFoot}>Next draw: {dateTime(v42.drawAt)}.</p>
        </> : <>
          <p className={styles.stageEyebrow}>{now < v42.drawAt ? "Upcoming draw" : now >= v42.windowClosesAt ? "Draw window closed" : "Draw day"} · Round {Math.min(st.round, st.memberTarget)}</p>
          <h2 id="arisan-v42-title">{`${Math.min(v42.signers.length, v42.requiredSignatures)} of ${v42.requiredSignatures} signatures`}</h2>
          {v42.masterAway ? <p className={styles.away}>{st.hostLabel} is the Room Master and has been inactive for 7 days. Three members can sign and run the draw.</p> : null}
          <div className={styles.signs}>
            {Array.from({ length: v42.requiredSignatures }, (_, index) => <span key={index} className={styles.sign} data-on={index < v42.signers.length || undefined}>
              {index < v42.signers.length ? <><span aria-hidden="true"><Ico.check size={14} /></span>{memberName(v42.signers[index], "Member")}</> : "Waiting"}
            </span>)}
          </div>
          <div className={styles.v42Actions}>
            {!st.isHost && v42.canSign ? <Btn kind="primary" onClick={() => run(() => arisanSignDrawV42(st.id, st.contractId), "Your draw signature is saved.")} disabled={pending} loading={pending}>Sign the draw</Btn> : null}
            {!v42.recoveryMode && st.isHost ? <Btn kind="primary" onClick={doDrawV42} disabled={!v42.canDraw || pending} loading={pending}>Draw</Btn> : null}
            {v42.recoveryMode && v42.signers.includes(st.viewer ?? "") ? <Btn kind="primary" onClick={doDrawV42} disabled={!v42.canDraw || pending} loading={pending}>Start the draw</Btn> : null}
          </div>
          <p className={styles.stageFoot}>{now < v42.drawAt ? `The draw opens ${dateTime(v42.drawAt)}.` : now >= v42.windowClosesAt ? `This draw window closed ${dateTime(v42.windowClosesAt)}. Members can close the room after ${dateTime(v42.windowClosesAt + 14 * 86400)} if it remains stalled.` : st.isHost ? v42.canDraw ? "Two members signed. The contract selects from the fixed eligible list." : "The draw opens after two distinct non-master members sign." : v42.recoveryMode ? v42.canDraw ? "Three members signed. Any signer can start the draw." : "The draw opens after three distinct non-master members sign." : v42.signers.includes(st.viewer ?? "") ? `Signed. Waiting for ${st.hostLabel} to press Draw.` : `Your signature lets ${st.hostLabel} run the draw.`}</p>
          {v42.canCloseStalled ? <div className={styles.v42Actions}><Btn kind="secondary" onClick={() => run(() => arisanCloseStalledV42(st.id, st.contractId), "Room closed. Unwon member allocations were returned.")} disabled={pending} loading={pending}>Close room and return unwon deposits</Btn></div> : null}
        </>}
      </section> : null}

      {st.status === "Active" && st.protocolVersion !== 2 ? <section className={styles.nextStep} data-testid="arisan-next-step" aria-labelledby="arisan-next-title">
        <span>{roomCopy.nextStep}</span><small className={styles.drawStageEyebrow}>{`Draw day · Round ${Math.min(st.round,st.memberTarget)} of ${st.memberTarget}`}</small><h2 id="arisan-next-title">{st.drawPhase ? phaseLabels[st.drawPhase] : t("common.loading")}</h2><p>{stepHelp}</p>
        <div className={styles.entryProgress} aria-label={progressLabel}>{Array.from({ length: Math.min(20, Math.max(progressTotal, 1)) }, (_, index) => <i key={index} data-complete={index < progressDone || undefined} />)}</div><small>{progressLabel}</small>
        <section className={styles.primaryAction} aria-label="Your next action">
          {st.round <= st.memberTarget && st.drawPhase === "Commit" ? <Btn kind="primary" onClick={() => run(() => arisanCommit(st.id, st.contractId),t("arisan.draw.committedOk"),"commit")} disabled={viewerAlreadyPaid || !st.isMember || !st.canCommit || pending} loading={pending && !roulette}>{viewerAlreadyPaid ? roomCopy.paidStatus : !st.isMember ? roomCopy.guestDraw : st.canCommit ? roomCopy.enterDraw : roomCopy.entrySaved}</Btn> : null}
          {st.round <= st.memberTarget && st.drawPhase === "Reveal" ? <Btn kind="primary" onClick={() => run(() => arisanReveal(st.id, st.contractId),t("arisan.draw.revealedOk"),"reveal")} disabled={viewerAlreadyPaid || !st.isMember || !viewerSeat?.committed || !st.canReveal || pending} loading={pending && !roulette}>{viewerAlreadyPaid ? roomCopy.paidStatus : !st.isMember ? roomCopy.guestDraw : !viewerSeat?.committed ? roomCopy.missedEntry : st.canReveal ? roomCopy.completeEntry : roomCopy.entryComplete}</Btn> : null}
          {st.round <= st.memberTarget && st.drawPhase === "Finalizable" ? <Btn kind="primary" onClick={doFinalize} disabled={!st.canFinalize || pending || !!roulette || fallback && fallbackConsent !== fallbackKey} loading={pending && !roulette}>{fallback ? roomCopy.fallbackCta : st.eligibleCount === 1 ? roomCopy.finalPayout : completedEntries === 1 ? roomCopy.completePayout : roomCopy.drawWinner} · {formatLocal(st.potPesos,currency)}</Btn> : null}
        </section>
        {isLocalPreview ? <p>{roomCopy.previewTiming}</p> : <><dl className={styles.schedule}>
          <div data-current={st.drawPhase === "Commit"}><dt>{roomCopy.entryDeadline}</dt><dd><time dateTime={new Date(st.commitAt * 1000).toISOString()}>{dateTime(st.commitAt)}</time></dd></div>
          <div data-current={st.drawPhase === "Reveal"}><dt>{roomCopy.revealDeadline}</dt><dd><time dateTime={new Date(st.revealAt * 1000).toISOString()}>{dateTime(st.revealAt)}</time></dd></div>
          <div data-current={st.drawPhase === "Finalizable"}><dt>{roomCopy.drawFrom}</dt><dd><time dateTime={new Date(st.revealAt * 1000).toISOString()}>{dateTime(st.revealAt)}</time></dd></div>
        </dl><small>{roomCopy.localTime}</small></>}
      </section> : null}

      {fallback ? <section className={styles.fallbackWarning} role="alert" data-testid="arisan-fallback-warning"><strong>{roomCopy.fallbackTitle}</strong><p>{roomCopy.fallbackHelp}</p>{st.canFinalize ? <label><input type="checkbox" checked={fallbackConsent === fallbackKey} onChange={event => setFallbackConsent(event.target.checked ? fallbackKey : null)} />{roomCopy.fallbackAck}</label> : null}</section> : null}

      {st.status !== "Active" ? <section className={styles.primaryAction} aria-label="Your next action">
        {st.status === "Open" && st.readyToStart && !staleOpen ? <Btn kind="primary" leading={Ico.send({ size:18,c:"#fff" })} onClick={() => run(() => arisanStart(st.id, st.contractId),t("arisan.room.startedOk"),"start")} disabled={pending} loading={pending && !roulette}>{t("arisan.room.startCta")}</Btn> : null}
        {st.status === "Done" ? <div className={styles.complete}><strong>{t("arisan.room.doneTitle")}</strong><p>{isLocalPreview ? "Every example member has received one payout. This local preview sent no transactions." : t("arisan.room.doneBody")}</p>{arisanClosed ? null : <p>{roomCopy.newCycleHelp}</p>}<nav className={styles.completedActions} aria-label={roomCopy.nextStep}>
          {latestWinner ? <button type="button" onClick={openHistory}>{roomCopy.viewHistory}</button> : null}
          {/* New rooms are closed in production (owner, 3 Dec 2026): only the way Home stays. */}
          {arisanClosed ? null : <><Link href="/arisan/new">{roomCopy.newCycle}</Link><Link href="/arisan">{roomCopy.allRooms}</Link></>}<Link href="/app">{roomCopy.home}</Link>
        </nav></div> : null}
        {st.status === "Dissolved" ? <div className={styles.closed}><strong>{t("arisan.room.dissolvedTitle")}</strong><p>{isLocalPreview ? "This local example is closed. No real refunds or transactions were sent." : t("arisan.room.dissolvedBody")}</p></div> : null}
      </section> : null}

      {msg ? msg.tone === "ok" ? <SuccessMotion key={msg.text} title={msg.text}>{msg.link ? <a href={msg.link} target="_blank" rel="noreferrer">{t("paluwagan.viewOnStellar")}</a> : null}</SuccessMotion> : <div className={styles.error} role="alert">{msg.text}</div> : null}

      {st.code && st.status === "Open" ? <section className={styles.invitation} aria-label="Room invitation"><div className={styles.ticketIcon}>{Ico.qr({ size:21,c:T.ink })}</div><div className={styles.inviteText}><span>{t("arisan.room.inviteCode")}</span><strong>{st.code}</strong><p>{t("arisan.room.inviteBody")}</p></div><span className={styles.inviteActions}><Btn kind="quiet" size="md" full={false} onClick={copyCode} leading={Ico.link({ size:14,c:T.action })}>{copied ? t("arisan.room.copied") : t("arisan.room.copy")}</Btn><Btn kind="quiet" size="md" full={false} onClick={() => void shareCode()}>{copy("Share")}</Btn></span>{shareNote ? <p role="status" className={parity.status}>{shareNote}</p> : null}</section> : null}

      <section className={styles.members} aria-label="All room members">
        <header className={styles.sectionHeader}><h2>Members <span>({st.memberCount}/{st.memberTarget})</span></h2><span>{memberSummary}</span></header>
        <div>{st.seats.map(seat => <div className={styles.memberRow} data-testid="arisan-member-row" key={seat.addr}><div className={styles.memberPerson}><ArisanMemberAvatar address={seat.addr} identity={identities.get(seat.addr)} previewLabel={isLocalPreview ? seat.label : undefined} size={30} /><ArisanMemberIdentity address={seat.addr} identity={identities.get(seat.addr)} previewLabel={isLocalPreview ? seat.label : undefined}>{seat.isYou ? <span>{isLocalPreview ? roomCopy.localYou : viewerIdentity === "demo" ? roomCopy.demoYou : t("arisan.you")}</span> : null}{seat.addr === st.host || v42?.signers.includes(seat.addr) ? <small className={styles.memberRole}>{[seat.addr === st.host ? (v42?.masterAway ? copy("Room Master · away") : copy("Room Master")) : "", v42?.signers.includes(seat.addr) && drawDay ? copy("Signed the draw") : ""].filter(Boolean).join(" · ")}</small> : null}</ArisanMemberIdentity></div>
          <div className={styles.memberDeposit} data-testid="arisan-member-deposit" data-stroops={seat.fundedStroops ?? undefined}><span>{st.status === "Dissolved" ? roomCopy.depositAfterRefund : roomCopy.deposited}</span>{seat.fundedStroops !== null && seat.fundedStroops !== undefined ? <><strong>{formatLocal(Number(seat.fundedStroops) / Number(st.shareStroops) * st.sharePesos,currency)}</strong>{dollarsOnly ? <small>{held(seat.fundedStroops)}</small> : <small>{formatXlm(seat.fundedStroops)} XLM</small>}</> : <strong>{roomCopy.depositUnavailable}</strong>}</div>
          {seat.won ? <Chip kind="success" size="sm" leading={Ico.check({ size:11,c:T.moneyIn })}>{roomCopy.paidStatus}</Chip>
            : seat.revealed ? <Chip kind="success" size="sm" leading={Ico.check({ size:11,c:T.moneyIn })}>{roomCopy.readyStatus}</Chip>
            : seat.committed ? <Chip kind="action" size="sm">{roomCopy.enteredStatus}</Chip>
            : <Chip kind="neutral" size="sm">{roomCopy.waitingStatus}</Chip>}
        </div>)}{Array.from({ length: Math.max(0, st.memberTarget - st.memberCount) }, (_, index) => <div className={styles.memberRow} data-testid="arisan-member-seat-waiting" key={`waiting-seat-${index}`}><div className={styles.memberPerson}><span className={styles.waitingSeat} aria-hidden="true">{st.memberCount + index + 1}</span><div className={styles.waitingSeatLabels}><strong>Seat {st.memberCount + index + 1}</strong><small>No one has joined yet</small></div></div><Chip kind="neutral" size="sm">Waiting</Chip></div>)}</div>
        <p className={styles.depositNote}>{st.status === "Dissolved" ? roomCopy.refundedDepositNote : roomCopy.depositHistory}</p>
      </section>

      {viewerSeat ? <section className={styles.yourDeposit} aria-label="Your deposit"><span>{copy("Your deposit")}</span><strong>{formatLocal(st.sharePesos * st.memberTarget,currency)}</strong>{dollarsOnly ? <small>{held(st.depositStroops)}</small> : <small>{formatXlm(st.depositStroops)} Testnet XLM</small>}</section> : null}

      <div className={styles.roomTabs} role="tablist" aria-label="Room details">
        <button type="button" role="tab" aria-selected={roomTab === "schedule"} onClick={() => setRoomTab("schedule")}>Schedule</button>
        <button type="button" role="tab" aria-selected={roomTab === "history"} onClick={() => setRoomTab("history")}>History</button>
      </div>
      {roomTab === "schedule" ? <dl className={styles.roomRows} aria-label="Room schedule">
        <div><dt>First draw</dt><dd>{st.timeZone ? formatArisanScheduleTime(st.firstKocok, st.timeZone, timeLocale) : dateTime(st.firstKocok)}</dd></div>
        <div><dt>How often</dt><dd>{scheduleLabel}</dd></div>
        <div><dt>Join deadline</dt><dd>{st.timeZone ? formatArisanScheduleTime(st.joinDeadline, st.timeZone, timeLocale) : dateTime(st.joinDeadline)}</dd></div>
        {st.timeZone ? <div><dt>Timezone</dt><dd>{st.timeZone}</dd></div> : null}
        {place ? <div><dt>{copy("Location")}</dt><dd>{place === "Remote" ? copy("Remote") : place}</dd></div> : null}
        {st.scheduleEditable && st.status === "Open" ? <div className={styles.scheduleTabAction}>{st.isHost ? <button type="button" onClick={() => openScheduleEditor(st)}>Edit schedule · Until the room starts</button> : <span>The room opener can change the schedule until it starts.</span>}</div> : null}
      </dl> : latestWinner ? <details className={styles.history} ref={history} open><summary><div><span>{isLocalPreview ? "Latest example payout" : "Latest payout"} · Round {latestWinner.round}</span><ArisanMemberIdentity address={latestWinner.addr} identity={identities.get(latestWinner.addr)} previewLabel={isLocalPreview ? latestWinner.label : undefined} /></div><div className={styles.historyAmount}><strong>{formatLocal(st.potPesos,currency)}</strong><span>{st.winners.length} payout{st.winners.length === 1 ? "" : "s"} · View history</span></div></summary><ol>{st.winners.map(winner => <li key={winner.round}><span className={styles.roundNumber}>{pad2(winner.round)}</span><ArisanMemberIdentity address={winner.addr} identity={identities.get(winner.addr)} previewLabel={isLocalPreview ? winner.label : undefined} /><span>{formatLocal(st.sharePesos*st.memberTarget,currency)}</span></li>)}</ol></details> : <p className={styles.emptyHistory}>No draws have happened yet.</p>}

      {st.status === "Open" && st.isHost ? <Btn kind="ghost" className={styles.secondaryExit} onClick={() => setConfirmCancel(true)} disabled={pending} trailing={Ico.chev({ size:16,c:T.danger })}>{t("arisan.room.cancelCta")}</Btn>
        : st.status === "Open" && st.isMember ? <Btn kind="ghost" className={styles.secondaryExit} onClick={() => setConfirmLeave(true)} disabled={pending} trailing={Ico.chev({ size:16,c:T.danger })}>{t("arisan.room.leaveCta")}</Btn> : null}

      {hasDemoControls || canPostpone ? <details className={styles.tools}><summary>{isLocalPreview ? "Local example controls" : "Testnet demo controls"}<span>Show</span></summary><div className={styles.toolButtons}>
        {st.canUseDemoFriends === true && st.status === "Open" && st.memberCount < st.memberTarget && !joinWindowClosed ? <Btn kind="secondary" size="md" onClick={() => run(() => arisanFriendsJoin(st.id, st.contractId),t("arisan.room.friendsJoinedOk"),"join")} disabled={pending} loading={pending && !roulette} leading={Ico.plus({ size:14,c:T.ink })}>{t("arisan.room.friendsJoinCta")}</Btn> : null}
        {st.canUseDemoFriends === true && st.status === "Active" && st.round <= st.memberTarget && st.drawPhase === "Commit" ? <Btn kind="secondary" size="md" onClick={() => run(() => arisanFriendsCommit(st.id, st.contractId),t("arisan.draw.friendsCommittedOk"),"friendsCommit")} disabled={pending || st.commitCount >= st.eligibleCount}>{t("arisan.draw.friendsCommitCta")}</Btn> : null}
        {st.canUseDemoFriends === true && st.status === "Active" && st.round <= st.memberTarget && st.drawPhase === "Reveal" ? <Btn kind="secondary" size="md" onClick={() => run(() => arisanFriendsReveal(st.id, 2, st.contractId),t("arisan.draw.friendsRevealedOk"),"friendsReveal")} disabled={pending || st.revealCount >= st.commitCount}>{t("arisan.draw.friendsRevealCta")}</Btn> : null}
        {canPostpone ? <Btn kind="ghost" size="md" onClick={() => run(() => arisanPostpone(st.id,60,st.contractId),t("arisan.room.postponingOk"),"postpone")} disabled={pending}>{t("arisan.room.postponeCta")}</Btn> : null}
        <p>{isLocalPreview ? "These controls update example participants only. No network transaction is sent." : "Demo participants are separate Testnet accounts. These controls send Testnet transactions."}</p>
      </div></details> : null}

      <details className={styles.rules}>
        <summary>How this room works<span>Read terms</span></summary>
        <div>
          {dollarsOnly ? <p><strong>Upfront funding:</strong> {`${st.memberTarget} × ${held(st.shareStroops)} = ${held(st.depositStroops)}`} per member before the first draw. Share per round and upfront deposit are different amounts.</p>
            : <p><strong>Upfront funding:</strong> {st.memberTarget} × {formatXlm(st.shareStroops)} Testnet XLM = {formatXlm(st.depositStroops)} Testnet XLM per member before the first draw. Share per round and upfront deposit are different amounts.</p>}
          <p>Illustrative display only: share {formatLocal(st.sharePesos,currency)}; upfront deposit {formatLocal(st.sharePesos*st.memberTarget,currency)}.</p>
          <p><strong>First draw:</strong> {st.timeZone ? formatArisanScheduleTime(st.firstKocok, st.timeZone, timeLocale) : dateTime(st.firstKocok)}. <strong>Join deadline:</strong> {st.timeZone ? formatArisanScheduleTime(st.joinDeadline, st.timeZone, timeLocale) : dateTime(st.joinDeadline)}.</p>
          <p><strong>Later rounds:</strong> {scheduleLabel}. {st.timeZone ? `Timezone: ${st.timeZone}.` : isLocalPreview ? "Local example timing." : "This older room uses its original Testnet cadence."}</p>
          <p><strong>Schedule:</strong> {st.scheduleEditable ? "The host may edit dates until the room starts." : "Dates are fixed once the room is created."}</p>
          {st.protocolVersion === 2 ? <p><strong>v4.2 draw and custody:</strong> Two non-master members sign while the Room Master is active. After seven inactive days, three non-master members can sign and any signer can run the draw. Sign creates a commitment to a server-generated secret. Salapi&apos;s service-managed wallet backend stores each preimage encrypted, but the service can decrypt every signed preimage before Draw, calculate the exact winner, and delay or withhold the draw. The contract checks every current signer preimage against its pinned commitment and records one held result with no reroll. The on-chain receipt retains the revealed inputs, eligible roster hash, entropy hash, selected index and winner for checking. This is a custodial Testnet draw, not an independently unbiased lottery. The winner is paid only in a separate Release fund transaction. If the round remains stalled for 14 days after the draw window closes, any member can close the room and recover unwon allocations; released payouts stay final.</p> : null}
          {st.scheduleEditable && st.status === "Open" ? st.isHost
            ? <button type="button" className={styles.scheduleEditButton} onClick={() => openScheduleEditor(st)}>Edit schedule · Until the room starts</button>
            : <p>The room opener can change the schedule until the room starts.</p>
            : null}
          <p>Payout order comes from the commit and reveal process after the host starts the room. Only members who have not received a payout are eligible for a later draw.</p>
          <p>{isLocalPreview ? roomCopy.localRandomNote : roomCopy.protocolNote}{dollarsOnly ? " Testnet tokens have no real monetary value." : " Testnet XLM has no real monetary value."}</p>
        </div>
      </details>
      {!isLocalPreview && st.contractId && /^C[A-Z2-7]{55}$/.test(st.contractId) ? <div id="arisan-gathering"><ArisanGatheringPanel key={`upfront:${st.contractId}:${st.id}`} kind="upfront" contractId={st.contractId} roomId={st.id} watchVersion={`${st.status}:${st.round}:${st.drawPhase}:${st.memberCount}:${st.commitCount}:${st.revealCount}`} /></div> : null}
      <footer className={styles.footer}><PoweredByStellar /><span>{isLocalPreview ? "Example data · no transactions" : "Stellar Testnet · no real money"}</span></footer>
    </div>
    {/* Source confirmation (Vaults35): cancelling closes the room and returns every deposit. */}
    <VaultSheet open={confirmCancel} onClose={() => { if (!pending) setConfirmCancel(false); }} title={copy("Cancel this room?")}>
      <p className={parity.sheetText}>{copy("{name} closes and its code stops working. Your {deposit} deposit goes back to your Salapi balance.").replace("{name}", st.name).replace("{deposit}", dollarsOnly ? held(st.depositStroops) : `${formatXlm(st.depositStroops)} Testnet XLM`)}</p>
      <div className={parity.sheetActions}>
        <button type="button" className={parity.dangerButton} disabled={pending} aria-busy={pending || undefined} onClick={() => { setConfirmCancel(false); run(() => arisanCancel(st.id, st.contractId), t("arisan.room.cancelledOk"), "cancel"); }}>{pending ? copy("Cancelling…") : copy("Cancel room")}</button>
        <Btn kind="secondary" disabled={pending} onClick={() => setConfirmCancel(false)}>{copy("Keep room")}</Btn>
      </div>
    </VaultSheet>
    {/* Leaving is a Testnet transaction too: confirm it the same way, before anything is sent. */}
    <VaultSheet open={confirmLeave} onClose={() => { if (!pending) setConfirmLeave(false); }} title={copy("Leave this room?")}>
      <p className={parity.sheetText}>{copy("You leave {name}, and your {deposit} deposit goes back to your Salapi balance. You can join again with the code while the room is open.").replace("{name}", st.name).replace("{deposit}", dollarsOnly ? held(st.depositStroops) : `${formatXlm(st.depositStroops)} Testnet XLM`)}</p>
      <div className={parity.sheetActions}>
        <button type="button" className={parity.dangerButton} disabled={pending} aria-busy={pending || undefined} onClick={() => { setConfirmLeave(false); run(() => arisanLeave(st.id, st.contractId), t("arisan.room.leftOk"), "leave"); }}>{pending ? copy("Leaving…") : copy("Leave room")}</button>
        <Btn kind="secondary" disabled={pending} onClick={() => setConfirmLeave(false)}>{copy("Stay in room")}</Btn>
      </div>
    </VaultSheet>
    <dialog ref={scheduleDialog} className={styles.scheduleDialog} aria-labelledby="arisan-schedule-title" onCancel={event => { event.preventDefault(); setEditingSchedule(false); }} onClick={event => { if (event.target === event.currentTarget) setEditingSchedule(false); }}>
      <div className={styles.scheduleSheet}>
        <span className={styles.scheduleHandle} aria-hidden="true" />
        <header><h2 id="arisan-schedule-title">Edit schedule</h2><button type="button" aria-label="Close" onClick={() => setEditingSchedule(false)}>×</button></header>
        <div className={styles.scheduleDateGrid}>
          <label>First draw date<input type="date" value={scheduleDraft.firstDate} onChange={event => setScheduleDraft(current => ({ ...current, firstDate: event.target.value }))} /></label>
          <label>Draw time<input type="time" value={scheduleDraft.firstTime} onChange={event => setScheduleDraft(current => ({ ...current, firstTime: event.target.value }))} /></label>
        </div>
        <fieldset className={styles.scheduleCadences}><legend>How often</legend>{(["Weekly", "Biweekly", "Monthly"] as const).map((cadence, index) => <button key={cadence} type="button" aria-pressed={scheduleDraft.cadence === cadence} onClick={() => setScheduleDraft(current => ({ ...current, cadence }))}>{["Weekly", "Every 2 weeks", "Monthly"][index]}</button>)}</fieldset>
        <div className={styles.scheduleDateGrid}>
          <label>Join deadline<input type="date" value={scheduleDraft.deadlineDate} onChange={event => setScheduleDraft(current => ({ ...current, deadlineDate: event.target.value }))} /></label>
          <label>Deadline time<input type="time" value={scheduleDraft.deadlineTime} onChange={event => setScheduleDraft(current => ({ ...current, deadlineTime: event.target.value }))} /></label>
        </div>
        <label className={styles.scheduleZone}>Agreed timezone<select value={scheduleDraft.timeZone} onChange={event => setScheduleDraft(current => ({ ...current, timeZone: event.target.value }))}>{["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"].map(zone => <option key={zone}>{zone}</option>)}</select></label>
        <p className={styles.scheduleEditHint}>Members are told when you change the schedule.</p>
        {scheduleError ? <p className={styles.scheduleError} role="alert">{scheduleError}</p> : null}
        <div className={styles.scheduleDialogActions}>
          <Btn disabled={pending || !editScheduleValid} loading={pending} onClick={saveSchedule}>Save schedule</Btn>
          <Btn kind="secondary" disabled={pending} onClick={() => setEditingSchedule(false)}>Keep as it is</Btn>
        </div>
      </div>
    </dialog>
  </div>;
}
