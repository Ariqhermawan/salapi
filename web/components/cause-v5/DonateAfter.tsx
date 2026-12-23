"use client";

// After Donate on a Cause v5: Thank you once Stellar confirmed the gift, or what is known of it until then. The card, its
// poster and the layout are the live Donate's (components/screens/CauseV2DonationScreen.tsx). A gift whose outcome is not
// known is only ever checked: nothing here sends it again.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { RiCheckboxCircleFill, RiCloseCircleFill, RiHeart3Fill, RiLoader4Line, RiLockLine, RiShareLine, RiTimeLine } from "@remixicon/react";
import AccountAvatar from "@/components/AccountAvatar";
import { CauseDonorCommentButton } from "@/components/cause/CauseDonorComments";
import CausePosterSheet from "@/components/cause/CausePosterSheet";
import { useAppFrame } from "@/components/cause/CauseParts";
import ThanksBadge from "@/components/cause/ThanksBadge";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import MediaImg from "@/components/ui/MediaImg";
import source from "@/components/cause/CauseSource.module.css";
import styles from "@/components/screens/PrototypeDonationScreen.module.css";
import { drawGiftPoster, loadPosterImage, POSTER_MARK } from "@/lib/cause-gift-poster";
import type { CauseV5Gift, CauseV5GiftReceipt } from "@/lib/cause-v5-view";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { useOwnAccountPhoto } from "@/lib/ui/useOwnAccountPhoto";
import { formatUsdcList } from "@/lib/usdc-money";

/** `lost`: the answer never came and nothing says what the gift did. `error`: the last status check could not be read. */
export type AfterDonate = (CauseV5Gift & { error?: string }) | { state: "lost" };

/** "$5" or "$12.50", as the live gift card writes it. */
export const shortUsd = (units: string) => formatUsdcList(units).replace(/\.00$/, "");
function withChip(text: string, amount: string) {
  const at = text.indexOf(amount);
  return at < 0 ? text : <>{text.slice(0, at)}<span className={styles.giftChip}>{amount}</span>{text.slice(at + amount.length)}</>;
}

/** Salapi's mark for the poster's second column. The poster stretches that picture to 3:2, so the square mark goes in the
 *  middle of a clear 3:2 one. ponytail: pass POSTER_MARK itself once lib/cause-gift-poster.ts keeps a picture's own shape. */
async function salapiPosterArt(): Promise<string | null> {
  const mark = await loadPosterImage(POSTER_MARK);
  if (!mark) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 168; canvas.height = 112;
  canvas.getContext("2d")?.drawImage(mark, 28, 0, 112, 112);
  return canvas.toDataURL();
}

/** Under this height the donor's photo, on the cover's edge, would cover Salapi's name in its corner: the name moves right. */
const SHORT_PHOTO = 60;
/** Thank you never scrolls: the cover photo gives back the room a tip line or a longer language takes, down to 40 px. */
function useThanksFit(ref: RefObject<HTMLElement | null>, shown: boolean) {
  useEffect(() => {
    const section = ref.current, photo = section?.querySelector<HTMLElement>("figure > div"), room = section?.querySelector<HTMLElement>("[data-give]");
    const main = section?.closest<HTMLElement>(".sl-main"), route = section?.closest<HTMLElement>(".sl-route");
    if (!shown || !section || !photo || !room || !main || !route) return;
    let frame = 0;
    const px = (element: Element, side: "height" | "paddingBottom") => parseFloat(getComputedStyle(element)[side]) || 0;
    const fit = () => {
      frame = 0;
      photo.style.removeProperty("height");
      const over = px(route, "height") + px(main, "paddingBottom") - px(room, "height") + 8 - main.clientHeight;
      if (over > 0) photo.style.height = `${Math.max(40, photo.offsetHeight - Math.ceil(over))}px`;
      photo.toggleAttribute("data-short", photo.offsetHeight < SHORT_PHOTO);
    };
    const observer = new ResizeObserver(() => { frame ||= requestAnimationFrame(fit); });
    for (const part of [main, ...section.children]) observer.observe(part);
    fit();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); photo.style.removeProperty("height"); };
  }, [ref, shown]);
}

