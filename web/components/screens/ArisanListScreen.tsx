"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { arisanList } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import {
  T,
  Ico,
  Card,
  Btn,
  Chip,
  PoweredByStellar,
} from "@/components/ui/kit";
import { formatLocal } from "@/lib/ui/currency";
import Link from "next/link";
import Image from "next/image";
import { isLocalPreview } from "@/lib/local-preview";
import styles from "./CampaignArisan.module.css";
import prototypeStyles from "./PrototypeArisanListScreen.module.css";
import { readPreviewArisanRoom } from "./arisan-preview";

type State = Awaited<ReturnType<typeof arisanList>>;
const previewRooms: Extract<State, { ready: true }> = { ready: true, total: 2, nextCursor: null, mine: [
  { id: 1, name: "Family Circle", status: "Open", memberCount: 2, memberTarget: 4, sharePeso: "145", potPeso: "580", sharePesos: 145, potPesos: 580, cadence: "Weekly", firstKocok: 1791408000, round: 0, isMember: true, isHost: true, code: "FAM234" },
  { id: 2, name: "Kapitbahay Circle", status: "Active", memberCount: 5, memberTarget: 5, sharePeso: "290", potPeso: "1,450", sharePesos: 290, potPesos: 1450, cadence: "Biweekly", firstKocok: 1791321600, round: 2, isMember: true, isHost: false, code: "DRW789" },
] };

