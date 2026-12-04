"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RiArrowRightSLine, RiGroupLine, RiShareLine } from "@remixicon/react";
import { useGoBack } from "@/lib/ui/useGoBack";
import { arisanCopy } from "@/lib/i18n/arisan-parity";
import { ScreenHeaderBar, vaultPartStyles as parts } from "@/components/VaultParts";
import parity from "./ArisanParity.module.css";
import { arisanList } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import {
  T,
  Card,
  Btn,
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

export default function ArisanListScreen({ emptyPreview = false }: { emptyPreview?: boolean }) {
  const { t, currency, locale } = useT();
  const copy = arisanCopy(locale);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const goBack = useGoBack("/app");
  const [st, setSt] = useState<State | null>(null);
  // The filter is in the address (`?s=`), so coming back from a room finds the list as it was left.
  const requested = params.get("s");
  const filter = requested === "Open" || requested === "Active" || requested === "Done" ? requested : "All";
  const setFilter = (next: string) => router.replace(next === "All" ? pathname : `${pathname}?${new URLSearchParams({ s: next })}`, { scroll: false });
  const [shareNote, setShareNote] = useState("");
  async function shareRoom(name: string, code: string) {
    const text = copy("Join {name} on Salapi with code {code}").replace("{name}", name).replace("{code}", code);
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard?.writeText(text);
      setShareNote(copy("Code copied"));
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareNote(copy("Could not share. Copy the code instead."));
    }
  }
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
        <ScreenHeaderBar title="Arisan" backLabel={copy("Back")} onBack={goBack} />
        <section className={prototypeStyles.emptyState} aria-labelledby="arisan-empty-title">
          <Image src="/illustrations/empty-rooms.png" width={240} height={240} alt="" priority />
          <h2 id="arisan-empty-title">{copy("No rooms yet")}</h2>
          <p>{copy("Start a room or join one with a code.")}</p>
          {contractUnavailable ? <p className="sr-only" role="status">Arisan rooms are not deployed to this Testnet environment yet.</p> : null}
          {loadError && !contractUnavailable ? <p role="alert" className={prototypeStyles.unavailable}>{loadError}</p> : null}
          <nav className={`${prototypeStyles.ways} ${prototypeStyles.emptyWays}`} aria-label="Create or join an Arisan room">
            <Link className={prototypeStyles.create} href="/arisan/new">{copy("Create a room")}</Link>
            <Link className={prototypeStyles.join} href="/arisan/join">{copy("Join with a code")}</Link>
          </nav>
          {st?.ready && st.nextCursor !== null ? <div className={prototypeStyles.olderRooms}>
            <button type="button" onClick={loadOlder} disabled={loading}>{copy("Load older rooms")}</button>
            <p role="status">{copy("Each request checks up to 50 older rooms. Only your memberships are listed.")}</p>
          </div> : null}
        </section>
        <footer className={prototypeStyles.emptyFooter}><PoweredByStellar /></footer>
      </div>
    );
  }

  const STATUSES = ["All", "Open", "Active", "Done"] as const;
  const listedRooms = st?.ready ? st.mine : [];
  const visibleRooms = filter === "All" ? listedRooms : listedRooms.filter(room => room.status === filter);
  const ways = <div className={parity.ways}>
    <Link className={`${parts.button} ${parts.primary}`} href="/arisan/new">{copy("Create a room")}</Link>
    <Link className={`${parts.button} ${parts.secondary}`} href="/arisan/join">{copy("Join with a code")}</Link>
  </div>;
  // Source RoomCard: the row opens the room; the code line under it shares the invitation.
  const roomCard = (r: typeof listedRooms[number]) => <div key={`${r.contractId ?? "legacy"}:${r.id}`} className={parity.roomCard}>
    <Link className={parity.roomOpen} aria-label={copy("Open {name}").replace("{name}", r.name)} href={`/arisan/${r.id}${r.contractId ? `?contract=${encodeURIComponent(r.contractId)}` : ""}`}>
      <span className={parity.badge} aria-hidden="true"><RiGroupLine size={20} /></span>
      <span className={parity.roomText}>
        <strong>{r.name}</strong>
        <small>{copy("{joined} of {members} joined · {share} per round").replace("{joined}", String(r.memberCount)).replace("{members}", String(r.memberTarget)).replace("{share}", formatLocal(r.sharePesos, currency))}</small>
      </span>
      <span className={parity.chip} data-tone={r.status === "Open" ? "success" : undefined}>{t("arisan.status." + r.status)}</span>
      <RiArrowRightSLine size={20} aria-hidden="true" />
    </Link>
    {r.code ? <div className={parity.code}>
      <span>{copy("Code")}</span>
      <strong>{r.code}</strong>
      <button type="button" className={parity.share} aria-label={copy("Share code {code}").replace("{code}", r.code)} onClick={() => void shareRoom(r.name, r.code!)}><RiShareLine size={16} aria-hidden="true" /> {copy("Share")}</button>
    </div> : null}
  </div>;

  return (
    <div className={parity.screen}>
      <ScreenHeaderBar title="Arisan" backLabel={copy("Back")} onBack={goBack} />
      {st?.ready && st.mine.length > 0 && <div className={parity.segmented} role="group" aria-label={copy("Room status")}>{STATUSES.map(label => <button key={label} type="button" aria-pressed={filter === label} onClick={() => setFilter(label)}>{label === "All" ? copy("All") : t("arisan.status." + label)}</button>)}</div>}

      {st === null && <div className={styles.skeleton} aria-label={t("common.loading")} style={{ marginTop: 15 }} />}

      {st && !st.ready && !contractUnavailable && (
        <Card p={18} style={{ marginTop: 15 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{t("arisan.notConfiguredTitle")}</div>
          <div style={{ marginTop: 4, fontSize: 13, color: T.slate, lineHeight: 1.5 }}>{t("arisan.notConfiguredBody")}</div>
          <button className={styles.textButton} onClick={refresh} disabled={loading}>{copy("Try again")}</button>
        </Card>
      )}

      {st && st.ready && st.mine.length > 0 && (visibleRooms.length === 0
        ? <section className={parity.empty}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/illustrations/empty-search.png" alt="" />
          <h2>{copy("No {status} rooms").replace("{status}", t("arisan.status." + filter).toLowerCase())}</h2>
          <button type="button" className={`${parts.button} ${parts.secondary} ${parts.compact}`} onClick={() => setFilter("All")}>{copy("Show all rooms")}</button>
        </section>
        : <div className={parity.roomList}>{visibleRooms.map(roomCard)}</div>)}
      {st?.ready && st.mine.length > 0 ? ways : null}
      {loadError && !contractUnavailable ? <p className={`${parity.status} ${parity.statusError}`} role="alert">{loadError}</p> : null}
      {st?.ready ? <button type="button" className={styles.textButton} onClick={refresh} disabled={loading}>{copy("Refresh")}</button> : null}
      {st?.ready && st.nextCursor !== null ? <div style={{ marginTop: 16 }}>
        <Btn kind="secondary" disabled={loading} loading={loading} onClick={loadOlder}>{copy("Load older rooms")}</Btn>
        <p className={parity.status} role="status">{copy("Each request checks up to 50 older rooms. Only your memberships are listed.")}</p>
      </div> : null}
      {shareNote ? <p className={parity.toast} role="status">{shareNote}</p> : null}
      <div style={{ padding: "30px 16px 0", display: "flex", justifyContent: "center" }}><PoweredByStellar /></div>
    </div>
  );
}
