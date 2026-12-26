import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import type { Locale } from "../lib/i18n/config.ts";
import { RAMP_COPY, RAMP_PROBLEM_TEXT, rampCopy, rampMethodName, type RampText } from "../lib/i18n/ramp.ts";
import { localLimit, localMinimum, localTextToUsd } from "../lib/local-amount.ts";
import { localTextToUsdcCents } from "../lib/usdc-money.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";
import { RAMP_CURRENCIES, RAMP_MAX_CENTS, RAMP_METHODS, RAMP_MIN_CENTS, type RampCurrency, type RampOrder, type RampStage } from "../lib/ramp.ts";
import { isRampUnsettled, RAMP_MOST_UNITS, RAMP_PRESETS, rampCurrencyOrder, rampEstimate, rampFigure, rampLocal, rampOrderFrom, rampPollMs, rampPresetFor, rampPresets, rampView } from "../lib/ramp-view.ts";

type Element = { type: string; props: Record<string, unknown> };
type Component = { default(props: Record<string, unknown>): Element | null };

function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...nodes(node.props.children)];
}

// Actual screen handlers run with isolated hooks. All action, storage and
// network boundaries fail closed; no browser or provider is contacted.
function setup(options: { locale?: Locale; preview?: boolean; screen: "TopUpScreen" | "WithdrawScreen"; allowNavigation?: boolean; walletState?: () => Promise<{ ok: false; error: string } | { address: string; pesos: number; nativeStroops: string }> }) {
  const preview = options.preview ?? true;
  const state: unknown[] = [];
  let cursor = 0;
  let effectsRan = false;
  const transitions: Promise<unknown>[] = [];
  const calls = { action: 0, network: 0, storage: 0, navigation: 0, walletReads: 0, routes: [] as string[] };
  function forbidden(kind: keyof typeof calls) { return () => { calls[kind]++; throw new Error(`Unexpected ${kind} boundary`); }; }
  const navigate = options.allowNavigation ? (route: string) => { calls.navigation++; calls.routes.push(route); } : forbidden("navigation");
  const storage = { getItem: forbidden("storage"), setItem: forbidden("storage"), removeItem: forbidden("storage"), clear: forbidden("storage") };
  const jsx = (type: unknown, props: Record<string, unknown>): Element => typeof type === "function" ? type(props) : { type: String(type), props };
  const wallet = Object.freeze({ ...PREVIEW_WALLET });
  const part = (name: string) => ({ default: (props: Record<string, unknown>) => jsx(name, props) });
  const component = appRequire({ globals: {
    fetch: forbidden("network"), XMLHttpRequest: forbidden("network"), WebSocket: forbidden("network"),
    sessionStorage: storage, localStorage: storage, window: { fetch: forbidden("network"), sessionStorage: storage, localStorage: storage }, navigator: { sendBeacon: forbidden("network") },
  }, stubs: {
      "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
      react: {
        useState(initial: unknown) { const index = cursor++; if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial; return [state[index], (value: unknown) => { state[index] = typeof value === "function" ? value(state[index]) : value; }]; },
        useRef(initial: unknown) { const index = cursor++; if (!(index in state)) state[index] = { current: initial }; return state[index]; },
        useEffect(effect: () => void) { if (!effectsRan) effect(); },
        useTransition: () => [false, (callback: () => Promise<unknown>) => transitions.push(callback())],
      },
      "next/navigation": { useRouter: () => ({ push: navigate, replace: navigate, back: forbidden("navigation") }) },
      "@/components/I18nProvider": { useT: () => ({ locale: options.locale ?? "en", currency: "tl", t: (key: string) => key }) },
      "@/components/screens/PrototypeTopUpScreen": part("PrototypeTopUpScreen"), "@/components/screens/PrototypeTopUpFlowScreen": part("PrototypeTopUpFlowScreen"), "@/components/screens/UsdcFaucetScreen": part("UsdcFaucetScreen"),
      "@/components/screens/PrototypeWithdrawScreen": part("PrototypeWithdrawScreen"), "@/components/screens/UsdcWithdrawScreen": part("UsdcWithdrawScreen"),
      "@/lib/local-preview": { isLocalPreview: preview, PREVIEW_WALLET: wallet },
      "@/app/actions": { walletState: options.walletState ? () => { calls.walletReads++; return options.walletState!(); } : forbidden("action") },
  } })<Component>(`@/components/screens/${options.screen}`);
  const render = () => { cursor = 0; return component.default({}); };
  let tree = render();
  effectsRan = true;
  const settle = async () => { while (transitions.length) await Promise.all(transitions.splice(0)); await new Promise(resolve => setImmediate(resolve)); tree = render(); };
  const find = (predicate: (node: Element) => boolean) => { const node = nodes(tree).find(predicate); assert.ok(node, "Missing expected component control"); return node; };
  return {
    calls, wallet, get tree() { return tree; }, find,
    async faucet() { const node = find(node => node.type === "PrototypeTopUpScreen"); (node.props.onFaucet as () => void)(); await settle(); },
  };
}

