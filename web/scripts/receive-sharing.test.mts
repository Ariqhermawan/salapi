import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { StrKey } from "@stellar/stellar-sdk";
import { receiveDestination, receiveShareData } from "../lib/receive.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import { receiveCopy } from "../lib/i18n/receive.ts";
import { usdcDepositCopy } from "../lib/i18n/usdc-deposit.ts";
import { moneyCopy, moneyMessage } from "../lib/i18n/revamp-money.ts";
import { walletCopy, walletMessage } from "../lib/i18n/wallet-parity.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import type { AccountDetailsResult } from "../lib/account-details.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const otherAddress = "GAVWJIZ45MHV2KWBHNBBB7YHU5CPTIDD3YONC4ZNP7IGE6Z3C777OV4H";
const account = (handle: string | null = "fixture_user", id = ownerId, publicKey: string | null = address, identityUnavailable = false): AccountDetailsResult => ({ ok: true,
  account: { ownerId: id, email: "private@example.invalid", address: publicKey, handle, identityUnavailable } });
const usdcModule = {} as { STELLAR_TESTNET_USDC: { issuer: string }; usdcPaymentRequestUri(address: string): string };
runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/usdc.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: usdcModule, URLSearchParams, require(name: string) {
  if (name === "./wallet-activity") return { USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
  if (instantTapStub(name)) return instantTapStub(name);
  throw Error(`Unexpected USDC helper dependency ${name}`);
} });
const { STELLAR_TESTNET_USDC, usdcPaymentRequestUri } = usdcModule;
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function flush() { for (let n = 0; n < 12; n++) await Promise.resolve(); }
type Effect = { deps: readonly unknown[]; callback: () => void | (() => void); cleanup?: () => void };
type AuthListener = (event: string, session: { user: { id: string } } | null) => void;
type Share = (data: ShareData) => Promise<void>;

