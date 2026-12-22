import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import type { Locale } from "../lib/i18n/config.ts";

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
