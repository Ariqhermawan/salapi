"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { CaretLeft, Check } from "@phosphor-icons/react";
import { sampleMoment, withSampleDates } from "./arisan-sample-dates";
import { PoweredByStellar } from "@/components/ui/kit";
import styles from "./PrototypeArisanRoomScreen.module.css";

type Scenario = "countdown" | "draw-member" | "draw-master" | "master-away";
type Member = { name: string; initials: string; detail: string; status: string };
type Detail = { label: string; value: string };

const ROOMS: Record<Scenario, {
  name: string; status: string; cadence: string; zone: string; joined: number; members: number;
  share: number; pot: number; xlm: string; deadline: string; deadlineDetail: string;
  firstDraw: string; often: string; code: string; master: string; automaticSigners: string[];
  detailRows: Detail[]; memberRows: Member[];
}> = {
  countdown: {
    name: "Barkada Savers", status: "Full", cadence: "Weekly", zone: "Asia/Manila", joined: 4, members: 4,
    share: 10, pot: 40, xlm: "356.92 XLM", deadline: "{s3}", deadlineDetail: "18:00 Asia/Manila",
    firstDraw: "{d5}, 19:00", often: "Weekly, every 7 days", code: "FUL456", master: "@jamal_r", automaticSigners: [],
    detailRows: [
      { label: "First draw", value: "{d5}, 19:00" }, { label: "How often", value: "Weekly, every 7 days" },
      { label: "Join deadline", value: "{d3}, 18:00" }, { label: "Timezone", value: "Asia/Manila" }, { label: "Location", value: "Remote" },
    ],
    memberRows: [
      { name: "@jamal_r", initials: "JR", detail: "Room Master · Deposit locked", status: "Paid" },
      { name: "@maria_s", initials: "MS", detail: "Deposit locked", status: "Paid" },
      { name: "@jamamam", initials: "JA", detail: "Deposit locked", status: "Paid" },
      { name: "You", initials: "YO", detail: "Deposit locked", status: "Paid" },
    ],
  },
  "draw-member": {
    name: "Kapitbahay Circle", status: "Draw day", cadence: "Monthly", zone: "Asia/Manila", joined: 5, members: 5,
    share: 25, pot: 125, xlm: "1,115.38 XLM", deadline: "{s0}", deadlineDetail: "23:00 Asia/Manila",
    firstDraw: "{d0}, 23:30", often: "Monthly, every 30 days", code: "DRW789", master: "@maria_s", automaticSigners: ["@jamamam"],
    detailRows: [
      { label: "First draw", value: "{d0}, 23:30" }, { label: "How often", value: "Monthly, every 30 days" },
      { label: "Join deadline", value: "{d0}, 23:00" }, { label: "Timezone", value: "Asia/Manila" }, { label: "Location", value: "Barangay San Roque Hall" },
    ],
    memberRows: [
      { name: "@maria_s", initials: "MS", detail: "Room Master · Deposit locked", status: "Paid" },
      { name: "@jamamam", initials: "JA", detail: "Deposit locked", status: "Paid" },
      { name: "@jamal_r", initials: "JR", detail: "Deposit locked", status: "Paid" },
      { name: "@ana_d", initials: "AD", detail: "Deposit locked", status: "Paid" },
      { name: "You", initials: "YO", detail: "Deposit locked", status: "Paid" },
    ],
  },
  "draw-master": {
    name: "Kapitbahay Circle", status: "Draw day", cadence: "Monthly", zone: "Asia/Manila", joined: 5, members: 5,
    share: 25, pot: 125, xlm: "1,115.38 XLM", deadline: "{s0}", deadlineDetail: "23:00 Asia/Manila",
    firstDraw: "{d0}, 23:30", often: "Monthly, every 30 days", code: "DRW789", master: "You", automaticSigners: ["@maria_s", "@jamamam"],
    detailRows: [
      { label: "First draw", value: "{d0}, 23:30" }, { label: "How often", value: "Monthly, every 30 days" },
      { label: "Join deadline", value: "{d0}, 23:00" }, { label: "Timezone", value: "Asia/Manila" }, { label: "Location", value: "Barangay San Roque Hall" },
    ],
    memberRows: [
      { name: "You", initials: "YO", detail: "Room Master · Deposit locked", status: "Paid" },
      { name: "@maria_s", initials: "MS", detail: "Deposit locked", status: "Paid" },
      { name: "@jamamam", initials: "JA", detail: "Deposit locked", status: "Paid" },
      { name: "@jamal_r", initials: "JR", detail: "Deposit locked", status: "Paid" },
      { name: "@ana_d", initials: "AD", detail: "Deposit locked", status: "Paid" },
    ],
  },
  "master-away": {
    name: "Old Friends", status: "Draw day", cadence: "Monthly", zone: "Asia/Manila", joined: 4, members: 4,
    share: 10, pot: 40, xlm: "356.92 XLM", deadline: "{s0}", deadlineDetail: "23:00 Asia/Manila",
    firstDraw: "{d0}, 23:30", often: "Monthly, every 30 days", code: "GNE321", master: "@lito_r", automaticSigners: ["@maria_s", "@jamamam"],
    detailRows: [
      { label: "First draw", value: "{d0}, 23:30" }, { label: "How often", value: "Monthly, every 30 days" },
      { label: "Join deadline", value: "{d0}, 23:00" }, { label: "Timezone", value: "Asia/Manila" }, { label: "Location", value: "Remote" },
    ],
    memberRows: [
      { name: "@lito_r", initials: "LR", detail: "Room Master · away · Deposit locked", status: "Paid" },
      { name: "@maria_s", initials: "MS", detail: "Deposit locked", status: "Paid" },
      { name: "@jamamam", initials: "JA", detail: "Deposit locked", status: "Paid" },
      { name: "You", initials: "YO", detail: "Deposit locked", status: "Paid" },
    ],
  },
};

