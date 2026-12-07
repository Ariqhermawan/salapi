"use client";
import { useEffect } from "react";
import { useT } from "@/components/I18nProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { useOwnedAccountRead } from "@/lib/ui/useOwnedAccountRead";
import type { AvailableBalance } from "@/lib/available-balance";
import { formatStroops } from "@/lib/format-stroops";
import { formatXlmDisplay } from "@/lib/format-stroops-display";
import { formatMarketValue, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import { isLocalPreview } from "@/lib/local-preview";
import { formatUsdcAvailable } from "@/lib/usdc-money";
import { usdcSpendingFromResponse, type UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import styles from "./AvailableWalletBalance.module.css";
const COPY = {
  en: { title: "Available balance", available: "Available", estimated: "Estimated amount", loading: "Checking your wallet…", unavailable: "Balance unavailable", retry: "Refresh balance", note: "Testnet XLM, after reserve and liabilities. Leave room for network fees.", compactNote: "After reserve and liabilities. Network fees extra.", reserve: "Network reserve", details: "Balance details", over: "This amount exceeds your available XLM.", demo: "Local demo, no live wallet balance.", usdcNote: "Testnet USDC you can send. The Stellar network fee is paid from your XLM.", feeTitle: "Network fee balance", feeNote: "Stellar network fees are paid from this XLM." },
  id: { title: "Saldo tersedia", available: "Tersedia", estimated: "Perkiraan nominal", loading: "Memeriksa wallet kamu…", unavailable: "Saldo belum tersedia", retry: "Muat ulang saldo", note: "XLM Testnet, setelah cadangan dan kewajiban. Sisakan saldo untuk biaya jaringan.", compactNote: "Setelah cadangan dan kewajiban. Biaya jaringan terpisah.", reserve: "Cadangan jaringan", details: "Detail saldo", over: "Nominal ini melebihi XLM yang tersedia.", demo: "Simulasi lokal, bukan saldo wallet live.", usdcNote: "Testnet USDC yang bisa kamu kirim. Biaya jaringan Stellar dibayar dari XLM kamu.", feeTitle: "Saldo biaya jaringan", feeNote: "Biaya jaringan Stellar dibayar dari XLM ini." },
  tl: { title: "Available na balanse", available: "Available", estimated: "Tinatayang halaga", loading: "Sinusuri ang wallet mo…", unavailable: "Hindi available ang balanse", retry: "I-refresh ang balanse", note: "Testnet XLM, matapos ang reserve at liabilities. Magtira para sa network fees.", compactNote: "Matapos ang reserve at liabilities. Hiwalay ang network fees.", reserve: "Network reserve", details: "Mga detalye ng balanse", over: "Higit ang halaga sa available mong XLM.", demo: "Lokal na demo, hindi live wallet balance.", usdcNote: "Testnet USDC na maipapadala mo. Sa XLM mo kinukuha ang Stellar network fee.", feeTitle: "Pambayad sa network fee", feeNote: "Sa XLM na ito kinukuha ang Stellar network fees." },
  vi: { title: "Số dư khả dụng", available: "Khả dụng", estimated: "Số tiền ước tính", loading: "Đang kiểm tra ví…", unavailable: "Chưa có số dư", retry: "Tải lại số dư", note: "XLM Testnet sau dự trữ và nghĩa vụ. Giữ lại tiền cho phí mạng.", compactNote: "Sau dự trữ và nghĩa vụ. Phí mạng tính riêng.", reserve: "Dự trữ mạng", details: "Chi tiết số dư", over: "Số tiền vượt quá XLM khả dụng.", demo: "Mô phỏng cục bộ, không phải số dư ví thật.", usdcNote: "Testnet USDC bạn có thể gửi. Phí mạng Stellar trả từ XLM của bạn.", feeTitle: "Số dư phí mạng", feeNote: "Phí mạng Stellar được trả từ số XLM này." },
};
type Response = { ok: true; ownerId: string; balance: AvailableBalance };
function valid(value: unknown): value is Response {
  if (!value || typeof value !== "object") return false;
  const v = value as Response;
  return v.ok === true && typeof v.ownerId === "string" && !!v.balance && [v.balance.availableStroops, v.balance.nativeStroops, v.balance.reserveStroops, v.balance.liabilitiesStroops].every(x => typeof x === "string" && /^\d{1,20}$/.test(x));
}
export default function AvailableWalletBalance({ headless = false, amountStroops, compact = false, detailsOpen = false, marketPrices, sendForm = false, showUsdEstimate = false, review = false, showAmountEstimate = true, hideRefresh = false, onBalance, asset = "XLM", onUsdc }: { headless?: boolean; amountStroops?: bigint | null; compact?: boolean; detailsOpen?: boolean; marketPrices?: MarketPriceResult; sendForm?: boolean; showUsdEstimate?: boolean; review?: boolean; showAmountEstimate?: boolean; hideRefresh?: boolean; onBalance?: (balance: AvailableBalance | null) => void;
  /** "USDC" (USDC Send): the same read's Circle USDC line is reported to `onUsdc` and shown as exact dollars. The XLM
   *  callers leave it out and keep the default, unchanged. */
  asset?: "XLM" | "USDC"; onUsdc?: (usdc: UsdcSpendingBalance | null) => void }) {
  const { locale } = useT(), c = COPY[locale];
  const dollarsOnly = useXlmDollarsOnly();
  const state = useOwnedAccountRead("/api/account/spending", valid);
  useEffect(() => { onBalance?.(state.value?.balance ?? null); }, [onBalance, state.value?.balance]);
  // A missing or malformed USDC line is reported as null ("could not be confirmed"), never as "no trustline".
  useEffect(() => { if (asset === "USDC") onUsdc?.(usdcSpendingFromResponse(state.value)); }, [asset, onUsdc, state.value]);
  // `headless` only reads the owned balance for a screen that draws it in its own place (Send's amount card).
  if (headless) return null;
  if (isLocalPreview) return <p className={styles.demo}>{c.demo}</p>;
  if (asset === "USDC") {
    // USDC available is exact dollars ("$" is one USDC), floored to the cent; the network fee stays XLM.
    if (state.status === "guest") return null;
    const usdc = usdcSpendingFromResponse(state.value);
    return <aside className={styles.balance} data-testid="available-wallet-balance" data-balance-asset="USDC" aria-label={c.title}>
      <div className={review ? styles.reviewBalance : undefined} data-balance-mode={review ? "review" : "default"}>
        <span>{c.title}</span>
        {usdc ? <strong>{formatUsdcAvailable(usdc.availableUnits)}</strong>
          : <span role="status">{state.status === "loading" ? c.loading : c.unavailable}</span>}
        {!hideRefresh ? <button type="button" onClick={state.refresh} disabled={state.status === "loading"} aria-label={c.retry}>↻</button> : null}</div>
      {usdc ? <p>{c.usdcNote}</p> : null}
    </aside>;
  }
  const balance = state.value?.balance;
  // Owner decision (7 Dec 2026): for a viewer whose money is USDC the wallet's XLM is only what pays network fees, so the
  // plain balance card says exactly that ("Network fee balance"), the one place XLM is still shown. A form or review that
  // checks an XLM amount against it keeps its exact figures; a viewer on XLM reads as before.
  if (dollarsOnly && amountStroops == null && !sendForm && !review) {
    if (state.status === "guest") return null;
    return <aside className={styles.balance} data-testid="available-wallet-balance" data-balance-asset="XLM-fee" aria-label={c.feeTitle}>
      <div data-balance-mode="default">
        <span>{c.feeTitle}</span>
        {balance ? <strong>{formatStroops(balance.availableStroops)} <small>XLM</small></strong>
          : <span role="status">{state.status === "loading" ? c.loading : c.unavailable}</span>}
        {!hideRefresh ? <button type="button" onClick={state.refresh} disabled={state.status === "loading"} aria-label={c.retry}>↻</button> : null}</div>
      {balance ? <p>{c.feeNote}</p> : null}
    </aside>;
  }
  const checkedPrices = marketPrices ? validateMarketPrices(marketPrices) : null;
  const usdEstimate = showUsdEstimate && balance && checkedPrices?.status === "fresh"
    ? formatMarketValue(balance.availableStroops, checkedPrices, "en") : null;
  const amountEstimate = sendForm && showAmountEstimate && checkedPrices?.status === "fresh" && amountStroops != null && amountStroops > 0n
    ? `${formatXlmDisplay(amountStroops, 2)} XLM` : null;
  if (state.status === "guest") return null;
  const usdBalanceLabel = usdEstimate ? `${c.available} ${usdEstimate}` : c.title;
  return <aside className={styles.balance} data-testid="available-wallet-balance" aria-label={c.title}>
    <div className={sendForm ? styles.sendFormBalance : review ? styles.reviewBalance : undefined} data-balance-mode={sendForm ? "send" : review ? "review" : "default"}>
      <span>{usdBalanceLabel}</span>
      {sendForm && usdEstimate && amountEstimate ? <strong aria-label={`${c.estimated}: ${amountEstimate}`}>≈ {amountEstimate}</strong>
        : (sendForm || review) && usdEstimate ? null
          : balance ? <strong>{formatStroops(balance.availableStroops)} <small>XLM</small></strong>
            : <span role="status">{state.status === "loading" ? c.loading : c.unavailable}</span>}
      {!hideRefresh ? <button type="button" onClick={state.refresh} disabled={state.status === "loading"} aria-label={c.retry}>↻</button> : null}</div>
    {balance ? <>{sendForm || !compact ? <p>{c.note}</p> : <p>{c.compactNote}</p>}{amountStroops != null && amountStroops > BigInt(balance.availableStroops) ? <p className={styles.error} role="alert">{c.over}</p> : null}
      {!compact && <details open={detailsOpen}><summary>{c.reserve}: {formatStroops(balance.reserveStroops)} XLM</summary><span>{sendForm ? `${c.available}: ${formatStroops(balance.availableStroops)} XLM · ${formatStroops(balance.nativeStroops)} XLM total · ${formatStroops(balance.liabilitiesStroops)} XLM liabilities` : `${c.note} ${c.reserve}: ${formatStroops(balance.reserveStroops)} XLM · ${formatStroops(balance.availableStroops)} XLM available · ${formatStroops(balance.nativeStroops)} XLM total · ${formatStroops(balance.liabilitiesStroops)} XLM liabilities`}</span></details>}</> : null}
  </aside>;
}
