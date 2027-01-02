"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiHandHeartLine, RiHeartLine, RiInformationFill, RiWallet3Line } from "@remixicon/react";
import { loadDonateScreen } from "@/components/cause/CauseScreens";
import { useAppFrame } from "@/components/cause/CauseParts";
import YouPay from "@/components/cause/YouPay";
import { SkeletonLine } from "@/components/ui/LoadingSkeleton";
import { keptCauseCard } from "@/lib/ui/cause-card-handoff";
import { ownHandle } from "@/lib/ui/private-cache";
import { useLocalAmount } from "@/lib/ui/useLocalAmount";
import { noWait } from "@/lib/ui/no-wait";
import { useT } from "@/components/I18nProvider";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import { causeV5GiveCopy } from "@/lib/i18n/cause-v5-give";
import { amountInput } from "@/lib/ui/amount-input";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useWebLayoutShown } from "@/components/WebView";
import { WebDonatePhoto } from "@/components/web/WebDonateCause";
import TypeInRow from "@/components/wallet/TypeInRow";
import donate from "@/components/screens/PrototypeDonationScreen.module.css";
import cause from "@/components/cause/CauseSource.module.css";
import styles from "./RouteLoading.module.css";

/** The two sides Donate has on a computer in the web version (CauseV2DonationScreen), so the form lands where its cards shimmer. */
const WEB_SIDES = { "data-web-wide": "", "data-web-donate": "" };
/** Nothing in the frame takes a tap or a finger's focus, and a screen reader hears its one loading line. */
const STILL = { "aria-hidden": true, inert: true } as const;

/** Donate while the server reads the cause's verified record: the form itself, in its own styles, with a shimmer where a
 *  figure or a name is still read. So nothing moves when it lands (27 Dec 2026; before, two grey boxes stood in other places).
 *  Opened from the cause page or its popup, it names the cause and its organizer at once (owner decision 5; since K2, 19 Dec
 *  2026, Donate has no cause card). The form's code is asked for now, not once the server has answered (25 Dec 2026).
 *  `/review` is an old link the route sends on to Donate (a local preview's sample cause keeps Review).
 *  Thank you (`/success`) has no boundary: Donate's sits in the `(amount)` route group. */