// Execute the actual screen handlers/effects and render returned JSX through
// React. Auth, server reads and browser APIs alone are isolated fixtures.
function setup(options: { locale?: Locale; configured?: boolean; localPreview?: boolean; share?: Share; copy?: (value: string) => Promise<void>; trustlineEnabled?: boolean; trustlineAuthorizationBlocked?: boolean; trustlineSetupReady?: boolean; usdcState?: Record<string, unknown>; usdcViewer?: boolean } = {}) {
  const locale = options.locale ?? "en";
  const cells: unknown[] = [];
  const effects = new Map<number, Effect>();
  const scheduled = new Map<number, Effect>();
  const reads: { owner: string; result: ReturnType<typeof deferred<AccountDetailsResult>> }[] = [];
  const user = deferred<{ data: { user: { id: string } | null }; error: { name: string } | null }>();
  const calls = { shares: [] as ShareData[], copies: [] as string[], focuses: [] as string[], auth: 0, unsubscribed: 0, usdcReads: 0, navigations: [] as string[] };
  let trustlineEnabled = options.trustlineEnabled ?? true;
  let activeAddress = address;
  let receiveActions: { receiveWalletState(owner: string): Promise<{ details: AccountDetailsResult; usdc: unknown }>; [action: string]: unknown } | null = null;
  let listener: AuthListener = () => {};
  let cursor = 0;
  const hooks = {
    useState(initial: unknown) {
      const n = cursor++;
      if (!(n in cells)) cells[n] = typeof initial === "function" ? initial() : initial;
      return [cells[n], (value: unknown) => { cells[n] = typeof value === "function" ? value(cells[n]) : value; }];
    },
    useRef(initial: unknown) { const n = cursor++; return cells[n] ?? (cells[n] = { current: initial }); },
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++;
      const previous = effects.get(n);
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) scheduled.set(n, { callback, deps });
    },
  };
  const translated = (key: string) => key.split(".").reduce<unknown>((current, part) => current && typeof current === "object"
    ? (current as Record<string, unknown>)[part] : undefined, DICTS[locale]) as string;
  const source = ts.transpileModule(readFileSync(new URL("../components/screens/ReceiveScreen.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const Screen = {} as { default: () => React.ReactElement };
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  runInNewContext(source, { exports: Screen, Promise, URL, DOMException, queueMicrotask,
    window: { location: { origin: "http://localhost:3000" } },
    document: { getElementById(id: string) { return { focus() { calls.focuses.push(id); } }; } },
    setTimeout(callback: () => void) { const timer = ++nextTimer; timers.set(timer, callback); return timer; },
    clearTimeout(timer: number) { timers.delete(timer); },
    navigator: {
      ...(options.share ? { async share(data: ShareData) { calls.shares.push(data); await options.share!(data); } } : {}),
      clipboard: { async writeText(value: string) { calls.copies.push(value); await options.copy?.(value); } },
    },
    require(name: string) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/link") return { __esModule: true, default: (props: { href: string; children: React.ReactNode }) => React.createElement("a", { href: props.href }, props.children) };
      if (name === "next/image") return { __esModule: true, default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => React.createElement("img", props) };
      if (name === "qrcode.react") return {
        QRCodeSVG: (props: { value: string }) => React.createElement("svg", { "data-qr-value": props.value }),
        QRCodeCanvas: (props: { value: string }) => React.createElement("canvas", { "data-qr-canvas": props.value }),
      };
      if (name === "@/app/usdc-wallet-actions") {
        const walletUsdcState = async () => {
          calls.usdcReads++;
          if (options.usdcState) return options.usdcState;
          return { ok: true as const, address: activeAddress, trustlineEnabled, trustlineAuthorizationBlocked: options.trustlineAuthorizationBlocked ?? false, balance: "12.5", balanceUnits: "125000000", networkFeeReady: true, trustlineSetupReady: options.trustlineSetupReady ?? true, withdrawalAvailable: true, withdrawalUnavailable: "", withdrawalFeeUnits: "2500000" };
        };
        return receiveActions = {
          walletUsdcState,
          // The server action reads both side by side; here the account read is the test's deferred, and the USDC state
          // is answered once the account names a wallet, as the action returns it.
          async receiveWalletState(owner: string) {
            const result = deferred<AccountDetailsResult>(); reads.push({ owner, result });
            const details = await result.promise;
            if (!details.ok || !details.account.address) return { details, usdc: null };
            activeAddress = details.account.address;
            return { details, usdc: await walletUsdcState() };
          },
          enableWalletUsdc: async () => { trustlineEnabled = true; return { ok: true as const, alreadyEnabled: false as const }; },
        };
      }
      // The screen's GET (app/api/account/receive) answers what the action answers, as the route wraps it.
      if (name === "@/lib/ui/private-read") return { readReceiveState: async (owner: string) => {
        const { details, usdc } = await receiveActions!.receiveWalletState(owner);
        return details.ok ? { ok: true, ownerId: details.account.ownerId, details, usdc } : { ok: false, code: details.code };
      } };
      if (name === "@/lib/supabase/env") return { supabaseConfigured: () => options.configured ?? true };
      if (name === "@/lib/supabase/client") return { createSupabaseBrowser() { calls.auth++; return { auth: {
        getUser: () => user.promise,
        onAuthStateChange(callback: AuthListener) { listener = callback; return { data: { subscription: { unsubscribe() { calls.unsubscribed++; } } } }; },
      } }; } };
      if (name === "@/lib/receive") return { receiveDestination, receiveShareData };
      if (name === "@/lib/receive-poster") return { drawReceivePoster: async () => null };
      if (name === "@/components/XlmDisplayProvider") return { useXlmDollarsOnly: () => options.usdcViewer ?? false };
      if (name === "@/lib/i18n/receive") return { receiveCopy };
      if (name === "@/lib/i18n/usdc-deposit") return { usdcDepositCopy };
      if (name === "@/lib/usdc") return { STELLAR_TESTNET_USDC, usdcPaymentRequestUri };
      if (name === "@/lib/i18n/revamp-money") return { moneyCopy, moneyMessage };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale, t: translated }) };
      if (name === "./PrototypeDoodle") return { __esModule: true, default: () => null };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name === "@/lib/local-preview") return { isLocalPreview: options.localPreview ?? false, localPreviewUsername: () => null, PREVIEW_WALLET };
      if (name === "next/navigation") return { useRouter: () => ({ replace(path: string) { calls.navigations.push(path); }, push(path: string) { calls.navigations.push(path); } }) };
      if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
      if (name === "@/lib/i18n/wallet-parity") return { walletCopy, walletMessage };
      if (name === "@/components/wallet/WalletKit") return {
        walletStyles: new Proxy({}, { get: (_target, key) => String(key) }),
        WalletHeader: (props: { title: string; backLabel: string; right?: React.ReactNode }) => React.createElement("header", {}, React.createElement("button", { "aria-label": props.backLabel }), React.createElement("h1", {}, props.title), props.right),
        Card: (props: { children: React.ReactNode }) => React.createElement("div", {}, props.children),
        CtaBar: (props: { children: React.ReactNode }) => React.createElement("div", { "data-cta": "" }, props.children),
        Doodle: () => null,
        SwapIcon: () => null,
        StepsList: (props: { items: string[] }) => React.createElement("ol", {}, props.items.map(item => React.createElement("li", { key: item }, item))),
        WalletButton: (props: { children: React.ReactNode; disabled?: boolean; busy?: boolean; onClick?: () => void }) => React.createElement("button", { disabled: props.disabled || props.busy, onClick: props.onClick }, props.children),
        WalletSheet: (props: { open: boolean; title: string; children: React.ReactNode }) => props.open ? React.createElement("dialog", { open: true }, React.createElement("h2", {}, props.title), props.children) : null,
      };
      // The web version (two sides on a computer) is off here: Receive draws its phone layout.
      if (name === "@/components/web/WebMoneyPanel") return { useWebSides: () => ({ web: false, root: { className: "screen" } }) };
      if (name.endsWith(".module.css")) return {};
      if (instantTapStub(name)) return instantTapStub(name);
      throw Error(`Unexpected Receive dependency ${name}`);
    },
  });
  function render() {
    cursor = 0;
    const tree = Screen.default();
    for (const [n, effect] of scheduled) { effects.get(n)?.cleanup?.(); effect.cleanup = effect.callback() ?? undefined; effects.set(n, effect); }
    scheduled.clear();
    return tree;
  }
  function nodes(node: React.ReactNode): React.ReactElement<Record<string, unknown>>[] {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!React.isValidElement<Record<string, unknown>>(node)) return [];
    // A header's right slot (Receive's "?") is a prop, not a child.
    return [node, ...nodes(node.props.children as React.ReactNode), ...nodes(node.props.right as React.ReactNode)];
  }
  function text(node: React.ReactNode): string {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(text).join("");
    return React.isValidElement<Record<string, unknown>>(node) ? text(node.props.children as React.ReactNode) : "";
  }
  function button(label: string) { return nodes(render()).find(node => node.props.children === label && typeof node.props.onClick === "function"); }
  function shareButton() { const button = nodes(render()).find(node => node.props.onClick && text(node.props.children as React.ReactNode) === walletCopy(locale)("Share")); assert.ok(button); return button; }
  async function openGuidance() {
    // Receive C4: the header's (?) opens "Before you send".
    const button = nodes(render()).find(node => node.type === "button" && node.props["aria-label"] === usdcDepositCopy(locale).stepsTitle);
    assert.ok(button, "verified Receive screen should offer the safety guidance sheet");
    (button.props.onClick as () => void)();
    return render();
  }
  async function copyMainAddress() {
    const button = nodes(render()).find(node => node.type === "button" && node.props["aria-label"] === usdcDepositCopy(locale).copy);
    assert.ok(button, "Receive screen should copy the verified full address");
    await (button.props.onClick as () => Promise<void>)();
  }
  function selectMemo() {
    const tab = nodes(render()).find(node => node.props.role === "tab" && node.props.children === usdcDepositCopy(locale).memoTab);
    assert.ok(tab, "Receive screen should expose the memo code tab");
    (tab.props.onClick as () => void)();
    return render();
  }
  function selectedTab(label: string) {
    const tab = nodes(render()).find(node => node.props.role === "tab" && node.props.children === label);
    assert.ok(tab, `Receive screen should render the ${label} tab`);
    return tab.props["aria-selected"];
  }
  function pressTabKey(label: string, key: string) {
    const tab = nodes(render()).find(node => node.props.role === "tab" && node.props.children === label);
    assert.ok(tab);
    (tab.props.onKeyDown as (event: { key: string; preventDefault(): void }) => void)({ key, preventDefault() {} });
  }
  return { render, reads, user, calls, html: () => renderToStaticMarkup(render()), shareButton, button, nodes,
    openGuidance,
    copyMainAddress,
    selectMemo,
    selectedTab,
    pressTabKey,
    async share() { const button = shareButton(); assert.ok(!button.props.disabled); await (button.props.onClick as () => Promise<void>)(); },
    auth(event: string, id: string | null) { listener(event, id ? { user: { id } } : null); },
    timers,
    cleanup() { for (const effect of effects.values()) effect.cleanup?.(); },
  };
}
async function ready(h: ReturnType<typeof setup>, value = account()) {
  h.render(); h.user.resolve({ data: { user: { id: ownerId } }, error: null }); await flush();
  assert.equal(h.reads[0].owner, ownerId); h.reads[0].result.resolve(value); await flush();
}

