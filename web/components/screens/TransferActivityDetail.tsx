"use client";

import {
  RiArrowDownLine, RiArrowLeftSLine, RiArrowRightSLine, RiBearSmileLine, RiBrushLine, RiCheckLine, RiDropLine,
  RiExternalLinkLine, RiFileCopyLine, RiFloodLine, RiGraduationCapLine, RiGroupLine, RiHandHeartLine, RiHeartPulseLine,
  RiHome4Line, RiInformationFill, RiLeafLine, RiParentLine, RiQuestionLine, RiRestaurantLine, RiShareLine, RiUser3Line, RiWalletLine,
} from "@remixicon/react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import AccountAvatar from "@/components/AccountAvatar";
import PersonLink from "@/components/ui/PersonLink";
import { useT } from "@/components/I18nProvider";
import { useWebLayoutShown } from "@/components/WebView";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import DonorFeeInfo, { type DonorFeeInfoKey } from "@/components/cause/DonorFeeInfo";
import { VaultGiftShareSheet } from "@/components/ui/VaultGift";
import TransferShareSheet from "@/components/wallet/TransferShareSheet";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useReceiptPhotos } from "@/lib/ui/useOwnAccountPhoto";
import { activityCopy, activityDayLabel } from "@/lib/i18n/wallet-activity";
import { causeDonationShares } from "@/lib/cause-v2-view";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { receiptCopy, valueDate } from "@/lib/i18n/activity-receipts";
import { moneyCopy } from "@/lib/i18n/revamp-money";
import { anonymousTip, purposeName, receiptKind, receiptTitle } from "@/lib/activity-receipt";
import { drawDonationGiftPoster } from "@/lib/donation-gift-poster";
import { transferShareAmount } from "@/lib/transfer-share";
import { donationRowCover, vaultCircleCover } from "@/lib/vault-campaign-cover";
import MediaImg from "@/components/ui/MediaImg";
import {
  activityAmountText, activityContextHref, activityDollarShare, activityUsdcEquivalent, activityValueAtTime, approximateFigure, approximateSignedFigure, causeDonationSplit,
  type GiftTip, type WalletActivityIdentity, type WalletActivityItem,
} from "@/lib/wallet-activity";
import ReceiptMissing from "./ReceiptMissing";
import ReceiptPosterSheet from "./ReceiptPosterSheet";
import { useToast } from "./AccountKit";
import styles from "./TransferActivityDetail.module.css";
import review from "./PrototypeDonationScreen.module.css";

function shortened(value: string) {
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

function initials(handle: string) {
  const words = handle.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

const CATEGORY_ICON = {
  Community: RiGroupLine, Medical: RiHeartPulseLine, "Disaster relief": RiFloodLine, Education: RiGraduationCapLine,
  Family: RiParentLine, "Care & meals": RiRestaurantLine, "Animal care": RiBearSmileLine, "Volunteer action": RiHandHeartLine,
  "Creator support": RiBrushLine, Housing: RiHome4Line, Environment: RiLeafLine, "Clean water": RiDropLine,
} as const;

function CategoryMark({ category }: { category?: string }) {
  const Icon = category && Object.hasOwn(CATEGORY_ICON, category) ? CATEGORY_ICON[category as keyof typeof CATEGORY_ICON] : RiHandHeartLine;
  return <Icon size={20} aria-hidden />;
}

export function CopyRow({ label, value, copyLabel, copiedLabel, failedLabel, below, whole = false }: { label: string; value: string; copyLabel: string; copiedLabel: string; failedLabel: string; below?: ReactNode;
  /** Never shortened: a memo is compared digit by digit with the exchange's. */ whole?: boolean }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 1600);
    return () => window.clearTimeout(id);
  }, [status]);
  return <div className={styles.row}>
    <span className={styles.label}>{label}{below}</span>
    <button type="button" className={styles.copy} aria-label={copyLabel} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setStatus("copied"); }
      catch { setStatus("failed"); }
    }}>
      <span style={whole ? { overflowWrap: "anywhere" } : undefined}>{whole ? value : shortened(value)}</span>{status === "copied" ? <RiCheckLine size={16} aria-hidden /> : <RiFileCopyLine size={16} aria-hidden />}
    </button>
    <span className="sr-only" aria-live="polite">{status === "copied" ? copiedLabel : status === "failed" ? failedLabel : ""}</span>
  </div>;
}