export default function DonateLoading() {
  const { t: common } = useT();
  const t = useCauseCopy(), v = causeV5GiveCopy(useCauseLocale());
  const params = useParams<{ id?: string }>();
  const id = typeof params?.id === "string" ? params.id : "", v5 = id.startsWith("v5-");
  const goBack = useGoBack(id ? `/cause/${encodeURIComponent(id)}` : "/causes");
  const card = typeof params?.id === "string" ? keptCauseCard(params.id) : null;
  useEffect(() => { if (id) loadDonateScreen(id); }, [id]);
  const review = (usePathname() ?? "").endsWith("/review");
  const web = useWebLayoutShown() && !v5;
  const appFrame = useAppFrame();
  // The currency the field will be typed in, and its quick amounts, as the form has them: neither is read from the cause.
  const field = useLocalAmount(!id.startsWith("v2-"));
  // The form's own row, with how its text is drawn: that alone moves the line by a pixel on Linux.
  const { row } = amountInput("", field.local, () => {});
  const filled = !!useSearchParams()?.get("amount");
  // An organizer without a name takes no tip, nor does your own cause: their row is the shorter one.
  const tip = !id.startsWith("v2-") && (!card || card.organizer.startsWith("@") && card.organizer !== `@${ownHandle()}`);
  const info = <span className={donate.slot}><span className={donate.info}><RiInformationFill size={18} aria-hidden="true" /></span></span>;
  const figure = <strong className={`${donate.value} ${styles.textLine}`}><SkeletonLine width={40} height={14} /></strong>;
  const bar = <div {...STILL} className={`${cause.ctaBar} ${donate.payPanel}`} data-solo="" data-pay="" {...(v5 ? { "data-v5": "" } : null)}>
    <div className={donate.payTotal}>
      <span><strong>{t("You pay")}</strong><small>{t("From Salapi balance")}</small></span>
      <YouPay testId="donate-loading-pay" value={<span className={`${styles.textShape} sl-skel`}>$0.00</span>} field={field} cents={0} typing />
    </div>
    <button type="button" className={`${cause.btn} ${cause.btnPrimary}`} disabled>{t("Donate")}</button>
  </div>;
  return <div className={`${donate.screen} ${donate.donate}`} data-testid="donate-loading" data-one-page="" data-donate="" {...(v5 ? { "data-v5": "" } : null)} {...(web ? WEB_SIDES : null)}>
    {web && <WebDonatePhoto cover={card?.cover ?? null} loading />}
    <header className={donate.header}>
      <button type="button" aria-label={t("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
      <div className={donate.headerText}><h1>{review ? t("Review donation") : t("Donate")}</h1>{card ? <p>{card.title}</p> : <SkeletonLine width="60%" />}</div>
    </header>
    <div role="status" aria-busy="true" className="sr-only">{common("common.loading")}</div>
    <section {...STILL} className={donate.amountCard}>
      <label>{t("Amount · USD").replace("USD", field.code)}</label>
      <div className={donate.amountInput} {...row}><span>{field.symbol}</span>
        {filled ? <SkeletonLine width={72} height={36} /> : <div className={donate.field}><div className={donate.roll} data-empty="" style={{ position: "static" }}>0</div></div>}</div>
      <p />
      <TypeInRow typed={field} units={null} disabled onFlip={() => {}} />
      <div className={donate.presets} data-local={field.local ? "" : undefined}>{(field.presets(null)?.map(({ label }) => label) ?? ["$2", "$5", "$10", "$20"])
        .map(label => <button type="button" key={label} disabled>{label}</button>)}</div>
      <p className={donate.balanceLine}><RiWallet3Line size={16} aria-hidden="true" /><span>{t("Salapi balance")}</span><SkeletonLine width={45} height={14} /></p>
    </section>
    <section {...STILL} className={donate.breakdown}>
      <div className={donate.row} data-tall={tip ? "" : undefined}>
        <span className={`${donate.person} sl-skel`} />
        <span className={donate.rowMain}><span className={donate.rowName}>{card ? <strong>{card.organizer}</strong> : <strong className={styles.textLine}><SkeletonLine width={104} height={14} /></strong>}</span>
          {/* Whether they take a fee is not known yet; its line wraps as the form's does. */}
          <small><span className={`${styles.textShape} sl-skel`}>{t("Organizer fee")}</span></small>
          {tip && <span className={donate.tipLine}><button type="button" className={donate.tipPill} disabled><RiHeartLine size={16} aria-hidden="true" />{t("Add an extra tip")}</button></span>}
        </span>
        {figure}{info}
      </div>
      <div className={donate.row}>
        <span className={`${donate.rowIcon} ${donate.platformIcon}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
          <img src="/salapi-mark-prototype.svg" onLoad={noWait} width={28} height={28} alt="" /></span>
        <span className={donate.rowMain}><strong>Salapi</strong><small>{t("Platform fee")}</small></span>
        {figure}{info}
      </div>
    </section>
    <section {...STILL} className={`${donate.breakdown} ${donate.causeReceives}`}><div className={donate.row}>
      <span className={`${donate.rowIcon} ${donate.receiveIcon}`}><RiHandHeartLine size={22} aria-hidden="true" /></span>
      <span className={donate.rowMain}><strong>{v5 ? v("Cause receives") : t("Cause receives")}</strong><small>{v5 ? v("Fees come off at withdrawal.") : t("Arrives instantly.")}</small></span>
      {figure}{info}
    </div></section>
    <div {...STILL} className={donate.showName}>
      <input type="checkbox" disabled />
      <span><label><strong>{t("Donate anonymously")}</strong></label><small>{t("Hide my name and photo.")}</small></span>
    </div>
    {web ? <div className={donate.webDock}>{bar}</div> : appFrame && createPortal(bar, appFrame)}
  </div>;
}