function noWrites(ui: ReturnType<typeof setup>) { assert.deepEqual(ui.calls, { action: 0, network: 0, storage: 0, navigation: 0, walletReads: 0, routes: [] }); assert.deepEqual(ui.wallet, PREVIEW_WALLET); }

test("TopUp local prototype routes to the separate Circle USDC faucet without wallet writes", async () => {
  const ui = setup({ screen: "TopUpScreen", allowNavigation: true });
  assert.ok(nodes(ui.tree).some(node => node.type === "PrototypeTopUpScreen"));
  await ui.faucet();
  assert.deepEqual(ui.calls.routes, ["/topup?method=usdc-faucet&cur=usdc"]);
  assert.equal(ui.calls.action, 0); assert.equal(ui.calls.network, 0); assert.equal(ui.calls.storage, 0); assert.equal(ui.calls.walletReads, 0);
  assert.deepEqual(ui.wallet, PREVIEW_WALLET);
});

test("Withdraw local integration selects the prototype without loading or mutating wallet", () => {
  const ui = setup({ screen: "WithdrawScreen" });
  assert.equal(ui.find(node => node.type === "PrototypeWithdrawScreen").props.initialCurrency, undefined);
  noWrites(ui);
});

for (const locale of ["en", "tl", "id", "vi"] as const) test(`${locale}: non-preview withdrawal routes to the USDC Testnet screen without a payment simulation`, () => {
  const ui = setup({ screen: "WithdrawScreen", preview: false, locale });
  const screen = ui.find(node => node.type === "UsdcWithdrawScreen");
  assert.equal(screen.props.initialCurrency, undefined);
  noWrites(ui);
});

/* Add money and Withdraw with local money (components/ramp). */
const NOW = Date.UTC(2026, 11, 24, 12), LOCALES: Locale[] = ["en", "tl", "id", "vi"];
const usdc = { usd: 1, php: 61, idr: 17_820, vnd: 26_300, eur: 0.86, sgd: 1.29 };
const rates = (other: Partial<typeof usdc> = {}): MarketPriceResult => {
  const at = NOW / 1000;
  return { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: { xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5200 }, updatedAt: at },
    usdc: { prices: { ...usdc, ...other }, updatedAt: at } } };
};

test("the most and the least that are shown are never refused when they are typed, at any rate", () => {
  for (const currency of RAMP_CURRENCIES) {
    const local = rampLocal(currency), code = currency.toLowerCase() as keyof typeof usdc;
    if (!local) continue;
    for (let step = 0; step < 2_000; step++) {
      const prices = rates({ [code]: Number((usdc[code] * (0.8 + step / 5_000)).toPrecision(8)) }), said = `${currency} step ${step}`;
      const typed = (shown: string) => {
        const figure = shown.replace(/[^\d.,]/g, ""), text = ["id", "vi"].includes(local) ? figure.replaceAll(".", "") : figure.replaceAll(",", "");
        return BigInt(localTextToUsd(text, prices, local, NOW).replace(".", ""));
      };
      const most = typed(localLimit(RAMP_MAX_CENTS * 100_000n, prices, local, NOW)!), least = typed(localMinimum(prices, local, NOW)!);
      assert.ok(most <= RAMP_MAX_CENTS && most >= RAMP_MAX_CENTS - 2n, `${said}: the most makes ${most} cents`);
      assert.ok(least >= RAMP_MIN_CENTS && least <= RAMP_MIN_CENTS + 2n, `${said}: the least makes ${least} cents`);
    }
  }
});

