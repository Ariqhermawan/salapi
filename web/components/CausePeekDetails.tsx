"use client";

import { memo, useEffect, useState, type MouseEvent } from "react";
import { CauseCommentsPreview } from "@/components/cause/CauseDonorComments";
import { CauseFeeRow, causeFactsStyles } from "@/components/cause/CauseFacts";
import { useT } from "@/components/I18nProvider";
import { QuickRecent, useQuickGifts } from "@/components/web/WebQuickStory";
import type { HomeCause } from "@/lib/home-campaigns";
import { webCausesCopy } from "@/lib/i18n/web-causes";
import { useLiveGiftAt } from "@/lib/ui/useLiveGiftAt";
import { localizeQuickStory, readQuickStory, storyParagraphs, type QuickStoryRead } from "@/lib/web-quick-story";
import styles from "./CausePeek.module.css";

type Drawn = ReturnType<typeof useQuickGifts> & { cause: HomeCause; read: QuickStoryRead | null | undefined; closing: boolean;
  onOpenPage: (event: MouseEvent<HTMLAnchorElement>) => void };

/** What a scroll in the popup reads on (Ariq, 27 Dec 2026: "tidak bisa scroll untuk melihat detailnya"): the cause's story,
 *  whom it goes to and the organizer's fee, then the newest gifts with what their donors wrote. The same reads and rows as the
 *  web version's popup (components/web/WebQuickStory), a download of its own, for a cause that came into view only. */
export default function CausePeekDetails({ cause, inView, closing, onOpenPage }: { cause: HomeCause; inView: boolean; closing: boolean; onOpenPage: Drawn["onOpenPage"] }) {
  const [read, setRead] = useState<QuickStoryRead | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    readQuickStory(cause.id).catch(() => null).then(story => { if (live) setRead(story); });
    return () => { live = false; };
  }, [cause.id]);
  // One channel per cause: two of one name cannot be followed at once, and a swipe leaves one as it joins the next.
  const gifts = useQuickGifts(cause.id, useLiveGiftAt(inView ? `cause-peek-${cause.id}` : ""));
  return <Details cause={cause} read={read} {...gifts} closing={closing} onOpenPage={onOpenPage} />;
}

/** What answers later stands under what was there, so nothing that is being read moves; and nothing changes on a popup that is going away. */
const Details = memo(function Details({ cause, read, recent, comments, onOpenPage }: Drawn) {
  const { locale } = useT();
  if (read === undefined) return <div className={styles.details} aria-busy="true" aria-hidden="true" data-testid="cause-peek-details">
    <span className={`${styles.bone} sl-skel`} data-head="" />{[0, 1, 2, 3, 4].map(line => <span key={line} className={`${styles.bone} sl-skel`} />)}</div>;
  // The cause page's own story in this language, never the chain text under it (lib/web-quick-story.ts).
  const story = read && localizeQuickStory(cause.id, read, locale), goesTo = story?.beneficiary ?? null, feeBps = read?.organizerFeeBps ?? null;
  return <div className={styles.details} data-testid="cause-peek-details" data-phone-feed="">
    {story && <div className={styles.story}>
      <h4>{webCausesCopy(locale, "Story")}</h4>
      {storyParagraphs(story.story).map((part, index) => <p key={index}>{part.label ? <><strong>{part.label}:</strong> </> : null}{part.text}</p>)}
    </div>}
    {goesTo && <div className={styles.story}>
      <h4>{webCausesCopy(locale, "Goes to")}</h4>
      <p><strong>{goesTo.name}</strong></p>{goesTo.about ? <p>{goesTo.about}</p> : null}
    </div>}
    {feeBps !== null && <CauseFeeRow bps={feeBps} info={false} className={causeFactsStyles.feeAlone} />}
    {recent && <>
      {recent !== "failed" && <QuickRecent causeId={cause.id} feed={recent} />}
      <CauseCommentsPreview routeId={cause.id} rows={comments.rows.slice(0, 3)} onOpen={onOpenPage} />
    </>}
  </div>;
}, (_, next) => next.closing);
