"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RiArrowLeftSLine, RiArrowRightSLine, RiCloseCircleFill, RiHandHeartLine, RiInformationFill, RiPercentLine,
  RiLoader4Line, RiShareLine, RiTimeLine, RiWallet3Line } from "@remixicon/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { causeV1SignedInState } from "@/app/cause-v1-actions";
import { causeV2CancelDonation, causeV2CheckOperation, causeV2ConfirmDonation, causeV2PrepareDonation,
  causeV2ReadPendingOperation } from "@/app/cause-v2-actions";
import { myHandle } from "@/app/actions";
import UsernameOnboarding from "@/components/UsernameOnboarding";
import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import { marketUsdToStroops } from "@/lib/money";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { isInsufficientBalance, limitAmount, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall, usdCentsFloor,
  type InsufficientBalanceResult } from "@/lib/spend-check";
import { balanceMessage, balanceText } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { isUsdcShortfall, USDC_BALANCE_MESSAGES, usdcSpendCheck, type UsdcShortfallResult, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { formatUsdcAvailable, formatUsdcExact, usdCentsToUsdcUnits, USDC_UNITS_PER_DOLLAR } from "@/lib/usdc-money";
import { ENABLE_USDC_HREF } from "@/lib/cause-usdc-lines";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useExitFlow } from "@/lib/ui/useExitFlow";
import { topUpHref, useAddMoney } from "@/lib/ui/come-back";
import { FLOW_EXITS } from "@/lib/flow-exit";
import { causeDonationCents, causeDonationShares, causeV2FundingOpen } from "@/lib/cause-v2-view";
import { causeV2DonatePath, type CauseV2DonateStep } from "@/lib/cause-v2-route";
import { causeStorageId, causeV2LinkId } from "@/lib/cause-deployment";
import { causeV2ReceiptKey, causeV2ReviewKey, EXPIRED_INTENT, readCauseV2Review, readCauseV2SavedReceipt, REVIEW_AUTO_REFRESHES,
  reviewDeadline, reviewRefreshDelay } from "@/lib/cause-v2-donation-review";
import { drawGiftPoster } from "@/lib/cause-gift-poster";
import { localizeSeedCampaign } from "@/lib/i18n/cause-seed-content";
import { confirmCauseV2Donation, rememberCauseV2Donation } from "@/lib/cause-v2-just-donated";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { donationParams, expectConversion, trackExpected, trackOnce } from "@/lib/analytics";
import CausePosterSheet from "@/components/cause/CausePosterSheet";
import ThanksBadge from "@/components/cause/ThanksBadge";
import AmountTapArea from "@/components/ui/AmountTapArea";
import AccountAvatar from "@/components/AccountAvatar";
import { usePublicCauseOrganizer } from "@/lib/ui/usePublicCauseOrganizer";
import MediaImg from "@/components/ui/MediaImg";
import { useOwnAccountPhoto } from "@/lib/ui/useOwnAccountPhoto";
import { CauseSheet, CauseToast, useAppFrame, useCauseToast } from "@/components/cause/CauseParts";
import { useCauseCopy, useCauseLocale } from "@/components/cause/useCauseCopy";
import type { CauseV2Display } from "./CauseV2DetailScreen";
import DonorFeeInfo, { type DonorFeeInfoKey } from "@/components/cause/DonorFeeInfo";
import styles from "./PrototypeDonationScreen.module.css";
import source from "@/components/cause/CauseSource.module.css";
import { CauseDonorCommentButton } from "@/components/cause/CauseDonorComments";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { SendingDots, SendingMark, sendingStyles } from "@/components/wallet/SendingMark";
import { PoweredBy } from "@/components/wallet/WalletKit";
import { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import { replaceInPlace } from "@/components/RouteMotion";
import { passkeyApprovalMessage, startPasskeyApproval, usePasskeyCustody } from "@/lib/passkey-approval";

/** The prepared donation, with this device's clock when it was asked for (lib/cause-v2-donation-review reviewDeadline). */
type DonationPreview = Extract<Awaited<ReturnType<typeof causeV2PrepareDonation>>, { ok: true }> & { askedAt?: number };
type DonationReceipt = { campaignId: string; amountUsd: string; grossStroops: string; vaultFeeStroops: string;
  salapiFeeStroops: string; organizerFeeStroops: string; netStroops: string; transactionHash: string };
type ReceiptState = "checking" | "pending" | "confirmed" | "failed" | "unavailable";
type Auth = "checking" | "signedIn" | "signedOut" | "unavailable";
/** Reads a donate route starts on the server; each resolves to null when it could not be read there. */
export type CauseV2DonateInitialReads = {
  spending: Promise<unknown> | null;
  signedIn: Promise<Awaited<ReturnType<typeof causeV1SignedInState>> | null> | null;
  pending: Promise<Awaited<ReturnType<typeof causeV2ReadPendingOperation>> | null> | null;
};
/** The server's balance answer for one amount (it adds the network fee and rereads the wallet). */
type ServerShortfall = ShortfallFigures & { amount: string };
const figures = (result: InsufficientBalanceResult): ShortfallFigures => ({ reason: result.reason, spendableStroops: result.spendableStroops,
  limitStroops: result.limitStroops, reserveStroops: result.reserveStroops, feeStroops: result.feeStroops });
/** The server's USDC answer for one amount (USDC available, XLM for the fee, the prepared fee). */
type ServerUsdcShortfall = UsdcShortfallFigures & { amount: string };
const usdcFigures = (result: UsdcShortfallResult): UsdcShortfallFigures => ({ reason: result.reason, availableUnits: result.availableUnits,
  xlmAvailableStroops: result.xlmAvailableStroops, feeStroops: result.feeStroops });

const PRESETS = [200, 500, 1000, 2000];
const AMOUNT_DRAFT = /^\d{0,9}(?:\.\d{0,2})?$/;
const amountCents = (text: string) => /^\d{1,9}(?:\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** `text` with `amount` in the gift card's chip. */
function withChip(text: string, amount: string, className: string) {
  const at = amount ? text.indexOf(amount) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<span className={className}>{amount}</span>{text.slice(at + amount.length)}</>;
}
/** The Disaster Vault's piggy bank (Home's vault tile), on the Thank you card and its poster. */
const VAULT_PIG = "/prototype-ui/disaster-vault-funded-288.webp";
const usdShort = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const readCauseV2Preview = (value: string | null, page: { campaignId: string; routeId: string; contractId: string }) =>
  readCauseV2Review<DonationPreview>(value, page);
/** What Review shows the donor; a refresh that moves any of them says so (a fee Salapi pays is not shown, so not that). */
const REVIEW_FIGURES = ["amountStroops", "netStroops", "vaultFeeStroops", "salapiFeeStroops", "organizerFeeStroops", "feeStroops"] as const;

function readReceipt(value: unknown, campaignId: string, transactionHash: string): DonationReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.campaignId !== campaignId || row.action !== "donate" || row.transactionHash !== transactionHash
    || typeof row.amountUsd !== "string" || !/^\d{1,9}(?:\.\d{1,2})?$/.test(row.amountUsd)
    || !["grossStroops", "vaultFeeStroops", "salapiFeeStroops", "organizerFeeStroops", "netStroops"]
      .every(key => typeof row[key] === "string" && /^\d+$/.test(row[key] as string))) return null;
  return row as DonationReceipt;
}