test("every quick amount is an order of 1 to 10 dollars, and its estimate reads as it was typed", () => {
  for (const currency of RAMP_CURRENCIES) for (const { text } of RAMP_PRESETS[currency]) {
    const local = rampLocal(currency), cents = local ? localTextToUsdcCents(text, rates(), local, NOW)! : BigInt(text) * 100n;
    assert.ok(cents >= RAMP_MIN_CENTS && cents <= RAMP_MAX_CENTS, `${currency} ${text} is ${cents} cents`);
    const shown = rampFigure(cents * 100_000n, currency, rates(), NOW)!;
    assert.equal(shown.startsWith("≈ "), local !== null, "only dollars are exact");
    const digits = shown.replace("≈ ", "").replace(/[.,]00$/, "").replace(/[.,](?=\d{3}$)/, "");
    assert.equal(digits, text, `${currency} ${text} reads ${shown}`);
  }
  assert.deepEqual(["en", "tl", "vi", "id"].map(locale => rampPresets("IDR", locale as Locale)[1].label), ["Rp 50k", "Rp 50k", "Rp 50k", "Rp 50rb"]);
  assert.equal(rampFigure("28100000", "EUR", { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" }), null, "no rate, no estimate");
});

test("the estimate takes the partner's 10% rounded down to the cent, and adds up to what is paid", () => {
  assert.deepEqual(rampEstimate(281n), { feeUnits: 2_800_000n, getUnits: 25_300_000n });
  for (let cents = RAMP_MIN_CENTS; cents <= RAMP_MAX_CENTS; cents++) {
    const { feeUnits, getUnits } = rampEstimate(cents);
    assert.equal(feeUnits + getUnits, cents * 100_000n);
  }
});

test("someone short of an amount starts on the first quick amount that brings it, or on the largest", () => {
  // $3.50 is Rp 62k, and Rp 100k is the first to bring it once the partner's 10% is off.
  assert.deepEqual(rampPresetFor("IDR", 35_000_000n, rates(), NOW), { text: "100000", enough: true });
  assert.equal(rampPresetFor("USD", 1n, rates(), NOW)!.text, RAMP_PRESETS.USD[0].text);
  // $8.50 is within one order ($10, of which $9 arrives), but no quick amount in rupiah brings it.
  assert.equal(RAMP_MOST_UNITS, 90_000_000n);
  assert.deepEqual(rampPresetFor("IDR", 85_000_000n, rates(), NOW), { text: "150000", enough: false });
  assert.deepEqual(rampPresetFor("USD", 90_000_000n, rates(), NOW), { text: "10", enough: true });
  for (const currency of RAMP_CURRENCIES) {
    const largest = RAMP_PRESETS[currency].at(-1)!.text, local = rampLocal(currency);
    const brings = (text: string) => rampEstimate(local ? localTextToUsdcCents(text, rates(), local, NOW)! : BigInt(text) * 100n).getUnits;
    assert.deepEqual(rampPresetFor(currency, 900_000_000n, rates(), NOW), { text: largest, enough: false }, `${currency}: more than an order can bring`);
    for (const { text } of RAMP_PRESETS[currency]) {
      const picked = rampPresetFor(currency, brings(text), rates(), NOW)!;
      assert.ok(picked.enough && brings(picked.text) >= brings(text), `${currency} ${picked.text} brings what ${text} does`);
    }
  }
  assert.equal(rampPresetFor("IDR", 35_000_000n, { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" }, NOW), null, "no rate says nothing yet");
});

test("a person's own currency comes first, and every method has a name in every language", () => {
  assert.deepEqual(LOCALES.map(locale => rampCurrencyOrder(locale)[0]), ["USD", "PHP", "IDR", "VND"]);
  for (const locale of LOCALES) assert.deepEqual([...rampCurrencyOrder(locale)].sort(), [...RAMP_CURRENCIES].sort());
  for (const kind of ["deposit", "withdraw"] as const) for (const [currency, methods] of Object.entries(RAMP_METHODS[kind]) as [RampCurrency, readonly string[]][])
    for (const method of methods) for (const locale of LOCALES) assert.notEqual(rampMethodName(locale, kind, method), "Stellar test anchor", `${kind} ${currency} ${method}`);
});

test("only a finished order says so, and one whose money left never says the balance is unchanged", () => {
  const stages: Record<"deposit" | "withdraw", RampStage[]> = { deposit: ["started", "processing", "done", "cancelled", "expired", "failed"],
    withdraw: ["started", "review", "sending", "sent", "done", "cancelled", "expired", "failed"] };
  for (const kind of ["deposit", "withdraw"] as const) for (const stage of stages[kind]) for (const transactionHash of [null, "a".repeat(64)]) {
    const view = rampView({ kind, stage, transactionHash, payUnits: "25000000" }), said = `${kind} ${stage}`;
    assert.equal(view.look === "done", stage === "done", said);
    assert.equal(view.at === view.steps.length, stage === "done", `${said}: every step is ticked only at the end`);
    if (kind === "withdraw" && transactionHash && view.look === "fail") {
      assert.match(view.line, /left your balance/); assert.equal(view.at, 2);
    } else if (view.look === "fail") assert.equal(view.line, "Your balance has not changed.", said);
    // Over is over: no "not yet" about an order that ended.
    if (view.look === "fail") for (const text of [view.title, view.line, "not finished"] as const) {
      assert.doesNotMatch(rampCopy("id")(text), /belum/i, said); assert.doesNotMatch(rampCopy("vi")(text), /chưa/i, said);
    }
  }
});

test("USDC that came back is said only when it is shown, and never as a finished withdrawal", () => {
  const order = { kind: "withdraw", stage: "failed", transactionHash: "a".repeat(64), payUnits: "25000000" } as const, returned = { units: "24999990", transactionHash: "b".repeat(64) };
  const back = rampView({ ...order, returned }), none = rampView({ ...order, returned: null }), unknown = rampView({ ...order, returned: "unknown" });
  assert.deepEqual([back.look, back.title, back.call], ["fail", "Your USDC came back", null]);
  assert.match(none.call!.body, /write to us/);
  // Nobody could say is not the same as nothing came back, and the page goes on asking.
  assert.match(unknown.call!.body, /cannot tell yet.*write to us/); assert.notDeepEqual(unknown, none);
  // Nor is what the partner did: only its own answer says that it did not pay out.
  assert.match(none.line, /did not finish the payout/); assert.match(unknown.line, /USDC left, but.*not confirmed/);
  assert.equal(unknown.title, "Checking this withdrawal"); assert.equal(none.title, "This order did not finish");
  assert.doesNotMatch(rampCopy("id")(unknown.line), /belum/i); assert.doesNotMatch(rampCopy("vi")(unknown.line), /chưa/i);
  assert.deepEqual([null, "unknown", returned].map(said => isRampUnsettled({ ...order, returned: said as RampOrder["returned"] })), [false, true, false]);
  // A part is never told as all of it, and the way to Salapi stays.
  for (const units of ["24999989", "24000000", "1000000"]) {
    const part = rampView({ ...order, returned: { ...returned, units } });
    assert.equal(part.title, "Only part of your USDC is back"); assert.match(part.line, /\{back\} of \{sent\}/); assert.match(part.call!.body, /write to us/);
  }
  for (const other of [{ ...order, stage: "done" }, { ...order, stage: "sent" }, { ...order, transactionHash: null }] as const) assert.notEqual(rampView({ ...other, returned }).title, back.title);
});

test("the way back to a withdrawal that lost its USDC comes after an open order, and never calls it the last one", async () => {
  // The server names it whatever came after it, so newer withdrawals may have finished.
  const lost = { id: "lost", kind: "withdraw", stage: "failed", currency: "IDR", method: "bank", payUnits: "25000000", feeUnits: null, getUnits: null, partnerOrderId: "p", transactionHash: "a".repeat(64),
    createdAt: "2026-12-14T10:00:00.000Z", completedAt: null, payBy: null, returned: "unknown" } as const satisfies RampOrder, open = { ...lost, id: "open", stage: "sent", returned: undefined } as const satisfies RampOrder;
  const asking = (answer: (path: string) => Response) => appRequire({ globals: { window: globalThis, fetch: async (path: string) => answer(path) } })<typeof import("../lib/ui/useRampOrder.ts")>("@/lib/ui/useRampOrder");
  const leads = (body: object, kind: "deposit" | "withdraw") => asking(() => Response.json({ ok: true, ...body })).readStandingRampOrders(kind, new AbortController().signal).then(orders => orders.map(order => order.id));
  const older = { ...lost, id: "older" };
  assert.deepEqual([await leads({ open: [open], lost: [lost] }, "withdraw"), await leads({ open: [], lost: [lost, older] }, "withdraw"), await leads({ open: [], lost: [lost] }, "deposit"), await leads({ open: [], lost: [] }, "withdraw")],
    [["open"], ["lost", "older"], [], []]);
  // Its own page knows more than the list: one that was paid out after all, or came back whole, needs no way back. A page that
  // does not answer, or answers something else, changes nothing.
  const settled = (page: () => Response, order: RampOrder = lost) => asking(path => { assert.equal(path, `/api/ramp/orders/${order.id}`); return page(); }).isRampOrderSettled(order, new AbortController().signal);
  const says = (order: object) => () => Response.json({ ok: true, order: { ...lost, ...order } }), back = (units: string) => says({ returned: { units, transactionHash: "b".repeat(64) } });
  assert.deepEqual([await settled(says({ stage: "done", returned: undefined })), await settled(back("25000000"))], [true, true]);
  for (const page of [says({}), says({ returned: null }), back("10000000"), says({ id: "older", stage: "done" }), () => new Response("", { status: 503 }), () => { throw new Error("offline"); }]) assert.equal(await settled(page), false);
  assert.equal(await asking(() => { throw new Error("an open order is not asked about"); }).isRampOrderSettled(open, new AbortController().signal), false);
  await assert.rejects(asking(says({ stage: "done" })).isRampOrderSettled(lost, AbortSignal.abort()), "a screen that is gone gets no answer");
  // Choosing another currency asks for the list again: a settled one does not come back for a moment.
  const app = asking(path => path.endsWith("/lost") ? says({ stage: "done" })() : Response.json({ ok: true, open: [], lost: [lost, older] })), list = () => app.readStandingRampOrders("withdraw", new AbortController().signal).then(orders => orders.map(order => order.id));
  assert.deepEqual([await list(), await app.isRampOrderSettled(lost, new AbortController().signal), await list()], [["lost", "older"], true, ["older"]]);
  for (const locale of LOCALES) {
    const { OpenOrder } = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale }) }, "next/navigation": { useRouter: () => ({}) } } })<typeof import("../components/ramp/RampParts.tsx")>("@/components/ramp/RampParts");
    const said = renderToStaticMarkup(React.createElement(OpenOrder, { order: lost })).replace(/<[^>]+>/g, " ");
    assert.match(said, /withdrawal|penarikan|rút tiền/i); assert.doesNotMatch(said, /\blast\b|huli|terakhir|gần nhất/i, locale);
  }
});

