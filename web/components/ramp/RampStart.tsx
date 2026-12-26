"use client";

// Add money and Withdraw with local money (mockup option A, 24 Dec 2026): the currencies, then the amount and the way, then
// a review sheet. A withdrawal's sheet shows the partner's exact figures, and approving sends exactly those.
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmRampWithdraw, cancelRampOrder, prepareRampWithdraw, startRampDeposit } from "@/app/ramp-actions";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import MoneyFlow, { MONEY_SLOT, MoneyLine } from "@/components/ui/MoneyFlow";
import AmountCard, { Equivalent, isAmountDraft } from "@/components/wallet/AmountCard";
import TypeInRow from "@/components/wallet/TypeInRow";
import { CtaBar, Doodle, EmptyState, WalletButton, WalletHeader, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import FindUnresolvedWithdrawal from "@/components/screens/FindUnresolvedWithdrawal";
import { useWebSides } from "@/components/web/WebMoneyPanel";
import WebRampPanel, { useWebRampNav } from "@/components/web/WebRampPanel";
import { rampCopy, rampMethodName, RAMP_PROBLEM_TEXT } from "@/lib/i18n/ramp";
import { RAMP_MAX_CENTS, RAMP_METHODS, RAMP_MIN_CENTS, type RampCurrency, type RampKind, type RampOrder, type RampProblem, type RampResult } from "@/lib/ramp";
import { isRampOpen, RAMP_MOST_UNITS, RAMP_PRESETS, rampEstimate, rampExact, rampFigure, rampLocal, rampOrderPath, rampPresetFor, rampPresets, rampTyped } from "@/lib/ramp-view";
import { usdcSendDraft } from "@/lib/send-asset";
import { useAddMoney } from "@/lib/ui/come-back";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";
import { useLocalAmount } from "@/lib/ui/useLocalAmount";
import { useOnePageFit } from "@/lib/ui/useOnePageFit";
import { handRampOrder, whatBecameOf } from "@/lib/ui/useRampOrder";
import { spendingUsdc, useSpendingBalance } from "@/lib/ui/useSpendingBalance";
import { formatUsdcAvailable, formatUsdcLocal, usdCentsToText, usdTextToUsdcUnits } from "@/lib/usdc-money";
import type { AvailableBalance } from "@/lib/available-balance";
import type { UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import { MethodIcon, OpenOrder, Pair, Problem, RampCurrencies, useOpenOrder, Ways, type Side } from "./RampParts";
import css from "./Ramp.module.css";

const CENT = 100_000n, MIN = RAMP_MIN_CENTS * CENT, MAX = RAMP_MAX_CENTS * CENT;
type Props = {
  kind: RampKind; currency: RampCurrency | null; next?: string;
  /** Add money: the dollars the screen that sent the person here is short of, "3.50". */ need?: string;
  /** Withdraw: the balance read the page started, and a dev/CI harness balance (null in production). */
  initialSpending?: Promise<unknown> | null; harness?: { xlm: AvailableBalance; usdc: UsdcSpendingBalance } | null;
};

export default function RampStart({ kind, currency: picked, next, need, initialSpending = null, harness = null }: Props) {
  const { locale } = useT(), c = rampCopy(locale), { web, root } = useWebSides(), nav = useWebRampNav(kind, next, picked, need), { currency } = nav, addMoney = useAddMoney();
  const withdraw = kind === "withdraw";
  const spending = useSpendingBalance(withdraw ? "/api/account/spending" : null, harness?.xlm ?? null, initialSpending);
  const line = harness?.usdc ?? spendingUsdc(spending.value ?? spending.checking);
  const available = line ? BigInt(line.availableUnits) : null;
  const balance: Balance = { available, checking: spending.status === "loading", retry: spending.refresh };
  const short = withdraw && line?.trustline === true && !balance.checking && available !== null && available < MIN;
  const list = currency === null, body = useRef<HTMLDivElement>(null);
  /** A USDC withdrawal without a known result, over whatever this screen shows. */
  const unknown = withdraw ? <FindUnresolvedWithdrawal /> : null;
  /** The order of which nobody knows yet whether it was made or paid. Until that is known no other one starts. */
  const [lost, setLost] = useState<string | null>(null);
  const standing = useOpenOrder(kind, currency), going = standing && isRampOpen(standing.stage) ? standing : null;
  useOnePageFit(body, !short && !web, currency ?? "");

  return <div {...root} data-topup-screen={withdraw ? undefined : "true"} data-withdraw-screen={withdraw ? "true" : undefined}
    data-one-page="">
    {short || list ? <WebRampPanel kind={kind} step={list ? 1 : undefined} /> : null}
    <WalletHeader title={c(withdraw ? "Withdraw" : "Add money")} backLabel={c("Back")} onBack={nav.back} />
    {short ? <>
      {unknown}<OpenOrder order={standing} next={nav.next} />
      <EmptyState art="wallet" title={c("Nothing to withdraw")} line={c("Withdrawals start at $1. Your balance is {amount}.", { amount: formatUsdcAvailable(available) })}>
        <WalletButton full={false} onClick={addMoney}>{c("Add money")}</WalletButton>
      </EmptyState>
    </> : list ? <div ref={body} className={`${kit.shortBody} ${css.list}`}>
      {unknown}<OpenOrder order={standing} next={nav.next} />
      <RampCurrencies kind={kind} value={null} onChange={nav.choose} onList={nav.toList} />
      {web ? null : <><p className={`${css.note} ${css.listNote}`}>{c(HONEST[kind])}</p><Doodle /></>}
    </div> : <>
      <RampCurrencies kind={kind} value={currency} onChange={nav.choose} onList={nav.toList} />
      <div ref={body} className={css.step}>
        {/* A computer starts here, without the list where a phone shows a withdrawal that lost its USDC. */}
        {unknown}{web && !going ? <OpenOrder order={standing} next={nav.next} /> : null}
        <Amount key={currency} kind={kind} currency={currency} next={nav.next} need={need} standing={going} path={nav.at(currency)} balance={balance} web={web} lost={lost} onLost={setLost} onUsdc={() => nav.choose("USDC")} />
      </div>
    </>}
  </div>;
}

/** What the currencies and the review sheet say about themselves; the other screens say it in one line. */
const HONEST = { deposit: "Testnet simulation. No bank or e-wallet is charged. Only the Testnet USDC really moves.",
  withdraw: "Testnet simulation. No bank or e-wallet is paid. Only the Testnet USDC really moves." } as const;
/** While a lost answer is looked up, which can take a while. */
const SLOW = "The connection is slow. We keep checking.";

type Balance = { available: bigint | null; checking: boolean; retry: () => void };

/** A message in the sheet takes the focus from the button that asked. */
const takeFocus = (node: HTMLElement | null) => node?.focus();

function Amount({ kind, currency, next, need, standing, path, balance, web, lost, onLost, onUsdc }: { kind: RampKind; currency: RampCurrency; next?: string; need?: string; standing: RampOrder | null; path: string; balance: Balance; web: boolean; lost: string | null; onLost: (id: string | null) => void; onUsdc: () => void }) {
  const router = useRouter(), { locale } = useT(), c = rampCopy(locale), { prices, loading } = useMarketPrices();
  const withdraw = kind === "withdraw", local = rampLocal(currency), quick = RAMP_PRESETS[currency];
  // Add money is typed in the money the person pays with; a withdrawal in dollars, like the balance it comes from.
  const typed = useLocalAmount(!withdraw && !!local, withdraw ? undefined : local ? { typed: `${local}-${quick[1].text}` } : { amount: quick[1].text }, local ?? undefined);
  // Short of an amount elsewhere: it starts on the first quick amount that brings it, once a rate can tell which.
  const needed = usdTextToUsdcUnits(need), [fitting, setFitting] = useState(needed !== null);
  const fit = needed !== null ? rampPresetFor(currency, needed, prices) : null;
  if (fitting && fit) { setFitting(false); typed.edit(fit.text); }
  /** The amount is the person's from their first digit or quick amount on, also where it equals the suggested one. */
  const [own, setOwn] = useState(false);
  const [method, setMethod] = useState(RAMP_METHODS[kind][currency][0]);
  const [review, setReview] = useState(false);
  const [prepared, setPrepared] = useState<RampOrder | null>(null);
  const [busy, setBusy] = useState(false), [looking, setLooking] = useState(false);
  /** `n`: said again after another try, so it is read out again. */
  const [problem, setProblem] = useState<{ problem: RampProblem; order?: RampOrder; n: number } | null>(lost ? { problem: "unknown", n: 0 } : null);
  // The open order's own card stands above already: it says so and takes the focus, in place of a second note.
  const stands = problem?.problem === "open_order" && standing !== null && !review;
  const box = useRef<HTMLDivElement>(null), here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  /** The number of the order asked for (lib/ramp.ts): the same question keeps it until an answer arrived. */
  const request = useRef<{ id: string; of: string } | null>(null);

  const units = usdcSendDraft(typed.usd)?.units ?? 0n, cents = units / CENT;
  const { available, checking } = balance;
  const dollars = (value: bigint) => formatUsdcAvailable(value);
  const wrong = units === 0n ? null : units < MIN ? typed.minimum(c("The least is $1."))
    : withdraw && available !== null && units > available ? c("Your balance is {amount}.", { amount: dollars(available) })
      : units > MAX ? c("The most is {amount} at a time.", { amount: typed.limit(MAX, "$10") }) : null;
  const estimate = rampEstimate(cents);
  const ready = units > 0n && !wrong && (!withdraw || available !== null && !checking);
  // "Max" only where the whole balance fits in one order.
  const presets = withdraw ? [...RAMP_PRESETS.USD.slice(0, 3).map(preset => ({ ...preset, off: available !== null && usdcSendDraft(preset.text)!.units > available })),
      available !== null && available < MAX ? { label: c("Max"), text: usdCentsToText(available / CENT), off: available < MIN } : RAMP_PRESETS.USD[3]]
    : typed.local || !local ? rampPresets(currency, locale) : [...RAMP_PRESETS.USD];

  const settle = (result: RampResult, id: string) => {
    // The person went on to another currency or screen meanwhile; an order that stands is on top of these.
    if (!here.current) return;
    const { order } = result, unknown = !result.ok && result.problem === "unknown";
    onLost(unknown && !order ? id : null);
    // Its own screen says where an order stands, also one that was cancelled or approved on another device meanwhile.
    if (order && (result.ok || unknown || order.id === prepared?.id && order.stage !== "review")) {
      // Busy until that screen is there: a tap in between would ask again.
      if (!unknown) handRampOrder(order, !withdraw && typed.local ? rampTyped(typed.text, typed.local) : undefined);
      const to = rampOrderPath(order, next);
      router.replace(to);
      // One that hangs is loaded whole, as BottomNav does: nothing on this busy form leads there.
      window.setTimeout(() => { if (here.current) window.location.replace(to); }, 8_000);
      return;
    }
    setBusy(false); setLooking(false);
    if (result.ok) return;
    // The figures the person approved are not the order's any more: the sheet stays, with the real ones.
    if (result.problem === "changed" && order) setPrepared(order);
    else { setReview(false); typed.release(); }
    setProblem(now => ({ problem: result.problem, order, n: (now?.n ?? 0) + 1 }));
  };
  /** After a lost answer. An order that was prepared here does exist: not finding it says nothing. */
  const find = async (id: string) => {
    setLooking(true);
    const result = await whatBecameOf(id);
    settle(!result.ok && id === prepared?.id ? { ok: false, problem: "unknown" } : result, id);
  };
  /** Asks for a new order. An answer that got lost is looked up by its number; it is never asked twice. */
  const start = async (action: typeof startRampDeposit) => {
    const of = `${method} ${cents}`;
    if (request.current?.of !== of) request.current = { id: crypto.randomUUID(), of };
    const { id } = request.current;
    setBusy(true);
    let result: RampResult;
    try { result = await action({ currency, method, cents: cents.toString(), requestId: id }).finally(invalidateMoneyReads); }
    catch { return find(id); }
    request.current = null;
    if (!here.current || !withdraw || !result.ok || result.order.stage !== "review") return settle(result, id);
    setBusy(false); setPrepared(result.order); setReview(true);
  };
  const ask = async () => {
    if (busy || lost || !ready || typed.settle() === null) return;
    setProblem(null);
    if (withdraw) return start(prepareRampWithdraw);
    typed.hold(); setReview(true);
  };
  const confirm = async () => {
    if (busy) return;
    setProblem(null);
    if (!withdraw) return start(startRampDeposit);
    if (!prepared?.getUnits) return;
    setBusy(true);
    let result: RampResult;
    try { result = await confirmRampWithdraw({ orderId: prepared.id, payUnits: prepared.payUnits, getUnits: prepared.getUnits }).finally(invalidateMoneyReads); }
    catch { return find(prepared.id); }
    settle(result, prepared.id);
  };
  const close = () => {
    setReview(false); typed.release();
    // Nothing was approved, so the prepared order ends. If this is lost, a new one replaces it, and it expires by itself.
    if (prepared) void cancelRampOrder(prepared.id).catch(() => {});
    setPrepared(null); setProblem(null);
  };

  const pay = prepared ? BigInt(prepared.payUnits) : cents * CENT, get = prepared?.getUnits ? BigInt(prepared.getUnits) : estimate.getUnits, fee = prepared?.feeUnits ? BigInt(prepared.feeUnits) : estimate.feeUnits;
  const way = prepared?.method ?? method, away = { net: rampMethodName(locale, kind, way), mark: <MethodIcon method={way} /> };
  const localSide = (value: bigint, exact?: string): Pick<Side, "value" | "unit"> => {
    const figure = exact ?? rampFigure(value, currency, prices);
    return figure && local ? { value: figure, unit: currency } : { value: `${withdraw && !prepared ? "≈ " : ""}${figure ?? rampExact(value)}`, unit: "USD" };
  };
  const rate = local ? formatUsdcLocal(10_000_000n, prices, local) : "$1";
  const gets = withdraw ? rampFigure(estimate.getUnits, currency, prices) : null, still = busy || !!lost;
  const pair = withdraw ? <Pair look="idle" rate={rate && `1 USDC ${local ? "" : "= "}${rate}`} from={{ label: c("You withdraw"), value: rampExact(pay), unit: "USDC", net: "Stellar Testnet", mark: <StellarMark /> }}
      to={{ label: c("You get"), ...localSide(get), ...away }} />
    : <Pair look="idle" rate={rate && `1 USDC ${local ? "" : "= "}${rate}`} from={{ label: c("You pay"), ...localSide(pay, typed.local ? rampTyped(typed.text, typed.local) : undefined), ...away }}
      to={{ label: c("You get"), value: `≈ ${rampExact(get)}`, unit: "USDC", net: "Stellar Testnet", mark: <StellarMark /> }} />;

  return <>
    {web ? <WebRampPanel kind={kind} step={review ? 2 : 1}>{pair}</WebRampPanel> : null}
    <OpenOrder order={standing} next={next} refused={stands} ref={box} />
    <AmountCard id="ramp-amount" text={typed.text} onChange={text => { setOwn(true); setFitting(false); typed.edit(text); setProblem(null); }} presets={presets} presetsLabel={c("Quick amounts")}
      regionLabel={c(withdraw ? "Amount you withdraw" : "Amount you pay")} symbol={typed.symbol} local={typed.local} still={still} accept={text => typed.accepts(text, isAmountDraft)} invalid={!!wrong} suggested={!withdraw && !own} onGo={ready && !lost ? () => void ask() : null}
      label={!withdraw ? c("Amount you pay") : available !== null ? <MoneyLine line={c("Withdraw from {amount}", { amount: MONEY_SLOT })} value={dollars(available)} checking={checking} /> : c("Amount you withdraw")}
      sub={<>{wrong ? <span className={css.error} role="alert">{wrong}</span>
        : !withdraw && typed.needsRate ? <TypeInRow typed={typed} units={units} onFlip={() => { setFitting(false); typed.flip(); }} />
          : withdraw && available === null ? <span role="status">{c(checking ? "Checking your balance…" : "We could not read your balance.")}{checking ? null : <> <button type="button" className={css.act} onClick={balance.retry}>{c("Try again")}</button></>}</span>
            : <Line text={c("You get about {amount}", { amount: MONEY_SLOT })} value={withdraw ? gets ? `${gets.replace("≈ ", "")} ${currency}` : loading ? "…" : `${rampExact(estimate.getUnits)} USD` : `${rampExact(estimate.getUnits)} USDC`} />}
        {needed !== null ? <span className={kit.block} data-ramp-need="">{c("You need about {amount} more.", { amount: dollars(needed) })}
          {fit && !fit.enough ? <> {c("One order brings up to about {amount}.", { amount: dollars(RAMP_MOST_UNITS) })}</> : null}</span> : null}</>} />
    {problem && !review && !stands ? <Problem key={problem.n} ref={box} problem={problem.problem} order={problem.order} path={path} next={next} onUsdc={onUsdc}
      onLook={() => { if (busy || !lost) return; setBusy(true); void find(lost); }} /> : null}
    <Ways kind={kind} currency={currency} value={method} onChange={setMethod} still={still} />
    {web && !(looking && !review) ? null : <p className={css.note} role={looking && !review ? "status" : undefined}>{c(looking && !review ? SLOW : "Testnet simulation: no real bank or e-wallet takes part.")}</p>}
    <CtaBar><WalletButton disabled={!ready || !!lost} busy={busy && !review} onClick={() => void ask()}>{c("Continue")}</WalletButton></CtaBar>
    <WalletSheet open={review} title={c("Check it first")} closeLabel={c("Close")} closeDisabled={busy} onClose={close} returnTo={box}
      step={prepared ? `${prepared.payUnits} ${prepared.getUnits}` : undefined}
      footer={<WalletButton busy={busy} onClick={() => void confirm()}>{c(withdraw ? "Approve and send" : "Confirm")}</WalletButton>}>
      {problem ? <p ref={takeFocus} tabIndex={-1} className={css.error} role="alert">{c(RAMP_PROBLEM_TEXT[problem.problem])}</p> : null}
      {busy ? <span hidden data-money-sending="" /> : null}
      {pair}
      {local ? <p className={css.line}><span>{c("In US dollars")}</span><b>${rampExact(withdraw ? get : pay)}</b></p> : null}
      <p className={css.line}><span>{c(withdraw ? "Partner fee" : "Partner fee, about 10%")}</span><b>{withdraw ? "" : "≈ "}${rampExact(fee)}</b></p>
      <p className={css.note}>{withdraw ? `${c("{amount} USDC leaves your balance and cannot be taken back.", { amount: rampExact(pay) })} ` : ""}{c(HONEST[kind])}</p>
      {looking ? <p className={css.note} role="status">{c(SLOW)}</p> : null}
    </WalletSheet>
  </>;
}

/** A line whose figure rolls with the amount, and answers at once while typing. */
function Line({ text, value }: { text: string; value: string }) {
  const [before, after = ""] = text.split(MONEY_SLOT);
  return <>{before}{value === "…" ? <MoneyFlow value={value} /> : <Equivalent value={value} />}{after}</>;
}

/* eslint-disable-next-line @next/next/no-img-element */
export const StellarMark = () => <img className={css.stellar} src="/prototype-money/xlm.svg" alt="" />;
