"use client";

// Who follows this account and whom it follows (owner, 24 Dec 2026): opened by the two counts on the account's own Profile,
// never on a public one. The server names them only to the account whose list it is (lib/server/organizerFollows.ts).
import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { RiArrowRightSLine, RiCloseLine } from "@remixicon/react";
import { readOwnFollows } from "@/app/organizer-follow-actions";
import AccountAvatar from "@/components/AccountAvatar";
import { BottomSheet, EmptyState } from "@/components/screens/AccountKit";
import { Btn } from "@/components/ui/kit";
import { formatCauseDate } from "@/lib/cause-date";
import type { Locale } from "@/lib/i18n/config";
import type { YouPhrase } from "@/lib/i18n/you-profile";
import { FOLLOW_LIST_ROWS, type FollowListKind, type FollowListRead, type FollowPerson } from "@/lib/organizer-follows";
import causes from "./YourCauses.module.css";
import tabs from "./YouTabs.module.css";
import styles from "./YouProfile.module.css";

type Copy = (phrase: YouPhrase, vars?: Record<string, string | number>) => string;
const PHOTO = 44;

function Person({ person, kind, locale, c }: { person: FollowPerson; kind: FollowListKind; locale: Locale; c: Copy }) {
  const name = person.username ? `@${person.username}` : c("Salapi user");
  // The server sends a calendar day, so it is written as that day everywhere.
  const date = formatCauseDate(Date.parse(person.day) / 1_000, locale, { timeZone: "UTC" });
  const row = <>
    <AccountAvatar name={person.username ?? name} photoUrl={person.photoUrl} size={PHOTO} alt="" />
    <span className={tabs.rowCopy}><strong>{name}</strong><small>{c(kind === "followers" ? "Followed {date}" : "Following since {date}", { date })}</small></span>
  </>;
  return person.username ? <Link className={tabs.row} href={`/organizer/${person.username}`} prefetch={false}>{row}<RiArrowRightSLine size={20} aria-hidden="true" /></Link>
    : <div className={tabs.row}>{row}</div>;
}

/** What the sheet holds: `read` null while it loads, drawn as `expected` rows (the count that was tapped, one for 0) so
 *  nothing moves when the names land. */
export function FollowList({ read, expected, kind, locale, c, onRetry }: { read: FollowListRead | null; expected: number; kind: FollowListKind;
  locale: Locale; c: Copy; onRetry: () => void }) {
  if (!read) return <div role="status" aria-busy="true" aria-label={c("Loading…")}>
    <ul className={tabs.rows} aria-hidden="true">{Array.from({ length: Math.min(Math.max(expected, 1), FOLLOW_LIST_ROWS) }, (_, index) => <li key={index}><div className={tabs.row}>
      <AccountAvatar name="" photoUrl={null} size={PHOTO} alt="" loading />
      <span className={tabs.rowCopy}><strong className="sl-skel" /><small className="sl-skel" /></span></div></li>)}</ul>
  </div>;
  if (!read.ok) return <div role="alert"><EmptyState page={false} title={c("This list couldn't be loaded right now.")}><Btn kind="secondary" full={false} onClick={onRetry}>{c("Try again")}</Btn></EmptyState></div>;
  if (!read.people.length) return kind === "followers" ? <EmptyState page={false} title={c("No followers yet")} />
    : <EmptyState page={false} title={c("You don't follow anyone yet")} line={c("Follow an organizer from their profile.")}><Link className={tabs.seeAll} href="/causes">{c("See causes")}<RiArrowRightSLine size={18} aria-hidden="true" /></Link></EmptyState>;
  return <>
    <ul className={tabs.rows}>{read.people.map((person, index) => <li key={person.username ?? index}><Person person={person} kind={kind} locale={locale} c={c} /></li>)}</ul>
    {read.total > read.people.length ? <p className={tabs.note}>{c("Showing the newest {count} of {total}.", { count: read.people.length, total: read.total.toLocaleString("en-US") })}</p> : null}
  </>;
}

type Opened = { expected: number; ownerId: string | null; onTotal: (kind: FollowListKind, total: number) => void; onClose: () => void; locale: Locale; c: Copy };

/** Mounted each time the sheet opens, so the names are always read again. */
function OpenList({ ownerId, onTotal, onClose, ...list }: Opened & { kind: FollowListKind }) {
  const { kind, c } = list, box = useRef<HTMLDivElement>(null);
  const [read, setRead] = useState<FollowListRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  const landed = useEffectEvent((value: FollowListRead) => { setRead(value); if (value.ok) onTotal(kind, value.total); });
  useEffect(() => {
    let live = true;
    readOwnFollows(kind, ownerId).then(answer => answer.list).catch((): FollowListRead => ({ ok: false })).then(value => { if (live) landed(value); });
    return () => { live = false; };
  }, [kind, ownerId, attempt]);
  // Try again leaves with the state it was in, so the list takes the keyboard's focus and the sheet keeps it.
  const retry = () => { box.current?.focus({ preventScroll: true }); setRead(null); setAttempt(value => value + 1); };
  return <div ref={box} className={styles.people} tabIndex={-1} data-testid="follow-list">
    <button type="button" className={causes.close} aria-label={c("Close")} onClick={onClose}><RiCloseLine size={20} aria-hidden="true" /></button>
    <FollowList {...list} read={read} onRetry={retry} />
  </div>;
}

/** `kind` null: closed. `expected`: the count on the card that was tapped; `onTotal` hands the card the count just read.
 *  `ownerId`: the account the card shows. */
export function FollowListSheet({ kind, ...list }: Opened & { kind: FollowListKind | null }) {
  const { onClose, c } = list;
  return <BottomSheet open={kind !== null} onClose={onClose} title={kind ? c(kind === "followers" ? "Followers" : "Following") : ""} closeLabel={c("Close")}>
    {kind ? <OpenList key={kind} kind={kind} {...list} /> : null}
  </BottomSheet>;
}