type Props = {
  after: AfterDonate; title: string; photoUrl: string | null; causePath: string;
  organizer: { name: string; handle: string | null; photoUrl: string | null };
  /** The donor's @username, and whether this gift shows it (null: not known on this page, so the card names nobody). */
  handle: string | null; named: boolean | null;
  busy: boolean; onCheck: () => void; onAgain: () => void; onDone: () => void; onActivity: () => void; onToast: (message: string) => void;
};

export default function DonateAfter(props: Props) {
  const { after, busy } = props;
  const t = useCauseCopy();
  const v = causeV5GiveCopy(useCauseLocale());
  const frame = useAppFrame();
  const [sharing, setSharing] = useState(false);
  const checking = after.state === "checking", failed = after.state === "failed";
  const hash = after.state === "confirmed" ? after.receipt.hash : after.state === "lost" ? null : after.hash;
  const primary = `${source.btn} ${source.btnPrimary}`;
  return <>
    {after.state === "confirmed" ? <Thanks {...props} receipt={after.receipt} sharing={sharing} onShared={() => setSharing(false)} />
      : <section className={styles.success} data-testid="cause-v5-donation-status" data-state={after.state}>
        <div className={styles.checkCircle} data-tone={failed ? "failed" : "pending"} aria-hidden="true">
          {failed ? <RiCloseCircleFill size={32} /> : <RiTimeLine size={32} />}</div>
        <h2>{after.state === "lost" ? v("We lost the connection") : failed ? t("Donation not confirmed") : t("Donation is confirming")}</h2>
        <p>{after.state === "lost" ? v("Your donation may have gone through. Check Activity before you donate again.")
          : failed ? t("The transaction failed on Stellar. No donation was confirmed.") : t("The transaction may still be settling. Do not submit another donation.")}</p>
        {"error" in after && after.error && <p role="status">{after.error}</p>}
        {hash && <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${hash}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar Testnet")}</a>}
      </section>}
    {frame && createPortal(<div className={source.ctaBar} data-solo="">
      {after.state === "confirmed" ? <>
        <button type="button" className={`${source.btn} ${source.btnSecondary}`} onClick={() => setSharing(true)}><RiShareLine size={18} aria-hidden="true" /> {t("Share")}</button>
        <button type="button" className={primary} data-testid="cause-v5-donation-done" onClick={props.onDone}>{t("Done")}</button>
      </> : checking ? <button type="button" className={primary} disabled={busy} aria-busy={busy || undefined} onClick={props.onCheck}>
        {busy ? t("Checking…") : t("Check status")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>
        : failed ? <button type="button" className={primary} onClick={props.onAgain}>{t("Try again")}</button>
          : <button type="button" className={primary} onClick={props.onActivity}>{v("Open Activity")}</button>}
    </div>, frame)}
  </>;
}

function Thanks({ receipt, title, photoUrl: cover, causePath, organizer, handle, named, onToast, sharing, onShared }: Props & {
  receipt: CauseV5GiftReceipt; sharing: boolean; onShared: () => void;
}) {
  const t = useCauseCopy();
  const locale = useCauseLocale();
  const v = useMemo(() => causeV5GiveCopy(locale), [locale]);
  const ownPhoto = useOwnAccountPhoto(true);
  const section = useRef<HTMLElement>(null);
  useThanksFit(section, true);
  const given = `${shortUsd(receipt.amountUnits)}`;
  const tip = receipt.tipUnits === "0" ? null : shortUsd(receipt.tipUnits);
  // K15 (Ariq, 20 Dec 2026): a gift given anonymously reads "Anonymous" here and on the poster, as everyone else sees it.
  // When this page cannot know (a reload in another tab) neither names the donor.
  const anonymous = named === false;
  const donor = !handle || named === null ? null : anonymous ? t("Anonymous") : `@${handle}`;
  const giftLine = donor ? t("gave {amount}", { amount: given }) : t("I gave {amount}", { amount: given });
  const thankYou = t("Thank you, @{name}", { name: "\u0000" }).split("@\u0000");
  const organizerName = organizer.name, organizerPhoto = organizer.photoUrl;
  const draw = useCallback(async () => drawGiftPoster({ cover, title, amount: given, amountLine: giftLine, destinationLine: t("to {title}", { title }),
    donor: !donor ? null : anonymous ? { name: donor, anonymous: true } : { name: donor, photoUrl: ownPhoto },
    organizer: { label: t("Organized by"), name: organizerName, photoUrl: organizerPhoto },
    // The poster always draws a second column (lib/cause-gift-poster.ts); the card on screen has the organizer alone.
    vault: { label: "Salapi", line: v("Gets 2% at withdrawal"), art: await salapiPosterArt() },
  }), [cover, title, given, giftLine, donor, anonymous, ownPhoto, organizerName, organizerPhoto, t, v]);
  return <section ref={section} className={styles.success} data-testid="cause-v5-donation-status" data-state="confirmed" data-tip={tip ? "" : undefined}>
    <ThanksBadge />
    <h2>{handle ? <>{thankYou[0]}<span className={styles.thanksName}>@{handle}</span>{thankYou[1]}</> : t("Thank you")}</h2>
    <p>{t("Your gift is on its way. Share it and bring one more person along.")}</p>
    {donor && anonymous && <p className={styles.anonBadge}><RiLockLine size={14} aria-hidden="true" />{t("Given anonymously · others see Anonymous")}</p>}
    <figure className={styles.gift}>
      <div className={styles.giftPhoto} data-bare={cover ? undefined : ""} aria-hidden="true">
        {cover && <MediaImg src={cover} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} />}
        {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
        <span className={styles.giftBrand}><img src="/salapi-mark-prototype.svg" alt="" width={24} height={24} />Salapi</span>
        {donor && <span className={styles.giftAvatar}>{anonymous ? <span className={styles.giftHeart}><RiHeart3Fill size={16} /></span>
          : <AccountAvatar name={handle ?? ""} photoUrl={ownPhoto} size={40} alt="" />}</span>}
      </div>
      <figcaption className={styles.giftBody}>
        {donor && <p className={styles.giftName}>{donor}</p>}
        <p className={styles.giftAmount}>{withChip(giftLine, given)}</p>
        <p className={styles.giftTitle}>{t("to {title}", { title })}</p>
        <div className={styles.giftFoot}>
          <div style={{ gridColumn: "1 / -1" }}><small>{t("Organized by")}</small><span><AccountAvatar name={organizer.name.replace(/^@/, "")} photoUrl={organizer.photoUrl} size={28} alt="" /><b>{organizer.name}</b></span></div>
        </div>
      </figcaption>
    </figure>
    <CauseDonorCommentButton routeId={receipt.routeId} transactionHash={receipt.hash} check preview card className={styles.successComment}
      who={{ handle, photoUrl: ownPhoto, anonymous: named === null ? undefined : anonymous }} />
    <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${receipt.hash}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar")}</a>
    {tip && <div className={styles.tipStatus} data-testid="cause-v5-tip-status">
      <span className={styles.tipIcon} data-tone="done" aria-hidden="true"><RiCheckboxCircleFill size={20} /></span>
      <span className={styles.tipText}><strong>{v("Your {amount} tip went with it", { amount: tip })}</strong>
        {organizer.handle && <small>{v("@{name} gets it after posting photos of what the money bought.", { name: organizer.handle })}</small>}</span>
    </div>}
    <div className={styles.successDoodle} aria-hidden="true" data-give="">
      {/* eslint-disable-next-line @next/next/no-img-element -- light art */}
      <img className={styles.lightArt} src="/prototype-causes/doodle-share.png" alt="" width={720} height={405} loading="lazy" />
      {/* eslint-disable-next-line @next/next/no-img-element -- dark art */}
      <img className={styles.darkArt} src="/prototype-causes/doodle-share-dark.png" alt="" width={720} height={405} loading="lazy" />
    </div>
    <CausePosterSheet open={sharing} onClose={onShared} draw={draw} fileName={`salapi-${receipt.routeId}.png`}
      text={typeof window === "undefined" ? causePath : `${window.location.origin}${causePath}`} onToast={onToast} />
  </section>;
}
