"use client";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { myHandle, confirmUsernameSend, prepareUsernameSend, cancelUsernameSend, lookupRecipient, checkSubmittedTransfer, checkSendReceipt, unresolvedSendReceipt } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { T, Ico, Btn } from "@/components/ui/kit";
import AccountAvatar from "@/components/AccountAvatar";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { recipientUsername, RECIPIENT_USERNAME_PATTERN } from "@/lib/recipient-review";
import { useGoBack } from "@/lib/ui/useGoBack";
import { reviewStale, useReviewRefresh } from "@/lib/ui/useReviewRefresh";
import { CURRENCY, formatLocalAmount, pesoFromLocal } from "@/lib/ui/currency";
import { usdShort } from "@/lib/ui/usd-short";
import { isBalanceUnavailable, isInsufficientBalance, limitAmount, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall, type InsufficientBalanceResult } from "@/lib/spend-check";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, usdcShortfallLine, type ShortfallFigures, type UsdcShortfallFigures } from "@/lib/ui/shortfall-line";
import { formatLocalText, formatUsdcAvailable, formatUsdcExact, formatUsdcList } from "@/lib/usdc-money";
import { isUsdcBalanceUnavailable, isUsdcRecipientReason, isUsdcShortfall, usdcSpendCheck, type UsdcShortfallResult, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { isSendAssetChanged, usdcSendDraft, USDC_SEND_MAX_UNITS, USDC_SEND_MIN_UNITS, type SendAsset } from "@/lib/send-asset";
import { localToStroops, marketUsdToStroops, pesosToStroopsExact, STROOPS_PER_XLM, type MoneyInput } from "@/lib/money";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue, validateMarketPrices, type AvailableMarketPrices } from "@/lib/market-prices";
import { isLocalPreview, localPreviewUsername, PREVIEW_WALLET, previewUsdcBalanceCents } from "@/lib/local-preview";
import { recordPreviewTransfer } from "@/lib/local-preview-history";
import { listRecentSendRecipients, listRecentSendRecipientWallets, rememberRecentSendRecipient } from "@/lib/ui/recent-send-recipients";
import type { Locale } from "@/lib/i18n/config";
import styles from "./SendRevamp.module.css";
import SuccessMotion from "@/components/ui/SuccessMotion";
import TransferMotion from "@/components/ui/TransferMotion";
import AvailableWalletBalance from "@/components/AvailableWalletBalance";
import type { AvailableBalance } from "@/lib/available-balance";
import { RiCheckLine, RiExternalLinkLine } from "@remixicon/react";
import { walletCopy } from "@/lib/i18n/wallet-parity";
import { useOwnAccountPhoto } from "@/lib/ui/useOwnAccountPhoto";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { track } from "@/lib/analytics";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import { useLocalAmount } from "@/lib/ui/useLocalAmount";
import TypeInRow from "@/components/wallet/TypeInRow";
import AmountCard, { Equivalent, isAmountDraft } from "@/components/wallet/AmountCard";
import { SendingDots, SendingMark, sendingStyles } from "@/components/wallet/SendingMark";
import WalletReceipt, { ReceiptRoute } from "@/components/wallet/WalletReceipt";
import { useExitValue } from "@/lib/ui/useExitDelay";
import TransferShareSheet from "@/components/wallet/TransferShareSheet";
import { Card, CopyRow, CtaBar, EmptyState, FieldHint, ListRow, PoweredBy, WalletButton, WalletHeader, initials, shortAddress as walletShortAddress, usePressGuard, walletStyles as kit } from "@/components/wallet/WalletKit";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { keepActivityAfterWrite } from "@/lib/ui/private-read";
import { useWebView } from "@/components/WebView";
import WebSendPreview, { WebSendSteps, previewAmount } from "@/components/web/WebSendPreview";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import { passkeyApprovalMessage, startPasskeyApproval, usePasskeyCustody } from "@/lib/passkey-approval";
import { sessionCookieOwner } from "@/lib/ui/session-owner";
import { useBackCloses } from "@/lib/ui/useBackCloses";

const QUICK: Record<Locale, string[]> = { en: ["2", "5", "10", "20"], tl: ["100", "500", "1000", "2000"], id: ["20000", "50000", "100000", "200000"], vi: ["50000", "100000", "200000", "500000"] };
const MAX_TRANSFER_STROOPS = pesosToStroopsExact("1000000000")!;
/** The earlier send whose result is not known, when that is why the server prepared nothing (app/actions.ts). */
const earlierSend = (answer: object): UnresolvedSend | null => "pending" in answer && "hash" in answer && "receiptId" in answer
  && typeof answer.hash === "string" && typeof answer.receiptId === "string" ? { hash: answer.hash, receiptId: answer.receiptId } : null;
const UNRESOLVED_SEND_KEY = "salapi:testnet:unresolved-send:v1";
/** An unresolved send: its hash once known, and its review, whose server receipt (D4) survives this tab, a sign-out and
 *  another device. Stored as "unknown:<review id>", "<hash>" or "<hash>:<review id>", and as "unknown" by earlier versions. */
type UnresolvedSend = { hash: string | null; receiptId?: string | null };
/** Every account keeps its own: who signs in after it in this tab gets the form, and it gets its check back later. Without
 *  a known account, and for what earlier versions stored, it is the key alone. */
const unresolvedSendKey = () => { const owner = sessionCookieOwner(); return owner ? `${UNRESOLVED_SEND_KEY}:${owner}` : UNRESOLVED_SEND_KEY; };
const RECEIPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** An XLM review keeps its quoted stroops and USD estimate; a USDC review is exact units ("$" is one USDC), no estimate. */
type ReviewedAmount = { asset?: undefined; amountStroops: string; usdEstimate: string | null }
  | { asset: "USDC"; amountUnits: string; usdEstimate: null };
/** `fieldText` is the amount field as reviewed (a shortfall answer is matched to it); `typedLine` says what a local amount
 *  was and the rate that fixed its USDC ("Rp 200.000 at 1 USDC ≈ Rp 18.421"), null when dollars were typed. `askedAt` is
 *  this device's clock when it was prepared (lib/ui/useReviewRefresh), `sender` the wallet that pays it. */
type ReviewedTransfer = ReviewedAmount & { username: string; address: string; input: MoneyInput; marketQuote: AvailableMarketPrices | null; intentId: string | null; feeStroops: string | null; fieldText: string; typedLine: string | null; askedAt: number; sender: string | null };
type RecipientSuggestion = { username: string; wallet: string };
type SuggestionState = { prefix: string; status: "loading" | "ready" | "unavailable"; items: RecipientSuggestion[] };

function exactXlm(stroops: string) {
  const units = BigInt(stroops);
  return `${units / STROOPS_PER_XLM}.${String(units % STROOPS_PER_XLM).padStart(7, "0")}`;
}

function reviewAmount(input: MoneyInput) {
  if (input.currency !== "en") return formatLocalAmount(Number(input.amount), input.currency);
  const [whole = "0", fraction = ""] = input.amount.split(".");
  const groupedWhole = BigInt(whole || "0").toLocaleString("en-US");
  return `$${groupedWhole}.${fraction.padEnd(2, "0")}`;
}

/** The sending and success headings print dollars as the source's usdShort does: "$5" for whole dollars and "$3.30"
 *  otherwise. Local-only demos keep their locale formatting. */
function headingAmount(input: MoneyInput) {
  return input.currency === "en" ? usdShort(input.amount) : formatLocalAmount(Number(input.amount), input.currency);
}

/** The USDC spend rule on the screen (lib/usdc-spend-check.ts): the amount against USDC available only, and the fee (the
 *  last one prepared, or the ceiling) against XLM available. Until the XLM read arrives the server checks the fee. */
function usdcGapFor(units: bigint, usdc: UsdcSpendingBalance, xlm: AvailableBalance | null, feeStroops: bigint): UsdcShortfallFigures | null {
  try {
    const result = usdcSpendCheck({ amountUnits: units, usdc, xlm: xlm ?? { availableStroops: "0" }, feeStroops: xlm ? feeStroops : 0n });
    return result.ok ? null : result;
  } catch { return null; }
}

function readUnresolvedSend(stored: string | null): UnresolvedSend | null {
  const [sent, receiptId] = (stored ?? "").split(":");
  if (sent !== "unknown" && !/^[a-f0-9]{64}$/.test(sent)) return null;
  const hash = sent === "unknown" ? null : sent;
  return receiptId && RECEIPT_ID.test(receiptId) ? { hash, receiptId } : { hash };
}
const forAccount = (receiptId: string) => `${sessionCookieOwner()}:${receiptId}`;
/** The marker of the account that is signed in, unless the server said that its review is another account's (`foreign`). */
function storedUnresolvedSend(foreign: string | null = null): UnresolvedSend | null {
  if (isLocalPreview || typeof window === "undefined") return null;
  try {
    const saved = readUnresolvedSend(sessionStorage.getItem(unresolvedSendKey()) ?? sessionStorage.getItem(UNRESOLVED_SEND_KEY));
    return saved?.receiptId && forAccount(saved.receiptId) === foreign ? null : saved;
  } catch { return null; }
}
/** The same transfer: by its hash once both name one, else by its review. */
const sameSend = (a: UnresolvedSend, b: UnresolvedSend) =>
  !(a.hash && b.hash) && (a.receiptId || b.receiptId) ? a.receiptId === b.receiptId : a.hash === b.hash;

