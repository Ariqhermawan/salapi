import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as revampMoney from "../lib/i18n/revamp-money.ts";
import * as money from "../lib/money.ts";
import * as market from "../lib/market-prices.ts";
import { CURRENCY, formatLocal, formatLocalAmount, pesoFromLocal } from "../lib/ui/currency.ts";
import * as stroops from "../lib/format-stroops.ts";
import * as recipientReview from "../lib/recipient-review.ts";
import { walletUiModules, walletUiState } from "./wallet-ui-test-stubs.mts";
import type { PreviewTransferInput } from "../lib/local-preview-history.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";
import { localAmountStub } from "./local-amount-stubs.mts";

type Element = { type: string; props: Record<string, unknown> };
type History = { recordPreviewTransfer(input: PreviewTransferInput): unknown };
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const recipient = "GAVWJIZ45MHV2KWBHNBBB7YHU5CPTIDD3YONC4ZNP7IGE6Z3C777OV4H";

function compile(path: string, jsx = false) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}),
    },
  }).outputText;
}
const componentCode = compile("../components/screens/SendScreen.tsx", true);
const historyCode = compile("../lib/local-preview-history.ts");

// Execute the real component handlers and receipt writer with isolated hooks,
// JSX nodes, and in-memory storage. Server actions and navigation are stubs;
// these tests never launch a browser, access credentials, or contact a network.
type SendProps = { sendAsset?: "XLM" | "USDC"; harnessUsdc?: { trustline: boolean; authorized: boolean; availableUnits: string } | null;
  harnessBalance?: { availableStroops: string; nativeStroops: string; reserveStroops: string; liabilitiesStroops: string; checkedAt: string } | null };
