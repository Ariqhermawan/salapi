"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cancelWalletUsdcWithdrawal, confirmWalletUsdcWithdrawal, enableWalletUsdc, prepareWalletUsdcWithdrawal, walletUsdcState } from "@/app/usdc-wallet-actions";
import { STELLAR_TESTNET_USDC, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";
import { AppBar, Btn, Ico, IconButton } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./PrototypeWithdrawScreen.module.css";

type Currency = "IDR" | "PHP" | "USDC";
type WalletState = Awaited<ReturnType<typeof walletUsdcState>>;
type Prepared = Extract<Awaited<ReturnType<typeof prepareWalletUsdcWithdrawal>>, { ok: true }>;
type Receipt = Awaited<ReturnType<typeof confirmWalletUsdcWithdrawal>> | { ok: false; pending: true; error: string };
const MINIMUM_UNITS = 10_000_000n;
const WITHDRAWAL_FEE_UNITS = 2_500_000n;

function formatAmount(units: bigint | string): string {
  return usdcUnitsToAmount(units).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export default function UsdcWithdrawScreen({ initialCurrency }: { initialCurrency?: Currency } = {}) {
  const router = useRouter();
  const goBack = useGoBack("/");
  const currency = initialCurrency ?? null;
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingTrustline, setLoadingTrustline] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const [memo, setMemo] = useState("");
  const [memoType, setMemoType] = useState<"text" | "id">("text");
  const [amountText, setAmountText] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [busy, setBusy] = useState<"prepare" | "confirm" | "cancel" | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    const result = await walletUsdcState().catch(() => ({ ok: false as const, code: "unavailable" as const, error: "The Testnet USDC balance is unavailable." }));
    setWallet(result);
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const recipient = recipientInput.trim().toUpperCase();
  const recipientOk = /^G[A-Z2-7]{55}$/.test(recipient) && (!wallet?.ok || recipient !== wallet.address);
  const amountUnits = usdcToUnitsExact(amountText);
  const balanceUnits = wallet?.ok && wallet.trustlineEnabled ? BigInt(wallet.balanceUnits) : 0n;
  const amountOk = amountUnits !== null && amountUnits >= MINIMUM_UNITS && amountUnits > WITHDRAWAL_FEE_UNITS && amountUnits <= balanceUnits;
  const memoValue = memo.trim();
  const memoBytes = typeof TextEncoder === "undefined" ? memoValue.length : new TextEncoder().encode(memoValue).length;
  const memoOk = !memoValue || (memoType === "text"
    ? memoBytes <= 28
    : /^(?:0|[1-9]\d{0,19})$/.test(memoValue) && BigInt(memoValue) <= 18_446_744_073_709_551_615n);
  const amountError = useMemo(() => amountText !== "" && !amountOk, [amountText, amountOk]);

  const choose = (next: Currency) => router.replace(`/withdraw?cur=${next.toLowerCase()}`);
  const setPreset = (percent: 25 | 50 | 75 | 100) => {
    if (balanceUnits <= 0n) return;
    setAmountText(usdcUnitsToAmount(balanceUnits * BigInt(percent) / 100n));
  };
  const prepare = async () => {
    if (!amountOk || !recipientOk || !memoOk) return;
    setBusy("prepare"); setError("");
    try {
      const result = await prepareWalletUsdcWithdrawal({ recipient, amountUsdc: amountText.trim(), memoType, memo: memoValue });
      if (!result.ok) { setError(result.error); return; }
      setPrepared(result);
    } catch { setError("Testnet could not prepare this withdrawal. Nothing was sent; try again."); }
    finally { setBusy(null); }
  };
  const confirm = async () => {
    if (!prepared) return;
    setBusy("confirm"); setError("");
    try {
      const result = await confirmWalletUsdcWithdrawal(prepared.intentId);
      setReceipt(result);
      if (result.ok) await refresh();
    } catch {
      setReceipt({ ok: false, pending: true, error: "The confirmation response was interrupted. Don’t submit again; check wallet activity for the Testnet transfer." });
    } finally { setBusy(null); setPrepared(null); }
  };
  const cancel = async () => {
    if (!prepared) return;
    setBusy("cancel");
    try { await cancelWalletUsdcWithdrawal(prepared.intentId); }
    finally { setPrepared(null); setBusy(null); }
  };
  const enableUsdc = async () => {
    setLoadingTrustline(true); setError("");
    try {
      const result = await enableWalletUsdc();
      if (!result.ok) setError(result.error);
      await refresh();
    } catch { setError("USDC setup could not be confirmed. Refresh the wallet state before trying again."); }
    finally { setLoadingTrustline(false); }
  };

  return <div className={styles.screen}>
    <AppBar leading={<IconButton ariaLabel="Back" onClick={prepared ? cancel : goBack}>{Ico.back({})}</IconButton>} title="Withdraw" />
    {!currency ? <section className={styles.currencyChooser}>
      <h2>Choose a currency</h2>
      <div role="radiogroup" aria-label="Currency">
        {([
          ["IDR", "Indonesian rupiah", "To an Indonesian bank account"],
          ["PHP", "Philippine peso", "To a Philippine bank account"],
          ["USDC", "USDC", "To a crypto wallet on Stellar"],
        ] as const).map(([id, name, description]) => <button key={id} type="button" role="radio" aria-checked={false} className={styles.currencyOption} onClick={() => choose(id)}>
          <img src={`/prototype-money/${id.toLowerCase()}.svg`} alt="" width="32" height="32" />
          <span><strong>{id === name ? id : `${id} · ${name}`}</strong><small>{description}</small></span><i />
        </button>)}
      </div>
    </section> : <>
      <nav className={styles.currencyTabs} role="tablist" aria-label="Currency">
        {(["IDR", "PHP", "USDC"] as const).map(id => <button key={id} type="button" role="tab" aria-selected={currency === id} onClick={() => choose(id)}>{id}</button>)}
      </nav>
      {currency !== "USDC" ? <>
        <section className={styles.done} aria-label="Bank payout availability">
          <span className={styles.badge} aria-hidden="true">ⓘ</span>
          <h1>Bank payout is not connected</h1>
          <p>Salapi can’t send funds to a bank account yet. No bank details are collected or stored here.</p>
        </section>
        <div className={styles.actions}><Btn onClick={() => choose("USDC")}>Withdraw USDC</Btn></div>
      </> : receipt ? <>
        <section className={styles.done} aria-label="Testnet USDC withdrawal status">
          <span className={styles.badge} aria-hidden="true">{receipt.ok ? "✓" : "pending" in receipt && receipt.pending ? "…" : "!"}</span>
          <h1>{receipt.ok ? "USDC sent" : "pending" in receipt && receipt.pending ? "Withdrawal status unknown" : "Withdrawal not confirmed"}</h1>
          <p>{receipt.ok ? "The Circle-issued USDC Testnet payment was confirmed on Stellar." : receipt.error}</p>
          {receipt.ok && "amountUsdc" in receipt ? <>
            <div className={styles.row}><span>Amount</span><strong>{receipt.amountUsdc} USDC</strong></div>
            <div className={styles.row}><span>Salapi withdrawal fee</span><strong>{receipt.feeUsdc} USDC</strong></div>
            <div className={styles.row}><span>Fee destination</span><strong className={styles.feeAddress}>{receipt.feeDestination}</strong></div>
            <div className={styles.row}><span>You&apos;ll receive</span><strong>{receipt.receiveUsdc} USDC</strong></div>
          </> : null}
          {receipt.ok && "activityLabelSaved" in receipt && !receipt.activityLabelSaved ? <p role="status">The transfer is confirmed. Its withdrawal label could not be saved, so it may appear under Sent in Activity.</p> : null}
          {"link" in receipt && receipt.link ? <a href={receipt.link} target="_blank" rel="noreferrer">View transaction on Stellar Explorer</a> : null}
        </section>
        <div className={styles.actions}>
          <Btn onClick={() => router.push("/app")}>Home</Btn>
          {!(("pending" in receipt && receipt.pending)) ? <Btn kind="ghost" onClick={() => { setReceipt(null); setAmountText(""); setError(""); }}>Make another withdrawal</Btn> : null}
        </div>
      </> : <>
        <div className={styles.method}>
          <span className={styles.badge}><img width="30" height="30" src="/prototype-money/xlm.svg" alt="" /></span>
          <span className={styles.methodCopy}><span className={styles.methodName}>Stellar wallet</span><span className={styles.methodNote}>Circle-issued USDC · Stellar Testnet</span></span>
        </div>
        {loading ? <p className={styles.instruction} role="status">Checking your USDC balance…</p> : wallet?.ok && wallet.trustlineAuthorizationBlocked ? <section className={styles.done} aria-label="USDC authorization unavailable">
          <h1>USDC is unavailable for this wallet</h1><p>Circle has not authorized this wallet’s USDC trustline. This wallet cannot withdraw Circle USDC on Testnet. Use another wallet or contact support.</p>
          <button className={styles.preset} type="button" onClick={() => void refresh()}>Refresh wallet status</button>
        </section> : wallet?.ok && !wallet.trustlineEnabled ? <section className={styles.done}>
          <h1>Enable USDC for this wallet</h1><p>This adds Circle-issued USDC support to your wallet. It does not move funds.</p>
          <Btn loading={loadingTrustline} onClick={enableUsdc}>Enable USDC</Btn>
        </section> : null}
        {wallet && !wallet.ok ? <section className={styles.done} aria-live="polite"><p>{wallet.error}</p>{wallet.code === "guest" ? <Link href="/signin?next=%2Fwithdraw%3Fcur%3Dusdc">Sign in</Link> : <button className={styles.preset} type="button" onClick={() => void refresh()}>Retry</button>}</section> : null}
        {wallet?.ok && wallet.trustlineEnabled && !wallet.networkFeeReady ? <section className={styles.done} aria-label="USDC withdrawal network balance">
          <h1>More Testnet balance is required</h1><p>Your wallet needs enough balance to cover Stellar’s minimum reserve and the two-payment network fee.</p>
        </section> : null}
        {wallet?.ok && wallet.trustlineEnabled && wallet.networkFeeReady && !wallet.withdrawalAvailable ? <section className={styles.done} aria-label="USDC withdrawal availability">
          <h1>USDC withdrawals aren’t ready yet</h1><p>{wallet.withdrawalUnavailable}</p>
        </section> : null}
        <section className={styles.form} aria-label="USDC wallet details">
          <div className={styles.field}><label htmlFor="usdc-withdraw-address">Wallet address</label><input id="usdc-withdraw-address" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Starts with G, 56 characters" value={recipientInput} onChange={event => setRecipientInput(event.target.value)} aria-invalid={recipientInput.trim() !== "" && !recipientOk || undefined} disabled={!wallet?.ok || !wallet.trustlineEnabled} /></div>
          {recipientInput.trim() !== "" && !recipientOk ? <p className={styles.error}>Enter a valid Stellar public address.</p> : null}
          <div className={styles.field}><label htmlFor="usdc-withdraw-memo">Memo <span>(optional)</span></label><input id="usdc-withdraw-memo" autoComplete="off" maxLength={28} placeholder="Only if the receiving wallet asks for one" value={memo} onChange={event => setMemo(event.target.value)} disabled={!wallet?.ok || !wallet.trustlineEnabled} /></div>
          {memoValue ? <div className={styles.presets} role="group" aria-label="Memo type"><button className={styles.preset} type="button" aria-pressed={memoType === "text"} onClick={() => setMemoType("text")}>Text memo</button><button className={styles.preset} type="button" aria-pressed={memoType === "id"} onClick={() => setMemoType("id")}>Numeric ID</button></div> : null}
          {!memoOk ? <p className={styles.error}>{memoType === "text" ? "The memo must be 28 bytes or fewer." : "Enter a valid numeric Stellar memo ID."}</p> : null}
          <p className={styles.hint}>Check the address and memo. A confirmed transfer can’t be reversed.</p>
        </section>
        <section className={styles.amount} data-disabled={!recipientOk || loading || !wallet?.ok || !wallet.trustlineEnabled} aria-label="USDC withdrawal amount">
          <label htmlFor="usdc-withdraw-amount" className={styles.amountLabel}>{loading ? "Checking your USDC balance…" : wallet?.ok && wallet.trustlineEnabled ? `Amount · USDC · ${formatAmount(balanceUnits)} available` : "USDC balance unavailable"}</label>
          <input id="usdc-withdraw-amount" className={styles.amountInput} inputMode="decimal" value={amountText} onChange={event => setAmountText(event.target.value)} placeholder="0" disabled={!recipientOk || loading || !wallet?.ok || !wallet.trustlineEnabled} aria-invalid={amountError || undefined} />
          <div className={styles.presets} aria-label="Withdrawal amounts">{([25, 50, 75, 100] as const).map(percent => <button className={styles.preset} key={percent} type="button" disabled={!recipientOk || !wallet?.ok || !wallet.trustlineEnabled || balanceUnits < MINIMUM_UNITS} onClick={() => setPreset(percent)}>{percent === 100 ? "Max" : `${percent}%`}</button>)}</div>
          {amountError ? <p className={styles.error}>Enter at least 1 USDC, up to your available balance.</p> : null}
          <p className={styles.hint}>The USDC withdrawal fee is 0.25 USDC. Stellar transaction costs are handled separately by your wallet’s network balance.</p>
        </section>
        {!recipientOk ? <p className={styles.instruction}>Enter the receiving wallet address to set an amount.</p> : null}
        {wallet?.ok && wallet.trustlineEnabled && balanceUnits < MINIMUM_UNITS ? <p className={styles.instruction}>You need at least 1 USDC to withdraw. <Link href="/topup?cur=usdc">Add USDC</Link></p> : null}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        {wallet?.ok && !wallet.trustlineEnabled && !wallet.trustlineAuthorizationBlocked && !loading ? <div className={styles.actions}><Btn loading={loadingTrustline} onClick={enableUsdc}>Enable USDC</Btn><Link className={styles.instruction} href="/topup?cur=usdc">Add money</Link></div> : null}
        <div className={styles.cta}><Btn disabled={!recipientOk || !amountOk || !memoOk || !wallet?.ok || !wallet.trustlineEnabled || !wallet.networkFeeReady || !wallet.withdrawalAvailable} loading={busy === "prepare"} onClick={prepare}>Review withdrawal</Btn></div>
      </>}
    </>}
    {error && !receipt ? <p className={styles.error} role="alert">{error}</p> : null}
    {prepared ? <div className={styles.backdrop} role="presentation" onClick={event => { if (event.target === event.currentTarget) void cancel(); }}>
      <section className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="usdc-withdraw-review-title">
        <div className={styles.handle} aria-hidden="true" /><h2 id="usdc-withdraw-review-title">Review USDC withdrawal</h2>
        <div className={styles.row}><span>To</span><strong>{prepared.recipient.slice(0, 7)}…{prepared.recipient.slice(-5)}</strong></div>
        <div className={styles.row}><span>Asset</span><strong>Circle-issued USDC</strong></div>
        <div className={styles.row}><span>Network</span><strong>{STELLAR_TESTNET_USDC.network}</strong></div>
        {memoValue ? <div className={styles.row}><span>Memo · {memoType === "id" ? "Numeric ID" : "Text"}</span><strong>{memoValue}</strong></div> : null}
        <div className={styles.row}><span>Amount</span><strong>{prepared.amountUsdc} USDC</strong></div>
        <div className={styles.row}><span>Salapi withdrawal fee</span><strong>{prepared.feeUsdc} USDC</strong></div>
        <div className={styles.row}><span>Fee destination</span><strong className={styles.feeAddress}>{prepared.feeDestination}</strong></div>
        <div className={styles.row}><span>You&apos;ll receive</span><strong>{prepared.receiveUsdc} USDC</strong></div>
        <p className={styles.sheetNote}>The Salapi withdrawal fee is sent to the fee destination above. Stellar transaction costs are separate. This sends a real USDC Testnet payment; confirmed transfers can’t be reversed.</p>
        <Btn loading={busy === "confirm"} onClick={confirm}>Confirm withdrawal</Btn>
        <Btn kind="ghost" disabled={busy !== null} onClick={cancel}>Cancel</Btn>
      </section>
    </div> : null}
  </div>;
}
