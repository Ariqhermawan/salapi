"use client";
import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registerUsername, myHandle, confirmUsernameSend, prepareUsernameSend, cancelUsernameSend, lookupRecipient, checkSubmittedTransfer } from "@/app/actions";
import { useT } from "@/components/I18nProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { T, Ico, AppBar, IconButton, Btn, PoweredByStellar } from "@/components/ui/kit";
import AccountAvatar from "@/components/AccountAvatar";
import { recipientUsername, RECIPIENT_USERNAME_PATTERN } from "@/lib/recipient-review";
import { useGoBack } from "@/lib/ui/useGoBack";
import { CURRENCY, formatLocalAmount, pesoFromLocal } from "@/lib/ui/currency";
import { localToStroops, marketUsdToStroops, pesosToStroopsExact, STROOPS_PER_XLM, xlmToStroopsExact, type MoneyInput } from "@/lib/money";
import { formatStroops } from "@/lib/format-stroops";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { formatMarketValue, validateMarketPrices, type AvailableMarketPrices } from "@/lib/market-prices";
import { isLocalPreview, localPreviewUsername, PREVIEW_WALLET, previewUsdcBalanceCents } from "@/lib/local-preview";
import { recordPreviewTransfer } from "@/lib/local-preview-history";
import { listRecentSendRecipients, rememberRecentSendRecipient } from "@/lib/ui/recent-send-recipients";
import type { Locale } from "@/lib/i18n/config";
import styles from "./SendRevamp.module.css";
import SuccessMotion from "@/components/ui/SuccessMotion";
import TransferMotion from "@/components/ui/TransferMotion";
import AvailableWalletBalance from "@/components/AvailableWalletBalance";
import type { AvailableBalance } from "@/lib/available-balance";

const QUICK: Record<Locale, string[]> = { en: ["2", "5", "10", "20"], tl: ["100", "500", "1000", "2000"], id: ["20000", "50000", "100000", "200000"], vi: ["50000", "100000", "200000", "500000"] };
const MAX_TRANSFER_STROOPS = pesosToStroopsExact("1000000000")!;
const UNRESOLVED_SEND_KEY = "salapi:testnet:unresolved-send:v1";
type UnresolvedSend = { hash: string | null };
type ReviewedAmount = { amountStroops: string; usdEstimate: string | null };
type ReviewedTransfer = ReviewedAmount & { username: string; address: string; input: MoneyInput | null; marketQuote: AvailableMarketPrices | null; intentId: string | null; feeStroops: string | null };
type RecipientSuggestion = { username: string; wallet: string };
type SuggestionState = { prefix: string; status: "loading" | "ready" | "unavailable"; items: RecipientSuggestion[] };

function exactXlm(stroops: string) {
  const units = BigInt(stroops);
  return `${units / STROOPS_PER_XLM}.${String(units % STROOPS_PER_XLM).padStart(7, "0")}`;
}

function shortAddress(address: string) {
  return address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address;
}

function reviewAmount(input: MoneyInput | null, stroops: string) {
  if (!input) return `${formatStroops(stroops)} XLM`;
  if (input.currency !== "en") return formatLocalAmount(Number(input.amount), input.currency);
  const [whole = "0", fraction = ""] = input.amount.split(".");
  const groupedWhole = BigInt(whole || "0").toLocaleString("en-US");
  return `$${groupedWhole}.${fraction.padEnd(2, "0")}`;
}

function storedUnresolvedSend(): UnresolvedSend | null {
  if (isLocalPreview || typeof window === "undefined") return null;
  try {
    const value = sessionStorage.getItem(UNRESOLVED_SEND_KEY);
    if (value === "unknown") return { hash: null };
    return value && /^[a-f0-9]{64}$/.test(value) ? { hash: value } : null;
  } catch { return null; }
}

