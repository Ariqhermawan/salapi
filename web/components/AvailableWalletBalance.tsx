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
import MoneyFlow from "@/components/ui/MoneyFlow";
import styles from "./AvailableWalletBalance.module.css";
const COPY = {
  en: { title: "Available balance", available: "Available", estimated: "Estimated amount", loading: "Checking your wallet…", unavailable: "Balance unavailable", retry: "Refresh balance", note: "Testnet XLM, after reserve and liabilities. Leave room for network fees.", compactNote: "After reserve and liabilities. Network fees extra.", reserve: "Network reserve", details: "Balance details", over: "This amount exceeds your available XLM.", demo: "Local demo, no live wallet balance.", usdcNote: "Testnet USDC you can send." },
  id: { title: "Saldo tersedia", available: "Tersedia", estimated: "Perkiraan nominal", loading: "Lagi cek wallet kamu…", unavailable: "Saldo belum tersedia", retry: "Muat ulang saldo", note: "XLM Testnet, setelah dikurangi cadangan dan kewajiban. Sisakan sedikit untuk biaya jaringan.", compactNote: "Setelah cadangan dan kewajiban. Biaya jaringan terpisah.", reserve: "Cadangan jaringan", details: "Detail saldo", over: "Nominal ini melebihi XLM yang tersedia.", demo: "Simulasi lokal, bukan saldo wallet live.", usdcNote: "USDC Testnet yang bisa kamu kirim." },
  tl: { title: "Available na balance", available: "Available", estimated: "Tinatayang value", loading: "Chine-check ang wallet mo…", unavailable: "Hindi available ang balance", retry: "I-refresh ang balance", note: "Testnet XLM, bawas na ang reserve at liabilities. Magtira para sa network fees.", compactNote: "Bawas na ang reserve at liabilities. Hiwalay ang network fees.", reserve: "Network reserve", details: "Balance details", over: "Lampas sa available mong XLM ang amount.", demo: "Local demo, hindi live wallet balance.", usdcNote: "Testnet USDC na maipapadala mo." },
  vi: { title: "Số dư khả dụng", available: "Khả dụng", estimated: "Số tiền ước tính", loading: "Đang kiểm tra ví…", unavailable: "Chưa tải được số dư", retry: "Tải lại số dư", note: "XLM Testnet, đã trừ dự trữ và các khoản đang giữ. Nhớ chừa lại một ít cho phí mạng.", compactNote: "Đã trừ dự trữ và các khoản đang giữ. Phí mạng tính riêng.", reserve: "Dự trữ mạng", details: "Chi tiết số dư", over: "Số tiền vượt quá số XLM khả dụng.", demo: "Bản demo cục bộ, không phải số dư ví thật.", usdcNote: "USDC Testnet bạn có thể gửi." },
};
type Response = { ok: true; ownerId: string; balance: AvailableBalance };
function valid(value: unknown): value is Response {
  if (!value || typeof value !== "object") return false;
  const v = value as Response;
  return v.ok === true && typeof v.ownerId === "string" && !!v.balance && [v.balance.availableStroops, v.balance.nativeStroops, v.balance.reserveStroops, v.balance.liabilitiesStroops].every(x => typeof x === "string" && /^\d{1,20}$/.test(x));
}
export default function AvailableWalletBalance({ headless = false, amountStroops, compact = false, detailsOpen = false, marketPrices, sendForm = false, showUsdEstimate = false, review = false, showAmountEstimate = true, hideRefresh = false, onBalance, asset = "XLM", onUsdc, onChecking, initial = null }: { headless?: boolean; amountStroops?: bigint | null; compact?: boolean; detailsOpen?: boolean; marketPrices?: MarketPriceResult; sendForm?: boolean; showUsdEstimate?: boolean; review?: boolean; showAmountEstimate?: boolean; hideRefresh?: boolean; onBalance?: (balance: AvailableBalance | null) => void;
  /** "USDC" (USDC Send): the same read's Circle USDC line is reported to `onUsdc` and shown as exact dollars. The XLM
   *  callers leave it out and keep the default, unchanged. */
  asset?: "XLM" | "USDC"; onUsdc?: (usdc: UsdcSpendingBalance | null) => void;
  /** A screen that passes it hears when the balance is being read again after a money write (useOwnedAccountRead
   *  `checking`), and meanwhile `onBalance`/`onUsdc` report the figure from before it, to show dimmed with its actions
   *  off. One that does not gets nothing until the balance is confirmed, as before. */
  onChecking?: (checking: boolean) => void;
  /** The same read a page started on the server while it rendered (app/send/(form)/page.tsx), used for the first read only. */
  initial?: Promise<unknown> | null }) {
  const { locale } = useT(), c = COPY[locale];
  const dollarsOnly = useXlmDollarsOnly();
  const state = useOwnedAccountRead("/api/account/spending", valid, initial);
  const checking = !state.value && !!state.checking;
  const reported = state.value ?? (onChecking ? state.checking : null);
  useEffect(() => { onChecking?.(checking); }, [onChecking, checking]);
  // Gone (Review closed the form): the screen must not wait on a check that will never end.
  useEffect(() => () => onChecking?.(false), [onChecking]);
  useEffect(() => { onBalance?.(reported?.balance ?? null); }, [onBalance, reported?.balance]);
  // A missing or malformed USDC line is reported as null ("could not be confirmed"), never as "no trustline".
  useEffect(() => { if (asset === "USDC") onUsdc?.(usdcSpendingFromResponse(reported)); }, [asset, onUsdc, reported]);
  // `headless` only reads the owned balance for a screen that draws it in its own place (Send's amount card).
  if (headless) return null;
  if (isLocalPreview) return <p className={styles.demo}>{c.demo}</p>;
  if (asset === "USDC") {
    // USDC available is exact dollars ("$" is one USDC), floored to the cent. No XLM is named (owner decision, 7 Dec 2026).
    if (state.status === "guest") return null;
    const usdc = usdcSpendingFromResponse(state.value ?? state.checking);
    return <aside className={styles.balance} data-testid="available-wallet-balance" data-balance-asset="USDC" aria-label={c.title}>
      <div className={review ? styles.reviewBalance : undefined} data-balance-mode={review ? "review" : "default"}>
        <span>{c.title}</span>
        {usdc ? <strong><MoneyFlow value={formatUsdcAvailable(usdc.availableUnits)} checking={checking} /></strong>
          : <span role="status">{state.status === "loading" ? c.loading : c.unavailable}</span>}
        {!hideRefresh ? <button type="button" onClick={state.refresh} disabled={state.status === "loading"} aria-label={c.retry}>↻</button> : null}</div>
      {usdc ? <p>{c.usdcNote}</p> : null}
    </aside>;
  }
  const balance = (state.value ?? state.checking)?.balance;
  // Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM at all. The wallet's XLM only pays network
  // fees, which Salapi is to cover, so the plain balance card is not drawn for them. A form or review that checks an XLM
  // amount against it keeps its exact figures; a viewer on XLM reads as before.
  if (dollarsOnly && amountStroops == null && !sendForm && !review) return null;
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
          : balance ? <strong><MoneyFlow value={formatStroops(balance.availableStroops)} checking={checking} /> <small>XLM</small></strong>
            : <span role="status">{state.status === "loading" ? c.loading : c.unavailable}</span>}
      {!hideRefresh ? <button type="button" onClick={state.refresh} disabled={state.status === "loading"} aria-label={c.retry}>↻</button> : null}</div>
    {balance ? <>{sendForm || !compact ? <p>{c.note}</p> : <p>{c.compactNote}</p>}{amountStroops != null && amountStroops > BigInt(balance.availableStroops) ? <p className={styles.error} role="alert">{c.over}</p> : null}
      {!compact && <details open={detailsOpen}><summary>{c.reserve}: {formatStroops(balance.reserveStroops)} XLM</summary><span>{sendForm ? `${c.available}: ${formatStroops(balance.availableStroops)} XLM · ${formatStroops(balance.nativeStroops)} XLM total · ${formatStroops(balance.liabilitiesStroops)} XLM liabilities` : `${c.note} ${c.reserve}: ${formatStroops(balance.reserveStroops)} XLM · ${formatStroops(balance.availableStroops)} XLM available · ${formatStroops(balance.nativeStroops)} XLM total · ${formatStroops(balance.liabilitiesStroops)} XLM liabilities`}</span></details>}</> : null}
  </aside>;
}
