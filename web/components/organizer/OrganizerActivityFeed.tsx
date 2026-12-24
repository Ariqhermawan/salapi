"use client";

// Activity · Organizer on the organizer profile (owner pick, POV 7 board G8, 13 Dec 2026): what the organizer did across
// their causes (lib/organizer-activity.ts), in the cause page's organizer rail. A green check only where Stellar confirms
// something (a proof, a payout); an update and a cause's start keep plain grey text, as the cause page's update cards.
import Link from "next/link";
import { RiArrowRightSLine, RiArrowRightUpLine, RiCheckboxCircleFill, RiFileTextLine, RiFlag2Line, RiMegaphoneLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useClientReady } from "@/components/cause/CauseParts";
import MediaImg from "@/components/ui/MediaImg";
import { formatCauseDate } from "@/lib/cause-date";
import { causeV1DetailPath } from "@/lib/cause-v1-route";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { seedCauseTitle } from "@/lib/i18n/cause-seed-content";
import { withdrawalNoteText } from "@/lib/i18n/cause-v5-note";
import { organizerProfileCopy } from "@/lib/i18n/organizer-profile";
import type { OrganizerActivityItem } from "@/lib/organizer-activity";
import { formatUsdcList } from "@/lib/usdc-money";
import { useLegacyXlmDollars } from "@/lib/ui/useLegacyXlmDollars";
import { useXlmValuesAtTime } from "@/lib/ui/useXlmValuesAtTime";
import { dollarsOrUnavailable } from "@/lib/xlm-dollars";
import styles from "@/components/cause/CauseSource.module.css";

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const ICON = { update: RiMegaphoneLine, proof: RiFileTextLine, release: RiArrowRightUpLine, started: RiFlag2Line } as const;
// The link keeps one line beside a long cause title, which wraps instead.
const NO_WRAP = { flex: "none", whiteSpace: "nowrap" } as const;
const txLink = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

/** `items` null: the feed could not be read. */
export default function OrganizerActivityFeed({ handle, items, onRetry }: { handle: string; items: OrganizerActivityItem[] | null; onRetry: () => void }) {
  const { locale } = useT();
  const c = organizerProfileCopy(locale);
  const ready = useClientReady();
  // A USDC viewer reads an XLM payout's dollars at its own time or "Value unavailable", never XLM (owner, 7 Dec 2026).
  const xlm = useLegacyXlmDollars();
  const atTime = useXlmValuesAtTime(xlm.dollarsOnly ? (items ?? []).filter(item => item.kind === "release" && item.cause.asset === "XLM")
    .map(item => ({ key: item.id, stroops: item.amountUnits ?? "", at: item.at })) : [], xlm.dollarsOnly);
  const amount = (item: OrganizerActivityItem) => item.cause.asset === "USDC" ? formatUsdcList(item.amountUnits ?? "0")
    : xlm.dollarsOnly ? dollarsOrUnavailable(atTime.figure(item.id), locale) : `${formatXlmDisplay(item.amountUnits ?? "0")} XLM`;

  if (!items?.length) return <div className={styles.feed} data-testid="organizer-activity-feed">
    <div className={styles.empty}>
      <h3>{items ? c("No organizer activity yet") : c("Organizer activity couldn't be loaded right now.")}</h3>
      {!items && <button type="button" className={`${styles.link} ${styles.mt3}`} onClick={onRetry}>{c("Retry")}</button>}
    </div>
  </div>;

  return <div className={styles.feed} data-testid="organizer-activity-feed">
    <div className={styles.caRail}>
      {items.map(item => {
        const Icon = ICON[item.kind];
        const route = `${item.cause.version}-${item.cause.id}`;
        // An update or a proof opens the cause at Proof, the tab that holds it.
        const tab = item.kind === "update" || item.kind === "proof" ? "proof" as const : undefined;
        const causeHref = item.cause.version === "v1" ? causeV1DetailPath(item.cause.id, { tab }) : `/cause/${route}${tab ? `?tab=${tab}` : ""}`;
        // A seeded example cause reads in the viewer's language; any other cause as written.
        const causeTitle = item.cause.version === "v1" ? item.cause.title : seedCauseTitle({ routeId: route }, item.cause.title, locale);
        const title = item.kind === "update" ? item.title : item.kind === "proof" ? item.stage ? c("Posted proof for stage {n}", { n: item.stage }) : c("Posted proof")
          : item.kind === "release" ? c(item.returned ? "{amount} goes back to donors" : item.underway ? "{amount} on its way" : "Withdrew {amount}", { amount: amount(item) }) : c("Started a cause");
        const confirmed = item.kind === "proof" || item.kind === "release";
        return <article key={item.id} className={styles.caItem} data-activity-kind={item.kind}>
          <span className={`${styles.caFace} ${styles.caOrg}`} aria-hidden="true"><Icon size={18} /></span>
          <div className={styles.caMain}>
            <p className={styles.labelSm}>@{handle}<span className={`${styles.paraXs} ${styles.sub}`}>{" · "}{ready ? formatCauseDate(seconds(item.at), locale) : ""}</span></p>
            <p className={`${styles.paraSm} ${styles.tabular}`}>{title}</p>
            {item.note ? <p className={`${styles.paraXs} ${styles.sub}`}>{withdrawalNoteText(item.note, locale)}</p> : null}
            <p className={`${styles.caBubble} ${styles.paraSm}`}>{item.kind === "update" ? item.body : causeTitle}</p>
            {item.kind === "update" && item.media?.length ? <div className={styles.pfPhotos}>
              {item.media.map(media => media.type === "video"
                ? <video key={media.url} src={media.url} muted playsInline controls />
                : <MediaImg key={media.url} src={media.url} alt="" loading="lazy" sizes="88px" maxWidth={256} />)}
            </div> : null}
            {/* Too narrow for both: the link takes its own line, rather than a word broken in the middle. */}
            <p className={styles.caMeta} style={{ flexWrap: "wrap" }}>
              {confirmed ? <span className={styles.caOk}><RiCheckboxCircleFill size={16} aria-hidden="true" />{item.kind === "proof" ? c("Proof on Stellar") : c("Confirmed Testnet")}</span>
                : <span className={`${styles.paraXs} ${styles.sub}`} style={{ minWidth: 0 }}>{item.kind === "update" ? c("Update · {cause}", { cause: causeTitle }) : c("Started")}</span>}
              {confirmed && item.transactionHash
                ? <a className={`${styles.link} ${styles.caMore}`} style={NO_WRAP} href={txLink(item.transactionHash)} target="_blank" rel="noreferrer">
                  {item.kind === "proof" ? c("View proof") : c("View transaction")}<RiArrowRightSLine size={16} aria-hidden="true" /></a>
                : <Link className={`${styles.link} ${styles.caMore}`} style={NO_WRAP} href={causeHref}>{c("Open cause")}<RiArrowRightSLine size={16} aria-hidden="true" /></Link>}
            </p>
          </div>
        </article>;
      })}
    </div>
  </div>;
}