test("the texts are whole in four languages, honest, and every problem says what to do next", () => {
  for (const [key, row] of Object.entries(RAMP_COPY) as [RampText, readonly string[]][]) for (const text of [key as string, ...row]) {
    assert.ok(text.trim(), key);
    assert.doesNotMatch(text, /[–—]|non-custodial|dompet|\bQA\b/i, text);
    assert.deepEqual((text.match(/\{\w+\}/g) ?? []).sort(), (key.match(/\{\w+\}/g) ?? []).sort(), text);
  }
  for (const key of Object.values(RAMP_PROBLEM_TEXT)) for (const locale of LOCALES)
    assert.ok(rampCopy(locale)(key).split(/[.;,] /).length > 1, `${key} (${locale}) has a next step`);
});

test("an answer that is not an order is no order, and a slow one is asked about less often", () => {
  const order = { id: "1", kind: "deposit", stage: "processing", currency: "IDR", method: "qris", payUnits: "28100000", feeUnits: null, getUnits: null,
    partnerOrderId: null, transactionHash: null, createdAt: "2026-12-24T10:00:00.000Z", completedAt: null, payBy: null };
  assert.equal(rampOrderFrom(order), order);
  const returned = { units: "24000000", transactionHash: "b".repeat(64) };
  for (const right of [{ ...order, returned }, { ...order, returned: null }, { ...order, returned: "unknown" }]) assert.equal(rampOrderFrom(right), right);
  for (const wrong of ["x", {}, { ...returned, units: "2.4" }, { ...returned, units: 24_000_000 }, { ...returned, transactionHash: "javascript:1" }]) assert.equal(rampOrderFrom({ ...order, returned: wrong }), null);
  for (const wrong of [null, "x", { ...order, stage: "paid" }, { ...order, payUnits: "2.81" }, { ...order, currency: "BTC" }, { ...order, transactionHash: "javascript:1" }, { ...order, feeUnits: undefined }])
    assert.equal(rampOrderFrom(wrong), null);
  assert.deepEqual([0, 19_999, 20_000].map(ms => rampPollMs(ms)), [1_200, 1_200, 4_000]); assert.equal(rampPollMs(0, true), 10_000);
});
