"use client";

// The one list of what happened to a cause's money (lib/cause-history.ts): on the cause page, in the organizer's Money
// and history, and on the organizer's public profile. A failed read says so and offers to try again; it is never drawn
// as a cause nobody withdrew from.
import { useState } from "react";
import { RiArrowLeftRightLine, RiArrowRightUpLine, RiCameraLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import MediaImg from "@/components/ui/MediaImg";
import { formatCauseDate } from "@/lib/cause-date";
import type { CauseHistoryItem } from "@/lib/cause-history";
import { causeHistoryCopy } from "@/lib/i18n/cause-history";
import { withdrawalNoteText } from "@/lib/i18n/cause-v5-note";
import { formatUsdcList } from "@/lib/usdc-money";
import { CauseGallery, useClientReady } from "./CauseParts";
import WithdrawalFees, { type FeeAmount } from "./WithdrawalFees";
import source from "./CauseSource.module.css";
import styles from "./CauseHistory.module.css";

const ICON = { out: RiArrowRightUpLine, proof: RiCameraLine, moved: RiArrowLeftRightLine } as const;
const SHOWN = 4;
/** A Cause v5 proof photo has a small copy for this list, made by its own route; the gallery opens the photo itself. */
const thumb = (src: string) => src.startsWith("/api/public/cause-campaign-v5/") ? `${src}?w=256` : src;

export default function CauseHistory({ items, none, onRetry, amount = item => formatUsdcList(item.units ?? "0"), feeAmount, network = "testnet" }: {
  /** Undefined while it is being read, null when it could not be. */
  items: readonly CauseHistoryItem[] | null | undefined;
  /** What an empty history says. */
  none: string; onRetry?: () => void;
  /** A row's money, when its cause does not hold USDC. */
  amount?: (item: CauseHistoryItem) => string;
  /** The same for the fees of a row. */
  feeAmount?: (item: CauseHistoryItem, ...fee: Parameters<FeeAmount>) => string | null; network?: "testnet" | "mainnet";
}) {
  const { locale } = useT();
  const c = causeHistoryCopy(locale), ready = useClientReady();
  const [all, setAll] = useState(false);
  const [gallery, setGallery] = useState<{ photos: string[]; at: number | null }>({ photos: [], at: null });
  if (items === undefined) return <span className={`${styles.loading} sl-skel`} role="status" aria-label={c("Loading…")} />;
  if (!items) return <div className={styles.failed} role="status"><p>{c("The history couldn't be loaded right now.")}</p>
    {onRetry ? <button type="button" onClick={onRetry}>{c("Try again")}</button> : null}</div>;
  if (!items.length) return <p className={styles.none}>{none}</p>;
  return <>
    <ul className={styles.log} data-testid="cause-history">{(all ? items : items.slice(0, SHOWN)).map(item => {
      const Icon = ICON[item.kind], { photos } = item;
      const what = item.kind === "proof" ? c("Photos added")
        : c(item.returned ? "{amount} goes back to donors" : item.underway ? "{amount} on its way" : item.exchange ? "{amount} sent to your exchange" : item.fee ? "{amount} fee paid to you" : item.kind === "moved" ? "{amount} moved to Personal" : "{amount} withdrawn", { amount: amount(item) });
      const about = [ready && item.at ? formatCauseDate(item.at / 1000, locale, { withYear: false, withTime: true }) : "", item.returned ? c("Salapi stopped it before it reached the organizer") : item.underway ? c("Has not arrived yet") : "",
        item.stage ? c("Stage {n}", { n: item.stage }) : "", item.note ? withdrawalNoteText(item.note, locale) : ""].filter(Boolean).join(" · ");
      return <li key={item.id} data-kind={item.kind}>
        <i aria-hidden="true"><Icon size={18} /></i>
        <div><b>{what}</b>{about ? <small>{about}</small> : null}
          {photos && !photos.length ? <small>{c("These photos can't be shown right now.")}</small> : null}
          {photos?.length ? <div className={source.thumbs}>{photos.map((src, at) => <button key={src} type="button" onClick={() => setGallery({ photos, at })}
            aria-label={c("Open photo {n} of {total}", { n: at + 1, total: photos.length })}><MediaImg src={thumb(src)} alt="" loading="lazy" sizes="72px" maxWidth={256} /></button>)}</div> : null}</div>
        {item.hash ? <a href={`https://stellar.expert/explorer/${network === "mainnet" ? "public" : "testnet"}/tx/${item.hash}`} target="_blank" rel="noopener noreferrer"
          aria-label={`${c("Receipt")}: ${what}`}>{c("Receipt")}</a> : null}
        {item.kind === "out" ? <WithdrawalFees units={item.units ?? "0"} fees={item.fees} amount={feeAmount && ((...fee) => feeAmount(item, ...fee))} /> : null}
      </li>;
    })}</ul>
    {!all && items.length > SHOWN ? <button type="button" className={`${source.btn} ${source.btnSecondary} ${source.btnFull} ${source.mt3}`} onClick={() => setAll(true)}>{c("Show all {n}", { n: items.length })}</button> : null}
    <CauseGallery photos={gallery.photos} at={gallery.at} onClose={() => setGallery(held => ({ ...held, at: null }))} labels={{ dialog: c("Photos added"), close: c("Close photos"),
      previous: c("Previous photo"), next: c("Next photo"), count: (n, total) => c("{n} of {total}", { n, total }), photo: (n, total) => c("Photo {n} of {total}", { n, total }) }} />
  </>;
}
