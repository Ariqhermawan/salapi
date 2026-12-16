"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { RiCloseLine, RiStarLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import OrganizerRating from "@/components/ui/OrganizerRating";
import { homeCauseHref, homeCauseProgress, type HomeCause } from "@/lib/home-campaigns";
import { causeV2DonatePath } from "@/lib/cause-v2-route";
import { homeCopy } from "@/lib/i18n/revamp-home";
import { localizeHomeCause } from "@/lib/i18n/cause-seed-content";
import { webCopy } from "@/lib/i18n/web-version";
import { forwardFrameEscape, frameSending, quickDonateStep, type QuickDonateStep } from "@/lib/web-view";
import { hasAuthCookie } from "@/lib/supabase/client";
import { refreshMoneyReads } from "@/lib/ui/private-cache";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { usePublicOrganizerRatings } from "@/lib/ui/usePublicOrganizerRatings";
import { causeStoryPhotos, useWebStory, WebStoryPhotos } from "./WebStory";
import styles from "./WebHome.module.css";

const STEPS: [QuickDonateStep, "Amount" | "Review" | "Done"][] = [["amount", "Amount"], ["review", "Review"], ["success", "Done"]];
/** How often the popup reads where its donation frame is (same origin): Amount, Review, Thank you, or out of the flow. */
const FOLLOW_MS = 250;
/**
 * Quick donate on the web version's Home (owner, 16 Dec 2026: a cause opens in a popup, never the cause's page). The
 * cause and its organizer on the left; on the right the app's own donation flow, Amount → Review → Thank you, in a
 * frame of the same origin, so every gift goes through exactly the Prepare → Confirm → Reconcile path the phone uses.
 * The popup only follows where that flow is: its steps light, Back or Done closes it, and Sign in opens in the page.
 * A guest (no auth cookie) gets no frame: the cause stays readable and Sign in to donate opens sign-in in the page, with
 * this donation as where to come back to. The donate route would send them there anyway, only after a flash.
 */