/**
 * Figma v4.0 · 31 Donate (Amount), 31b (Review, with 31c the Disaster Vault sheet) and 31d (Success) for a Cause v2/v3
 * record, each on its own route under `/donate/<routeId>`. Every write is Prepare → Confirm → Reconcile on Stellar
 * Testnet: Amount prepares an owner-bound intent, Review confirms it, Success reads the confirmed receipt by hash.
 * `routeId` (`v2-5`, `v3-5`) and `contractId` name the cause in full for every action, link and stored Review [C2].
 * `archived`: this viewer's gifts go to current causes now, so the page says so instead of offering a form [C1].
 */
export default function CauseV2DonationScreen({ routeId: routeIdProp, contractId, campaign: recordCampaign, display: recordDisplay, step: stepProp, initialAmount, transactionHash, xlmPriceUsd, quoteFresh, now,
  archived = false, harnessBalance = null, asset = "XLM", harnessUsdc = null, initialReads = null }: {
  routeId: string; contractId: string; campaign: CauseV2Campaign; display?: CauseV2Display; step: CauseV2DonateStep; initialAmount?: string; transactionHash?: string;
  xlmPriceUsd: number | null; quoteFresh: boolean; now: string; archived?: boolean;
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
  // Confirm opens Thank you in place (no second page load, see replaceInPlace); a reload or a link opens the success route.
  // The address decides it too: Back then Forward restores Review's screen at `/success?tx=`, and that is Thank you.
  const [doneTx, setDoneTx] = useState("");
  const pathname = usePathname();
  const search = useSearchParams();
  const addressTx = stepProp !== "success" && pathname?.endsWith("/success") ? search?.get("tx") ?? "" : "";
  const successTx = doneTx || (/^[a-f0-9]{64}$/.test(addressTx) ? addressTx : "");
  // Review also opens over Amount's own page (startReview): the address says which step this is, with no second load.
  const step: CauseV2DonateStep = successTx ? "success" : stepProp === "amount" && pathname?.endsWith("/review") ? "review" : stepProp;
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
  // returns to wherever Donate was opened from, never to Amount, Review or Success (prototype `comeBack`).
  const exitFlow = useExitFlow();
  const toCause = () => exitFlow(FLOW_EXITS.donate(routeId), { refresh: true });
  const spending = useSpendingBalance(step === "success" ? null : "/api/account/spending", harnessBalance, initialReads?.spending ?? null);
  const firstReads = useRef(initialReads);
  // Paths and actions name the cause by its route id; storage keys by causeStorageId (Cause v2 keeps its bare keys).
  const id = routeId;
  const storageId = causeStorageId(routeId);
  const page = useMemo(() => ({ campaignId: campaign.id, routeId, contractId }), [campaign.id, routeId, contractId]);
  const detailPath = `/cause/${id}`;
  const cover = (display?.media ?? []).find(item => item.type === "image" && item.cover)?.url ?? display?.coverSrc ?? null;
  const organizer = display?.organizerUsername ? `@${display.organizerUsername}` : `${campaign.config.creator.slice(0, 6)}…${campaign.config.creator.slice(-4)}`;
  // Read on Review (the organizer row) and on Thank you (the gift card and its poster). Thank you also shows the donor's
  // own photo (owner, 9 Dec 2026), the same private read as Send's From row; a guest reads nothing.
  // The page's server read usually has it; without one (none, or that read failed) it is looked up here.
  const organizerRead = usePublicCauseOrganizer((step === "review" || step === "success") && !display?.organizerPhotoUrl ? campaign.config.creator : null);
  const organizerPhoto = display?.organizerPhotoUrl || organizerRead?.photoUrl || null;
  const ownPhoto = useOwnAccountPhoto(step === "success");
  const [amount, setAmount] = useState(() => initialAmount && AMOUNT_DRAFT.test(initialAmount) ? initialAmount : "");
  const [auth, setAuth] = useState<Auth>("checking");
  const [recovery, setRecovery] = useState<"checking" | "ready" | "blocked">("checking");
  const [recoveryError, setRecoveryError] = useState("");
  const [serverShortfall, setServerShortfall] = useState<ServerShortfall | null>(null);
  const [serverUsdcShortfall, setServerUsdcShortfall] = useState<ServerUsdcShortfall | null>(null);
  const [preview, setPreview] = useState<DonationPreview | null>(null);
  const [reviewLoaded, setReviewLoaded] = useState(step !== "review");
  const [busy, setBusy] = useState(false);
  const [receiptState, setReceiptState] = useState<ReceiptState>(step === "success" ? "checking" : "unavailable");
  const [receipt, setReceipt] = useState<DonationReceipt | null>(null);
  const [receiptError, setReceiptError] = useState("");
  const [info, setInfo] = useState<DonorFeeInfoKey | null>(null);
  const [sharing, setSharing] = useState(false);
  const [handle, setHandle] = useState<string | null>(null);
  // Whether the username lookup has answered: until then Review says it is checking and Confirm waits, so the line
  // never flips from "Anonymous" to the donor's name by itself.
  const [handleChecked, setHandleChecked] = useState(false);
  // Owner decision (7 Dec 2026, replacing the 5 Dec "Anonymous by default" rule): Review's "Donate anonymously" starts
  // unticked, so a donor with a Salapi @username is shown by it (and their profile photo); ticking it makes them
  // Anonymous. Without a username the donor is Anonymous. The server stores a name only for an explicit `true`
  // (cause-v2-actions). Claiming a username from Review never ticks or unticks the box.
  const [anonymous, setAnonymous] = useState(false);
  const showName = !anonymous && !!handle;
  // How the confirmed gift shows the donor, for Done's comment sheet: null when this page cannot know (a reload).
  const [gaveAnonymously, setGaveAnonymously] = useState<boolean | null>(null);
  // "Claim a username" opens the claim form in a sheet over Review, so the reviewed amount is kept.
  const [claiming, setClaiming] = useState(false);
  // A registration sent from the sheet moves the account's Stellar sequence, so the reviewed transaction is prepared
  // again when the sheet closes; the sheet cannot be closed while a claim is being written.
  const claimSubmitted = useRef(false);
  const claimBusy = useRef(false);
  // The signed-in account, so the donation remembered for the cause page is shown to this account only.
  const owner = useRef<string | null>(null);
  const actionLock = useRef(false);
  const statusLock = useRef(false);
  // Set once Amount or Review is moving on to the next step: its button stays busy until that screen replaces it.
  const leaving = useRef(false);
  // Success: whether Confirm's own receipt for this hash was kept in this tab (null until that is read).
  const [fromConfirm, setFromConfirm] = useState<boolean | null>(step === "success" ? null : false);

  const tx = successTx || (typeof transactionHash === "string" && /^[a-f0-9]{64}$/.test(transactionHash) ? transactionHash : "");
  // Figma 48a Sending while Confirm waits for Stellar (owner decision 9 Dec 2026, "D1 · layar tunggu" Opsi A); its lines
  // change after 15 s. Confirm answers within about 30 s; a donation still settling then opens the pending status.
  const [sending, setSending] = useState<"" | "sending" | "slow">("");
  const slowTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(slowTimer.current), []);
  const cents = amountCents(amount);
  const price = quoteFresh && xlmPriceUsd && xlmPriceUsd > 0 ? xlmPriceUsd : null;
  // Spendable is the native balance less Stellar's minimum reserve and liabilities (/api/account/spending).
  // While a money write is read again (`checking`, lib/ui/useOwnedAccountRead.ts) the figures show the balance from before
  // it, dimmed, so they stay and then roll; Review and Confirm read `spending.status` and stay off until it is confirmed.
  const checking = !spending.value && !!spending.checking;
  const spendingShown = spending.value ?? spending.checking ?? null;
  const spendable = spendingShown?.balance ?? null;
  const availableStroops = spendable?.availableStroops ?? null;
  // Dollars for display from bigint stroops (floored to whole cents, lib/spend-check usdCentsFloor).
  const balanceCents = availableStroops !== null && price ? Number(usdCentsFloor(BigInt(availableStroops), price) ?? 0n) : null;
  const minimumStroops = price ? marketUsdToStroops("1.00", price) : null;
  const xlmShort = availableStroops !== null && minimumStroops !== null && BigInt(availableStroops) < minimumStroops;
  const estimatedStroops = cents !== null && price ? marketUsdToStroops((cents / 100).toFixed(2), price) : null;
  // The amount and the network fee on top must fit: the reviewed fee when there is one, else a fixed ceiling.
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
  // Salapi pays the network fee (FEE-SPONSORSHIP.md): the donor's XLM is not checked for it, and the fee row says so.
  const feeSponsored = usdcCause && spendingShown?.networkFeeSponsored === true;
  const usdcGap: UsdcShortfallFigures | null = (() => {
    if (!usdcCause || !usdcLine || !spendable || usdcAmount === null) return null;
    try { const check = usdcSpendCheck({ amountUnits: usdcAmount, usdc: usdcLine, xlm: spendable, feeStroops: feeSponsored ? 0n : feeAllowance }); return check.ok ? null : check; }
    catch { return null; }
  })() ?? (serverUsdcShortfall?.amount === amount ? serverUsdcShortfall : null);
  const usdcLineFor = (gap: UsdcShortfallFigures) => usdcShortfallLine(locale, gap,
    { balanceLine: limit => t("That is more than your Salapi balance of {balance}.", { balance: limit }) });
  const usdcShort = usdcReady && usdcAvailable !== null && usdcAvailable < USDC_UNITS_PER_DOLLAR;
  const shortfall: ShortfallFigures | null = (spendable && estimatedStroops !== null ? spendShortfall(estimatedStroops, spendable, feeAllowance) : null)
    ?? (serverShortfall?.amount === amount ? serverShortfall : null);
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
  const tooSmall = cents === null || cents < 100;
  const fundingOpen = causeV2FundingOpen(campaign, now) && !campaign.paused;

  const update = (next: string) => {
    if (!AMOUNT_DRAFT.test(next)) return;
    setAmount(next);
    window.history.replaceState(window.history.state, "", causeV2DonatePath(id, "amount", { amount: next }));
  };
  const addMoney = useAddMoney();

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
    const next = step === "success" ? causeV2DonatePath(id, "success", { tx }) : causeV2DonatePath(id, "amount", { amount });
    router.replace(`/signin?next=${encodeURIComponent(next)}`);
    // Only the auth result decides the gate; the amount is read once, when it is known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  // The donor's @username names them on Success, and on Review it is what the Activity opt-in would show.
  useEffect(() => {
    if (step === "amount" || auth !== "signedIn") return;
    let active = true;
    // A name claimed in the sheet meanwhile is kept if this (earlier) lookup answers without one.
    void myHandle().then(name => { if (active) { setHandle(current => name ?? current); setHandleChecked(true); } })
      .catch(() => { if (active) setHandleChecked(true); });
    void sessionOwnerId().then(id => { if (active) owner.current = id; });
    return () => { active = false; };
  }, [auth, step]);
  const handlePending = step === "review" && (auth === "checking" || (auth === "signedIn" && !handleChecked));

  useEffect(() => {
    if (step === "review") {
      const frameId = window.requestAnimationFrame(() => {
        let saved: string | null = null;
        try { saved = sessionStorage.getItem(causeV2ReviewKey(id)); } catch { /* A fresh amount step can prepare again. */ }
        setPreview(readCauseV2Preview(saved, page));
        setReviewLoaded(true);
      });
      return () => window.cancelAnimationFrame(frameId);
    }
    if (step === "amount") {
      try {
        const old = readCauseV2Preview(sessionStorage.getItem(causeV2ReviewKey(id)), page);
        if (old) void causeV2CancelDonation(old.intentId);
        sessionStorage.removeItem(causeV2ReviewKey(id));
      } catch { /* An unused intent expires on the server. */ }
    }
  }, [id, page, step]);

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
    void (started ? Promise.resolve(started).then(result => result ?? causeV2ReadPendingOperation(id, "donate")) : causeV2ReadPendingOperation(id, "donate")).then(result => {
      if (!active) return;
      if (!result.ok) { setRecovery("blocked"); setRecoveryError(result.error); }
      else if (result.pending) router.replace(causeV2DonatePath(id, "success", { tx: result.pending.transactionHash }));
      else { setRecovery("ready"); setRecoveryError(""); }
    }).catch(() => { if (active) { setRecovery("blocked"); setRecoveryError(t("Donation status could not be verified. Try again before donating.")); } });
    return () => { active = false; };
  }, [auth, id, router, step, t]);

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
        }
        else if (!quiet) { setReceiptState("unavailable"); setReceiptError(t("The confirmed donation receipt could not be read. Check its status again.")); }
      } else if (quiet) return;
      else if ("pending" in result) {
        // The status check answered: still settling, or a terminal failure on Stellar.
        setReceiptState(result.pending ? "pending" : "failed"); setReceiptError(result.error);
      } else if ("hash" in result && result.hash) { setReceiptState("failed"); setReceiptError(result.error); }
      else { setReceiptState("unavailable"); setReceiptError(result.error); }
    } catch (error) {
      if (quiet) return;
      setReceiptState("unavailable");
      setReceiptError(error instanceof Error ? error.message : t("Donation status could not be checked."));
    } finally { statusLock.current = false; if (!quiet) setBusy(false); }
  }, [campaign.id, routeId, showConfirmed, t, tx]);

  // Success opened by Confirm in this tab: its receipt was confirmed on Stellar before Confirm answered, so Thank you
  // shows it at once (with the name Review knew) while the status read runs behind it. A reload, another tab, account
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

  const split = preview ? causeDonationCents(Math.round(Number(preview.amountUsd) * 100), {
    gross: preview.amountStroops, vault: preview.vaultFeeStroops, salapi: preview.salapiFeeStroops, organizer: preview.organizerFeeStroops }) : null;
  // Each row's share from the exact chain split, never from the rounded cents above.
  const shares = preview ? causeDonationShares({ gross: preview.amountStroops, vault: preview.vaultFeeStroops, salapi: preview.salapiFeeStroops,
    organizer: preview.organizerFeeStroops }, locale) : null;
  const showSending = step === "review" && !!sending && !!split;
  const receiptSplit = receipt ? causeDonationCents(Math.round(Number(receipt.amountUsd) * 100), {
    gross: receipt.grossStroops, vault: receipt.vaultFeeStroops, salapi: receipt.salapiFeeStroops, organizer: receipt.organizerFeeStroops }) : null;
  const given = receiptSplit ? usdShort(receiptSplit.youPay) : "";
  // The gift card (owner decision 9 Dec 2026, mockup "Revamp Thank you"): the donor by name and photo, "gave $1" with the
  // amount in a chip, the cause, then the organizer and the vault's 1% side by side. Share draws the same card at 9:16.
  // "Thank you, @name" with the name in blue: the sentence is split where the name goes.
  const thankYou = t("Thank you, @{name}", { name: "\u0000" }).split("@\u0000");
  const giftLine = handle ? t("gave {amount}", { amount: given }) : t("I gave {amount}", { amount: given });
  const giftPoster = useCallback(() => receiptSplit ? drawGiftPoster({ cover, title: campaign.title, amount: given, amountLine: giftLine,
    destinationLine: t("to {title}", { title: campaign.title }), donor: handle ? { name: `@${handle}`, photoUrl: ownPhoto } : null,
    organizer: { label: t("Organized by"), name: organizer, photoUrl: organizerPhoto },
    vault: { label: t("Disaster Vault"), line: t("Gets 1% of this gift"), art: VAULT_PIG },
  }) : Promise.resolve(null), [campaign.title, cover, giftLine, given, handle, organizer, organizerPhoto, ownPhoto, receiptSplit, t]);

  /** One place prepares the donation, so a later option (how the donor appears in Activity) is one argument away. */
  const prepareDonation = (amountUsd: string) => causeV2PrepareDonation(id, amountUsd);

  const startReview = async () => {
    if (tooSmall || busy || recovery !== "ready" || auth !== "signedIn" || short || insufficient || usdcBlocked || cents === null) return;
    if (spending.status !== "ready") { setRecoveryError(t("Your available Testnet XLM balance could not be confirmed. Try again before donating.")); return; }
    if (usdcCause && !usdcLine) { setRecoveryError(balanceMessage(locale, USDC_BALANCE_MESSAGES.unavailable)); return; }
    setBusy(true); setRecoveryError("");
    try {
      const askedAt = Date.now();
      const result = await prepareDonation((cents / 100).toFixed(2));
      if (!result.ok) {
        // A USDC answer names the asset that is short (USDC for the amount, XLM for the fee), with its own limit.
        if (isUsdcShortfall(result)) { setServerUsdcShortfall({ amount, ...usdcFigures(result) }); spending.refresh(); }
        // The server's check includes the network fee: its answer, with its limit, goes under the amount.
        else if (isInsufficientBalance(result)) { setServerShortfall({ amount, ...figures(result) }); spending.refresh(); }
        else setRecoveryError(balanceMessage(locale, result.error));
        return;
      }
      try { sessionStorage.setItem(causeV2ReviewKey(id), JSON.stringify({ ...result, askedAt })); }
      catch {
        await causeV2CancelDonation(result.intentId);
        setRecoveryError(t("This browser could not keep the donation review. No transaction was submitted."));
        return;
      }
      setPreview(result);
      leaving.current = true;
      // Review needs nothing more from the server: the address moves on (a history entry, so Back returns to Amount),
      // RouteMotion slides a fresh screen in, and it reads this review from sessionStorage like a reload would.
      window.history.pushState(null, "", causeV2DonatePath(id, "review", { amount }));
    } catch (error) {
      setRecoveryError(error instanceof Error ? error.message : t("The donation could not be prepared."));
    } finally { if (!leaving.current) setBusy(false); }
  };

  const backToAmount = async () => {
    const intentId = preview?.intentId;
    try { if (intentId) await causeV2CancelDonation(intentId); } finally {
      try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The intent still expires on the server. */ }
      setPreview(null);
      // Review was opened from Amount: go back to that entry rather than stacking a second Amount on it.
      const amountStep = causeV2DonatePath(id, "amount", { amount: preview?.amountUsd.replace(/\.00$/, "") ?? amount });
      exitFlow(FLOW_EXITS.donateAmount(id, amountStep));
    }
  };

  const toSuccess = (hash: string, confirmed?: unknown) => {
    // Submitted from this tab: Success counts it once its receipt confirms (once, if it was already counted).
    expectConversion(hash, "donate");
    // Confirm's own receipt, for Success to show at once (only for this account, cause and hash).
    if (confirmed && owner.current) {
      try { sessionStorage.setItem(causeV2ReceiptKey(hash), JSON.stringify({ ownerId: owner.current, routeId, handle, receipt: confirmed, anonymous: !showName })); }
      catch { /* Success reads the status instead. */ }
    }
    try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The hash is now the recovery key. */ }
    // How this donor chose to appear, for the cause page after Success confirms the receipt (lib/cause-v2-just-donated).
    try {
      if (owner.current) rememberCauseV2Donation(sessionStorage, { ownerId: owner.current, campaignId: storageId, transactionHash: hash,
        donor: showName ? `@${handle}` : null, grossStroops: preview?.amountStroops ?? "", amountUsd: preview?.amountUsd ?? null });
    } catch { /* Storage blocked: the cause page's server read still lists it. */ }
    setGaveAnonymously(!showName);
    // Success opens here: Confirm's receipt shows at once and the receipt kept above is read as the success route
    // would (a quiet status read follows); without one it checks the status. The address follows.
    const shown = confirmed && owner.current ? readReceipt(confirmed, campaign.id, hash) : null;
    if (shown) setReceipt(shown);
    setReceiptState(shown ? "confirmed" : "checking"); setReceiptError(""); setFromConfirm(null); setDoneTx(hash);
    replaceInPlace(causeV2DonatePath(id, "success", { tx: hash }));
  };

  // Automatic refreshes this Review made (see the effect below reprepare); the donor's own Confirm or return restarts it.
  const autoRefreshes = useRef(0);
  /**
   * After a username registration from this account, the reviewed transaction carries a Stellar sequence that is
   * used up: it is cancelled and the same amount is prepared again (fresh fee and balance check, the claim's fee
   * spent). A shortfall or an error is said here, as on Amount; nothing is sent. `why` "auto" and "confirm" are a
   * Review nearing its 120 s expiry: the amount and the anonymity choice stay, and only Confirm sends the new one.
   * "auto" keeps the Review it replaces until the new one is saved: one that fails (a slow Soroban RPC) leaves that
   * Review as it was, says nothing and stops refreshing, so Confirm or the tab coming back prepares it instead.
   */
  const reprepare = async (old: DonationPreview, why: "claim" | "auto" | "confirm" = "claim") => {
    const auto = why === "auto";
    const stop = () => { autoRefreshes.current = REVIEW_AUTO_REFRESHES; };
    actionLock.current = true; setBusy(true); if (!auto) setRecoveryError("");
    try {
      if (!auto) {
        try { await causeV2CancelDonation(old.intentId); } catch { /* An unused intent expires on the server. */ }
        try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* Replaced below. */ }
      }
      const askedAt = Date.now();
      const result = await prepareDonation(old.amountUsd);
      if (!result.ok) {
        if (auto) { stop(); return; }
        setPreview(null);
        if (isUsdcShortfall(result)) { setServerUsdcShortfall({ amount, ...usdcFigures(result) }); spending.refresh(); }
        else if (isInsufficientBalance(result)) { setServerShortfall({ amount, ...figures(result) }); spending.refresh(); }
        else setRecoveryError(balanceMessage(locale, result.error));
        return;
      }
      const next = { ...result, askedAt };
      try { sessionStorage.setItem(causeV2ReviewKey(id), JSON.stringify(next)); }
      catch {
        await causeV2CancelDonation(result.intentId);
        if (auto) { stop(); return; }
        setPreview(null); setRecoveryError(t("This browser could not keep the donation review. No transaction was submitted."));
        return;
      }
      if (auto) try { await causeV2CancelDonation(old.intentId); } catch { /* An unused intent expires on the server. */ }
      setPreview(next); spending.refresh();
      if (why === "claim") toast.show(t("Review updated after your username claim."));
      else if (why === "confirm") toast.show(t("Review refreshed. Check the amount and confirm again."));
      // A refresh the donor did not ask for stays quiet unless a figure on screen moved (the XLM quote, a fee they pay).
      else if (REVIEW_FIGURES.some(key => !(key === "feeStroops" && feeSponsored) && result[key] !== old[key]))
        toast.show(t("Review refreshed with new figures. Check them before you confirm."));
    } catch (error) {
      if (auto) stop();
      else { setPreview(null); setRecoveryError(error instanceof Error ? error.message : t("The donation could not be prepared.")); }
    } finally { actionLock.current = false; setBusy(false); }
  };

  // Testers #13, #20, #28 (19 Dec 2026): the prepared transaction and its intent live 120 s, so reading Review longer
  // ended in "This review expired". While Review waits on the donor (nothing sending, no hash, no pending donation), the
  // same amount is prepared again shortly before that, up to REVIEW_AUTO_REFRESHES times; a hidden tab waits until it
  // shows again. Confirm checks the expiry too, so nothing is ever sent from an intent the server would refuse.
  const reviewIdle = step === "review" && !!preview && !busy && !sending && !claiming && recovery === "ready" && auth === "signedIn";
  useEffect(() => {
    if (!reviewIdle || !preview) return;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      const wait = reviewRefreshDelay(reviewDeadline(preview), Date.now(),
        { visible: document.visibilityState !== "hidden", refreshes: autoRefreshes.current });
      timer = wait === null ? undefined : window.setTimeout(() => {
        // A phone waking can run this before its tab shows, or after Confirm took the lock.
        if (document.visibilityState === "hidden" || actionLock.current) return;
        autoRefreshes.current += 1; void reprepare(preview, "auto");
      }, wait);
    };
    // Hidden, no timer runs. Back on the tab, the donor is looking again: the count restarts and the timer runs for
    // what is left, at once when it is due.
    const onVisibility = () => { if (document.visibilityState !== "hidden") autoRefreshes.current = 0; arm(); };
    arm();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisibility); };
    // reprepare reads this render's cause and amount, which Review never changes; the timer is set again with each preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewIdle, preview]);

  const openClaim = () => { claimSubmitted.current = false; claimBusy.current = false; setClaiming(true); };
  /** The claim sheet closes: with the registry's name (the box keeps its state), or with nothing (still Anonymous). */
  const endClaim = (name: string | null, submitted: boolean) => {
    setClaiming(false);
    if (name) { setHandle(name); setHandleChecked(true); }
    // Focus goes back to a control still on Review: the Claim link is gone once there is a name.
    if (name) window.requestAnimationFrame(() => document.getElementById("cause-v2-show-username")?.focus({ preventScroll: true }));
    if ((submitted || claimSubmitted.current) && preview) void reprepare(preview);
    claimSubmitted.current = false;
  };
  const closeClaim = () => { if (!claimBusy.current) endClaim(null, false); };

  const confirm = async () => {
    if (!preview || busy || actionLock.current || recovery !== "ready" || auth !== "signedIn" || handlePending || checking) return;
    // A Review at or near its expiry (a hidden tab, the refreshes used up) is not sent: the donor checks a fresh one first.
    if (reviewRefreshDelay(reviewDeadline(preview), Date.now()) === 0) { autoRefreshes.current = 0; await reprepare(preview, "confirm"); return; }
    let expired = false;
    // A passkey wallet approves on wallet.salapi.app first: its window opens in this tap (lib/passkey-approval.ts).
    const approval = startPasskeyApproval(preview.intentId);
    actionLock.current = true; setBusy(true); setRecoveryError(""); setSending("sending");
    slowTimer.current = window.setTimeout(() => setSending(current => current && "slow"), 15_000);
    try {
      if (approval) {
        const outcome = await approval.wait();
        if (outcome !== "signed") { setRecoveryError(passkeyApprovalMessage(outcome)); return; }
      }
      const result = await causeV2ConfirmDonation(preview.intentId, showName).finally(invalidateMoneyReads);
      if (result.ok) { trackOnce(result.hash, "donate", donationParams(result)); toSuccess(result.hash, result); void keepActivityAfterWrite(result.hash); return; }
      if (isUsdcShortfall(result)) {
        // Rejected because a USDC line, the USDC amount or the XLM fee no longer fits: nothing moved, so no receipt.
        try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The consumed intent cannot be used again. */ }
        setPreview(null); setServerUsdcShortfall({ amount, ...usdcFigures(result) });
        return;
      }
      if (isInsufficientBalance(result)) {
        // Rejected for the balance: nothing moved, so this is not a receipt. Say why here, with the limit and Add money.
        try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The consumed intent cannot be used again. */ }
        setPreview(null); setServerShortfall({ amount, ...figures(result) });
        return;
      }
      // Only a submission still being confirmed has a receipt to follow. A rejected or failed one (tx_insufficient_fee,
      // a trapped call…) moved nothing: it stays on Review and says why, and never opens Success.
      const hash = "hash" in result && typeof result.hash === "string" && /^[a-f0-9]{64}$/.test(result.hash) ? result.hash : null;
      if (hash && "pending" in result && result.pending === true) { toSuccess(hash); return; }
      if (hash) {
        try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The consumed intent cannot be used again. */ }
        setPreview(null); setRecoveryError(balanceMessage(locale, result.error));
        return;
      }
      const pending = await causeV2ReadPendingOperation(id, "donate");
      if (pending.ok && pending.pending) toSuccess(pending.pending.transactionHash);
      // The server found the intent expired and this device's own count agrees (Confirm took that long): nothing was
      // submitted and nothing is pending, so the same amount is prepared again below for the donor to confirm, never sent
      // by itself. Refused with time left, it was used or cancelled in another tab (a duplicated tab shares this Review):
      // that is said as before, never followed by a fresh Review to confirm again.
      else if (pending.ok && EXPIRED_INTENT.test(result.error) && Date.now() >= reviewDeadline(preview)) expired = true;
      else {
        try { sessionStorage.removeItem(causeV2ReviewKey(id)); } catch { /* The consumed intent cannot be used again. */ }
        setPreview(null); setRecoveryError(balanceMessage(locale, result.error));
      }
    } catch (error) {
      const pending = await causeV2ReadPendingOperation(id, "donate").catch(() => null);
      if (pending?.ok && pending.pending) toSuccess(pending.pending.transactionHash);
      else { setRecovery("blocked"); setRecoveryError(error instanceof Error ? error.message : t("Donation status could not be verified. Check it before trying again.")); }
    } finally {
      window.clearTimeout(slowTimer.current); setSending("");
      if (!leaving.current) { actionLock.current = false; setBusy(false); }
    }
    if (expired) { autoRefreshes.current = 0; await reprepare(preview, "confirm"); }
  };

  // Back on Amount (or a cold donate link) returns to this cause, never to the catalog (prototype `useBack`).
  const header = (title: string, sub?: string, onBack: () => void = backToCause) => <header className={styles.header}>
    <button type="button" aria-label={t("Back")} onClick={onBack}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
    <div className={styles.headerText}><h1>{title}</h1>{sub ? <p>{sub}</p> : null}</div>
  </header>;

  // A donate link outlives the cause's state: an ended or paused cause says so here, with the way back.
  if (step !== "success" && !fundingOpen) return <div className={styles.screen} data-testid="cause-v2-donate-closed">
    {header(t("Donate"))}
    <section className={source.middle} style={{ padding: "40px 4px" }}>
      <h2>{campaign.paused && causeV2FundingOpen(campaign, now) ? t("Donations are paused") : t("This cause has ended")}</h2>
      <p>{campaign.paused && causeV2FundingOpen(campaign, now) ? t("The organizer isn't taking donations right now.") : t("It no longer takes donations.")}</p>
      <div className={source.middleAction}><button type="button" onClick={toCause} className={`${source.btn} ${source.btnPrimary}`}>{t("View cause")}</button></div>
    </section>
  </div>;

  // [C1] This viewer's new gifts go to current causes (a preview owner, or everyone once USDC is the default): the
  // archive keeps its record, refunds and payouts, but takes no gift. Never shown while the USDC rollout is off.
  if (step !== "success" && archived) return <div className={styles.screen} data-testid="cause-v2-donate-archived">
    {header(t("Donate"))}
    <section className={source.middle} style={{ padding: "40px 4px" }}>
      <h2>{t("This cause is archived")}</h2>
      <p>{t("It ran on an earlier Testnet contract. New gifts go to current causes.")}</p>
      <div className={source.middleAction}><button type="button" onClick={toCause} className={`${source.btn} ${source.btnPrimary}`}>{t("View cause")}</button></div>
    </section>
  </div>;

  // A USDC cause's figures are exact dollars (toward zero), with no quote; an XLM cause's are estimates at the quote.
  const gross = BigInt(campaign.goal) > 0n && (usdcCause || price);
  const raisedCents = usdcCause ? Number(BigInt(campaign.netTotal) / 100_000n)
    : price ? Math.round(Number(BigInt(campaign.netTotal)) / 10_000_000 * price * 100) : null;
  const goalCents = display?.goalUsdCents ?? (usdcCause ? Number(BigInt(campaign.goal) / 100_000n)
    : price ? Math.round(Number(BigInt(campaign.goal)) / 10_000_000 * price * 100) : null);

  return <>
    <div className={`${styles.screen} ${showSending ? styles.sendingScreen : step === "review" ? styles.review : step === "success" ? styles.successScreen : ""}`} data-testid={`cause-v2-donate-${showSending ? "sending" : step}`}
      data-one-page={showSending ? undefined : ""} data-donate="">
      {step === "amount" && header(t("Donate"))}
      {step === "review" && !showSending && header(t("Review donation"), campaign.title, () => void backToAmount())}

      {/* Figma 48a: "Powered by Stellar" leads; no header, no back and no button. Thank you or the status replaces it. */}
      {showSending && split && <>
        <div className={styles.sendingTop}><PoweredBy /></div>
        <section className={`${styles.sendingState} ${sendingStyles.sending}`} role="status" aria-live="polite" aria-atomic="true">
          <SendingMark />
          <h1>{sending === "slow" ? t("Still sending to Stellar") : t("Sending {amount} to {title}", { amount: usdShort(split.youPay), title: campaign.title })}</h1>
          <p>{sending === "slow" ? t("This is taking longer than usual. Keep this page open and don’t donate again.") : t("Keep this page open.")}</p>
          <SendingDots />
        </section>
      </>}

      {step === "amount" && <>
        <section className={styles.causeCard}>
          {cover ? <MediaImg src={cover} width={72} height={72} alt="" sizes="72px" maxWidth={256} /> : <span className={styles.coverBlank} aria-hidden="true" />}
          <div><strong className="sl-cause-title">{campaign.title}</strong><small>{organizer}</small>
            {BigInt(campaign.goal) > 0n && <>
              <span className={styles.miniProgress} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round(Number(BigInt(campaign.netTotal) * 10_000n / BigInt(campaign.goal)) / 100))}%` }} /></span>
              <small>{gross && raisedCents !== null && goalCents !== null
                ? t("{raised} raised of {goal}", { raised: usdShort(raisedCents), goal: usdShort(goalCents) })
                : t("{raised} raised of {goal}", { raised: `${formatXlmDisplay(campaign.netTotal)} XLM`, goal: `${formatXlmDisplay(campaign.goal)} XLM` })}</small>
            </>}
          </div>
        </section>
        {usdcBlocked ? <section className={styles.empty} data-testid="cause-v2-usdc-blocked">
          {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's empty wallet drawing */}
          <img src="/illustrations/empty-wallet.png" width={128} height={128} alt="" />
          <h2>{t("Enable USDC to give to this cause")}</h2>
          <p>{usdcLine?.trustline ? balanceText(locale, USDC_BALANCE_MESSAGES.unauthorized)
            : t("This cause takes Testnet USDC. Enable USDC for your wallet, then come back to donate.")}</p>
        </section> : short ? <section className={styles.empty} data-testid="cause-v2-low-balance">
          {/* eslint-disable-next-line @next/next/no-img-element -- the prototype's empty wallet drawing */}
          <img src="/illustrations/empty-wallet.png" width={128} height={128} alt="" />
          <h2>{(usdcCause ? usdcAvailable === 0n : BigInt(availableStroops ?? "0") === 0n) ? t("Your wallet is empty") : t("Your balance is under $1")}</h2>
          <p>{(usdcCause ? usdcAvailable === 0n : BigInt(availableStroops ?? "0") === 0n) ? t("Add money to donate to this cause.") : t("Donations start at $1. Add money to give to this cause.")}</p>
        </section> : <section className={styles.amountCard}>
          <label htmlFor="cause-donation-amount">{t("Amount · USD")}</label>
          <AmountTapArea className={styles.amountInput}><span>$</span><input id="cause-donation-amount" data-testid="cause-v2-donation-amount"
            inputMode="decimal" autoComplete="off" placeholder="0" value={amount} style={{ width: `${Math.max(1, amount.length)}ch` }}
            aria-invalid={(amount !== "" && (tooSmall || insufficient)) || undefined} onChange={event => update(event.target.value)} /></AmountTapArea>
          <p>{cents && cents > 0 && price ? `≈ ${(cents / 100 / price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} XLM` : ""}</p>
          {amount !== "" && (tooSmall || insufficient) && <small className={styles.error} role="status"
            data-shortfall={usdcCause ? usdcGap?.reason : shortfall?.reason}>{insufficient && usdcGap ? usdcLineFor(usdcGap) : insufficient && shortfall
            ? lineFor(shortfall) : t("Enter $1 or more.")}</small>}
          {amount !== "" && insufficient && <button type="button" className={styles.v1Link} onClick={addMoney}>{t("Add money")}</button>}
          <div className={styles.presets}>{PRESETS.map(value => <button type="button" key={value} aria-pressed={cents === value}
            disabled={presetOff(value)} onClick={() => update(String(value / 100))}>{usdShort(value)}</button>)}</div>
        </section>}
        <section className={styles.payFrom}><span>{t("Pay from")}</span><strong>{auth === "signedIn" && spending.status === "loading" && !checking ? t("Checking your wallet…")
          : spending.status === "unavailable" ? t("Balance unavailable")
            : usdcCause ? usdcLine ? <MoneyLine line={t("Salapi balance · {balance}", { balance: MONEY_SLOT })} value={formatUsdcAvailable(usdcLine.availableUnits)} checking={checking} /> : t("Balance unavailable")
            : balanceCents !== null ? <MoneyLine line={t("Salapi balance · {balance}", { balance: MONEY_SLOT })} value={usd(balanceCents)} checking={checking} />
              : availableStroops !== null ? <MoneyLine line={t("Salapi balance · {balance}", { balance: MONEY_SLOT })} value={`${formatXlmDisplay(availableStroops)} XLM`} checking={checking} /> : t("Salapi balance")}</strong></section>
        {/* USDC pays the gift. A USDC donor sees no XLM (owner decision, 7 Dec 2026): no XLM fee hint, only "Paid by Salapi"
            while Salapi pays the network fee (NETWORK_FEE_SPONSOR_MODE, FEE-SPONSORSHIP.md). */}
        {feeSponsored && <p className={styles.escrowNote} data-testid="cause-v2-usdc-fee-sponsored">{t("Network fee · Paid by Salapi")}</p>}
        {spending.status === "unavailable" && auth === "signedIn" && <p className={styles.error} role="alert">
          {t("Your balance could not be verified.")} <button type="button" className={styles.v1Link} onClick={spending.refresh}>{t("Try again")}</button></p>}
        {recoveryError && <p className={styles.error} role="alert">{recoveryError}</p>}
      </>}

      {step === "review" && !showSending && <>
        {preview && split && shares ? <>
          <div className={styles.total}><strong>{usd(split.youPay)}</strong><span>{t("You pay")}</span></div>
          <h2 className={styles.groupLabel}>{t("From")}</h2>
          <section className={styles.breakdown}><div className={styles.row}>
            <span className={styles.rowIcon} aria-hidden="true"><RiWallet3Line size={20} /></span>
            <span className={styles.rowMain}><strong>{t("Salapi balance")}</strong>
              <small>{usdcCause ? usdcLine ? <MoneyLine line={t("{balance} available", { balance: MONEY_SLOT })} value={formatUsdcAvailable(usdcLine.availableUnits)} checking={checking} /> : t("Stellar Testnet wallet")
                : usableStroops !== null && price ? <MoneyLine line={t("{balance} available", { balance: MONEY_SLOT })} value={limitAmount(usableStroops, price)} checking={checking} /> : t("Stellar Testnet wallet")}</small></span>
          </div></section>
          <h2 className={styles.groupLabel}>{t("To")}</h2>
          <section className={styles.breakdown}><div className={styles.row}>
            {/* The organizer's public photo (the same lookup as the cause page's organizer row); initials while it loads or without one. */}
            <span className={styles.person} aria-hidden="true" data-testid="cause-v2-review-organizer-avatar">{organizerPhoto
              ? <AccountAvatar name={organizer.replace(/^@/, "")} photoUrl={organizerPhoto} size={40} alt="" />
              : organizer.startsWith("@") ? organizer.slice(1, 3).toUpperCase() : organizer.slice(0, 2)}</span>
            <span className={styles.rowMain}><span className={styles.rowName}><strong>{organizer}</strong></span><small>{t("Organizer fee")}</small></span>
            <strong className={styles.value}>{usd(split.organizerFee)}<small>{shares.organizer}</small></strong>
            <span className={styles.slot}><button type="button" className={styles.info} aria-label={t("What is the organizer fee?")} aria-haspopup="dialog"
              onClick={() => setInfo("organizer")}><RiInformationFill size={18} aria-hidden="true" /></button></span>
          </div></section>
          <section className={styles.breakdown}>
            <div className={styles.row}><span className={`${styles.rowIcon} ${styles.vaultIcon}`} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- the vault's own drawing */}
              <img src="/prototype-ui/tile-vault.png" width={28} height={28} alt="" /></span>
              <span className={styles.rowMain}><strong>{t("Disaster Vault")}</strong></span>
              <strong className={styles.value}>{usd(split.vault)}<small>{shares.vault}</small></strong>
              <span className={styles.slot}><button type="button" className={styles.info} aria-label={t("What is the Disaster Vault?")} aria-haspopup="dialog"
                onClick={() => setInfo("vault")}><RiInformationFill size={18} aria-hidden="true" /></button></span></div>
            <div className={styles.row}><span className={styles.rowIcon} aria-hidden="true"><RiPercentLine size={20} /></span>
              <span className={styles.rowMain}><strong>{t("Platform fee")}</strong></span>
              <strong className={styles.value}>{usd(split.salapi)}<small>{shares.salapi}</small></strong>
              <span className={styles.slot}><button type="button" className={styles.info} aria-label={t("What is the platform fee?")} aria-haspopup="dialog"
                onClick={() => setInfo("platform")}><RiInformationFill size={18} aria-hidden="true" /></button></span></div>
          </section>
          <section className={`${styles.breakdown} ${styles.causeReceives}`}><div className={styles.row}>
            <span className={`${styles.rowIcon} ${styles.receiveIcon}`} aria-hidden="true"><RiHandHeartLine size={22} /></span>
            {/* "Arrives instantly." is this row's own line: as a pill floating over the page it sat on top of this row. */}
            <span className={styles.rowMain}><strong>{t("Cause receives")}</strong><small>{t("Arrives instantly.")}</small></span>
            <strong className={styles.value}>{usd(split.campaignReceives)}<small>{shares.cause}</small></strong>
            <span className={styles.slot}><button type="button" className={styles.info} aria-label={t("What does the cause receive?")} aria-haspopup="dialog"
              onClick={() => setInfo("cause")}><RiInformationFill size={18} aria-hidden="true" /></button></span>
          </div></section>
          <div className={styles.showName} data-testid="cause-v2-show-username">
            <input id="cause-v2-show-username" type="checkbox" checked={anonymous} disabled={!handle || busy || handlePending}
              aria-describedby="cause-v2-show-username-state" onChange={event => setAnonymous(event.target.checked)} />
            <span><label htmlFor="cause-v2-show-username"><strong>{t("Donate anonymously")}</strong></label>
              {/* Owner decision (9 Dec 2026): the line says what the box does either way, so it names the state now and
                  the other one. Ticked, the cause's activity lists the gift as "Anonymous" with no name or photo. */}
              <small id="cause-v2-show-username-state" role="status">{handle ? anonymous ? t("You appear as Anonymous in this cause's activity, with no @username or photo.")
                : t("@{name} and your profile photo show in this cause's activity. Tick to appear as Anonymous.", { name: handle })
                : handlePending ? t("Checking your username…") : <>{t("You appear as Anonymous.")}{" "}
                <button type="button" id="cause-v2-claim-username" className={styles.claimLink} data-testid="cause-v2-claim-username" aria-haspopup="dialog"
                  disabled={busy} onClick={openClaim}>{t("Claim a username to show it.")}</button></>}</small></span>
          </div>
          <p className={styles.escrowNote}>{usdcCause && feeSponsored ? t("You send {usdc} USDC on Stellar Testnet. Network fee · Paid by Salapi.", {
            usdc: formatUsdcExact(preview.amountStroops).slice(1) })
            : usdcCause ? t("You send {usdc} USDC on Stellar Testnet.", {
            usdc: formatUsdcExact(preview.amountStroops).slice(1) })
            : t("You send {xlm} XLM on Stellar Testnet. Network fee up to {fee} XLM.", {
            xlm: formatXlmDisplay(preview.amountStroops, 7), fee: formatXlmDisplay(preview.feeStroops, 7) })}</p>
        </> : serverUsdcShortfall ? <p className={styles.error} role="alert" data-shortfall={serverUsdcShortfall.reason}>{usdcLineFor(serverUsdcShortfall)}{" "}
          <button type="button" className={styles.v1Link} onClick={() => router.push(topUpHref(causeV2DonatePath(id, "amount", { amount })))}>{t("Add money")}</button></p>
        : serverShortfall ? <p className={styles.error} role="alert" data-shortfall={serverShortfall.reason}>{lineFor(serverShortfall)}{" "}
          {/* The intent is spent, so Top up comes back to Amount with the amount kept, not to this expired Review. */}
          <button type="button" className={styles.v1Link} onClick={() => router.push(topUpHref(causeV2DonatePath(id, "amount", { amount })))}>{t("Add money")}</button></p>
          : <section className={styles.empty}>
          <h2>{reviewLoaded ? t("This review expired") : t("Loading donation review…")}</h2>
          <p>{reviewLoaded ? t("Go back and review the amount again. No donation was submitted.") : t("Checking the saved donation review.")}</p>
        </section>}
        {recoveryError && <p className={styles.error} role="alert">{recoveryError}</p>}
      </>}

      {step === "success" && <section key={receiptState === "confirmed" && receipt && receiptSplit ? "thanks" : "status"} className={styles.success} data-testid="cause-v2-donation-status">
        {receiptState === "confirmed" && receipt && receiptSplit ? <>
          <ThanksBadge />
          <h2>{handle ? <>{thankYou[0]}<span className={styles.thanksName}>@{handle}</span>{thankYou[1]}</> : t("Thank you")}</h2>
          <p>{t("Your gift is on its way. Share it and bring one more person along.")}</p>
          <figure className={styles.gift}>
            <div className={styles.giftPhoto} data-bare={cover ? undefined : ""} aria-hidden="true">
              {cover && <MediaImg src={cover} alt="" sizes="(max-width: 639px) 100vw, (pointer: coarse) 100vw, 390px" minWidth={384} />}
              {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark */}
              <span className={styles.giftBrand}><img src="/salapi-mark-prototype.svg" alt="" width={24} height={24} />Salapi</span>
              {handle && <span className={styles.giftAvatar}><AccountAvatar name={handle} photoUrl={ownPhoto} size={40} alt="" /></span>}
            </div>
            <figcaption className={styles.giftBody}>
              {handle && <p className={styles.giftName}>@{handle}</p>}
              <p className={styles.giftAmount}>{withChip(giftLine, given, styles.giftChip)}</p>
              <p className={styles.giftTitle}>{t("to {title}", { title: campaign.title })}</p>
              <div className={styles.giftFoot}>
                {/* Owner decision (9 Dec 2026): a larger organizer photo, the vault's piggy bank at the same size, and the
                    vault's line says plainly that it gets 1% of the gift. The poster draws the same (lib/cause-gift-poster.ts). */}
                <div><small>{t("Organized by")}</small><span><AccountAvatar name={organizer.replace(/^@/, "")} photoUrl={organizerPhoto} size={28} alt="" /><b>{organizer}</b></span></div>
                <div><small>{t("Disaster Vault")}</small><span><i aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the vault's own drawing, as on Home */}
                  <img src={VAULT_PIG} alt="" width={42} height={28} /></i><b>{t("Gets 1% of this gift")}</b></span></div>
              </div>
            </figcaption>
          </figure>
          <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar")}</a>
          {/* Donor comments (Ariq, 17 Dec 2026, option C): Add a comment on this very gift opens a sheet; posted, the comment
              shows here under the gift. Done may skip it, and a save that fails leaves the gift confirmed. */}
          <CauseDonorCommentButton routeId={routeId} transactionHash={tx} check preview className={styles.successComment}
            who={{ handle, photoUrl: ownPhoto, anonymous: gaveAnonymously ?? undefined }} />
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
          {tx && <a className={styles.txLink} href={`https://stellar.expert/explorer/testnet/tx/${tx}`} target="_blank" rel="noreferrer">{t("View transaction on Stellar Testnet")}</a>}
        </>}
      </section>}
    </div>

    {frame && !showSending && createPortal(<div className={source.ctaBar} data-solo="">
      {step === "amount" ? usdcBlocked ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-enable-usdc"
        onClick={() => router.push(ENABLE_USDC_HREF)}>{t("Enable USDC")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
        : short ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={addMoney}>{t("Add money")}<RiArrowRightSLine size={20} aria-hidden="true" /></button>
        : <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-review-donation"
          disabled={tooSmall || insufficient || busy || recovery !== "ready" || auth !== "signedIn" || spending.status !== "ready" || (usdcCause && !usdcLine)}
          aria-busy={busy || undefined} onClick={() => void startReview()}>{busy ? t("Preparing…") : t("Review donation")}{busy ? <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" /> : <RiArrowRightSLine size={20} aria-hidden="true" />}</button>
        : step === "review" ? preview ? <>
          {/* Confirm shows Sending in place of this bar, so a busy button here is the Review being prepared again. */}
          <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-confirm-donation"
            disabled={busy || recovery !== "ready" || auth !== "signedIn" || handlePending || checking} aria-busy={busy || undefined} onClick={() => void confirm()}>{busy ? t("Preparing…") : t("Confirm donation")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>
        </> : <button type="button" className={`${source.btn} ${source.btnPrimary}`} disabled={!reviewLoaded} onClick={() => void backToAmount()}>{t("Back to amount")}</button>
          : receiptState === "confirmed" && receipt ? <>
            <button type="button" className={`${source.btn} ${source.btnSecondary}`} onClick={() => setSharing(true)}>
              <RiShareLine size={18} aria-hidden="true" /> {t("Share")}</button>
            <button type="button" className={`${source.btn} ${source.btnPrimary}`} data-testid="cause-v2-donation-done" onClick={toCause}>{t("Done")}</button>
          </> : receiptState === "failed" ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={() => exitFlow(FLOW_EXITS.donateAmount(id, causeV2DonatePath(id, "amount")))}>{t("Review again")}</button>
            : !tx ? <button type="button" className={`${source.btn} ${source.btnPrimary}`} onClick={toCause}>{t("Back to cause")}</button>
              : <button type="button" className={`${source.btn} ${source.btnPrimary}`} disabled={busy || auth !== "signedIn"} aria-busy={busy || undefined} onClick={() => void checkStatus()}>
                {busy ? t("Checking…") : t("Check status")}{busy && <RiLoader4Line size={18} className="sl-spin" aria-hidden="true" />}</button>}
    </div>, frame)}

    <DonorFeeInfo open={info} onClose={() => setInfo(null)} vaultAmount={split ? usd(split.vault) : "—"}
      inStages={campaign.config.recurring && campaign.stages.length > 1} />

    {/* The app's own claim form (/username), in place: a claim brings the new name and leaves "Donate anonymously" as it
        was; Cancel leaves the donor Anonymous. After a registration was sent, Review is prepared again (see `reprepare`). */}
    <CauseSheet open={claiming} onClose={closeClaim} title={t("Choose a username")} closeLabel={t("Close")}>
      <UsernameOnboarding sheet={{ onClaimed: (name, submitted) => endClaim(name, submitted), onCancel: submitted => endClaim(null, submitted),
        onBusy: value => { claimBusy.current = value; if (value) claimSubmitted.current = true; } }} />
    </CauseSheet>

    {receiptSplit && <CausePosterSheet open={sharing} onClose={() => setSharing(false)} draw={giftPoster}
      fileName={`salapi-${id}.png`} text={typeof window === "undefined" ? detailPath : `${window.location.origin}${detailPath}`} onToast={toast.show} />}
    <CauseToast message={toast.message} open={toast.open} />
  </>;
}