export default function SendScreen({ initialTo }: { initialTo?: string }) {
  const { t, currency, locale } = useT();
  const m = moneyCopy(locale);
  // Send46 is a USD-first flow; production always quotes this USD input to the
  // exact Testnet XLM amount. Local-only simulations retain their locale demo.
  const sendCurrency: Locale = isLocalPreview ? currency : "en";
  const { prices, loading: priceLoading, refresh } = useMarketPrices();
  const router = useRouter();
  const goBack = useGoBack("/");
  const [mine, setMine] = useState<string | null>(isLocalPreview ? PREVIEW_WALLET.handle : null);
  const [recentRecipients, setRecentRecipients] = useState<string[]>([]);
  const [suggestionState, setSuggestionState] = useState<SuggestionState | null>(null);
  const [availableStroops, setAvailableStroops] = useState<string | null>(null);
  const [previewBalanceCents, setPreviewBalanceCents] = useState(241_226);
  const [claim, setClaim] = useState("");
  const [to, setTo] = useState(initialTo ?? "");
  const [amount, setAmount] = useState("");
  const [nativeInput, setNativeInput] = useState(false);
  const [recipient, setRecipient] = useState<ReviewedTransfer | null>(null);
  const [identity, setIdentity] = useState<{ username: string; address: string; handle: string | null; photoUrl: string | null } | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lookupVersion = useRef(0);
  const [pending, start] = useTransition();
  const [transferPhase, setTransferPhase] = useState<"send" | "check" | null>(null);
  const submitting = useRef(false);
  const [done, setDone] = useState<{ link?: string; address?: string; hash?: string; feeStroops?: string | null; confirmedAt?: number; statusOnly?: boolean; localReceiptSaved?: boolean; localReceiptId?: string; displayAmount?: string; amount?: ReviewedAmount } | null>(null);
  const [err, setErr] = useState("");
  const [shareStatus, setShareStatus] = useState("");
  const [unresolved, setUnresolved] = useState<UnresolvedSend | null>(null);
  const unresolvedRef = useRef<UnresolvedSend | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const closeReview = useRef<HTMLButtonElement>(null);
  const reviewTitle = useId();
  const reviewOpen = !!recipient && !done && !unresolved && !transferPhase;
  const showingForm = !done && !unresolved && !transferPhase;
  const clean = recipientUsername(to);
  const canSuggest = /^[a-z0-9_]{2,32}$/.test(clean);
  const currentSuggestionState = suggestionState?.prefix === clean ? suggestionState : null;
  const quote = validateMarketPrices(prices);
  const freshQuote = quote.status === "fresh" ? quote : null;
  const oneDollarStroops = freshQuote ? marketUsdToStroops("1", freshQuote.assets.xlm.prices.usd) : null;
  const nativeAmount = !isLocalPreview && nativeInput ? xlmToStroopsExact(amount) : null;
  const invalidNative = nativeInput && amount !== "" && nativeAmount === null;
  const units = isLocalPreview
    ? localToStroops(amount, sendCurrency)
    : nativeInput ? nativeAmount
      : freshQuote && marketUsdToStroops(amount, freshQuote.assets.xlm.prices.usd);
  const belowMinimum = !isLocalPreview && !!amount && units !== null
    && oneDollarStroops !== null && units < oneDollarStroops;
  const walletBelowMinimum = !isLocalPreview && availableStroops !== null && oneDollarStroops !== null
    && BigInt(availableStroops) < oneDollarStroops;
  const displayPesos = pesoFromLocal(Number(amount), sendCurrency);
  const withinAmountLimit = (!isLocalPreview || (Number.isFinite(displayPesos) && displayPesos <= 1_000_000_000))
    && (units === null || units <= MAX_TRANSFER_STROOPS);
  const draftUsdEstimate = !isLocalPreview && freshQuote && units !== null && units > 0n
    ? formatMarketValue(units.toString(), freshQuote, "en") : null;
  const self = !!mine && clean === mine.toLowerCase();
  const validUsername = RECIPIENT_USERNAME_PATTERN.test(clean);
  const valid = validUsername && units !== null && units > 0n && !self && !belowMinimum && !walletBelowMinimum
    && withinAmountLimit && (isLocalPreview || freshQuote !== null);
  const shownIdentity = recipient && identity?.username === recipient.username && identity.address === recipient.address ? identity : null;
  const recipientHandle = shownIdentity?.handle ?? recipient?.username ?? clean;
  const captureAvailableBalance = useCallback((balance: AvailableBalance | null) => setAvailableStroops(balance?.availableStroops ?? null), []);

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

  function doClaim() {
    if (isLocalPreview) { setMine(claim.trim().toLowerCase()); return; }
    start(async () => {
      setErr("");
    try {
      const r = await registerUsername(claim);
      if (r.ok) { setMine(r.name); setRecentRecipients(listRecentSendRecipients(r.name)); }
      else setErr(r.error);
    }
      catch { setErr(m("The username service is unavailable. Please try again.")); }
    });
  }

  function editAmount(value: string) {
    lookupVersion.current++;
    setAmount(value);
  }

  function reviewTransfer() {
    if (!valid || units === null || pending || unresolvedRef.current || storedUnresolvedSend()) return;
    const checkedQuote = validateMarketPrices(prices);
    if (!isLocalPreview && checkedQuote.status !== "fresh") {
      void refresh(true);
      return;
    }
    const marketQuote = !isLocalPreview && checkedQuote.status === "fresh" ? checkedQuote : null;
    const input: MoneyInput | null = isLocalPreview ? { amount, currency: sendCurrency } : nativeInput ? null : { amount, currency: "en" };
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
            setLookupError(moneyMessage(locale, prepared.error));
            return;
          }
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
        if (isLocalPreview && recipient.input) {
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
          rememberRecentSendRecipient(mine, recipient.username);
          if (mine) setRecentRecipients(current => [recipient.username, ...current.filter(handle => handle !== recipient.username)].slice(0, 5));
          setDone({ link: r.link, address: r.to, hash: r.hash,
            feeStroops: recipient.feeStroops, confirmedAt: Date.now(),
            displayAmount: recipient.input ? formatLocalAmount(Number(recipient.input.amount), recipient.input.currency) : `${formatStroops(r.amountStroops)} XLM`,
            amount: { amountStroops: r.amountStroops, usdEstimate: recipient.usdEstimate } });
        } else if (r.pending) {
          // If updating storage fails, the existing 'unknown' marker remains.
          if (!retainUnresolved({ hash: r.hash })) {
            unresolvedRef.current = { hash: r.hash };
            setUnresolved({ hash: r.hash });
          }
          setErr(r.error);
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

  async function shareReceipt() {
    if (!done) return;
    const url = done.link ?? (done.hash ? `https://stellar.expert/explorer/testnet/tx/${done.hash}` : null);
    if (!url) { setShareStatus(m("The receipt link is unavailable.")); return; }
    try {
      if (navigator.share) await navigator.share({ title: m("Salapi Testnet receipt"), url });
      else { await navigator.clipboard.writeText(url); setShareStatus(m("Receipt link copied.")); }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareStatus(m("The receipt link could not be shared here."));
    }
  }

  const pendingAmount = recipient
    ? recipient.input ? formatLocalAmount(Number(recipient.input.amount), recipient.input.currency) : `${formatStroops(recipient.amountStroops)} XLM`
    : isLocalPreview || !nativeInput ? formatLocalAmount(Number(amount), sendCurrency) : `${formatStroops(units ?? 0n)} XLM`;
  const successHeading = done && !done.statusOnly && done.displayAmount
    ? m("You sent {amount} to @{username}", { amount: done.displayAmount, username: recipientHandle })
    : m("Testnet transfer confirmed");

  return (
    <div className={styles.screen} data-send-screen="true" data-send-pending={transferPhase === "send" ? "true" : undefined}>
      {transferPhase !== "send" && !done ? <AppBar leading={transferPhase ? undefined : <IconButton ariaLabel={m("Back")} onClick={goBack}>{Ico.back({})}</IconButton>} title={transferPhase ? m("Checking the original transaction…") : unresolved ? m("Check submitted transaction") : t("send.title")} /> : null}
      <div className={`${styles.content} ${transferPhase === "send" ? styles.pendingContent : ""}`}>
        {showingForm && !isLocalPreview ? <h1 className={styles.srOnly}>{t("send.title")}</h1> : null}
        {transferPhase === "send" ? <>
          <div className={styles.sendingTop}><PoweredByStellar /></div>
          <section className={styles.sendingState} role="status" aria-live="polite" aria-atomic="true">
            <picture className={`${styles.sendingArt} ${styles.sendingArtLight}`} aria-hidden="true">
              <source srcSet="/prototype-ui/sending-still.png" media="(prefers-reduced-motion: reduce)" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/prototype-ui/sending.gif" alt="" width={144} height={144} />
            </picture>
            <picture className={`${styles.sendingArt} ${styles.sendingArtDark}`} aria-hidden="true">
              <source srcSet="/prototype-ui/sending-still-dark.png" media="(prefers-reduced-motion: reduce)" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/prototype-ui/sending-dark.gif" alt="" width={144} height={144} />
            </picture>
            <h1>{m("Sending {amount} to @{username}", { amount: pendingAmount, username: recipient?.username ?? clean })}</h1>
            <p>{m("Keep this page open.")}</p>
          </section>
        </> : transferPhase === "check" ? <TransferMotion title={m("Checking the original transaction…")} description={m("This is a read-only check. No new transfer is being submitted.")} /> : done ? <>
          <SuccessMotion variant="transfer" title={isLocalPreview ? m("Local transfer demo complete") : successHeading}>
            {isLocalPreview ? <p>{m("No tokens moved. This is a local demonstration.")}</p> : done.statusOnly ? <p>{m("Stellar Testnet reports that the saved transaction succeeded.")}</p> : null}
          </SuccessMotion>
          <article className={`${styles.ticket} ${styles.receipt}`} aria-label={m("Transfer receipt details")}>
            {done.statusOnly ? <>
              <p>{m("Stellar Testnet reports that the saved transaction succeeded. Check its public receipt for the sender, recipient and amount. No new transfer was submitted by this check.")}</p>
              <dl className={styles.details}><div className={styles.addressRow}><dt>{m("Transaction hash")}</dt><dd className={styles.address}>{done.hash}</dd></div></dl>
            </> : <>
              <dl className={styles.receiptRows}>
                <div><dt>{m("From")}</dt><dd>{m("Your wallet")}</dd></div>
                <div><dt>{m("To")}</dt><dd>@{recipientHandle}</dd></div>
                <div><dt>{m("Date")}</dt><dd>{done.confirmedAt ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(done.confirmedAt) : m("Just now")}</dd></div>
                {done.address ? <div className={styles.addressRow}><dt>{m("Recipient wallet")}</dt><dd className={styles.address}><details><summary>{shortAddress(done.address)}</summary><span>{done.address}</span></details></dd></div> : null}
                {done.hash || done.localReceiptId ? <div className={styles.addressRow}><dt>{m("Receipt ID")}</dt><dd className={styles.address}><details><summary>{shortAddress(done.hash ?? done.localReceiptId!)}</summary><span>{done.hash ?? done.localReceiptId}</span></details></dd></div> : null}
              </dl>
              {done.amount || done.link ? <details className={styles.receiptDetails}>
                <summary>{m("Transfer details")}</summary>
                <dl className={styles.details}>
                  {done.amount ? <div><dt>{m("Amount")}</dt><dd>{exactXlm(done.amount.amountStroops)} Testnet XLM</dd></div> : null}
                  {done.amount?.usdEstimate ? <div><dt>{m("USD estimate at review")}</dt><dd>{done.amount.usdEstimate} · CoinGecko</dd></div> : null}
                  {!isLocalPreview ? <div><dt>{m("Network")}</dt><dd>Stellar Testnet</dd></div> : null}
                  {done.feeStroops ? <div><dt>{m("Maximum network fee")}</dt><dd>{exactXlm(done.feeStroops)} XLM</dd></div> : null}
                </dl>
                {done.link ? <a className={styles.explorerLink} href={done.link} target="_blank" rel="noopener noreferrer">{m("View transaction on Stellar ↗")}</a> : null}
              </details> : null}
            </>}
            {done.statusOnly && done.link ? <a className={styles.explorerLink} href={done.link} target="_blank" rel="noopener noreferrer">{m("View transaction on Stellar ↗")}</a> : null}
          </article>
          {isLocalPreview ? <div className={styles.actions}>
            <Btn kind="primary" onClick={() => { setDone(null); setRecipient(null); setAmount(""); setTo(""); setErr(""); }}>{m("Send again")}</Btn>
            {done.localReceiptId ? <Btn kind="ghost" size="md" onClick={() => router.push(`/send/success/${encodeURIComponent(done.localReceiptId!)}`)}>{m("View local receipt")}</Btn> : null}
            {done.localReceiptSaved ? <Btn kind="ghost" size="md" onClick={() => router.push("/activity")}>{m("View local Activity")}</Btn> : null}
          </div> : <div className={`${styles.actions} ${styles.receiptActions}`}>
            <Btn kind="secondary" onClick={shareReceipt}>{m("Share")}</Btn>
            <Btn kind="primary" onClick={goBack}>{m("Done")}</Btn>
          </div>}
          {shareStatus ? <p className={styles.shareStatus} role="status">{shareStatus}</p> : null}
        </> : unresolved ? <>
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
              <div className={styles.prototypeAmountValue}>
                <span aria-hidden="true">{CURRENCY[sendCurrency].symbol}</span>
                <input className={styles.amountInput} id="send-amount" aria-describedby="send-unit" value={amount} maxLength={64} onChange={(e) => editAmount(e.target.value)} inputMode="decimal" placeholder="0" style={{ width: `${Math.max(1, amount.length)}ch` }} />
              </div>
              <p className={styles.prototypeAvailable}>Available ${(previewBalanceCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
              <div className={styles.presets} aria-label={m("Quick amounts")}>
                {QUICK[currency].map(q => <button className={styles.preset} key={q} type="button" aria-pressed={amount === q} onClick={() => editAmount(q)}>{formatLocalAmount(Number(q), currency)}</button>)}
              </div>
              {!withinAmountLimit ? <p role="alert" className={styles.inlineError}>{m("The amount exceeds the supported safety limit.")}</p> : null}
            </section>
          </section> : <section className={styles.liveComposer} aria-label={m("Transfer details")}>
            <section className={`${styles.composer} ${styles.liveRecipient}`} aria-label="Recipient">
              <label className={`${styles.fieldLabel} ${styles.liveRecipientLabel}`} htmlFor="send-recipient">{m("To")}</label>
              <div className={styles.usernameInput}>
                <span aria-hidden="true">@</span>
                <input id="send-recipient" aria-label={m("To")} value={to} maxLength={33} aria-invalid={!!clean && !validUsername || !!lookupError}
                  onChange={e => { lookupVersion.current++; setTo(e.target.value); setLookupError(""); }}
                  placeholder={m("username")} autoCapitalize="none" autoComplete="off" spellCheck={false} />
              </div>
              {clean && !validUsername ? <p role="alert" className={styles.inlineError}>{m("Enter a username with 3–32 letters, numbers or underscores.")}</p> : null}
              {lookupError ? <p role="alert" className={styles.inlineError}>{lookupError}</p> : null}
              {self ? <p role="alert" className={styles.inlineError}>{m("Choose a different recipient. You cannot send to yourself.")}</p> : null}
              {!clean ? <span className={styles.recentLabel}>{m("Recent")}</span> : null}
              {!clean && recentRecipients.length > 0 ? <div className={styles.recentList} role="group" aria-label={m("Recent recipients")}>
                {recentRecipients.map(username => <button key={username} type="button" aria-label={`@${username}`} aria-pressed={to.toLowerCase() === username.toLowerCase()} onClick={() => {
                  lookupVersion.current++;
                  setTo(username);
                  setLookupError("");
                  setErr("");
                }}>
                  <AccountAvatar name={username} photoUrl={null} size={40} alt="" />
                  <span>@{username}</span>
                </button>)}
              </div> : !clean ? <p className={styles.recentEmpty}>{m("No one yet. People you send to show up here.")}</p> : null}
              {!isLocalPreview && canSuggest && currentSuggestionState?.status === "loading" ? <p className={styles.recentEmpty} aria-live="polite">{m("Loading username suggestions…")}</p> : null}
              {!isLocalPreview && canSuggest && currentSuggestionState?.status === "unavailable" ? <p className={styles.recentEmpty} aria-live="polite">{m("Suggestions are unavailable. Exact username entry still works at review.")}</p> : null}
              {!isLocalPreview && canSuggest && currentSuggestionState?.status === "ready" && currentSuggestionState.items.length === 0 ? <p className={styles.recentEmpty} aria-live="polite">{m("No matches in today’s snapshot. Exact username entry is still checked at review.")}</p> : null}
              {!isLocalPreview && canSuggest && currentSuggestionState?.status === "ready" && currentSuggestionState.items.length > 0 ? <div className={styles.recentList} role="listbox" aria-label="Username suggestions">
                {currentSuggestionState.items.map(item => <button key={item.username} type="button" role="option" aria-label={`@${item.username}`} aria-selected={clean === item.username} onClick={() => {
                  lookupVersion.current++;
                  setTo(item.username);
                  setLookupError("");
                  setErr("");
                }}>
                  <AccountAvatar name={item.username} photoUrl={null} size={40} alt="" />
                  <span className={styles.suggestionDetails}><span>@{item.username}</span><span>{shortAddress(item.wallet)}</span></span>
                </button>)}
              </div> : null}
            </section>
            <section className={`${styles.composer} ${styles.liveAmount}`} aria-label={m("Amount") }>
              <AvailableWalletBalance amountStroops={walletBelowMinimum ? null : units} marketPrices={prices} sendForm showUsdEstimate onBalance={captureAvailableBalance} />
              {walletBelowMinimum ? <div className={styles.shortBalance} role="status">
                <span aria-hidden="true"><svg viewBox="0 0 40 40" fill="none"><path d="M9 13.5c0-1.7 1.3-3 3-3h16.5c1.4 0 2.5 1.1 2.5 2.5v17H12a3 3 0 0 1-3-3v-13.5Z" stroke="currentColor" strokeWidth="1.8"/><path d="M9.5 15h20a2.5 2.5 0 0 1 2.5 2.5V22H23a3 3 0 0 1 0-6h8M24 19h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
                <h2>{availableStroops === "0" ? m("Your wallet is empty") : m("Your balance is under $1")}</h2>
                <p>{availableStroops === "0" ? m("Add money to send it to someone.") : m("Transfers start at $1. Add money to send.")}</p>
              </div> : <>
              <div className={styles.amountHeader}>
                <label className={styles.fieldLabel} htmlFor="send-amount">{m("Amount ·")} {nativeInput ? "XLM" : CURRENCY[sendCurrency].code}</label>
                <button className={styles.unitSwitch} type="button" disabled={pending} onClick={() => { editAmount(""); setNativeInput(value => !value); }}>
                  {nativeInput ? m("Enter {currency}", { currency: CURRENCY[sendCurrency].code }) : m("Enter XLM")}
                </button>
              </div>
              <div className={styles.liveAmountValue}>
                {!nativeInput ? <span aria-hidden="true">{CURRENCY[sendCurrency].symbol}</span> : null}
                <input className={styles.amountInput} id="send-amount" aria-describedby="send-unit" aria-invalid={invalidNative || belowMinimum || undefined}
                  value={amount} maxLength={64} onChange={e => editAmount(e.target.value)} inputMode="decimal" placeholder="0" style={{ width: `${Math.max(1, amount.length)}ch` }} />
              </div>
              <div id="send-unit">
                {nativeInput ? <p className={styles.nativeUnit}>{m("Enter XLM with up to 7 decimal places.")}</p> : null}
                {invalidNative ? <p role="alert" className={styles.inlineError}>{m("Enter XLM with up to 7 decimal places.")}</p> : null}
              </div>
              {!isLocalPreview && !freshQuote ? <div className={styles.quoteRecovery} role="status">
                <p>{priceLoading ? m("Loading the CoinGecko quote…") : quote.status === "stale"
                  ? m("The CoinGecko quote is stale.")
                  : m("A fresh CoinGecko quote is unavailable.")}</p>
                {!priceLoading ? <button className={styles.refreshQuote} type="button" aria-describedby="send-unit" disabled={priceLoading} onClick={() => void refresh(true)}>{m("Refresh quote")}</button> : null}
              </div> : null}
              <div className={styles.presets} aria-label={m("Quick amounts")}>
                {(nativeInput ? ["0.1", "0.5", "1", "5"] : QUICK[sendCurrency]).map(q => <button className={styles.preset} key={q} type="button" aria-label={nativeInput ? `${q} XLM` : formatLocalAmount(Number(q), sendCurrency)} aria-pressed={amount === q} onClick={() => editAmount(q)}>{nativeInput ? `${q} XLM` : formatLocalAmount(Number(q), sendCurrency)}</button>)}
              </div>
              {belowMinimum ? <p role="status" className={styles.inlineError}>{nativeInput ? m("Enter the XLM equivalent of at least $1.") : m("Enter $1 or more.")}</p> : null}
              {!withinAmountLimit ? <p role="alert" className={styles.inlineError}>{m("The amount exceeds the supported safety limit.")}</p> : null}
              </>}
            </section>
            {!mine ? <div className={styles.claim}>
              <label className={styles.fieldLabel} htmlFor="send-claim">{m("Your username")}</label>
              <div><input className={styles.claimInput} id="send-claim" aria-label={m("Choose your username")} value={claim} onChange={e => setClaim(e.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0,32))} placeholder={m("your_username")} /><Btn kind="secondary" size="md" full={false} disabled={pending || claim.length < 3} onClick={doClaim}>{m("Claim")}</Btn></div>
            </div> : <div className={styles.sender}><span>{m("Your username")}</span><strong>@{mine}</strong></div>}
          </section>}
          {!isLocalPreview && !withinAmountLimit ? <p role="alert" className={styles.inlineError}>{m("The amount exceeds the supported safety limit.")}</p> : null}
          <div className={styles.prototypeCta}><Btn kind="primary" disabled={pending || (!walletBelowMinimum && !valid)} loading={pending} trailing={Ico.chev({ c: "#fff" })} onClick={walletBelowMinimum ? () => router.push("/topup") : reviewTransfer}>{walletBelowMinimum ? m("Add money") : m("Review transfer")}</Btn></div>
          {!isLocalPreview ? <p className={styles.notice}>{m("Send valueless Testnet XLM. Review the amount and username before confirming.")}</p> : null}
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
              <strong className={styles.summaryAmount}>{reviewAmount(recipient.input, recipient.amountStroops)}</strong>
            </div>
            <p className={styles.reviewSectionLabel}>{m("From")}</p>
            <div className={styles.reviewPartyCard}>
              <span className={styles.reviewWalletIcon} aria-hidden="true">
                <svg viewBox="0 0 40 40" fill="none"><path d="M9 13.5c0-1.7 1.3-3 3-3h16.5c1.4 0 2.5 1.1 2.5 2.5v17H12a3 3 0 0 1-3-3v-13.5Z" stroke="currentColor" strokeWidth="1.8"/><path d="M9.5 15h20a2.5 2.5 0 0 1 2.5 2.5V22H23a3 3 0 0 1 0-6h8M24 19h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
              <div><strong>{m("Salapi balance")}</strong>
                <AvailableWalletBalance amountStroops={BigInt(recipient.amountStroops)} compact marketPrices={prices} showUsdEstimate review hideRefresh />
              </div>
            </div>
            <p className={styles.reviewSectionLabel}>{m("To")}</p>
            <div className={styles.reviewPartyCard}>
              <AccountAvatar name={recipientHandle} photoUrl={shownIdentity?.photoUrl ?? null} size={40} alt={`@${recipientHandle}`} />
              <div><strong>@{recipientHandle}</strong>
                {recipientHandle !== recipient.username ? <small>{m("Via alias @{username}", { username: recipient.username })}</small> : null}
                <small>{shortAddress(recipient.address)}</small>
              </div>
            </div>
            <dl className={styles.reviewEvidenceList}>
              {recipient.feeStroops ? <div className={styles.reviewFee}><dt>{m("Fee")}</dt><dd><span>{m("Free")}</span></dd></div> : null}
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
                  {err ? <p role="alert" className={styles.error}>{moneyMessage(locale, err)}</p> : null}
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
        {err && !reviewOpen ? <p role="alert" className={styles.error}>{moneyMessage(locale, err)}</p> : null}
        {!isLocalPreview && transferPhase !== "send" && !done ? <footer className={styles.footer}><PoweredByStellar /></footer> : null}
      </div>
    </div>
  );
}
