"use client";

// Figma v4.2 · 52a Withdraw, choose a currency; 52 (IDR), 52d (PHP), 52e (USDC); 54 review sheet; 54b processing:
// src/screens/Withdraw52.tsx and the success mode of src/components/ReceiptView.tsx. Bank payouts are not
// connected, so IDR and PHP show the bank method greyed and collect no bank details. USDC leaves to a Stellar
// wallet as a real Testnet payment, reviewed through Prepare → Confirm → Reconcile on the server.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RiBankCardLine, RiBankLine, RiWalletLine } from "@remixicon/react";
import { myHandle } from "@/app/actions";
import { cancelWalletUsdcWithdrawal, checkWalletUsdcWithdrawal, confirmWalletUsdcWithdrawal, enableWalletUsdc, prepareWalletUsdcWithdrawal, walletUsdcState } from "@/app/usdc-wallet-actions";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";
import { useT } from "@/components/I18nProvider";
import { walletCopy, walletMessage } from "@/lib/i18n/wallet-parity";
import { passkeyApprovalMessage, startPasskeyApproval, usePasskeyCustody } from "@/lib/passkey-approval";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useAddMoney } from "@/lib/ui/come-back";
import { keepWithdrawal, keptWithdrawal } from "@/lib/ui/kept-withdrawal";
import AmountCard from "@/components/wallet/AmountCard";
import WalletReceipt, { ReceiptRoute } from "@/components/wallet/WalletReceipt";
import { Card, CopyRow, CtaBar, CurrencyChoice, Doodle, EmptyState, FieldHint, ListRow, MethodCard, Rows, WalletButton, WalletHeader, WalletSheet, shortAddress, useWebMoney, walletStyles as kit } from "@/components/wallet/WalletKit";
import { WebMoneyCover, useWebSides } from "@/components/web/WebMoneyPanel";
import { BrandMarks, CARDS } from "@/components/wallet/BrandMarks";
import styles from "./PrototypeWithdrawScreen.module.css";
import { invalidateMoneyReads, PRIVATE_CACHE_INVALIDATED, PRIVATE_KEYS } from "@/lib/ui/private-cache";
import { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";

type Currency = "IDR" | "PHP" | "USDC" | "Global";
type WalletState = Awaited<ReturnType<typeof walletUsdcState>>;
type Prepared = Extract<Awaited<ReturnType<typeof prepareWalletUsdcWithdrawal>>, { ok: true }>;
type Receipt = Awaited<ReturnType<typeof confirmWalletUsdcWithdrawal>> | NonNullable<Awaited<ReturnType<typeof checkWalletUsdcWithdrawal>>>;
/** A withdrawal that was confirmed and got no answer: nobody knows yet whether it left. */
const noAnswer = (intentId: string, review?: Prepared): Receipt => ({ ok: false, pending: true, intentId, hash: null, link: null,
  // Only these two: a review is itself `ok`.
  ...(review && { recipient: review.recipient, amountUsdc: review.amountUsdc }),
  error: "Your money may already be on its way. Salapi will not send it twice. Tap Check again in a few minutes." });
const MINIMUM_UNITS = 10_000_000n;
const WITHDRAWAL_FEE_UNITS = 2_500_000n;
const CENT_UNITS = 100_000n;
const SHARES = [["25%", 25n], ["50%", 50n], ["75%", 75n], ["Max", 100n]] as const;
const STELLAR_ADDRESS = /^G[A-Z2-7]{55}$/;

/** USDC units as dollars, the way the source prints a dollar wallet: 12500000 -> "$1.25", 125000000000 -> "$12,500.00". */
function dollars(units: bigint | string): string {
  const exact = usdcUnitsToAmount(units);
  const [whole, fraction = ""] = exact.split(".");
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction.padEnd(2, "0")}`;
}

export default function UsdcWithdrawScreen({ initialCurrency, initialWallet, choice, onBack }: {
  initialCurrency?: Currency;
  /** The page's own server read of `walletUsdcState`, started while it rendered; it stands in for the first read. */
  initialWallet?: Promise<WalletState | null>;
  /** The currencies of components/ramp in place of these, and Back to them (USDC is one of its choices). */
  choice?: ReactNode; onBack?: () => void;
} = {}) {
  const router = useRouter();
  const goBack = useGoBack("/");
  const addMoney = useAddMoney();
  const { locale } = useT();
  const w = walletCopy(locale);
  const webMoney = useWebMoney(), { web, root } = useWebSides(), sides = web && !!choice;
  const currency = initialCurrency ?? null;
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(true);
  // Money moved (a write here or in another tab, or a payment in): the balance reads again behind the form. Until it
  // answers, the figure from before stays, dimmed, and Continue and Withdraw are off (owner, 16 Dec 2026).
  const [checking, setChecking] = useState(false);
  const [loadingTrustline, setLoadingTrustline] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const [memo, setMemo] = useState("");
  const [memoType, setMemoType] = useState<"text" | "id">("text");
  const [amountText, setAmountText] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  /** What the screen says in place of a receipt; the focus goes there, also from a review that closes. */
  const said = useRef<HTMLHeadingElement>(null);
  const [looking, setLooking] = useState(false);
  /** When it was last looked up here without a definite answer. */
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  /** Why the withdrawal shown is an earlier one: it kept the new one from being sent, or it was found when this opened. */
  const [earlier, setEarlier] = useState<"" | "This is an earlier withdrawal. Your new one was not sent." | "This is your last withdrawal. Nothing new was sent.">("");
  // The receipt names the sender as the source does ("@you" and "You"); read once the review opens, never written.
  const [handle, setHandle] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<"prepare" | "confirm" | "cancel" | null>(null);
  const [error, setError] = useState("");
  const [shareStatus, setShareStatus] = useState("");

  const initialRead = useRef(initialWallet ?? null);
  const reads = useRef(0);
  const refresh = useCallback(async (quiet = false) => {
    const read = ++reads.current;
    if (quiet) setChecking(true); else setLoading(true);
    // The first read is the one the server started with the page (no Server Action round trip after hydration); a
    // missing answer, and every later refresh, reads through the Server Action as before.
    const early = initialRead.current; initialRead.current = null;
    // A promise a Server Component passes as a prop arrives as React's own thenable, whose then() returns nothing: Promise.resolve adopts it into a real Promise before it is chained.
    const result = (early ? await Promise.resolve(early).catch(() => null) : null)
      ?? await walletUsdcState().catch(() => ({ ok: false as const, code: "unavailable" as const, error: "The Testnet USDC balance is unavailable." }));
    // Only the latest read answers. One that fails shows the error card: the figure from before it is never left as if
    // it were right.
    if (read !== reads.current) return;
    setWallet(result);
    setLoading(false);
    setChecking(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  /** Every answer about a confirmed withdrawal. Only a definite one lets go of it; until then it is found again. */
  const settle = useCallback((answer: Receipt | null) => {
    keepWithdrawal(answer && !answer.ok && "pending" in answer && answer.pending ? answer.intentId : null);
    setReceipt(answer);
  }, []);
  /** What became of the withdrawal confirmed here, or without `id` of one from another tab or device. Never sends. */
  const look = useCallback(async (id?: string) => {
    setLooking(true);
    const answer = await checkWalletUsdcWithdrawal(id).catch(() => undefined);
    setLooking(false);
    if (id) setCheckedAt(Date.now());
    // The check itself got no answer: what is on screen stays.
    if (answer === undefined || !answer && !id) return;
    if (!id) setEarlier("This is your last withdrawal. Nothing new was sent.");
    settle(answer);
    if (answer?.ok) invalidateMoneyReads();
  }, [settle]);
  useEffect(() => {
    const id = keptWithdrawal();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kept on this device, so only known after hydration
    if (id) setReceipt(noAnswer(id));
    void look(id ?? undefined);
  }, [look]);
  // Money moved (a payment in, lib/ui/LiveBalance.tsx, or a write in another tab): the balance reads again behind the
  // form, which stays as it is.
  useEffect(() => {
    const moved = (event: Event) => {
      const keys = (event as CustomEvent<unknown>).detail;
      if (Array.isArray(keys) && keys.includes(PRIVATE_KEYS.spending)) void refresh(true);
    };
    window.addEventListener(PRIVATE_CACHE_INVALIDATED, moved);
    return () => window.removeEventListener(PRIVATE_CACHE_INVALIDATED, moved);
  }, [refresh]);
  useEffect(() => {
    if (!shareStatus) return;
    const timer = setTimeout(() => setShareStatus(""), 2400);
    return () => clearTimeout(timer);
  }, [shareStatus]);

  const usdcReady = wallet?.ok === true && wallet.trustlineEnabled;
  const balanceUnits = usdcReady ? BigInt(wallet.balanceUnits) : 0n;
  const amountLabel = loading ? w("Amount · USD") : usdcReady ? w("Amount · USD · {amount} available", { amount: dollars(balanceUnits) }) : w("USDC balance unavailable");
  const recipient = recipientInput.trim().toUpperCase();
  const ownAddress = wallet?.ok === true && recipient === wallet.address;
  const recipientOk = STELLAR_ADDRESS.test(recipient) && !ownAddress;
  const amountUnits = usdcToUnitsExact(amountText);
  const tooSmall = amountText !== "" && (amountUnits === null || amountUnits < MINIMUM_UNITS);
  const overBalance = amountText !== "" && amountUnits !== null && amountUnits > balanceUnits;
  const amountOk = amountUnits !== null && amountUnits >= MINIMUM_UNITS && amountUnits > WITHDRAWAL_FEE_UNITS && amountUnits <= balanceUnits;
  const memoValue = memo.trim();
  const memoBytes = typeof TextEncoder === "undefined" ? memoValue.length : new TextEncoder().encode(memoValue).length;
  const memoOk = !memoValue || (memoType === "text"
    ? memoBytes <= 28
    : /^(?:0|[1-9]\d{0,19})$/.test(memoValue) && BigInt(memoValue) <= 18_446_744_073_709_551_615n);
  // Under the $1 minimum there is nothing to take out: no account to name and no amount to type.
  const short = wallet?.ok === true && !wallet.trustlineAuthorizationBlocked && balanceUnits < MINIMUM_UNITS;
  const ready = usdcReady && wallet.networkFeeReady && wallet.withdrawalAvailable;
  const canContinue = recipientOk && amountOk && memoOk && ready && !checking;
  const options = [
    { id: "IDR" as const, name: w("Indonesian rupiah"), description: w("To an Indonesian bank account") },
    { id: "PHP" as const, name: w("Philippine peso"), description: w("To a Philippine bank account") },
    { id: "USDC" as const, name: "USDC", description: w("To a crypto wallet on Stellar") },
    // Owner decision 10 Dec 2026 (plan-v42): debit card payouts for other countries, Coming soon like the banks.
    { id: "Global" as const, name: w("Other countries"), icon: "/prototype-money/global.png", extra: <BrandMarks brands={CARDS} label={w("Card networks:")} /> },
  ];
  const choose = (next: Currency) => router.replace(`/withdraw?cur=${next.toLowerCase()}`);
  const presets = SHARES.map(([label, percent]) => {
    // A share of the balance, cut to whole cents; Max takes the whole balance so the wallet can be emptied.
    const units = percent === 100n ? balanceUnits : balanceUnits * percent / 100n / CENT_UNITS * CENT_UNITS;
    return { label: label === "Max" ? w("Max") : label, text: usdcUnitsToAmount(units), off: units < MINIMUM_UNITS };
  });

  const prepare = async () => {
    if (busy) return;
    if (!amountOk || !recipientOk || !memoOk || checking) return;
    setBusy("prepare"); setError("");
    try {
      const result = await prepareWalletUsdcWithdrawal({ recipient, amountUsdc: amountText.trim(), memoType, memo: memoValue });
      if (!result.ok) { if ("pending" in result) { setEarlier("This is an earlier withdrawal. Your new one was not sent."); settle(result); } else setError(result.error); return; }
      setPrepared(result);
      if (handle === undefined) void myHandle().then(value => setHandle(typeof value === "string" && /^[a-z0-9_]{3,32}$/.test(value) ? value : null)).catch(() => setHandle(null));
    } catch { setError("Testnet could not prepare this withdrawal. Nothing was sent; try again."); }
    finally { setBusy(null); }
  };
  usePasskeyCustody(currency === "USDC");
  const confirm = async () => {
    if (!prepared || checking) return;
    // A passkey wallet approves on wallet.salapi.app first, in the window this tap opens (lib/passkey-approval.ts).
    const approval = startPasskeyApproval(prepared.intentId);
    setBusy("confirm"); setError("");
    const outcome = approval ? await approval.wait() : "signed";
    if (outcome !== "signed") { setError(passkeyApprovalMessage(outcome)); setBusy(null); setPrepared(null); return; }
    // Kept before it is asked for: from here on the money may leave although no answer comes back.
    keepWithdrawal(prepared.intentId);
    try {
      const result = await confirmWalletUsdcWithdrawal(prepared.intentId).finally(invalidateMoneyReads);
      setEarlier("intentId" in result && result.intentId !== prepared.intentId ? "This is an earlier withdrawal. Your new one was not sent." : "");
      settle(result);
      if (result.ok) void refresh();
    } catch {
      setEarlier(""); setCheckedAt(null);
      settle(noAnswer(prepared.intentId, prepared));
      // Asked at once: the link, and often the result, are there already.
      void look(prepared.intentId);
    }
    finally { setBusy(null); setPrepared(null); }
  };
  const cancel = async () => {
    if (!prepared || busy === "confirm") return;
    setBusy("cancel");
    try { await cancelWalletUsdcWithdrawal(prepared.intentId); }
    finally { setPrepared(null); setBusy(null); }
  };
  const enableUsdc = async () => {
    setLoadingTrustline(true); setError("");
    try {
      // The trustline's reserve moves the account's balance: every kept balance is read again, whatever the answer.
      const result = await enableWalletUsdc().finally(invalidateMoneyReads);
      if (!result.ok) setError(result.error);
      await refresh();
    } catch { setError("USDC setup could not be confirmed. Refresh the wallet state before trying again."); }
    finally { setLoadingTrustline(false); }
  };
  const share = async (heading: string) => {
    const text = `${heading} · Salapi`;
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try { await navigator.share({ text }); return; }
      catch (cause) { if (cause instanceof DOMException && cause.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); setShareStatus(w("Receipt copied")); }
    catch { setShareStatus(w("Couldn’t copy the receipt")); }
  };

  // The web version's blue side: what leaves, the fee and what arrives, as they are typed and then as they went.
  const cover = (amount: bigint, fee: bigint, to: string | null) => <WebMoneyCover title={w("Withdraw")} headline={dollars(amount)} line={w("Stellar network only · $0.25 Salapi fee")}>
    <Rows>
      <ListRow label={w("To")} value={to ? shortAddress(to) : "…"} />
      <ListRow label={w("Salapi withdrawal fee")} value={dollars(fee)} />
      <ListRow label={w("You’ll receive")} value={dollars(amount > fee ? amount - fee : 0n)} />
    </Rows>
  </WebMoneyCover>;

  // 54b: the withdrawal is on its way. Only a confirmed Testnet payment reaches this screen.
  if (receipt?.ok) {
    const heading = w("Withdrawal on its way");
    const destination = usdcToUnitsExact(receipt.amountUsdc);
    const fee = usdcToUnitsExact(receipt.feeUsdc);
    return <div {...root} data-withdraw-screen="success">
      {web && destination !== null && fee !== null ? cover(destination, fee, receipt.recipient) : null}
      <WalletReceipt heading={heading} sub={w("Usually arrives within 5 minutes")} pending rowsLabel={w("Withdrawal receipt details")}
        shareLabel={w("Share")} doneLabel={w("Done")} onShare={() => void share(heading)} onDone={goBack} status={shareStatus || undefined}>
        {/* From @you with "You", the arrow, then the wallet it went to with its memo (ReceiptView Route). */}
        <ReceiptRoute from={handle ? { side: w("From"), name: `@${handle}`, you: w("You") } : { side: w("From"), name: w("Your wallet"), mark: <RiWalletLine size={16} /> }}
          to={{ side: w("To"), name: `${w("Stellar wallet")} · ${shortAddress(receipt.recipient)}${receipt.memo ? ` · ${w("Memo").toLowerCase()} ${receipt.memo}` : ""}`, mark: <RiWalletLine size={16} /> }} />
        <ListRow label={w("Date")} value={new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(receipt.at)} />
        <ListRow label={w("Amount")} value={destination !== null ? dollars(destination) : `${receipt.amountUsdc} USDC`} />
        <div className={kit.row}><span className={kit.rowLabel}>{w("Salapi withdrawal fee")}</span><strong className={kit.rowValue}>{fee !== null ? dollars(fee) : `${receipt.feeUsdc} USDC`}</strong></div>
        {/* The fee wallet in the short form every other wallet row uses; the full address copies. */}
        <CopyRow label={w("Fee destination")} shown={shortAddress(receipt.feeDestination)} text={receipt.feeDestination} copyLabel={w("Copy wallet address")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} />
        <CopyRow label={w("Receipt ID")} shown={`${receipt.hash.slice(0, 8)}…${receipt.hash.slice(-4)}`} text={receipt.hash} copyLabel={w("Copy receipt ID")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} />
        {earlier ? <p className={styles.receiptNote} role="status">{w(earlier)}</p> : null}
        {!receipt.activityLabelSaved ? <p className={styles.receiptNote} role="status">{w("The transfer is confirmed. Its withdrawal label could not be saved, so it may appear under Sent in Activity.")}</p> : null}
        {receipt.link ? <a className={styles.explorerRow} href={receipt.link} target="_blank" rel="noreferrer">{w("View on Stellar")}</a> : null}
      </WalletReceipt>
    </div>;
  }

  // "Choose a currency" and "Nothing to withdraw" are one page (source Withdraw52); the USDC form may scroll.
  const unknown = receipt && "pending" in receipt && receipt.pending ? receipt : null;
  const which = unknown && "amountUsdc" in unknown && unknown.amountUsdc && unknown.recipient ? { units: usdcToUnitsExact(unknown.amountUsdc) ?? 0n, to: unknown.recipient } : null;
  return <div {...(sides ? root : { className: kit.screen, ...(!receipt && !short ? webMoney : undefined) })} data-withdraw-screen="true" data-one-page={!receipt && (short || currency === null) ? "" : undefined}
    data-money-sending={busy === "confirm" ? "" : undefined} data-withdraw-unknown={unknown ? "" : undefined}>
    {sides && which ? cover(which.units, WITHDRAWAL_FEE_UNITS, which.to) : sides && receipt && !amountUnits ? <WebMoneyCover title={w("Withdraw")} headline="USDC" line={w("Stellar network only · $0.25 Salapi fee")} /> : sides ? cover(amountUnits ?? 0n, WITHDRAWAL_FEE_UNITS, recipientOk ? recipient : null) : null}
    <WalletHeader title={w("Withdraw")} backLabel={w("Back")} onBack={prepared ? cancel : onBack ?? goBack} />
    {receipt ? <>
      {/* A submission whose result is not known, or that failed, is said plainly: no success is shown. */}
      <EmptyState art="missing" small={!!unknown} announce={said} title={unknown ? w("Withdrawal status unknown") : w("Withdrawal not confirmed")}
        line={`${earlier ? `${w(earlier)} ` : ""}${walletMessage(locale, receipt.error)}`}>
        {/* The web version says it on its blue side. */}
        {which && !sides ? <div className={styles.which}><Rows label={w("Withdraw")}>
          <ListRow label={w("Amount")} value={dollars(which.units)} />
          <ListRow label={w("To")} value={shortAddress(which.to)} />
        </Rows></div> : null}
        {unknown && checkedAt ? <p>{w("Checked at {time}, still no answer", { time: new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: undefined }).format(checkedAt) })}</p> : null}
        {"link" in receipt && receipt.link ? <a className={kit.link} href={receipt.link} target="_blank" rel="noreferrer">{w("View on Stellar")}</a> : null}
      </EmptyState>
      <CtaBar>
        {unknown ? null : <WalletButton kind="secondary" onClick={() => { setReceipt(null); setEarlier(""); setAmountText(""); setError(""); }}>{w("Try again")}</WalletButton>}
        <WalletButton kind={unknown ? "secondary" : "primary"} onClick={() => router.push("/activity")}>{w("Open Activity")}</WalletButton>
        {unknown ? <WalletButton busy={looking} onClick={() => void look(unknown.intentId)}>{w("Check again")}</WalletButton> : null}
      </CtaBar>
    </> : short ? <>
      <EmptyState art="wallet" title={w("Nothing to withdraw")}
        line={balanceUnits === 0n ? w("Your wallet has no USDC yet.") : w("Withdrawals start at $1. Your USDC balance is {amount}.", { amount: dollars(balanceUnits) })}>
        <WalletButton full={false} onClick={addMoney}>{w("Add money")}</WalletButton>
      </EmptyState>
    </> : currency === null ? <div className={kit.shortBody}>
      <CurrencyChoice value={null} options={options} onChange={choose} title={w("Choose a currency")} groupLabel={w("Currency")} />
      <Doodle />
    </div> : <>
      {choice ?? <CurrencyChoice value={currency} options={options} onChange={choose} title={w("Choose a currency")} groupLabel={w("Currency")} />}
      {currency !== "USDC" ? <>
        {/* Bank and card payouts are not connected: the method is visible and greyed, and no bank or card details are asked for. */}
        {currency === "Global"
          ? <MethodCard badge={<RiBankCardLine size={18} aria-hidden />} name={w("Debit card")} note={w("Payout provider not connected yet")} tag={w("Coming soon")} disabled
            extra={<BrandMarks brands={CARDS} label={w("Card networks:")} />} />
          : <MethodCard badge={<RiBankLine size={18} aria-hidden />} name={w("Bank account")} note={w("Payout provider not connected yet")} tag={w("Coming soon")} disabled />}
        <p className={styles.bankNote}>{currency === "Global" ? w("No card details are collected or stored here.") : w("No bank details are collected or stored here.")} <button type="button" className={kit.link} onClick={() => choose("USDC")}>{w("Withdraw USDC instead")}</button></p>
        <Doodle />
        <CtaBar><WalletButton chevron disabled>{w("Continue")}</WalletButton></CtaBar>
      </> : <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {sides ? null : <MethodCard badge={<img src="/prototype-money/xlm.svg" alt="" />} bare name={w("Stellar wallet")} note={w("Stellar network only · $0.25 Salapi fee")} />}
        {loading ? <p className={styles.status} role="status">{w("Checking your USDC balance…")}</p> : null}
        {wallet && !wallet.ok ? <Card className={styles.stateCard}><p aria-live="polite">{walletMessage(locale, wallet.error)}</p>
          {wallet.code === "guest" ? <Link className={kit.link} href="/signin?next=%2Fwithdraw%3Fcur%3Dusdc">{w("Sign in")}</Link>
            : <button className={kit.link} type="button" onClick={() => void refresh()}>{w("Retry")}</button>}
        </Card> : null}
        {wallet?.ok && wallet.trustlineAuthorizationBlocked ? <Card className={styles.stateCard}>
          <h2 className={kit.labelMd}>{w("USDC is unavailable for this wallet")}</h2>
          <p>{w("Circle has not authorized this wallet’s USDC trustline. This wallet cannot withdraw Circle USDC on Testnet. Use another wallet or contact support.")}</p>
          <button className={kit.link} type="button" onClick={() => void refresh()}>{w("Refresh wallet status")}</button>
        </Card> : null}
        {wallet?.ok && !wallet.trustlineEnabled && !wallet.trustlineAuthorizationBlocked ? <Card className={styles.stateCard}>
          <h2 className={kit.labelMd}>{w("Enable USDC for this wallet")}</h2><p>{w("This adds Circle-issued USDC support to your wallet. It does not move funds.")}</p>
          <WalletButton kind="secondary" busy={loadingTrustline} onClick={enableUsdc}>{w("Enable USDC")}</WalletButton>
        </Card> : null}
        {usdcReady && !wallet.networkFeeReady ? <FieldHint tone="error">{w("Network fees are running low. Contact Salapi support.")}</FieldHint> : null}
        {usdcReady && wallet.networkFeeReady && !wallet.withdrawalAvailable ? <FieldHint tone="error">{walletMessage(locale, wallet.withdrawalUnavailable)}</FieldHint> : null}
        <Card className={styles.fields}>
          <label htmlFor="usdc-withdraw-address" className={kit.fieldLabel}>{w("Wallet address")}</label>
          <input id="usdc-withdraw-address" className={kit.input} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={w("Starts with G, 56 characters")}
            value={recipientInput} onChange={event => setRecipientInput(event.target.value)} aria-invalid={recipientInput.trim() !== "" && !recipientOk || undefined} disabled={!usdcReady} />
          {recipientInput.trim() !== "" && !recipientOk ? <FieldHint tone="error">{ownAddress ? w("Choose a wallet other than your own.") : w("A Stellar address starts with G and has 56 characters.")}</FieldHint> : null}
          <label htmlFor="usdc-withdraw-memo" className={`${kit.fieldLabel} ${styles.fieldGap}`}>{w("Memo")}</label>
          <input id="usdc-withdraw-memo" className={kit.input} autoComplete="off" maxLength={28} placeholder={w("Only if the receiving wallet asks for one")}
            value={memo} onChange={event => setMemo(event.target.value)} disabled={!usdcReady} />
          {memoValue ? <div className={`${kit.segmented} ${styles.memoType}`} role="group" aria-label={w("Memo type")}>
            <button type="button" aria-pressed={memoType === "text"} onClick={() => setMemoType("text")}>{w("Text memo")}</button>
            <button type="button" aria-pressed={memoType === "id"} onClick={() => setMemoType("id")}>{w("Numeric ID")}</button>
          </div> : null}
          {!memoOk ? <FieldHint tone="error">{memoType === "text" ? w("The memo must be 28 bytes or fewer.") : w("Enter a valid numeric Stellar memo ID.")}</FieldHint> : null}
          <FieldHint>{w("Check the address and the memo. A withdrawal can’t be reversed.")}</FieldHint>
        </Card>
        {/* The amount stays off until the address is in. */}
        <div className={styles.wdAmount}>
          {/* While the balance loads, the line above the card says so once; the card keeps its plain label. */}
          <AmountCard id="usdc-withdraw-amount" regionLabel={amountLabel}
            label={!loading && usdcReady ? <MoneyLine line={w("Amount · USD · {amount} available", { amount: MONEY_SLOT })} value={dollars(balanceUnits)} checking={checking} /> : amountLabel}
            text={amountText} onChange={setAmountText} presets={presets} presetsLabel={w("Withdrawal amounts")} off={!recipientOk || !usdcReady}
            invalid={tooSmall || overBalance || undefined} onGo={canContinue && !busy ? prepare : null} accept={text => /^\d{0,9}(\.\d{0,7})?$/.test(text)} decimals={7}
            sub={tooSmall ? <span className={kit.hintError} role="status">{w("Enter $1 or more.")}</span>
              : overBalance ? <span className={kit.hintError} role="status">{w("That is more than the {amount} you have available.", { amount: dollars(balanceUnits) })}</span> : undefined} />
        </div>
        {!recipientOk ? <p className={styles.status}>{w("Enter the wallet address to set an amount.")}</p> : null}
        {error ? <FieldHint tone="error">{walletMessage(locale, error)}</FieldHint> : null}
        <CtaBar>
          <WalletButton chevron disabled={!canContinue} busy={busy === "prepare"} onClick={prepare}>{w("Continue")}</WalletButton>
        </CtaBar>
      </>}
    </>}
    <WalletSheet open={!!prepared} title={w("Review withdrawal")} labelledBy="usdc-withdraw-review-title" closeDisabled={busy !== null} onClose={() => void cancel()} returnTo={said}
      footer={<WalletButton busy={busy === "confirm"} disabled={busy === "cancel" || checking} onClick={confirm}>{busy === "confirm" ? w("Withdrawing…") : w("Withdraw")}</WalletButton>}>
      {prepared ? <>
        <Rows label={w("Review withdrawal")}>
          <ListRow label={w("To")} value={shortAddress(prepared.recipient)} />
          <ListRow label={w("Network")} value={STELLAR_TESTNET_USDC.network} />
          {memoValue ? <ListRow label={`${w("Memo")} · ${memoType === "id" ? w("Numeric ID") : w("Text memo")}`} value={memoValue} /> : null}
          <ListRow label={w("Amount")} value={dollars(prepared.amountUnits)} />
          <div className={kit.row}><span className={kit.rowLabel}>{w("Salapi withdrawal fee")}</span><strong className={kit.rowValue}>{dollars(usdcToUnitsExact(prepared.feeUsdc) ?? WITHDRAWAL_FEE_UNITS)}</strong></div>
          <ListRow label={w("Fee destination")} value={shortAddress(prepared.feeDestination)} />
          <ListRow label={w("You’ll receive")} value={dollars(usdcToUnitsExact(prepared.receiveUsdc) ?? 0n)} />
          <ListRow label={w("Arrives")} value={w("Within minutes")} />
        </Rows>
        <p className={styles.sheetNote}>{w("The Salapi withdrawal fee goes to the fee destination above. This sends a real USDC Testnet payment; a confirmed transfer can’t be reversed.")}</p>
      </> : null}
    </WalletSheet>
  </div>;
}
