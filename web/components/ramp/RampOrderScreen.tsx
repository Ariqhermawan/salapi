"use client";

// One order of Add money or Withdraw, from the moment it is approved until the money arrived (mockup option A). The stage
// comes only from the order (lib/ramp.ts), never from a timer; the page can be closed, reloaded and opened again.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cancelRampOrder, confirmRampWithdraw } from "@/app/ramp-actions";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { sparkAt } from "@/components/ui/react-bits/spark";
import { CopyRow, CtaBar, EmptyState, ListRow, Rows, WalletButton, WalletHeader, walletStyles as kit } from "@/components/wallet/WalletKit";
import { useWebSides } from "@/components/web/WebMoneyPanel";
import WebRampPanel from "@/components/web/WebRampPanel";
import { rampCopy, rampMethodName } from "@/lib/i18n/ramp";
import type { RampKind, RampOrder, RampProblem, RampResult, RampStage } from "@/lib/ramp";
import { DELETE_ACCOUNT_EMAIL } from "@/lib/i18n/account-delete";
import { isRampOpen, rampEstimate, rampExact, rampFigure, rampLocal, rampOrderPath, rampReturned, rampView } from "@/lib/ramp-view";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { useOnePageFit } from "@/lib/ui/useOnePageFit";
import { useRampOrder } from "@/lib/ui/useRampOrder";
import { formatUsdcLocal } from "@/lib/usdc-money";
import { BlurText, Call, MethodIcon, Pair, Problem, ShinyText, Track, type Side } from "./RampParts";
import { StellarMark } from "./RampStart";
import { useRampNav } from "./useRampNav";
import css from "./Ramp.module.css";

export default function RampOrderScreen({ kind, id, next }: { kind: RampKind; id: string; next?: string }) {
  const c = rampCopy(useT().locale), router = useRouter(), nav = useRampNav(kind, next), look = useRampOrder(id), { web, root } = useWebSides();
  const { order, status } = look, body = useRef<HTMLDivElement>(null);
  useOnePageFit(body, !!order && !web, order?.stage);
  return <div {...root} data-ramp-order={order?.stage ?? status} data-one-page="">
    {order ? null : <WebRampPanel kind={kind} />}
    <WalletHeader title={c(kind === "deposit" ? "Add money" : "Withdraw")} backLabel={c("Back")} onBack={nav.leave} />
    {order ? <div ref={body}><Order order={order} typed={look.typed} at={look.at} slow={look.slow} next={nav.next} take={look.take} retry={look.retry} nav={nav} /></div>
      : status === "loading" ? <p className={css.note} role="status">{c("Loading your order…")}</p>
        : status === "guest" ? <EmptyState art="missing" title={c("Sign in")} line={c("You are signed out. Sign in and come back here.")}>
          <WalletButton full={false} onClick={() => router.push(`/signin?${new URLSearchParams({ next: rampOrderPath({ kind, id }, nav.next) })}`)}>{c("Sign in")}</WalletButton></EmptyState>
          : status === "missing" ? <EmptyState art="missing" title={c("We could not find this order")} line={c("It may belong to another account.")}>
            <WalletButton full={false} onClick={nav.toList}>{c("Start again")}</WalletButton></EmptyState>
            : <EmptyState art="missing" title={c("We could not load this order")} line={c("Your order is safe. Check your connection and try again.")}>
              <WalletButton full={false} onClick={look.retry}>{c("Try again")}</WalletButton></EmptyState>}
  </div>;
}