function setup(options: { preview?: boolean; storageUnavailable?: boolean; props?: SendProps; quote?: "fresh" | "unavailable";
  prepare?: (amount: unknown, address: string) => unknown; confirm?: (args: unknown[]) => unknown; handle?: string | null } = {}) {
  const preview = options.preview ?? true;
  const storage = new Map<string, string>();
  const calls = { writes: 0, records: 0, lookups: 0, transfers: 0, routes: [] as string[] };
  // The exact arguments each Send action received (the wire format the screen sends).
  const log = { prepares: [] as unknown[][], confirms: [] as unknown[][], cancels: 0 };
  const localPreview = { isLocalPreview: preview, PREVIEW_WALLET: { address: wallet, handle: "ariqhermawan" }, localPreviewUsername: () => "ariqhermawan", previewUsdcBalanceCents: () => 241_226 };
  const history = {} as History;
  runInNewContext(historyCode, {
    exports: history,
    window: {
      crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem(key: string, value: string) {
          if (options.storageUnavailable) throw new Error("Storage unavailable");
          calls.writes++;
          storage.set(key, value);
        },
      },
      sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem(key: string, value: string) {
        if (options.storageUnavailable) throw new Error("Storage unavailable");
        storage.set(key, value);
      },
      },
    },
    require: (name: string) => {
      assert.equal(name, "./local-preview");
      return localPreview;
    },
  });

  const state: unknown[] = [];
  const effects: (() => void)[] = [];
  let cursor = 0;
  const transitions: Promise<unknown>[] = [];
  const component = {} as { default(props: { initialTo: string }): Element };
  const jsx = (type: string, props: Record<string, unknown>) => ({ type, props });
  const icons = new Proxy({}, { get: () => () => null });
  const ui = Object.fromEntries(["AppBar", "IconButton", "Card", "Row", "Btn", "Chip", "Avatar", "PoweredByStellar"].map(name => [name, name]));
  const walletUi = walletUiModules(path => calls.routes.push(path));
  // The unresolved-send marker lives in its own session store, apart from the local receipt storage.
  const sessionValues = new Map<string, string>();
  const session = { getItem: (key: string) => sessionValues.get(key) ?? null, setItem(key: string, value: string) { sessionValues.set(key, value); }, removeItem(key: string) { sessionValues.delete(key); } };
  const marketQuote = () => preview || options.quote === "unavailable"
    ? { status: "unavailable", source: "CoinGecko", reason: "preview" }
    : { status: "fresh", source: "CoinGecko", fetchedAt: Math.floor(Date.now() / 1000), assets: {
      xlm: { prices: { usd: 0.13, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: Math.floor(Date.now() / 1000) },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: Math.floor(Date.now() / 1000) },
    } };
  const hooks = {
    useState(initial: unknown) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value: unknown) => {
        state[index] = typeof value === "function" ? value(state[index]) : value;
      }];
    },
    useRef(initial: unknown) {
      const index = cursor++;
      if (!(index in state)) state[index] = { current: initial };
      return state[index];
    },
    useId: () => "isolated-send-review-title",
    useCallback: (callback: unknown) => callback,
    // Mount effects run once, as in the browser, so the live form reads its verified recipient list.
    useEffect(effect: () => void) { const index = cursor++; if (!(index in state)) { state[index] = true; effects.push(effect); } },
    useTransition: () => [false, (action: () => Promise<unknown>) => transitions.push(action())],
  };
  runInNewContext(componentCode, {
    exports: component,
    AbortController, AbortSignal, URLSearchParams, setTimeout: (callback: () => void) => { callback(); return 1; }, clearTimeout() {},
    window: { sessionStorage: session },
    sessionStorage: session,
    // The verified prefix list knows the typed recipient exactly, as Review needs (Send46.tsx: a known person).
    fetch: async (input: string) => {
      if (!input.startsWith("/api/transfers/recipient-suggestions?")) throw new Error("No external request is authorized");
      return { ok: true, json: async () => ({ ok: true, suggestions: [{ username: new URLSearchParams(input.split("?")[1]).get("prefix"), wallet: recipient }] }) };
    },
    require(name: string) {
      if (name in walletUi) return walletUi[name];
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "@/lib/i18n/revamp-money") return revampMoney;
      if (name === "@/lib/recipient-review") return recipientReview;
      if (name === "@/components/AccountAvatar") return { default: "AccountAvatar" };
      if (name === "@/lib/ui/usePublicAccountPhotos") return { usePublicAccountPhotos: () => new Map() };
      if (name === "@/components/useAccountPhoto") return { useAccountPhoto: () => ({ profile: null }) };
      if (name === "react") return hooks;
      const amountField = localAmountStub(name, hooks, { currency: "tl", prices: () => ({ prices: marketQuote() }) });
      if (amountField) return amountField;
      if (name === "next/navigation") return { useRouter: () => ({ push(path: string) { calls.routes.push(path); }, refresh() { calls.routes.push("refresh"); } }) };
      if (name === "@/components/I18nProvider") return { useT: () => ({ currency: "tl", t: (key: string) => key }) };
      if (name === "@/components/ui/kit") return { ...ui, T: {}, Ico: icons };
      if (name === "@/components/ui/SuccessMotion") return { default: "SuccessMotion" };
      if (name === "@/components/ui/TransferMotion") return { default: "TransferMotion" };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name === "@/lib/ui/useReviewRefresh") return { useReviewRefresh: () => {}, reviewStale: () => false };
      // A closed sheet leaves at once here (no slide-out timer in this harness).
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (name === "@/lib/analytics") return { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) };
      if (name === "@/components/AvailableWalletBalance") return { __esModule: true, default: () => null };
      if (name === "@/lib/ui/currency") return { CURRENCY, formatLocalAmount, pesoFromLocal };
      if (name === "@/lib/format-stroops") return stroops;
      if (name === "@/lib/money") return money;
      if (name === "@/lib/market-prices") return market;
      if (name === "@/components/MarketPricesProvider") return {
        useMarketPrices: () => ({ prices: marketQuote() }),
      };
      if (name === "@/lib/local-preview") return localPreview;
      if (name === "./SendRevamp.module.css") return { default: {} };
      if (name === "@/lib/local-preview-history") return {
        recordPreviewTransfer(input: PreviewTransferInput) {
          calls.records++;
          return history.recordPreviewTransfer(input);
        },
      };
      if (name === "@/lib/ui/recent-send-recipients") return { listRecentSendRecipients: () => [], listRecentSendRecipientWallets: () => ({}), rememberRecentSendRecipient() {} };
      if (name === "@/app/actions") return {
        myHandle: async () => options.handle ?? null,
        registerUsername: async () => { throw new Error("Unexpected username write"); },
        lookupRecipient: async (username: string) => {
          calls.lookups++;
          return { ok: true, username, address: recipient };
        },
        prepareUsernameSend: async (_name: string, amountStroops: string, address: string) => {
          log.prepares.push([_name, amountStroops, address]);
          if (options.prepare) return options.prepare(amountStroops, address);
          return {
          ok: true, intentId: "11111111-1111-4111-8111-111111111111", username: "jamamam",
          recipient: address, amountStroops, feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z",
        }; },
        confirmUsernameSend: async (...args: unknown[]) => {
          assert.equal(preview, false, "A local confirmation must never invoke a transfer");
          log.confirms.push(args);
          calls.transfers++;
          if (options.confirm) return options.confirm(args);
          return { ok: true, to: recipient, amountStroops: "153846153", link: "https://stellar.expert/explorer/testnet/tx/test-server-receipt" };
        },
        cancelUsernameSend: async () => { log.cancels++; return { ok: true }; },
        // D4: no unresolved server receipt to restore on mount.
        unresolvedSendReceipt: async () => { assert.equal(preview, false, "A local preview never reads server receipts"); return null; },
      };
      if (instantTapStub(name)) return instantTapStub(name);
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const render = () => { cursor = 0; return component.default({ initialTo: "jamamam", ...options.props }); };
  let tree = render();
  for (const effect of effects.splice(0)) effect();
  tree = render();
  const settle = async () => { while (transitions.length) await Promise.all(transitions.splice(0)); await new Promise(resolve => setImmediate(resolve)); tree = render(); };
  return {
    calls, storage, log, settle,
    get tree() { return tree; },
    amount(value: string) {
      const input = nodes(tree).find(node => node.props.id === "send-amount")!;
      // The v4.2 AmountCard reports its text; the local preview's plain input reports an event.
      (input.props.onChange as (event: unknown) => void)(input.type === "AmountCard" ? value : { target: { value } });
      tree = render();
    },
    balance(availableStroops: string) {
      const widget = nodes(tree).find(node => typeof node.props.onBalance === "function");
      assert.ok(widget, "Send should observe the authenticated available balance");
      (widget.props.onBalance as (value: unknown) => void)({ availableStroops });
      tree = render();
    },
    async click(label: string) {
      await settle();
      const button = nodes(tree).find(node => isButton(node) && text(node) === label);
      assert.ok(button, `Missing button: ${label}`);
      (button.props.onClick as () => void)();
      await settle();
    },
  };
}
function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...nodes(node.props.children)];
}
/** Also walks the v4.2 AmountCard's `sub` (the line under the figure: available, errors). */
function allNodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(allNodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...allNodes(node.props.children), ...allNodes(node.props.sub)];
}
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  // A MoneyLine (components/ui/MoneyFlow.tsx) is not rendered here: it reads as its line with the figure in place.
  const line = value && typeof value === "object" && "props" in value ? (value as Element).props as { line?: unknown; value?: unknown } : null;
  if (typeof line?.line === "string" && typeof line.value === "string") return line.line.replace("⁣", line.value);
  if (value && typeof value === "object" && "props" in value) return text((value as Element).props.children);
  return "";
}
// The kit's Btn and the v4.2 WalletButton are both buttons.
function isButton(node: Element) { return node.type === "Btn" || node.type === "WalletButton"; }
function hasButton(tree: Element, label: string) {
  return nodes(tree).some(node => isButton(node) && text(node) === label);
}