test("username builds a valid Send URL; public address is QR/copy text and never a share URL", () => {
  assert.equal(StrKey.isValidEd25519PublicKey(address), true);
  const handle = receiveDestination(address, "fixture_user", "https://salapi.app");
  assert.deepEqual(handle, { kind: "username", value: "https://salapi.app/send?to=fixture_user", display: "@fixture_user" });
  assert.deepEqual(receiveShareData(handle!, "Circle-issued Testnet USDC"), { title: "Salapi", text: "Circle-issued Testnet USDC", url: handle!.value });
  const raw = receiveDestination(address, null, "https://salapi.app");
  assert.deepEqual(raw, { kind: "address", value: address, display: address });
  assert.deepEqual(receiveShareData(raw!, "Circle-issued Testnet USDC"), { title: "Salapi", text: `Circle-issued Testnet USDC\n${address}` });
  assert.equal("url" in receiveShareData(raw!, "Circle-issued Testnet USDC"), false);
  assert.equal(receiveDestination(null, "fixture_user", "https://salapi.app"), null);
  for (const invalid of ["", "not-an-address", "S" + "A".repeat(55)]) assert.equal(receiveDestination(invalid, "fixture_user", "https://salapi.app"), null);
  assert.equal(receiveDestination(address, "bad?handle", "https://salapi.app")?.kind, "address");
  assert.equal(receiveDestination(address, "fixture_user", "javascript:alert(1)"), null);
});

