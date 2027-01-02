"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCheckboxCircleFill, RiCloseCircleFill, RiHandHeartLine, RiHeart3Fill, RiHeartFill, RiHeartLine,
  RiInformationFill, RiLoader4Line, RiLockLine, RiShareLine, RiTimeLine, RiWallet3Line } from "@remixicon/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeV2CancelDonation, causeV2CheckOperation, causeV2ConfirmDonation, causeV2PrepareDonation, causeV2CheckDonation,
  causeV2ReadPendingOperation } from "@/app/cause-v2-actions";
import { cancelUsernameSend, myHandle } from "@/app/actions";
import { checkSubmittedOrganizerTip, confirmOrganizerTip, organizerTipsAvailable, prepareOrganizerTip } from "@/app/organizer-tip-actions";
import UsernameOnboarding from "@/components/UsernameOnboarding";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { CAUSE_HELD } from "@/lib/cause-controls";
import { marketUsdToStroops } from "@/lib/money";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { BALANCE_MESSAGES, isInsufficientBalance, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall, usdCentsFloor,
  type InsufficientBalanceResult } from "@/lib/spend-check";
import { balanceMessage, balanceText } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { isUsdcShortfall, USDC_BALANCE_MESSAGES, usdcSpendCheck, type UsdcShortfallResult, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { formatUsdcAvailable, usdCentsToUsdcUnits, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR } from "@/lib/usdc-money";
import { ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import { readCauseV2, useCauseAhead } from "@/lib/ui/useCauseAhead";
import { useNewReads } from "@/lib/ui/useNewReads";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { KEPT_FORM, takeKept, useAddMoney } from "@/lib/ui/come-back";
import { amountGo, amountInput, DONATE_TOTAL, toDonateTotal } from "@/lib/ui/amount-input";
import { useLocalAmount, type AmountCarried } from "@/lib/ui/useLocalAmount";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeDonateScreenSplit, causeDonationCents, causeDonationShares, causeV2FundingOpen, oneSalapiFee, preparedDonationMatches } from "@/lib/cause-v2-view";
import { causeV2DonatePath, DONATE_AMOUNT_DRAFT as AMOUNT_DRAFT, DONATE_MIN_CENTS, donateAmountCents as amountCents, type CauseV2DonateStep } from "@/lib/cause-v2-route";
import { causeStorageId, causeV2LinkId } from "@/lib/cause-deployment";
import { causeV2ReceiptKey, readCauseV2SavedReceipt } from "@/lib/cause-v2-donation-review";
import { rememberOrganizerTip, tipRouterSplit, unresolvedTipKey } from "@/lib/organizer-tip";
import { donateTipDraft, earlierSend } from "@/lib/send-asset";
import { moneyMessage } from "@/lib/i18n/revamp-money";
import { drawGiftPoster } from "@/lib/cause-gift-poster";
import { localizeSeedCampaign } from "@/lib/i18n/cause-seed-content";
import { confirmCauseV2Donation, rememberCauseV2Donation } from "@/lib/cause-v2-just-donated";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { donationParams, expectConversion, trackExpected, trackOnce } from "@/lib/analytics";
import CausePosterSheet from "@/components/cause/CausePosterSheet";
import ThanksBadge, { anonymousWords, useThanksFit } from "@/components/cause/ThanksBadge";
import AmountTapArea from "@/components/ui/AmountTapArea";
import TypeInRow from "@/components/wallet/TypeInRow";
import AccountAvatar from "@/components/AccountAvatar";
import { usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import MediaImg from "@/components/ui/MediaImg";
import { useOwnAccountPhoto } from "@/lib/ui/useOwnAccountPhoto";
import { CauseSheet, CauseToast, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import type { CauseV2Display } from "./CauseV2DetailScreen";
import DonorFeeInfo, { type DonorFeeInfoKey } from "@/components/cause/DonorFeeInfo";
import YouPay from "@/components/cause/YouPay";
import DonateTipBody, { DONATE_TIP_OPEN, DONATE_TIP_RESULT, NO_TIP_AMOUNT, TipSplitLine } from "@/components/cause/DonateTipSheet";
import styles from "./PrototypeDonationScreen.module.css";
import source from "@/components/cause/CauseSource.module.css";
import { CauseDonorCommentButton } from "@/components/cause/CauseDonorComments";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { noWait } from "@/lib/ui/no-wait";
import { SendingDots, SendingMark, useSendingArt } from "@/components/wallet/SendingMark";
import { Guarded, PoweredBy } from "@/components/wallet/WalletKit";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import PersonLink from "@/components/ui/PersonLink";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { replaceInPlace } from "@/components/RouteMotion";
import { useWebLayoutShown } from "@/components/WebView";
import WebDonateCause from "@/components/web/WebDonateCause";
import { openPasskeyApproval, passkeyApprovalMessage, usePasskeyCustody, type PasskeyWindow } from "@/lib/passkey-approval";

/** The prepared donation that Donate confirms at once. */
type DonationPreview = Extract<Awaited<ReturnType<typeof causeV2PrepareDonation>>, { ok: true }>;
type DonationAnswer = Awaited<ReturnType<typeof causeV2ConfirmDonation>>;

/**
 * This tab's marker for a donation review sent to Confirm whose answer it may never get (lost on the way, a reload):
 * Donate reads that review back before offering another (salapi.app, 20 Dec 2026). The server reads only the signed-in
 * account's own reviews, so a marker is a hint and never moves money.
 */
const donatingKey = (routeId: string) => `salapi:testnet:donating:v1:${routeId}`;
function markDonating(routeId: string, intentId: string | null) {
  try { if (intentId) sessionStorage.setItem(donatingKey(routeId), intentId); else sessionStorage.removeItem(donatingKey(routeId)); }
  catch { /* Storage blocked: a reload still finds a donation pending on the server. */ }
}

/** The marked review's donation: its hash to open (confirmed or settling), null when it sent nothing or failed. */
async function readMarkedDonation(routeId: string): Promise<string | null> {
  let intentId: string | null = null;
  try { intentId = sessionStorage.getItem(donatingKey(routeId)); } catch { return null; }
  if (!intentId) return null;
  const read = await causeV2CheckDonation(intentId);
  // Unreadable: the review may have sent a gift, so Donate waits (the screen's own "could not be verified").
  if (!read.ok) throw new Error(read.error);
  markDonating(routeId, null);
  const found = read.donation;
  return found && (found.ok || found.pending) ? found.hash : null;
}
type DonationReceipt = { campaignId: string; amountUsd: string; grossStroops: string; vaultFeeStroops: string;
  salapiFeeStroops: string; organizerFeeStroops: string; netStroops: string; transactionHash: string };
type ReceiptState = "checking" | "pending" | "confirmed" | "failed" | "unavailable";
type Auth = "checking" | "signedIn" | "signedOut" | "unavailable";
/** Reads a donate route starts on the server; each resolves to null when it could not be read there. */
export type CauseV2DonateInitialReads = {
  /** When the server started them (ms). */
  readAt: number;
  spending: Promise<unknown> | null;
  signedIn: Promise<Awaited<ReturnType<typeof causeV1SignedInState>> | null> | null;
  pending: Promise<Awaited<ReturnType<typeof causeV2ReadPendingOperation>> | null> | null;
  /** The donor's @username, and whether tips work: what the organizer row and the anonymity line wait for. */
  handle: Promise<string | null> | null;
  tips: Promise<boolean> | null;
};
/** What the route already knew of the donor when it rendered, so the first paint is the settled one. A read that was not
 *  back yet is left out; the screen then waits for it (`initialReads`), in the place kept for its answer. */
export type CauseV2DonateDonor = { /** The donor's wallet is the organizer's: no tip is offered, and no place is kept for one. */ ownCause: boolean;
  handle?: string | null; tips?: boolean };
/** The server's balance answer for one amount, as typed: a local amount's dollars move with the rate (it adds the network fee
 *  and rereads the wallet). */
type ServerShortfall = ShortfallFigures & { amount: string };
const figures = (result: InsufficientBalanceResult): ShortfallFigures => ({ reason: result.reason, spendableStroops: result.spendableStroops,
  limitStroops: result.limitStroops, reserveStroops: result.reserveStroops, feeStroops: result.feeStroops });
/** The server's USDC answer for one amount (USDC available, XLM for the fee, the prepared fee). */
type ServerUsdcShortfall = UsdcShortfallFigures & { amount: string };
const usdcFigures = (result: UsdcShortfallResult): UsdcShortfallFigures => ({ reason: result.reason, availableUnits: result.availableUnits,
  xlmAvailableStroops: result.xlmAvailableStroops, feeStroops: result.feeStroops });

const PRESETS = [200, 500, 1000, 2000];
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** `text` with `amount` in the gift card's chip. */
function withChip(text: string, amount: string, className: string) {
  const at = amount ? text.indexOf(amount) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<span className={className}>{amount}</span>{text.slice(at + amount.length)}</>;
}
/** The tip's button sparks once the sheet or dialog over it has closed (useExitDelay's 200 ms, and a frame or two). */
const TIP_SPARK_MS = 260;
const usdShort = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** A typed tip as this screen prints it: "$1", "$1.50". */
const tipDollars = (usd: string) => usdShort(Number((donateTipDraft(usd)?.units ?? 0n) / USDC_UNITS_PER_CENT));
/**
 * The donor's extra tip (K1, Ariq 19 Dec 2026): its own payment through the tip router, sent only after the donation is
 * confirmed, so each part has its own status. `held`: the donation is still settling, nothing was sent for the tip.
 * `pending`: submitted and not yet known, so only a status check is offered; `unknown`: the answer was lost (no hash),
 * so nothing is offered; `failed`: nothing moved, so the tip alone may be sent again; `earlier`: this tip was not sent,
 * because the result of an earlier one to this organizer (`intentId`, `hash`) is not known: that one is checked first.
 * The donation is never resent.
 */
type TipPart = { state: "none" } | { state: "held"; usd: string } | { state: "sending"; usd: string } | { state: "sent"; usd: string; hash: string }
  | { state: "pending"; usd: string; intentId: string; hash: string } | { state: "earlier"; usd: string; intentId: string; hash: string }
  | { state: "unknown"; usd: string } | { state: "failed"; usd: string; error: string };
const NO_TIP: TipPart = { state: "none" };

function readReceipt(value: unknown, campaignId: string, transactionHash: string): DonationReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.campaignId !== campaignId || row.action !== "donate" || row.transactionHash !== transactionHash
    || typeof row.amountUsd !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(row.amountUsd)
    || !["grossStroops", "vaultFeeStroops", "salapiFeeStroops", "organizerFeeStroops", "netStroops"]
      .every(key => typeof row[key] === "string" && /^\d+$/.test(row[key] as string))) return null;
  return row as DonationReceipt;
}
/** The web version's Donate popup runs this screen in a frame named `data-web-popup="donate"` (WebQuickDonate). */
const noSubscribe = () => () => {};
const inDonatePopup = () => {
  try { return window.frameElement?.getAttribute("data-web-popup") === "donate"; } catch { return false; }
};

/**
 * Figma v4.0 · 31 Donate and 31d (Success) for a Cause v2/v3 record, on `/donate/<routeId>` and its `/success` route. K2
 * (Ariq, 19 Dec 2026, mockup round 9): one Donate screen sets the amount, shows every fee at once and sends; there is no
 * Review step. Donate runs Prepare → Confirm → Reconcile on Stellar Testnet in one tap: the prepared intent must carry
 * exactly the figures on screen or nothing is sent. K1: an extra tip for the organizer, chosen here and sent as its own
 * payment through the tip router only after the donation confirms, so each part reports its own status.
 * `routeId` (`v2-5`, `v3-5`) and `contractId` name the cause in full for every action, link and stored receipt [C2].
 * `archived`: this viewer's gifts go to current causes now, so the page says so instead of offering a form [C1].
 */
export default function CauseV2DonationScreen({ routeId: routeIdProp, contractId, campaign: recordCampaign, display: recordDisplay, step: stepProp, initialAmount, initialTyped, transactionHash, xlmPriceUsd, quoteFresh, now,
  archived = false, donor = null, harnessBalance = null, asset = "XLM", harnessUsdc = null, initialReads: early = null }: {
  routeId: string; contractId: string; campaign: CauseV2Campaign; display?: CauseV2Display; step: CauseV2DonateStep; initialAmount?: string; transactionHash?: string;
  /** What was typed in a local currency for `initialAmount` (lib/local-amount.ts typedTag), from the address. */
  initialTyped?: string;
  xlmPriceUsd: number | null; quoteFresh: boolean; now: string; archived?: boolean;
  donor?: CauseV2DonateDonor | null;
  /** Dev/CI E2E harness only (routes pass null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
  /**
   * The cause's asset, from its deployment (PR-09). USDC: the typed dollars are the gift exactly, checked against the USDC
   * line, with the network fee on XLM apart; no market quote is needed or read.
   */
  asset?: "XLM" | "USDC";
  /** Dev/CI E2E harness only: a set USDC line (`salapi_e2e_usdc`) beside `harnessBalance`, the XLM fee balance. */
  harnessUsdc?: UsdcSpendingBalance | null;
  /**
   * The same first reads, started by the route on the server while it rendered (perf round 4): the spendable balance
   * (`/api/account/spending`), the sign-in state and the pending-donation check. Each stands in for its first client
   * call only; a missing answer reads as before.
   */
  initialReads?: CauseV2DonateInitialReads | null;
}) {
  usePasskeyCustody();
  const router = useRouter();
  // Donate opens Thank you in place (no second page load, see replaceInPlace); a reload or a link opens the success route.
  // The address decides it too: Back then Forward restores the screen at `/success?tx=`, and that is Thank you.
  const [doneTx, setDoneTx] = useState("");
  const pathname = usePathname();
  const search = useSearchParams();
  const addressTx = stepProp !== "success" && pathname?.endsWith("/success") ? search?.get("tx") ?? "" : "";
  const successTx = doneTx || (/^[a-f0-9]{64}$/.test(addressTx) ? addressTx : "");
  // An old `/review` link opens the one Donate screen (the route redirects it; this is the same rule for a client hop).
  const step: "amount" | "success" = successTx || stepProp === "success" ? "success" : "amount";
  const t = useCauseCopy();
  const frame = useAppFrame();
  const toast = useCauseToast();
  const routeId = causeV2LinkId(routeIdProp);
  const backToCause = useGoBack(`/cause/${routeId}`);
  const locale = useCauseLocale();
  // A seeded example cause reads in the viewer's language on every step, the share card and its caption included.
  const { campaign, display } = useMemo(() => localizeSeedCampaign(routeId, recordCampaign, recordDisplay, locale),
    [routeId, recordCampaign, recordDisplay, locale]);
  // Finishing (Done) or leaving a closed cause collapses every donate step into the cause, so Back from the cause
  // returns to wherever Donate was opened from, never to Donate or Success (prototype `comeBack`).
  const exitFlow = useExitFlow();
  const toCause = () => exitFlow(FLOW_EXITS.donate(routeId), { refresh: true });
  const initialReads = useNewReads(early);
  const spending = useSpendingBalance(step === "success" ? null : "/api/account/spending", harnessBalance, initialReads?.spending ?? null);
  const firstReads = useRef(initialReads);
  // Paths and actions name the cause by its route id; storage keys by causeStorageId (Cause v2 keeps its bare keys).
  const id = routeId;
  const storageId = causeStorageId(routeId);
  const detailPath = `/cause/${id}`;
  const cover = (display?.media ?? []).find(item => item.type === "image" && item.cover)?.url ?? display?.coverSrc ?? null;
  const organizerWallet = campaign.config.creator;
  const organizerHandle = display?.organizerUsername ?? null;
  const organizer = organizerHandle ? `@${organizerHandle}` : `${organizerWallet.slice(0, 6)}…${organizerWallet.slice(-4)}`;
  // Read on Donate (the organizer row and the tip) and on Thank you (the gift card and its poster). Thank you also shows
  // the donor's own photo (owner, 9 Dec 2026), the same private read as Send's From row; a guest reads nothing.
  // The page's server read usually has it; without one (none, or that read failed) it is looked up here.
  const organizerRead = usePublicCauseOrganizer(!display?.organizerPhotoUrl ? organizerWallet : null);
  const organizerPhoto = display?.organizerPhotoUrl || organizerRead?.photoUrl || null;
  const ownPhoto = useOwnAccountPhoto(step === "success");
  const inPopup = useSyncExternalStore(noSubscribe, inDonatePopup, () => false);
  const web = useWebLayoutShown();
  // Where the bottom bar goes on the web version's two sides: under the form, not pinned to the window.
  const [webDock, setWebDock] = useState<HTMLDivElement | null>(null);
  // USDC causes are typed in the Currency setting (K10, lib/ui/useLocalAmount): `field.text` is what the field holds, and
  // `amount` the exact dollars it makes. Everything here checks, shows and sends those dollars.
  // Back from Add money, the form is as it was left: the amount, the tip and "Donate anonymously" (lib/ui/come-back).
  const [kept] = useState(() => takeKept(pathname ?? ""));
  const field = useLocalAmount(asset === "USDC", kept ?? { amount: initialAmount && AMOUNT_DRAFT.test(initialAmount) ? initialAmount : "", typed: initialTyped });
  const amount = field.usd;
  // While the amount field has focus every figure answers at once; a quick amount or a tip rolls them (as AmountCard).
  const [typing, setTyping] = useState(false);
  const [auth, setAuth] = useState<Auth>("checking");
  const [recovery, setRecovery] = useState<"checking" | "ready" | "blocked">("checking");
  const [recoveryError, setRecoveryError] = useState("");
  const [serverShortfall, setServerShortfall] = useState<ServerShortfall | null>(null);
  const [serverUsdcShortfall, setServerUsdcShortfall] = useState<ServerUsdcShortfall | null>(null);
  // The donation being sent: prepared by Donate, confirmed at once (the Sending screen shows its amount).
  const [preview, setPreview] = useState<DonationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [receiptState, setReceiptState] = useState<ReceiptState>(step === "success" ? "checking" : "unavailable");
  const [receipt, setReceipt] = useState<DonationReceipt | null>(null);
  const [receiptError, setReceiptError] = useState("");
  const [info, setInfo] = useState<DonorFeeInfoKey | null>(null);
  const [sharing, setSharing] = useState(false);
  const [handle, setHandle] = useState<string | null>(donor?.handle ?? null);
  // Whether the username lookup has answered: until then the anonymity line says it is checking and Donate waits, so the
  // line never flips from "Anonymous" to the donor's name by itself.
  const [handleChecked, setHandleChecked] = useState(donor?.handle !== undefined);
  // Owner decision (7 Dec 2026, replacing the 5 Dec "Anonymous by default" rule): "Donate anonymously" starts unticked,
  // so a donor with a Salapi @username is shown by it (and their profile photo); ticking it makes them Anonymous. Without
  // a username the donor is Anonymous. The server stores a name only for an explicit `true` (cause-v2-actions). The tip
  // follows the same choice. Claiming a username here never ticks or unticks the box.
  const [anonymous, setAnonymous] = useState(kept ? kept.anonymous === "1" : search?.get("anon") === "1");
  const showName = !anonymous && !!handle;
  // How the confirmed gift shows the donor, for Done's comment sheet: null when this page cannot know (a reload).
  const [gaveAnonymously, setGaveAnonymously] = useState<boolean | null>(null);
  // "Claim a username" opens the claim form in a sheet over Donate, so the amount is kept. Nothing is prepared while it
  // is open: Donate prepares after it, with the account's new sequence number.
  const [claiming, setClaiming] = useState(false);
  const claimBusy = useRef(false);
  // The signed-in account, so the donation remembered for the cause page is shown to this account only.
  const owner = useRef<string | null>(null);
  const actionLock = useRef(false);
  const statusLock = useRef(false);
  // Success: whether Confirm's own receipt for this hash was kept in this tab (null until that is read).
  const [fromConfirm, setFromConfirm] = useState<boolean | null>(step === "success" ? null : false);
  // K1 (Ariq, 19 Dec 2026): the donor's extra tip, typed on the tip sheet ("" for none) and sent after the donation.
  // Its exact dollars, and what was typed when that was a local amount, for Edit.
  const [{ amount: tipText, typed: tipTyped }, setTipChosen] = useState<AmountCarried>(kept ? { amount: kept.tip, typed: kept.tipTyped } : NO_TIP_AMOUNT);
  const [tipOpen, setTipOpen] = useState(false);
  const [tip, setTip] = useState<TipPart>(NO_TIP);
  const [tipBusy, setTipBusy] = useState(false);
  const tipLock = useRef(false);
  // How the donor appeared on the donation, which their tip follows (a retry included).
  const tipShowName = useRef(false);
  // Null until it is read: the tip's button waits in its place, off.
  const [tipsReady, setTipsReady] = useState<boolean | null>(donor?.tips ?? null);
  const ownCause = donor?.ownCause === true;
  const tipLine = useRef<HTMLSpanElement>(null);
  // Whether an earlier tip to this organizer is still unresolved in this tab (TipScreen's marker): null until read.
  const [tipMarked, setTipMarked] = useState<boolean | null>(null);

  const tx = successTx || (typeof transactionHash === "string" && /^[a-f0-9]{64}$/.test(transactionHash) ? transactionHash : "");
  // Figma 48a Sending while Confirm waits for Stellar (owner decision 9 Dec 2026, "D1 · layar tunggu" Opsi A); its lines
  // change after 15 s. Confirm answers within about 30 s; a donation still settling then opens the pending status.
  const [sending, setSending] = useState<"" | "sending" | "slow">("");
  useSendingArt();
  const slowTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(slowTimer.current), []);
  const cents = amountCents(amount);
  const price = quoteFresh && xlmPriceUsd && xlmPriceUsd > 0 ? xlmPriceUsd : null;
  // Spendable is the native balance less Stellar's minimum reserve and liabilities (/api/account/spending).
  // While a money write is read again (`checking`, lib/ui/useOwnedAccountRead.ts) the figures show the balance from before
  // it, dimmed, so they stay and then roll; Donate reads `spending.status` and stays off until it is confirmed.
  const checking = !spending.value && !!spending.checking;
  const spendingShown = spending.value ?? spending.checking ?? null;
  const spendable = spendingShown?.balance ?? null;
  const availableStroops = spendable?.availableStroops ?? null;
  // Dollars for display from bigint stroops (floored to whole cents, lib/spend-check usdCentsFloor).
  const balanceCents = availableStroops !== null && price ? Number(usdCentsFloor(BigInt(availableStroops), price) ?? 0n) : null;
  const minimumStroops = price ? marketUsdToStroops("1.00", price) : null;
  const xlmShort = availableStroops !== null && minimumStroops !== null && BigInt(availableStroops) < minimumStroops;
  const estimatedStroops = cents !== null && price ? marketUsdToStroops((cents / 100).toFixed(2), price) : null;
  // The amount and the network fee on top must fit: the prepared fee when there is one, else a fixed ceiling.
  const feeAllowance = preview?.feeStroops && /^[1-9]\d{0,15}$/.test(preview.feeStroops) ? BigInt(preview.feeStroops)
    : serverShortfall?.feeStroops ? BigInt(serverShortfall.feeStroops)
      : serverUsdcShortfall?.feeStroops ? BigInt(serverUsdcShortfall.feeStroops) : NETWORK_FEE_ESTIMATE_STROOPS;
  const usableStroops = spendable ? spendLimit(spendable, feeAllowance) : null;
  // USDC (PR-09): exact. The USDC line is the limit for the amount, XLM pays the fee, and no quote is read.
  const usdcCause = asset === "USDC";
  const usdcLine = usdcCause ? (harnessBalance ? harnessUsdc : spendingUsdc(spendingShown)) : null;
  const usdcReady = !!usdcLine && usdcLine.trustline && usdcLine.authorized;
  const usdcAvailable = usdcLine ? BigInt(usdcLine.availableUnits) : null;
  const usdcAmount = usdcCause && cents !== null && cents > 0 ? usdCentsToUsdcUnits(BigInt(cents)) : null;
  // Salapi pays the network fee (FEE-SPONSORSHIP.md): the donor's XLM is not checked for it.
  const feeSponsored = usdcCause && spendingShown?.networkFeeSponsored === true;
  // The tip pill (K1): a USDC cause whose organizer has a @username, while tips work (organizerTipsAvailable), for a
  // donor who is not the organizer, and never while an earlier tip to this organizer is unresolved in this tab.
  const tipOffered = usdcCause && !ownCause && tipsReady === true && !!organizerHandle && handleChecked && handle !== organizerHandle && tipMarked === false;
  // The tip's line is there from the first paint, so no row under it moves when the answers come (Ariq, 22 Dec 2026): the
  // button off while they are read, then on, or one short line in its place when a tip cannot be offered now.
  const tipSlot = usdcCause && !!organizerHandle && !ownCause;
  const tipNote = tipOffered ? null : handleChecked && handle === organizerHandle ? t("You run this cause")
    : tipMarked === true ? t("Tip status unknown") : tipsReady === false ? t("Tips unavailable right now") : null;
  const tipDraft = tipOffered ? donateTipDraft(tipText) : null;
  const tipUnits = tipDraft?.units ?? 0n;
  const tipCents = Number(tipUnits / USDC_UNITS_PER_CENT);
  // The balance must hold the donation and the tip together before anything is written. Unsponsored, the tip is a second
  // transaction with its own network fee.
  // ponytail: the tip's fee is reserved as a second donate allowance (its own quote comes only at its Prepare).
  const usdcGap: UsdcShortfallFigures | null = (() => {
    if (!usdcCause || !usdcLine || !spendable || usdcAmount === null) return null;
    try { const check = usdcSpendCheck({ amountUnits: usdcAmount + tipUnits, usdc: usdcLine, xlm: spendable, feeStroops: feeSponsored ? 0n : feeAllowance * (tipUnits > 0n ? 2n : 1n) });
      return check.ok ? null : check; }
    catch { return null; }
  })() ?? (serverUsdcShortfall?.amount === field.text ? serverUsdcShortfall : null);
  const usdcLineFor = (gap: UsdcShortfallFigures) => usdcShortfallLine(locale, gap,
    { balanceLine: limit => t("That is more than your Salapi balance of {balance}.", { balance: field.limit(gap.availableUnits, limit) }) });
  const usdcShort = usdcReady && usdcAvailable !== null && usdcAvailable < USDC_UNITS_PER_DOLLAR;
  const shortfall: ShortfallFigures | null = (spendable && estimatedStroops !== null ? spendShortfall(estimatedStroops, spendable, feeAllowance) : null)
    ?? (serverShortfall?.amount === field.text ? serverShortfall : null);
  const insufficient = usdcCause ? !!usdcGap : !!shortfall;
  // Under $1 to give: XLM against the quote; USDC against the exact USDC line.
  const short = usdcCause ? usdcShort : xlmShort;
  // USDC needs an authorized Circle line before any amount: no line, or one Circle has frozen.
  const usdcBlocked = usdcCause && !!usdcLine && !usdcReady;
  // "That is more than your Salapi balance of $X (≈ Y XLM).", or the reserve or the fee when that keeps it out of reach.
  const lineFor = (gap: ShortfallFigures) => lineForShortfall(locale, gap, price, limit => t("That is more than your Salapi balance of {balance}.", { balance: limit }));
  // A quick amount above what can be spent with the fee is off (AmountCard max).
  const presetOff = (value: number) => usdcCause ? usdcAvailable !== null && usdCentsToUsdcUnits(BigInt(value)) > usdcAvailable
    : usableStroops !== null && !!price
    && (marketUsdToStroops((value / 100).toFixed(2), price) ?? 0n) > usableStroops;
  const tooSmall = cents === null || cents < DONATE_MIN_CENTS;
  const held = display?.held === true, paused = causeV2FundingOpen(campaign, now) && (campaign.paused || held);
  const fundingOpen = causeV2FundingOpen(campaign, now) && !paused;
  // The fees at entry (K2): the cause's own split of the typed dollars, exactly as the contract will split them. Before an
  // amount is typed each row reads $0.00 with its share (taken from a $100 example). Salapi's two parts of 1% are one fee.
  const organizerFeeBps = campaign.config.organizerFeeBps;
  const screenSplit = oneSalapiFee(cents !== null && cents > 0 ? causeDonateScreenSplit(cents, organizerFeeBps) : null);
  const split = screenSplit && cents !== null ? causeDonationCents(cents, screenSplit) : null;
  const shareSplit = screenSplit ?? oneSalapiFee(causeDonateScreenSplit(10_000, organizerFeeBps));
  const shares = shareSplit ? causeDonationShares(shareSplit, locale) : null;
  const totalCents = (split?.youPay ?? 0) + tipCents;
  const handlePending = step === "amount" && (auth === "checking" || (auth === "signedIn" && !handleChecked));

  // The address keeps the dollars, what was typed and "Donate anonymously", so a reload comes back to them.
  const carry = (next: AmountCarried, hidden = anonymous) =>
    window.history.replaceState(window.history.state, "", causeV2DonatePath(id, "amount", { ...next, anonymous: hidden }));
  const update = (next: string) => {
    if (busy || !field.accepts(next, text => AMOUNT_DRAFT.test(text))) return;
    carry(field.edit(next));
  };
  const figure = amountInput(field.text, field.local, update);
  const localPresets = field.presets(usdcAvailable);
  const addMoney = useAddMoney(() => ({ ...field.carried, anonymous: anonymous ? "1" : "", tip: tipText, tipTyped }),
    usdcAmount !== null && usdcAvailable !== null ? usdcAmount + tipUnits - usdcAvailable : null);

  useEffect(() => {
    let active = true;
    const started = firstReads.current?.signedIn;
    if (firstReads.current) firstReads.current = { ...firstReads.current, signedIn: null };
    // A promise a Server Component passes as a prop arrives as React's own thenable, whose then() returns nothing: Promise.resolve adopts it into a real Promise before it is chained.
    void (started ? Promise.resolve(started).then(result => result ?? causeV1SignedInState()) : causeV1SignedInState()).then(result => {
      if (active) setAuth(result.ok && result.available ? result.signedIn ? "signedIn" : "signedOut" : "unavailable");
    }).catch(() => { if (active) setAuth("unavailable"); });
    return () => { active = false; };
  }, []);

  // Donate is gated like the prototype's: a guest gets Sign in first and comes back to this step.
  useEffect(() => {
    if (auth !== "signedOut") return;
    const next = step === "success" ? causeV2DonatePath(id, "success", { tx }) : causeV2DonatePath(id, "amount", { ...field.carried, anonymous });
    router.replace(`/signin?next=${encodeURIComponent(next)}`);
    // Only the auth result decides the gate; the amount is read once, when it is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  // The donor's @username names them on Donate's anonymity line and on Success; the account id keys this tab's markers.
  useEffect(() => {
    if (auth !== "signedIn") return;
    let active = true;
    const started = firstReads.current?.handle;
    if (firstReads.current) firstReads.current = { ...firstReads.current, handle: null };
    // A name claimed in the sheet meanwhile is kept if this (earlier) lookup answers without one.
    // The page's own answer is final only when it names one: Back can show a page from before a name was claimed.
    void Promise.resolve(started ?? null).then(name => name ?? myHandle()).then(name => { if (active) { setHandle(current => name ?? current); setHandleChecked(true); } })
      .catch(() => { if (active) setHandleChecked(true); });
    void sessionOwnerId().then(ownerId => {
      if (!active) return;
      owner.current = ownerId;
      // A tip whose outcome this tab never learned blocks another one to the same organizer (as on their profile).
      let marked = true;
      try { marked = sessionStorage.getItem(unresolvedTipKey(ownerId, organizerWallet)) !== null; } catch { /* Unreadable: no tip offered. */ }
      setTipMarked(marked);
    });
    return () => { active = false; };
  }, [auth, organizerWallet]);

  // Tips are offered only while the tips table and the saved reviews can be read (app/organizer-tip-actions.ts).
  useEffect(() => {
    if (!usdcCause || !organizerHandle || auth !== "signedIn" || step !== "amount") return;
    let active = true;
    const started = firstReads.current?.tips;
    if (firstReads.current) firstReads.current = { ...firstReads.current, tips: null };
    void (started ? Promise.resolve(started) : organizerTipsAvailable()).then(ready => { if (active) setTipsReady(ready === true); }).catch(() => { if (active) setTipsReady(false); });
    return () => { active = false; };
  }, [auth, organizerHandle, step, usdcCause]);

  /** A tip was chosen: its button takes the amount, with one small burst once the sheet over it is gone. */
  const addTip = useCallback((value: AmountCarried) => {
    setTipChosen(value);
    window.setTimeout(() => sparkAt(tipLine.current?.firstElementChild ?? null), TIP_SPARK_MS);
  }, []);

  // The web popup's tip dialog answers here (WebQuickDonate): the tip it chose, or "" for none.
  useEffect(() => {
    if (!inPopup) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; usd?: unknown; typed?: unknown } | null;
      if (!data || data.type !== DONATE_TIP_RESULT || typeof data.usd !== "string") return;
      if (data.usd === "") setTipChosen(NO_TIP_AMOUNT);
      else { const draft = donateTipDraft(data.usd); if (draft) addTip({ amount: draft.usd, typed: typeof data.typed === "string" ? data.typed : "" }); }
    };
    window.addEventListener("message", onMessage);
    // Opened again after Add money: the popup answers with the tip the form held then.
    window.parent.postMessage({ type: KEPT_FORM }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, [addTip, inPopup]);

  // A donation still confirming blocks a second one: the person is taken to its status instead.
  useEffect(() => {
    if (step === "success" || auth === "checking" || auth === "signedOut") return;
    if (auth === "unavailable") {
      const frameId = window.requestAnimationFrame(() => {
        setRecovery("blocked");
        setRecoveryError(t("Sign-in and donation status could not be verified. Try again before donating."));
      });
      return () => window.cancelAnimationFrame(frameId);
    }
    let active = true;
    const started = firstReads.current?.pending;
    if (firstReads.current) firstReads.current = { ...firstReads.current, pending: null };
    // A donation this tab sent whose answer never came (a reload) is read back first: confirmed or settling, it opens.
    const readPending = () => started ? Promise.resolve(started).then(result => result ?? causeV2ReadPendingOperation(id, "donate")) : causeV2ReadPendingOperation(id, "donate");
    void (async () => await readMarkedDonation(routeId) ?? readPending())().then(result => {
      if (!active) return;
      if (typeof result === "string") router.replace(causeV2DonatePath(id, "success", { tx: result }));
      else if (!result.ok) { setRecovery("blocked"); setRecoveryError(result.error); }
      else if (result.pending) router.replace(causeV2DonatePath(id, "success", { tx: result.pending.transactionHash }));
      else { setRecovery("ready"); setRecoveryError(""); }
    }).catch(() => { if (active) { setRecovery("blocked"); setRecoveryError(t("Donation status could not be verified. Try again before donating.")); } });
    return () => { active = false; };
  }, [auth, id, routeId, router, step, t]);
  const showConfirmed = useCallback((confirmed: DonationReceipt) => {
    setReceipt(confirmed); setReceiptState("confirmed");
    // The cause page opened next lists this confirmed donation even if it shows a copy from before it.
    try { confirmCauseV2Donation(sessionStorage, storageId, tx, { grossStroops: confirmed.grossStroops, amountUsd: confirmed.amountUsd }, new Date()); }
    catch { /* Storage blocked: the cause page's server read still lists it. */ }
  }, [storageId, tx]);

  /** Reads the receipt for this hash. Quiet when Thank you already shows Confirm's own receipt: only a confirmed answer is used. */
  const checkStatus = useCallback(async (quiet = false) => {
    if (!tx || statusLock.current) return;
    statusLock.current = true;
    if (!quiet) { setBusy(true); setReceiptError(""); setReceiptState("checking"); }
    try {
      const result = await causeV2CheckOperation(tx);
      if (result.ok) {
        // [C2] The receipt of this cause only: a v2-5 transaction is never shown under v3-5 (same campaign number).
        const confirmed = result.routeId === undefined || result.routeId === routeId ? readReceipt(result.receipt, campaign.id, tx) : null;
        if (confirmed) {
          showConfirmed(confirmed);
          // A donation this tab submitted while it was still settling counts once it confirms (lib/analytics).
          trackExpected(tx, "donate", donationParams(confirmed));
          // Confirmed only now: what was kept while it was still settling is from before it. Confirm's own answer does this itself.
          if (!quiet) void keepActivityAfterWrite(tx);
          // K15: a reload or another tab learns the stored choice here (Confirm in this tab already set it).
          if ("shown" in result && typeof result.shown === "boolean") { const shown = result.shown; setGaveAnonymously(current => current ?? !shown); }
        }
        else if (!quiet) { setReceiptState("unavailable"); setReceiptError(t("The confirmed donation receipt could not be read. Check its status again.")); }
      } else if (quiet) return;
      else if ("pending" in result) {
        // The status check answered: still settling, or a terminal failure on Stellar.
        setReceiptState(result.pending ? "pending" : "failed"); setReceiptError(t.text(result.error));
      } else if ("hash" in result && result.hash) { setReceiptState("failed"); setReceiptError(t.text(result.error)); }
      else { setReceiptState("unavailable"); setReceiptError(t.text(result.error)); }
    } catch {
      if (quiet) return;
      setReceiptState("unavailable");
      setReceiptError(t("Donation status could not be checked."));
    } finally { statusLock.current = false; if (!quiet) setBusy(false); }
  }, [campaign.id, routeId, showConfirmed, t, tx]);

  // Success opened by Confirm in this tab: its receipt was confirmed on Stellar before Confirm answered, so Thank you
  // shows it at once (with the name Donate knew) while the status read runs behind it. A reload, another tab, account
  // or cause finds nothing here and waits for the status read as before.
  useEffect(() => {
    if (step !== "success") return;
    let active = true;
    let saved: string | null = null;
    try { if (tx) { saved = sessionStorage.getItem(causeV2ReceiptKey(tx)); sessionStorage.removeItem(causeV2ReceiptKey(tx)); } }
    catch { /* Storage blocked: the status read decides. */ }
    void (saved ? sessionOwnerId() : Promise.resolve(null)).then(ownerId => {
      if (!active) return;
      const kept = readCauseV2SavedReceipt(saved, { ownerId, routeId });
      const confirmed = kept ? readReceipt(kept.receipt, campaign.id, tx) : null;
      if (kept && confirmed) {
        showConfirmed(confirmed);
        if (kept.handle) { setHandle(current => current ?? kept.handle); setHandleChecked(true); }
        setGaveAnonymously(kept.anonymous);
      }
      setFromConfirm(!!confirmed);
    });
    return () => { active = false; };
    // Read once, when Success opens for this hash.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, tx]);

  useEffect(() => {
    if (step !== "success" || auth !== "signedIn" || fromConfirm === null) return;
    if (!tx) {
      const frameId = window.requestAnimationFrame(() => { setReceiptState("unavailable"); setReceiptError(t("This donation link has no transaction to check.")); });
      return () => window.cancelAnimationFrame(frameId);
    }
    void Promise.resolve().then(() => checkStatus(fromConfirm));
  }, [auth, checkStatus, fromConfirm, step, t, tx]);

  const receiptSplit = receipt ? causeDonationCents(Math.round(Number(receipt.amountUsd) * 100), {
    gross: receipt.grossStroops, vault: receipt.vaultFeeStroops, salapi: receipt.salapiFeeStroops, organizer: receipt.organizerFeeStroops }) : null;
  const showSending = step === "amount" && !!sending && !!preview;
  const thanksRef = useRef<HTMLElement>(null);
  const thanks = step === "success" && receiptState === "confirmed" && !!receipt && !!receiptSplit;
  useCauseAhead(thanks && !inPopup, routeId, signal => readCauseV2(routeId, contractId, signal));
  useThanksFit(thanksRef, thanks && tip.state);
  const given = receiptSplit ? usdShort(receiptSplit.youPay) : "";
  // The gift card (owner decision 9 Dec 2026, mockup "Revamp Thank you"): the donor by name and photo, "gave $1" with the
  // amount in a chip, the cause, then the organizer and Salapi's 2% side by side. Share draws the same card at 9:16.
  // "Thank you, @name" with the name in blue: the sentence is split where the name goes.
  const thankYou = t("Thank you, @{name}", { name: "\u0000" }).split("@\u0000");
  const giftLine = handle ? t("gave {amount}", { amount: given }) : t("I gave {amount}", { amount: given });
  // K15 (Ariq, 20 Dec 2026, replacing the 9 Dec card): a gift given anonymously reads "Anonymous" with the heart on the card
  // and the poster, as everyone else sees it; only the greeting above keeps the donor's @username.
  const anon = !!handle && gaveAnonymously === true;
  const giftPoster = useCallback(() => receiptSplit ? drawGiftPoster({ cover, title: campaign.title, amount: given, amountLine: giftLine,
    destinationLine: t("to {title}", { title: campaign.title }),
    donor: !handle ? null : anon ? { name: t("Anonymous"), anonymous: true } : { name: `@${handle}`, photoUrl: ownPhoto },
    organizer: { label: t("Organized by"), name: organizer, photoUrl: organizerPhoto },
    fee: t("Gets 2% of this gift"),
  }) : Promise.resolve(null), [anon, campaign.title, cover, giftLine, given, handle, organizer, organizerPhoto, ownPhoto, receiptSplit, t]);

  /** One place prepares the donation, so a later option (how the donor appears in Activity) is one argument away. */
  const prepareDonation = (amountUsd: string) => causeV2PrepareDonation(id, amountUsd);

  const toSuccess = (hash: string, prepared: DonationPreview, confirmed?: unknown) => {
    // Submitted from this tab: Success counts it once its receipt confirms (once, if it was already counted).
    expectConversion(hash, "donate");
    // Confirm's own receipt, for Success to show at once (only for this account, cause and hash).
    if (confirmed && owner.current) {
      try { sessionStorage.setItem(causeV2ReceiptKey(hash), JSON.stringify({ ownerId: owner.current, routeId, handle, receipt: confirmed, anonymous: !showName })); }
      catch { /* Success reads the status instead. */ }
    }
    // How this donor chose to appear, for the cause page after Success confirms the receipt (lib/cause-v2-just-donated).
    try {
      if (owner.current) rememberCauseV2Donation(sessionStorage, { ownerId: owner.current, campaignId: storageId, transactionHash: hash,
        donor: showName ? `@${handle}` : null, grossStroops: prepared.amountStroops, amountUsd: prepared.amountUsd });
    } catch { /* Storage blocked: the cause page's server read still lists it. */ }
    setGaveAnonymously(!showName);
    // Success opens here: Confirm's receipt shows at once and the receipt kept above is read as the success route
    // would (a quiet status read follows); without one it checks the status. The address follows.
    const shown = confirmed && owner.current ? readReceipt(confirmed, campaign.id, hash) : null;
    if (shown) setReceipt(shown);
    setReceiptState(shown ? "confirmed" : "checking"); setReceiptError(""); setFromConfirm(null); setDoneTx(hash);
    replaceInPlace(causeV2DonatePath(id, "success", { tx: hash }));
  };

  /** This tab's marker for a tip whose outcome is not known yet (TipScreen's): kept before Confirm, cleared on an answer. */
  const markTip = (value: { intentId: string; hash: string | null } | null) => {
    try {
      const key = unresolvedTipKey(owner.current, organizerWallet);
      if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key);
    } catch { /* The screen still shows the tip's state. */ }
  };
  const tipError = (error: unknown) => t.text(balanceMessage(locale, moneyMessage(locale, typeof error === "string" ? error : "The tip could not be sent.")));

  /** Asks Stellar once how a submitted tip went; while that is not known it stays as it is. What became of an earlier tip is
   *  only ever said of that one: the new amount was not sent, and can be now. */
  const askTip = async (asked: Extract<TipPart, { hash: string; intentId: string }>) => {
    const { usd, intentId, hash } = asked;
    const result = await checkSubmittedOrganizerTip(intentId, hash).catch(() => null);
    if (!result || ("pending" in result && result.pending)) { setTip(asked); return; }
    markTip(null);
    if (asked.state === "earlier") setTip({ state: "failed", usd, error: t(result.ok ? "Your earlier tip went through. This {amount} tip was not sent."
      : "Your earlier tip was not sent. This {amount} tip was not sent either.", { amount: tipDollars(usd) }) });
    else setTip(result.ok ? { state: "sent", usd, hash } : { state: "failed", usd, error: tipError(result.error) });
  };

  /**
   * The extra tip (K1): its own Prepare → Confirm through the tip router, started only once the donation is confirmed (the
   * donation used the account's sequence number). The prepared tip must be the one chosen, to this organizer, or nothing
   * is sent. A lost answer leaves the marker, so neither this screen nor the organizer's profile offers another tip
   * before its outcome is known; the donation is never sent again.
   */
  const sendTip = async (usdText: string, passkey: PasskeyWindow | null) => {
    const draft = donateTipDraft(usdText);
    if (!draft || !organizerHandle || tipLock.current) { passkey?.close(); return; }
    tipLock.current = true;
    setTip({ state: "sending", usd: draft.usd });
    try {
      let prepared: Awaited<ReturnType<typeof prepareOrganizerTip>>;
      try { prepared = await prepareOrganizerTip(organizerHandle, { asset: "USDC", usd: draft.usd }, organizerWallet, tipShowName.current); }
      catch { passkey?.close(); setTip({ state: "failed", usd: draft.usd, error: tipError("The tip could not be prepared. Nothing was sent.") }); return; }
      if (!prepared.ok) {
        passkey?.close();
        const earlier = earlierSend(prepared), held = earlier && { intentId: earlier.receiptId, hash: earlier.hash };
        if (held) markTip(held);
        setTip(held ? { state: "earlier", usd: draft.usd, ...held } : { state: "failed", usd: draft.usd, error: tipError(prepared.error) });
        return;
      }
      // [C9] The prepared transfer must be the chosen one: USDC, the same amount, to this organizer.
      if (!("amountUnits" in prepared) || prepared.amountUnits !== draft.units.toString() || prepared.recipient !== organizerWallet) {
        passkey?.close();
        void cancelUsernameSend(prepared.intentId).catch(() => undefined);
        setTip({ state: "failed", usd: draft.usd, error: t("The prepared tip does not match this screen. Nothing was sent.") });
        return;
      }
      if (passkey) {
        const outcome = await passkey.approve(prepared.intentId).wait();
        if (outcome !== "signed") { setTip({ state: "failed", usd: draft.usd, error: t.text(passkeyApprovalMessage(outcome)) }); return; }
      }
      markTip({ intentId: prepared.intentId, hash: null });
      let result: Awaited<ReturnType<typeof confirmOrganizerTip>>;
      try { result = await confirmOrganizerTip(prepared.intentId, "USDC", organizerWallet, prepared.showUsername).finally(invalidateMoneyReads); }
      catch { setTip({ state: "unknown", usd: draft.usd }); return; }
      if (result.ok) {
        markTip(null);
        setTip({ state: "sent", usd: draft.usd, hash: result.hash });
        void keepActivityAfterWrite(result.hash);
        // Listed on the organizer's profile at once for this account, as the tipper chose to appear (lib/organizer-tip.ts).
        if (owner.current) rememberOrganizerTip(window.sessionStorage, { intentId: prepared.intentId, ownerId: owner.current, organizerWallet,
          transactionHash: result.hash, tipId: result.tipId, tipper: prepared.showUsername && handle ? { username: handle, wallet: prepared.sender } : null,
          asset: "USDC", amountUnits: prepared.amountUnits, confirmedAt: new Date().toISOString(),
          organizerUnits: "routed" in result && result.routed === true ? tipRouterSplit(BigInt(prepared.amountUnits)).organizer.toString() : null });
        return;
      }
      const hash = "hash" in result && typeof result.hash === "string" && /^[a-f0-9]{64}$/.test(result.hash) ? result.hash : null;
      if (hash && "pending" in result && result.pending === true) {
        markTip({ intentId: prepared.intentId, hash });
        // A Confirm sent again for a tip already submitted answers with that submission (app/actions.ts
        // earlierSendSubmission): Stellar is asked once at once, so a tip that went through reads as sent.
        await askTip({ state: "pending", usd: draft.usd, intentId: prepared.intentId, hash });
        return;
      }
      // Pending with no hash (its status could not be read): it may have gone, so it is never offered again here.
      if ("pending" in result && result.pending === true) { setTip({ state: "unknown", usd: draft.usd }); return; }
      markTip(null);
      setTip({ state: "failed", usd: draft.usd, error: tipError(result.error) });
    } finally { tipLock.current = false; }
  };

  /** A tip that answered "pending" is only ever checked, never sent again, until Stellar says how it went. */
  const checkTip = async () => {
    if ((tip.state !== "pending" && tip.state !== "earlier") || tipLock.current) return;
    tipLock.current = true; setTipBusy(true);
    try { await askTip(tip); }
    finally { tipLock.current = false; setTipBusy(false); }
  };

  /** Confirms the prepared donation (the Sending screen shows while Stellar answers) and then sends its tip, if any. */
  const send = async (prepared: DonationPreview, tipUsd: string, passkey: PasskeyWindow | null) => {
    setPreview(prepared); setSending("sending");
    slowTimer.current = window.setTimeout(() => setSending(current => current && "slow"), 15_000);
    // A donation still settling holds its tip: nothing is sent for the tip until the donation is known (K1).
    const settling = (hash: string) => { toSuccess(hash, prepared); if (tipUsd) setTip({ state: "held", usd: tipUsd }); };
    /** Confirm's answer, or the read-back of what its review did: a receipt opens Thank you, a hash still settling its status. */
    const answer = async (result: DonationAnswer) => {
      if (result.ok) {
        trackOnce(result.hash, "donate", donationParams(result)); toSuccess(result.hash, prepared, result); void keepActivityAfterWrite(result.hash);
        // A passkey wallet approves each payment in a window opened by a tap, so its tip waits for its own Send tip.
        if (tipUsd && passkey) setTip({ state: "held", usd: tipUsd });
        else if (tipUsd) void sendTip(tipUsd, null);
        return;
      }
      // Rejected because a USDC line, the USDC amount or the XLM fee no longer fits: nothing moved, so no receipt.
      if (isUsdcShortfall(result)) { setPreview(null); setServerUsdcShortfall({ amount: field.text, ...usdcFigures(result) }); return; }
      // Rejected for the balance: nothing moved, so this is not a receipt. Say why here, with the limit and Add money.
      if (isInsufficientBalance(result)) { setPreview(null); setServerShortfall({ amount: field.text, ...figures(result) }); return; }
      // Only a submission still being confirmed has a receipt to follow. A rejected or failed one (tx_insufficient_fee,
      // a trapped call…) moved nothing: it stays on Donate and says why, and never opens Success.
      const sent = "hash" in result ? result.hash : null;
      const hash = typeof sent === "string" && /^[a-f0-9]{64}$/.test(sent) ? sent : null;
      if (hash && "pending" in result && result.pending === true) { settling(hash); return; }
      if (hash) { setPreview(null); setRecoveryError(t.text(balanceMessage(locale, result.error))); return; }
      // Refused before submission (the intent expired or was cancelled): nothing is pending, so Donate prepares a fresh one
      // on the next tap; one that is pending after all opens its status.
      const pending = await causeV2ReadPendingOperation(id, "donate");
      if (pending.ok && pending.pending) settling(pending.pending.transactionHash);
      else { setPreview(null); setRecoveryError(t.text(balanceMessage(locale, result.error))); }
    };
    try {
      // A passkey wallet approves on wallet.salapi.app first, in the window Donate's tap opened (lib/passkey-approval.ts).
      if (passkey) {
        const approval = passkey.approve(prepared.intentId);
        const outcome = await approval.wait();
        if (outcome !== "signed") { setPreview(null); setRecoveryError(t.text(passkeyApprovalMessage(outcome))); return; }
      }
      // Kept until an answer says what this review did: a lost answer or a reload reads it back before Donate is offered.
      markDonating(routeId, prepared.intentId);
      const result = await causeV2ConfirmDonation(prepared.intentId, tipShowName.current).finally(invalidateMoneyReads);
      // An answer that cannot say what happened (its status read failed) keeps the marker and holds Donate until it can.
      if (!result.ok && "pending" in result && result.pending === true && !result.hash) {
        setPreview(null); setRecovery("blocked"); setRecoveryError(t.text(result.error)); return;
      }
      markDonating(routeId, null);
      await answer(result);
    } catch {
      // The answer was lost on the way: what this review did is read back (never sent again), else any pending donation.
      const earlier = await causeV2CheckDonation(prepared.intentId).catch(() => null);
      if (earlier?.ok && earlier.donation) { markDonating(routeId, null); await answer(earlier.donation); return; }
      const pending = await causeV2ReadPendingOperation(id, "donate").catch(() => null);
      if (pending?.ok && pending.pending) { markDonating(routeId, null); settling(pending.pending.transactionHash); }
      else { setPreview(null); setRecovery("blocked"); setRecoveryError(t("Donation status could not be verified. Check it before trying again.")); }
    } finally {
      window.clearTimeout(slowTimer.current); setSending("");
      actionLock.current = false; setBusy(false); field.release();
    }
  };

  /**
   * Donate (K2): prepares the amount on screen and confirms it at once. The balance must hold the donation and the tip
   * first; the prepared intent must carry the same dollars and the same split as the rows above, or it is cancelled and
   * nothing is sent. The amount, the tip and the anonymity choice are read once, at this tap.
   */
  const donate = async () => {
    if (tooSmall || busy || actionLock.current || recovery !== "ready" || auth !== "signedIn" || short || insufficient || usdcBlocked
      || cents === null || handlePending || checking || claiming || tipOpen) return;
    if (spending.status !== "ready") { setRecoveryError(t("Your available Testnet XLM balance could not be confirmed. Try again before donating.")); return; }
    if (usdcCause && !usdcLine) { setRecoveryError(balanceMessage(locale, USDC_BALANCE_MESSAGES.unavailable)); return; }
    // The dollars on screen, once their rate is fresh; else the next tap, on the new figures. From here on no rate is read.
    if (field.settle() === null) return;
    field.hold();
    const tipUsd = tipDraft?.usd ?? "";
    tipShowName.current = showName;
    // Opened in this tap, before any await (a window opened later is blocked); pointed at the donation once it is prepared.
    const passkey = openPasskeyApproval();
    actionLock.current = true; setBusy(true); setRecoveryError("");
    let prepared: DonationPreview | null = null;
    try {
      const result = await prepareDonation((cents / 100).toFixed(2));
      if (!result.ok) {
        // A USDC answer names the asset that is short (USDC for the amount, XLM for the fee), with its own limit.
        if (isUsdcShortfall(result)) { setServerUsdcShortfall({ amount: field.text, ...usdcFigures(result) }); spending.refresh(); }
        // The server's check includes the network fee: its answer, with its limit, goes under the amount.
        else if (isInsufficientBalance(result)) { setServerShortfall({ amount: field.text, ...figures(result) }); spending.refresh(); }
        else setRecoveryError(t.text(balanceMessage(locale, result.error)));
        return;
      }
      if (!preparedDonationMatches(result, { cents, organizerFeeBps, usdc: usdcCause })) {
        void causeV2CancelDonation(result.intentId).catch(() => undefined);
        setRecoveryError(t("The prepared donation does not match this screen. Nothing was sent."));
        spending.refresh();
        return;
      }
      prepared = result;
    } catch {
      setRecoveryError(balanceMessage(locale, BALANCE_MESSAGES.connection));
    } finally { if (!prepared) { passkey?.close(); actionLock.current = false; setBusy(false); field.release(); } }
    if (prepared) await send(prepared, tipUsd, passkey);
  };

  /** The tip's amount: a sheet on the phone, a dialog over the web version's Donate popup (it answers in a message). */
  const openTip = () => {
    if (busy || !organizerHandle) return;
    if (inPopup && window.parent !== window) {
      window.parent.postMessage({ type: DONATE_TIP_OPEN, handle: organizerHandle, initial: tipDraft?.usd ?? "", typed: tipTyped || field.unit, photoUrl: organizerPhoto },
        window.location.origin);
      return;
    }
    setTipOpen(true);
  };

  const openClaim = () => { claimBusy.current = false; setClaiming(true); };
  /** The claim sheet closes: with the registry's name (the box keeps its state), or with nothing (still Anonymous). */
  const endClaim = (name: string | null) => {
    setClaiming(false);
    if (name) { setHandle(name); setHandleChecked(true); }
    // Focus goes back to a control still on Donate: the Claim link is gone once there is a name.
    if (name) window.requestAnimationFrame(() => document.getElementById("cause-v2-show-username")?.focus({ preventScroll: true }));
  };
  const closeClaim = () => { if (!claimBusy.current) endClaim(null); };

  // Back on Donate (or a cold donate link) returns to this cause, never to the catalog (prototype `useBack`).
  const header = (title: string, sub?: string, onBack: () => void = backToCause) => <header className={styles.header}>
    <button type="button" aria-label={t("Back")} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <div className={styles.headerText}><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>
  </header>;

  // The web version on a computer (Ariq, 22 Dec 2026): the cause's photo on the left, this step on the right.
  const sides = web ? { "data-donate": "", "data-one-page": "", "data-web-wide": "", "data-web-donate": "" } : null;
  const causeSide = web ? <WebDonateCause routeId={routeId} campaign={campaign} cover={cover} place={display?.place} usdc={usdcCause} now={now} open={fundingOpen && !archived} /> : null;

  // A donate link outlives the cause's state: an ended or paused cause says so here, with the way back.
  if (step !== "success" && !fundingOpen) return <div className={styles.screen} data-testid="cause-v2-donate-closed" {...sides}>
    {causeSide}
    {header(t("Donate"))}
    <section className={source.middle} style={{ padding: "40px 4px" }}>
      <h2>{paused ? t("Donations are paused") : t("This cause has ended")}</h2>
      <p>{!paused ? t("It no longer takes donations.") : held ? t(CAUSE_HELD) : t("The organizer isn't taking donations right now.")}</p>
      <div className={source.middleAction}><button type="button" onClick={toCause} className={`${source.btn} ${source.btnPrimary}`}>{t("View cause")}</button></div>
    </section>
  </div>;

  // [C1] This viewer's new gifts go to current causes (a preview owner, or everyone once USDC is the default): the
  // archive keeps its record, refunds and payouts, but takes no gift. Never shown while the USDC rollout is off.
  if (step !== "success" && archived) return <div className={styles.screen} data-testid="cause-v2-donate-archived" {...sides}>
    {causeSide}
    {header(t("Donate"))}
    <section className={source.middle} style={{ padding: "40px 4px" }}>
      <h2>{t("This cause is archived")}</h2>
      <p>{t("It ran on an earlier Testnet contract. New gifts go to current causes.")}</p>
      <div className={source.middleAction}><button type="button" onClick={toCause} className={`${source.btn} ${source.btnPrimary}`}>{t("View cause")}</button></div>
    </section>
  </div>;

  const form = step === "amount" && !showSending && !usdcBlocked && !short;
  const donateOff = tooSmall || insufficient || busy || recovery !== "ready" || auth !== "signedIn" || spending.status !== "ready" || (usdcCause && !usdcLine) || handlePending || checking;
  // On a computer the form sits beside the cause with its bar right under it. Sending and Thank you keep the phone column.
  const webSide = web && step === "amount" && !showSending;
  const infoButton = (key: DonorFeeInfoKey, label: string) => <span className={styles.slot}><button type="button" className={styles.info}
    aria-label={label} aria-haspopup="dialog" onClick={() => setInfo(key)}><RiInformationFill size={18} aria-hidden="true" /></button></span>;
  // "incl. $1.50 tip" with the tip's amount in blue: the sentence is split where the amount goes.
  const withTip = t("incl. {amount} tip", { amount: "\u0000" }).split("\u0000");
  const money = (value: number) => <MoneyFlow value={usd(value)} animated={!typing} />;
  // Typed in rupiah, peso or dong, the balance reads in it too, then in dollars, as on Send.
  const localBalance = usdcLine && field.local ? field.available(usdcLine.availableUnits) : null;
  const balanceValue = (auth === "signedIn" || auth === "checking") && spending.status === "loading" && !checking ? t("Checking your wallet…")
    : spending.status === "unavailable" ? t("Balance unavailable")
      : usdcCause ? usdcLine ? <MoneyLine line={MONEY_SLOT} value={localBalance ?? formatUsdcAvailable(usdcLine.availableUnits)} checking={checking} /> : t("Balance unavailable")
        : balanceCents !== null ? <MoneyLine line={MONEY_SLOT} value={usd(balanceCents)} checking={checking} />
          : availableStroops !== null ? <MoneyLine line={MONEY_SLOT} value={`${formatXlmDisplay(availableStroops)} XLM`} checking={checking} /> : null;
  const tipAmount = tip.state === "none" ? "" : tipDollars(tip.usd);

  return <>
    <div className={`${styles.screen} ${showSending ? styles.sendingScreen : step === "success" ? styles.successScreen : form ? styles.donate : ""}`}
      data-testid={`cause-v2-donate-${showSending ? "sending" : step}`} data-one-page={showSending ? undefined : ""} data-donate=""
      data-web-wide={webSide ? "" : undefined} data-web-donate={webSide ? "" : undefined}>
      {webSide && causeSide}
      {step === "amount" && !showSending && header(t("Donate"), campaign.title)}

      {/* Figma 48a: "Powered by Stellar" leads; no header, no back and no button. Thank you or the status replaces it. */}
      {showSending && preview && <>
        <div className={styles.sendingTop}><PoweredBy /></div>
        <section className={styles.sendingState} role="status" aria-live="polite" aria-atomic="true">
          <SendingMark />
          <h1>{sending === "slow" ? t("Still sending to Stellar") : t("Sending {amount} to {title}", { amount: usdShort(amountCents(preview.amountUsd) ?? 0), title: campaign.title })}</h1>
          <p>{sending === "slow" ? t("This is taking longer than usual. Keep this page open and don’t donate again.") : t("Keep this page open.")}</p>
          <SendingDots />
        </section>
      </>}

      {step === "amount" && !showSending && <>
        {usdcBlocked ? <section className={styles.empty} data-testid="cause-v2-usdc-blocked">
          {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's empty wallet drawing */}
          <img src="/illustrations/empty-wallet.png" onLoad={noWait} width={128} height={128} alt="" />
          <h2>{t("Enable USDC to give to this cause")}</h2>
          <p>{usdcLine?.trustline ? balanceText(locale, USDC_BALANCE_MESSAGES.unauthorized)
            : t("This cause takes Testnet USDC. Enable USDC for your wallet, then come back to donate.")}</p>
        </section> : short ? <section className={styles.empty} data-testid="cause-v2-low-balance">
          {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's empty wallet drawing */}
          <img src="/illustrations/empty-wallet.png" onLoad={noWait} width={128} height={128} alt="" />
          <h2>{(usdcCause ? usdcAvailable === 0n : BigInt(availableStroops ?? "0") === 0n) ? t("Your wallet is empty") : t("Your balance is under $1")}</h2>
          <p>{(usdcCause ? usdcAvailable === 0n : BigInt(availableStroops ?? "0") === 0n) ? t("Add money to donate to this cause.") : t("Donations start at $1. Add money to give to this cause.")}</p>
        </section> : <>
          <section className={styles.amountCard}>
            <label htmlFor="cause-donation-amount">{t("Amount · USD").replace("USD", field.code)}</label>
            {/* A quick amount rolls the big figure; while the field has focus it shows its own text (as AmountCard). */}
            <AmountTapArea className={styles.amountInput} {...figure.row}><span>{field.symbol}</span><div className={styles.field} data-rolling={typing ? undefined : ""}>
              <input id="cause-donation-amount" data-testid="cause-v2-donation-amount"
                inputMode="decimal" autoComplete="off" placeholder="0" {...figure.field} {...amountGo(donateOff ? null : toDonateTotal)} readOnly={busy}
                aria-invalid={(amount !== "" && (tooSmall || insufficient)) || undefined}
                onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
              {!typing && <div className={styles.roll} data-empty={field.text === "" ? "" : undefined} aria-hidden="true"><MoneyFlow value={figure.shown || "0"} point={figure.point} /></div>}
            </div></AmountTapArea>
            <p>{cents && cents > 0 && price ? `≈ ${(cents / 100 / price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} XLM` : ""}</p>
            <TypeInRow typed={field} units={usdcAmount} typing={typing} disabled={busy} onFlip={() => carry(field.flip())} />
            {amount !== "" && (tooSmall || insufficient) && <small className={styles.error} role="status"
              data-shortfall={usdcCause ? usdcGap?.reason : shortfall?.reason}>{insufficient && usdcGap ? usdcLineFor(usdcGap) : insufficient && shortfall
              ? lineFor(shortfall) : field.minimum(t("Enter $1 or more."))}</small>}
            {amount !== "" && insufficient && <button type="button" className={styles.v1Link} onClick={addMoney}>{t("Add money")}</button>}
            <div className={styles.presets} data-local={localPresets ? "" : undefined}>{localPresets ? localPresets.map(({ label, text, off }) => <button type="button" key={text}
              aria-pressed={field.text === text} disabled={busy || off} onClick={() => update(text)}>{label}</button>)
              : PRESETS.map(value => <button type="button" key={value} aria-pressed={cents === value}
                disabled={busy || presetOff(value)} onClick={() => update(String(value / 100))}>{usdShort(value)}</button>)}</div>
            {/* R8/R9: the balance is one small line under the quick amounts (the Pay from card is gone). */}
            <p className={styles.balanceLine} data-local={localBalance ? "" : undefined} data-testid="cause-v2-balance"><RiWallet3Line size={16} aria-hidden="true" />
              <span>{t("Salapi balance")}</span>{balanceValue && <strong>{balanceValue}</strong>}
              {localBalance && usdcLine && <span>· <MoneyFlow value={formatUsdcAvailable(usdcLine.availableUnits)} checking={checking} /></span>}</p>
          </section>

          {/* K2: every fee at entry, in the live Review's rows, each with its "i". The organizer's fee carries the tip (K1). */}
          <section className={styles.breakdown} data-testid="cause-v2-donate-fees">
            <div className={styles.row} data-tall={tipSlot ? "" : undefined}>
              {/* The organizer's public photo (the same lookup as the cause page's organizer row); initials while it loads or without one. */}
              <span className={styles.person} aria-hidden="true" data-testid="cause-v2-review-organizer-avatar">{organizerPhoto
                ? <AccountAvatar name={organizer.replace(/^@/, "")} photoUrl={organizerPhoto} size={40} alt="" />
                : organizer.startsWith("@") ? organizer.slice(1, 3).toUpperCase() : organizer.slice(0, 2)}</span>
              <span className={styles.rowMain}><span className={styles.rowName}><strong>{organizer}</strong></span>
                <small>{organizerFeeBps > 0 ? t("Organizer fee") : t("No organizer fee")}</small>
                {tipSlot && <span ref={tipLine} className={styles.tipLine}>
                  {tipNote ? <span className={`${styles.tipPill} sl-arrive`} data-note="" data-testid="cause-v2-tip-note">{tipNote}</span> : tipDraft ? <>
                    <button type="button" className={styles.tipPill} data-added="" data-testid="cause-v2-tip-pill" aria-haspopup="dialog" disabled={busy}
                      onClick={openTip}><RiHeartFill size={16} aria-hidden="true" />{t("Extra tip {amount}", { amount: usdShort(tipCents) })}</button>
                    <button type="button" className={styles.tipEdit} aria-haspopup="dialog" disabled={busy} onClick={openTip}>{t("Edit")}</button>
                  </> : <button type="button" className={styles.tipPill} data-testid="cause-v2-tip-pill" aria-haspopup="dialog" disabled={busy || !tipOffered}
                    onClick={openTip}><RiHeartLine size={16} aria-hidden="true" />{t("Add an extra tip")}</button>}
                </span>}
              </span>
              <strong className={styles.value}>{money(split?.organizerFee ?? 0)}{organizerFeeBps > 0 && shares && <small>{shares.organizer}</small>}</strong>
              {infoButton("organizer", t("What is the organizer fee?"))}
              {tipDraft && organizerHandle && <TipSplitLine t={t} handle={organizerHandle} units={tipUnits} className={styles.tipSplit} />}
            </div>
            <div className={styles.row}><span className={`${styles.rowIcon} ${styles.platformIcon}`} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
              <img src="/salapi-mark-prototype.svg" onLoad={noWait} width={28} height={28} alt="" /></span>
              <span className={styles.rowMain}><strong>Salapi</strong><small>{tipDraft ? t("Platform fee on your donation") : t("Platform fee")}</small></span>
              <strong className={styles.value}>{money(split?.salapi ?? 0)}{shares && <small>{shares.salapi}</small>}</strong>
              {infoButton("platform", t("What is the platform fee?"))}</div>
          </section>
          <section className={`${styles.breakdown} ${styles.causeReceives}`}><div className={styles.row}>
            <span className={`${styles.rowIcon} ${styles.receiveIcon}`} aria-hidden="true"><RiHandHeartLine size={22} /></span>
            <span className={styles.rowMain}><strong>{t("Cause receives")}</strong><small>{t("Arrives instantly.")}</small></span>
            <strong className={styles.value}>{money(split?.campaignReceives ?? 0)}{shares && <small>{shares.cause}</small>}</strong>
            {infoButton("cause", t("What does the cause receive?"))}
          </div></section>
          {/* Sign-in that cannot be verified leaves nothing to choose (Donate is off): its alert takes this row's place. */}
          {auth !== "unavailable" && <div className={styles.showName} data-testid="cause-v2-show-username">
            <input id="cause-v2-show-username" type="checkbox" checked={anonymous} disabled={!handle || busy || handlePending}
              aria-describedby="cause-v2-show-username-state" onChange={event => { setAnonymous(event.target.checked); carry(field.carried, event.target.checked); }} />
            <span><label htmlFor="cause-v2-show-username"><strong>{t("Donate anonymously")}</strong></label>
              {/* R9: the box says what it does; the web popup keeps it to one small line. Ticked, the cause's activity lists
                  the gift (and the tip) as "Anonymous" with no name or photo. */}
              <small id="cause-v2-show-username-state" role="status">{handle ? inPopup ? `· ${t("hide my name and photo")}` : t("Hide my name and photo.")
                : handlePending && !handleChecked ? t("Checking your username…") : <>{t("You appear as Anonymous.")}{" "}
                <button type="button" id="cause-v2-claim-username" className={styles.claimLink} data-testid="cause-v2-claim-username" aria-haspopup="dialog"
                  disabled={busy} onClick={openClaim}>{t("Claim a username to show it.")}</button></>}</small>
              {/* On a computer the bar is right under this line: while the name is still read, its longest answer holds the height. */}
              {webSide && donor?.handle === undefined && <small className={styles.lineRoom} data-web-only="" aria-hidden="true">{t("You appear as Anonymous.")} {t("Claim a username to show it.")}</small>}</span>
          </div>}
        </>}
        {spending.status === "unavailable" && auth === "signedIn" && <p className={styles.error} role="alert">
          {t("Your balance could not be verified.")} <button type="button" className={styles.v1Link} onClick={spending.refresh}>{t("Try again")}</button></p>}
        {recoveryError && <p className={styles.error} role="alert">{recoveryError}</p>}
        {webSide && <div ref={setWebDock} className={styles.webDock} />}
      </>}

      {step === "success" && <section key={thanks ? "thanks" : "status"} ref={thanksRef} className={styles.success} data-testid="cause-v2-donation-status">
        {thanks && receipt && receiptSplit ? <>
          <ThanksBadge />
          <h2>{handle ? <>{thankYou[0]}<span className={styles.thanksName} data-long={handle.length > 26 ? "" : undefined}>@{handle}</span>{thankYou[1]}</> : t("Thank you")}</h2>
          <p>{t("Your gift is on its way. Share it and bring one more person along.")}</p>
          {anon && <p className={styles.anonBadge} data-testid="cause-v2-anon-badge"><RiLockLine size={14} aria-hidden="true" />{anonymousWords(t("Given anonymously · others see Anonymous"))}</p>}
          <figure className={styles.gift}>
            <div className={styles.giftPhoto} data-bare={cover ? undefined : ""} aria-hidden="true">
              {cover && <MediaImg src={cover} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} />}
              {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
              <span className={styles.giftBrand}><img src="/salapi-mark-prototype.svg" alt="" width={24} height={24} />Salapi</span>
              {handle && <span className={styles.giftAvatar}>{anon ? <span className={styles.giftHeart}><RiHeart3Fill size={16} /></span>
                : <AccountAvatar name={handle} photoUrl={ownPhoto} size={40} alt="" />}</span>}
            </div>
            <figcaption className={styles.giftBody}>
              {handle && <p className={styles.giftName}>{anon ? t("Anonymous") : `@${handle}`}</p>}
              <p className={styles.giftAmount}>{withChip(giftLine, given, styles.giftChip)}</p>
              <p className={styles.giftTitle}>{t("to {title}", { title: campaign.title })}</p>
              <div className={styles.giftFoot}>
                {/* Owner decisions (9 and 25 Dec 2026): a larger organizer photo, then Salapi's mark at the same size with its one
                    fee of 2%. The poster draws the same (lib/cause-gift-poster.ts). */}
                <div><small>{t("Organized by")}</small><span><AccountAvatar name={organizer.replace(/^@/, "")} photoUrl={organizerPhoto} size={28} alt="" /><b>{organizer}</b><PersonLink handle={organizerHandle} photo={36} /></span></div>
                {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
                <div><small>Salapi</small><span><img src="/salapi-mark-prototype.svg" alt="" width={28} height={28} /><b>{t("Gets 2% of this gift")}</b></span></div>
              </div>
            </figcaption>
          </figure>
          {/* Donor comments (Ariq, 17 Dec 2026, option C): Add a comment on this very gift opens a sheet; posted, the comment
              shows here under the gift. Done may skip it, and a save that fails leaves the gift confirmed. Since 19 Dec
              (K4 option B) it is a card right under the gift, as the approved board draws it. An organizer has none on their own cause. */}
          {!ownCause && <CauseDonorCommentButton routeId={routeId} transactionHash={tx} check={!doneTx} card onView={toCause} className={styles.successComment}
            who={{ handle, photoUrl: ownPhoto, anonymous: gaveAnonymously ?? undefined }} />}
          <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar")}</a>
          {/* K1: the tip is its own payment, so it has its own line. A tip that was not sent may be sent alone; one that is
              still confirming is only checked; one whose answer was lost offers nothing. The donation is never sent again. */}
          {tip.state !== "none" && <Guarded step={tip.state} className={styles.tipStatus} data-testid="cause-v2-tip-status" data-state={tip.state} role="status"
            data-tip-sending={tip.state === "sending" || tipBusy ? "" : undefined}>
            <span className={styles.tipIcon} data-tone={tip.state === "sent" ? "done" : tip.state === "sending" ? "busy" : "wait"} aria-hidden="true">
              {tip.state === "sent" ? <RiCheckboxCircleFill size={20} /> : tip.state === "sending" ? <RiLoader4Line size={20} className="sl-spin" />
                : tip.state === "failed" ? <RiCloseCircleFill size={20} /> : <RiTimeLine size={20} />}</span>
            <span className={styles.tipText}>
              <strong>{tip.state === "sent" ? t("Tip sent") : tip.state === "sending" ? t("Sending your {amount} tip…", { amount: tipAmount })
                : tip.state === "pending" || tip.state === "unknown" ? t("Tip status unknown") : t("Tip not sent")}</strong>
              {tip.state === "sent" ? <TipSplitLine t={t} handle={organizerHandle ?? ""} units={donateTipDraft(tip.usd)?.units ?? 0n} />
                : <small>{tip.state === "sending" ? t("Your donation went through.")
                  : tip.state === "pending" ? t("It may still be confirming. Check it before tipping again.")
                    : tip.state === "unknown" ? t("Its status is unknown. Check your Activity before tipping again.")
                      : tip.state === "held" ? t("Your donation is confirmed. The {amount} tip was not sent yet.", { amount: tipAmount })
                        : tip.state === "earlier" ? t("An earlier tip is still being checked. This {amount} tip was not sent.", { amount: tipAmount })
                        : tip.error}</small>}
            </span>
            {(tip.state === "failed" || tip.state === "held") && <button type="button" className={styles.tipAction} data-testid="cause-v2-tip-retry"
              onClick={() => void sendTip(tip.usd, openPasskeyApproval())}>{t("Send tip")}</button>}
            {(tip.state === "pending" || tip.state === "earlier") && <button type="button" className={styles.tipAction} data-testid="cause-v2-tip-check" disabled={tipBusy}
              aria-busy={tipBusy || undefined} onClick={() => void checkTip()}>{tipBusy ? t("Checking…") : tip.state === "earlier" ? t("Check earlier tip") : t("Check tip")}</button>}
          </Guarded>}
          {/* Sharing with many people (Gemini doodle, owner 9 Dec 2026), centred in the room between the link and the bar. */}
          <div className={styles.successDoodle} aria-hidden="true" data-give="">
            {/* eslint-disable-next-line @next/next/no-img-element -- light art */}
            <img className={styles.lightArt} src="/prototype-causes/doodle-share.png" alt="" width={720} height={405} loading="lazy" />
            {/* eslint-disable-next-line @next/next/no-img-element -- dark art */}
            <img className={styles.darkArt} src="/prototype-causes/doodle-share-dark.png" alt="" width={720} height={405} loading="lazy" />
          </div>
        </> : <>
          <div className={styles.checkCircle} data-tone={receiptState === "failed" ? "failed" : "pending"} aria-hidden="true">
            {receiptState === "failed" ? <RiCloseCircleFill size={32} /> : <RiTimeLine size={32} />}</div>
          <h2>{receiptState === "pending" ? t("Donation is confirming") : receiptState === "failed" ? t("Donation not confirmed") : t("Checking donation")}</h2>
          <p>{receiptState === "pending" ? t("The transaction may still be settling. Do not submit another donation.")
            : receiptState === "failed" ? t("The transaction failed on Stellar. No donation was confirmed.") : t("Check the transaction status before trying again.")}</p>
          {receiptError && <p role="status">{receiptError}</p>}
          {/* A tip held for a donation still settling (K1): nothing was sent for it. */}
          {tip.state === "held" && <p className={styles.tipHeld} data-testid="cause-v2-tip-held">{t("Your {amount} tip is not sent. You can send it once the donation confirms.", { amount: tipAmount })}</p>}
          {tx && <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar Testnet")}</a>}
        </>}
      </section>}
    </div>

    {/* R8/R9: the bottom panel says what this tap pays, the tip included, above a Donate button as wide as the panel. */}
    {frame && form && createPortal(<Guarded on={!info && !tipOpen && !claiming} className={`${source.ctaBar} ${styles.payPanel}`} data-solo="" data-pay="">
      <div id={DONATE_TOTAL} className={styles.payTotal} tabIndex={-1}>
        <span><strong>{t("You pay")}</strong><small>{tipDraft ? <>{withTip[0]}<em>{usdShort(tipCents)}</em>{withTip[1]}</> : t("From Salapi balance")}</small></span>
        <YouPay testId="cause-v2-you-pay" value={money(totalCents)} field={field} cents={totalCents} typing={typing} />
      </div>
      <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-confirm-donation"
        disabled={donateOff}
        aria-busy={busy || undefined} onClick={() => void donate()}>{busy ? t("Preparing…") : t("Donate")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>
    </Guarded>, webDock ?? frame)}

    {frame && !showSending && !form && createPortal(<div className={source.ctaBar} data-solo="">
      {step === "amount" ? usdcBlocked ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-enable-usdc"
        onClick={() => router.push(ENABLE_USDC_HREF)}>{t("Enable USDC")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
        : <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={addMoney}>{t("Add money")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
        : receiptState === "confirmed" && receipt ? <>
          <button type="button" className={`${source.btn} ${source.btnSecondary}`} onClick={() => setSharing(true)}>
            <RiShareLine size={18} aria-hidden="true" /> {t("Share")}</button>
          <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-donation-done" onClick={toCause}>{t("Done")}</button>
        </> : receiptState === "failed" ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={() => exitFlow(FLOW_EXITS.donateAmount(id, causeV2DonatePath(id, "amount")))}>{t("Try again")}</button>
          : !tx ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={toCause}>{t("Back to cause")}</button>
            : <button type="button" className={`${source.btn} ${source.btnPrimary}`} disabled={busy || auth !== "signedIn"} aria-busy={busy || undefined} onClick={() => void checkStatus()}>
              {busy ? t("Checking…") : t("Check status")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>}
    </div>, webDock ?? frame)}

    <DonorFeeInfo open={info} onClose={() => setInfo(null)} inStages={campaign.config.recurring && campaign.stages.length > 1} />

    {/* K1 on a phone: the tip's amount in a bottom sheet over Donate (the web popup opens its own dialog, see openTip). */}
    <CauseSheet open={tipOpen} onClose={() => setTipOpen(false)} title={t("Add an extra tip")} closeLabel={t("Close")} bare>
      {organizerHandle && <DonateTipBody t={t} handle={organizerHandle} photoUrl={organizerPhoto} initial={tipDraft?.usd ?? ""} typed={tipTyped || field.unit}
        onAdd={value => { addTip(value); setTipOpen(false); }} onNoTip={() => { setTipChosen(NO_TIP_AMOUNT); setTipOpen(false); }} onClose={() => setTipOpen(false)} />}
    </CauseSheet>

    {/* The app's own claim form (/username), in place: a claim brings the new name and leaves "Donate anonymously" as it
        was; Cancel leaves the donor Anonymous. Donate prepares after it, so the registration's sequence number is used. */}
    <CauseSheet open={claiming} onClose={closeClaim} title={t("Choose a username")} closeLabel={t("Close")}>
      <UsernameOnboarding sheet={{ onClaimed: name => endClaim(name), onCancel: () => endClaim(null),
        onBusy: value => { claimBusy.current = value; } }} />
    </CauseSheet>

    {receiptSplit && <CausePosterSheet open={sharing} onClose={() => setSharing(false)} draw={giftPoster}
      fileName={`salapi-${id}.png`} text={typeof window === "undefined" ? detailPath : `${window.location.origin}${detailPath}`} onToast={toast.show} />}
    <CauseToast message={toast.message} open={toast.open} />
  </>;
}