test("editing and recipient review do not write; explicit local confirmation saves one receipt", async () => {
  const screen = setup();
  assert.equal(screen.calls.writes, 0);
  screen.amount("100");
  assert.equal(screen.calls.records, 0);
  await screen.click("Review transfer");
  assert.equal(screen.calls.lookups, 1);
  assert.equal(screen.calls.writes, 0);
  assert.equal(hasButton(screen.tree, "View local Activity"), false);
  await screen.click("Confirm local demo");
  assert.deepEqual(screen.calls, { writes: 1, records: 1, lookups: 1, transfers: 0, routes: [] });
  assert.equal(screen.storage.size, 1);
  assert.equal(hasButton(screen.tree, "View local receipt"), true);
  assert.equal(hasButton(screen.tree, "View local Activity"), true);
  assert.equal(nodes(screen.tree).some(node => node.type === "a" && node.props.href), false);
  await screen.click("View local receipt");
  assert.deepEqual(screen.calls.routes, ["/send/success/local-send-00000000-0000-4000-8000-000000000001"]);
});

test("local receipt aliases and Activity resume use browser-demo records, not transaction hashes", () => {
  const alias = readFileSync(new URL("../app/send/success/[id]/page.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../components/screens/PrototypeActivityDetailScreen.tsx", import.meta.url), "utf8");
  const activity = readFileSync(new URL("../components/screens/ActivityScreen.tsx", import.meta.url), "utf8");
  assert.match(alias, /isLocalPreview && id\.startsWith\("local-send-"\)[\s\S]*isPreviewTransferId\(id\)[\s\S]*redirect\(`\/activity\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(detail, /Local receipt ID/);
  assert.match(detail, /activityStroopsToXlm\(transfer\.amountStroops\)/);
  assert.match(detail, /Display-currency estimate/);
  assert.match(detail, /formatLocal\(transfer\.pesos, currency\)/);
  assert.equal(formatLocal(290, "en"), "$5.00");
  assert.equal(formatLocal(290, "tl"), "₱290.00");
  assert.match(detail, /no Stellar transaction hash was generated/);
  assert.match(activity, /addEventListener\("pageshow", syncLocalHistory\)/);
  assert.match(activity, /addEventListener\("visibilitychange", syncLocalHistory\)/);
});

test("failed persistence explains missing Activity and Send again clears that alert", async () => {
  const screen = setup({ storageUnavailable: true });
  screen.amount("100");
  await screen.click("Review transfer");
  await screen.click("Confirm local demo");
  assert.equal(screen.calls.records, 1);
  assert.equal(screen.calls.writes, 0);
  assert.equal(hasButton(screen.tree, "View local Activity"), false);
  assert.ok(nodes(screen.tree).some(node => node.props.role === "alert" && /will not appear in Activity/.test(text(node))));
  await screen.click("Send again");
  assert.equal(nodes(screen.tree).some(node => node.props.role === "alert"), false);
});

test("oversize PHP values disable review, including a decimal lost by Number rounding", async () => {
  for (const amount of ["1000000001", "1000000000.00000005", "1e309"]) {
    const screen = setup();
    screen.amount(amount);
    const review = nodes(screen.tree).find(node => isButton(node) && text(node) === "Review transfer")!;
    assert.equal(review.props.disabled, true, `Must disable review for ${amount}`);
    await screen.click("Review transfer");
    assert.equal(screen.calls.lookups, 0);
    assert.equal(screen.calls.records, 0);
    assert.ok(nodes(screen.tree).some(node => node.props.role === "alert" && /safety limit/.test(text(node))));
  }
});

test("the exact PHP maximum remains usable", async () => {
  const screen = setup();
  screen.amount("1000000000");
  const review = nodes(screen.tree).find(node => isButton(node) && text(node) === "Review transfer")!;
  assert.equal(review.props.disabled, false);
  await screen.click("Review transfer");
  await screen.click("Confirm local demo");
  assert.equal(screen.calls.writes, 1);
  assert.equal(hasButton(screen.tree, "View local Activity"), true);
});

test("real mode confirms through the server action without local receipt writes", async () => {
  const screen = setup({ preview: false });
  screen.amount("100");
  await screen.click("Review transfer");
  await screen.click("Send");
  assert.deepEqual(screen.calls, { writes: 0, records: 0, lookups: 1, transfers: 1, routes: [] });
  assert.equal(screen.storage.size, 0);
  assert.equal(hasButton(screen.tree, "View local Activity"), false);
});

test("an empty live wallet switches to the Add money state without preparing a send", async () => {
  const screen = setup({ preview: false });
  screen.amount("5");
  screen.balance("0");
  assert.ok(nodes(screen.tree).some(node => node.type === "EmptyState" && node.props.title === "Your wallet is empty"));
  assert.equal(hasButton(screen.tree, "Add money"), true);
  await screen.click("Add money");
  // Add money keeps the form and comes back to Send afterwards (src/lib/comeBack.ts useAddMoney).
  assert.deepEqual(screen.calls, { writes: 0, records: 0, lookups: 0, transfers: 0, routes: ["/topup?next=%2Fsend"] });
});

// Owner, 5 Dec 2026: Review transfer's From row was a wallet icon and "Salapi balance"; it names the sender now, with
// their own photo, and the balance under it. Send success's From row showed initials instead of that photo.
test("Review transfer's From row is the sender with their own photo, and Send success keeps that photo", async () => {
  const own = "https://lh3.googleusercontent.com/a/own-photo";
  walletUiState.ownPhoto = own;
  try {
    const screen = setup({ preview: false, handle: "kingponzi69" });
    screen.amount("100");
    await screen.click("Review transfer");
    const from = nodes(screen.tree).find(node => node.props["data-testid"] === "send-review-from");
    assert.ok(from, "the From row");
    const avatar = nodes(from).find(node => node.type === "AccountAvatar");
    assert.equal(avatar?.props.photoUrl, own);
    assert.match(text(from), /@kingponzi69You/);
    assert.doesNotMatch(text(from), /Salapi balance/);
    await screen.click("Send");
    const route = nodes(screen.tree).find(node => node.type === "ReceiptRoute");
    assert.equal((route?.props.from as { photoUrl?: string }).photoUrl, own);
    assert.equal((route?.props.from as { you?: string }).you, "You");
  } finally { walletUiState.ownPhoto = null; }
});

// ── USDC Send (DESIGN.md §2 PR-11) ────────────────────────────────────────────────────────────────────────────
// The route passes `sendAsset: "USDC"` only to a preview owner (or everyone once the rollout is `default`); these runs
// use the dev/CI harness balances, so no wallet is read. The XLM default is covered above and must not move.
const xlmFee = { availableStroops: "100000000", nativeStroops: "110000000", reserveStroops: "10000000", liabilitiesStroops: "0", checkedAt: "2026-12-04T00:00:00.000Z" };
const usdcLine = (availableUnits: string) => ({ trustline: true, authorized: true, availableUnits });
const usdcScreen = (props: SendProps = {}, extra: Omit<Parameters<typeof setup>[0], "props" | "preview"> = {}) =>
  setup({ preview: false, quote: "unavailable", props: { sendAsset: "USDC", harnessUsdc: usdcLine("250000000"), harnessBalance: xlmFee, ...props }, ...extra });
const usdcPrepared = (amount: unknown, address: string) => ({ ok: true, asset: "USDC", intentId: "11111111-1111-4111-8111-111111111111",
  username: "jamamam", recipient: address, amountUnits: String(BigInt((amount as { usd: string }).usd.replace(".", "")) * 100_000n),
  feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" });
const words = (tree: unknown) => allNodes(tree).map(node => text(node)).join(" | ");
const amountCard = (tree: unknown) => allNodes(tree).find(node => node.type === "AmountCard")!;
const reviewButton = (tree: unknown) => nodes(tree).find(node => isButton(node) && text(node) === "Review transfer")!;

test("XLM Send (the default) keeps its request exactly: an untagged stroops amount, and a confirm that names no asset", async () => {
  const screen = setup({ preview: false });
  screen.amount("5");
  await screen.click("Review transfer");
  await screen.click("Send");
  assert.equal(screen.log.prepares.length, 1);
  assert.deepEqual(screen.log.prepares[0], ["jamamam", "384615385", recipient]);
  assert.deepEqual(screen.log.confirms, [["11111111-1111-4111-8111-111111111111"]]);
  assert.match(words(screen.tree), /Testnet XLM/);
});

test("USDC Send needs no quote: exact dollars, a tagged USDC amount, and a review and receipt in $ that name no XLM", async () => {
  const screen = usdcScreen({}, { prepare: usdcPrepared, confirm: () => ({ ok: true, asset: "USDC", to: recipient, hash: "c".repeat(64),
    link: "https://stellar.expert/explorer/testnet/tx/test-usdc-receipt", amountUnits: "125000000" }) });
  // Available is exact dollars, floored to the cent; no CoinGecko state and no XLM equivalent, although the quote is unavailable.
  assert.match(text(amountCard(screen.tree).props.sub), /Available \$25\.00/);
  screen.amount("12.5");
  const sub = text(amountCard(screen.tree).props.sub);
  assert.doesNotMatch(sub, /CoinGecko|XLM|≈/);
  assert.doesNotMatch(words(screen.tree), /CoinGecko|valueless Testnet XLM/);
  assert.match(words(screen.tree), /Send Testnet USDC with no real value\. Review the amount/);
  assert.doesNotMatch(words(screen.tree), /XLM/);
  await screen.settle();
  assert.equal(reviewButton(screen.tree).props.disabled, false);
  await screen.click("Review transfer");
  // The server converts the canonical dollars itself; the screen never sends a quoted figure.
  assert.deepEqual(JSON.parse(JSON.stringify(screen.log.prepares)), [["jamamam", { asset: "USDC", usd: "12.50" }, recipient]]);
  const review = words(screen.tree);
  assert.match(review, /\$12\.50/);
  assert.match(review, /Amount \| \$12\.50 \(USDC\)/);
  // Owner decision (7 Dec 2026): a USDC user sees no XLM, so the review has no network-fee row.
  assert.doesNotMatch(review, /Maximum network fee|XLM/);
  assert.match(review, /\$25\.00 available/);
  await screen.click("Send");
  assert.deepEqual(screen.log.confirms, [["11111111-1111-4111-8111-111111111111", "USDC"]]);
  const receipt = words(screen.tree);
  assert.equal(nodes(screen.tree).find(node => node.type === "WalletReceipt")?.props.heading, "You sent $12.50 to @jamamam");
  assert.match(receipt, /Amount \| \$12\.50 \(USDC\)/);
  assert.doesNotMatch(receipt, /USD estimate at review|Maximum network fee|XLM/);
  // [C16] The share poster uses the list figure, never "12.5 USDC".
  assert.equal(allNodes(screen.tree).find(node => node.type === "TransferShareSheet")?.props.amount, "$12.50");
});

test("USDC Send on the form: the USDC limit in exact dollars, the fee line with no XLM (contact support), a trustline first; Review stays off", async () => {
  const cases: [SendProps, string, string][] = [
    [{ harnessUsdc: usdcLine("40000000") }, "balance", "More than your balance of $4.00."],
    [{ harnessUsdc: { trustline: false, authorized: false, availableUnits: "0" } }, "no_trustline", "Enable USDC for this wallet first."],
    [{ harnessUsdc: { trustline: true, authorized: false, availableUnits: "0" } }, "unauthorized", "Circle has not authorized this wallet's USDC."],
    // 0.05 XLM against the 0.1 XLM fee ceiling: the fee line, whatever the USDC amount.
    [{ harnessBalance: { ...xlmFee, availableStroops: "500000" } }, "fee",
      "Network fees are running low. Contact Salapi support."],
  ];
  for (const [props, reason, line] of cases) {
    const screen = usdcScreen(props);
    screen.amount("5");
    await screen.settle();
    const shown = allNodes(screen.tree).find(node => node.props["data-shortfall"] !== undefined);
    assert.equal(shown?.props["data-shortfall"], reason, reason);
    assert.equal(text(shown), line, reason);
    assert.equal(reviewButton(screen.tree).props.disabled, true, reason);
    await screen.click("Review transfer").catch(() => undefined);
    assert.equal(screen.log.prepares.length, 0, reason);
  }
  // A preset above the USDC available is off ($4.00 held: $2 is on, $5 is off); the fee never lowers the USDC limit.
  const presets = amountCard(usdcScreen({ harnessUsdc: usdcLine("40000000") }).tree).props.presets as { text: string; off: boolean }[];
  assert.deepEqual(Array.from(presets, preset => [preset.text, preset.off]), [["2", false], ["5", true], ["10", true], ["20", true]]);
  // Exactly the USDC held is sendable while XLM covers the fee.
  const exact = usdcScreen({ harnessUsdc: usdcLine("50000000") });
  exact.amount("5");
  await exact.settle();
  assert.equal(reviewButton(exact.tree).props.disabled, false);
  // Under $1, and $0.00, there is no amount to type: the Add money state.
  for (const [units, title] of [["9999999", "Your balance is under $1"], ["0", "Your wallet is empty"]]) {
    const screen = usdcScreen({ harnessUsdc: usdcLine(units) });
    assert.ok(nodes(screen.tree).some(node => node.type === "EmptyState" && node.props.title === title), title);
  }
  const small = usdcScreen();
  small.amount("0.99");
  assert.match(text(amountCard(small.tree).props.sub), /Enter \$1 or more\./);
  assert.equal(reviewButton(small.tree).props.disabled, true);
});

test("USDC Send server answers: a recipient without USDC under the username, the asset changed, an unconfirmed USDC balance, a mismatched review", async () => {
  const recipientShort = usdcScreen({}, { prepare: () => ({ ok: false, code: "usdc_shortfall", asset: "USDC", reason: "recipient_trustline",
    availableUnits: "250000000", xlmAvailableStroops: "100000000", feeStroops: "0", error: "@jamamam can't receive USDC yet." }) });
  recipientShort.amount("5");
  await recipientShort.click("Review transfer");
  assert.ok(nodes(recipientShort.tree).some(node => node.type === "FieldHint" && text(node) === "@jamamam can't receive USDC yet."));
  assert.equal(nodes(recipientShort.tree).some(node => node.props["aria-label"] === "Transfer review details"), false);
  assert.equal(recipientShort.log.confirms.length, 0);

  const changed = usdcScreen({}, { prepare: () => ({ ok: false, code: "send_asset_changed", asset: "XLM", error: "Send now uses Testnet XLM. Review again." }) });
  changed.amount("5");
  await changed.click("Review transfer");
  assert.ok(nodes(changed.tree).some(node => node.props.role === "alert" && text(node) === "Send now uses Testnet XLM. Review again."));
  // The page is drawn again on the server, in the asset Send uses now.
  assert.deepEqual(changed.calls.routes, ["refresh"]);

  const unconfirmed = usdcScreen({}, { prepare: () => ({ ok: false, code: "usdc_balance_unavailable", asset: "USDC",
    error: "Your USDC balance could not be confirmed. Nothing was prepared." }) });
  unconfirmed.amount("5");
  await unconfirmed.click("Review transfer");
  const note = allNodes(unconfirmed.tree).find(node => node.props["data-balance-unconfirmed"] !== undefined);
  assert.match(text(note), /Your USDC balance could not be confirmed\. Nothing was prepared\./);

  // [C9] A prepared transfer that is not the reviewed one is cancelled, never shown or confirmed: other units, or XLM.
  for (const prepare of [(amount: unknown, address: string) => ({ ...usdcPrepared(amount, address), amountUnits: "50000001" }),
    (_amount: unknown, address: string) => ({ ok: true, intentId: "11111111-1111-4111-8111-111111111111", username: "jamamam", recipient: address,
      amountStroops: "50000000", feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" })]) {
    const screen = usdcScreen({}, { prepare });
    screen.amount("5");
    await screen.click("Review transfer");
    assert.equal(screen.log.cancels, 1);
    assert.ok(nodes(screen.tree).some(node => node.props.role === "alert"
      && text(node) === "The prepared transfer does not match your review. Nothing was sent. Review it again."));
    assert.equal(nodes(screen.tree).some(node => isButton(node) && text(node) === "Send"), false);
    assert.equal(screen.log.confirms.length, 0);
  }
});

test("a USDC Send refused at submit goes back to the form with the reason: the USDC limit under the amount, the recipient under the username", async () => {
  const limit = usdcScreen({}, { prepare: usdcPrepared, confirm: () => ({ ok: false, code: "usdc_shortfall", asset: "USDC", reason: "balance",
    availableUnits: "12345678", xlmAvailableStroops: "100000000", feeStroops: "100", error: "That is more than your USDC balance of $1.23." }) });
  limit.amount("5");
  await limit.click("Review transfer");
  await limit.click("Send");
  const shown = allNodes(limit.tree).find(node => node.props["data-shortfall"] !== undefined);
  assert.equal(shown?.props["data-shortfall"], "balance");
  assert.equal(text(shown), "More than your balance of $1.23.");

  const gone = usdcScreen({}, { prepare: usdcPrepared, confirm: () => ({ ok: false, code: "usdc_shortfall", asset: "USDC", reason: "recipient_trustline",
    availableUnits: "250000000", xlmAvailableStroops: "100000000", feeStroops: "100", error: "@jamamam can't receive USDC yet." }) });
  gone.amount("5");
  await gone.click("Review transfer");
  await gone.click("Send");
  assert.ok(nodes(gone.tree).some(node => node.type === "FieldHint" && text(node) === "@jamamam can't receive USDC yet."));
});

test("a recipient whose USDC limit is full is named under the username, at Review and after a refused Send, never as a generic failure", async () => {
  const fullLine = "@jamamam can't receive that much USDC right now. Their USDC limit is full.";
  const full = { ok: false, code: "usdc_shortfall", asset: "USDC", reason: "recipient_line_full", availableUnits: "250000000",
    xlmAvailableStroops: "100000000", feeStroops: "100", error: fullLine };
  const atReview = usdcScreen({}, { prepare: () => full });
  atReview.amount("5");
  await atReview.click("Review transfer");
  assert.ok(nodes(atReview.tree).some(node => node.type === "FieldHint" && text(node) === fullLine));
  assert.equal(nodes(atReview.tree).some(node => node.props["aria-label"] === "Transfer review details"), false);
  assert.equal(atReview.log.confirms.length, 0);
  // Not an amount answer: nothing under the amount, and a smaller amount can be reviewed again.
  assert.equal(allNodes(atReview.tree).some(node => node.props["data-shortfall"] !== undefined), false);

  const afterSend = usdcScreen({}, { prepare: usdcPrepared, confirm: () => full });
  afterSend.amount("5");
  await afterSend.click("Review transfer");
  await afterSend.click("Send");
  assert.ok(nodes(afterSend.tree).some(node => node.type === "FieldHint" && text(node) === fullLine));
  assert.equal(nodes(afterSend.tree).some(node => node.props.role === "alert" && /did not accept|could not/i.test(text(node))), false);
});
