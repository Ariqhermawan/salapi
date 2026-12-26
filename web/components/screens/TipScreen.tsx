"use client";

// Tip the organizer (owner request, 5 Dec 2026). The amount card of Send (AmountCard, $2/$5/$10/$20), then Review on the
// donation's Review template (owner check, 13 Dec 2026: the same split as Donate, on one screen): You pay, From your
// Salapi balance, To @organizer with what they receive, Salapi's one fee of 2%, "Tip anonymously"
// (unticked by default per the donor display rule of 7 Dec 2026) and the send line; then Confirm and Thank you. The money moves through
// the username Send server path (app/organizer-tip-actions.ts): exact USDC through the tip router (1% Disaster Vault, 1%
// Salapi, the rest to the organizer; owner decision 13 Dec 2026), or Testnet XLM sent whole at today's CoinGecko quote
// while the USDC rollout is off for this user. The tip context is bound into the saved review on the server.
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { RiArrowLeftSLine, RiInformationFill, RiWallet3Line } from "@remixicon/react";
import { usePathname, useRouter } from "next/navigation";
import { cancelUsernameSend, myHandle } from "@/app/actions";
import { checkSubmittedOrganizerTip, confirmOrganizerTip, prepareOrganizerTip } from "@/app/organizer-tip-actions";
import { useT } from "@/components/I18nProvider";
import AccountAvatar from "@/components/AccountAvatar";
import DonorFeeInfo from "@/components/cause/DonorFeeInfo";
import AvailableWalletBalance from "@/components/AvailableWalletBalance";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import AmountCard, { Equivalent, isAmountDraft } from "@/components/wallet/AmountCard";
import { SendingDots, SendingMark, sendingStyles } from "@/components/wallet/SendingMark";
import TransferShareSheet from "@/components/wallet/TransferShareSheet";
import TypeInRow from "@/components/wallet/TypeInRow";
import TipThanks from "@/components/organizer/TipThanks";
import { useWebView } from "@/components/WebView";
import WebSendPreview, { WebSendSteps, previewAmount } from "@/components/web/WebSendPreview";
import { Card, CtaBar, EmptyState, PoweredBy, WalletButton, WalletHeader, walletStyles as kit } from "@/components/wallet/WalletKit";
import type { AvailableBalance } from "@/lib/available-balance";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { causeCopy } from "@/lib/i18n/cause-v42";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { organizerTipCopy } from "@/lib/i18n/organizer-tip";
import { moneyMessage } from "@/lib/i18n/revamp-money";
import { validateMarketPrices, type AvailableMarketPrices } from "@/lib/market-prices";
import { marketUsdToStroops } from "@/lib/money";
import { rememberOrganizerTip, tipRouterSplit, unresolvedTipKey } from "@/lib/organizer-tip";
import { passkeyApprovalMessage, startPasskeyApproval, usePasskeyCustody } from "@/lib/passkey-approval";
import { earlierSend, isSendAssetChanged, usdcSendDraft, USDC_SEND_MAX_UNITS, USDC_SEND_MIN_UNITS, type SendAsset } from "@/lib/send-asset";
import { isBalanceUnavailable, isInsufficientBalance, limitAmount, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall } from "@/lib/spend-check";
import { readAccountPhotoClient } from "@/lib/ui/account-photo-read";
import { formatLocalAmount } from "@/lib/ui/currency";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { useGoBack } from "@/lib/ui/useGoBack";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { useLocalAmount } from "@/lib/ui/useLocalAmount";
import { reviewStale, useReviewRefresh } from "@/lib/ui/useReviewRefresh";
import { sessionOwnerId } from "@/lib/ui/session-owner";
import { shortfallLine, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { formatUsdcAvailable, formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { isUsdcBalanceUnavailable, isUsdcShortfall, usdcSpendCheck, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import styles from "./TipScreen.module.css";
import donate from "./PrototypeDonationScreen.module.css";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";

const PRESETS = ["2", "5", "10", "20"];
const MAX_XLM_STROOPS = 10_000_000_000_000_000n; // ₱1,000,000,000 at 10,000,000 stroops per XLM: Send's anti-abuse bound.
/** A tip whose outcome this tab does not know: `hash` null when Confirm's answer was lost before a hash arrived. */
type Unresolved = { intentId: string; hash: string | null };
type Review = {
  intentId: string; asset: SendAsset; units: string; feeStroops: string; showUsername: boolean; sender: string;
  input: string; quote: AvailableMarketPrices | null;
  /** What the tip is in the Currency setting, "≈ Rp 200.050", at the rate it was reviewed with. */ local: string | null;
  /** Prepared through the tip router: 1% Disaster Vault and 1% Salapi come out of the tip. */
  routed: boolean;
  /** This device's clock when it was prepared (lib/ui/useReviewRefresh). */
  askedAt: number;
};
type Done = { hash: string; link: string; asset: SendAsset; units: string; input: string | null; showUsername: boolean; tipId: string | null; at: number;
  routed: boolean };

function readUnresolved(key: string): Unresolved | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<Unresolved> | null;
    return value && typeof value.intentId === "string" && (value.hash === null || (typeof value.hash === "string" && /^[a-f0-9]{64}$/.test(value.hash)))
      ? { intentId: value.intentId, hash: value.hash ?? null } : null;
  } catch { return null; }
}
const exactXlm = (stroops: string) => formatXlmDisplay(BigInt(stroops), 7);
/** "$5" for whole dollars, "$5.50" otherwise: the typed tip, as the Send headings print it. */
const usd = (text: string) => {
  const [whole = "0", fraction = ""] = text.split(".");
  const cents = fraction.replace(/0+$/, "") ? `.${fraction.padEnd(2, "0").slice(0, 2)}` : "";
  return `$${BigInt(whole || "0").toLocaleString("en-US")}${cents}`;
};

export default function TipScreen({ handle, address, sendAsset = "XLM", harnessBalance = null, harnessUsdc = null, networkFeeSponsored = false, unavailable: tipsUnavailable = false }: {
  handle: string; address: string; sendAsset?: SendAsset;
  /** USDC tip while Salapi pays the network fee (NETWORK_FEE_SPONSOR_MODE=on, FEE-SPONSORSHIP.md), as on Send: the fee is
   *  not checked against the wallet's XLM, and the review's fee row reads "Paid by Salapi". */
  networkFeeSponsored?: boolean;
  /** The tips table or the saved reviews cannot be read: no tip is offered, so an Anonymous choice is never at risk. */
  unavailable?: boolean;
  /** Dev/CI E2E harness only (null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
  harnessUsdc?: UsdcSpendingBalance | null;
}) {
  const { locale } = useT();
  usePasskeyCustody();
  const c = useMemo(() => organizerTipCopy(locale), [locale]);
  // Review's shared words read exactly as on Donate's Review (lib/i18n/cause-v42.ts).
  const cc = useMemo(() => causeCopy(locale), [locale]);
  const router = useRouter();
  const profile = `/organizer/${handle}`;
  const goBack = useGoBack(profile);
  const usdcMode = sendAsset === "USDC";
  const { prices, loading: priceLoading, refresh } = useMarketPrices();
  // A USDC tip is typed in the Currency setting (K10, lib/ui/useLocalAmount): `typed.text` is what the field holds.
  // Back from adding money, the amount is as it was left (lib/ui/come-back).
  const pathname = usePathname() ?? "";
  const [kept] = useState(() => takeKept(pathname));
  const typed = useLocalAmount(usdcMode, kept);
  const [liveBalance, setLiveBalance] = useState<AvailableBalance | null>(null);
  const [liveUsdc, setLiveUsdc] = useState<UsdcSpendingBalance | null>(null);
  // The balance is being read again after a money write (AvailableWalletBalance onChecking): its figure stays, dimmed, and
  // Review tip and Confirm tip wait for the new one (owner, 16 Dec 2026).
  const [balanceChecking, setBalanceChecking] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const [mineChecked, setMineChecked] = useState(false);
  const [myPhoto, setMyPhoto] = useState<string | null>(null);
  // Owner decision (7 Dec 2026, replacing 5 Dec): "Tip anonymously" starts unticked, so a tipper with a @username is
  // shown by it; ticking it makes the tip Anonymous, as on a Cause donation.
  const [anonymous, setAnonymous] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  // The exact dollars, which is all this screen checks, shows and sends: those reviewed, once there is a Review.
  const amount = review ? review.input : typed.usd;
  const [done, setDone] = useState<Done | null>(null);
  const [unresolved, setUnresolved] = useState<Unresolved | null>(null);
  const [phase, setPhase] = useState<"send" | "check" | null>(null);
  const [error, setError] = useState("");
  const [serverGap, setServerGap] = useState<{ amount: string; xlm?: ShortfallFigures; usdc?: UsdcShortfallFigures } | null>(null);
  const [knownFee, setKnownFee] = useState<bigint | null>(null);
  const [sharing, setSharing] = useState(false);
  const [feeInfo, setFeeInfo] = useState(false);
  const [pending, start] = useTransition();
  const busy = useRef(false);
  const owner = useRef<string | null>(null);
  const unresolvedKey = useRef<string | null>(null);
  const [ownerChecked, setOwnerChecked] = useState(false);
  const version = useRef(0);
  const organizerPhoto = usePublicAccountPhotos([address]).get(address) ?? null;

  useEffect(() => {
    let active = true;
    void myHandle().then(value => { if (active) setMine(typeof value === "string" && /^[a-z0-9_]{3,32}$/.test(value) ? value : null); })
      .catch(() => undefined).finally(() => { if (active) setMineChecked(true); });
    void readAccountPhotoClient().then(result => {
      if (!active || !result.ok) return;
      const { source, photoUrl, googlePhotoUrl } = result.profile;
      setMyPhoto(source === "custom" ? photoUrl : source === "google" ? googlePhotoUrl : null);
    }).catch(() => undefined);
    // The account first: an unresolved tip is kept per account and organizer, and restored after a reload.
    void sessionOwnerId().then(id => {
      if (!active) return;
      owner.current = id;
      unresolvedKey.current = unresolvedTipKey(id, address);
      setUnresolved(readUnresolved(unresolvedKey.current));
      setOwnerChecked(true);
    });
    return () => { active = false; };
  }, [address]);

  const balance = harnessBalance ?? liveBalance;
  const usdcLine = usdcMode ? harnessUsdc ?? liveUsdc : null;
  const usableUsdc = usdcLine?.trustline && usdcLine.authorized ? BigInt(usdcLine.availableUnits) : null;
  const quote = validateMarketPrices(prices);
  const freshQuote = quote.status === "fresh" ? quote : null;
  const usdPerXlm = freshQuote ? freshQuote.assets.xlm.prices.usd : null;
  const oneDollar = freshQuote ? marketUsdToStroops("1", freshQuote.assets.xlm.prices.usd) : null;
  const draft = usdcMode ? usdcSendDraft(amount) : null;
  const units = usdcMode ? draft?.units ?? null : freshQuote ? marketUsdToStroops(amount, freshQuote.assets.xlm.prices.usd) : null;
  const fee = knownFee ?? NETWORK_FEE_ESTIMATE_STROOPS;
  const feeSponsored = usdcMode && networkFeeSponsored;
  const belowMinimum = !!amount && units !== null && (usdcMode ? units < USDC_SEND_MIN_UNITS : oneDollar !== null && units < oneDollar);
  const tooLarge = units !== null && units > (usdcMode ? USDC_SEND_MAX_UNITS : MAX_XLM_STROOPS);
  const walletEmpty = usdcMode ? usableUsdc === 0n : balance?.availableStroops === "0";
  const usableStroops = balance ? spendLimit(balance, fee) : null;
  const clientXlmGap = !usdcMode && balance && units !== null && units > 0n ? spendShortfall(units, balance, fee) : null;
  const clientUsdcGap = (() => {
    if (!usdcMode || !usdcLine || units === null || units <= 0n) return null;
    try {
      const result = usdcSpendCheck({ amountUnits: units, usdc: usdcLine, xlm: balance ?? { availableStroops: "0" }, feeStroops: balance && !feeSponsored ? fee : 0n });
      return result.ok ? null : result;
    } catch { return null; }
  })();
  const xlmGap = clientXlmGap ?? (serverGap?.amount === typed.text ? serverGap.xlm ?? null : null);
  const usdcGap = clientUsdcGap ?? (serverGap?.amount === typed.text ? serverGap.usdc ?? null : null);
  const gapLine = usdcMode
    ? usdcGap ? usdcShortfallLine(locale, usdcGap, { recipient: handle, balanceLine: limit => c("More than your balance of {amount}.", { amount: typed.limit(usdcGap.availableUnits, limit) }) }) : null
    : xlmGap ? shortfallLine(locale, xlmGap, usdPerXlm, limit => c("More than your balance of {amount}.", { amount: limit })) : null;
  // Money added here helps where the balance is short, or where USDC is still to be turned on (Add money offers that first).
  const moneyHelps = usdcMode ? usdcGap?.reason === "balance" || usdcGap?.reason === "no_trustline" : !!xlmGap;
  const addMoney = useAddMoney(() => typed.carried, usdcMode && units !== null && usdcLine ? units - (usableUsdc ?? 0n) : null);
  const valid = units !== null && units > 0n && !belowMinimum && !tooLarge && !gapLine && !walletEmpty && (usdcMode || freshQuote !== null);
  const canReview = !pending && valid && mineChecked && ownerChecked && !balanceChecking;
  const self = mine === handle;
  // The web version on a computer (owner, 16 Dec 2026; the #462 login note): Tip reads in two columns as Send does
  // (#460), the share card a tip makes on the left and the form, then Review, on the right under its steps. Sending,
  // checking, an unresolved tip, an empty wallet and the thank-you keep the phone column.
  const web = useWebView();
  const webPanel = (step: 1 | 2, shown: string) => web ? <>
    <WebSendPreview amount={shown} name={`@${handle}`} photoUrl={organizerPhoto} />
    <WebSendSteps step={step} />
  </> : null;
  const webAttrs = (on: boolean) => on ? { "data-web-wide": "", "data-web-send": "form" } : {};
  const named = !anonymous && !!mine;

  const captureBalance = useCallback((value: AvailableBalance | null) => setLiveBalance(value), []);
  const captureUsdc = useCallback((value: UsdcSpendingBalance | null) => setLiveUsdc(value), []);

  function editAmount(value: string) {
    version.current++;
    typed.edit(value);
    setError("");
  }

  function closeReview() {
    if (busy.current) return;
    const intentId = review?.intentId;
    version.current++;
    setReview(null);
    if (intentId) void cancelUsernameSend(intentId);
  }

  /** Prepare the tip. `show` re-prepares an open review with the other display choice: the choice is part of the saved
   *  review (and its digest), so the old review is cancelled and a new one replaces it. */
  function reviewTip(show: boolean = named, replacing: Review | null = null) {
    if (!valid || units === null || (pending && !replacing) || unresolved || !mineChecked || !ownerChecked || tipsUnavailable || balanceChecking) return;
    if (replacing) void cancelUsernameSend(replacing.intentId);
    const checked = validateMarketPrices(prices);
    if (!usdcMode && checked.status !== "fresh") { void refresh(true); return; }
    // A local amount is reviewed at a fresh rate only. An open review keeps its own dollars, whatever the rate does.
    if (!replacing && typed.settle() === null) return;
    const request = ++version.current;
    const dollars = amount;
    const local = replacing ? replacing.local : usdcMode ? typed.estimate(units) : null;
    const marketQuote = !usdcMode && checked.status === "fresh" ? checked : null;
    start(async () => {
      setError("");
      const askedAt = Date.now();
      try {
        const prepared = await prepareOrganizerTip(handle, usdcMode ? { asset: "USDC", usd: draft!.usd } : units.toString(), address, show);
        if (request !== version.current) { if (prepared.ok) void cancelUsernameSend(prepared.intentId); return; }
        if (!prepared.ok) setReview(null);
        if (!prepared.ok) {
          const earlier = earlierSend(prepared);
          // An earlier tip to this organizer has no known result: its own notice and check take the form's place.
          if (earlier) keepUnresolved({ intentId: earlier.receiptId, hash: earlier.hash });
          else if (isInsufficientBalance(prepared)) {
            setServerGap({ amount: typed.text, xlm: prepared });
            if (prepared.feeStroops) setKnownFee(BigInt(prepared.feeStroops));
          } else if (isUsdcShortfall(prepared)) setServerGap({ amount: typed.text, usdc: prepared });
          else if (isBalanceUnavailable(prepared) || isUsdcBalanceUnavailable(prepared)) setError(balanceMessage(locale, prepared.error));
          else if (isSendAssetChanged(prepared)) { setError(prepared.error); router.refresh(); }
          else setError(prepared.error === "Choose someone other than yourself." ? c("You can't tip yourself.") : balanceMessage(locale, moneyMessage(locale, prepared.error)));
          return;
        }
        // [C9] The prepared transfer must be the reviewed one: the same asset and amount, to this organizer.
        const preparedUnits = "amountUnits" in prepared ? prepared.amountUnits : prepared.amountStroops;
        const preparedAsset: SendAsset = "amountUnits" in prepared ? "USDC" : "XLM";
        if (preparedAsset !== sendAsset || preparedUnits !== units.toString() || prepared.recipient !== address) {
          void cancelUsernameSend(prepared.intentId);
          setReview(null);
          setError(c("The prepared tip does not match your review. Nothing was sent."));
          return;
        }
        if (/^[1-9]\d{0,15}$/.test(prepared.feeStroops)) setKnownFee(BigInt(prepared.feeStroops));
        setReview({ intentId: prepared.intentId, asset: preparedAsset, units: preparedUnits, feeStroops: prepared.feeStroops,
          showUsername: prepared.showUsername, sender: prepared.sender, input: dollars, local, quote: marketQuote,
          routed: "routed" in prepared && prepared.routed === true, askedAt });
      } catch { if (request === version.current) setError(balanceMessage(locale, "Your available balance could not be confirmed. No transfer was prepared.")); }
    });
  }

  function keepUnresolved(value: Unresolved) {
    try { if (unresolvedKey.current) sessionStorage.setItem(unresolvedKey.current, JSON.stringify(value)); } catch { /* The screen still shows it. */ }
    setUnresolved(value);
  }
  function clearUnresolved() {
    try { if (unresolvedKey.current) sessionStorage.removeItem(unresolvedKey.current); } catch { /* Nothing kept. */ }
    setUnresolved(null);
  }

  function finish(result: { hash: string; link: string; tipId: string | null; routed?: boolean }, reviewed: Review) {
    const at = Date.now();
    // Confirm says how the reviewed transaction went: through the tip router, or whole.
    const routed = result.routed === true;
    setDone({ hash: result.hash, link: result.link, asset: reviewed.asset, units: reviewed.units, input: reviewed.input,
      showUsername: reviewed.showUsername, tipId: result.tipId, at, routed });
    // Listed on the profile at once for this account (lib/organizer-tip.ts), as the tipper chose to appear.
    if (owner.current) rememberOrganizerTip(window.sessionStorage, { intentId: reviewed.intentId, ownerId: owner.current, organizerWallet: address,
      transactionHash: result.hash, tipId: result.tipId, tipper: reviewed.showUsername && mine ? { username: mine, wallet: reviewed.sender } : null,
      asset: reviewed.asset, amountUnits: reviewed.units, confirmedAt: new Date(at).toISOString(),
      organizerUnits: routed ? tipRouterSplit(BigInt(reviewed.units)).organizer.toString() : null });
  }

  /** The open USDC review under a fresh intent, as Send's renewReview: the same payer, tip, split and display choice, or nothing
   *  changes. Nothing is sent. Null when it could not be prepared as reviewed. */
  async function renewReview() {
    const old = review;
    const usd = old?.asset === "USDC" ? usdcSendDraft(old.input)?.usd : null;
    if (!old || !usd || busy.current) return null;
    const request = version.current, askedAt = Date.now();
    const prepared = await prepareOrganizerTip(handle, { asset: "USDC", usd }, address, old.showUsername).catch(() => null);
    if (!prepared?.ok) return prepared;
    const routed = "routed" in prepared && prepared.routed === true;
    if (request !== version.current || busy.current || !("amountUnits" in prepared) || prepared.amountUnits !== old.units || prepared.sender !== old.sender
      || prepared.recipient !== address || prepared.showUsername !== old.showUsername || routed !== old.routed) {
      void cancelUsernameSend(prepared.intentId);
      return null;
    }
    setReview(current => current === old ? { ...old, intentId: prepared.intentId, feeStroops: prepared.feeStroops, askedAt } : current);
    return prepared;
  }
  const renew = useReviewRefresh(review?.asset === "USDC" && !pending ? review.askedAt : null, renewReview);

  function confirmTip() {
    const reviewed = review;
    if (!reviewed || busy.current || balanceChecking) return;
    // Past its time (the refresh failed, a phone that slept): never sent. A fresh one is prepared for the tipper to confirm.
    if (reviewed.asset === "USDC" && reviewStale(reviewed.askedAt)) {
      const request = version.current;
      start(async () => {
        setError("");
        const renewed = await renew();
        if (request !== version.current) return;
        if (renewed?.ok) { setError(moneyMessage(locale, "Review refreshed. Check the amount and send again.")); return; }
        closeReview();
        if (renewed && isUsdcShortfall(renewed)) { setServerGap({ amount: typed.text, usdc: renewed }); return; }
        const earlier = renewed && earlierSend(renewed);
        if (earlier) { keepUnresolved({ intentId: earlier.receiptId, hash: earlier.hash }); return; }
        setError(balanceMessage(locale, moneyMessage(locale, renewed?.error ?? "This confirmation expired or was already used. Review the action again.")));
        if (renewed && isSendAssetChanged(renewed)) router.refresh();
      });
      return;
    }
    if (reviewed.quote && validateMarketPrices(reviewed.quote).status !== "fresh") {
      closeReview();
      setError(c("The CoinGecko quote expired. Review the tip again."));
      void refresh(true);
      return;
    }
    // A passkey wallet approves on wallet.salapi.app first: its window opens in this tap (lib/passkey-approval.ts).
    const approval = startPasskeyApproval(reviewed.intentId);
    busy.current = true;
    setPhase("send");
    // As Send: a marker is kept before the server call, so a reload or a lost answer can never quietly become a second
    // tip. Only a confirmed outcome clears it. Nothing is sent before the passkey approves, so that tip's marker waits.
    if (!approval) keepUnresolved({ intentId: reviewed.intentId, hash: null });
    start(async () => {
      try {
        if (approval) {
          setError("");
          const outcome = await approval.wait();
          if (outcome !== "signed") { setError(passkeyApprovalMessage(outcome)); return; }
          keepUnresolved({ intentId: reviewed.intentId, hash: null });
        }
        const result = await confirmOrganizerTip(reviewed.intentId, reviewed.asset, address, reviewed.showUsername).finally(invalidateMoneyReads);
        setReview(null);
        if (!("pending" in result && result.pending === true)) clearUnresolved();
        if (result.ok) finish(result, reviewed);
        else if ("pending" in result && result.pending === true && "hash" in result && typeof result.hash === "string") {
          keepUnresolved({ intentId: reviewed.intentId, hash: result.hash });
          setError(result.error);
        }
        else if (isInsufficientBalance(result)) setServerGap({ amount: typed.text, xlm: result });
        else if (isUsdcShortfall(result)) setServerGap({ amount: typed.text, usdc: result });
        else { setError(balanceMessage(locale, moneyMessage(locale, result.error))); if (isSendAssetChanged(result)) router.refresh(); }
      } catch {
        setReview(null);
        setError(c("The response was lost. Do not tip again. Check your wallet history first."));
      } finally { busy.current = false; setPhase(null); }
    });
  }

  function checkSubmitted() {
    if (!unresolved?.hash || busy.current) return;
    const saved = { intentId: unresolved.intentId, hash: unresolved.hash };
    busy.current = true;
    setPhase("check");
    start(async () => {
      try {
        const result = await checkSubmittedOrganizerTip(saved.intentId, saved.hash);
        if (result.ok) {
          clearUnresolved();
          setError("");
          setDone({ hash: saved.hash, link: result.link, asset: sendAsset, units: "0", input: null, showUsername: false, tipId: result.tipId, at: Date.now(), routed: false });
        } else if ("pending" in result && result.pending) setError(result.error);
        else { clearUnresolved(); setError(balanceMessage(locale, moneyMessage(locale, result.error))); }
      } catch { setError(moneyMessage(locale, "The status check is unavailable. The original transaction remains unresolved; do not submit again.")); }
      finally { busy.current = false; setPhase(null); }
    });
  }

  const reviewedAmount = review ? usdcMode ? formatUsdcExact(review.units) : usd(review.input) : "";
  // What the tip router will move, exactly as the contract splits it (lib/organizer-tip.ts tipRouterSplit).
  const routedSplit = review?.routed && review.asset === "USDC" ? tipRouterSplit(BigInt(review.units)) : null;
  const availableLocal = usableUsdc !== null ? typed.available(usableUsdc) : null;
  const presets = typed.presets(usableUsdc) ?? PRESETS.map(text => {
    const presetUnits = usdcMode ? usdcSendDraft(text)?.units ?? null : freshQuote ? marketUsdToStroops(text, freshQuote.assets.xlm.prices.usd) : null;
    const limit = usdcMode ? usableUsdc : usableStroops;
    return { label: formatLocalAmount(Number(text), "en"), text, off: limit !== null && presetUnits !== null && presetUnits > limit };
  });

  if (phase === "send") return <div className={`${kit.screen} ${styles.screen}`}>
    <div className={styles.sendingTop}><PoweredBy /></div>
    <section className={`${styles.sending} ${sendingStyles.sending}`} role="status" aria-live="polite" aria-atomic="true">
      <SendingMark />
      <h1 className={kit.h5}>{c("Sending {amount} to @{handle}", { amount: reviewedAmount || usd(amount), handle })}</h1>
      <p className={`${kit.paraSm} ${kit.sub}`}>{c("Keep this page open.")}</p>
      <SendingDots />
    </section>
  </div>;

  if (done) {
    // A tip confirmed by "Check submitted tip" has no reviewed amount in this tab: Thank you still says it went through.
    const shown = done.units === "0" ? null : done.asset === "USDC" ? formatUsdcList(done.units) : done.input ? usd(done.input) : null;
    const organizerGets = shown && done.routed ? formatUsdcList(tipRouterSplit(BigInt(done.units)).organizer) : null;
    return <TipThanks c={c} handle={handle} mine={mine} myPhoto={myPhoto} organizerPhoto={organizerPhoto} amount={shown} organizerGets={organizerGets}
      anonymous={done.units !== "0" && !done.showUsername} listed={!!done.tipId} link={done.link}
      onShare={shown ? () => setSharing(true) : null} onDone={() => router.replace(profile)}>
      {shown ? <TransferShareSheet open={sharing} onClose={() => setSharing(false)} direction="sent" amount={shown} name={`@${handle}`} tip
        photoUrl={organizerPhoto} at={done.at} /> : null}
    </TipThanks>;
  }

  if (review) {
    const balanceLine = usdcMode ? usableUsdc !== null ? <MoneyLine line={cc("{balance} available", { balance: MONEY_SLOT })} value={formatUsdcAvailable(usableUsdc)} checking={balanceChecking} /> : cc("Stellar Testnet wallet")
      : usableStroops !== null && usdPerXlm ? <MoneyLine line={cc("{balance} available", { balance: MONEY_SLOT })} value={limitAmount(usableStroops, usdPerXlm)} checking={balanceChecking} /> : cc("Stellar Testnet wallet");
    const usdc = review.asset === "USDC" ? formatUsdcExact(review.units).slice(1) : "";
    return <>
      <div className={`${donate.screen} ${donate.review} ${styles.webTip}`} data-testid="tip-review" data-tip-screen="review" data-one-page="" {...webAttrs(web)}>
        {webPanel(2, reviewedAmount)}
        <header className={donate.header}>
          <button type="button" aria-label={c("Back")} onClick={closeReview}><RiArrowLeftSLine size={20} aria-hidden="true" /></button>
          <div className={donate.headerText}><h1>{c("Review tip")}</h1></div>
        </header>
        <div className={donate.total}><strong>{reviewedAmount}</strong><span>{cc("You pay")}{review.local ? ` · ${review.local}` : null}</span></div>
        <h2 className={donate.groupLabel}>{c("From")}</h2>
        <section className={donate.breakdown}><div className={donate.row}>
          <span className={donate.rowIcon} aria-hidden="true"><RiWallet3Line size={20} /></span>
          <span className={donate.rowMain}><strong>{cc("Salapi balance")}</strong><small>{balanceLine}</small></span>
        </div></section>
        {/* The organizer is who receives a tip: Donate's highlighted "Cause receives" card, with their photo. */}
        <h2 className={donate.groupLabel}>{c("To")}</h2>
        <section className={`${donate.breakdown} ${donate.causeReceives}`} data-tip-row="organizer"><div className={donate.row}>
          <span className={donate.person} aria-hidden="true"><AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={organizerPhoto} size={40} alt="" /></span>
          <span className={donate.rowMain}><span className={donate.rowName}><strong>@{handle}</strong></span><small>{cc("Arrives instantly.")}</small></span>
          <strong className={donate.value}>{routedSplit ? formatUsdcExact(routedSplit.organizer) : reviewedAmount}<small>{routedSplit ? "98%" : "100%"}</small></strong>
          <span className={donate.slot} />
        </div></section>
        {/* A USDC tip goes through the tip router, whose two parts of 1% are one Salapi fee here (Ariq, 25 Dec 2026): added in
            units, and the i says what it pays for. An XLM tip goes whole. */}
        <section className={donate.breakdown}>
          <div className={donate.row} data-tip-row="platform"><span className={`${donate.rowIcon} ${donate.platformIcon}`} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- Salapi's mark, as on Donate */}
            <img src="/salapi-mark-prototype.svg" width={28} height={28} alt="" /></span>
            <span className={donate.rowMain}><strong>Salapi</strong><small>{cc("Platform fee")}</small></span>
            <strong className={donate.value}>{routedSplit ? <>{formatUsdcExact(routedSplit.vault + routedSplit.salapi)}<small>2%</small></> : c("Free")}</strong>
            <span className={donate.slot}>{routedSplit ? <button type="button" className={donate.info} aria-label={cc("What is the platform fee?")} aria-haspopup="dialog"
              onClick={() => setFeeInfo(true)}><RiInformationFill size={18} aria-hidden="true" /></button> : null}</span></div>
        </section>
        {/* Donor display rule (owner, 7 Dec 2026): "Tip anonymously" unticked by default shows @username; ticked, or
            without a username, the tip is Anonymous. The choice is part of the saved review, so changing it prepares the
            tip again. */}
        <div className={donate.showName} data-testid="tip-show-username">
          <input id="tip-show-username" type="checkbox" checked={mine ? !review.showUsername : anonymous} disabled={!mine || pending}
            aria-describedby="tip-show-username-state" onChange={event => { setAnonymous(event.target.checked); reviewTip(!event.target.checked, review); }} />
          <span><label htmlFor="tip-show-username"><strong>{c("Tip anonymously")}</strong></label>
            <small id="tip-show-username-state" role="status">{mine ? review.showUsername ? c("@{name} and your profile photo show in @{handle}’s public tips.", { name: mine, handle })
              : c("Your @username is hidden in @{handle}’s public tips. Stellar transactions are public.", { handle }) : <>{c("Shown as Anonymous in Salapi. Stellar transactions are public.")}{" "}
              <Link className={donate.claimLink} href={`/username?${new URLSearchParams({ next: `${profile}/tip` })}`}>{c("Claim a username to show it.")}</Link></>}</small></span>
        </div>
        {/* A USDC tip names no XLM (owner decision, 7 Dec 2026): its line says only that Salapi pays the network fee. */}
        <p className={donate.escrowNote}>{review.asset === "USDC" ? feeSponsored
          ? cc("You send {usdc} USDC on Stellar Testnet. Network fee · Paid by Salapi.", { usdc }) : cc("You send {usdc} USDC on Stellar Testnet.", { usdc })
          : cc("You send {xlm} XLM on Stellar Testnet. Network fee up to {fee} XLM.", { xlm: exactXlm(review.units), fee: exactXlm(review.feeStroops) })}</p>
        {error ? <p role="alert" className={donate.error}>{error}</p> : null}
      </div>
      {/* Where Review tip was. */}
      <CtaBar approves={`${review.asset} ${review.units} ${review.routed} ${feeInfo}`}><WalletButton busy={pending} disabled={pending || !mineChecked || balanceChecking} onClick={confirmTip}>{c("Confirm tip")}</WalletButton></CtaBar>
      <DonorFeeInfo open={feeInfo ? "platform" : null} onClose={() => setFeeInfo(false)} tip="new" />
    </>;
  }

  const webForm = web && !phase && !unresolved && !self && !tipsUnavailable && !walletEmpty;
  return <div className={`${kit.screen} ${styles.screen} ${styles.webTip}`} data-tip-screen="form" data-unresolved={unresolved ? "" : undefined} {...webAttrs(webForm)}>
    {webForm ? webPanel(1, previewAmount(amount)) : null}
    <WalletHeader title={phase === "check" ? c("Checking the original transaction…") : c("Tip")} backLabel={c("Back")}
      onBack={phase ? undefined : goBack} />
    <div className={styles.content}>
      <section className={styles.recipient} aria-label={c("To")}>
        <AccountAvatar name={handle.replaceAll("_", " ")} photoUrl={organizerPhoto} size={48} alt="" />
        <div><strong>@{handle}</strong><small>{usdcMode ? c("98% goes to @{handle}’s own wallet and 2% to Salapi. It is a thank-you to the organizer, not a donation to a cause.", { handle })
          : c("Goes straight to @{handle}’s own wallet. It is a thank-you to the organizer, not a donation to a cause.", { handle })}</small></div>
      </section>
      {unresolved ? <Card>
        <p role="status" className={styles.note}>{unresolved.hash ? c("This tip may already have been accepted. Check only this hash; do not tip again.")
          : c("The response was lost. Do not tip again. Check your wallet history first.")}</p>
        {unresolved.hash ? <p className={styles.hash}>{unresolved.hash}</p> : null}
        <div className={styles.stack}>
          {unresolved.hash ? <WalletButton busy={phase === "check"} disabled={pending} onClick={checkSubmitted}>{c("Check submitted tip")}</WalletButton> : null}
          <WalletButton kind="secondary" onClick={() => router.push("/activity")}>{c("Open wallet history")}</WalletButton>
          {/* Never blocked for good: once the wallet history has been checked, the notice can be cleared. */}
          <WalletButton kind="secondary" disabled={pending} onClick={() => { clearUnresolved(); setError(""); }}>{c("I checked my wallet history. Clear this notice")}</WalletButton>
        </div>
      </Card> : tipsUnavailable ? <Card><p role="status" className={styles.note}>{c("Tips are unavailable right now. Try again later.")}</p></Card>
        : self ? <Card><p role="alert" className={styles.note}>{c("You can't tip yourself.")}</p></Card> : <>
        {usdcMode ? harnessUsdc === null && harnessBalance === null ? <AvailableWalletBalance headless asset="USDC" onBalance={captureBalance} onUsdc={captureUsdc} onChecking={setBalanceChecking} /> : null
          : harnessBalance === null ? <AvailableWalletBalance headless marketPrices={prices} onBalance={captureBalance} onChecking={setBalanceChecking} /> : null}
        {walletEmpty ? <Card><EmptyState art="wallet" small title={c("Your wallet is empty")} line={c("Add money to tip.")} /></Card>
          : <AmountCard id="tip-amount" label={c("Amount · USD").replace("USD", typed.code)} regionLabel={c("Amount")} text={typed.text} onChange={editAmount}
            symbol={typed.symbol} local={typed.local} accept={text => typed.accepts(text, isAmountDraft)} onGo={canReview ? () => reviewTip() : null}
            presets={presets} presetsLabel={c("Quick amounts")} invalid={belowMinimum || !!gapLine || undefined}
            sub={<>
              <span className={kit.block} data-available="">{usdcMode ? usableUsdc !== null ? <>
                {/* In the typed currency first, then the other, as on Send. */}
                <MoneyLine line={c("Available {amount}", { amount: MONEY_SLOT })} value={typed.local ? availableLocal ?? formatUsdcAvailable(usableUsdc) : formatUsdcAvailable(usableUsdc)} checking={balanceChecking} />
                {availableLocal ? <> · <MoneyFlow value={typed.local ? formatUsdcAvailable(usableUsdc) : availableLocal} checking={balanceChecking} /></> : null}</> : null
                : usableStroops !== null ? <MoneyLine line={c("Available {amount}", { amount: MONEY_SLOT })} value={limitAmount(usableStroops, usdPerXlm)} checking={balanceChecking} /> : null}</span>
              <TypeInRow typed={typed} units={units} onFlip={() => { version.current++; setError(""); typed.flip(); }} />
              {!usdcMode && freshQuote && units !== null && units > 0n ? <span className={kit.block}>≈ <Equivalent value={formatXlmDisplay(units, 2)} /> XLM</span> : null}
              {!usdcMode && !freshQuote ? <span className={styles.quote} role="status">
                {priceLoading ? c("Loading the CoinGecko quote…") : c("A fresh CoinGecko quote is unavailable.")}
                {!priceLoading ? <button type="button" className={kit.link} onClick={() => void refresh(true)}>{c("Refresh quote")}</button> : null}
              </span> : null}
              {belowMinimum ? <span className={`${kit.hintError} ${kit.block}`} role="status">{typed.minimum(c("Enter $1 or more."))}</span> : null}
              {gapLine ? <span className={`${kit.hintError} ${kit.block}`} role="status" data-shortfall={usdcGap?.reason ?? ""}>{gapLine}</span> : null}
              {gapLine && moneyHelps ? <span data-add-money=""><button type="button" className={kit.link} onClick={addMoney}>{c("Add money")}</button></span> : null}
            </>} />}
        <p className={styles.formNote}>{usdcMode ? c("Testnet USDC has no real value.")
          : c("Testnet XLM has no real value. The amount is sent at today’s CoinGecko quote.")}</p>
      </>}
      {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    </div>
    {!unresolved && !self && !tipsUnavailable ? <CtaBar>
      {walletEmpty ? <WalletButton chevron onClick={addMoney}>{c("Add money")}</WalletButton>
        : <WalletButton chevron disabled={!canReview} busy={pending && !review} onClick={() => reviewTip()}>{c("Review tip")}</WalletButton>}
    </CtaBar> : null}
  </div>;
}