test("USDC payment QR binds only Circle-issued Testnet USDC and a verified destination", () => {
  const uri = new URL(usdcPaymentRequestUri(address));
  assert.equal(uri.protocol, "web+stellar:"); assert.equal(uri.pathname, "pay");
  assert.equal(uri.searchParams.get("destination"), address);
  assert.equal(uri.searchParams.get("asset_code"), "USDC");
  assert.equal(uri.searchParams.get("asset_issuer"), STELLAR_TESTNET_USDC.issuer);
  assert.equal(uri.searchParams.get("network_passphrase"), "Test SDF Network ; September 2015");
  assert.deepEqual([...uri.searchParams.keys()].sort(), ["asset_code", "asset_issuer", "destination", "network_passphrase"]);
});

for (const locale of LOCALES) {
  test(`${locale}: the plain-address QR, @username and full address use the verified wallet identity`, async () => {
    const h = setup({ locale, share: async () => {} }); await ready(h); const html = h.html();
    // Receive49.tsx 73: the code holds the address itself, so native XLM and USDC senders scan the same code.
    assert.ok(html.includes(`data-qr-value="${address}"`));
    assert.doesNotMatch(html, /web\+stellar:pay/);
    assert.ok(html.includes("@fixture_user"));
    // Receive C4: the address as it is, in two lines of 28, under a caption that names USDC and Stellar (owner: USDC only).
    assert.ok(html.includes(`>${address.slice(0, 28)}<`));
    assert.ok(html.includes(`>${address.slice(28)}<`));
    assert.ok(html.includes(usdcDepositCopy(locale).addressCaption));
    assert.ok(html.includes(walletCopy(locale)("Send only XLM or USDC on Stellar Testnet to this address.")));
    assert.ok(html.includes(usdcDepositCopy(locale).deposit));
    for (const line of [usdcDepositCopy(locale).testnetPill, usdcDepositCopy(locale).fromWallet, usdcDepositCopy(locale).warnBody, usdcDepositCopy(locale).onSalapi]) assert.ok(html.includes(line), line);
    assert.doesNotMatch(html, /private@example|peso/i); await h.copyMainAddress();
    assert.deepEqual(h.calls.copies, [address]); assert.deepEqual(h.calls.shares, []); h.cleanup();
  });
  test(`${locale}: verified Receive opens the localized pre-send safety sheet`, async () => {
    const h = setup({ locale }); await ready(h);
    await h.openGuidance();
    const copy = usdcDepositCopy(locale);
    const html = h.html();
    assert.match(html, /<dialog/);
    for (const line of [copy.stepsTitle, copy.step1, copy.memoHint, copy.step2, copy.step3, copy.inactive, copy.gotIt]) assert.ok(html.includes(line));
    assert.doesNotMatch(html, /<details/);
    h.cleanup();
  });
  test(`${locale}: a wallet without its @username claims one first and comes back to Receive`, async () => {
    const h = setup({ locale, share: async () => {} }); await ready(h, account(null)); const html = h.html();
    assert.deepEqual(h.calls.navigations, ["/username?next=/receive"]);
    assert.doesNotMatch(html, /data-qr-value/); assert.equal(h.shareButton().props.disabled, true); h.cleanup();
  });
  test(`${locale}: an unreadable username still shares the verified address by poster and copy`, async () => {
    const h = setup({ locale, share: async () => {} }); await ready(h, account(null, ownerId, address, true)); const html = h.html();
    assert.deepEqual(h.calls.navigations, []);
    assert.ok(html.includes(`>${address.slice(0, 28)}<`)); assert.ok(html.includes(receiveCopy(locale).addressHint));
    assert.ok(html.includes(`data-qr-value="${address}"`));
    assert.doesNotMatch(html, /send\?to=|salapi\.app\/[A-Z2-7]{56}/); await h.share();
    const posterHtml = h.html();
    assert.match(posterHtml, /<dialog/);
    assert.ok(posterHtml.includes(receiveCopy(locale).sharePoster));
    assert.ok(posterHtml.includes(receiveCopy(locale).copyAddress));
    assert.deepEqual(h.calls.shares, []); h.cleanup();
  });
}

