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
function setup(options: { preview?: boolean; storageUnavailable?: boolean; handle?: string | null } = {}) {
  const preview = options.preview ?? true;
  const storage = new Map<string, string>();
  const calls = { writes: 0, records: 0, lookups: 0, transfers: 0, routes: [] as string[] };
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
      if (name === "react") return {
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
      if (name === "next/navigation") return { useRouter: () => ({ push(path: string) { calls.routes.push(path); } }) };
      if (name === "@/components/I18nProvider") return { useT: () => ({ currency: "tl", t: (key: string) => key }) };
      if (name === "@/components/ui/kit") return { ...ui, T: {}, Ico: icons };
      if (name === "@/components/ui/SuccessMotion") return { default: "SuccessMotion" };
      if (name === "@/components/ui/TransferMotion") return { default: "TransferMotion" };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name === "@/components/AvailableWalletBalance") return { __esModule: true, default: () => null };
      if (name === "@/lib/ui/currency") return { CURRENCY, formatLocalAmount, pesoFromLocal };
      if (name === "@/lib/format-stroops") return stroops;
      if (name === "@/lib/money") return money;
      if (name === "@/lib/market-prices") return market;
      if (name === "@/components/MarketPricesProvider") return {
        useMarketPrices: () => ({ prices: preview
          ? { status: "unavailable", source: "CoinGecko", reason: "preview" }
          : { status: "fresh", source: "CoinGecko", fetchedAt: Math.floor(Date.now() / 1000), assets: {
            xlm: { prices: { usd: 0.13, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: Math.floor(Date.now() / 1000) },
            usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: Math.floor(Date.now() / 1000) },
          } } }),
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
        prepareUsernameSend: async (_name: string, amountStroops: string, address: string) => ({
          ok: true, intentId: "11111111-1111-4111-8111-111111111111", username: "jamamam",
          recipient: address, amountStroops, feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z",
        }),
        confirmUsernameSend: async () => {
          assert.equal(preview, false, "A local confirmation must never invoke a transfer");
          calls.transfers++;
          return { ok: true, to: recipient, amountStroops: "153846153", link: "https://stellar.expert/explorer/testnet/tx/test-server-receipt" };
        },
        cancelUsernameSend: async () => ({ ok: true }),
      };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  const render = () => { cursor = 0; return component.default({ initialTo: "jamamam" }); };
  let tree = render();
  for (const effect of effects.splice(0)) effect();
  tree = render();
  const settle = async () => { while (transitions.length) await Promise.all(transitions.splice(0)); await new Promise(resolve => setImmediate(resolve)); tree = render(); };
  return {
    calls, storage,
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
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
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