export default function WebQuickDonate({ cause: given, onClose }: { cause: HomeCause; onClose: () => void }) {
  const { locale, t } = useT();
  // The title, photo and place the donate page in the frame shows (owner's QA, 16 Dec 2026: the Forest fires cause,
  // read raw from the catalog, showed its chain title "…Guiuan" and Guiuan's photo while the frame gave to West
  // Kalimantan). WebCauseLinks passes catalog rows as read; Home's rows are already localized, and twice is harmless.
  const cause = localizeHomeCause(given, locale);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const donatePath = causeV2DonatePath(cause.id);
  const [step, setStep] = useState<QuickDonateStep>("amount");
  const [loaded, setLoaded] = useState(false);
  // Mounted on a click only, so the cookie is read in the browser (lib/supabase/client.ts hasAuthCookie).
  const [guest] = useState(() => !hasAuthCookie());
  const wallet = cause.organizer?.wallet;
  const photos = usePublicAccountPhotos([wallet]);
  const ratings = usePublicOrganizerRatings([wallet], wallet);
  const rating = wallet ? ratings.get(wallet) ?? null : null;
  const progress = homeCauseProgress(cause);
  // The cause's photos play as a story (owner, 16 Dec 2026: the popup showed bars but nothing moved and no swipe; 15:10
  // WIB, a fade read as nothing moving): WebStory.tsx, the same as Home's hero, looping here; the arrow keys step it.
  const slides = causeStoryPhotos(cause);
  const story = useWebStory(slides.length);
  const onStoryKey = (event: KeyboardEvent<HTMLElement>) => {
    if (slides.length < 2 || event.target !== event.currentTarget) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); story.step(event.key === "ArrowLeft" ? -1 : 1); }
  };
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  // While a gift is on its way (Confirm pressed, lib/web-view.ts frameSending) nothing closes the popup: closing then
  // would drop the frame in the middle of it. Review itself has sent nothing, so X, Esc and a click outside close it.
  const [sending, setSending] = useState(false);
  const locked = () => frameSending(frame.current);
  // Set when the donation itself left the popup (Done, Back, Sign in, Add money): then the close always goes through.
  const leaving = useRef(false);
  // Set once the frame reaches Thank you. The page behind reads its figures again then and on close (owner's QA, 16 Dec
  // 2026: the cause page kept 92.12 USDC and 7 donors until a reload): the cause page's raised, donors and activity come
  // from its server render, the balance from this page's money reads. Home, Causes and the Vault follow the gift over
  // Realtime too. The close reads again for an activity row that lands a moment after the raised figure.
  const gave = useRef(false);

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  // Every close goes through the dialog's own close (focus returns to the cause that opened it), then up to Home.
  const shut = () => dialog.current?.close();
  // X, Esc and a click outside: closed unless a gift is on its way.
  const shutIfIdle = () => { if (!locked()) shut(); };
  const onClosed = () => {
    // Chrome may close a modal on a second Esc without a cancel event: while a gift is on its way it opens again at once.
    if (locked() && !leaving.current) { dialog.current?.showModal(); return; }
    if (gave.current) { refreshMoneyReads(); router.refresh(); }
    closeRef.current();
  };

  // Where the donation frame is (same origin). Back on Amount and Done go to the cause page: the popup closes on Home.
  // Any other page the flow opens (Sign in for a guest, Add money, Enable USDC) opens in the window itself, Sign in
  // with this donation as where to come back to. Home's figures follow a confirmed gift live (landing stats Realtime).
  useEffect(() => {
    if (guest) return;
    const timer = window.setInterval(() => {
      let at: Location | undefined;
      try { at = frame.current?.contentWindow?.location; } catch { return; }
      const path = at?.pathname ?? "";
      if (!path || path === "blank") return;
      const now = quickDonateStep(path, donatePath);
      if (now) {
        setStep(now);
        setSending(frameSending(frame.current));
        if (now === "success" && !gave.current) { gave.current = true; refreshMoneyReads(); router.refresh(); }
        return;
      }
      window.clearInterval(timer);
      leaving.current = true;
      shut();
      if (path.startsWith("/signin")) router.push(`/signin?next=${encodeURIComponent(donatePath)}`);
      else if (path !== homeCauseHref(cause.id)) router.push(`${path}${at?.search ?? ""}`);
    }, FOLLOW_MS);
    return () => window.clearInterval(timer);
  }, [cause.id, donatePath, guest, router]);
  const signIn = () => { leaving.current = true; shut(); router.push(`/signin?next=${encodeURIComponent(donatePath)}`); };
  // Read full story closes the popup first, then opens the page (owner, 16 Dec 2026: the popup stayed on top for a
  // moment while the cause page loaded).
  const readStory = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || locked()) return;
    event.preventDefault();
    leaving.current = true;
    shut();
    router.push(homeCauseHref(cause.id));
  };

  const handle = cause.organizer?.handle ?? null;
  const name = handle ? `@${handle}` : wallet ? `${wallet.slice(0, 6)}…${wallet.slice(-4)}` : null;
  const at = STEPS.findIndex(([id]) => id === step);

  return <dialog ref={dialog} className={styles.quick} aria-label={webCopy(locale, "Quick donate: {name}", { name: cause.title })}
    onCancel={event => { if (locked()) event.preventDefault(); }} onClose={onClosed}
    onClick={event => { if (event.target === dialog.current && !locked()) shut(); }} data-testid="web-quick-donate">
    <div className={styles.quickBox}>
      <section className={`${styles.quickCause} ${story.frameClass}`} data-story={slides.length > 1 || undefined} tabIndex={slides.length > 1 ? 0 : undefined}
        aria-label={slides.length > 1 ? t("Photo {n} of {total}", { n: story.at + 1, total: slides.length }) : undefined}
        {...story.frame} onKeyDown={onStoryKey}>
        <WebStoryPhotos story={story} photos={slides} sizes="560px" minWidth={640} />
        <span className={styles.quickShade} aria-hidden="true" />
        <div className={styles.quickChips}><span>{homeCopy(locale, cause.category)}</span></div>
        <div className={styles.quickCopy}>
          <h2>{cause.title}</h2>
          {cause.organizer?.place ? <p>{cause.organizer.place}</p> : null}
          <span className={styles.quickFund}><span className={styles.bar} aria-hidden="true"><i style={{ width: `${Math.min(100, progress)}%` }} /></span>
            <b>{webCopy(locale, "{n}% of goal", { n: progress })}</b></span>
          <Link href={homeCauseHref(cause.id)} className={styles.ghost} onClick={readStory}>{webCopy(locale, "Read full story")}</Link>
        </div>
      </section>
      <section className={styles.quickFlow}>
        <div className={styles.quickHead}>
          <ol className={styles.steps} aria-label={webCopy(locale, "Steps")}>
            {STEPS.map(([id, label], index) => <li key={id} aria-current={id === step ? "step" : undefined} data-done={index < at || undefined}>
              <span aria-hidden="true">{index + 1}</span>{webCopy(locale, label)}
            </li>)}
          </ol>
          <button type="button" className={styles.close} aria-label={homeCopy(locale, "Close")} onClick={shutIfIdle} disabled={sending}>
            <RiCloseLine size={20} aria-hidden="true" />
          </button>
        </div>
        {name && step !== "success" ? (() => {
          const body = <>
            <AccountAvatar name={handle?.replaceAll("_", " ") ?? wallet ?? ""} photoUrl={wallet ? photos.get(wallet) ?? null : null} size={40} alt="" />
            <span className={styles.orgCopy}>
              <small>{webCopy(locale, "Organizer")}</small>
              <strong>{name}</strong>
              {rating?.figure ? <OrganizerRating figure={rating.figure} count={rating.count} />
                : <em><RiStarLine size={14} aria-hidden="true" />{webCopy(locale, "No ratings yet")}</em>}
            </span>
          </>;
          return handle ? <Link href={`/organizer/${handle}`} className={styles.org} data-testid="web-quick-organizer">
            {body}<span className={styles.orgLink}>{webCopy(locale, "View profile")}</span>
          </Link> : <div className={styles.org}>{body}</div>;
        })() : null}
        {guest ? <div className={styles.guest} data-testid="web-quick-guest">
          <h3>{webCopy(locale, "Sign in to donate")}</h3>
          <p>{webCopy(locale, "Your wallet is created when you sign in, with no seed phrase to write down. Then choose your amount.")}</p>
          <button type="button" className={styles.primary} onClick={signIn}>{webCopy(locale, "Sign in to donate")}</button>
        </div> : <div className={styles.frameBox} data-loaded={loaded || undefined}>
          {!loaded && <p className={styles.frameLoading} role="status">{webCopy(locale, "Loading donation…")}</p>}
          <iframe ref={frame} src={donatePath} className={`${styles.frame} sl-quick-frame`} title={webCopy(locale, "Donate to {name}", { name: cause.title })}
            onLoad={() => { setLoaded(true); forwardFrameEscape(frame.current, shutIfIdle); }} />
        </div>}
      </section>
    </div>
  </dialog>;
}