test("address copy shows its copied state for a named and an unnamed wallet", async () => {
  for (const value of [account(), account(null, ownerId, address, true)]) {
    const h = setup(); await ready(h, value);
    await h.copyMainAddress();
    assert.deepEqual(h.calls.copies, [address]);
    assert.ok(h.html().includes("Copied")); h.cleanup();
  }
});
test("address copy uses the exact verified wallet key; the Memo tab offers the @username as an optional memo", async () => {
  const h = setup(); await ready(h);
  assert.equal(h.selectedTab(usdcDepositCopy("en").addressTab), true);
  await h.copyMainAddress();
  assert.deepEqual(h.calls.copies, [address]);
  h.selectMemo();
  const html = h.html();
  assert.equal(h.selectedTab(usdcDepositCopy("en").memoTab), true);
  // The memo's QR and copy hold the username only, never the address.
  assert.ok(html.includes('data-qr-value="fixture_user"'));
  assert.ok(!html.includes(`data-qr-value="${address}"`));
  assert.ok(html.includes(usdcDepositCopy("en").memoCaption));
  const copyMemo = h.nodes(h.render()).find(node => node.type === "button" && node.props["aria-label"] === "Copy memo");
  assert.ok(copyMemo); await (copyMemo.props.onClick as () => Promise<void>)();
  assert.deepEqual(h.calls.copies, [address, "fixture_user"]);
  h.cleanup();
});
test("a wallet without a readable username gets no fake memo QR or copy value", async () => {
  const h = setup(); await ready(h, account(null, ownerId, address, true));
  h.selectMemo();
  const html = h.html();
  assert.ok(html.includes(usdcDepositCopy("en").memoHint));
  assert.doesNotMatch(html, /data-qr-value/);
  assert.doesNotMatch(html, /aria-label="Copy memo"/);
  h.cleanup();
});
test("the Receive code tabs follow keyboard arrow and Home navigation", async () => {
  const h = setup(); await ready(h);
  h.pressTabKey(usdcDepositCopy("en").addressTab, "ArrowRight");
  assert.equal(h.selectedTab(usdcDepositCopy("en").memoTab), true);
  assert.deepEqual(h.calls.focuses, ["receive-tab-memo"]);
  h.pressTabKey(usdcDepositCopy("en").memoTab, "Home");
  assert.equal(h.selectedTab(usdcDepositCopy("en").addressTab), true);
  assert.deepEqual(h.calls.focuses, ["receive-tab-memo", "receive-tab-address"]);
  h.cleanup();
});
test("local preview QR holds the example wallet address and warns against deposits", () => {
  const h = setup({ localPreview: true });
  const html = h.html();
  assert.ok(html.includes(`data-qr-value="${PREVIEW_WALLET.address}"`));
  assert.ok(html.includes(usdcDepositCopy("en").previewTitle));
  assert.ok(html.includes(usdcDepositCopy("en").previewBody));
  assert.doesNotMatch(html, /send\?to=/);
  assert.equal(h.reads.length, 0);
  h.cleanup();
});
test("Receive shows the address QR before USDC is enabled and keeps Enable USDC as its own card", async () => {
  const h = setup({ trustlineEnabled: false }); await ready(h);
  let html = h.html();
  // Native XLM needs no trustline: the address, its QR and Share are there from the start.
  assert.ok(html.includes(`data-qr-value="${address}"`));
  assert.equal(h.shareButton().props.disabled, false);
  assert.ok(html.includes(walletCopy("en")("Send only XLM on Stellar Testnet to this address. Enable USDC below to receive USDC.")));
  assert.doesNotMatch(html, /web\+stellar:pay/);
  const enable = h.button(usdcDepositCopy("en").enable);
  assert.ok(enable, html); (enable.props.onClick as () => void)(); await flush();
  html = h.html();
  assert.ok(html.includes(`data-qr-value="${address}"`));
  assert.equal(h.button(usdcDepositCopy("en").enable), undefined);
  assert.ok(html.includes(walletCopy("en")("Send only XLM or USDC on Stellar Testnet to this address.")));
  h.cleanup();
});
test("Receive trustline setup stays disabled when Horizon reserve and fee checks fail", async () => {
  const h = setup({ trustlineEnabled: false, trustlineSetupReady: false }); await ready(h);
  const html = h.html();
  assert.doesNotMatch(html, /web\+stellar:pay/);
  assert.ok(html.includes("More Testnet balance is required"));
  const enable = h.button(usdcDepositCopy("en").enable);
  assert.ok(enable, html); assert.equal(enable.props.disabled, true); h.cleanup();
});
test("Receive blocks unauthorized USDC trustlines without offering impossible setup, and keeps the XLM address", async () => {
  const h = setup({ trustlineEnabled: false, trustlineAuthorizationBlocked: true }); await ready(h);
  const html = h.html();
  assert.doesNotMatch(html, /web\+stellar:pay/);
  assert.ok(html.includes(`data-qr-value="${address}"`));
  assert.ok(html.includes(walletCopy("en")("Send only XLM on Stellar Testnet to this address.")));
  assert.ok(html.includes(usdcDepositCopy("en").authorizationBlocked));
  assert.equal(h.button(usdcDepositCopy("en").enable), undefined);
  h.cleanup();
});
test("poster sharing waits for its picture and never shares a guessed destination", async () => {
  const h = setup({ share: async () => { throw new DOMException("Unsupported", "NotSupportedError"); } });
  await ready(h); await h.share();
  const html = h.html();
  assert.match(html, /<dialog/);
  assert.ok(html.includes(receiveCopy("en").copyUsername)); assert.ok(html.includes(receiveCopy("en").copyAddress));
  assert.deepEqual(h.calls.shares, []); assert.deepEqual(h.calls.copies, []); h.cleanup();
});
test("clipboard failure renders an honest localized alert without claiming success", async () => {
  const h = setup({ locale: "id", copy: async () => { throw Error("Denied"); } }); await ready(h); await h.copyMainAddress();
  assert.ok(h.html().includes(walletCopy("id")("Couldn’t copy the address"))); assert.doesNotMatch(h.html(), /Berbagi tidak tersedia/);
  assert.match(h.html(), /role="alert"/); assert.equal(h.timers.size, 0); h.cleanup();
});
test("guests and unconfigured sessions have no wallet read, QR or enabled share and preserve sign-in return path", async () => {
  for (const configured of [true, false]) {
    const h = setup({ configured }); h.render(); h.user.resolve({ data: { user: null }, error: null }); await flush();
    const html = h.html(); assert.ok(html.includes(receiveCopy("en").guest)); assert.match(html, /href="\/signin\?next=%2Freceive"/);
    assert.doesNotMatch(html, /data-qr-value|fixture_user|private@example/); assert.equal(h.shareButton().props.disabled, true); assert.equal(h.reads.length, 0); h.cleanup();
  }
});
test("unavailable auth and wallet reads never invent a guest or a public receive destination", async () => {
  const auth = setup(); auth.render(); auth.user.resolve({ data: { user: null }, error: { name: "NetworkError" } }); await flush();
  assert.match(auth.html(), /role="alert"/); assert.ok(!auth.html().includes(receiveCopy("en").guest)); assert.equal(auth.reads.length, 0); auth.cleanup();
  for (const result of [{ ok: false, code: "unavailable" }, account("fixture_user", otherId), account(null, ownerId, "bad-address")] as AccountDetailsResult[]) {
    const h = setup(); await ready(h, result); assert.match(h.html(), /role="alert"/); assert.doesNotMatch(h.html(), /data-qr-value|fixture_user/); assert.equal(h.shareButton().props.disabled, true); h.cleanup();
  }
});
test("a verified owner without a saved wallet sees preparation guidance and no fabricated destination", async () => {
  const h = setup(); await ready(h, account(null, ownerId, null)); assert.ok(h.html().includes(receiveCopy("en").noWallet));
  assert.doesNotMatch(h.html(), /data-qr-value/); assert.equal(h.shareButton().props.disabled, true); assert.deepEqual(h.calls.navigations, []); h.cleanup();
});
test("sign-out and account switch immediately erase the old destination and ignore old reads", async () => {
  const h = setup(); h.render(); h.user.resolve({ data: { user: { id: ownerId } }, error: null }); await flush();
  h.auth("SIGNED_IN", otherId); assert.doesNotMatch(h.html(), /data-qr-value|fixture_user/); await flush();
  assert.equal(h.reads[1].owner, otherId); h.reads[0].result.resolve(account()); await flush(); assert.doesNotMatch(h.html(), /fixture_user/);
  h.reads[1].result.resolve(account("second_user", otherId, otherAddress)); await flush(); assert.match(h.html(), /second_user/);
  h.auth("SIGNED_OUT", null); assert.doesNotMatch(h.html(), /data-qr-value|second_user/); assert.equal(h.shareButton().props.disabled, true); h.cleanup();
});
test("late initial auth and unmounted reads do not restore a previous wallet", async () => {
  const h = setup(); h.render(); h.auth("SIGNED_OUT", null); h.user.resolve({ data: { user: { id: ownerId } }, error: null }); await flush();
  assert.equal(h.reads.length, 0); assert.ok(h.html().includes(receiveCopy("en").guest)); h.cleanup();
  const pending = setup(); pending.render(); pending.user.resolve({ data: { user: { id: ownerId } }, error: null }); await flush(); pending.cleanup();
  pending.reads[0].result.resolve(account()); await flush(); assert.doesNotMatch(pending.html(), /data-qr-value|fixture_user/); assert.equal(pending.calls.unsubscribed, 1);
});
test("an account switch during copying prevents stale copied state or error", async () => {
  const failed = deferred<void>(); const h = setup({ copy: () => failed.promise }); await ready(h);
  const attempt = h.copyMainAddress(); h.auth("SIGNED_OUT", null); failed.reject(Error("Denied")); await attempt;
  assert.equal(h.timers.size, 0); assert.doesNotMatch(h.html(), /Copied|fixture_user|role="alert"/); h.cleanup();
  const copied = deferred<void>(); const h2 = setup({ copy: () => copied.promise }); await ready(h2); const copyAttempt = h2.copyMainAddress();
  h2.auth("SIGNED_OUT", null); copied.resolve(); await copyAttempt; assert.doesNotMatch(h2.html(), /Copied|fixture_user/); assert.equal(h2.timers.size, 0); h2.cleanup();
});

