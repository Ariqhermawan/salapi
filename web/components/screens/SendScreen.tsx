"use client";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { myHandle, confirmUsernameSend, prepareUsernameSend, cancelUsernameSend, lookupRecipient, checkSubmittedTransfer } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { T, Ico, Btn } from "@/components/ui/kit";
import AccountAvatar from "@/components/AccountAvatar";
import { usePublicAccountPhotos } from "@/lib/ui/usePublicAccountPhotos";
import { recipientUsername, RECIPIENT_USERNAME_PATTERN } from "@/lib/recipient-review";
import { useGoBack } from "@/lib/ui/useGoBack";
import { CURRENCY, formatLocalAmount, pesoFromLocal } from "@/lib/ui/currency";
import { usdShort } from "@/lib/ui/usd-short";
import { isBalanceUnavailable, isInsufficientBalance, limitAmount, NETWORK_FEE_ESTIMATE_STROOPS, spendLimit, spendShortfall, type InsufficientBalanceResult } from "@/lib/spend-check";
import { balanceMessage } from "@/lib/i18n/insufficient-balance";
import { shortfallLine as lineForShortfall, type ShortfallFigures } from "@/lib/ui/shortfall-line";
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
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { takeKept, useAddMoney } from "@/lib/ui/come-back";
import AmountCard, { Equivalent } from "@/components/wallet/AmountCard";
import { SendingDots, SendingMark, sendingStyles } from "@/components/wallet/SendingMark";
import WalletReceipt, { ReceiptRoute } from "@/components/wallet/WalletReceipt";
import TransferShareSheet from "@/components/wallet/TransferShareSheet";
import { Card, CopyRow, CtaBar, EmptyState, FieldHint, ListRow, PoweredBy, WalletButton, WalletHeader, initials, shortAddress as walletShortAddress, walletStyles as kit } from "@/components/wallet/WalletKit";

const QUICK: Record<Locale, string[]> = { en: ["2", "5", "10", "20"], tl: ["100", "500", "1000", "2000"], id: ["20000", "50000", "100000", "200000"], vi: ["50000", "100000", "200000", "500000"] };
const MAX_TRANSFER_STROOPS = pesosToStroopsExact("1000000000")!;
const UNRESOLVED_SEND_KEY = "salapi:testnet:unresolved-send:v1";
type UnresolvedSend = { hash: string | null };
type ReviewedAmount = { amountStroops: string; usdEstimate: string | null };
type ReviewedTransfer = ReviewedAmount & { username: string; address: string; input: MoneyInput; marketQuote: AvailableMarketPrices | null; intentId: string | null; feeStroops: string | null };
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

function storedUnresolvedSend(): UnresolvedSend | null {
  if (isLocalPreview || typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(UNRESOLVED_SEND_KEY);
    if (value === "unknown") return { hash: null };
    return value && /^[a-f0-9]{64}$/.test(value) ? { hash: value } : null;
  } catch { return null; }
}

