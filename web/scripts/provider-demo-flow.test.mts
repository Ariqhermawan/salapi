import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { CURRENCY, formatLocalAmount, localAmount, pesoFromLocal } from "../lib/ui/currency.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import type { Locale } from "../lib/i18n/config.ts";
import { accountCopy, accountText } from "../lib/i18n/revamp-account.ts";
import { requireWalletState } from "../lib/wallet-state.ts";

type Element = { type: string; props: Record<string, unknown> };
type Component = { default(props: Record<string, unknown>): Element | null };
const files = ["TopUpScreen", "WithdrawScreen"] as const;
const codes = Object.fromEntries(files.map(name => [name, ts.transpileModule(readFileSync(new URL(`../components/screens/${name}.tsx`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText]));

function nodes(value: unknown): Element[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Element;
  return [node, ...nodes(node.props.children)];
}

// Actual screen handlers run with isolated hooks. All action, storage and
// network boundaries fail closed; no browser or provider is contacted.
function setup(options: { locale?: Locale; preview?: boolean; screen: typeof files[number]; allowNavigation?: boolean; walletState?: () => Promise<{ ok: false; error: string } | { address: string; pesos: number; nativeStroops: string }> }) {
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
  const component = {} as Component;
  const wallet = Object.freeze({ ...PREVIEW_WALLET });
  const icons = new Proxy({}, { get: () => () => null });
  runInNewContext(codes[options.screen], {
    exports: component, fetch: forbidden("network"), XMLHttpRequest: forbidden("network"), WebSocket: forbidden("network"),
    sessionStorage: storage, localStorage: storage, window: { fetch: forbidden("network"), sessionStorage: storage, localStorage: storage }, navigator: { sendBeacon: forbidden("network") },
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "react") return {
        useState(initial: unknown) { const index = cursor++; if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial; return [state[index], (value: unknown) => { state[index] = typeof value === "function" ? value(state[index]) : value; }]; },
        useRef(initial: unknown) { const index = cursor++; if (!(index in state)) state[index] = { current: initial }; return state[index]; },
        useEffect(effect: () => void) { if (!effectsRan) effect(); },
        useTransition: () => [false, (callback: () => Promise<unknown>) => transitions.push(callback())],
      };
      if (name === "next/link") return { default: "Link" };
      if (name === "next/navigation") return { useRouter: () => ({ push: navigate, replace: navigate, back: forbidden("navigation") }) };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: options.locale ?? "en", currency: "tl", t: (key: string) => key }) };
      if (name === "@/lib/i18n/revamp-account") return { accountCopy, accountText };
      if (["./PrototypeTopUpScreen", "./PrototypeTopUpFlowScreen", "./UsdcFaucetScreen", "./PrototypeWithdrawScreen", "./UsdcWithdrawScreen"].includes(name)) return { default: (props: Record<string, unknown>) => jsx(name.slice(2), props) };
      if (name === "@/components/ui/kit") return { T: {}, Ico: icons, AppBar: "AppBar", IconButton: "IconButton", Card: "Card", Row: "Row", Btn: "Btn", Chip: "Chip", Money: "Money", PoweredByStellar: "PoweredByStellar" };
      if (name === "@/components/ui/SuccessMotion") return { default: (props: Record<string, unknown>) => jsx("SuccessMotion", { ...props, children: [props.title, props.children] }) };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => forbidden("navigation") };
      if (name === "@/lib/local-preview") return { isLocalPreview: preview, PREVIEW_WALLET: wallet };
      if (name === "@/lib/ui/currency") return { CURRENCY, formatLocalAmount, localAmount, pesoFromLocal };
      // Top up keeps `/topup?next=…` through its own steps (src/lib/comeBack.ts); only the path check is used here.
      if (name === "@/lib/ui/come-back") return { comeBackPath: (value: string | null | undefined) => typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : null };
      if (name === "@/lib/wallet-state") return { requireWalletState };
      if (name === "@/app/actions") return { walletState: options.walletState ? () => { calls.walletReads++; return options.walletState!(); } : forbidden("action"), topUpSandbox: forbidden("action"), withdrawSandbox: forbidden("action") };
      if (name.endsWith(".module.css")) return { default: {} };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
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