export default function SendScreen({ initialTo, harnessBalance = null, sendAsset = "XLM", harnessUsdc = null, networkFeeSponsored = false, initialSpending = null }: {
  initialTo?: string;
  /** USDC Send while Salapi pays the network fee (NETWORK_FEE_SPONSOR_MODE=on, FEE-SPONSORSHIP.md; app/send/(form)/page.tsx):
   *  the fee is not checked against the wallet's XLM, and the fee row reads "Network fee · Paid by Salapi". */
  networkFeeSponsored?: boolean;
  /** Dev/CI E2E harness only (the route passes null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
  /** The asset this viewer's Send moves, chosen on the server by the USDC rollout switch (app/send/(form)/page.tsx). XLM, the
   *  default, is the flow exactly as before; the screen never reads the switch itself. */
  sendAsset?: SendAsset;
  /** Dev/CI E2E harness only: a set Circle USDC line for USDC Send (null in production). */
  harnessUsdc?: UsdcSpendingBalance | null;
  /** The spendable-balance read the page started while it rendered (app/send/(form)/page.tsx); the balance card checks it. */
  initialSpending?: Promise<unknown> | null;
}) {
  usePasskeyCustody();
  const { t, currency, locale } = useT();
  const m = moneyCopy(locale);
  const w = walletCopy(locale);
  // Send46 is a USD-first flow; production always quotes this USD input to the
  // exact Testnet XLM amount. Local-only simulations retain their locale demo.
  const sendCurrency: Locale = isLocalPreview ? currency : "en";
  const { prices, loading: priceLoading, refresh } = useMarketPrices();
  const router = useRouter();
  const goBack = useGoBack("/");
  const [mine, setMine] = useState<string | null>(isLocalPreview ? PREVIEW_WALLET.handle : null);
  const ownPhoto = useOwnAccountPhoto();
  const [recentRecipients, setRecentRecipients] = useState<string[]>([]);
  const [suggestionState, setSuggestionState] = useState<SuggestionState | null>(null);
  const [liveBalance, setLiveBalance] = useState<AvailableBalance | null>(null);
  const spendBalance = harnessBalance ?? liveBalance;
  const availableStroops = spendBalance?.availableStroops ?? null;
  // USDC Send (a preview owner, or everyone once the rollout is `default`): the typed dollars are exact USDC units, with
  // no market quote, and the Stellar network fee is paid from the wallet's XLM (DESIGN.md §1.4, §1.5).
  const usdcMode = !isLocalPreview && sendAsset === "USDC";
  const [liveUsdc, setLiveUsdc] = useState<UsdcSpendingBalance | null>(null);
  // The balance is being read again after a money write (AvailableWalletBalance onChecking): its figure stays, dimmed, and
  // Review and Send wait for the new one (owner, 16 Dec 2026).
  const [balanceChecking, setBalanceChecking] = useState(false);
  const usdcLine = usdcMode ? harnessUsdc ?? liveUsdc : null;
  // What a USDC line can spend now (0 unless Circle authorized it); null while unknown or without a usable line.
  const usableUsdcUnits = usdcLine?.trustline && usdcLine.authorized ? BigInt(usdcLine.availableUnits) : null;
  const [serverUsdcShortfall, setServerUsdcShortfall] = useState<(UsdcShortfallFigures & { amount: string }) | null>(null);
  // The server's answer for this exact amount (it adds the network fee and rereads the wallet); typing clears it.
  const [serverShortfall, setServerShortfall] = useState<(ShortfallFigures & { amount: string }) | null>(null);
  // The last network fee a prepared transfer named; until then a fixed ceiling is left for it.
  const [knownFee, setKnownFee] = useState<bigint | null>(null);
  // "Your available balance could not be confirmed" for this amount, shown under the amount with a retry.
  const [balanceUnconfirmed, setBalanceUnconfirmed] = useState<string | null>(null);
  const [previewBalanceCents, setPreviewBalanceCents] = useState(241_226);
  // Back from adding money, the form is as it was left: same person, same amount (src/lib/comeBack.ts useKept).
  const [kept] = useState(() => isLocalPreview ? undefined : takeKept("/send"));
  const [to, setTo] = useState(kept?.to ?? initialTo ?? "");
  // K10 (Ariq, 20 Dec 2026): USDC Send is typed in the Currency setting (lib/ui/useLocalAmount). `amount` is what the field
  // holds; `typed.usd` is the exact dollars it makes, and everything from here on reads those.
  const typed = useLocalAmount(usdcMode, kept);
  const amount = typed.text;
  const [recentWallets, setRecentWallets] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [recipient, setRecipient] = useState<ReviewedTransfer | null>(null);
  const [identity, setIdentity] = useState<{ username: string; address: string; handle: string | null; photoUrl: string | null } | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lookupVersion = useRef(0);
  const [pending, start] = useTransition();
  const [transferPhase, setTransferPhase] = useState<"send" | "check" | null>(null);
  const submitting = useRef(false);
  const [done, setDone] = useState<{ link?: string; address?: string; hash?: string; feeStroops?: string | null; confirmedAt?: number; statusOnly?: boolean; localReceiptSaved?: boolean; localReceiptId?: string; displayAmount?: string; posterAmount?: string; amount?: ReviewedAmount } | null>(null);
  const [err, setErr] = useState("");
  const [shareStatus, setShareStatus] = useState("");
  const [sharing, setSharing] = useState(false);
  const [unresolved, setUnresolved] = useState<UnresolvedSend | null>(null);
  const unresolvedRef = useRef<UnresolvedSend | null>(null);
  /** The account that is signed in and the review of a marker that is not its own (the server says so): it stays for the
   *  account that made it, and locks nothing until that account is back, also in this same open screen. */
  const foreignSend = useRef<string | null>(null);
  const savedSend = () => storedUnresolvedSend(foreignSend.current);
  const reviewDialog = useRef<HTMLDialogElement>(null), reviewDock = useRef<HTMLDivElement>(null);
  const closeReview = useRef<HTMLButtonElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const reviewTitle = useId();
  const reviewOpen = !!recipient && !done && !unresolved && !transferPhase;
  const showingForm = !done && !unresolved && !transferPhase;
  // The web version on a computer (owner, 16 Dec 2026): the form, and its confirmed receipt, sit beside the share card
  // (components/web/WebSendPreview, SendRevamp.module.css). Sending keeps the card on the left, "ready when it arrives",
  // with the steps and the paper plane on the right (K9, 20 Dec 2026). Checking and an unresolved send keep the phone column.
  const web = useWebView();
  const webSending = web && !isLocalPreview && transferPhase === "send" && !!recipient;
  const webSend = web && (showingForm || webSending || !!done && !isLocalPreview && !done.statusOnly && !!done.posterAmount);
  const clean = recipientUsername(to);
  const canSuggest = /^[a-z0-9_]{2,32}$/.test(clean);
  const currentSuggestionState = suggestionState?.prefix === clean ? suggestionState : null;
  const quote = validateMarketPrices(prices);
  const freshQuote = quote.status === "fresh" ? quote : null;
  const oneDollarStroops = freshQuote ? marketUsdToStroops("1", freshQuote.assets.xlm.prices.usd) : null;
  const usdcDraft = usdcMode ? usdcSendDraft(typed.usd) : null;
  // XLM: stroops quoted from the typed dollars. USDC: the dollars (typed, or made by a local amount) as exact units.
  const units = isLocalPreview
    ? localToStroops(amount, sendCurrency)
    : usdcMode ? usdcDraft?.units ?? null
    : freshQuote && marketUsdToStroops(amount, freshQuote.assets.xlm.prices.usd);
  const belowMinimum = usdcMode ? !!amount && units !== null && units < USDC_SEND_MIN_UNITS
    : !isLocalPreview && !!amount && units !== null
    && oneDollarStroops !== null && units < oneDollarStroops;
  // Under the $1 minimum (or an empty wallet, which needs no quote to know) there is no amount to type.
  const walletBelowMinimum = usdcMode ? usableUsdcUnits !== null && usableUsdcUnits < USDC_SEND_MIN_UNITS
    : !isLocalPreview && availableStroops !== null
    && (availableStroops === "0" || oneDollarStroops !== null && BigInt(availableStroops) < oneDollarStroops);
  const walletEmpty = usdcMode ? usableUsdcUnits === 0n : availableStroops === "0";
  const displayPesos = pesoFromLocal(Number(amount), sendCurrency);
  const withinAmountLimit = (!isLocalPreview || (Number.isFinite(displayPesos) && displayPesos <= 1_000_000_000))
    && (units === null || units <= (usdcMode ? USDC_SEND_MAX_UNITS : MAX_TRANSFER_STROOPS));
  const draftUsdEstimate = !isLocalPreview && !usdcMode && freshQuote && units !== null && units > 0n
    ? formatMarketValue(units.toString(), freshQuote, "en") : null;
  const self = !!mine && clean === mine.toLowerCase();
  const validUsername = RECIPIENT_USERNAME_PATTERN.test(clean);
  // Checked as the person types, so the field says what is wrong before Review is tapped (Send46.tsx 75-79).
  // The verified prefix suggestions are the people list; Review still exact-resolves the registry.
  const suggested = !isLocalPreview && currentSuggestionState?.status === "ready"
    ? currentSuggestionState.items.filter(item => item.username !== mine) : null;
  // Each suggested person's profile photo (lib/public-account-photo.ts), filled in after the list draws.
  const suggestionPhotos = usePublicAccountPhotos(suggested?.map(item => item.wallet) ?? []);
  const exactMatch = suggested?.find(item => item.username === clean) ?? null;
  const noOneMatches = w("No one matches “{text}”.", { text: to.trim() });
  const toError = !clean || isLocalPreview ? null
    : self ? w("@{username} is your own username.", { username: clean })
      : /[^a-z0-9_]/.test(clean) || clean.length > 32 ? noOneMatches
        : suggested && suggested.length === 0 ? (validUsername ? w("No one uses @{username}. Check the spelling.", { username: clean }) : noOneMatches)
          : null;
  // A known person is needed to review, as in the source; while suggestions are unavailable the exact lookup decides.
  const knownRecipient = isLocalPreview || !!exactMatch || currentSuggestionState?.status === "unavailable";
  // Spendable is the native balance less Stellar's minimum reserve and liabilities (/api/account/spending).
  // The amount and the network fee on top must fit: before Review the fee is the last one prepared, or a ceiling.
  const feeAllowance = knownFee ?? NETWORK_FEE_ESTIMATE_STROOPS;
  const usdPerXlm = freshQuote ? freshQuote.assets.xlm.prices.usd : null;
  const clientShortfall = !isLocalPreview && !usdcMode && spendBalance && units !== null && units > 0n ? spendShortfall(units, spendBalance, feeAllowance) : null;
  const shortfall: ShortfallFigures | null = clientShortfall ?? (serverShortfall?.amount === amount ? serverShortfall : null);
  // USDC: the amount never draws on the fee, and the fee never on the amount; a trustline answer comes first.
  const feeSponsored = usdcMode && networkFeeSponsored;
  const clientUsdcGap = usdcMode && usdcLine && units !== null && units > 0n ? usdcGapFor(units, usdcLine, spendBalance, feeSponsored ? 0n : feeAllowance) : null;
  const usdcGap = clientUsdcGap ?? (serverUsdcShortfall?.amount === amount ? serverUsdcShortfall : null);
  // What can be typed: spendable less the fee, floored, so the "Available" figure is never itself refused.
  const usableStroops = !isLocalPreview && spendBalance ? spendLimit(spendBalance, feeAllowance) : null;
  const insufficient = usdcMode ? !!usdcGap : !!shortfall;
  const addMoney = useAddMoney(() => ({ to, ...typed.carried }), usdcMode && units && usableUsdcUnits !== null ? units - usableUsdcUnits : null);
  const reviewAvailable = usdcMode ? usableUsdcUnits !== null ? formatUsdcAvailable(usableUsdcUnits) : null
    : !isLocalPreview && spendBalance && recipient
    ? limitAmount(spendLimit(spendBalance, recipient.feeStroops ? BigInt(recipient.feeStroops) : feeAllowance), usdPerXlm) : null;
  const valid = validUsername && units !== null && units > 0n && !self && !belowMinimum && !walletBelowMinimum
    && !insufficient && toError === null && knownRecipient
    && withinAmountLimit && (isLocalPreview || usdcMode || freshQuote !== null);
  const shownIdentity = recipient && identity?.username === recipient.username && identity.address === recipient.address ? identity : null;
  const recipientHandle = shownIdentity?.handle ?? recipient?.username ?? clean;
  // The recipient's photo everywhere Send shows them (Details card, Review "To", receipt, poster): the verified lookup's,
  // else the one the match list already read for that username (owner's QA, 16 Dec 2026: Review showed "A" beside a
  // share card with the photo), else the search result's photo for that exact username and wallet (K9, 20 Dec 2026: the
  // @joaquinrivera row had a photo, the share card "JO"). A username never matched before keeps its initials.
  const photoName = recipient?.username ?? (validUsername ? clean : null);
  const searchPhoto = exactMatch && exactMatch.username === photoName && (!recipient || recipient.address === exactMatch.wallet)
    ? suggestionPhotos.get(exactMatch.wallet) : undefined;
  const recipientPhoto = shownIdentity?.photoUrl ?? (photoName ? photos[photoName] : undefined) ?? searchPhoto ?? null;
  // Close slides the Review sheet down for 200 ms (source BottomSheet) while it still shows the transfer it held: Close
  // has already let the recipient go, so the sheet keeps its own copy. Send leaves at once (a new screen takes over).
  const review = useExitValue(reviewOpen && recipient ? { recipient, handle: recipientHandle, photoUrl: recipientPhoto } : null,
    (held, next) => held.recipient === next.recipient && held.handle === next.handle && held.photoUrl === next.photoUrl,
    !!(transferPhase || done || unresolved));
  const reviewShown = review !== null;
  // Send lies about where Review transfer was: a second tap approves nothing, also after the figures changed.
  const guard = usePressGuard(reviewDock, reviewOpen, review ? `${review.recipient.address} ${review.recipient.asset === "USDC" ? review.recipient.amountUnits : review.recipient.amountStroops}` : "");
  const captureAvailableBalance = useCallback((balance: AvailableBalance | null) => setLiveBalance(balance), []);
  const captureUsdc = useCallback((usdc: UsdcSpendingBalance | null) => setLiveUsdc(usdc), []);
  // "More than your balance of $X (≈ Y XLM).", or the reserve or the fee when that is what keeps it out of reach.
  // USDC: "More than your balance of $X." in exact dollars, or the trustline, or "contact Salapi support" for the fee.
  const shortfallLine = usdcMode
    ? usdcGap ? usdcShortfallLine(locale, usdcGap, { recipient: clean, balanceLine: limit => w("More than your balance of {amount}.", { amount: typed.limit(usdcGap.availableUnits, limit) }) }) : null
    : shortfall ? lineForShortfall(locale, shortfall, usdPerXlm, limit => w("More than your balance of {amount}.", { amount: limit })) : null;
  const keepShortfall = (result: InsufficientBalanceResult, forAmount: string) => {
    setServerShortfall({ amount: forAmount, reason: result.reason, spendableStroops: result.spendableStroops, limitStroops: result.limitStroops,
      reserveStroops: result.reserveStroops, feeStroops: result.feeStroops });
    if (result.feeStroops) setKnownFee(BigInt(result.feeStroops));
  };
  // A USDC answer: a recipient who cannot receive USDC (or not this much: their limit is full) is named under the
  // username; the rest belong under the amount.
  const keepUsdcShortfall = (result: UsdcShortfallResult, forAmount: string, username: string) => {
    if (isUsdcRecipientReason(result.reason)) {
      setLookupError(usdcShortfallLine(locale, result, { recipient: username }));
      return;
    }
    setServerUsdcShortfall({ amount: forAmount, reason: result.reason, availableUnits: result.availableUnits,
      xlmAvailableStroops: result.xlmAvailableStroops, feeStroops: result.feeStroops });
    if (/^[1-9]\d{0,15}$/.test(result.feeStroops)) setKnownFee(BigInt(result.feeStroops));
  };

  useEffect(() => {
    if (isLocalPreview || !canSuggest) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSuggestionState({ prefix: clean, status: "loading", items: [] });
      const query = new URLSearchParams({ prefix: clean });
      void fetch(`/api/transfers/recipient-suggestions?${query}`, {
        credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4_000)]),
      }).then(async response => {
        if (!response.ok) throw new Error("Suggestions unavailable");
        const result: unknown = await response.json();
        if (!result || typeof result !== "object" || (result as { ok?: unknown }).ok !== true
          || !Array.isArray((result as { suggestions?: unknown }).suggestions)
          || (result as { suggestions: unknown[] }).suggestions.length > 8) throw new Error("Invalid suggestions");
        const items: RecipientSuggestion[] = [];
        const seen = new Set<string>();
        for (const item of (result as { suggestions: unknown[] }).suggestions) {
          if (!item || typeof item !== "object") throw new Error("Invalid suggestion");
          const { username, wallet } = item as { username?: unknown; wallet?: unknown };
          if (typeof username !== "string" || !RECIPIENT_USERNAME_PATTERN.test(username) || !username.startsWith(clean)
            || typeof wallet !== "string" || !/^G[A-Z2-7]{55}$/.test(wallet) || seen.has(username)) throw new Error("Invalid suggestion");
          seen.add(username);
          items.push({ username, wallet });
        }
        if (active) setSuggestionState({ prefix: clean, status: "ready", items });
      }).catch(() => {
        if (active) setSuggestionState({ prefix: clean, status: "unavailable", items: [] });
      });
    }, 180);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [clean, canSuggest]);

  const canReview = !pending && valid && !balanceChecking;
  function discardRecipient() {
    const intentId = recipient?.intentId;
    lookupVersion.current++;
    setRecipient(null);
    setIdentity(null);
    if (intentId) void cancelUsernameSend(intentId);
  }
  // Never while the transfer is being sent.
  useBackCloses(reviewOpen, () => { if (!pending && !submitting.current) discardRecipient(); }, true);

  /** False when it could not be stored, and when that would write over the marker of another transfer: a late answer, or
   *  one that arrives after the account changed. */
  function retainUnresolved(value: UnresolvedSend): boolean {
    if (isLocalPreview) return false;
    const kept = storedUnresolvedSend(foreignSend.current), own = unresolvedRef.current;
    if (kept && (kept.hash || kept.receiptId) && !sameSend(kept, value) && !(own && sameSend(kept, own))) return false;
    if (typeof window !== "undefined") {
      try {
        const stored = `${value.hash ?? "unknown"}${value.receiptId ? `:${value.receiptId}` : ""}`;
        const key = unresolvedSendKey();
        sessionStorage.setItem(key, stored);
        if (sessionStorage.getItem(key) !== stored) return false;
      } catch { return false; }
    }
    unresolvedRef.current = value;
    setUnresolved(value);
    return true;
  }

  /** Holds this screen on an unresolved send, also where the browser cannot store its marker (an existing one stays). */
  function holdOn(value: UnresolvedSend) {
    if (retainUnresolved(value)) return;
    unresolvedRef.current = value;
    setUnresolved(value);
  }

  /** D4: a send left unresolved in another tab, before a sign-out or on another device is restored from its server receipt,
   *  so it is checked before anything new is sent. */
  function restoreUnresolved() {
    void unresolvedSendReceipt().then(found => {
      const current = unresolvedRef.current;
      // Only a well-formed server receipt locks the form; any other answer leaves Send as it is.
      if (!found || typeof found.hash !== "string" || !/^[a-f0-9]{64}$/.test(found.hash)
        || typeof found.receiptId !== "string" || !RECEIPT_ID.test(found.receiptId)) return;
      // A marker that names no transfer is not this one for sure: its own check settles it (checkSendReceipt(null)).
      if (submitting.current || current && (!current.hash || current.receiptId || current.hash !== found.hash)) return;
      if (retainUnresolved({ hash: found.hash, receiptId: found.receiptId })) setErr("");
    }).catch(() => undefined);
  }

  useEffect(() => {
    if (isLocalPreview) {
      const username = localPreviewUsername();
      if (username) setMine(username);
      setPreviewBalanceCents(previewUsdcBalanceCents());
      return;
    }
    const saved = storedUnresolvedSend();
    unresolvedRef.current = saved;
    // Restore browser-only session state after hydration, never in SSR output.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnresolved(saved);
    if (!saved?.receiptId) restoreUnresolved();
    myHandle().then(value => {
      const handle = typeof value === "string" && RECIPIENT_USERNAME_PATTERN.test(value) ? value : null;
      setMine(handle);
      setRecentRecipients(listRecentSendRecipients(handle));
      setRecentWallets(listRecentSendRecipientWallets(handle));
    }).catch(() => setErr("Your username could not be loaded. Please try again."));
    const requestVersion = lookupVersion;
    return () => { requestVersion.current++; };
  }, []);


  useEffect(() => {
    if (isLocalPreview || !recipient) return;
    let active = true;
    const controller = new AbortController();
    const query = new URLSearchParams({ username: recipient.username, address: recipient.address });
    // Optional photos never delay registry review or share the Server Action
    // queue with a send. Editing/unmounting discards late recipient responses.
    void fetch(`/api/transfers/recipient-identity?${query}`, {
      credentials: "same-origin", cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      if (!active) return;
      if (result.ok === false && result.code === "changed") {
        lookupVersion.current++;
        if (recipient.intentId) void cancelUsernameSend(recipient.intentId);
        setRecipient(null);
        setIdentity(null);
        setLookupError(moneyCopy(locale)("The recipient changed. Check the username again before sending."));
      } else if (result.ok === true && result.username === recipient.username && result.address === recipient.address) {
        setIdentity({ username: recipient.username, address: recipient.address,
          handle: typeof result.handle === "string" && RECIPIENT_USERNAME_PATTERN.test(result.handle) ? result.handle : null,
          photoUrl: typeof result.photoUrl === "string" ? result.photoUrl : null });
      }
    }).catch(() => { /* Optional photo failure keeps the verified wallet and initials. */ })
      .finally(() => { if (active) setPhotoLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [recipient, locale]);

  useEffect(() => {
    if (!reviewShown || !reviewDialog.current) return;
    const dialog = reviewDialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = dialog.closest(".sl-app-frame");
    const align = () => {
      if (!frame) return;
      const rect = frame.getBoundingClientRect();
      dialog.style.setProperty("--review-center", `${rect.left + rect.width / 2}px`);
      dialog.style.setProperty("--review-bottom", `${Math.max(0, window.innerHeight - rect.bottom)}px`);
      dialog.style.setProperty("--review-frame-width", `${rect.width}px`);
      dialog.style.setProperty("--review-frame-height", `${rect.height}px`);
    };
    align();
    window.addEventListener("resize", align);
    dialog.showModal();
    closeReview.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("resize", align);
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [reviewShown]);

  /** Settles this screen's transfer. A marker of another one stays: a later Send's, or another account's. */
  function clearUnresolved() {
    const settled = unresolvedRef.current;
    unresolvedRef.current = null;
    setUnresolved(null);
    try {
      if (typeof window === "undefined" || !settled) return;
      for (const key of new Set([unresolvedSendKey(), UNRESOLVED_SEND_KEY])) {
        const stored = sessionStorage.getItem(key), kept = readUnresolvedSend(stored);
        // The bare "unknown" of an earlier version names no transfer: any answer settles it.
        if (kept && (sameSend(kept, settled) || stored === "unknown")) sessionStorage.removeItem(key);
      }
    } catch { /* a stale lock is safer than a retry */ }
  }

  function editAmount(value: string) {
    lookupVersion.current++;
    typed.edit(value);
  }

  function focusAmountInput(target: EventTarget | null) {
    if (target !== amountInput.current) amountInput.current?.focus();
  }

  function reviewTransfer() {
    if (!valid || units === null || pending || balanceChecking || unresolvedRef.current) return;
    const saved = savedSend();
    if (saved) { unresolvedRef.current = saved; setUnresolved(saved); return; }
    const checkedQuote = validateMarketPrices(prices);
    // USDC needs no quote: "$" is one USDC, so no stale or missing CoinGecko price can hold a USDC Send back.
    if (!isLocalPreview && !usdcMode && checkedQuote.status !== "fresh") {
      void refresh(true);
      return;
    }
    const marketQuote = !isLocalPreview && !usdcMode && checkedQuote.status === "fresh" ? checkedQuote : null;
    // K10, the lock: a local amount is reviewed at a fresh CoinGecko rate only (a stale one is refreshed and Review waits
    // for the next tap). Review, the intent and the receipt carry that USDC; the rate is not read again.
    const settled = typed.settle();
    if (settled === null) return;
    const input: MoneyInput = isLocalPreview ? { amount, currency: sendCurrency } : { amount: settled, currency: "en" };
    const typedLine = typed.local ? m("{amount} at 1 USDC {rate}", { amount: formatLocalText(amount, typed.local), rate: typed.rate ?? "" }) : null;
    const fieldText = amount;
    const amountStroops = units.toString();
    // [C9] The tagged USDC amount: the canonical dollars the server converts itself, and the units this screen expects.
    const usdcAmount = usdcDraft;
    const usdEstimate = draftUsdEstimate;
    const request = ++lookupVersion.current;
    start(async () => {
      setErr("");
      setLookupError("");
      try {
        const r = await lookupRecipient(clean);
        if (request !== lookupVersion.current) return;
        if (r.ok) {
          if (r.address === PREVIEW_WALLET.address && isLocalPreview) { setErr(m("You cannot send to yourself.")); return; }
          const askedAt = Date.now();
          const prepared = isLocalPreview ? null
            : usdcAmount ? await prepareUsernameSend(clean, { asset: "USDC", usd: usdcAmount.usd }, r.address)
            : await prepareUsernameSend(clean, amountStroops, r.address);
          if (request !== lookupVersion.current) {
            if (prepared?.ok) void cancelUsernameSend(prepared.intentId);
            return;
          }
          if (prepared && !prepared.ok) {
            const earlier = earlierSend(prepared);
            // A balance answer belongs under the amount, with its limit, not under the username.
            if (isInsufficientBalance(prepared)) keepShortfall(prepared, amount);
            else if (isBalanceUnavailable(prepared) || isUsdcBalanceUnavailable(prepared)) setBalanceUnconfirmed(amount);
            else if (isUsdcShortfall(prepared)) keepUsdcShortfall(prepared, amount, clean);
            // The rollout changed under this page: say so, and redraw the form in the asset Send uses now.
            else if (isSendAssetChanged(prepared)) { setErr(prepared.error); router.refresh(); }
            // An earlier send has no known result: its own check comes first.
            else if (earlier) { holdOn(earlier); setErr(moneyMessage(locale, prepared.error)); }
            else setLookupError(balanceMessage(locale, moneyMessage(locale, prepared.error)));
            return;
          }
          // [C9] The prepared transfer must be the reviewed one: the same asset and, for USDC, the same exact units.
          const preparedUsdc = prepared?.ok && "asset" in prepared && prepared.asset === "USDC" ? prepared : null;
          if (prepared?.ok && (usdcAmount ? preparedUsdc?.amountUnits !== usdcAmount.units.toString() : preparedUsdc !== null)) {
            void cancelUsernameSend(prepared.intentId);
            setErr("The prepared transfer does not match your review. Nothing was sent. Review it again.");
            return;
          }
          setBalanceUnconfirmed(null);
          if (prepared?.ok && /^[1-9]\d{0,15}$/.test(prepared.feeStroops)) setKnownFee(BigInt(prepared.feeStroops));
          setIdentity(null);
          setPhotoLoading(!isLocalPreview);
          if (preparedUsdc) setRecipient({ username: r.username, address: preparedUsdc.recipient, input, asset: "USDC",
            amountUnits: preparedUsdc.amountUnits, usdEstimate: null, marketQuote: null, intentId: preparedUsdc.intentId,
            feeStroops: preparedUsdc.feeStroops, fieldText, typedLine, askedAt, sender: preparedUsdc.sender });
          else setRecipient({ username: r.username, address: prepared?.ok ? prepared.recipient : r.address, input, amountStroops,
            usdEstimate, marketQuote, intentId: prepared?.ok ? prepared.intentId : null,
            feeStroops: prepared?.ok ? prepared.feeStroops : null, fieldText, typedLine: null, askedAt, sender: prepared?.ok ? prepared.sender : null });
        } else setLookupError(r.code === "not_found"
          ? m("@{username} is not registered. Check the spelling or ask the recipient for their exact username.", { username: clean })
          : r.code === "unavailable" ? m("We could not verify this username. This does not mean it is unregistered. Try again.") : moneyMessage(locale, r.error));
      } catch { if (request === lookupVersion.current) setLookupError(m("We could not verify this username. This does not mean it is unregistered. Try again.")); }
    });
  }

  /** The open USDC review under a fresh intent: the same payer, recipient and exact units, or nothing changes (another tab
   *  may have signed in as someone else, whose wallet must never pay a Review this account opened). Nothing is
   *  sent, and the intent it replaces runs out by itself within seconds. Null when it could not be prepared as reviewed.
   *  ponytail: an XLM review also holds a price quote, which expires on its own and still sends the person back. */
  async function renewReview() {
    const old = recipient;
    const usd = old?.asset === "USDC" ? usdcSendDraft(old.input.amount)?.usd : null;
    if (!old || !usd || old.asset !== "USDC" || submitting.current || unresolvedRef.current) return null;
    const request = lookupVersion.current, askedAt = Date.now();
    const prepared = await prepareUsernameSend(old.username, { asset: "USDC", usd }, old.address).catch(() => null);
    if (!prepared?.ok) return prepared;
    // Closed, or Send already took the review this one was to replace.
    if (request !== lookupVersion.current || submitting.current || !("asset" in prepared) || prepared.asset !== "USDC"
      || prepared.sender !== old.sender || prepared.amountUnits !== old.amountUnits || prepared.recipient !== old.address) { void cancelUsernameSend(prepared.intentId); return null; }
    setRecipient(current => current === old ? { ...old, intentId: prepared.intentId, feeStroops: prepared.feeStroops, askedAt } : current);
    return prepared;
  }
  const renew = useReviewRefresh(reviewOpen && !pending && recipient?.asset === "USDC" ? recipient.askedAt : null, renewReview);

  function doSend() {
    if (!recipient || submitting.current || unresolvedRef.current || balanceChecking) return;
    // Known to be offline: said here, before the marker below could lock Send over a transfer that never left the phone.
    if (!isLocalPreview && typeof navigator !== "undefined" && navigator.onLine === false) {
      setErr(m("You're offline, so nothing was sent. Reconnect, then tap Send again."));
      return;
    }
    // Past its time (the refresh failed, a phone that slept): never sent. A fresh one is prepared for the person to send.
    if (recipient.asset === "USDC" && reviewStale(recipient.askedAt)) {
      const request = lookupVersion.current;
      start(async () => {
        setErr("");
        const renewed = await renew();
        if (request !== lookupVersion.current) return;
        if (renewed?.ok) { setErr("Review refreshed. Check the amount and send again."); return; }
        discardRecipient();
        if (renewed && isUsdcShortfall(renewed)) { keepUsdcShortfall(renewed, recipient.fieldText, recipient.username); return; }
        const earlier = renewed && earlierSend(renewed);
        if (earlier) holdOn(earlier);
        setErr(renewed?.error ?? "This confirmation expired or was already used. Review the action again.");
        if (renewed && isSendAssetChanged(renewed)) router.refresh();
      });
      return;
    }
    if (recipient.marketQuote && validateMarketPrices(recipient.marketQuote).status !== "fresh") {
      discardRecipient();
      setErr(m("The CoinGecko quote expired. Review the updated XLM amount before sending."));
      void refresh(true);
      return;
    }
    const saved = savedSend();
    if (saved) { unresolvedRef.current = saved; setUnresolved(saved); return; }
    // Save an uncertainty marker before the server call, so a reload or lost
    // response cannot quietly turn an in-flight send into a fresh confirmation.
    // It names the review, which is what the server answers about afterwards.
    if (!isLocalPreview && !retainUnresolved({ hash: null, receiptId: recipient.intentId })) {
      setErr(m("Browser storage is unavailable. Sending is blocked because an unfinished transaction could not be retained safely."));
      return;
    }
    // A passkey wallet approves on wallet.salapi.app first: its window opens in this tap (lib/passkey-approval.ts).
    const approval = !isLocalPreview && recipient.intentId ? startPasskeyApproval(recipient.intentId) : null;
    submitting.current = true;
    setTransferPhase("send");
    start(async () => {
      let lost = false;
      setErr("");
      try {
        if (isLocalPreview && recipient.asset !== "USDC") {
          const receipt = recordPreviewTransfer({ recipientHandle: recipient.username, recipientAddress: recipient.address,
            pesos: pesoFromLocal(Number(recipient.input.amount), recipient.input.currency), amountStroops: recipient.amountStroops });
          setDone({ address: recipient.address, localReceiptSaved: receipt !== null, localReceiptId: receipt?.id,
            displayAmount: formatLocalAmount(Number(recipient.input.amount), recipient.input.currency), amount: recipient });
          if (!receipt) setErr(m("This demo did not move tokens. Browser storage could not save its receipt, so it will not appear in Activity."));
          return;
        }
        if (!recipient.intentId) throw new Error("Review the transfer again before confirming.");
        if (approval) {
          const outcome = await approval.wait();
          if (outcome !== "signed") { clearUnresolved(); setErr(passkeyApprovalMessage(outcome)); return; }
        }
        // The XLM screen confirms as before; a USDC review names its asset, and the server refuses any other ([C9]).
        const r = recipient.asset === "USDC" ? await confirmUsernameSend(recipient.intentId, "USDC").finally(invalidateMoneyReads) : await confirmUsernameSend(recipient.intentId).finally(invalidateMoneyReads);
        if (r.ok) {
          // Confirmed on Stellar. No amount, asset or recipient is sent (lib/analytics).
          track("send");
          clearUnresolved();
          void keepActivityAfterWrite(r.hash);
          rememberRecentSendRecipient(mine, recipient.username, recipient.address);
          if (mine) setRecentRecipients(current => [recipient.username, ...current.filter(handle => handle !== recipient.username)].slice(0, 5));
          // A USDC receipt is exact dollars, and its poster the list figure ([C16]); the fee stays XLM.
          if ("amountUnits" in r) setDone({ link: r.link, address: r.to, hash: r.hash,
            feeStroops: recipient.feeStroops, confirmedAt: Date.now(),
            displayAmount: headingAmount(recipient.input), posterAmount: formatUsdcList(r.amountUnits),
            amount: { asset: "USDC", amountUnits: r.amountUnits, usdEstimate: null } });
          else setDone({ link: r.link, address: r.to, hash: r.hash,
            feeStroops: recipient.feeStroops, confirmedAt: Date.now(),
            displayAmount: headingAmount(recipient.input), posterAmount: reviewAmount(recipient.input),
            amount: { amountStroops: r.amountStroops, usdEstimate: recipient.usdEstimate } });
        } else if ("pending" in r && r.pending) {
          // If updating storage fails, the existing 'unknown' marker remains.
          holdOn({ hash: r.hash, receiptId: r.receiptId ?? (r.hash ? null : recipient.intentId) });
          setErr(r.error);
        } else if (isInsufficientBalance(r)) {
          // Rejected for the balance: back to the form, with the reason and the limit under the amount.
          clearUnresolved(); setRecipient(null); keepShortfall(r, recipient.fieldText);
        } else if (isUsdcShortfall(r)) {
          // USDC rejected at submit: the reread names the USDC limit, the XLM fee or the recipient's trustline.
          clearUnresolved(); setRecipient(null); keepUsdcShortfall(r, recipient.fieldText, recipient.username);
        } else { clearUnresolved(); setRecipient(null); setErr(r.error); if (isSendAssetChanged(r)) router.refresh(); }
      } catch { lost = true; setRecipient(null); setErr(m("The response was lost. Do not submit again. Verify the transaction in your wallet history; its hash was not received by this browser.")); }
      finally { submitting.current = false; setTransferPhase(null); }
      if (lost) checkSubmitted();
    });
  }

  function checkSubmitted() {
    const hash = unresolvedRef.current?.hash;
    const receiptId = unresolvedRef.current?.receiptId;
    const asker = receiptId ? forAccount(receiptId) : null;
    if (!unresolvedRef.current || submitting.current || isLocalPreview) return;
    submitting.current = true;
    setTransferPhase("check");
    start(async () => {
      try {
        // D4: a send with a server receipt is checked by that receipt (owner-scoped, verified against the review).
        const result = hash && !receiptId ? await checkSubmittedTransfer(hash) : await checkSendReceipt(receiptId ?? null);
        if (result.ok) {
          clearUnresolved();
          setDone({ link: result.link, hash: result.hash, confirmedAt: Date.now(), statusOnly: true });
          setErr("");
        } else if ("pending" in result && result.pending) {
          // Found, and still to be confirmed: its hash was the part that got lost.
          if (!hash && result.hash) retainUnresolved({ hash: result.hash, receiptId: receiptId ?? ("receiptId" in result && typeof result.receiptId === "string" ? result.receiptId : null) });
          setErr(result.error);
        }
        else if ("foreign" in result) {
          // Only when that same account is still here: the answer is about whoever was signed in when it was asked.
          foreignSend.current = receiptId && asker === forAccount(receiptId) ? asker : null; unresolvedRef.current = null; setUnresolved(null); setRecipient(null); setErr(result.error);
          restoreUnresolved(); // This account may have one of its own.
        }
        else if ("expired" in result && result.expired) { clearUnresolved(); setRecipient(null); setErr(m("This transaction expired before it reached Testnet. Nothing was sent.")); }
        else { clearUnresolved(); setRecipient(null); setErr(result.error); }
      } catch { setErr(m("The status check is unavailable. The original transaction remains unresolved; do not submit again.")); }
      finally { submitting.current = false; setTransferPhase(null); }
    });
  }
  // A send whose answer was lost: the server is asked about exactly that review (of an earlier version's marker: about this
  // wallet's last ones) as Send opens, and again once the connection is back. While it is being sent, or already asked
  // about, checkSubmitted does nothing.
  useEffect(() => {
    if (!unresolved || unresolved.hash) return;
    checkSubmitted();
    window.addEventListener("online", checkSubmitted);
    return () => window.removeEventListener("online", checkSubmitted);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new function on every render, which reads its state from refs
  }, [unresolved]);

  // A confirmed transfer shares its poster (TransferShareSheet). A status-only check knows neither the amount nor
  // the recipient, so it still shares one line of text, as the source's ReceiptView does: the share sheet on a touch
  // device, the clipboard elsewhere (src/lib/share.ts shareText and shareMessage).
  async function shareReceipt(heading: string) {
    if (done && !done.statusOnly && done.posterAmount && done.confirmedAt) { setSharing(true); return; }
    const text = `${heading} · Salapi`;
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try { await navigator.share({ text }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); setShareStatus(w("Receipt copied")); }
    catch { setShareStatus(w("Couldn’t copy the receipt")); }
  }

  // On a short phone a message under the form began behind the pinned button.
  const errorLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (err) errorLine.current?.scrollIntoView({ block: "nearest" }); }, [err, reviewOpen]);

  useEffect(() => {
    if (!shareStatus) return;
    const timer = setTimeout(() => setShareStatus(""), 2400);
    return () => clearTimeout(timer);
  }, [shareStatus]);

  // A recent recipient shows their profile photo (Send46.tsx row), asked once per person.
  const requestedPhotos = useRef(new Set<string>());
  useEffect(() => {
    if (isLocalPreview) return;
    const wanted = recentRecipients.filter(name => recentWallets[name] && !requestedPhotos.current.has(name)).slice(0, 5);
    if (!wanted.length) return;
    let active = true;
    const controller = new AbortController();
    for (const username of wanted) {
      requestedPhotos.current.add(username);
      const address = recentWallets[username];
      void fetch(`/api/transfers/recipient-identity?${new URLSearchParams({ username, address })}`, {
        credentials: "same-origin", cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      }).then(response => response.ok ? response.json() : null).then((result: { ok?: unknown; username?: unknown; address?: unknown; photoUrl?: unknown } | null) => {
        if (!active || result?.ok !== true || result.username !== username || result.address !== address || typeof result.photoUrl !== "string") return;
        setPhotos(current => ({ ...current, [username]: result.photoUrl as string }));
      }).catch(() => { /* The photo is optional; initials remain. */ });
    }
    return () => { active = false; controller.abort(); };
  }, [recentRecipients, recentWallets]);

  const pendingAmount = headingAmount(recipient ? recipient.input : { amount, currency: sendCurrency });
  const successHeading = done && !done.statusOnly && done.displayAmount
    ? m("You sent {amount} to @{username}", { amount: done.displayAmount, username: recipientHandle })
    : m("Testnet transfer confirmed");

  const pickRecipient = (username: string) => {
    lookupVersion.current++;
    setTo(username);
    setLookupError("");
    setErr("");
  };
  // One person in the list, as the source draws them: photo or initials, then the username; the chosen one is
  // bold, with its wallet under it and a check after it.
  const personRow = (username: string, wallet: string | null, photo: string | null) => {
    const selected = clean === username && (exactMatch?.username === username || wallet === null);
    return <button key={username} type="button" className={styles.match} aria-label={`@${username}`} aria-pressed={selected} onClick={() => pickRecipient(username)}>
      {photo ? <AccountAvatar name={username} photoUrl={photo} size={40} alt="" /> : <span className={styles.matchInitials} aria-hidden>{initials(username)}</span>}
      <span className={styles.matchText}>
        <span className={selected ? kit.labelMd : kit.labelSm}>@{username}</span>
        {selected && wallet ? <span className={styles.matchWallet}>{walletShortAddress(wallet)}</span> : null}
      </span>
      {selected ? <RiCheckLine size={20} className={styles.matchCheck} aria-label={w("Selected")} /> : null}
    </button>;
  };
  const presets = typed.presets(usableUsdcUnits) ?? QUICK.en.map(text => {
    if (usdcMode) {
      // USDC: a preset above the USDC available is off; the fee is XLM and never lowers it.
      const presetUnits = usdcSendDraft(text)?.units ?? null;
      return { label: formatLocalAmount(Number(text), "en"), text, off: usableUsdcUnits !== null && presetUnits !== null && presetUnits > usableUsdcUnits };
    }
    const stroops = freshQuote ? marketUsdToStroops(text, freshQuote.assets.xlm.prices.usd) : null;
    // A preset above what the wallet can cover with the fee is off, so no tap leads straight to an error (AmountCard.tsx).
    return { label: formatLocalAmount(Number(text), "en"), text, off: usableStroops !== null && stroops !== null && stroops > usableStroops };
  });
  const availableUsd = usableUsdcUnits !== null ? formatUsdcAvailable(usableUsdcUnits) : null;
  const availableLocal = usableUsdcUnits !== null ? typed.available(usableUsdcUnits) : null;
  // The web share card's dollars: the reviewed (locked) amount once there is one, else what the field makes now; a local
  // amount shows the USDC it makes, never its digits read as dollars (K10).
  const cardAmount = recipient ? recipient.input.amount : typed.usd;
  const receiptHeading = successHeading;
  // The form is one page (data-one-page, app/globals.css) while it lists no one, as Invite before friends join: a
  // signed-in sender's recent people (up to 5 rows of 60 px) or the suggestions grow past a short phone (source Send46
  // lists every recent). The marker only sets the end room under the content, so it changing moves nothing on screen.
  const listsPeople = !clean ? recentRecipients.length > 0 : !!suggested?.length;

  return (
    <div className={`${kit.screen} ${styles.screen}`} data-send-screen="true" data-send-pending={transferPhase === "send" ? "true" : undefined}
      data-one-page={showingForm && !listsPeople ? "" : undefined} data-web-wide={webSend ? "" : undefined} data-web-send={webSend ? done ? "done" : webSending ? "sending" : "form" : undefined}>
      {webSend ? <>
        <WebSendPreview amount={done?.posterAmount ?? previewAmount(cardAmount)} name={done || webSending ? `@${recipientHandle}` : validUsername ? clean : null}
          photoUrl={recipientPhoto} done={!!done} sending={webSending} at={done?.confirmedAt} />
        <WebSendSteps step={done || webSending ? 3 : reviewOpen ? 2 : 1} sending={webSending} />
      </> : null}
      {transferPhase !== "send" && !done ? <WalletHeader title={transferPhase ? m("Checking the original transaction…") : unresolved ? m("Check submitted transaction") : t("send.title")}
        backLabel={m("Back")} onBack={transferPhase ? undefined : goBack} /> : null}
      {transferPhase === "send" ? <>
        {/* Figma 48a: "Powered by Stellar" leads; no header, no back and no button. The screen leaves by itself. */}
        <div className={styles.sendingTop}><PoweredBy /></div>
        <section className={`${styles.sendingState} ${sendingStyles.sending}`} role="status" aria-live="polite" aria-atomic="true">
          <SendingMark />
          <h1 className={kit.h5}>{m("Sending {amount} to @{username}", { amount: pendingAmount, username: recipient?.username ?? clean })}</h1>
          <p className={`${kit.paraSm} ${kit.sub}`}>{m("Keep this page open.")}</p>
          <SendingDots />
        </section>
      </> : transferPhase === "check" ? <TransferMotion title={m("Checking the original transaction…")} description={m("This is a read-only check. No new transfer is being submitted.")} /> : done && isLocalPreview ? <div className={styles.content}>
        <SuccessMotion variant="transfer" title={m("Local transfer demo complete")}>
          <p>{m("No tokens moved. This is a local demonstration.")}</p>
        </SuccessMotion>
        <div className={styles.actions}>
          <Btn kind="primary" onClick={() => { setDone(null); setRecipient(null); typed.clear(); setTo(""); setErr(""); }}>{m("Send again")}</Btn>
          {done.localReceiptId ? <Btn kind="ghost" size="md" onClick={() => router.push(`/send/success/${encodeURIComponent(done.localReceiptId!)}`)}>{m("View local receipt")}</Btn> : null}
          {done.localReceiptSaved ? <Btn kind="ghost" size="md" onClick={() => router.push("/activity")}>{m("View local Activity")}</Btn> : null}
        </div>
      </div> : done ? <><WalletReceipt heading={receiptHeading} rowsLabel={m("Transfer receipt details")} shareLabel={w("Share")} doneLabel={w("Done")}
        onShare={() => void shareReceipt(receiptHeading)} onDone={goBack} status={shareStatus || undefined}>
        {done.statusOnly ? <>
          <ListRow label={m("Network")} value="Stellar Testnet" />
          {done.hash ? <CopyRow label={m("Receipt ID")} shown={`${done.hash.slice(0, 8)}…${done.hash.slice(-4)}`} text={done.hash} copyLabel={w("Copy receipt ID")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
          <p className={styles.receiptNote}>{m("Stellar Testnet reports that the saved transaction succeeded. Check its public receipt for the sender, recipient and amount. No new transfer was submitted by this check.")}</p>
        </> : <>
          {/* From @me with "You", the arrow, then the recipient with their photo (ReceiptView Route). */}
          <ReceiptRoute from={{ side: m("From"), name: mine ? `@${mine}` : m("Your wallet"), you: mine ? w("You") : undefined, photoUrl: ownPhoto }}
            to={{ side: m("To"), name: `@${recipientHandle}`, photoUrl: recipientPhoto }} />
          <ListRow label={m("Date")} value={done.confirmedAt ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(done.confirmedAt) : m("Just now")} />
          {done.address ? <CopyRow label={m("Recipient wallet")} shown={walletShortAddress(done.address)} text={done.address} copyLabel={w("Copy wallet address")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
          {done.hash ? <CopyRow label={m("Receipt ID")} shown={`${done.hash.slice(0, 8)}…${done.hash.slice(-4)}`} text={done.hash} copyLabel={w("Copy receipt ID")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
          {done.amount || done.link ? <details className={styles.receiptDetails}>
            <summary>{m("Transfer details")}</summary>
            <dl className={styles.details}>
              {done.amount ? done.amount.asset === "USDC"
                ? <div><dt>{m("Amount")}</dt><dd>{formatUsdcExact(done.amount.amountUnits)} (USDC)</dd></div>
                : <div><dt>{m("Amount")}</dt><dd>{exactXlm(done.amount.amountStroops)} Testnet XLM</dd></div> : null}
              {done.amount?.usdEstimate ? <div><dt>{m("USD estimate at review")}</dt><dd>{done.amount.usdEstimate} · CoinGecko</dd></div> : null}
              <div><dt>{m("Network")}</dt><dd>Stellar Testnet</dd></div>
              {/* A USDC receipt names no XLM (owner decision, 7 Dec 2026): no XLM fee row, only "Paid by Salapi" while Salapi pays it. */}
              {feeSponsored ? <div><dt>{m("Network fee")}</dt><dd>{m("Paid by Salapi")}</dd></div>
                : done.feeStroops && done.amount?.asset !== "USDC" ? <div><dt>{m("Maximum network fee")}</dt><dd>{exactXlm(done.feeStroops)} XLM</dd></div> : null}
            </dl>
          </details> : null}
        </>}
        {done.link ? <a className={styles.explorerRow} href={done.link} target="_blank" rel="noopener noreferrer">{w("View on Stellar")}<RiExternalLinkLine size={18} aria-hidden /></a> : null}
      </WalletReceipt>
      {!done.statusOnly && done.posterAmount && done.confirmedAt ? <TransferShareSheet open={sharing} onClose={() => setSharing(false)} direction="sent"
        amount={done.posterAmount} name={`@${recipientHandle}`} photoUrl={recipientPhoto} at={done.confirmedAt} /> : null}
      </> : <div className={styles.content}>
        {unresolved ? <>
          <article className={styles.ticket} aria-label={m("Unresolved Testnet submission")}>
            <p role="status">{unresolved.receiptId && !unresolved.hash ? m("The connection dropped before Salapi could answer. Check this transfer before you send again.") : unresolved.hash ? m("This signed transaction may already have been accepted. Check only this hash; do not send it again.") : m("This browser did not receive a transaction hash. Do not send again until the original attempt has been verified in your wallet history.")}</p>
            {unresolved.hash ? <>
              <dl className={styles.details}><div className={styles.addressRow}><dt>{m("Transaction hash")}</dt><dd className={styles.address}>{unresolved.hash}</dd></div></dl>
              <a className={styles.explorerLink} href={`https://stellar.expert/explorer/testnet/tx/${unresolved.hash}`} target="_blank" rel="noopener noreferrer">{m("View submitted transaction ↗")}</a>
            </> : null}
          </article>
          <div className={styles.actions}>
            <Btn kind="primary" disabled={pending} loading={pending} onClick={checkSubmitted}>{m("Check submitted transaction")}</Btn>
            <Btn kind="ghost" size="md" onClick={() => router.push("/activity")}>{m("Open wallet history")}</Btn>
          </div>
          <p className={styles.notice}>{m("Only a confirmed failure unlocks another attempt. This session stores an unresolved hash or status marker, never payment or identity credentials.")}</p>
        </> : <>
          {isLocalPreview ? <section className={styles.prototypeComposer} aria-label={m("Transfer details")}>
            <section className={`${styles.composer} ${styles.prototypeRecipient}`} aria-label="Recipient">
              <label className={styles.fieldLabel} htmlFor="send-recipient">{m("To")}</label>
              <div className={styles.usernameInput}>
                <span aria-hidden="true">@</span>
                <input id="send-recipient" value={to} maxLength={33} aria-invalid={!!clean && !validUsername || !!lookupError}
                  onChange={e => { lookupVersion.current++; setTo(e.target.value); setLookupError(""); }}
                  placeholder={m("e.g. jamamam")} autoCapitalize="none" autoComplete="off" spellCheck={false} />
              </div>
              <span className={styles.recentLabel}>RECENT</span>
              <p className={styles.recentEmpty}>{m("No one yet. People you send to show up here.")}</p>
              {clean && !validUsername ? <p role="alert" className={styles.inlineError}>{m("Enter a username with 3–32 letters, numbers or underscores.")}</p> : null}
              {lookupError ? <p role="alert" className={styles.inlineError}>{lookupError}</p> : null}
              {self ? <p role="alert" className={styles.inlineError}>{m("Choose a different recipient. You cannot send to yourself.")}</p> : null}
            </section>
            <section className={`${styles.composer} ${styles.prototypeAmount}`} aria-label="Amount">
              <div className={styles.amountHeader}><label className={styles.fieldLabel} htmlFor="send-amount">{m("Amount ·")} {CURRENCY[sendCurrency].code}</label></div>
              <div className={styles.prototypeAmountValue} onClick={e => focusAmountInput(e.target)}>
                <span aria-hidden="true">{CURRENCY[sendCurrency].symbol}</span>
                <input ref={amountInput} className={styles.amountInput} id="send-amount" value={amount} maxLength={64} onChange={(e) => editAmount(e.target.value)} inputMode="decimal" placeholder="0" style={{ width: `${Math.max(1, amount.length)}ch` }} />
              </div>
              <p className={styles.prototypeAvailable}>Available ${(previewBalanceCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              <div className={styles.presets} aria-label={m("Quick amounts")}>
                {QUICK[currency].map(q => <button className={styles.preset} key={q} type="button" aria-pressed={amount === q} onClick={() => editAmount(q)}>{formatLocalAmount(Number(q), currency)}</button>)}
              </div>
              {!withinAmountLimit ? <p role="alert" className={styles.inlineError}>{m("The amount exceeds the supported safety limit.")}</p> : null}
            </section>
          </section> : <section className={styles.liveComposer} aria-label={m("Transfer details")}>
            <section className={kit.card} aria-label="Recipient">
              <label className={kit.fieldLabel} htmlFor="send-recipient">{m("To")}</label>
              {/* The "@" is printed in the field, so only the username is typed. 16 px, so iOS never zooms on focus. */}
              <div className={kit.atField}>
                <span className={kit.at} aria-hidden>@</span>
                <input id="send-recipient" className={kit.input} value={to.replace(/^@/, "")} maxLength={33} aria-invalid={toError !== null || !!lookupError}
                  onChange={e => { lookupVersion.current++; setTo(e.target.value); setLookupError(""); }}
                  placeholder={m("username")} autoCapitalize="none" autoComplete="off" spellCheck={false} />
              </div>
              {toError ? <FieldHint tone="error">{toError}</FieldHint> : null}
              {lookupError ? <FieldHint tone="error">{lookupError}</FieldHint> : null}
              {!clean ? <div className={styles.listBlock}>
                <p className={`${kit.eyebrow} ${kit.sub} ${styles.recentLabel}`}>{m("Recent")}</p>
                {recentRecipients.length > 0 ? <div className={styles.matches} role="group" aria-label={m("Recent recipients")}>
                  {recentRecipients.map(username => personRow(username, recentWallets[username] ?? null, photos[username] ?? null))}
                </div> : <p className={`${kit.paraSm} ${kit.sub}`}>{m("No one yet. People you send to show up here.")}</p>}
              </div> : suggested && suggested.length > 0 ? <div className={`${styles.matches} ${styles.suggestions}`} role="group" aria-label="Username suggestions">
                {suggested.map(item => personRow(item.username, item.wallet, suggestionPhotos.get(item.wallet) ?? null))}
              </div> : null}
              {canSuggest && !toError && currentSuggestionState?.status === "loading" ? <p className={styles.suggestionStatus} aria-live="polite">{m("Loading username suggestions…")}</p> : null}
              {canSuggest && currentSuggestionState?.status === "unavailable" ? <p className={styles.suggestionStatus} aria-live="polite">{m("Suggestions are unavailable. Exact username entry still works at review.")}</p> : null}
            </section>
            {usdcMode ? !harnessBalance && !harnessUsdc ? <AvailableWalletBalance headless asset="USDC" onBalance={captureAvailableBalance} onUsdc={captureUsdc} onChecking={setBalanceChecking} initial={initialSpending} /> : null
              : !harnessBalance ? <AvailableWalletBalance headless marketPrices={prices} onBalance={captureAvailableBalance} onChecking={setBalanceChecking} initial={initialSpending} /> : null}
            {walletBelowMinimum ? <Card>
              {/* Under the $1 minimum there is no amount to type: the card says what is missing and the button adds money. */}
              <EmptyState art="wallet" small title={walletEmpty ? m("Your wallet is empty") : m("Your balance is under $1")}
                line={walletEmpty ? m("Add money to send it to someone.") : m("Transfers start at $1. Add money to send.")} />
            </Card> : <AmountCard id="send-amount" label={`${m("Amount ·")} ${typed.code}`} regionLabel={m("Amount")} text={amount} onChange={editAmount}
              symbol={typed.symbol} local={typed.local} accept={text => typed.accepts(text, isAmountDraft)} onGo={canReview ? reviewTransfer : null}
              presets={presets} presetsLabel={m("Quick amounts")} invalid={belowMinimum || insufficient || undefined}
              sub={usdcMode ? <>
                {/* USDC: what can be sent in exact dollars, always in view; no XLM equivalent. With a Currency setting (K10)
                    it is in both, the typed currency first: "Available ≈ Rp 1.694.714 · $92.00". */}
                <span className={kit.block} data-available="">{usableUsdcUnits !== null ? <>
                  <MoneyLine line={w("Available {amount}", { amount: MONEY_SLOT })} value={typed.local ? availableLocal ?? availableUsd! : availableUsd!} checking={balanceChecking} />
                  {availableLocal ? <> · <MoneyFlow value={typed.local ? availableUsd! : availableLocal} checking={balanceChecking} /></> : null}
                </> : null}</span>
                <TypeInRow typed={typed} units={units || null} onFlip={() => { lookupVersion.current++; typed.flip(); }} />
                {belowMinimum ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="status">{typed.minimum(m("Enter $1 or more."))}</span> : null}
                {shortfallLine ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="status" data-shortfall={usdcGap?.reason}>{shortfallLine}</span> : null}
                {balanceUnconfirmed === amount && !shortfallLine ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="alert" data-balance-unconfirmed="">
                  {balanceMessage(locale, "Your USDC balance could not be confirmed. Nothing was prepared.")}{" "}
                  <button type="button" className={kit.link} onClick={reviewTransfer}>{w("Try again")}</button></span> : null}
                {insufficient ? <span data-add-money=""><button type="button" className={kit.link} onClick={addMoney}>{m("Add money")}</button></span> : null}
                {!withinAmountLimit ? <span className={`${kit.hintError} ${kit.block}`} role="alert">{m("The amount exceeds the supported safety limit.")}</span> : null}
              </> : <>
                {/* What can be sent, always in view. */}
                <span className={kit.block}>{usableStroops !== null ? <MoneyLine line={w("Available {amount}", { amount: MONEY_SLOT })} value={limitAmount(usableStroops, usdPerXlm)} checking={balanceChecking} /> : null}</span>
                {freshQuote && units !== null && units > 0n ? <span className={kit.block}>≈ <Equivalent value={formatXlmDisplay(units, 2)} /> XLM</span> : null}
                {!freshQuote ? <span className={styles.quoteRecovery} role="status">
                  <span>{priceLoading ? m("Loading the CoinGecko quote…") : quote.status === "stale" ? m("The CoinGecko quote is stale.") : m("A fresh CoinGecko quote is unavailable.")}</span>
                  {!priceLoading ? <button className={styles.refreshQuote} type="button" onClick={() => void refresh(true)}>{m("Refresh quote")}</button> : null}
                </span> : null}
                {belowMinimum ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="status">{m("Enter $1 or more.")}</span> : null}
                {shortfallLine ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="status" data-shortfall={shortfall?.reason}>{shortfallLine}</span> : null}
                {balanceUnconfirmed === amount && !shortfallLine ? <span className={`${kit.hintError} ${kit.block} ${styles.amountError}`} role="alert" data-balance-unconfirmed="">
                  {balanceMessage(locale, "Your available balance could not be confirmed. No transfer was prepared.")}{" "}
                  <button type="button" className={kit.link} onClick={reviewTransfer}>{w("Try again")}</button></span> : null}
                {insufficient ? <span data-add-money=""><button type="button" className={kit.link} onClick={addMoney}>{m("Add money")}</button></span> : null}
                {!withinAmountLimit ? <span className={`${kit.hintError} ${kit.block}`} role="alert">{m("The amount exceeds the supported safety limit.")}</span> : null}
              </>} />}
            <p className={styles.formNote}>{usdcMode ? typed.local && typed.rate ? m("Rate 1 USDC {rate} from CoinGecko. Review fixes the exact USDC. Testnet USDC has no real value.", { rate: typed.rate })
              : m("Send Testnet USDC with no real value. Review the amount and username before confirming.")
              : m("Send valueless Testnet XLM. Review the amount and username before confirming.")}</p>
          </section>}
          {showingForm ? <CtaBar>
            {walletBelowMinimum ? <WalletButton chevron onClick={addMoney}>{m("Add money")}</WalletButton>
              : <WalletButton chevron disabled={!canReview} busy={pending && !reviewOpen} onClick={reviewTransfer}>{m("Review transfer")}</WalletButton>}
          </CtaBar> : null}
          {review ? (
            <dialog ref={reviewDialog} className={`${styles.reviewDialog} sl-sheet-dialog`} aria-labelledby={reviewTitle} data-closing={reviewOpen ? undefined : ""}
              onCancel={event => { event.preventDefault(); if (reviewOpen && !pending && !submitting.current) discardRecipient(); }}
              // Chrome closes a dialog on a second Back in a row whatever onCancel says (WalletSheet).
              onClose={() => { if (!reviewOpen || reviewDialog.current?.open !== false) return; if (pending || submitting.current) reviewDialog.current.showModal(); else discardRecipient(); }}
              onClick={event => {
                if (!reviewOpen || event.target !== event.currentTarget || pending || submitting.current) return;
                const rect = event.currentTarget.getBoundingClientRect();
                if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) discardRecipient();
              }}>
              <div className={styles.sheet}>
                <button ref={closeReview} className={styles.sheetHandleButton} disabled={pending} type="button" onClick={discardRecipient} aria-label={m("Close")}>
                  <span className={styles.sheetHandle} aria-hidden="true" />
                </button>
                <header className={styles.sheetHeader}>
                  <h2 id={reviewTitle}>{m("Review transfer")}</h2>
                </header>
                <div className={styles.reviewScroll}>
            <article className={styles.reviewTicket} aria-label={m("Transfer review details")}>
            <p className={styles.reviewTestnet}><span className={styles.summaryTag}>Testnet</span>{m("Test money only. It has no real value.")}</p>
            <div className={styles.reviewSummary}>
              <strong className={styles.summaryAmount}>{reviewAmount(review.recipient.input)}</strong>
              {review.recipient.typedLine ? <small className={styles.summaryTyped}>{review.recipient.typedLine}</small> : null}
            </div>
            <p className={styles.reviewSectionLabel}>{m("From")}</p>
            {/* The sender (owner, 5 Dec 2026): their own photo (initials without one), "@username" with "You", as the
                receipt names them (ReceiptView), and what the balance holds on the line under it. */}
            <div className={styles.reviewPartyCard} data-testid="send-review-from">
              <AccountAvatar name={mine ?? w("You")} photoUrl={ownPhoto} size={40} alt="" />
              <div><strong className={styles.reviewFromName}><span>{mine ? `@${mine}` : w("You")}</span>{mine ? <span className={styles.reviewYou}>{w("You")}</span> : null}</strong>
                {isLocalPreview ? <AvailableWalletBalance amountStroops={review.recipient.asset === "USDC" ? null : BigInt(review.recipient.amountStroops)} compact marketPrices={prices} showUsdEstimate review hideRefresh />
                  : reviewAvailable ? <small><MoneyLine line={w("{amount} available", { amount: MONEY_SLOT })} value={reviewAvailable} checking={balanceChecking} /></small> : null}
              </div>
            </div>
            <p className={styles.reviewSectionLabel}>{m("To")}</p>
            <div className={styles.reviewPartyCard}>
              <AccountAvatar name={review.handle} photoUrl={review.photoUrl} size={40} alt={`@${review.handle}`} />
              <div><strong>@{review.handle}</strong>
                {review.handle !== review.recipient.username ? <small>{m("Via alias @{username}", { username: review.recipient.username })}</small> : null}
                <small>{walletShortAddress(review.recipient.address)}</small>
              </div>
            </div>
            {/* Salapi charges nothing; an XLM Send shows its Stellar network fee under Transfer details (a USDC Send names no XLM). */}
            <dl className={styles.reviewEvidenceList}>
              <div className={styles.reviewFee}><dt>{w("Salapi fee")}</dt><dd><span>{m("Free")}</span></dd></div>
            </dl>
            <details className={styles.reviewDisclosure}>
              <summary>{m("Transfer details")}</summary>
              <div className={styles.reviewEvidence}>
                <p className={styles.verifiedRecipient}>{Ico.check({ c: T.moneyIn, size: 14 })}{isLocalPreview ? m("Example recipient") : m("Username registered on Stellar Testnet")}</p>
              <dl>
                {review.recipient.asset === "USDC" ? <div className={styles.reviewDetailRow}><dt>{m("Amount")}</dt><dd>{formatUsdcExact(review.recipient.amountUnits)} (USDC)</dd></div>
                  : <div className={styles.reviewDetailRow}><dt>{m("Amount")}</dt><dd>{exactXlm(review.recipient.amountStroops)} Testnet XLM</dd></div>}
                {feeSponsored ? <div className={styles.reviewDetailRow} data-network-fee="sponsored"><dt>{m("Network fee")}</dt><dd>{m("Paid by Salapi")}</dd></div>
                  : review.recipient.feeStroops && review.recipient.asset !== "USDC" ? <div className={styles.reviewDetailRow}><dt>{m("Maximum network fee")}</dt><dd>{exactXlm(review.recipient.feeStroops)} XLM</dd></div> : null}
                <div className={styles.reviewNetwork}><dt>{m("Network")}</dt><dd><span aria-hidden="true" />Stellar Testnet</dd></div>
                <div className={styles.reviewWallet}><dt>{m("Recipient wallet")}</dt><dd><details><summary>{m("Show full wallet address")}</summary><span>{review.recipient.address}</span></details></dd></div>
              </dl>
              <p>{isLocalPreview ? m("This recipient is an example. Confirming shows a local receipt only.") : m("A registered username could still be the wrong person. Match this username and wallet with your recipient before confirming.")}</p>
              {!isLocalPreview && review.recipient.asset !== "USDC" ? <small>{m("This review expires in 2 minutes. If it expires, review the transfer again.")}</small> : null}
              {!isLocalPreview ? <details className={styles.photoNote}><summary>{m("About profile photos")}</summary><p>{photoLoading ? m("Loading their profile photo…") : m("A Salapi account shows its profile photo; without one, initials are shown. A photo is not proof of identity.")}</p></details> : null}
              </div>
            </details>
            </article>
                  {isLocalPreview ? <p className={styles.notice}>{m("Testnet forms use fixed demo conversion, not the CoinGecko market estimate. Review the exact XLM before confirming.")}</p> : null}
                  {err && reviewOpen ? <p role="alert" className={styles.error}>{balanceMessage(locale, moneyMessage(locale, err))}</p> : null}
                </div>
          <div ref={reviewDock} className={styles.reviewDock} data-testid="transfer-review-actions" {...guard}>
            <div className={styles.actions}>
              <Btn kind="primary" disabled={pending || balanceChecking} loading={pending} onClick={doSend}>{isLocalPreview ? m("Confirm local demo") : m("Send")}</Btn>
            </div>
          </div>
              </div>
            </dialog>
          ) : null}
        </>}
      </div>}
      {err && !reviewOpen ? <p ref={errorLine} role="alert" className={styles.error}>{balanceMessage(locale, moneyMessage(locale, err))}</p> : null}
    </div>
  );
}