/** Source room history: the deposit, one "joined" row per member other than the Room Master, and the opener. */
function historyRows(room: (typeof ROOMS)[Scenario]): Detail[] {
  const master = room.master === "You" ? "you" : room.master;
  return [
    { label: "You locked your deposit", value: `Today · $${room.pot.toFixed(2)}` },
    ...room.memberRows.filter(member => member.name !== "You" && member.name !== room.master).map(member => ({ label: `${member.name} joined`, value: "Deposit locked" })),
    { label: `Room opened by ${master}`, value: `Code ${room.code}` },
  ];
}
const mapsLink = (place: string) => `https://maps.google.com/?q=${encodeURIComponent(place).replace(/%20/g, "+")}`;

export default function PrototypeArisanStateScreen({ scenario }: { scenario: Scenario }) {
  const base = ROOMS[scenario];
  const room = { ...base, deadline: withSampleDates(base.deadline), firstDraw: withSampleDates(base.firstDraw),
    detailRows: base.detailRows.map(row => ({ ...row, value: withSampleDates(row.value) })) };
  const isCountdown = scenario === "countdown";
  const isAway = scenario === "master-away";
  const isMaster = scenario === "draw-master";
  const requiredSignatures = isAway ? 3 : 2;
  const [signed, setSigned] = useState<string[]>([]);
  const [tab, setTab] = useState<"Schedule" | "History">("Schedule");
  const [drawStarted, setDrawStarted] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const timers = base.automaticSigners.map((signer, index) => window.setTimeout(() => {
      setSigned(current => current.includes(signer) ? current : [...current, signer]);
    }, 2400 * (index + 1)));
    return () => timers.forEach(window.clearTimeout);
  }, [base]);

  useEffect(() => {
    if (!isCountdown) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [isCountdown]);

  const sign = () => setSigned(current => current.includes("You") ? current : [...current, "You"]);
  const startDraw = () => setDrawStarted(true);
  const signatureCount = signed.length;
  const secondsLeft = now === null ? 5 * 86400 + 6 * 3600 + 6 * 60 + 6 : Math.max(0, Math.floor((sampleMoment(5, 19, 0, 8, "Asia/Manila", now) - now) / 1000));
  const countdown = [
    [String(Math.floor(secondsLeft / 86400)).padStart(2, "0"), "days"],
    [String(Math.floor((secondsLeft % 86400) / 3600)).padStart(2, "0"), "hours"],
    [String(Math.floor((secondsLeft % 3600) / 60)).padStart(2, "0"), "min"],
    [String(secondsLeft % 60).padStart(2, "0"), "sec"],
  ];

  return <div className={styles.screen} data-testid={`prototype-arisan-state-${scenario}`}>
    <header className={styles.header}>
      <Link href="/vaults/sample" aria-label="Back to Arisan"><CaretLeft size={20} aria-hidden="true" /></Link>
      <h1>{room.name}</h1>
    </header>

    <div className={styles.chips} aria-label="Room status">
      <span data-status={room.status}>{room.status}</span><span>{room.cadence}</span><span>{room.zone}</span>
    </div>

    <section className={styles.overview} aria-label="Room overview">
      <div className={styles.overviewTop}>
        <div><span className={styles.eyebrow}>{isMaster ? "YOU OPENED THIS ROOM" : "YOU JOINED THIS ROOM"}</span><h2>{isCountdown ? "The circle is full." : "Today is the draw."}</h2></div>
        <Image src="/prototype-arisan/helping.png" alt="" width={80} height={75} />
      </div>
      <p>Each member locks {room.members} × their share up front. No interest, no yield.</p>
      <div className={styles.memberCount}>
        <span className={styles.youAvatar}>YO</span>
        <span><strong>{room.joined}/{room.members} members</strong><small>Every seat is taken</small></span>
      </div>
    </section>

    <dl className={styles.band}>
      <div><dt>Round pot</dt><dd>{`$${room.pot.toFixed(2)}`}</dd><span>≈ {room.xlm}</span></div>
      <div><dt>Share per round</dt><dd>{`$${room.share.toFixed(2)}`}</dd><span>{room.members} rounds</span></div>
      <div><dt>Join deadline</dt><dd>{room.deadline}</dd><span>{room.deadlineDetail}</span></div>
    </dl>

    {isCountdown ? <section className={styles.stage}>
      <span className={styles.eyebrow}>EVERY MEMBER HAS JOINED</span>
      <h2 className={styles.stageTitle}>First draw in</h2>
      <div className={styles.clock} role="timer" aria-label={`First draw in ${countdown.map(([value, label]) => `${Number(value)} ${label}`).join(", ")}`}>
        {countdown.map(([value, label]) => <span key={label}><b>{value}</b><i>{label}</i></span>)}
      </div>
      <p>{room.firstDraw} Asia/Manila. On the day, two members sign and the Room Master draws.</p>
    </section> : <section className={styles.stage}>
      <span className={styles.eyebrow}>DRAW DAY · ROUND 1</span>
      <h2 className={styles.signatureTitle}>{drawStarted ? "Draw started" : `${Math.min(signatureCount, requiredSignatures)} of ${requiredSignatures} signatures`}</h2>
      {isAway ? <p className={styles.awayNotice}>{room.master} is the Room Master and has not been active for 7 days. Three members can sign and run the draw without them. A room keeps going with at least 4 members.</p> : null}
      <div className={styles.signatures} aria-label={`${signatureCount} of ${requiredSignatures} signatures`}>
        {Array.from({ length: requiredSignatures }, (_, index) => <span key={index} data-signed={signed[index] ? "true" : undefined}>{signed[index] ? <><Check size={14} aria-hidden="true" />{signed[index]}</> : "Waiting"}</span>)}
      </div>
      {isMaster ? <button type="button" disabled={signatureCount < requiredSignatures || drawStarted} onClick={startDraw}>{drawStarted ? "Draw started" : "Draw"}</button>
        : drawStarted ? <p role="status">The draw has started.</p>
          : isAway && signatureCount >= requiredSignatures ? <button type="button" onClick={startDraw}>Start the draw</button>
            : signed.includes("You") ? null
              : <button type="button" onClick={sign}>Sign the draw</button>}
      <p>{drawStarted ? isMaster ? "The draw is under way." : isAway ? "The draw is under way. The members who signed run it." : `The draw is under way. ${room.master} runs the draw.` : isMaster ? signatureCount >= requiredSignatures ? "Two members signed. The draw picks one member at random." : "Draw opens once two members sign." : isAway ? signatureCount >= requiredSignatures ? "Three members signed. Any of you can start the draw." : "The draw opens once three members sign." : signed.includes("You") ? `Signed. Waiting for ${room.master} to press Draw.` : `Your signature lets ${room.master} run the draw.`}</p>
    </section>}

    <section className={styles.members} aria-labelledby="room-members-title">
      <header><h2 id="room-members-title">Members ({room.joined}/{room.members})</h2></header>
      <div className={styles.memberList}>
        {room.memberRows.map(member => <div key={member.name} className={styles.member}>
          <span className={styles.avatar}>{member.initials}</span><span className={styles.memberInfo}><strong>{member.name}</strong><small>{signed.includes(member.name) ? "Signed the draw" : member.detail}</small></span><span className={styles.paid}>{member.status}</span>
        </div>)}
      </div>
    </section>

    <section className={styles.deposit} aria-label="Your deposit">
      <h2>Your deposit</h2><div><span>Locked</span><strong>{`$${room.pot.toFixed(2)}`}</strong></div><div><span>In XLM</span><strong>≈ {room.xlm}</strong></div>
    </section>

    <div className={styles.tabs} role="tablist" aria-label="Room details">
      {(["Schedule", "History"] as const).map(value => <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => setTab(value)}>{value}</button>)}
    </div>
    <section className={styles.details} aria-label={tab === "Schedule" ? "Room schedule" : "Room history"}>
      {tab === "Schedule"
        ? room.detailRows.map(detail => <Detail key={detail.label} label={detail.label}
          value={detail.label === "Location" && detail.value !== "Remote" ? <a href={mapsLink(detail.value)} target="_blank" rel="noopener noreferrer">{detail.value}</a> : detail.value} />)
        : historyRows(room).map(row => <div key={row.label} className={styles.historyRow}><strong>{row.label}</strong><small>{row.value}</small></div>)}
    </section>
    <footer className={styles.footer}><PoweredByStellar /></footer>
  </div>;
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return <div className={styles.detail}><span>{label}</span><strong>{value}</strong></div>;
}