for (const locale of LOCALES) test(`${locale}: a saved wallet Horizon has not activated still shows its own address, with the way to set it up`, async () => {
  const h = setup({ locale, share: async () => {}, usdcState: { ok: false, code: "wallet-not-ready", error: "Your Testnet wallet is not active yet." } });
  await ready(h); const html = h.html(); const w = walletCopy(locale);
  assert.ok(html.includes(`data-qr-value="${address}"`));
  assert.ok(html.includes(`>${address.slice(0, 28)}<`));
  assert.ok(html.includes(w("This wallet is not active on Stellar Testnet yet. Finish wallet setup before sharing this address.")));
  assert.match(html, /href="\/wallet\/setup\?next=%2Freceive"/);
  assert.ok(html.includes(w("Finish wallet setup")));
  // Not shared until it is active, and no USDC setup is offered for an account Horizon does not know.
  assert.equal(h.shareButton().props.disabled, true);
  assert.equal(h.button(usdcDepositCopy(locale).enable), undefined);
  assert.doesNotMatch(html, /role="alert"/);
  h.cleanup();
});
for (const locale of LOCALES) test(`${locale}: a balance that could not be read leaves the address, its code, Copy and Share, and can be read again`, async () => {
  const unread = { ok: false, code: "unavailable", error: "The Testnet USDC balance is unavailable. Retry before sending or withdrawing." };
  const options: Parameters<typeof setup>[0] = { locale, usdcState: unread };
  const h = setup(options); await ready(h); const line = receiveCopy(locale).usdcUnread, again = walletCopy(locale)("Try again");
  const shown = () => { const html = h.html(); assert.ok(html.includes(`data-qr-value="${address}"`)); assert.ok(html.includes(`>${address.slice(0, 28)}<`)); return html; };
  assert.match(line, /USDC/); // the read that failed is also what tells whether this wallet takes USDC
  assert.ok(shown().includes(line)); assert.doesNotMatch(h.html(), /role="alert"/);
  assert.equal(h.shareButton().props.disabled, false);
  await h.copyMainAddress(); assert.deepEqual(h.calls.copies, [address]);
  // Still nothing, then an answer: the address never leaves the screen.
  (h.button(again)!.props.onClick as () => void)(); assert.equal(h.button(again)!.props.disabled, true); shown(); await flush();
  assert.ok(shown().includes(line)); assert.equal(h.button(again)!.props.disabled, false);
  options.usdcState = undefined;
  (h.button(again)!.props.onClick as () => void)(); shown(); await flush();
  assert.ok(!shown().includes(line)); assert.equal(h.button(again), undefined); assert.equal(h.reads.length, 1);
  // Read again for another wallet: this address is not shared any longer, and the way on is to start over.
  options.usdcState = unread; const other = setup(options); await ready(other);
  options.usdcState = { ok: true, address: otherAddress, trustlineEnabled: true, trustlineAuthorizationBlocked: false };
  (other.button(again)!.props.onClick as () => void)(); await flush();
  assert.doesNotMatch(other.html(), /data-qr-value/); assert.equal(other.shareButton().props.disabled, true);
  h.cleanup(); other.cleanup();
});
test("a wallet that could not be loaded says so without an address, and Try again reads it all again", async () => {
  const h = setup({ locale: "id" }); await ready(h, { ok: false, code: "unavailable" }); const again = walletCopy("id")("Try again");
  assert.match(h.html(), /role="alert"/); assert.doesNotMatch(h.html(), /data-qr-value|Muat ulang/);
  (h.button(again)!.props.onClick as () => void)(); assert.equal(h.button(again), undefined); await flush();
  h.auth("INITIAL_SESSION", ownerId); await flush();
  assert.equal(h.reads.length, 2); h.reads[1].result.resolve(account()); await flush();
  assert.ok(h.html().includes(`data-qr-value="${address}"`)); assert.equal(h.button(again), undefined); h.cleanup();
});
test("wallet server messages shown on Receive, Withdraw and the faucet are translated", () => {
  for (const message of ["Your Testnet wallet is not active yet.", "The Testnet USDC balance is unavailable. Retry before sending or withdrawing.",
    "USDC setup could not be confirmed. Refresh the wallet state before trying again.", "Your signed-in wallet changed. Try again before you share your address.",
    "Sign in to use your personal Testnet wallet."])
    for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(walletMessage(locale, message), message, `${locale}: ${message}`);
});