const STATUS_TONE = {
  Open: "action" as const,
  Active: "success" as const,
  Done: "neutral" as const,
  Dissolved: "warn" as const,
};
export default function ArisanListScreen({ emptyPreview = false }: { emptyPreview?: boolean }) {
  const { t, currency } = useT();
  const router = useRouter();
  const [st, setSt] = useState<State | null>(null);
  const [filter, setFilter] = useState("All");
  const [loadError, setLoadError] = useState("");
  const [loading, startLoad] = useTransition();
  const loadingRef = useRef(false);
  const contractUnavailable = Boolean(st && !st.ready && /not deployed|not configured|awaiting deployment/i.test(st.error ?? ""));

  function loadPage(cursor?: number) {
    if (loadingRef.current) return;
    loadingRef.current = true;
    startLoad(async () => {
      try {
        setLoadError("");
        if (isLocalPreview) {
          if (emptyPreview) {
            setSt({ ready: true, total: 0, nextCursor: null, mine: [] });
            return;
          }
          let mine = previewRooms.mine.map(room => ({ ...room }));
          try {
            const draft = JSON.parse(sessionStorage.getItem("salapi.preview.arisan-draft") || "null");
            const sharePesos = draft?.sharePesos ?? draft?.share;
            if (draft?.id === 9001 && typeof draft.name === "string" && Number.isFinite(sharePesos)) mine.unshift({ ...previewRooms.mine[0], id: 9001, name: draft.name, memberTarget: draft.members, memberCount: 1, sharePeso: String(sharePesos), potPeso: String(sharePesos*draft.members), sharePesos, potPesos: sharePesos*draft.members, cadence: draft.cadence, code: "NEW234" });
            if (sessionStorage.getItem("salapi.preview.arisan-joined")) mine.forEach(room => { if (room.id === 1) room.isHost = false; });
            if (sessionStorage.getItem("salapi.preview.arisan-left") === "1") mine = mine.filter(room => room.id !== 1);
            mine.forEach(room => { if (sessionStorage.getItem(`salapi.preview.arisan-cancelled.${room.id}`) === "1") room.status = "Dissolved"; });
            mine = mine.flatMap(room => {
              const saved = readPreviewArisanRoom(room.id);
              if (!saved) return [room];
              if (!saved.isMember) return [];
              return [{ ...room, name: saved.name, status: saved.status, memberCount: saved.memberCount, memberTarget: saved.memberTarget, sharePeso: saved.sharePeso, potPeso: saved.potPeso, sharePesos: saved.sharePesos, potPesos: saved.potPesos, cadence: saved.cadence, firstKocok: saved.firstKocok, round: saved.round, isMember: saved.isMember, isHost: saved.isHost, code: saved.code ?? room.code }];
            });
          } catch { /* Local preview can start fresh if a previous draft is unreadable. */ }
          setSt({ ...previewRooms, total: mine.length, mine }); return;
        }
        const page = await arisanList(cursor);
        if (!page.ready) {
          setLoadError(page.error ?? "Rooms could not load. Please retry.");
          setSt(previous => previous?.ready ? previous : page);
          return;
        }
        setSt(previous => {
          if (cursor === undefined || !previous?.ready) return page;
          const roomKey = (room: typeof page.mine[number]) => `${room.contractId ?? "legacy"}:${room.id}`;
          const byId = new Map(previous.mine.map(room => [roomKey(room), room]));
          for (const room of page.mine) byId.set(roomKey(room), room);
          return { ...page, mine: [...byId.values()] };
        });
      } catch {
        const error = "Rooms could not load. Your loaded rooms are unchanged. Please retry.";
        setLoadError(error);
        setSt(previous => previous?.ready ? previous : { ready: false, error });
      } finally { loadingRef.current = false; }
    });
  }
  function refresh() { loadPage(); }
  function loadOlder() { if (st?.ready && st.nextCursor !== null) loadPage(st.nextCursor); }
  useEffect(() => {
    refresh();
    // Only the initial load runs on mount; later pages are explicit actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyPreview]);

  if ((st?.ready && st.mine.length === 0) || contractUnavailable) {
    return (
      <div className={`${prototypeStyles.page} ${prototypeStyles.emptyPage}`} data-testid="arisan-empty">
        <header className={prototypeStyles.heading}><h1>Arisan</h1></header>
        <section className={prototypeStyles.emptyState} aria-labelledby="arisan-empty-title">
          <Image src="/illustrations/empty-rooms.png" width={240} height={240} alt="" priority />
          <h2 id="arisan-empty-title">No rooms yet</h2>
          <p>Start a room or join one with a code.</p>
          {contractUnavailable ? <p className="sr-only" role="status">Arisan rooms are not deployed to this Testnet environment yet.</p> : null}
          {loadError && !contractUnavailable ? <p role="alert" className={prototypeStyles.unavailable}>{loadError}</p> : null}
          <nav className={`${prototypeStyles.ways} ${prototypeStyles.emptyWays}`} aria-label="Create or join an Arisan room">
            <Link className={prototypeStyles.create} href="/arisan/new">Create a room</Link>
            <Link className={prototypeStyles.join} href="/arisan/join">Join with a code</Link>
          </nav>
          {st?.ready && st.nextCursor !== null ? <div className={prototypeStyles.olderRooms}>
            <button type="button" onClick={loadOlder} disabled={loading}>Load older rooms</button>
            <p role="status">Each request checks up to 50 older rooms. Only your memberships are listed.</p>
          </div> : null}
        </section>
        <footer className={prototypeStyles.emptyFooter}><PoweredByStellar /></footer>
      </div>
    );
  }

  const shell: React.CSSProperties = {
    fontFamily: T.fontSans,
    color: T.ink,
    minHeight: "100%",
    paddingBottom: 130,
  };
  const listedRooms = st?.ready ? st.mine : [];
  const visibleRooms = filter === "All" ? listedRooms : listedRooms.filter(room => room.status === filter);
  const allRoomGroups = [
    { key: "in-progress", title: `${t("arisan.status.Open")} / ${t("arisan.status.Active")}`, rooms: listedRooms.filter(room => room.status === "Open" || room.status === "Active") },
    { key: "done", title: t("arisan.status.Done"), rooms: listedRooms.filter(room => room.status === "Done") },
    { key: "dissolved", title: t("arisan.status.Dissolved"), rooms: listedRooms.filter(room => room.status === "Dissolved") },
  ].filter(group => group.rooms.length > 0);
  const roomCard = (r: typeof listedRooms[number]) => <Link key={`${r.contractId ?? "legacy"}:${r.id}`} className={styles.roomLink} href={`/arisan/${r.id}${r.contractId ? `?contract=${encodeURIComponent(r.contractId)}` : ""}`}>
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <div style={{ minWidth: 0 }}>
        <h2>{r.name}</h2>
        <div style={{ marginTop: 4, fontSize: 12, color: T.slate, display: "flex", gap: 6, flexWrap: "wrap" }}>
          <span>{r.memberCount}/{r.memberTarget} {t("arisan.members")}</span>
          <span>·</span>
          <span>{t("arisan.cadence." + r.cadence)}</span>
          {r.isHost && <><span>·</span><span style={{ color: T.action, fontWeight: 600 }}>{t("arisan.youHost")}</span></>}
        </div>
      </div>
      <div style={{ flexShrink: 0, textAlign: "right" }}>
        <Chip kind={STATUS_TONE[r.status]}>{t("arisan.status." + r.status)}</Chip>
      </div>
    </div>
    <div className={styles.progress}><span style={{ width: `${Math.min(100,r.memberCount/r.memberTarget*100)}%` }} /></div>
    <div className={styles.roomFooter}><span>Per draw <strong>{formatLocal(r.potPesos, currency)}</strong></span><span style={{ color: T.action }}>View room →</span></div>
  </Link>;

  return (
    <div className={styles.arisanScreen} style={shell}>
      <h1 className={styles.srOnly}>Arisan</h1>

      <div className={styles.arisanActions}>
        <Btn
          kind="primary"
          size="md"
          style={{ paddingInline: 10, fontSize: 13, whiteSpace: "nowrap" }}
          onClick={() => router.push("/arisan/new")}
          leading={Ico.plus({ size: 16, c: "#fff" })}
        >
          Create a room
        </Btn>
        <Btn
          kind="secondary"
          size="md"
          style={{ paddingInline: 10, fontSize: 13, whiteSpace: "nowrap" }}
          onClick={() => router.push("/arisan/join")}
          leading={Ico.qr({ size: 16, c: T.ink })}
        >
          Join with a code
        </Btn>
      </div>
      <div className={styles.arisanContent}>
        {st?.ready && st.mine.length > 0 && <nav className={styles.arisanFilters} aria-label="Filter rooms">{["All", "Open", "Active", "Done"].map(label => <button key={label} className={`${styles.filter} ${filter === label ? styles.filterActive : ""}`} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}</nav>}

        {st === null && (
          <div className={styles.skeleton} aria-label={t("common.loading")} style={{ marginTop: 15 }} />
        )}

        {st && st.ready && st.mine.length === 0 && (
          <section className={styles.arisanEmpty}>
            <Image src="/illustrations/empty-rooms.png" width={120} height={120} alt="" />
            <h2>{t("arisan.noneTitle")}</h2>
            <p>{st.nextCursor !== null ? "No memberships were found in the rooms checked so far. Older rooms are still available below." : t("arisan.noneBody")}</p>
          </section>
        )}

        {st && !st.ready && contractUnavailable && (
          <section className={styles.arisanEmpty}>
            <Image src="/illustrations/empty-rooms.png" width={120} height={120} alt="" />
            <h2>No rooms yet</h2>
            <p>Start a room or join one with a code.</p>
            <p className={styles.arisanUnavailable}>Arisan rooms are not deployed to this Testnet environment yet.</p>
            <button className={styles.textButton} onClick={refresh} disabled={loading}>Try again</button>
          </section>
        )}

        {st && !st.ready && !contractUnavailable && (
          <Card p={18} style={{ marginTop: 15 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{t("arisan.notConfiguredTitle")}</div>
            <div style={{ marginTop: 4, fontSize: 13, color: T.slate, lineHeight: 1.5 }}>
              {t("arisan.notConfiguredBody")}
            </div>
            <button className={styles.textButton} onClick={refresh} disabled={loading}>Try again</button>
          </Card>
        )}

        {st && st.ready && st.mine.length > 0 && (
          <div className={styles.roomList} style={{ marginTop: 15 }}>
            {filter === "All" ? allRoomGroups.map(group => <section key={group.key} className={styles.roomGroup}
              aria-labelledby={`arisan-room-group-${group.key}`} data-room-group={group.key}>
              <h2 id={`arisan-room-group-${group.key}`} className={styles.roomGroupTitle}>{group.title}</h2>
              <div className={styles.roomGroupCards}>{group.rooms.map(roomCard)}</div>
            </section>) : visibleRooms.map(roomCard)}
            {visibleRooms.length === 0 && <div className={styles.empty}><h2>No {filter.toLowerCase()} rooms</h2><p className={styles.muted}>Choose another status to see your rooms.</p></div>}
          </div>
        )}
        {loadError && !contractUnavailable ? <p className={styles.error} role="alert">{loadError}</p> : null}
        {st?.ready ? <button type="button" className={styles.textButton} onClick={refresh} disabled={loading}>Refresh</button> : null}
        {st?.ready && st.nextCursor !== null ? <div style={{ marginTop: 16 }}>
          <Btn kind="secondary" disabled={loading} loading={loading} onClick={loadOlder}>Load older rooms</Btn>
          <p className={styles.muted} role="status" style={{ marginTop: 8 }}>Each request checks up to 50 older rooms. Only your memberships are listed.</p>
        </div> : null}
      </div>

      <div style={{ padding: "30px 16px 0", display: "flex", justifyContent: "center" }}>
        <PoweredByStellar />
      </div>
    </div>
  );
}