type End = { name: string; pic?: ReactNode; you?: boolean; /** Opens this person's profile. */ handle?: string | null };

/** When each receipt was first drawn from its Activity row (app/activity/[id]/loading.tsx), until the server's own
 *  draw of it takes over: that one carries the check's motion on from there instead of playing it again. */
const drawnFromRow = new Map<string, number>();

/** The room the pinned bar keeps under a receipt: .screen's padding-bottom in TransferActivityDetail.module.css. */
const DOCK_ROOM = 88;

// Detail mode of the v4.2 ReceiptView (src/components/ReceiptView.tsx), reading the authenticated
// Stellar movement in place of the prototype store. Every confirmed movement opens here: a transfer,
// a gift to a cause, a Vault contribution, a room deposit or refund, a payout and a withdrawal.
export default function TransferActivityDetail({ receipt, address, identities, unavailable, fromRow = false, timeZone, tip = null, onDone }: {
  receipt: WalletActivityItem | null;
  address: string | null;
  identities: WalletActivityIdentity[];
  unavailable: boolean;
  /** Drawn from the row Activity already holds, while the server reads the same movement. */
  fromRow?: boolean;
  /** The viewer's zone from the server (lib/time-zone.ts), so the day and time drawn there are the phone's. */
  timeZone?: string;
  /** The tip given with this gift, when it was a transaction of its own (lib/wallet-activity giftTip). */
  tip?: GiftTip | null;
  /** The web version's Activity (owner, 16 Dec 2026): the receipt sits in a panel beside the list. Done closes the
   *  panel, the list stays where it is, and the pinned bar is the panel's own. */
  onDone?: () => void;
}) {
  const { locale } = useT();
  const { prices } = useMarketPrices();
  const m = moneyCopy(locale);
  const t = receiptCopy(locale);
  const leave = useGoBack("/activity");
  const goBack = onDone ?? leave;
  // The web version's own page of a receipt (a link, a notice whose movement Activity no longer lists) is that same panel
  // as a card in the middle of the window, under the menu.
  const page = useWebLayoutShown() && !onDone;
  const panel = Boolean(onDone) || page;
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const drawnKey = receipt ? `${receipt.hash}.${receipt.id}` : "";
  // How long ago the row's draw of this receipt began (ms), or null: then the check plays from its start.
  const [playedMs] = useState(() => {
    const at = fromRow ? undefined : drawnFromRow.get(drawnKey);
    return at === undefined ? null : Math.round(performance.now() - at);
  });
  useEffect(() => {
    if (!drawnKey) return;
    if (fromRow) drawnFromRow.set(drawnKey, performance.now()); else drawnFromRow.delete(drawnKey);
  }, [drawnKey, fromRow]);
  const [scrolled, setScrolled] = useState(false);
  const [sharing, setSharing] = useState<"poster" | "vault" | "transfer" | null>(null);
  const [info, setInfo] = useState<DonorFeeInfoKey | null>(null);
  const [toast, showToast] = useToast();
  // The person's own photo and the other side's, with the fallbacks a receipt needs (lib/ui/useOwnAccountPhoto.ts).
  const pictures = useReceiptPhotos(identities, address, receipt?.counterparty ?? null, !!receipt);
  useEffect(() => {
    const scroller = document.getElementById("app-content");
    const track = () => setScrolled((scroller?.scrollTop ?? 0) > 2);
    const frame = window.requestAnimationFrame(track);
    scroller?.addEventListener("scroll", track, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", track);
    };
  }, []);

  // Owner (10 Dec 2026): a receipt never scrolls. The stylesheet tightens it on shorter screens; on a screen shorter
  // still (a phone browser's toolbars), the receipt is drawn a little smaller (--fit, never under 80%) until it fits.
  // The 88 px under it (the pinned bar's room, .screen in the stylesheet) keeps its full size.
  const screenRef = useRef<HTMLDivElement>(null);
  const shown = Boolean(receipt) && !panel;
  // The pinned bar is in the first paint (a draw that replaces the row's must not lose it for a frame).
  useLayoutEffect(() => { setLayer(document.getElementById("phone-layer")); }, []);
  useLayoutEffect(() => {
    const scroller = document.getElementById("app-content");
    const screen = screenRef.current;
    if (!shown || !scroller || !screen) return;
    const fit = () => {
      screen.style.removeProperty("--fit");
      const over = scroller.scrollHeight - scroller.clientHeight;
      const content = screen.offsetHeight - DOCK_ROOM;
      if (over > 0 && content > 0) screen.style.setProperty("--fit", String(Math.max(0.8, Math.floor((content - over - 1) / content * 1000) / 1000)));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, [shown]);

  // A link to a receipt this wallet does not have says so, and a read that failed says that instead.
  if (!receipt) return <ReceiptMissing unavailable={unavailable} />;

  const kind = receiptKind(receipt);
  const context = receipt.context;
  const incoming = receipt.direction === "received";
  const self = identities.find(identity => identity.address === address);
  // A tip from someone who chose Anonymous: no name, photo, wallet or "Send to" for the tipper (organizer_tips).
  const hiddenTipper = anonymousTip(receipt);
  const other = hiddenTipper ? undefined : identities.find(identity => identity.address === receipt.counterparty);
  const purpose = purposeName(receipt, locale);
  const peer = purpose ?? (hiddenTipper ? t("anonymousTipper") : other?.handle ? `@${other.handle}` : receipt.counterparty ? shortened(receipt.counterparty) : activityCopy(locale)("wallet"));
  const me = self?.handle ? `@${self.handle}` : t("yourWallet");
  const sign = incoming ? "+" : "−";
  // Every figure is written from the movement's own asset. XLM is unchanged: its exact figure and unit, with the current
  // USD estimate above it when the quote is fresh. USDC is dollars, exactly ("$" is one USDC): every unit on the receipt,
  // to the cent (toward zero, never more than moved) on the card and the posters, never an estimate and never an XLM
  // figure. A sub-cent card figure ("< $0.01") takes no sign.
  const native = activityAmountText(receipt, "exact");
  // PR-13 ([C16]): for a viewer whose money is USDC the server values an XLM movement at its transaction time. The
  // receipt, its card, the split and the posters then show those dollars ("≈ −$1.23", "Value on Dec 3, 2026 ·
  // CoinGecko"), never today's quote and never the movement's XLM (owner decision, 7 Dec 2026: for a USDC viewer XLM
  // appears only as the network fee), or "Value unavailable". For a viewer on XLM (no `usdAtTime`) everything reads
  // exactly as before.
  const atTime = activityValueAtTime(receipt);
  const noValue = t("valueUnavailable");
  const equivalent = atTime ? null : activityUsdcEquivalent(receipt.amountStroops, receipt.asset, prices);
  const marketAmount = atTime ? atTime.usd
    : equivalent?.status === "fresh" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(equivalent.amount) : null;
  const signedAmount = marketAmount ? approximateSignedFigure(sign, marketAmount) : atTime ? noValue : `${sign}${native}`;
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).format(new Date(receipt.createdAt));
  const date = `${activityDayLabel(receipt.createdAt, locale, undefined, timeZone)}, ${time}`;
  const stellar = `https://stellar.expert/explorer/testnet/tx/${receipt.hash}`;
  const gift = kind === "donation";
  // A USDC viewer's XLM gift with no dollars from its time shows no split: its parts would only be XLM.
  const split = atTime && !atTime.usd ? null : causeDonationSplit(receipt);
  // Salapi's one fee of 2% (Ariq, 25 Dec 2026): the contract's two parts of 1%, added in units before any rounding.
  const giftFee = split ? split.vault + split.platform : 0n;
  // The tipper's tip through the tip router (lib/server/organizerTips.ts folds its three transfers into this one row).
  const tipParts = !gift && !incoming && receipt.tip?.vaultUnits && receipt.tip.salapiUnits ? {
    organizer: BigInt(receipt.amountStroops) - BigInt(receipt.tip.vaultUnits) - BigInt(receipt.tip.salapiUnits),
    salapi: BigInt(receipt.tip.vaultUnits) + BigInt(receipt.tip.salapiUnits) } : null;
  // A Cause v5 gift and its tip are one payment, so the receipt says its two parts, as the phone's list does. The computer's
  // Activity panel stays as it is.
  const insideTip = gift && !onDone && context?.tipUnits ? BigInt(context.tipUnits) : 0n;
  // The poster keeps the legacy Circles cover only (a same-origin file it can draw on a canvas).
  const cover = gift && context?.type === "campaign-donation" ? vaultCircleCover(context.circleId) : null;
  // The cause's verified cover (source ReceiptView + ActivityCard), the icon of the gift's "To" row.
  const cardCover = gift ? donationRowCover(context) : null;
  const purposeHref = activityContextHref(context);
  // The tipper’s own tip opens the organizer’s page, never a plain Send to them (owner, 14 Dec 2026).
  const organizerHref = !incoming && receipt.tip && other?.handle ? `/organizer/${other.handle}` : null;
  const sendAgain = !context && !receipt.grant && !organizerHref && other?.handle ? `/send?${new URLSearchParams({ to: other.handle })}` : null;
  const about = purposeHref
    ? { href: purposeHref, label: t(kind === "vault" || context?.type === "disaster-payout" ? "viewVault" : context?.type.startsWith("campaign-") ? "viewCause"
      : context?.type.startsWith("savings-") ? "viewSavings" : "viewRoom") }
    : organizerHref ? { href: organizerHref, label: t("viewOrganizer") }
    : sendAgain ? { href: sendAgain, label: incoming ? t("sendTo", { name: peer }) : t("sendAgain") } : null;
  // The donation split is in the donation's own asset (the same contract math for XLM and USDC causes). For a USDC
  // viewer an XLM gift's parts are their share of its dollars at the time ("≈ $1.91"), never XLM.
  const dollarPart = (units: bigint) => { const share = activityDollarShare(receipt, units); return share ? approximateFigure(share) : noValue; };
  const splitAmount = (units: bigint) => atTime ? dollarPart(units) : activityAmountText({ amountStroops: units.toString(), asset: receipt.asset }, "exact");
  // A poster is a list figure for USDC ("$10.00", formatUsdcList: toward zero, never more than moved); XLM keeps the
  // receipt's exact figure, as before, or, for a USDC viewer, its dollars at the time.
  const posterAmount = (units: bigint | string) => atTime ? dollarPart(BigInt(units)) : activityAmountText({ amountStroops: units.toString(), asset: receipt.asset },
    receipt.asset.code === "USDC" ? "list" : "exact");

  const otherPic: ReactNode = receipt.grant && !context ? <img className={styles.causeCover} src="/salapi-mark-prototype.svg" alt="" aria-hidden width={40} height={40} />
    : kind === "vault" || context?.type === "disaster-payout" ? <img className={styles.vaultPig} src="/prototype-ui/disaster-vault-funded-288.webp" alt="" aria-hidden width={40} height={40} />
      : context && context.type !== "wallet-withdrawal" ? <span className={review.rowIcon} aria-hidden><RiGroupLine size={20} /></span>
        : pictures.other ? <AccountAvatar name={other?.handle ?? peer} photoUrl={pictures.other} size={40} alt="" />
          : other?.handle ? <span className={review.person} aria-hidden>{initials(other.handle)}</span>
            : <span className={review.rowIcon} aria-hidden>{kind === "withdrawal" || kind === "topup" ? <RiWalletLine size={20} /> : <RiUser3Line size={20} />}</span>;
  // A person: never a cause, Salapi, an outside wallet or an anonymous tipper (`other` is unset for one).
  const otherEnd: End = { name: peer, pic: otherPic, handle: kind === "transfer" && !context && !receipt.grant && !hiddenTipper ? other?.handle : null };
  const selfEnd: End = {
    name: me, you: Boolean(self?.handle),
    pic: pictures.self ? <AccountAvatar name={self?.handle ?? me} photoUrl={pictures.self} size={40} alt="" />
      : <span className={review.person} aria-hidden>{self?.handle ? initials(self.handle) : <RiUser3Line size={20} />}</span>,
  };

  // A plain transfer, sent or received, shares its own poster with the sender's invite link: never this receipt's
  // address, hash or a public receipt page (TransferShareSheet).
  const plainTransfer = kind === "transfer" && !context && !receipt.grant;
  async function share() {
    if (gift && context) { setSharing("poster"); return; }
    if (plainTransfer) { setSharing("transfer"); return; }
    // The Vault's own poster invites people to it, so only while its page opens for this row (lib/wallet-activity.ts).
    if (kind === "vault" && purposeHref && receipt?.asset.code === "XLM") { setSharing("vault"); return; }
    try {
      if (navigator.share) await navigator.share({ text: `${receiptTitle(receipt!, locale)} · ${atTime ? signedAmount : `${sign}${native}`} · Salapi`, ...(hiddenTipper ? {} : { url: stellar }) });
      else { await navigator.clipboard.writeText(stellar); showToast(t("linkCopied")); }
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "AbortError") showToast(t("shareFailed"));
    }
  }

  // Owner decisions (9 Dec 2026): a gift's receipt reads like donate Review, on Review's own cards: From, then To (the
  // cause, which opens it) with an arrow between them, the organizer's and Salapi's shares, then the
  // highlighted "Cause receives", each with its share of the gift under it (causeDonationShares, as Review) and the same
  // info button as Review. Amounts stay exact. The receipt carries no organizer identity, so the organizer is a person
  // mark. The top amount is the gift, so there is no Total row.
  const shares = split ? causeDonationShares({ gross: split.gross, vault: 0n, salapi: giftFee, organizer: split.organizer }, locale) : null;
  const row = `${review.row} ${styles.line}`;
  const c = causeCopy(locale);
  const infoButton = (key: DonorFeeInfoKey, label: string) => <span className={review.slot}>
    <button type="button" className={review.info} aria-label={label} aria-haspopup="dialog" onClick={() => setInfo(key)}><RiInformationFill size={18} aria-hidden /></button></span>;
  const feeRow = (units: bigint, share: string | undefined) => <div className={row} data-receipt-split="platform"><span className={`${review.rowIcon} ${review.platformIcon}`} aria-hidden>
    {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark, as on Review */}
    <img src="/salapi-mark-prototype.svg" width={28} height={28} alt="" /></span>
    <span className={review.rowMain}><strong>Salapi</strong><small>{t("platformFee")}</small></span>
    <strong className={review.value}>{splitAmount(units)}<small>{share}</small></strong>
    {infoButton("platform", c("What is the platform fee?"))}</div>;
  const causeBody = <>
    {cardCover ? <MediaImg className={styles.causeCover} src={cardCover} alt="" aria-hidden="true" width={40} height={40} decoding="async" sizes="40px" maxWidth={256} />
      : <span className={review.rowIcon} aria-hidden><CategoryMark category={context?.category} /></span>}
    <span className={review.rowMain}><small className={styles.side}>{t("to")}</small><strong className={styles.clamp}>{peer}</strong></span>
  </>;
  // Every receipt's From and To are two cards with the arrow on the gap (owner decisions, 9-10 Dec 2026: mockups R3
  // for a gift, A for the other kinds).
  const endCard = (side: "from" | "to", value: End) => <section className={review.breakdown}><div className={row}>
    {value.pic}
    <span className={review.rowMain}><small className={styles.side}>{t(side)}</small>
      <span className={review.rowName}><strong>{value.name}</strong>{value.you ? <span className={styles.you}>{t("you")}</span> : null}</span></span>
    <PersonLink handle={value.handle} photo={52} />
  </div></section>;
  const route = (from: ReactNode, to: ReactNode) => <div className={styles.route}>
    {from}<span className={styles.routeArrow} aria-hidden><span><RiArrowDownLine size={13} /></span></span>{to}
  </div>;
  // The other side's wallet, a contract routing ID and the Receipt ID, with View on Stellar under its label: one card, so
  // every receipt keeps to one screen. The organizer's view of an Anonymous tip shows no transaction to look the tipper
  // up by (the tipper's own receipt keeps it). Stellar transactions are public; Salapi only shows the tipper as Anonymous.
  const walletLabel = t(incoming ? "senderWallet" : "recipientWallet");
  const ids = hiddenTipper && receipt.counterpartyMuxedId === undefined ? null : <section className={`${styles.rows} ${styles.ids}`}>
    {!context && receipt.counterparty && !hiddenTipper ? <CopyRow label={walletLabel} value={receipt.counterparty}
      copyLabel={t("copy", { what: walletLabel.toLowerCase() })} copiedLabel={t("copied")} failedLabel={t("copyFailed")} /> : null}
    {receipt.counterpartyMuxedId !== undefined ? <CopyRow label={t("contractRoutingId")}
      value={receipt.counterpartyMuxedId} copyLabel={t("copy", { what: t("contractRoutingId") })} copiedLabel={t("copied")} failedLabel={t("copyFailed")} /> : null}
    {!hiddenTipper ? <CopyRow label={t("receiptId")} value={receipt.hash} copyLabel={t("copy", { what: t("receiptId") })} copiedLabel={t("copied")} failedLabel={t("copyFailed")}
      below={<a className={styles.stellarLine} href={stellar} target="_blank" rel="noreferrer">{t("viewOnStellar")}<RiExternalLinkLine size={16} aria-hidden /></a>} /> : null}
  </section>;
  const giftCards = <>
    {route(endCard("from", selfEnd), <section className={review.breakdown}>{purposeHref
      ? <Link href={purposeHref} className={`${row} ${styles.causeLink}`} aria-label={`${t("viewCause")}: ${peer}`}>{causeBody}<RiArrowRightSLine size={20} aria-hidden /></Link>
      : <div className={row}>{causeBody}</div>}</section>)}
    {split ? <>
      <section className={review.breakdown}>
        <div className={row} data-receipt-split="organizer"><span className={review.person} aria-hidden><RiUser3Line size={20} /></span>
          <span className={review.rowMain}><strong>{t("organizerFee")}</strong></span>
          <strong className={review.value}>{splitAmount(split.organizer)}<small>{shares?.organizer}</small></strong>
          {infoButton("organizer", c("What is the organizer fee?"))}</div>
        {feeRow(giftFee, shares?.salapi)}
      </section>
      <section className={`${review.breakdown} ${review.causeReceives}`}><div className={row} data-receipt-split="cause">
        <span className={`${review.rowIcon} ${review.receiveIcon}`} aria-hidden><RiHandHeartLine size={22} /></span>
        <span className={review.rowMain}><strong>{t("causeReceives")}</strong></span>
        <strong className={review.value}>{splitAmount(split.cause)}<small>{shares?.cause}</small></strong>
        {infoButton("cause", c("What does the cause receive?"))}
      </div></section>
    </> : null}
    {insideTip > 0n ? <section className={review.breakdown}>
      <div className={row} data-receipt-split="gift"><span className={review.rowIcon} aria-hidden><RiHandHeartLine size={20} /></span>
        <span className={review.rowMain}><strong>{t("titleDonation")}</strong></span><strong className={review.value}>{splitAmount(BigInt(receipt.amountStroops) - insideTip)}</strong></div>
      <div className={row} data-receipt-split="tip"><span className={review.person} aria-hidden><RiUser3Line size={20} /></span>
        <span className={review.rowMain}><strong>{t("titleTip")}</strong></span><strong className={review.value}>{splitAmount(insideTip)}</strong></div>
    </section> : null}
    {ids}
    {tip ? <section className={`${styles.rows} ${styles.links}`}>
      <Link href={tip.href} className={styles.row}>{t("tipReceipt")}<span className={styles.linkEnd}>{tip.units ? splitAmount(BigInt(tip.units)) : null}<RiArrowRightSLine size={20} aria-hidden /></span></Link>
    </section> : null}
    {split ? <p className={styles.note}>{t("feeHeld")}</p> : null}
  </>;

  // `data-top-bar`: once scrolled, the frame's TopFade grows its blur down behind this bar (globals.css).
  const header = <header className={styles.header} data-top-bar="" data-scrolled={scrolled}>
    <button type="button" className={styles.back} aria-label={m("Back")} onClick={goBack}><RiArrowLeftSLine size={20} aria-hidden /></button>
    <h1>{receiptTitle(receipt, locale)}</h1>
    {/* Get help, a round button in the top bar so the receipt keeps to one screen (owner decision, 9 Dec 2026). */}
    <Link href="/learn" className={`${styles.back} ${styles.help}`} aria-label={t("getHelp")}><RiQuestionLine size={20} aria-hidden /></Link>
  </header>;

  const amount = <p className={styles.amount} title={atTime ? undefined : `${native} · Stellar`}>{signedAmount}</p>;
  const amountNotes = <>
    {marketAmount && !atTime ? <p className={styles.native} data-receipt-native-amount>{sign}{native}</p> : null}
    {atTime?.usd ? <p className={styles.native} data-receipt-value-at-time>{t("valueOnDate", { date: valueDate(receipt.createdAt, locale, timeZone) })}</p> : null}
  </>;
  const checkMark = <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path className={styles.drawCheck} pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>;

  // Owner decisions (9-10 Dec 2026): every receipt fits one screen with its pinned bar and opens on the same blue card
  // (mockups R3 and A, on Home's balance-card waves): Testnet, the check and the Stellar mark on one row, the check
  // popping in, drawing itself and sending out two rings (the draw and rings again every 2.8 s, 13 Dec 2026); then the amount, with a USDC chip when it moved USDC
  // ("$" is one USDC), and one "Confirmed · date" pill. The other side is named once, in its From or To card.
  const dock = <div className={styles.dock}>
      {/* Share then Done, Done in blue: the order every Thank you and success screen uses (owner, 14 Dec 2026). */}
      <button type="button" onClick={() => void share()}><RiShareLine size={18} aria-hidden />{t("share")}</button>
      <button type="button" onClick={goBack} className={styles.primary}>{t("done")}</button>
    </div>;
  return <div ref={screenRef} className={styles.screen} data-receipt-kind={kind} data-receipt-panel={panel ? "" : undefined}
    data-web-wide={page ? "" : undefined} data-web-receipt={page ? "" : undefined}
    {...playedMs !== null ? { "data-drawn": "", style: { "--drawn": `${-playedMs}ms` } as CSSProperties } : {}}>
    {header}
    <section className={styles.hero} aria-label={m("Amount")}>
      <div className={styles.heroTop}>
        <span className={styles.testnet}>Testnet</span>
        <span className={styles.badge} aria-hidden><span className={styles.ring} /><span className={styles.ring} /><span className={styles.badgeCheck}>{checkMark}</span></span>
        <span className={styles.stellarMark} role="img" aria-label="Stellar" />
      </div>
      <div className={styles.heroAmount}>{amount}{receipt.asset.code === "USDC" ? <span className={styles.assetChip} data-receipt-asset="USDC">USDC</span> : null}</div>
      {amountNotes}
      <p className={styles.status}>{t("confirmed")}<span aria-hidden>·</span><time dateTime={receipt.createdAt}>{date}</time></p>
    </section>
    {gift ? giftCards : <>
      {incoming ? route(endCard("from", otherEnd), endCard("to", selfEnd)) : route(endCard("from", selfEnd), endCard("to", otherEnd))}
      {tipParts ? <section className={review.breakdown}>
        <div className={row} data-receipt-split="organizer"><span className={review.person} aria-hidden><RiUser3Line size={20} /></span>
          <span className={review.rowMain}><strong>{t("organizerGets")}</strong></span>
          <strong className={review.value}>{splitAmount(tipParts.organizer)}<small>98%</small></strong><span className={review.slot} /></div>
        {feeRow(tipParts.salapi, "2%")}
      </section> : null}
      {ids}
      {hiddenTipper ? <p className={styles.note} data-anonymous-tip-note="">{t("anonymousTipNote")}</p> : null}
      {about ? <section className={`${styles.rows} ${styles.links}`}>
        <Link href={about.href} className={styles.row}>{about.label}<RiArrowRightSLine size={20} aria-hidden /></Link>
      </section> : null}
    </>}
    {gift && context ? <ReceiptPosterSheet open={sharing === "poster"} onClose={() => setSharing(null)} onToast={showToast}
      fileName={`salapi-${context.causeVersion ? `v${context.causeVersion}-` : ""}${context.referenceId ?? "cause"}.png`}
      link={purposeHref ? new URL(purposeHref, typeof window === "undefined" ? "https://salapi.app" : window.location.origin).href : stellar}
      poster={() => drawDonationGiftPoster(cover, {
        amountLine: t("giftAmount", { amount: posterAmount(receipt.amountStroops) }),
        destination: t("giftTo", { title: peer }),
        details: split ? [t("giftFee", { amount: posterAmount(giftFee) })] : [],
      }, "story")} /> : null}
    {gift && split || tipParts ? <DonorFeeInfo open={info} onClose={() => setInfo(null)} tip={tipParts ? receipt.tip?.vaultUnits === "0" ? "new" : "old" : undefined} /> : null}
    {plainTransfer ? <TransferShareSheet open={sharing === "transfer"} onClose={() => setSharing(null)} direction={incoming ? "received" : "sent"}
      amount={transferShareAmount(receipt, marketAmount, noValue)} name={other?.handle ? `@${other.handle}` : null} photoUrl={pictures.other}
      at={receipt.createdAt} tip={!incoming && Boolean(receipt.tip)} /> : null}
    {sharing === "vault" ? <VaultGiftShareSheet amount={atTime ? marketAmount ? approximateFigure(marketAmount) : noValue : native} url={stellar} onClose={() => setSharing(null)} /> : null}
    {toast}
    {panel ? dock : layer && createPortal(dock, layer)}
  </div>;
}