// Owner decision (7 Dec 2026): a viewer whose money is USDC sees no XLM. Receive, its guidance and the poster name only
// USDC, in every language; a viewer on XLM reads exactly as before (the tests above).
for (const locale of LOCALES) {
  test(`${locale}: a USDC viewer's Receive, safety sheet and poster name only USDC`, async () => {
    const h = setup({ locale, usdcViewer: true, share: async () => {} }); await ready(h);
    let html = h.html();
    assert.ok(html.includes(walletCopy(locale)("Send only USDC on Stellar Testnet to this address.")));
    assert.doesNotMatch(html, /XLM/);
    await h.openGuidance(); html = h.html();
    const copy = usdcDepositCopy(locale, true);
    for (const line of [copy.step1, copy.inactive]) assert.ok(html.includes(line), line);
    assert.equal(copy.step1, usdcDepositCopy(locale).step1Usdc);
    assert.doesNotMatch(html, /XLM/);
    await h.share();
    // The poster sheet draws with the copy it is given (lib/receive-poster.ts prints posterNetworkNote).
    const poster = h.nodes(h.render()).find(node => node.props.copy && typeof node.props.address === "string");
    assert.ok(poster, "the poster sheet opens");
    assert.equal((poster.props.copy as { posterNetworkNote: string }).posterNetworkNote, receiveCopy(locale).posterNetworkNoteUsdc);
    assert.doesNotMatch(receiveCopy(locale).posterNetworkNoteUsdc, /XLM/);
    h.cleanup();
  });
}
test("a USDC viewer's Receive before USDC is enabled, when it is blocked, and signed out names no XLM", async () => {
  const off = setup({ usdcViewer: true, trustlineEnabled: false }); await ready(off);
  let html = off.html();
  assert.ok(html.includes(walletCopy("en")("Enable USDC below, then send only USDC on Stellar Testnet to this address.")));
  assert.ok(html.includes(usdcDepositCopy("en").inactiveUsdc)); assert.doesNotMatch(html, /XLM/); off.cleanup();
  const blocked = setup({ usdcViewer: true, trustlineEnabled: false, trustlineAuthorizationBlocked: true }); await ready(blocked);
  html = blocked.html();
  assert.ok(html.includes(walletCopy("en")("This wallet cannot receive USDC. Do not send funds to this address.")));
  assert.doesNotMatch(html, /XLM/); blocked.cleanup();
  const guest = setup({ usdcViewer: true }); guest.render(); guest.user.resolve({ data: { user: null }, error: null }); await flush();
  html = guest.html(); assert.ok(html.includes(receiveCopy("en").guestUsdc)); assert.doesNotMatch(html, /XLM/); guest.cleanup();
});
test("the USDC viewer's Receive lines ship in en/tl/id/vi with no XLM", () => {
  for (const locale of LOCALES) {
    const receive = receiveCopy(locale, true), deposit = usdcDepositCopy(locale, true);
    for (const line of [receive.posterNetworkNote, receive.guest, deposit.step1, deposit.inactive,
      walletCopy(locale)("Send only USDC on Stellar Testnet to this address."),
      walletCopy(locale)("This wallet cannot receive USDC. Do not send funds to this address."),
      walletCopy(locale)("Enable USDC below, then send only USDC on Stellar Testnet to this address.")]) {
      assert.doesNotMatch(line, /XLM/, `${locale}: ${line}`); assert.match(line, /USDC/, `${locale}: ${line}`);
    }
    if (locale !== "en") assert.notEqual(walletCopy(locale)("Send only USDC on Stellar Testnet to this address."), "Send only USDC on Stellar Testnet to this address.");
    // A viewer on XLM keeps every earlier line.
    assert.equal(receiveCopy(locale).posterNetworkNote, receiveCopy(locale, false).posterNetworkNote);
    assert.match(usdcDepositCopy(locale).step1, /XLM/);
  }
});