export default function SendScreen({ initialTo, harnessBalance = null }: {
  initialTo?: string;
  /** Dev/CI E2E harness only (the route passes null in production): a set spendable balance instead of the wallet read. */
  harnessBalance?: AvailableBalance | null;
}) {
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
  const [recentRecipients, setRecentRecipients] = useState<string[]>([]);
  const [suggestionState, setSuggestionState] = useState<SuggestionState | null>(null);
  const [liveBalance, setLiveBalance] = useState<AvailableBalance | null>(null);
  const spendBalance = harnessBalance ?? liveBalance;
  const availableStroops = spendBalance?.availableStroops ?? null;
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
  const [amount, setAmount] = useState(kept?.amount ?? "");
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
  const addMoney = useAddMoney(() => ({ to, amount }));
  const [unresolved, setUnresolved] = useState<UnresolvedSend | null>(null);
  const unresolvedRef = useRef<UnresolvedSend | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const closeReview = useRef<HTMLButtonElement>(null);
  const amountInput = useRef<HTMLInputElement>(null);
  const reviewTitle = useId();
  const reviewOpen = !!recipient && !done && !unresolved && !transferPhase;
  const showingForm = !done && !unresolved && !transferPhase;
  const clean = recipientUsername(to);
  const canSuggest = /^[a-z0-9_]{2,32}$/.test(clean);
  const currentSuggestionState = suggestionState?.prefix === clean ? suggestionState : null;
  const quote = validateMarketPrices(prices);
  const freshQuote = quote.status === "fresh" ? quote : null;
  const oneDollarStroops = freshQuote ? marketUsdToStroops("1", freshQuote.assets.xlm.prices.usd) : null;
  const units = isLocalPreview
    ? localToStroops(amount, sendCurrency)
    : freshQuote && marketUsdToStroops(amount, freshQuote.assets.xlm.prices.usd);
  const belowMinimum = !isLocalPreview && !!amount && units !== null
    && oneDollarStroops !== null && units < oneDollarStroops;
  // Under the $1 minimum (or an empty wallet, which needs no quote to know) there is no amount to type.
  const walletBelowMinimum = !isLocalPreview && availableStroops !== null
    && (availableStroops === "0" || oneDollarStroops !== null && BigInt(availableStroops) < oneDollarStroops);
  const displayPesos = pesoFromLocal(Number(amount), sendCurrency);
  const withinAmountLimit = (!isLocalPreview || (Number.isFinite(displayPesos) && displayPesos <= 1_000_000_000))
    && (units === null || units <= MAX_TRANSFER_STROOPS);
  const draftUsdEstimate = !isLocalPreview && freshQuote && units !== null && units > 0n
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
  const clientShortfall = !isLocalPreview && spendBalance && units !== null && units > 0n ? spendShortfall(units, spendBalance, feeAllowance) : null;
  const shortfall: ShortfallFigures | null = clientShortfall ?? (serverShortfall?.amount === amount ? serverShortfall : null);
  // What can be typed: spendable less the fee, floored, so the "Available" figure is never itself refused.
  const usableStroops = !isLocalPreview && spendBalance ? spendLimit(spendBalance, feeAllowance) : null;
  const insufficient = !!shortfall;
  const reviewAvailable = !isLocalPreview && spendBalance && recipient
    ? limitAmount(spendLimit(spendBalance, recipient.feeStroops ? BigInt(recipient.feeStroops) : feeAllowance), usdPerXlm) : null;
  const valid = validUsername && units !== null && units > 0n && !self && !belowMinimum && !walletBelowMinimum
    && !insufficient && toError === null && knownRecipient
    && withinAmountLimit && (isLocalPreview || freshQuote !== null);
  const shownIdentity = recipient && identity?.username === recipient.username && identity.address === recipient.address ? identity : null;
  const recipientHandle = shownIdentity?.handle ?? recipient?.username ?? clean;
  const captureAvailableBalance = useCallback((balance: AvailableBalance | null) => setLiveBalance(balance), []);
  // "More than your balance of $X (≈ Y XLM).", or the reserve or the fee when that is what keeps it out of reach.
  const shortfallLine = shortfall ? lineForShortfall(locale, shortfall, usdPerXlm, limit => w("More than your balance of {amount}.", { amount: limit })) : null;
  const keepShortfall = (result: InsufficientBalanceResult, forAmount: string) => {
    setServerShortfall({ amount: forAmount, reason: result.reason, spendableStroops: result.spendableStroops, limitStroops: result.limitStroops,
      reserveStroops: result.reserveStroops, feeStroops: result.feeStroops });
    if (result.feeStroops) setKnownFee(BigInt(result.feeStroops));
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

  function discardRecipient() {
    const intentId = recipient?.intentId;
    lookupVersion.current++;
    setRecipient(null);
    setIdentity(null);
    if (intentId) void cancelUsernameSend(intentId);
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
    if (!reviewOpen || !reviewDialog.current) return;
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
  }, [reviewOpen]);

  function retainUnresolved(value: UnresolvedSend): boolean {
    if (isLocalPreview) return false;
    if (typeof window !== "undefined") {
      try {
        const stored = value.hash ?? "unknown";
        sessionStorage.setItem(UNRESOLVED_SEND_KEY, stored);
        if (sessionStorage.getItem(UNRESOLVED_SEND_KEY) !== stored) return false;
      } catch { return false; }
    }
    unresolvedRef.current = value;
    setUnresolved(value);
    return true;
  }

  function clearUnresolved() {
    unresolvedRef.current = null;
    setUnresolved(null);
    try { if (typeof window !== "undefined") sessionStorage.removeItem(UNRESOLVED_SEND_KEY); } catch { /* a stale lock is safer than a retry */ }
  }

  function editAmount(value: string) {
    lookupVersion.current++;
    setAmount(value);
  }

  function focusAmountInput(target: EventTarget | null) {
    if (target !== amountInput.current) amountInput.current?.focus();
  }

  function reviewTransfer() {
    if (!valid || units === null || pending || unresolvedRef.current || storedUnresolvedSend()) return;
    const checkedQuote = validateMarketPrices(prices);
    if (!isLocalPreview && checkedQuote.status !== "fresh") {
      void refresh(true);
      return;
    }
    const marketQuote = !isLocalPreview && checkedQuote.status === "fresh" ? checkedQuote : null;
    const input: MoneyInput = isLocalPreview ? { amount, currency: sendCurrency } : { amount, currency: "en" };
    const amountStroops = units.toString();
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
          const prepared = isLocalPreview ? null : await prepareUsernameSend(clean, amountStroops, r.address);
          if (request !== lookupVersion.current) {
            if (prepared?.ok) void cancelUsernameSend(prepared.intentId);
            return;
          }
          if (prepared && !prepared.ok) {
            // A balance answer belongs under the amount, with its limit, not under the username.
            if (isInsufficientBalance(prepared)) keepShortfall(prepared, amount);
            else if (isBalanceUnavailable(prepared)) setBalanceUnconfirmed(amount);
            else setLookupError(balanceMessage(locale, moneyMessage(locale, prepared.error)));
            return;
          }
          setBalanceUnconfirmed(null);
          if (prepared?.ok && /^[1-9]\d{0,15}$/.test(prepared.feeStroops)) setKnownFee(BigInt(prepared.feeStroops));
          setIdentity(null);
          setPhotoLoading(!isLocalPreview);
          setRecipient({ username: r.username, address: prepared?.ok ? prepared.recipient : r.address, input, amountStroops,
            usdEstimate, marketQuote, intentId: prepared?.ok ? prepared.intentId : null,
            feeStroops: prepared?.ok ? prepared.feeStroops : null });
        } else setLookupError(r.code === "not_found"
          ? m("@{username} is not registered. Check the spelling or ask the recipient for their exact username.", { username: clean })
          : r.code === "unavailable" ? m("We could not verify this username. This does not mean it is unregistered. Try again.") : moneyMessage(locale, r.error));
      } catch { if (request === lookupVersion.current) setLookupError(m("We could not verify this username. This does not mean it is unregistered. Try again.")); }
    });
  }

  function doSend() {
    if (!recipient || submitting.current || unresolvedRef.current) return;
    if (recipient.marketQuote && validateMarketPrices(recipient.marketQuote).status !== "fresh") {
      discardRecipient();
      setErr(m("The CoinGecko quote expired. Review the updated XLM amount before sending."));
      void refresh(true);
      return;
    }
    const saved = storedUnresolvedSend();
    if (saved) { unresolvedRef.current = saved; setUnresolved(saved); return; }
    // Save an uncertainty marker before the server call, so a reload or lost
    // response cannot quietly turn an in-flight send into a fresh confirmation.
    if (!isLocalPreview && !retainUnresolved({ hash: null })) {
      setErr(m("Browser storage is unavailable. Sending is blocked because an unfinished transaction could not be retained safely."));
      return;
    }
    submitting.current = true;
    setTransferPhase("send");
    start(async () => {
      setErr("");
      try {
        if (isLocalPreview) {
          const receipt = recordPreviewTransfer({ recipientHandle: recipient.username, recipientAddress: recipient.address,
            pesos: pesoFromLocal(Number(recipient.input.amount), recipient.input.currency), amountStroops: recipient.amountStroops });
          setDone({ address: recipient.address, localReceiptSaved: receipt !== null, localReceiptId: receipt?.id,
            displayAmount: formatLocalAmount(Number(recipient.input.amount), recipient.input.currency), amount: recipient });
          if (!receipt) setErr(m("This demo did not move tokens. Browser storage could not save its receipt, so it will not appear in Activity."));
          return;
        }
        if (!recipient.intentId) throw new Error("Review the transfer again before confirming.");
        const r = await confirmUsernameSend(recipient.intentId);
        if (r.ok) {
          clearUnresolved();
          rememberRecentSendRecipient(mine, recipient.username, recipient.address);
          if (mine) setRecentRecipients(current => [recipient.username, ...current.filter(handle => handle !== recipient.username)].slice(0, 5));
          setDone({ link: r.link, address: r.to, hash: r.hash,
            feeStroops: recipient.feeStroops, confirmedAt: Date.now(),
            displayAmount: headingAmount(recipient.input), posterAmount: reviewAmount(recipient.input),
            amount: { amountStroops: r.amountStroops, usdEstimate: recipient.usdEstimate } });
        } else if ("pending" in r && r.pending) {
          // If updating storage fails, the existing 'unknown' marker remains.
          if (!retainUnresolved({ hash: r.hash })) {
            unresolvedRef.current = { hash: r.hash };
            setUnresolved({ hash: r.hash });
          }
          setErr(r.error);
        } else if (isInsufficientBalance(r)) {
          // Rejected for the balance: back to the form, with the reason and the limit under the amount.
          clearUnresolved(); setRecipient(null); keepShortfall(r, recipient.input.amount);
        } else { clearUnresolved(); setRecipient(null); setErr(r.error); }
      } catch { setRecipient(null); setErr(m("The response was lost. Do not submit again. Verify the transaction in your wallet history; its hash was not received by this browser.")); }
      finally { submitting.current = false; setTransferPhase(null); }
    });
  }

  function checkSubmitted() {
    const hash = unresolvedRef.current?.hash;
    if (!hash || submitting.current || isLocalPreview) return;
    submitting.current = true;
    setTransferPhase("check");
    start(async () => {
      try {
        const result = await checkSubmittedTransfer(hash);
        if (result.ok) {
          clearUnresolved();
          setDone({ link: result.link, hash, confirmedAt: Date.now(), statusOnly: true });
          setErr("");
        } else if (result.pending) setErr(result.error);
        else { clearUnresolved(); setRecipient(null); setErr(result.error); }
      } catch { setErr(m("The status check is unavailable. The original transaction remains unresolved; do not submit again.")); }
      finally { submitting.current = false; setTransferPhase(null); }
    });
  }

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

  useEffect(() => {
    if (!shareStatus) return;
    const timer = setTimeout(() => setShareStatus(""), 2400);
    return () => clearTimeout(timer);
  }, [shareStatus]);

  // A recent recipient shows their photo when they allow it (Send46.tsx row), asked once per person.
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
  const presets = QUICK.en.map(text => {
    const stroops = freshQuote ? marketUsdToStroops(text, freshQuote.assets.xlm.prices.usd) : null;
    // A preset above what the wallet can cover with the fee is off, so no tap leads straight to an error (AmountCard.tsx).
    return { label: formatLocalAmount(Number(text), "en"), text, off: usableStroops !== null && stroops !== null && stroops > usableStroops };
  });
  const receiptHeading = successHeading;

  return (
    <div className={`${kit.screen} ${styles.screen}`} data-send-screen="true" data-send-pending={transferPhase === "send" ? "true" : undefined}>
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
          <Btn kind="primary" onClick={() => { setDone(null); setRecipient(null); setAmount(""); setTo(""); setErr(""); }}>{m("Send again")}</Btn>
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
          <ReceiptRoute from={{ side: m("From"), name: mine ? `@${mine}` : m("Your wallet"), you: mine ? w("You") : undefined }}
            to={{ side: m("To"), name: `@${recipientHandle}`, photoUrl: shownIdentity?.photoUrl ?? null }} />
          <ListRow label={m("Date")} value={done.confirmedAt ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(done.confirmedAt) : m("Just now")} />
          {done.address ? <CopyRow label={m("Recipient wallet")} shown={walletShortAddress(done.address)} text={done.address} copyLabel={w("Copy wallet address")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
          {done.hash ? <CopyRow label={m("Receipt ID")} shown={`${done.hash.slice(0, 8)}…${done.hash.slice(-4)}`} text={done.hash} copyLabel={w("Copy receipt ID")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
          {done.amount || done.link ? <details className={styles.receiptDetails}>
            <summary>{m("Transfer details")}</summary>
            <dl className={styles.details}>
              {done.amount ? <div><dt>{m("Amount")}</dt><dd>{exactXlm(done.amount.amountStroops)} Testnet XLM</dd></div> : null}
              {done.amount?.usdEstimate ? <div><dt>{m("USD estimate at review")}</dt><dd>{done.amount.usdEstimate} · CoinGecko</dd></div> : null}
              <div><dt>{m("Network")}</dt><dd>Stellar Testnet</dd></div>
              {done.feeStroops ? <div><dt>{m("Maximum network fee")}</dt><dd>{exactXlm(done.feeStroops)} XLM</dd></div> : null}
            </dl>
          </details> : null}
        </>}
        {done.link ? <a className={styles.explorerRow} href={done.link} target="_blank" rel="noopener noreferrer">{w("View on Stellar")}<RiExternalLinkLine size={18} aria-hidden /></a> : null}
      </WalletReceipt>
      {!done.statusOnly && done.posterAmount && done.confirmedAt ? <TransferShareSheet open={sharing} onClose={() => setSharing(false)} direction="sent"
        amount={done.posterAmount} name={`@${recipientHandle}`} photoUrl={shownIdentity?.photoUrl ?? null} at={done.confirmedAt} /> : null}
      </> : <div className={styles.content}>
        {unresolved ? <>
          <article className={styles.ticket} aria-label={m("Unresolved Testnet submission")}>
            <p role="status">{unresolved.hash ? m("This signed transaction may already have been accepted. Check only this hash; do not send it again.") : m("This browser did not receive a transaction hash. Do not send again until the original attempt has been verified in your wallet history.")}</p>
            {unresolved.hash ? <>
              <dl className={styles.details}><div className={styles.addressRow}><dt>{m("Transaction hash")}</dt><dd className={styles.address}>{unresolved.hash}</dd></div></dl>
              <a className={styles.explorerLink} href={`https://stellar.expert/explorer/testnet/tx/${unresolved.hash}`} target="_blank" rel="noopener noreferrer">{m("View submitted transaction ↗")}</a>
            </> : null}
          </article>
          <div className={styles.actions}>
            {unresolved.hash ? <Btn kind="primary" disabled={pending} loading={pending} onClick={checkSubmitted}>{m("Check submitted transaction")}</Btn> : null}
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
            {!harnessBalance ? <AvailableWalletBalance headless marketPrices={prices} onBalance={captureAvailableBalance} /> : null}
            {walletBelowMinimum ? <Card>
              {/* Under the $1 minimum there is no amount to type: the card says what is missing and the button adds money. */}
              <EmptyState art="wallet" small title={availableStroops === "0" ? m("Your wallet is empty") : m("Your balance is under $1")}
                line={availableStroops === "0" ? m("Add money to send it to someone.") : m("Transfers start at $1. Add money to send.")} />
            </Card> : <AmountCard id="send-amount" label={`${m("Amount ·")} USD`} regionLabel={m("Amount")} text={amount} onChange={editAmount}
              presets={presets} presetsLabel={m("Quick amounts")} invalid={belowMinimum || insufficient || undefined}
              sub={<>
                {/* What can be sent, always in view. */}
                <span className={kit.block}>{usableStroops !== null ? w("Available {amount}", { amount: limitAmount(usableStroops, usdPerXlm) }) : null}</span>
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
                {insufficient ? <span className={`${kit.block} ${styles.addMoney}`}><button type="button" className={kit.link} onClick={addMoney}>{m("Add money")}</button></span> : null}
                {!withinAmountLimit ? <span className={`${kit.hintError} ${kit.block}`} role="alert">{m("The amount exceeds the supported safety limit.")}</span> : null}
              </>} />}
            <p className={styles.formNote}>{m("Send valueless Testnet XLM. Review the amount and username before confirming.")}</p>
          </section>}
          {showingForm ? <CtaBar>
            {walletBelowMinimum ? <WalletButton chevron onClick={addMoney}>{m("Add money")}</WalletButton>
              : <WalletButton chevron disabled={pending || !valid} busy={pending && !reviewOpen} onClick={reviewTransfer}>{m("Review transfer")}</WalletButton>}
          </CtaBar> : null}
          {reviewOpen && recipient ? (
            <dialog ref={reviewDialog} className={styles.reviewDialog} aria-labelledby={reviewTitle}
              onCancel={event => { event.preventDefault(); if (!pending && !submitting.current) discardRecipient(); }}
              onClick={event => {
                if (event.target !== event.currentTarget || pending || submitting.current) return;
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
              <strong className={styles.summaryAmount}>{reviewAmount(recipient.input)}</strong>
            </div>
            <p className={styles.reviewSectionLabel}>{m("From")}</p>
            <div className={styles.reviewPartyCard}>
              <span className={styles.reviewWalletIcon} aria-hidden="true">
                <svg viewBox="0 0 40 40" fill="none"><path d="M9 13.5c0-1.7 1.3-3 3-3h16.5c1.4 0 2.5 1.1 2.5 2.5v17H12a3 3 0 0 1-3-3v-13.5Z" stroke="currentColor" strokeWidth="1.8"/><path d="M9.5 15h20a2.5 2.5 0 0 1 2.5 2.5V22H23a3 3 0 0 1 0-6h8M24 19h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
              {/* "Salapi balance" over what it holds, one plain line as the source's review sheet (Send46.tsx). */}
              <div><strong>{m("Salapi balance")}</strong>
                {isLocalPreview ? <AvailableWalletBalance amountStroops={BigInt(recipient.amountStroops)} compact marketPrices={prices} showUsdEstimate review hideRefresh />
                  : reviewAvailable ? <small>{w("{amount} available", { amount: reviewAvailable })}</small> : null}
              </div>
            </div>
            <p className={styles.reviewSectionLabel}>{m("To")}</p>
            <div className={styles.reviewPartyCard}>
              <AccountAvatar name={recipientHandle} photoUrl={shownIdentity?.photoUrl ?? null} size={40} alt={`@${recipientHandle}`} />
              <div><strong>@{recipientHandle}</strong>
                {recipientHandle !== recipient.username ? <small>{m("Via alias @{username}", { username: recipient.username })}</small> : null}
                <small>{walletShortAddress(recipient.address)}</small>
              </div>
            </div>
            {/* Salapi charges nothing; the Stellar network fee the wallet pays is shown under Transfer details. */}
            <dl className={styles.reviewEvidenceList}>
              <div className={styles.reviewFee}><dt>{w("Salapi fee")}</dt><dd><span>{m("Free")}</span></dd></div>
            </dl>
            <details className={styles.reviewDisclosure}>
              <summary>{m("Transfer details")}</summary>
              <div className={styles.reviewEvidence}>
                <p className={styles.verifiedRecipient}>{Ico.check({ c: T.moneyIn, size: 14 })}{isLocalPreview ? m("Example recipient") : m("Username registered on Stellar Testnet")}</p>
              <dl>
                <div className={styles.reviewDetailRow}><dt>{m("Amount")}</dt><dd>{exactXlm(recipient.amountStroops)} Testnet XLM</dd></div>
                {recipient.feeStroops ? <div className={styles.reviewDetailRow}><dt>{m("Maximum network fee")}</dt><dd>{exactXlm(recipient.feeStroops)} XLM</dd></div> : null}
                <div className={styles.reviewNetwork}><dt>{m("Network")}</dt><dd><span aria-hidden="true" />Stellar Testnet</dd></div>
                <div className={styles.reviewWallet}><dt>{m("Recipient wallet")}</dt><dd><details><summary>{m("Show full wallet address")}</summary><span>{recipient.address}</span></details></dd></div>
              </dl>
              <p>{isLocalPreview ? m("This recipient is an example. Confirming shows a local receipt only.") : m("A registered username could still be the wrong person. Match this username and wallet with your recipient before confirming.")}</p>
              {!isLocalPreview ? <small>{m("This review expires in 2 minutes. If it expires, review the transfer again.")}</small> : null}
              {!isLocalPreview ? <details className={styles.photoNote}><summary>{m("About profile photos")}</summary><p>{photoLoading ? m("Loading the permitted account photo…") : m("Photos appear only when available and permitted by their owner. Otherwise, initials are shown. A photo is not proof of identity.")}</p></details> : null}
              </div>
            </details>
            </article>
                  {isLocalPreview ? <p className={styles.notice}>{m("Testnet forms use fixed demo conversion, not the CoinGecko market estimate. Review the exact XLM before confirming.")}</p> : null}
                  {err ? <p role="alert" className={styles.error}>{balanceMessage(locale, moneyMessage(locale, err))}</p> : null}
                </div>
          <div className={styles.reviewDock} data-testid="transfer-review-actions">
            <div className={styles.actions}>
              <Btn kind="primary" disabled={pending} loading={pending} onClick={doSend}>{isLocalPreview ? m("Confirm local demo") : m("Send")}</Btn>
            </div>
          </div>
              </div>
            </dialog>
          ) : null}
        </>}
      </div>}
      {err && !reviewOpen ? <p role="alert" className={styles.error}>{balanceMessage(locale, moneyMessage(locale, err))}</p> : null}
    </div>
  );
}