function Order({ order, typed, at, slow, next, take, retry, nav }: { order: RampOrder; typed?: string; at: number; slow: boolean; next?: string; take: (order: RampOrder) => void; retry: () => void; nav: ReturnType<typeof useRampNav> }) {
  const { locale } = useT(), c = rampCopy(locale), { prices, loading } = useMarketPrices();
  const { kind, currency, stage } = order, deposit = kind === "deposit", view = rampView(order), local = rampLocal(currency), back = rampReturned(order);
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const [failed, setFailed] = useState<{ problem: RampProblem; at: number; stage: RampStage } | null>(null);
  // It is about the stage it was said at. After a lost answer nothing can be approved until the order was asked about once more.
  const problem = failed && failed.stage === stage && (failed.problem !== "unknown" || failed.at === at) ? failed.problem : null;

  // The screen changes by itself, so its new title takes the focus and a screen reader says it.
  const head = useRef<HTMLHeadingElement>(null), card = useRef<HTMLElement>(null), was = useRef(view.look);
  useEffect(() => { head.current?.focus({ preventScroll: true }); }, [view.title]);
  // A message that goes by itself had it.
  useEffect(() => { if (!problem && document.activeElement === document.body) head.current?.focus({ preventScroll: true }); }, [problem]);
  useEffect(() => {
    const before = was.current;
    was.current = view.look;
    if (view.look !== "done" || before === "done") return;
    const timer = window.setTimeout(() => sparkAt(card.current?.querySelector(`.${css.seam} > span`) ?? null, { color: "#1fc16b", count: 12, offset: 24, radius: 20, size: 12, width: 2.5, duration: 640 }), 420);
    return () => window.clearTimeout(timer);
  }, [view.look]);

  const run = async (what: "approve" | "cancel", ask: () => Promise<RampResult>) => {
    if (busy) return;
    setBusy(what); setFailed(null);
    const result = await ask().finally(invalidateMoneyReads).catch((): RampResult => ({ ok: false, problem: "unknown" }));
    setBusy(null);
    const unknown = !result.ok && result.problem === "unknown", now = !unknown && result.order || order;
    if (unknown) retry();
    else if (result.order) take(now);
    // An order that ended says so itself.
    if (!result.ok && isRampOpen(now.stage)) setFailed({ problem: result.problem, at, stage: now.stage });
  };

  const get = order.getUnits ?? rampEstimate(BigInt(order.payUnits) / 100_000n).getUnits.toString();
  const wire = { net: "Stellar Testnet", mark: <StellarMark />, unit: "USDC" }, way = { net: rampMethodName(locale, kind, order.method), mark: <MethodIcon method={order.method} /> };
  const figure = (units: string) => {
    const shown = rampFigure(units, currency, prices);
    return shown ? { value: shown, unit: currency } : loading ? { value: "…", unit: currency } : { value: rampExact(units), unit: "USD" };
  };
  const usdc = (units: string, sure: boolean) => ({ value: `${sure ? "" : "≈ "}${rampExact(units)}`, ...wire });
  const from: Side = deposit ? { label: c("You pay"), ...typed ? { value: typed, unit: currency } : figure(order.payUnits), ...way } : { label: c("You withdraw"), ...usdc(order.payUnits, true) };
  const to: Side = deposit ? { label: c("You get"), ...usdc(get, order.getUnits !== null) } : { label: c("You get"), ...figure(get), ...way };
  const oneUsdc = local ? formatUsdcLocal(10_000_000n, prices, local) : "= $1";
  const id = order.partnerOrderId ?? order.id, short = (text: string) => text.length > 16 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text;
  const home = <WalletButton kind="secondary" onClick={nav.home}>{c(next ? "Back" : "Back to Home")}</WalletButton>;
  const minutes = order.payBy ? Math.max(1, Math.ceil((Date.parse(order.payBy) - at) / 60_000)) : 0;

  return <>
    <div className={css.head}><h2 ref={head} tabIndex={-1}><BlurText key={view.title} text={c(view.title)} /></h2>
      <p>{stage === "review" && minutes ? c("Approve it within {minutes} minutes, or it ends by itself.", { minutes }) : c(view.line, back ? { back: rampExact(back.units), sent: rampExact(order.payUnits) } : undefined)}</p></div>
    {busy === "approve" ? <span hidden data-money-sending="" /> : null}
    <WebRampPanel kind={kind} look={view.look}><section ref={card} className={css.card} aria-label={c("Order")}><Track steps={view.steps} at={view.at} look={view.look} /><Pair from={from} to={to} rate={oneUsdc && `1 USDC ${oneUsdc}`} look={view.look} /></section></WebRampPanel>
    <div aria-live="polite">
      {view.call ? <Call state={view.look === "wait" ? "wait" : "fail"} title={view.look === "wait" ? <ShinyText>{c(view.call.title)}</ShinyText> : c(view.call.title)}>
        <p>{c(slow && view.look === "wait" ? "The connection is slow. We keep checking." : view.call.body)}</p></Call> : null}
    </div>
    {problem ? <Problem problem={problem} say={problem === "open_order" ? "You already approved this order, so it cannot be cancelled." : undefined} path={rampOrderPath(order, next)} next={next} onUsdc={() => nav.choose("USDC")} /> : null}
    <div className={css.more} data-short={back && !back.whole ? "part" : view.call || back ? "" : undefined}><Rows label={c("Details")}>
      <CopyRow label={c("Order number")} shown={short(id)} text={id} copyLabel={c("Copy the order number")} copiedLabel={c("Copied")} failedLabel={c("Couldn’t copy")} />
      {order.transactionHash ? <ListRow label={c("Proof on Stellar")} value={<a className={css.act} href={`https://stellar.expert/explorer/testnet/tx/${order.transactionHash}`} target="_blank" rel="noopener noreferrer">{c("Open")}</a>} /> : null}
      {back ? <ListRow label={c("Sent back to you")} value={<a className={css.act} href={`https://stellar.expert/explorer/testnet/tx/${back.transactionHash}`} target="_blank" rel="noopener noreferrer">{`${rampExact(back.units)} USDC`}</a>} /> : null}
      {local ? <ListRow label={c("In US dollars")} value={`$${rampExact(deposit ? order.payUnits : get)}`} /> : null}
      {order.feeUnits ? <ListRow label={c("Partner fee")} value={`$${rampExact(order.feeUnits)}`} /> : null}
    </Rows></div>
    <p className={css.note}>{stage === "review" ? `${c("{amount} USDC leaves your balance and cannot be taken back.", { amount: rampExact(order.payUnits) })} ` : ""}{c("Testnet simulation: no real bank or e-wallet takes part.")}</p>
    {/* The approval can come where another button was: from the form after a lost answer, or while this page is open. */}
    <CtaBar approves={stage === "review" ? `${order.id} ${order.getUnits}` : undefined}>
      {stage === "review" ? <>
        <WalletButton kind="secondary" busy={busy === "cancel"} disabled={busy === "approve" || problem === "unknown"} onClick={() => void run("cancel", () => cancelRampOrder(order.id))}>{c("Cancel withdrawal")}</WalletButton>
        <WalletButton busy={busy === "approve"} disabled={busy === "cancel" || problem === "unknown" || !order.getUnits}
          onClick={() => void run("approve", () => confirmRampWithdraw({ orderId: order.id, payUnits: order.payUnits, getUnits: order.getUnits! }))}>{c("Approve and send")}</WalletButton>
      </> : view.look === "wait" ? home
        // The USDC left, nobody was paid and not all of it is back: that is not a thing to do again.
        : view.look === "fail" && !deposit && order.transactionHash && !back?.whole ? <>{home}
          <a className={`${kit.btn} ${kit.btnFull} ${kit.btnPrimary} ${css.mail}`} href={`mailto:${DELETE_ACCOUNT_EMAIL}?subject=${encodeURIComponent(`${c("Order number")}: ${id}`)}`}>{c("Contact support")}</a></>
          : view.look === "fail" && !back ? <WalletButton onClick={() => nav.choose(currency)}>{c("Start again")}</WalletButton>
            : <WalletButton onClick={nav.home}>{c(next ? "Continue" : "See balance")}</WalletButton>}
    </CtaBar>
  </>;
}
