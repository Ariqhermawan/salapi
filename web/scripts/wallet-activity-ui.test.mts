import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activityCopy, activityDayLabel, activityEstimateLabel } from "../lib/i18n/wallet-activity.ts";
import * as contentCopy from "../lib/i18n/circles-content.ts";
import { XLM_ACTIVITY_ASSET, USDC_ACTIVITY_ASSET, walletActivityDetailHref } from "../lib/wallet-activity.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";
import { PREVIEW_WALLET } from "../lib/local-preview.ts";
import * as activityReceipt from "../lib/activity-receipt.ts";
import * as receiptCopyModule from "../lib/i18n/activity-receipts.ts";
import type { WalletActivityResult, WalletActivityItem } from "../lib/wallet-activity.ts";
import { appRequire } from "./app-require.ts";
import { instantTapStub, moneyFlowStub } from "./instant-taps-stubs.mts";

// The real donation-cover rule, with an empty Circles catalog like the vaultCircleCover fixture.
const emptyCatalog = { "@/lib/circles/seed": { SEED_CIRCLES: [] } };
const coverRule = appRequire({ stubs: emptyCatalog })<Record<"donationRowCover" | "causeRowCover", (context: unknown) => string | null>>("@/lib/vault-campaign-cover");
const address = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const counterparty = "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL";
type Element = { type: unknown; props: Record<string, unknown> };
type Effect = () => void | (() => void);
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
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
  return value && typeof value === "object" && "props" in value ? text((value as Element).props.children) : "";
}
function openReceipt(tree: Element, id: string) {
  const trigger = nodes(tree).find(node => node.props["data-activity-receipt-trigger"] === id);
  assert.ok(trigger);
  (trigger.props.onClick as (event: unknown) => void)({ currentTarget: { focus() {} } });
}
const item = (id = "101:sac-0", direction: "sent" | "received" = "received", amount = "4461538462"): WalletActivityItem => ({
  id, hash: "a".repeat(64), createdAt: "2026-10-06T13:29:22Z", direction, amountStroops: amount, counterparty, kind: "soroban-transfer", asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" },
});
const pageResult = (items: WalletActivityItem[] = [], nextCursor: string | null = null, wallet: string | null = address, ownerId = "owner-a"): WalletActivityResult => ({ ok: true, ownerId, address: wallet, items, nextCursor });

// These tests execute the actual component, effect/refresh handlers, and JSX.
// Auth and actions are isolated fixtures, never live authenticated E2E proof.
function mount(options: { preview?: boolean; configured?: boolean; locale?: "en" | "id" | "tl" | "vi"; prices?: MarketPriceResult; search?: string; usdcViewer?: boolean; kept?: WalletActivityResult; web?: boolean; sessionCookie?: boolean } = {}) {
  const preview = options.preview ?? false;
  let currentSearch = options.search ?? "";
  const slots: unknown[] = [];
  const effects: { index: number; callback: Effect; dependencies: unknown[] | undefined }[] = [];
  const cleanups = new Map<number, () => void>();
  const timers = new Map<number, () => void>();
  const authRequests: ReturnType<typeof deferred<{ data: { user: { id: string } | null }; error?: { name: string } }>>[] = [];
  const historyRequests: { cursor: string | null; fresh?: boolean; deferred: ReturnType<typeof deferred<WalletActivityResult>> }[] = [];
  const watchers: { address: string; changed: () => Promise<void>; closed: boolean }[] = [];
  const previewTransfers: { id: string; createdAt: string; senderAddress: string; recipientHandle: string; recipientAddress: string; pesos: number; amountStroops: string }[] = [];
  const routeReplacements: string[] = [];
  const addressReplacements: string[] = [];
  const scrolledTo: string[] = [];
  const windowListeners = new Map<string, Set<() => void>>();
  const documentListeners = new Map<string, Set<() => void>>();
  const listen = (target: Map<string, Set<() => void>>, event: string, listener: () => void) => {
    const listeners = target.get(event) ?? new Set<() => void>();
    listeners.add(listener); target.set(event, listeners);
  };
  const unlisten = (target: Map<string, Set<() => void>>, event: string, listener: () => void) => target.get(event)?.delete(listener);
  const emit = (target: Map<string, Set<() => void>>, event: string) => { for (const listener of target.get(event) ?? []) listener(); };
  const document = { visibilityState: "visible", addEventListener: (event: string, listener: () => void) => listen(documentListeners, event, listener), removeEventListener: (event: string, listener: () => void) => unlisten(documentListeners, event, listener), getElementById: () => ({ focus() {} }),
    querySelector: (selector: string) => ({ scrollIntoView() { scrolledTo.push(selector); } }) };
  let cursor = 0, timerId = 0, mutations = 0, subscriptions = 0;
  let authListener: ((event: string, session: { user: { id: string } } | null) => void) | null = null;
  const jsx = (type: unknown, props: Record<string, unknown>) => type === sheet ? sheet(props) : { type, props };
  const icons = new Proxy({}, { get: () => () => null });
  const forbidden = () => { throw Error("Unexpected mutation or network boundary"); };
  const kept = options.kept;
  const load = appRequire({ globals: { document,
    window: { addEventListener: (event: string, listener: () => void) => listen(windowListeners, event, listener), removeEventListener: (event: string, listener: () => void) => unlisten(windowListeners, event, listener) },
    setTimeout(callback: () => void) { const id = ++timerId; timers.set(id, callback); return id; }, clearTimeout(id: number) { timers.delete(id); },
  }, stubs: {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    react: {
      useState(initial: unknown) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
        return [slots[index], (next: unknown) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; mutations++; }];
      },
      useRef(initial: unknown) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
      useId() { return `fixture-${cursor++}`; },
      useCallback(callback: unknown, dependencies: unknown[]) {
        const index = cursor++, prior = slots[index] as { callback: unknown; dependencies: unknown[] } | undefined;
        if (!prior || dependencies.some((value, i) => !Object.is(value, prior.dependencies[i]))) slots[index] = { callback, dependencies };
        return (slots[index] as { callback: unknown }).callback;
      },
      useEffect(callback: Effect, dependencies: unknown[] | undefined) {
        const index = cursor++, previous = slots[index] as unknown[] | undefined;
        if (!previous || !dependencies || dependencies.length !== previous.length || dependencies.some((value, i) => !Object.is(value, previous[i]))) {
          slots[index] = dependencies;
          effects.push({ index, callback, dependencies });
        }
      },
    },
    "next/link": { default: "Link" }, "next/image": { default: "Image" },
    "next/navigation": {
      useSearchParams: () => new URLSearchParams(currentSearch),
      useRouter: () => ({ replace(url: string) { routeReplacements.push(url); currentSearch = url.includes("?") ? url.slice(url.indexOf("?")) : ""; } }),
    },
    "@remixicon/react": new Proxy({}, { get: (_, name) => name }),
    "@/app/actions": { walletActivity(nextCursor: string | null = null) { const next = deferred<WalletActivityResult>(); historyRequests.push({ cursor: nextCursor, deferred: next }); return next.promise; }, prepareUsernameSend: forbidden, confirmUsernameSend: forbidden },
    "@/lib/ui/wallet-activity-read": { readWalletActivity(nextCursor: string | null, _signal: unknown, fresh = false) { const next = deferred<WalletActivityResult>(); historyRequests.push({ cursor: nextCursor, fresh, deferred: next }); return next.promise; } },
    "@/lib/ui/watchWalletActivity": { watchWalletActivity(address: string, changed: () => Promise<void>) {
      const watcher = { address, changed, closed: false }; watchers.push(watcher); return () => { watcher.closed = true; };
    } },
    "@/lib/supabase/env": { supabaseConfigured: () => options.configured ?? true },
    "@/lib/supabase/client": { createSupabaseBrowser: () => ({ auth: {
      getUser() { const next = deferred<{ data: { user: { id: string } | null }; error?: { name: string } }>(); authRequests.push(next); return next.promise; },
      onAuthStateChange(callback: typeof authListener) { subscriptions++; authListener = callback; return { data: { subscription: { unsubscribe() { subscriptions--; authListener = null; } } } }; },
      signOut: forbidden,
    } }) },
    "@/components/ui/kit": { Ico: icons, T: {}, IconButton: "IconButton", PoweredByStellar: "PoweredByStellar" },
    "@/components/ui/icons": { Ico: icons },
    "@/components/ui/VaultGift": { VaultGiftShareSheet: "VaultGiftShareSheet" },
    "@/components/ui/MediaImg": { default: "MediaImg" },
    "@/components/ui/LoadingSkeleton": { SkeletonLine: "SkeletonLine", SkeletonRows: "SkeletonRows" },
    "@/components/ui/MoneyFlow": moneyFlowStub,
    "@/components/AccountAvatar": { default: "AccountAvatar" },
    "@/components/screens/TransferActivityDetail": { default: "TransferActivityDetail" },
    "@/components/screens/AccountKit": { useScrolled: () => false },
    "@/components/web/WebActivity": { WebActivityRail: "WebActivityRail", WebActivityHistory: "WebActivityHistory",
      WebActivityRailWaiting: "WebActivityRailWaiting", WebActivityHistoryWaiting: "WebActivityHistoryWaiting" },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    // The address alone, in the same history entry: no request and no new page.
    "@/lib/ui/app-navigation": { replaceAppView(url: string) { addressReplacements.push(url); currentSearch = url.includes("?") ? url.slice(url.indexOf("?")) : ""; } },
    // A closed sheet leaves at once here (no slide-out timer in this harness).
    "@/lib/ui/useExitDelay": { useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value },
    "@/lib/inbox": { newestNotice: () => null, noteInboxLatest() {} },
    "@/components/I18nProvider": { useT: () => ({ currency: "en", locale: options.locale ?? "en" }) },
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => options.usdcViewer ?? false },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: options.prices ?? { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }) },
    "@/components/WebView": { useWebView: () => options.web ?? false, useWebLayoutShown: () => options.web ?? false },
    "@/components/SessionCookieHint": { useNoSessionCookie: () => !options.sessionCookie },
    ...emptyCatalog,
    "@/lib/local-preview": { isLocalPreview: preview, localPreviewUsername: () => PREVIEW_WALLET.handle },
    "@/lib/local-preview-history": { listPreviewTransfers: () => previewTransfers },
    // Nothing kept, or a soft navigation: this tab already knows the account and kept its first page of Activity.
    "@/lib/ui/private-cache": { ...instantTapStub("@/lib/ui/private-cache") as object, ...(kept?.ok ? { knownOwner: () => kept.ownerId,
      readCached: (owner: string, key: string) => owner === kept.ownerId && key === "/api/account/activity" ? { value: kept } : null } : {}) },
    "@/lib/ui/private-read": instantTapStub("@/lib/ui/private-read"),
  } });
  // The one child these tests draw through: a row opens its receipt in it.
  const { default: sheet } = load<{ default(props: Record<string, unknown>): Element }>("@/components/screens/ActivityReceiptSheet");
  const { default: ActivityScreen } = load<{ default(): Element }>("@/components/screens/ActivityScreen");
  // The diary's headings stay elements here; scripts/activity-diary.test.mts draws them.
  const diary = load<Record<"ActivityMonthHead" | "ActivityDayHead" | "ActivityDiaryLoading", unknown>>("@/components/screens/ActivityDiary");
  let tree: Element;
  function render() { cursor = 0; tree = ActivityScreen(); return tree; }
  function runEffects() {
    for (const { index, callback } of effects.splice(0)) {
      cleanups.get(index)?.();
      const cleanup = callback();
      if (cleanup) cleanups.set(index, cleanup); else cleanups.delete(index);
    }
  }
  async function flush() {
    for (let step = 0; step < 5; step++) {
      runEffects();
      for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
      await Promise.resolve();
      render();
    }
    return tree;
  }
  function click(label: string) {
    const node = nodes(tree).find((node) => typeof node.props.onClick === "function" && (text(node.props.children) === label || node.props["aria-label"] === label));
    assert.ok(node, `Missing actionable label: ${label}`);
    assert.notEqual(node.props.disabled, true, `Disabled button: ${label}`);
    (node.props.onClick as () => void)();
    render();
  }
  function emitAuth(id: string | null) { assert.ok(authListener); authListener(id ? "SIGNED_IN" : "SIGNED_OUT", id ? { user: { id } } : null); render(); }
  function unmount() { for (const cleanup of cleanups.values()) cleanup(); cleanups.clear(); }
  render(); runEffects();
  return { diary, get tree() { return tree; }, get mutations() { return mutations; }, get subscriptions() { return subscriptions; }, authRequests, historyRequests, watchers, previewTransfers, routeReplacements, addressReplacements, scrolledTo, render, flush, click, emitAuth, emitWindow: (event: string) => emit(windowListeners, event), emitDocument: (event: string) => emit(documentListeners, event), unmount };
}
function state(tree: Element) { return nodes(tree).find((node) => node.props["data-personal-history-state"])?.props["data-personal-history-state"]; }

test("initial authenticated lookup has an accessible loading state, not fake empty history", () => {
  const h = mount();
  assert.equal(state(h.tree), "loading");
  // The diary's own shape in bones (role=status, the label spoken) stands where the rows will be; the web keeps its table's.
  assert.ok(nodes(h.tree).some((node) => node.type === h.diary.ActivityDiaryLoading && node.props.label === activityCopy("en")("checking")));
  const web = mount({ web: true });
  assert.ok(nodes(web.tree).some((node) => node.type === "SkeletonRows" && node.props.label === activityCopy("en")("checking")));
  web.unmount();
  assert.doesNotMatch(text(h.tree), /Your history is in the explorer|No confirmed XLM transfers yet/);
  assert.equal(h.historyRequests.length, 0);
  h.unmount();
});
// A phone keeps the list for seven days (owner decision, 30 Dec 2026), so an updated app opens on rows an older one kept.
// These are such rows, word for word as the app of 30 Dec 2026 kept them (addresses made up): never edit them to make this
// pass. When a change to a row can no longer read them, raise STORE_PREFIX in lib/ui/private-cache.ts and write new ones here.
const KEPT_30_DEC_2026 = `{"ok":true,"ownerId":"owner-a","address":"${address}","nextCursor":"100","identities":[{"address":"${counterparty}","handle":"maria","photoUrl":null}],"items":[
{"id":"108:sac-0","hash":"${"8".repeat(64)}","createdAt":"2026-12-29T03:00:08Z","direction":"sent","amountStroops":"250000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"available","amountStroops":"100","payer":"${counterparty}","paidByWallet":false,"transactionHash":"${"8".repeat(64)}","feeBump":true},"counterparty":"CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL","kind":"soroban-transfer","context":{"type":"campaign-donation","contractId":"CD6VO6I6M3AASKKJDYS3E2DBGR367F4G27Q43Z3P7IRR43TS6OADWDIL","referenceId":"1","title":"Books for a village school","causeVersion":5,"tipUnits":"10000000","category":"education","organizer":"${counterparty}"}},
{"id":"107:sac-0","hash":"${"7".repeat(64)}","createdAt":"2026-12-29T03:00:07Z","direction":"sent","amountStroops":"20000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"soroban-transfer","tip":{"anonymous":false,"salapiUnits":"400000"}},
{"id":"106","hash":"${"6".repeat(64)}","createdAt":"2026-12-28T03:00:06Z","direction":"received","amountStroops":"50000000","asset":{"code":"XLM","issuer":null,"contractId":null,"decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"payment","usdAtTime":null},
{"id":"105","hash":"${"5".repeat(64)}","createdAt":"2026-12-28T03:00:05Z","direction":"received","amountStroops":"1000000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"payment","grant":true},
{"id":"104","hash":"${"4".repeat(64)}","createdAt":"2026-12-28T03:00:04Z","direction":"received","amountStroops":"30000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"payment","topup":true},
{"id":"103","hash":"${"3".repeat(64)}","createdAt":"2026-12-28T03:00:03Z","direction":"sent","amountStroops":"40000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"payment","cashout":true},
{"id":"102","hash":"${"2".repeat(64)}","createdAt":"2026-12-28T03:00:02Z","direction":"sent","amountStroops":"60000000","asset":{"code":"USDC","issuer":"${USDC_ACTIVITY_ASSET.issuer}","contractId":"${USDC_ACTIVITY_ASSET.contractId}","decimals":7,"network":"testnet"},"fee":{"status":"unavailable"},"counterparty":"${counterparty}","kind":"payment","context":{"type":"wallet-withdrawal","referenceId":null,"title":null}}
]}`;
test("rows an older version of the app kept open in this one, on a phone and on a computer, and the read behind replaces them", async () => {
  for (const web of [false, true]) {
    const old = JSON.parse(KEPT_30_DEC_2026) as WalletActivityResult & { ok: true };
    const h = mount({ kept: old, web });
    assert.equal(state(h.tree), "ready", "drawn on the first render");
    const drawn = () => nodes(h.tree).filter(node => typeof node.props["data-activity-receipt-trigger"] === "string").map(node => node.props["data-activity-receipt-trigger"]);
    assert.ok(drawn().includes("108:sac-0") && drawn().includes("102"));
    assert.match(text(h.tree), /Books for a village school/);
    h.authRequests[0].resolve({ data: { user: { id: "owner-a" } } });
    await h.flush();
    assert.equal(h.historyRequests.length, 1, "read again behind them");
    const [gift, ...rest] = old.items;
    h.historyRequests[0].deferred.resolve(pageResult([item("120:sac-0"), { ...gift, context: { ...gift.context!, title: "Books for two schools" } as WalletActivityItem["context"] }, ...rest], "100"));
    await h.flush();
    assert.ok(drawn().includes("120:sac-0") && drawn().includes("108:sac-0"));
    assert.match(text(h.tree), /Books for two schools/);
    assert.doesNotMatch(text(h.tree), /Books for a village school/, "the new answer's copy of a row, never the kept one");
    h.unmount();
  }
});
// Orchestrator, 17 Dec 2026: a signed-in hard load on a computer drew the guest's one column, then narrowed it (CLS 0.18).
// A session cookie draws the table's frame while the first rows load; a guest's and a phone's page keep their own.
test("the web version draws the table's frame while a page load with a session cookie reads its first rows", () => {
  const frame = (h: ReturnType<typeof mount>) => ({ layout: h.tree.props["data-web-activity"],
    waiting: nodes(h.tree).filter(node => node.type === "WebActivityRailWaiting" || node.type === "WebActivityHistoryWaiting").length,
    head: nodes(h.tree).some(node => node.props.className === "webHead") });
  const guest = mount({ web: true });
  assert.equal(state(guest.tree), "loading");
  assert.deepEqual(frame(guest), { layout: "", waiting: 0, head: false });
  guest.unmount();
  const phone = mount({ sessionCookie: true });
  assert.deepEqual(frame(phone), { layout: undefined, waiting: 0, head: false });
  phone.unmount();
  const noSupabase = mount({ web: true, sessionCookie: true, configured: false });
  assert.equal(noSupabase.tree.props["data-web-activity"], "");
  noSupabase.unmount();
  const signed = mount({ web: true, sessionCookie: true });
  assert.equal(state(signed.tree), "loading");
  assert.deepEqual(frame(signed), { layout: "table", waiting: 2, head: true });
  assert.ok(nodes(signed.tree).some((node) => node.type === "SkeletonRows"));
  signed.unmount();
  // Once rows are here, the real rail and History take the frame's place.
  const kept = mount({ web: true, sessionCookie: true, kept: pageResult([item()]) });
  assert.deepEqual(frame(kept), { layout: "table", waiting: 0, head: true });
  assert.ok(nodes(kept.tree).some((node) => node.type === "WebActivityRail"));
  kept.unmount();
});
test("a soft navigation draws the kept list on the first render, never the loading skeleton", () => {
  const h = mount({ kept: pageResult([item()]) });
  assert.equal(state(h.tree), "ready");
  assert.ok(!nodes(h.tree).some((node) => node.type === "SkeletonRows"));
  assert.ok(nodes(h.tree).some((node) => node.props["data-activity-receipt-trigger"] === "101:sac-0"));
  h.unmount();
});
// Owner pick, 16 Dec 2026 (board "Activity web · Opsi 2 + History"): in the web version on a computer the movements are a
// table by day with a rail of kind filters, and beside it the History of the picked row's other side (the newest row at
// first). A plain click on a row picks it; a new tab still opens its receipt page. A movement in the History opens its
// receipt there, and Back returns to the History. A phone gets none of it.
test("the web version shows a table by day, the History of the picked row's other side, and a receipt from it", () => {
  const other = "GD5DJ3B6A2KHWGFPJGBM4D7J23G5QLRJ2CXGWEUV3HYUBB64QXZV5TPC";
  const items = [item("25791987282128897:sac-0"), item("25791987282128898:sac-0", "sent"), { ...item("25791987282128899:sac-0", "sent"), counterparty: other, createdAt: "2026-10-05T09:00:00Z" }];
  const phone = mount({ kept: pageResult(items) });
  assert.ok(!nodes(phone.tree).some(node => node.type === "TransferActivityDetail" || node.type === "WebActivityHistory" || node.type === "WebActivityRail"));
  assert.equal(phone.tree.props["data-web-activity"], undefined);
  phone.unmount();
  const h = mount({ kept: pageResult(items), web: true });
  const history = () => nodes(h.tree).find(node => node.type === "WebActivityHistory");
  const receipt = () => nodes(h.tree).find(node => node.type === "TransferActivityDetail");
  const row = (id: string) => nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === id)!;
  assert.equal(h.tree.props["data-web-activity"], "table");
  assert.ok(nodes(h.tree).some(node => node.type === "WebActivityRail"));
  // Two days, so two day rows; the first row is picked, and its History holds both movements with that wallet.
  assert.equal(nodes(h.tree).filter(node => typeof node.props.className === "string" && node.props.className === "webDay").length, 2);
  assert.equal(row("25791987282128897:sac-0").props["aria-current"], "true");
  // Each row carries the phone card's doodle (owner, 16 Dec 2026), and a day row that day's count (XLM rows have no USDC total).
  assert.equal(row("25791987282128897:sac-0").props["data-art"], "received");
  assert.equal(row("25791987282128898:sac-0").props["data-art"], "sent");
  assert.deepEqual(nodes(h.tree).filter(node => node.props.className === "webDayTotal").map(text), ["2 transfers", "1 transfer"]);
  assert.deepEqual(Array.from((history()!.props.items as WalletActivityItem[]), entry => entry.id), ["25791987282128897:sac-0", "25791987282128898:sac-0"]);
  // A new tab (Ctrl or Cmd, or the middle button) still opens the receipt page.
  let prevented = false;
  (row("25791987282128899:sac-0").props.onClick as (event: object) => void)({ button: 0, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault() { prevented = true; } });
  h.render();
  assert.equal(prevented, false);
  assert.equal(row("25791987282128897:sac-0").props["aria-current"], "true");
  assert.equal(row("25791987282128899:sac-0").props.href, walletActivityDetailHref(items[2]));
  (row("25791987282128899:sac-0").props.onClick as (event: object) => void)({ button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() { prevented = true; } });
  h.render();
  assert.equal(prevented, true);
  assert.deepEqual(Array.from((history()!.props.items as WalletActivityItem[]), entry => entry.id), ["25791987282128899:sac-0"]);
  // A movement in the History opens its receipt in the same panel; Back (onDone) returns to the History.
  (history()!.props.onOpen as (id: string) => void)("25791987282128899:sac-0");
  h.render();
  assert.equal((receipt()!.props.receipt as WalletActivityItem).id, "25791987282128899:sac-0");
  assert.equal(history(), undefined);
  (receipt()!.props.onDone as () => void)();
  h.render();
  assert.equal(receipt(), undefined);
  assert.ok(history());
  // A rail filter with nothing in it keeps the rail and the table's room, and Show all brings the rows back.
  (nodes(h.tree).find(node => node.type === "WebActivityRail")!.props.onFilter as (filter: string) => void)("vault");
  h.render();
  assert.equal(h.tree.props["data-web-activity"], "table");
  assert.equal(history(), undefined);
  h.unmount();
});
// Owner, 25 Dec 2026: a payment opened from Notifications read as leaving the app. On a computer it opens here, its row
// picked and its receipt in the panel; a movement that is not among the rows opens its own page, and so does a phone.
test("a payment opened from the web version's Notifications picks its row and opens its receipt beside the list", async () => {
  const other = "GD5DJ3B6A2KHWGFPJGBM4D7J23G5QLRJ2CXGWEUV3HYUBB64QXZV5TPC";
  const items = [item("25791987282128897:sac-0"), { ...item("25791987282128899:sac-0", "sent"), counterparty: other }];
  const page = walletActivityDetailHref(items[1])!, search = page.replace("/activity/", "?receipt=");
  const receipt = (h: ReturnType<typeof mount>) => nodes(h.tree).find(node => node.type === "TransferActivityDetail");
  const h = mount({ kept: pageResult(items), web: true, search });
  assert.equal((receipt(h)!.props.receipt as WalletActivityItem).id, items[1].id, "on the first render");
  assert.equal(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === items[1].id)!.props["aria-current"], "true");
  assert.deepEqual([h.scrolledTo, h.routeReplacements, h.addressReplacements], [[`[data-activity-receipt-trigger="${items[1].id}"]`], [], []]);
  // Done returns to the History and stays there: the address lets go of the receipt, so a reload does not open it again.
  (receipt(h)!.props.onDone as () => void)();
  await h.flush();
  assert.equal(receipt(h), undefined);
  assert.deepEqual([h.routeReplacements, h.addressReplacements], [[], ["/activity"]]);
  h.unmount();
  // So does another row, picked in the list.
  const next = mount({ kept: pageResult(items), web: true, search });
  (nodes(next.tree).find(node => node.props["data-activity-receipt-trigger"] === items[0].id)!.props.onClick as (event: unknown) => void)({ button: 0, preventDefault() {} });
  await next.flush();
  assert.equal(nodes(next.tree).find(node => node.props["data-activity-receipt-trigger"] === items[0].id)!.props["aria-current"], "true");
  assert.deepEqual([next.routeReplacements, next.addressReplacements], [[], ["/activity"]]);
  next.unmount();
  // A page load waits for the rows, then opens it.
  const loading = mount({ web: true, search });
  loading.emitAuth("owner-a"); await loading.flush();
  assert.deepEqual(loading.routeReplacements, []);
  loading.historyRequests[0].deferred.resolve(pageResult(items)); await loading.flush();
  assert.equal((receipt(loading)!.props.receipt as WalletActivityItem).id, items[1].id);
  loading.unmount();
  for (const options of [{ kept: pageResult([items[0]]), web: true }, { kept: pageResult(items) }]) {
    const elsewhere = mount({ ...options, search });
    assert.equal(receipt(elsewhere), undefined);
    assert.deepEqual(elsewhere.routeReplacements, [page]);
    elsewhere.unmount();
  }
  // Only a receipt's own id is followed.
  const bad = mount({ kept: pageResult(items), web: true, search: "?receipt=../you" });
  assert.deepEqual(bad.routeReplacements, []);
  bad.unmount();
});
test("the web version's panel is told the picked gift's own USDC cause, by its deployment and its number", () => {
  const causeOf = (type: "campaign-donation" | "campaign-refund", causeVersion: 1 | 2 | 3 | 4 | 5) => {
    const h = mount({ web: true, kept: pageResult([{ ...item("25791987282128897:sac-0", "sent"), asset: USDC_ACTIVITY_ASSET,
      context: { type, contractId: "C" + "A".repeat(55), referenceId: "1", title: "A cause", causeVersion } }]) });
    const cause = nodes(h.tree).find(node => node.type === "WebActivityHistory")!.props.cause;
    h.unmount();
    return cause;
  };
  assert.deepEqual(([3, 4, 5] as const).map(version => causeOf("campaign-donation", version)), ["v3-1", "v4-1", "v5-1"]);
  // An XLM cause, and a refund, keep the plain History.
  assert.deepEqual([causeOf("campaign-donation", 1), causeOf("campaign-donation", 2), causeOf("campaign-refund", 5)], [null, null, null]);
});
test("a signed-out viewer sees sign-in without any personal-history lookup", async () => {
  const h = mount();
  h.authRequests[0].resolve({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
  await h.flush();
  assert.equal(state(h.tree), "signed-out");
  assert.ok(nodes(h.tree).some((node) => node.props.href === "/signin?next=%2Factivity"));
  assert.equal(nodes(h.tree).filter(node => "aria-pressed" in node.props).length, 0);
  assert.equal(h.historyRequests.length, 0);
  h.unmount();
});
test("Activity tabs read and replace the route query without creating a tab history entry", () => {
  const h = mount({ search: "?tab=proof" });
  const selectedTab = () => nodes(h.tree).find(node => node.props.role === "tab" && node.props["aria-selected"] === true);
  assert.equal(text(selectedTab()), "Public proof");
  h.click("My activity");
  assert.equal(h.routeReplacements.at(-1), "/activity");
  assert.equal(text(selectedTab()), "My activity");
  h.click("Public proof");
  assert.equal(h.routeReplacements.at(-1), "/activity?tab=proof");
  assert.equal(text(selectedTab()), "Public proof");
  h.unmount();
});
test("network auth failure is not silently treated as an empty account", async () => {
  const h = mount();
  h.authRequests[0].reject(Error("Fixture Auth offline"));
  await h.flush();
  assert.equal(state(h.tree), "auth-error");
  assert.ok(text(h.tree).includes("Your account could not be checked"));
  assert.equal(h.historyRequests.length, 0);
  h.click("Try again"); await h.flush();
  assert.equal(state(h.tree), "loading");
  assert.equal(h.authRequests.length, 2);
  assert.equal(h.subscriptions, 1);
  h.unmount();
});
test("a verified account without a wallet has a separate setup state", async () => {
  const h = mount();
  h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([], null, null)); await h.flush();
  assert.equal(state(h.tree), "no-wallet");
  assert.ok(text(h.tree).includes("No saved wallet yet."));
  assert.ok(nodes(h.tree).some((node) => node.props.href === "/settings"));
  assert.doesNotMatch(text(h.tree), /No confirmed XLM transfers yet/);
  h.unmount();
});
test("native incoming and outgoing receipts use exact units and never invented historical fiat", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item(), item("100:payment", "sent", "1")])); await h.flush();
  assert.equal(state(h.tree), "ready");
  assert.match(text(h.tree), /Received.*\+446\.1538462/);
  assert.match(text(h.tree), /Sent.*0\.0000001/);
  assert.doesNotMatch(text(h.tree), /\$50|PHP|Rp|₱/);
  openReceipt(h.tree, "101:sac-0"); h.render();
  assert.ok(text(h.tree).includes("4461538462"));
  assert.ok(nodes(h.tree).some((node) => node.props.href === `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}` && node.props.rel === "noopener noreferrer"));
  assert.ok(text(h.tree).includes(counterparty));
  h.unmount();
});
test("activity filters keep donations, transfers, receipts and account funding in supported categories", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const donation: WalletActivityItem = { ...item("101:donation", "sent"), context: { type: "campaign-donation", contractId: "test-contract", referenceId: "1", title: null } };
  const disaster: WalletActivityItem = { ...item("102:disaster", "sent"), context: { type: "disaster-contribution", contractId: "test-contract", referenceId: null, title: null } };
  const topup: WalletActivityItem = { ...item("104:create", "received"), kind: "account-created" };
  h.historyRequests[0].deferred.resolve(pageResult([item("100:send", "sent", "10000000"), donation, disaster, item("103:receive"), topup])); await h.flush();
  const ids = () => nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter((id): id is string => typeof id === "string");
  assert.equal(ids().length, 5);
  h.click("Donated"); assert.deepEqual(ids(), ["101:donation", "102:disaster"]);
  h.click("Sent"); assert.deepEqual(ids(), ["100:send"]);
  h.click("Received"); assert.deepEqual(ids(), ["103:receive"]);
  h.click("Top up"); assert.deepEqual(ids(), ["104:create"]);
  h.click("All"); assert.equal(ids().length, 5);
  h.unmount();
});

test("the phone's diary puts each movement under its month and day, newest first, with the hour on the row", async () => {
  const at = (day: number, hour: number) => new Date(2026, 8, day, hour, 5).toISOString();
  const h = mount({ locale: "id" }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([
    { ...item("oct"), createdAt: new Date(2026, 9, 1, 8, 5).toISOString() },
    { ...item("late", "sent"), createdAt: at(30, 20) },
    { ...item("early", "sent"), createdAt: at(30, 9) },
    { ...item("older", "sent"), createdAt: at(12, 9) },
  ])); await h.flush();
  assert.deepEqual(nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter(Boolean), ["oct", "late", "early", "older"]);
  assert.deepEqual(nodes(h.tree).filter(node => node.type === h.diary.ActivityMonthHead).map(node => new Date(String(node.props.at)).getMonth()), [9, 8]);
  assert.deepEqual(nodes(h.tree).filter(node => node.type === h.diary.ActivityDayHead).map(node => node.props.label),
    [new Date(2026, 9, 1, 8, 5).toISOString(), at(30, 20), at(12, 9)].map(value => activityDayLabel(value, "id")));
  const times = nodes(h.tree).filter(node => node.type === "time");
  const timeText = new Intl.DateTimeFormat("id", { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  assert.deepEqual(times.map(text), times.map(node => timeText.format(new Date(String(node.props.dateTime)))));
  assert.match(text(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "oct")), /^Wallet StellarDiterima/);
  h.unmount();
});

test("Withdraw shows only a confirmed Salapi wallet withdrawal and keeps ordinary payments under Sent", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const withdrawal: WalletActivityItem = { ...item("105:withdrawal", "sent", "20000000"), kind: "payment",
    context: { type: "wallet-withdrawal", referenceId: null, title: null } };
  const regular: WalletActivityItem = { ...item("106:payment", "sent", "30000000"), kind: "payment" };
  h.historyRequests[0].deferred.resolve(pageResult([withdrawal, regular])); await h.flush();
  const ids = () => nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter((id): id is string => typeof id === "string");
  assert.deepEqual(ids(), ["105:withdrawal", "106:payment"]);
  h.click("Withdraw"); assert.deepEqual(ids(), ["105:withdrawal"]);
  assert.match(text(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "105:withdrawal")), /^WithdrawTo another wallet\d\d:\d\d/);
  h.click("Sent"); assert.deepEqual(ids(), ["106:payment"]);
  h.unmount();
});
test("empty activity filter offers a direct way to show the full list again", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item("100:send", "sent", "10000000")])); await h.flush();
  const emptyFilters = [["Donated", "noDonations"], ["Received", "nothingReceived"], ["Top up", "noTopups"], ["Withdraw", "noWithdrawals"]] as const;
  for (const [label, key] of emptyFilters) {
    h.click(label);
    assert.ok(text(h.tree).includes(activityCopy("en")(key)), label);
    assert.equal(nodes(h.tree).filter(node => node.props["data-activity-receipt-trigger"]).length, 0);
  }
  h.click("Show all activity");
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-receipt-trigger"]).length, 1);
  h.unmount();

  // Labels that could not be read: neither "No top ups yet" nor "No withdrawals yet", and Try again reads them.
  const part = mount(); part.emitAuth("owner-a"); await part.flush();
  part.historyRequests[0].deferred.resolve({ ...pageResult([item("100:receive", "received", "10000000")]), labelsUnread: true } as WalletActivityResult); await part.flush();
  for (const [label, key] of [["Top up", "noTopups"], ["Withdraw", "noWithdrawals"]] as const) {
    part.click(label);
    assert.ok(!text(part.tree).includes(activityCopy("en")(key)), label); assert.ok(text(part.tree).includes(activityCopy("en")("someUnread")), label);
  }
  part.click("Try again"); await part.flush();
  part.historyRequests[1].deferred.resolve(pageResult([{ ...item("100:receive", "received", "10000000"), topup: true }])); await part.flush();
  assert.ok(!text(part.tree).includes(activityCopy("en")("someUnread")));
  part.unmount();
  // The web rail leaves out a filter it has no row for, so there it is said beside the whole list.
  const web = mount({ web: true }); web.emitAuth("owner-a"); await web.flush();
  web.historyRequests[0].deferred.resolve({ ...pageResult([item("100:receive", "received", "10000000")]), labelsUnread: true } as WalletActivityResult); await web.flush();
  assert.ok(text(web.tree).includes(activityCopy("en")("someUnread")));
  web.click("Try again"); await web.flush();
  web.historyRequests[1].deferred.resolve(pageResult([item("100:receive", "received", "10000000")])); await web.flush();
  assert.ok(!text(web.tree).includes(activityCopy("en")("someUnread")));
  web.unmount();

  const sent = mount(); sent.emitAuth("owner-a"); await sent.flush();
  sent.historyRequests[0].deferred.resolve(pageResult([item("101:receive", "received", "10000000")])); await sent.flush();
  sent.click("Sent");
  assert.ok(text(sent.tree).includes(activityCopy("en")("nothingSent")));
  sent.unmount();
});
test("empty confirmed history and unavailable history are distinct, with retry", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve({ ok: false, ownerId: "owner-a", address, code: "unavailable", error: "Unsafe fixture detail" }); await h.flush();
  assert.equal(state(h.tree), "error");
  assert.doesNotMatch(text(h.tree), /No confirmed XLM transfers yet|Unsafe fixture detail/);
  h.click("Try again"); await h.flush();
  assert.equal(h.historyRequests.length, 2);
  h.historyRequests[1].deferred.resolve(pageResult()); await h.flush();
  assert.equal(state(h.tree), "empty");
  assert.match(text(h.tree), new RegExp(activityCopy("en")("empty")));
  assert.equal(nodes(h.tree).filter(node => "aria-pressed" in node.props).length, 0);
  h.unmount();
});
// Someone who has sent and donated must never read "No activity yet" because a read failed: not on the first read, not
// while Try again runs, not after it fails too, and not when a list that was empty fails to read again.
test("a history that could not be read never says there is no activity", async () => {
  const failed = { ok: false as const, ownerId: "owner-a", address: null, code: "unavailable" as const, error: "Unsafe fixture detail" };
  const never = (tree: unknown) => assert.doesNotMatch(text(tree), new RegExp(`${activityCopy("en")("empty")}|No saved wallet yet`));
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(failed); await h.flush();
  for (const attempt of [1, 2]) {
    assert.equal(state(h.tree), "error"); never(h.tree);
    h.click("Try again"); await h.flush();
    assert.equal(state(h.tree), "loading"); never(h.tree);
    if (attempt === 1) h.historyRequests[attempt].deferred.resolve(failed); else h.historyRequests[attempt].deferred.reject(Error("Offline fixture"));
    await h.flush();
  }
  assert.equal(state(h.tree), "error"); never(h.tree);
  h.click("Try again"); await h.flush();
  h.historyRequests[3].deferred.resolve(pageResult()); await h.flush();
  assert.equal(state(h.tree), "empty");
  void h.watchers[0].changed(); await h.flush();
  h.historyRequests[4].deferred.resolve(failed); await h.flush();
  assert.equal(state(h.tree), "error"); never(h.tree);
  assert.match(text(h.tree), /could not be loaded/);
  h.unmount();

  // Rows on screen stay, with their wallet, when a later read fails and names none.
  const kept = mount(); kept.emitAuth("owner-a"); await kept.flush();
  kept.historyRequests[0].deferred.resolve(pageResult([item()])); await kept.flush();
  void kept.watchers[0].changed(); await kept.flush();
  kept.historyRequests[1].deferred.resolve(failed); await kept.flush();
  assert.equal(state(kept.tree), "ready"); never(kept.tree);
  assert.match(text(kept.tree), /446\.1538462/); assert.match(text(kept.tree), /could not be loaded/);
  kept.unmount();
});
test("pagination requests are single-flight and duplicate operation rows are deduplicated", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  h.click("Load earlier transfers");
  const more = nodes(h.tree).find((node) => text(node) === "Loading more activity…")!;
  assert.equal(more.props.disabled, true);
  (more.props.onClick as () => void)(); await h.flush();
  assert.equal(h.historyRequests.length, 2);
  assert.equal(h.historyRequests[1].cursor, "101");
  h.historyRequests[1].deferred.resolve(pageResult([item(), item("90:payment", "sent", "10000000")])); await h.flush();
  assert.equal(nodes(h.tree).filter((node) => node.props["data-activity-receipt-trigger"] === "101:sac-0").length, 1);
  assert.equal(nodes(h.tree).filter((node) => node.props["data-activity-receipt-trigger"] === "90:payment").length, 1);
  h.unmount();
});
test("sign-out immediately hides an old account's rows and late action responses cannot restore them", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  void h.watchers[0].changed(); await h.flush();
  h.emitAuth(null);
  assert.equal(state(h.tree), "signed-out");
  assert.doesNotMatch(text(h.tree), /446\.1538462/);
  h.historyRequests[1].deferred.resolve(pageResult([item()])); await h.flush();
  assert.equal(state(h.tree), "signed-out");
  assert.doesNotMatch(text(h.tree), /446\.1538462/);
  h.unmount();
});
test("account switch drops out-of-order data even when old action finishes last", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.emitAuth("owner-b"); await h.flush();
  assert.equal(h.historyRequests.length, 2);
  h.historyRequests[1].deferred.resolve(pageResult([item("201:payment", "sent", "50000000")], null, address, "owner-b")); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  assert.deepEqual(nodes(h.tree).filter(node => "data-activity-native-amount" in node.props).map(text), ["5 XLM"]);
  assert.doesNotMatch(text(h.tree), /446\.1538462/);
  h.unmount();
});
test("late initial Auth lookup cannot overwrite a newer signed-in account", async () => {
  const h = mount(); h.emitAuth("owner-b"); await h.flush();
  h.authRequests[0].resolve({ data: { user: { id: "owner-a" } } }); await h.flush();
  assert.equal(h.historyRequests.length, 1);
  h.historyRequests[0].deferred.resolve(pageResult([item()], null, address, "owner-b")); await h.flush();
  assert.equal(state(h.tree), "ready");
  h.unmount();
});
test("a server owner change before the browser Auth event cannot expose the other user's wallet or history", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()], null, address, "owner-b")); await h.flush();
  assert.equal(state(h.tree), "auth-error");
  assert.doesNotMatch(text(h.tree), /446\.1538462|GDWYDM|Received XLM/);
  assert.equal(nodes(h.tree).filter((node) => String(node.props.href ?? "").includes("/account/")).length, 0);
  h.emitAuth("owner-b"); await h.flush();
  h.historyRequests[1].deferred.resolve(pageResult([item()], null, address, "owner-b")); await h.flush();
  assert.equal(state(h.tree), "ready");
  assert.match(text(h.tree), /\+446\.1538462/);
  h.unmount();
});
test("a mismatched server error cannot leak another owner's wallet address", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve({ ok: false, ownerId: "owner-b", address, code: "unavailable", error: "Fixture other account" }); await h.flush();
  assert.equal(state(h.tree), "auth-error");
  assert.equal(nodes(h.tree).filter((node) => String(node.props.href ?? "").includes("/account/")).length, 0);
  h.unmount();
});
test("unmount unsubscribes and does not mutate state after a late action", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.unmount(); const before = h.mutations;
  h.historyRequests[0].deferred.resolve(pageResult([item()]));
  for (let step = 0; step < 5; step++) await Promise.resolve();
  assert.equal(h.mutations, before);
  assert.equal(h.subscriptions, 0);
});
test("non-native page with a cursor is not misrepresented as empty all-time history", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([], "101")); await h.flush();
  assert.match(text(h.tree), /No XLM or verified USDC transfers on this page/);
  assert.doesNotMatch(text(h.tree), /No confirmed XLM transfers yet/);
  assert.ok(nodes(h.tree).some((node) => text(node) === "Load earlier transfers"));
  h.unmount();
});
test("public archive is not mixed into an authenticated wallet's empty history", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult()); await h.flush();
  assert.equal(nodes(h.tree).filter((node) => String(node.props.href ?? "").includes("/tx/")).length, 0);
  h.click("Public proof");
  assert.match(text(h.tree), /Project receipts, not your transactions/);
  // Owner decision, 22 Dec 2026: records the team picks, each opening the explorer, never the account's own history. The
  // Vault contract's is left out while the Vault is hidden (24 Dec 2026).
  const proof = nodes(h.tree).filter(node => String(node.props.href ?? "").startsWith("https://stellar.expert/explorer/testnet/"));
  assert.equal(proof.length, 3);
  assert.ok(proof.every(node => node.props.target === "_blank" && node.props.rel === "noreferrer"));
  // The same two transactions Docs shows, and the contracts the app pins.
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const pinned = (name: string) => new RegExp(`^  ${name}: "([A-Z0-9]{56})"`, "m").exec(read("lib/server/stellar.ts"))?.[1];
  const ids = proof.map(node => String(node.props.href).split("/").at(-1));
  // The row says "Holds donations to new causes": Cause v5 since 24 Dec 2026. The release says one Salapi fee of 2%, and
  // where half of it went: its record shows two payments of $0.54.
  assert.deepEqual(ids.slice(2), [pinned("causeCampaignV5Usdc")]);
  assert.match(text(proof[0]), /Salapi's 2% fee: \$1\.08/);
  const half = { en: /Half of that went to Salapi's disaster aid fund/, tl: /Kalahati nito ang napunta sa pondo ng Salapi para sa tulong sa sakuna/,
    id: /Separuhnya masuk ke dana bantuan bencana Salapi/, vi: /Một nửa trong đó đã vào quỹ cứu trợ thiên tai của Salapi/ };
  for (const locale of ["en", "tl", "id", "vi"] as const) assert.match(activityCopy(locale)("proofReleaseNote"), half[locale]);
  assert.match(text(proof[0]), half.en);
  for (const hash of ids.slice(0, 2)) assert.ok(read("components/screens/DocsScreen.tsx").includes(`${hash}`), String(hash));
  h.unmount();
});
test("local preview uses only local receipts without Auth or live actions", async () => {
  const h = mount({ preview: true }); await h.flush();
  assert.ok(text(h.tree).includes(activityCopy("en")("empty")));
  assert.equal(h.authRequests.length, 0);
  assert.equal(h.historyRequests.length, 0);
  assert.equal(h.subscriptions, 0);
  h.unmount();
});
test("local preview Activity reloads browser-demo receipts after returning from a detail page", async () => {
  const h = mount({ preview: true }); await h.flush();
  assert.ok(text(h.tree).includes(activityCopy("en")("empty")));
  h.previewTransfers.push({ id: "local-send-00000000-0000-4000-8000-000000000001", createdAt: "2026-11-28T00:00:00.000Z", senderAddress: PREVIEW_WALLET.address, recipientHandle: "maria_s", recipientAddress: "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL", pesos: 2, amountStroops: "178461538" });
  h.emitWindow("pageshow"); h.render();
  assert.ok(text(h.tree).includes("Sent XLM"));
  assert.ok(text(h.tree).includes("@maria_s"));
  h.previewTransfers.splice(0);
  h.emitDocument("visibilitychange"); h.render();
  assert.ok(text(h.tree).includes(activityCopy("en")("empty")));
  h.unmount();
});
test("Indonesian incoming history and error states are localized independently of display currency", async () => {
  const h = mount({ locale: "id" }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  assert.match(text(h.tree), /Diterima.*\+446\.1538462/);
  assert.match(text(h.tree), /Hanya XLM dan USDC Testnet dari Circle/);
  h.unmount();
});

test("mixed-asset history writes actual USDC in exact dollars without relabeling the previous XLM movement", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const usdc = { ...item("99:payment", "sent", "500000001"), asset: USDC_ACTIVITY_ASSET };
  h.historyRequests[0].deferred.resolve(pageResult([item(), usdc])); await h.flush();
  // XLM is unchanged: its exact figure and unit. USDC is "$" to the cent on the row ([C30]: "50.0000001 USDC" becomes
  // "$50.00"), with no unit after it, no "≈" and no XLM figure.
  assert.match(text(h.tree), /Received.*\+446\.1538462 XLM/);
  assert.match(text(h.tree), /Sent.*\$50\.00(?!\d)/);
  assert.doesNotMatch(text(h.tree), /50\.0000001 USDC|−50 USDC|≈ −\$50|50 Testnet XLM/);
  openReceipt(h.tree, "99:payment"); h.render();
  assert.ok(text(h.tree).includes(USDC_ACTIVITY_ASSET.issuer!));
  assert.ok(text(h.tree).includes(USDC_ACTIVITY_ASSET.contractId!));
  // The receipt keeps every unit, still in dollars.
  assert.match(text(h.tree), /−\$50\.0000001/);
  assert.doesNotMatch(text(h.tree), /50\.0000001 USDC/);
  h.unmount();
});

test("USDC rows never show more than moved, and a sub-cent row has no sign and is spoken as less than $0.01", async () => {
  for (const locale of ["en", "id"] as const) {
    const h = mount({ locale }); h.emitAuth("owner-a"); await h.flush();
    const cent = { ...item("98:payment", "received", "150000"), asset: USDC_ACTIVITY_ASSET };
    const dust = { ...item("97:payment", "sent", "1"), asset: USDC_ACTIVITY_ASSET };
    h.historyRequests[0].deferred.resolve(pageResult([cent, dust])); await h.flush();
    const amounts = nodes(h.tree).filter(node => node.props["data-activity-native-amount"] !== undefined).map(node => text(node));
    // Receiving 0.015 USDC is +$0.01, never +$0.02; less than a cent is "< $0.01" with no "+" or "−" in front.
    assert.deepEqual(amounts, ["+$0.01", "< $0.01"], locale);
    assert.doesNotMatch(text(h.tree), /[+−]<|\$0\.02/);
    const label = (id: string) => String(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === id)?.props["aria-label"]);
    assert.match(label("97:payment"), new RegExp(`${activityCopy(locale)("lessThan", { amount: "\\$0\\.01" })}\\. `), locale);
    assert.doesNotMatch(label("97:payment"), /<|[+−]</);
    assert.match(label("98:payment"), /\+\$0\.01\. /);
    h.unmount();
  }
});

test("network fee is separately stated in XLM with its actual payer, not deducted from token amount", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const receipt = { ...item("99:payment", "sent", "500000000"), asset: USDC_ACTIVITY_ASSET,
    fee: { status: "available" as const, amountStroops: "321", payer: counterparty, paidByWallet: false, transactionHash: "b".repeat(64), feeBump: true } };
  h.historyRequests[0].deferred.resolve(pageResult([receipt])); await h.flush();
  assert.match(text(h.tree), /Sent.*\$50\.00(?!\d)/);
  assert.doesNotMatch(text(h.tree), /Network fee|Paid by another wallet/);
  openReceipt(h.tree, "99:payment"); h.render();
  assert.match(text(h.tree), /Network feePaid by another wallet0\.0000321 XLM/);
  assert.match(text(h.tree), /Fee payer.*GCBKRBB/);
  assert.match(text(h.tree), /total fee for the transaction, not a fee per movement/);
  assert.match(text(h.tree), /Fee-bump transaction/);
  assert.ok(nodes(h.tree).some(node => node.props.href === `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}` && text(node) === "View network fee receipt"));
  assert.doesNotMatch(text(h.tree), /Paid by your wallet/);
  h.unmount();
});

test("a USDC viewer's receipt has no network-fee line, payer or fee receipt: the fee is XLM (owner decision, 7 Dec 2026)", async () => {
  const fee = { status: "available" as const, amountStroops: "321", payer: counterparty, paidByWallet: false, transactionHash: "b".repeat(64), feeBump: true };
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const h = mount({ locale, usdcViewer: true }); h.emitAuth("owner-a"); await h.flush();
    const usdc = { ...item("99:payment", "sent", "500000000"), asset: USDC_ACTIVITY_ASSET, fee };
    const earlier = { ...valuedAt("1115384616", { id: "98:payment" }), fee };
    h.historyRequests[0].deferred.resolve(pageResult([usdc, earlier])); await h.flush();
    for (const id of ["99:payment", "98:payment"]) {
      openReceipt(h.tree, id); h.render();
      const sheet = nodes(h.tree).find(node => node.props.id === `activity-receipt-${id}`)!;
      const words = activityCopy(locale);
      assert.doesNotMatch(text(sheet), /XLM|0\.0000321/, `${locale} ${id}`);
      for (const key of ["fee", "paidByOther", "feePayer", "feeScope", "feeBump", "feeReceipt"] as const) assert.ok(!text(sheet).includes(words(key)), `${locale} ${id} ${key}`);
      assert.ok(!nodes(sheet).some(node => node.props.href === `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`));
      // The movement itself is still named, with its hash.
      assert.ok(text(sheet).includes(words(id === "99:payment" ? "filterSent" : "filterReceived")) || text(sheet).includes(words("sent", { asset: "USDC" })), `${locale} ${id}`);
      h.render();
    }
    h.unmount();
  }
});

test("unknown fees are never displayed as zero or incorrectly assigned to an incoming receiver", async () => {
  const h = mount({ locale: "id" }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  assert.doesNotMatch(text(h.tree), /Biaya jaringan belum tersedia/);
  openReceipt(h.tree, "101:sac-0"); h.render();
  assert.match(text(h.tree), /Biaya jaringan belum tersedia/);
  assert.match(text(h.tree), /Kami tidak menganggap biayanya nol atau menebak siapa yang membayar/);
  assert.doesNotMatch(text(h.tree), /Biaya jaringan: 0 XLM|Dibayar dari wallet kamu/);
  h.unmount();
});

const marketQuote = (age = 0, status: "fresh" | "stale" = "fresh"): MarketPriceResult => {
  const updatedAt = Math.floor(Date.now() / 1000) - age;
  return { status, source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { updatedAt, prices: { usd: .2, php: 12, idr: 3000, vnd: 5000 } },
    usdc: { updatedAt, prices: { usd: 1, php: 58, idr: 15000, vnd: 25000 } },
  } };
};

test("confirmed receipt shows matched participant handle/photo plus both public wallets and actual gas payer", async () => {
  const fixture = item(); fixture.fee = { status: "available", amountStroops: "100", payer: counterparty, paidByWallet: false, transactionHash: fixture.hash, feeBump: false };
  const result = pageResult([fixture]); if (!result.ok) throw Error("Fixture");
  result.identities = [{ address, handle: "recipient_handle", photoUrl: null }, { address: counterparty, handle: "sender_handle", photoUrl: "https://lh3.googleusercontent.com/a/consented-fixture" }];
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(result); await h.flush();
  assert.match(text(h.tree), /@sender_handleReceived\d\d:\d\d/);
  assert.ok(nodes(h.tree).some(node => node.type === "AccountAvatar" && node.props.name === "sender_handle" && node.props.photoUrl === result.identities![1].photoUrl));
  openReceipt(h.tree, fixture.id); h.render();
  assert.match(text(h.tree), /From@sender_handle/); assert.match(text(h.tree), /To@recipient_handle/);
  assert.ok(text(h.tree).includes(address) && text(h.tree).includes(counterparty));
  assert.match(text(h.tree), /0\.00001 XLM/); assert.match(text(h.tree), /Fee payerGCBKRBB/);
  h.unmount();
});

test("personal history names cause donations, arisan winnings and disaster contributions without fake user profiles", async () => {
  const fixtures = (["campaign-donation", "arisan-win", "disaster-contribution"] as const).map((type, index) => ({ ...item(String(index + 11)),
    direction: type === "arisan-win" ? "received" as const : "sent" as const,
    context: { type, referenceId: type === "disaster-contribution" ? null : "7", contractId: "C" + "A".repeat(55), title: type === "campaign-donation" ? "Dialysis - 12 sessions" : null } }));
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult(fixtures)); await h.flush();
  // The row shows the receipt's own words; the shorter one is spoken.
  for (const fixture of fixtures) {
    const row = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === fixture.id)!;
    assert.ok(text(row).includes(activityReceipt.receiptTitle(fixture, "en")));
    assert.ok(String(row.props["aria-label"]).startsWith(activityReceipt.cardKindLabel(fixture, "en")));
  }
  assert.deepEqual(fixtures.map(fixture => activityReceipt.cardKindLabel(fixture, "en")), ["Donated", "Payout", "Contributed"]);
  assert.match(text(h.tree), /Dialysis - 12 sessions/); assert.match(text(h.tree), /Disaster relief/);
  openReceipt(h.tree, fixtures[0].id); h.render();
  assert.ok(nodes(h.tree).some(node => node.type === "Link" && node.props.href === "/campaigns?id=7"));
  assert.match(text(nodes(h.tree).find(node => node.type === "dialog")), /Cause donation.*Dialysis - 12 sessions/);
  h.emitAuth("owner-b"); await h.flush(); assert.doesNotMatch(text(h.tree), /Dialysis - 12 sessions|Cause donation|Arisan winnings/);
  h.unmount();
});

test("recurring campaign receipts have a localized purpose and open the recurring detail", async () => {
  const options: { locale: "en" | "id" | "tl" | "vi" } = { locale: "en" };
  const fixture: WalletActivityItem = { ...item("recurring-campaign", "sent"), context: {
    type: "campaign-donation", referenceId: "r8", contractId: "C" + "B".repeat(55), title: null,
  } };
  const h = mount(options); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([fixture])); await h.flush();
  for (const locale of ["en", "id", "tl", "vi"] as const) {
    options.locale = locale; h.render();
    assert.ok(text(h.tree).includes(activityCopy(locale)("recurringCampaignName", { id: "8" })));
  }
  openReceipt(h.tree, fixture.id); h.render();
  assert.ok(nodes(h.tree).some(node => node.type === "Link" && node.props.href === "/campaigns?id=r8"));
  h.unmount();
});

test("unrelated identity DTO never appears on another receipt; missing app profile uses truthful wallet fallback", async () => {
  const result = pageResult([item()]); if (!result.ok) throw Error("Fixture");
  result.identities = [{ address: "G" + "A".repeat(55), handle: "wrong_wallet", photoUrl: "https://lh3.googleusercontent.com/a/wrong" }];
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(result); await h.flush();
  assert.doesNotMatch(text(h.tree), /wrong_wallet/); assert.match(text(h.tree), /Stellar walletReceived\d\d:\d\d/);
  // A wallet with no Salapi account gets the wallet sign, not made-up initials.
  assert.equal(nodes(h.tree).filter(node => node.type === "AccountAvatar").length, 0);
  assert.equal(nodes(h.tree).filter(node => node.type === "RiWalletLine").length, 1); h.unmount();
});

test("verified campaign purpose follows language without changing receipts or re-reading activity", async () => {
  const options: { locale: "en" | "id" | "tl" | "vi" } = { locale: "en" };
  const fixture: WalletActivityItem = { ...item("locale-campaign", "sent", "3000000000"), context: {
    type: "campaign-donation", referenceId: "8", contractId: "C" + "A".repeat(55),
    title: "QA · Original ledger title", circleId: "cebu-community-water",
  } };
  const original = JSON.stringify(fixture);
  const h = mount(options); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([fixture])); await h.flush();
  const reads = h.historyRequests.length;
  for (const locale of ["en", "id", "tl", "vi"] as const) {
    options.locale = locale; h.render();
    assert.ok(text(h.tree).includes(contentCopy.circleDisplayTitle(fixture.context!.circleId!, locale)!)); assert.doesNotMatch(text(h.tree), /QA ·/);
    // A gift's figure takes no sign: its cause stands beside it.
    assert.match(text(h.tree), /(?<!−)300 XLM/);
    assert.equal(h.historyRequests.length, reads);
    assert.equal(JSON.stringify(fixture), original);
  }
  h.unmount();
});

test("the Activity card keeps exact XLM visible and places its estimate in the receipt details", async () => {
  const options = { prices: marketQuote() }, h = mount(options); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  assert.match(text(h.tree), /\+446\.1538462 XLM/);
  assert.doesNotMatch(text(h.tree), /≈ 89\.23 USDC/);
  // A fresh quote shows the card in dollars, as the prototype does, with the exact XLM under it.
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-equivalent"] === "fresh").length, 1);
  assert.match(text(h.tree), /≈ \+\$89\.23\+446\.1538462 XLM/);
  assert.ok(nodes(h.tree).some(node => node.props.href === "https://www.coingecko.com" && text(node) === "CoinGecko" && node.props.rel === "noopener noreferrer"));
  assert.match(text(h.tree), /not a historical receipt value or token conversion/);
  if (options.prices.status === "unavailable") throw Error("Fixture");
  options.prices.assets.usdc.prices.usd = .5; h.render();
  assert.doesNotMatch(text(h.tree), /≈ 178\.46 USDC/);
  openReceipt(h.tree, "101:sac-0"); h.render();
  const details = nodes(h.tree).find(node => node.props.id === "activity-receipt-101:sac-0");
  assert.match(text(details), /\+446\.1538462 XLM≈ 178\.46 USDC · Market estimatePrice updated/);
  h.unmount();
});

test("stale estimate is timestamped, expired/missing estimate is unavailable, never a fake zero", async () => {
  for (const prices of [marketQuote(150), marketQuote(0, "stale"), marketQuote(301), { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } as const]) {
    const h = mount({ prices }); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
    assert.equal(nodes(h.tree).filter(node => node.props["data-activity-equivalent"]).length, 0);
    openReceipt(h.tree, "101:sac-0"); h.render();
    const row = nodes(h.tree).find(node => node.props["data-activity-receipt-estimate"]);
    assert.ok(row);
    const quoteTime = nodes(h.tree).find(node => node.props.className === "quoteTime");
    if (prices.status === "stale" || (prices.status !== "unavailable" && prices.assets.xlm.updatedAt > Math.floor(Date.now() / 1000) - 300)) {
      assert.equal(row.props["data-activity-receipt-estimate"], "stale"); assert.match(text(quoteTime), /Older price/);
    } else {
      assert.equal(row.props["data-activity-receipt-estimate"], "unavailable");
      assert.match(text(row), /USDC equivalent unavailable/);
      assert.doesNotMatch(text(row), /≈ \+?0/);
    }
    h.unmount();
  }
});

test("actual USDC rows have no fabricated XLM conversion or current-equivalent badge", async () => {
  const receipt = item(); receipt.asset = USDC_ACTIVITY_ASSET;
  const h = mount({ prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([receipt])); await h.flush();
  // Exact dollars to the cent, half-up ([C30]: was "+446.1538462 USDC"); no quote is read for a USDC row.
  assert.match(text(h.tree), /\+\$446\.15(?!\d)/); assert.doesNotMatch(text(h.tree), /446\.1538462|USDC estimate|≈/);
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-equivalent"]).length, 0); h.unmount();
});

test("account switch clears receipt identities and late old-owner photos cannot be restored", async () => {
  const result = pageResult([item()]); if (!result.ok) throw Error("Fixture");
  result.identities = [{ address: counterparty, handle: "old_owner_contact", photoUrl: "https://lh3.googleusercontent.com/a/old" }];
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(result); await h.flush();
  assert.match(text(h.tree), /old_owner_contact/); void h.watchers[0].changed(); await h.flush(); h.emitAuth("owner-b"); await h.flush();
  h.historyRequests[1].deferred.resolve(result); await h.flush(); assert.doesNotMatch(text(h.tree), /old_owner_contact/);
  h.historyRequests[2].deferred.resolve(pageResult([item()], null, address, "owner-b")); await h.flush(); assert.doesNotMatch(text(h.tree), /old_owner_contact/);
  assert.ok(nodes(h.tree).filter(node => node.type === "AccountAvatar").every(node => node.props.photoUrl === null)); h.unmount();
});

test("identity and equivalent labels are localized across en/tl/id/vi without changing actual asset", async () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const h = mount({ locale, prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
    assert.doesNotMatch(text(h.tree), /≈ 89\.23 USDC/);
    assert.ok(text(h.tree).includes(activityCopy(locale)("identityScope")));
    assert.match(text(h.tree), /\+446\.1538462 XLM/); assert.ok(text(h.tree).includes("USDC"));
    openReceipt(h.tree, "101:sac-0"); h.render(); assert.ok(text(h.tree).includes(activityCopy(locale)("marketEstimate"))); h.unmount();
  }
});

test("malformed optional identity objects and null entries never hide confirmed financial movements", async () => {
  for (const identities of [{ address: counterparty }, [null, false, [], "bad", { address: counterparty, handle: "<script>", photoUrl: 123 }]]) {
    const result = pageResult([item()]); if (!result.ok) throw Error("Fixture");
    result.identities = identities as never;
    const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(result); await h.flush();
    assert.equal(state(h.tree), "ready"); assert.match(text(h.tree), /\+446\.1538462 XLM/);
    assert.doesNotMatch(text(h.tree), /<script>/);
    assert.ok(nodes(h.tree).filter(node => node.type === "AccountAvatar").every(node => node.props.photoUrl === null)); h.unmount();
  }
});

test("optional identity enrichment applies a twelve-entry budget without altering the financial page", async () => {
  const result = pageResult([item()]); if (!result.ok) throw Error("Fixture");
  result.identities = [...Array.from({ length: 12 }, () => ({ address, handle: null, photoUrl: null })), { address: counterparty, handle: "over_budget", photoUrl: null }];
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(result); await h.flush();
  assert.equal(state(h.tree), "ready"); assert.match(text(h.tree), /\+446\.1538462 XLM/);
  assert.doesNotMatch(text(h.tree), /over_budget/); h.unmount();
});

test("rows preserve native digits, show the hour under their day and open full receipt details", async () => {
  const h = mount({ prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item("long", "received", "66923076924"), item("fifty", "sent", "500000000"), item("tiny", "sent", "1")])); await h.flush();
  const amounts = nodes(h.tree).filter(node => "data-activity-native-amount" in node.props);
  assert.deepEqual(amounts.map(text), ["+6692.3076924 XLM", "50 XLM", "0.0000001 XLM"]);
  assert.ok(amounts.every(node => node.type === "strong" && !text(node).includes("USDC")));
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-receipt-trigger"] && String(node.props["aria-label"]).endsWith("Transaction details")).length, 3);
  const button = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "fifty")!;
  // The whole card opens the receipt (owner, 10 Dec 2026): no chevron, and a sent transfer carries the paper-plane doodle.
  assert.ok(!nodes(button).some(node => /chev/i.test(String(node.props.className))));
  assert.equal(button.props["data-art"], "sent");
  // Only money in has a sign on screen (mockup A, 26 Dec 2026); the spoken label says both.
  assert.match(String(button.props["aria-label"]), /^Sent\. to Stellar wallet\. ≈ −\$10\.00, −50 XLM\. /);
  // The day stands once above its rows; a row says the hour.
  assert.match(text(button), /\d\d:\d\d/); assert.doesNotMatch(text(button), /Oct 6/);
  assert.deepEqual(nodes(h.tree).filter(node => node.type === h.diary.ActivityDayHead).map(node => node.props.label), [activityDayLabel(item().createdAt, "en")]);
  assert.doesNotMatch(text(button), /≈ 10\.00 USDC/);
  openReceipt(h.tree, "fifty"); h.render();
  assert.equal(nodes(h.tree).find(node => node.type === "dialog")?.props.id, "activity-receipt-fifty");
  assert.match(text(nodes(h.tree).find(node => node.type === "dialog")), /−50 XLM.*500000000/);
  h.click("Close transaction details");
  assert.equal(nodes(h.tree).filter(node => node.props.id === "activity-receipt-fifty").length, 0);
  h.unmount();
});

test("price and photo disclosure starts collapsed while Testnet risk and stale-price label stay in the summary", async () => {
  const h = mount({ prices: marketQuote(0, "stale") }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  const details = nodes(h.tree).find(node => node.type === "details" && node.props.className === "historyNotes")!;
  assert.ok(details); assert.notEqual(details.props.open, true);
  assert.match(text(details), /About prices, photos and receipts.*not a historical receipt value or token conversion/);
  assert.match(text(h.tree), /Testnet tokens have no monetary value/);
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-equivalent"]).length, 0);
  openReceipt(h.tree, "101:sac-0"); h.render();
  assert.match(text(nodes(h.tree).find(node => node.props.id === "activity-receipt-101:sac-0")), /Older price.*Network fee/);
  h.unmount();
});

test("a row gives the amount its own column, and a long title gives way to it", () => {
  const css = readFileSync(new URL("../components/screens/ActivityDiary.module.css", import.meta.url), "utf8");
  assert.match(css, /\.words \{ min-width: 0; flex: 1; \}/);
  assert.match(css, /\.amount \{ display: grid; flex: none;/);
});

test("a new incoming transfer is prepended automatically without clearing rows, details or older pagination", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  h.click("Load earlier transfers"); await h.flush();
  h.historyRequests[1].deferred.resolve(pageResult([item("90:payment")], "90")); await h.flush();
  openReceipt(h.tree, "90:payment"); h.render();
  assert.equal(h.watchers.length, 1);
  void h.watchers[0].changed(); await h.flush();
  assert.equal(state(h.tree), "ready");
  assert.match(text(h.tree), /446\.1538462/);
  assert.equal(nodes(h.tree).find(node => node.type === "dialog")?.props.id, "activity-receipt-90:payment");
  h.historyRequests[2].deferred.resolve(pageResult([item("110:payment", "received", "70000000"), item()], "100")); await h.flush();
  assert.deepEqual(nodes(h.tree).filter(node => "data-activity-native-amount" in node.props).map(text), ["+7 XLM", "+446.1538462 XLM", "+446.1538462 XLM"]);
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-receipt-trigger"] === "101:sac-0").length, 1);
  h.click("Load earlier transfers"); await h.flush(); assert.equal(h.historyRequests[3].cursor, "90"); h.unmount();
});

test("background read failures preserve the last confirmed rows and retry clears the error", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  void h.watchers[0].changed(); await h.flush();
  h.historyRequests[1].deferred.reject(Error("Offline fixture")); await h.flush();
  assert.equal(state(h.tree), "ready"); assert.match(text(h.tree), /446\.1538462.*?/);
  assert.match(text(h.tree), /Your Testnet history could not be loaded/);
  void h.watchers[0].changed(); await h.flush();
  h.historyRequests[2].deferred.resolve(pageResult([item()])); await h.flush();
  assert.doesNotMatch(text(h.tree), /could not be loaded/); h.unmount();
});

test("public proof, sign-out, account switch and unmount close the old wallet watcher", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()])); await h.flush();
  h.click("Public proof"); await h.flush(); assert.equal(h.watchers[0].closed, true);
  h.click("My activity"); await h.flush(); assert.equal(h.watchers.length, 2);
  h.emitAuth("owner-b"); await h.flush(); assert.equal(h.watchers[1].closed, true);
  h.historyRequests[1].deferred.resolve(pageResult([item()], null, counterparty, "owner-b")); await h.flush();
  assert.equal(h.watchers[2].address, counterparty);
  h.emitAuth(null); await h.flush(); assert.equal(h.watchers[2].closed, true); h.unmount();
});

test("events arriving while an older page is loading queue exactly one fresh head read", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  h.click("Load earlier transfers"); await h.flush();
  void h.watchers[0].changed(); void h.watchers[0].changed(); await h.flush(); assert.equal(h.historyRequests.length, 2);
  h.historyRequests[1].deferred.resolve(pageResult([item("90:payment")], "90")); await h.flush();
  assert.equal(h.historyRequests.length, 3); assert.equal(h.historyRequests[2].cursor, null);
  h.historyRequests[2].deferred.resolve(pageResult([item("110:payment", "received", "20000000"), item()], "100")); await h.flush();
  assert.match(text(h.tree), /\+2 XLM/); h.unmount();
});

test("a movement the live stream reports is read past the server's short cache, so a new donation shows without a reload", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  // Opening Activity may share the server's few-second cache with a read just before it.
  assert.equal(h.historyRequests[0].fresh, false);
  h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  // Horizon lists the donation a moment later and the stream says so: that read must not get the cached list back.
  void h.watchers[0].changed(); await h.flush();
  assert.equal(h.historyRequests[1].cursor, null);
  assert.equal(h.historyRequests[1].fresh, true);
  h.historyRequests[1].deferred.resolve(pageResult([item("110:payment", "received", "20000000"), item()], "101")); await h.flush();
  assert.match(text(h.tree), /\+2 XLM/); h.unmount();
});

test("a stream event queued behind an older page is read fresh too", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  h.click("Load earlier transfers"); await h.flush();
  assert.equal(h.historyRequests[1].fresh, false);
  void h.watchers[0].changed(); await h.flush();
  h.historyRequests[1].deferred.resolve(pageResult([item("90:payment")], "90")); await h.flush();
  assert.equal(h.historyRequests[2].cursor, null);
  assert.equal(h.historyRequests[2].fresh, true); h.unmount();
});

test("a nonoverlapping new head resets the cursor rather than leave a hidden page gap", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush(); h.historyRequests[0].deferred.resolve(pageResult([item()], "101")); await h.flush();
  void h.watchers[0].changed(); await h.flush();
  h.historyRequests[1].deferred.resolve(pageResult([item("999:payment", "received", "30000000")], "970")); await h.flush();
  assert.doesNotMatch(text(h.tree), /446\.1538462/);
  h.click("Load earlier transfers"); await h.flush(); assert.equal(h.historyRequests[2].cursor, "970"); h.unmount();
});


test("a confirmed transfer opens its own detail route with the transaction and operation identity", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const transfer = item("25791987282128897:sac-0");
  h.historyRequests[0].deferred.resolve(pageResult([transfer])); await h.flush();
  const row = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === transfer.id);
  assert.equal(row?.props.href, `/activity/${transfer.hash}.25791987282128897.sac-0`);
  assert.equal(row?.props["aria-haspopup"], undefined);
  h.unmount();
});

test("a confirmed Cause v2 donation reads Donated, matches its filter and opens its own receipt page", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const donation: WalletActivityItem = { ...item("25791987282128897:sac-0", "sent", "50000000"), context: {
    type: "campaign-donation", contractId: "C" + "D".repeat(55), referenceId: "4", title: "Clean water for Barangay 7", causeVersion: 2, organizerFeeBps: 500,
  } };
  const transfer = item("25791987282128898:payment", "sent", "10000000");
  h.historyRequests[0].deferred.resolve(pageResult([donation, transfer])); await h.flush();
  const row = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === donation.id)!;
  assert.equal(row.props.href, `/activity/${donation.hash}.25791987282128897.sac-0`);
  assert.equal(row.props["aria-haspopup"], undefined);
  // One row shape (owner pick A, 26 Dec 2026): the cause, what and when, the amount. "Donated" is spoken.
  assert.match(text(row), /^Clean water for Barangay 7Donation\d\d:\d\d5 XLM$/);
  assert.match(String(row.props["aria-label"]), /^Donated\. for Clean water for Barangay 7\. /);
  assert.doesNotMatch(text(row), /Sent|Stellar contract/);
  h.click("Donated");
  assert.deepEqual(nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter(Boolean), [donation.id]);
  h.unmount();
});

// PR-13 (DESIGN.md §1.4, [C16]). The server attaches `usdAtTime` to XLM rows only for a viewer whose money is USDC (a
// preview owner, everyone in `default`); every test above has none and reads exactly as before (a viewer on XLM). With
// it, a row never reads today's quote, even a fresh one, and never shows its XLM (owner decision, 7 Dec 2026).
const valuedAt = (usdUnits: string | null, overrides: Partial<WalletActivityItem> = {}): WalletActivityItem => ({ ...item(), ...overrides,
  usdAtTime: usdUnits === null ? null : { usdUnits, source: "market", pricedAt: "2026-10-06T13:00:00.000Z" } });

test("value at the time: a USDC viewer's XLM row shows only its dollars then, no XLM, and today's fresh quote is not read", async () => {
  const h = mount({ prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
  // 446.1538462 XLM; today's quote would read ≈ $89.23, the hour of the transfer said $0.25 (≈ $111.53).
  h.historyRequests[0].deferred.resolve(pageResult([valuedAt("1115384616"), valuedAt("1", { id: "102:sac-0", direction: "sent", amountStroops: "1" })])); await h.flush();
  const values = nodes(h.tree).filter(node => node.props["data-activity-equivalent"] === "at-time");
  assert.deepEqual(values.map(text), ["≈ +$111.53", "< $0.01"]);
  assert.equal(nodes(h.tree).filter(node => node.props["data-activity-equivalent"] === "fresh").length, 0);
  assert.equal(nodes(h.tree).filter(node => "data-activity-native-amount" in node.props).length, 0, "no XLM line under the dollars");
  for (const id of ["101:sac-0", "102:sac-0"]) {
    const card = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === id)!;
    assert.doesNotMatch(text(card) + String(card.props["aria-label"]), /XLM|89\.23|446/, id);
  }
  assert.match(String(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "101:sac-0")!.props["aria-label"]), /≈ \+\$111\.53\. Transaction details$/);
  assert.match(String(nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "102:sac-0")!.props["aria-label"]), /less than \$0\.01\. Transaction details$/);
  // The note under the list says what the dollars are, and still credits the source.
  const notes = nodes(h.tree).find(node => node.type === "details" && node.props.className === "historyNotes")!;
  assert.ok(text(notes).includes(activityCopy("en")("valueAtTimeScope")));
  assert.doesNotMatch(text(notes), /not a historical receipt value|shows XLM only/);
  assert.ok(nodes(notes).some(node => node.props.href === "https://www.coingecko.com"));
  // Its receipt sheet: the dollars and their day, with no market estimate, quote time or XLM amount.
  openReceipt(h.tree, "101:sac-0"); h.render();
  const sheet = text(nodes(h.tree).find(node => node.props.id === "activity-receipt-101:sac-0"));
  assert.match(sheet, /≈ \+\$111\.53Value on Oct 6, 2026 · CoinGecko/);
  assert.doesNotMatch(sheet, /Market estimate|Price updated|USDC equivalent unavailable|89\.23|446\.15|4461538462/);
  h.unmount();
});

test("value at the time: with no price from that time a USDC viewer's row and sheet say Value unavailable, never XLM or today's quote", async () => {
  const h = mount({ prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
  h.historyRequests[0].deferred.resolve(pageResult([valuedAt(null)])); await h.flush();
  const values = nodes(h.tree).filter(node => node.props["data-activity-equivalent"]);
  assert.deepEqual(values.map(text), ["Value unavailable"]); assert.equal(values[0].props["data-activity-value-unavailable"], "");
  assert.equal(nodes(h.tree).filter(node => "data-activity-native-amount" in node.props).length, 0);
  const card = nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === "101:sac-0")!;
  assert.doesNotMatch(text(card) + String(card.props["aria-label"]), /\$|≈|XLM|446/);
  assert.match(String(card.props["aria-label"]), /Value unavailable\. Transaction details$/);
  openReceipt(h.tree, "101:sac-0"); h.render();
  const sheet = nodes(h.tree).find(node => node.props.id === "activity-receipt-101:sac-0");
  assert.match(text(sheet), /Value unavailable/);
  assert.doesNotMatch(text(sheet), /\$|≈|Market estimate|USDC equivalent unavailable|446\.15/);
  assert.equal(nodes(sheet).filter(node => node.props["data-activity-receipt-estimate"]).length, 0);
  h.unmount();
});

test("the sign-up grant reads Welcome USDC from Salapi; a USDC viewer's page has no Friendbot XLM row at all", async () => {
  const h = mount({ prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
  // The server marks the grant (lib/server/walletActivityGrant.ts) and, for a USDC viewer, drops Friendbot's account
  // creation (marketPriceHistory.ts withValuesAtTime), so the page carries the grant alone.
  const grant: WalletActivityItem = { ...item("101:payment"), kind: "payment", asset: USDC_ACTIVITY_ASSET, amountStroops: "1000000000", grant: true };
  h.historyRequests[0].deferred.resolve(pageResult([grant])); await h.flush();
  const card = (id: string) => nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === id)!;
  assert.match(text(card(grant.id)), /^SalapiWelcome USDC\d\d:\d\d\+\$100\.00$/);
  assert.equal(card(grant.id).props["data-art"], "grant");
  assert.doesNotMatch(text(card(grant.id)), /Received|Stellar wallet/);
  assert.match(String(card(grant.id).props["aria-label"]), /^Welcome USDC\. from Salapi\. \+\$100\.00\. Transaction details$/);
  // The gift's own drawing alone: no person and no wallet stands on it, for it came from Salapi.
  assert.ok(!nodes(card(grant.id)).some(node => ["AccountAvatar", "RiWalletLine", "RiArrowLeftDownLine"].includes(String(node.type))));
  const ids = () => nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter((id): id is string => typeof id === "string");
  // The grant is the only card, and no card carries an XLM figure.
  assert.deepEqual(ids(), [grant.id]);
  assert.ok(nodes(h.tree).filter(node => node.props["data-activity-receipt-trigger"]).every(node => !/XLM/.test(text(node) + String(node.props["aria-label"]))));
  h.click("Received"); assert.deepEqual(ids(), [grant.id]);
  // Top up is empty: no XLM funding row is there to list.
  h.click("Top up"); assert.deepEqual(ids(), []); assert.ok(text(h.tree).includes(activityCopy("en")("noTopups")));
  h.click("All");
  openReceipt(h.tree, grant.id); h.render();
  const grantSheet = text(nodes(h.tree).find(node => node.props.id === `activity-receipt-${grant.id}`));
  assert.match(grantSheet, /Welcome USDC/); assert.match(grantSheet, /FromSalapi/);
  assert.doesNotMatch(grantSheet, /Received USDC/);
  h.unmount();

  // A viewer still on XLM: the Friendbot row is the Top up it always was.
  const funding: WalletActivityItem = { ...item("100:creation"), kind: "account-created", amountStroops: "100000000000" };
  const before = mount(); before.emitAuth("owner-a"); await before.flush();
  before.historyRequests[0].deferred.resolve(pageResult([funding])); await before.flush();
  const fundingCard = nodes(before.tree).find(node => node.props["data-activity-receipt-trigger"] === funding.id)!;
  assert.match(text(fundingCard), /^Top upTo your balance\d\d:\d\d\+10000 XLM$/);
  assert.equal(fundingCard.props["data-art"], undefined);
  before.unmount();

  // The grant's words ship in en/tl/id/vi.
  assert.equal(new Set((["en", "tl", "id", "vi"] as const).map(locale => receiptCopyModule.receiptCopy(locale)("kindGrant"))).size, 3);
});

test("a USDC viewer's notes under the list and its empty page name no XLM; a viewer on XLM reads as before", async () => {
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const words = activityCopy(locale);
    for (const key of ["confirmedUsdc", "emptyPageUsdc", "valueAtTimeScope"] as const) assert.doesNotMatch(words(key), /XLM/, `${locale} ${key}`);
    if (locale !== "en") assert.notEqual(words("confirmedUsdc"), activityCopy("en")("confirmedUsdc"));
    const h = mount({ locale, usdcViewer: true, prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
    h.historyRequests[0].deferred.resolve(pageResult([valuedAt("1115384616")])); await h.flush();
    const notes = nodes(h.tree).find(node => node.type === "details" && node.props.className === "historyNotes")!;
    assert.ok(text(notes).includes(words("confirmedUsdc")), locale);
    assert.ok(text(notes).includes(words("valueAtTimeScope")), locale);
    assert.doesNotMatch(text(notes), /XLM/, locale);
    h.unmount();
    const empty = mount({ locale, usdcViewer: true }); empty.emitAuth("owner-a"); await empty.flush();
    empty.historyRequests[0].deferred.resolve(pageResult([], "123")); await empty.flush();
    assert.ok(text(empty.tree).includes(words("emptyPageUsdc")), locale); assert.doesNotMatch(text(empty.tree), /XLM/, locale);
    empty.unmount();
  }
  const before = mount(); before.emitAuth("owner-a"); await before.flush();
  before.historyRequests[0].deferred.resolve(pageResult([item()])); await before.flush();
  assert.ok(text(nodes(before.tree).find(node => node.type === "details" && node.props.className === "historyNotes")).includes(activityCopy("en")("confirmed")));
  before.unmount();
});

test("value at the time: its words ship in en/tl/id/vi, and the row figure is the same in every language", async () => {
  const english = { scope: activityCopy("en")("valueAtTimeScope"), line: receiptCopyModule.receiptCopy("en")("valueOnDate", { date: "x" }) };
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const scope = activityCopy(locale)("valueAtTimeScope"), line = receiptCopyModule.receiptCopy(locale)("valueOnDate", { date: "x" });
    assert.ok(scope.length > 40 && line.includes("x") && line.includes("CoinGecko"), locale);
    if (locale !== "en") { assert.notEqual(scope, english.scope, locale); assert.notEqual(line, english.line, locale); }
    assert.ok(receiptCopyModule.valueDate("2026-12-03T05:20:00Z", locale).includes("2026"), locale);
    const h = mount({ locale, prices: marketQuote() }); h.emitAuth("owner-a"); await h.flush();
    h.historyRequests[0].deferred.resolve(pageResult([valuedAt("1115384616")])); await h.flush();
    assert.deepEqual(nodes(h.tree).filter(node => node.props["data-activity-equivalent"] === "at-time").map(text), ["≈ +$111.53"]);
    assert.ok(text(h.tree).includes(scope));
    h.unmount();
  }
});

// A Cause's own movements (a gift, a refund, a payout) carry its photo, and only the one the server verified (context.coverSrc).
const verifiedCover = "https://example.supabase.co/storage/v1/object/public/cause-media/drafts/a/cover.webp";
const coverOf = (tree: Element, id: string) => {
  const row = nodes(tree).find(node => node.props["data-activity-receipt-trigger"] === id)!;
  return { cover: row.props["data-cover"], photos: nodes(row).filter(node => node.type === "MediaImg"), style: row.props.style };
};
test("a donation carries its cause's verified cover, bright and lazy, with nothing written on it", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const donation: WalletActivityItem = { ...item("25791987282128897:sac-0", "sent", "50000000"), context: {
    type: "campaign-donation", contractId: "C" + "D".repeat(55), referenceId: "4", title: "Clean water for Barangay 7", causeVersion: 2, coverSrc: verifiedCover, organizer: counterparty } };
  h.historyRequests[0].deferred.resolve(pageResult([donation])); await h.flush();
  const { cover, photos, style } = coverOf(h.tree, donation.id);
  assert.equal(cover, ""); assert.equal(style, undefined);
  assert.equal(photos.length, 1);
  assert.equal(photos[0].props.src, verifiedCover); assert.equal(photos[0].props.loading, "lazy"); assert.equal(photos[0].props.alt, "");
  const row = () => nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === donation.id)!;
  const [picture] = nodes(row()).filter(node => node.props.className === "mark");
  assert.equal(text(picture), ""); assert.match(text(row()), /^Clean water for Barangay 7Donation\d\d:\d\d5 XLM$/);
  assert.equal(row().props["data-art"], undefined);
  // The heart says a gift; nobody's face stands on the cause's photo.
  assert.ok(nodes(picture).some(node => node.type === "RiHeartFill"));
  assert.equal(nodes(row()).filter(node => node.type === "AccountAvatar").length, 0);
  h.unmount();
});

test("a tip is written inside its gift: a v5 gift's own, or the one sent right after a v3 gift, whose receipt the row still opens", async () => {
  const gift = (id: string, causeVersion: 3 | 5, tipUnits?: string): WalletActivityItem => ({ ...item(id, "sent", "30000000"), asset: USDC_ACTIVITY_ASSET, context: {
    type: "campaign-donation", contractId: "C" + "D".repeat(55), referenceId: "4", title: "School kits", causeVersion, organizer: counterparty, ...(tipUnits === undefined ? {} : { tipUnits }) } });
  const tip: WalletActivityItem = { ...item("25791987282128950:sac-0", "sent", "20000000"), createdAt: "2026-10-06T13:29:32Z", asset: USDC_ACTIVITY_ASSET, tip: { anonymous: false, vaultUnits: "0", salapiUnits: "400000" } };
  const separate = gift("25791987282128940:sac-0", 3);
  const older = (id: string, tipUnits?: string) => ({ ...gift(id, 5, tipUnits), createdAt: "2026-10-05T09:00:00Z" });
  const inside = older("25791987282128930:sac-0", "10000000"), none = older("25791987282128929:sac-0", "0"), unread = older("25791987282128928:sac-0");
  const rows = [tip, separate, inside, none, unread];
  const h = mount({ kept: pageResult(rows) });
  const ids = () => nodes(h.tree).map(node => node.props["data-activity-receipt-trigger"]).filter((id): id is string => typeof id === "string");
  const card = (row: WalletActivityItem) => nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === row.id)!;
  assert.deepEqual(ids(), [separate, inside, none, unread].map(row => row.id));
  assert.match(text(card(separate)), /^School kitsDonation\d\d:\d\dincl\. \$2\.00 tip\$5\.00$/);
  assert.match(String(card(separate).props["aria-label"]), /^Donated\. for School kits\. −\$5\.00\. incl\. \$2\.00 tip\. Transaction details$/);
  // Two transactions, two receipts: the row opens the gift's, which links the tip's.
  assert.equal(card(separate).props.href, `${walletActivityDetailHref(separate)}?tip=${walletActivityDetailHref(tip)!.slice("/activity/".length)}`);
  assert.match(text(card(inside)), /incl\. \$1\.00 tip\$3\.00$/);
  assert.equal(card(inside).props.href, walletActivityDetailHref(inside));
  // No tip, and a tip that could not be read, say nothing.
  for (const row of [none, unread]) assert.doesNotMatch(text(card(row)) + String(card(row).props["aria-label"]), /tip/);
  // It counts once: under Donated, not again under Sent.
  h.click("Donated"); assert.equal(ids().length, 4);
  h.click("Sent"); assert.deepEqual(ids(), []);
  h.unmount();
  // The computer's table keeps both rows.
  const web = mount({ kept: pageResult(rows), web: true });
  assert.equal(nodes(web.tree).filter(node => node.props["data-activity-receipt-trigger"]).length, 5);
  web.unmount();
});

test("a donation without a verified cover stays plain, even when its title matches a cause", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const plain: WalletActivityItem = { ...item("25791987282128898:sac-0", "sent", "50000000"), context: {
    type: "campaign-donation", contractId: "C" + "D".repeat(55), referenceId: "4", title: "Clean water for Barangay 7", causeVersion: 2 } };
  h.historyRequests[0].deferred.resolve(pageResult([plain])); await h.flush();
  assert.deepEqual(coverOf(h.tree, plain.id), { cover: undefined, photos: [], style: undefined });
  h.unmount();
});

test("a refund and a payout carry their cause's cover too; other rows never do, and only a safe https or site URL is drawn", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const contractId = "C" + "D".repeat(55);
  const row = (type: "campaign-refund" | "campaign-payout" | "arisan-win" | "disaster-contribution", index: number) => ({
    ...item(`2579198728212890${index}:sac-0`, type === "disaster-contribution" ? "sent" as const : "received" as const),
    context: { type, contractId, referenceId: type === "disaster-contribution" ? null : "4", title: "Clean water for Barangay 7", causeVersion: 2 as const, coverSrc: verifiedCover } } as WalletActivityItem);
  const covered = [row("campaign-refund", 0), row("campaign-payout", 1)], plain = [row("arisan-win", 2), row("disaster-contribution", 3), { ...item("25791987282128910:payment", "sent"), context: undefined }];
  h.historyRequests[0].deferred.resolve(pageResult([...covered, ...plain])); await h.flush();
  for (const { id } of covered) assert.deepEqual(coverOf(h.tree, id).photos.map(photo => photo.props.src), [verifiedCover]);
  for (const other of plain) assert.deepEqual(coverOf(h.tree, other.id), { cover: undefined, photos: [], style: undefined }, other.context?.type ?? "transfer");
  h.unmount();
  const gift = (coverSrc: unknown) => ({ type: "campaign-donation", contractId, referenceId: "4", title: "Clean water", causeVersion: 2, coverSrc });
  for (const unsafe of ["javascript:alert(1)", "http://example.com/a.png", "//evil.example/a.png", "https://user:pw@example.com/a.png", 'https://example.com/a.png") , url("x', "https://example.com/a b.png", "", 7])
    for (const rule of [coverRule.donationRowCover, coverRule.causeRowCover]) assert.equal(rule(gift(unsafe)), null, String(unsafe));
  assert.equal(coverRule.donationRowCover(gift(verifiedCover)), verifiedCover);
  assert.equal(coverRule.donationRowCover(gift("/circles/generated/tino-relief.png")), "/circles/generated/tino-relief.png");
  assert.equal(coverRule.donationRowCover({ type: "campaign-donation", contractId, referenceId: "7", title: "Tino relief", circleId: "unknown-cause" }), null);
  assert.equal(coverRule.donationRowCover(null), null);
  // The receipt and the web table draw a cover for gifts alone; the phone's refund and payout rows ask causeRowCover.
  assert.equal(coverRule.donationRowCover({ ...gift(verifiedCover), type: "campaign-refund" }), null);
  assert.equal(coverRule.causeRowCover({ ...gift(verifiedCover), type: "campaign-refund" }), verifiedCover);
});

test("a drawing per kind for each theme, the side word, and the other person's photo on it", async () => {
  const h = mount(); h.emitAuth("owner-a"); await h.flush();
  const vault = { ...item("25791987282128920:sac-0", "sent"), context: { type: "disaster-contribution", contractId: "C" + "D".repeat(55), referenceId: null, title: null } } as WalletActivityItem;
  const received = item("25791987282128921:payment"), sent = item("25791987282128922:payment", "sent");
  // A tip, either way, is the gold card with the tip jar (owner pick, POV 7, 13 Dec 2026).
  const tipSent = { ...item("25791987282128923:payment", "sent"), tip: { anonymous: false } } as WalletActivityItem;
  const tipReceived = { ...item("25791987282128924:payment"), tip: { anonymous: true } } as WalletActivityItem;
  h.historyRequests[0].deferred.resolve({ ...pageResult([vault, received, sent, tipSent, tipReceived]),
    identities: [{ address: counterparty, handle: "sender_handle", photoUrl: "https://lh3.googleusercontent.com/a/consented-fixture" }] } as WalletActivityResult); await h.flush();
  const card = (id: string) => nodes(h.tree).find(node => node.props["data-activity-receipt-trigger"] === id)!;
  assert.deepEqual([vault, received, sent, tipSent, tipReceived].map(row => card(row.id).props["data-art"]), ["vault", "received", "sent", "tip", "tip"]);
  // A Disaster Vault contribution reads "for Disaster relief" with the vault's own drawing, and nobody on it.
  assert.match(String(card(vault.id).props["aria-label"]), /^Contributed\. for Disaster relief\. /);
  const people = (id: string) => nodes(card(id)).filter(node => node.type === "AccountAvatar" || node.type === "RiWalletLine").map(node => node.type === "AccountAvatar" ? [node.props.name, node.props.photoUrl, node.props.size] : "wallet");
  assert.deepEqual(people(vault.id), []);
  assert.match(String(card(received.id).props["aria-label"]), /\. from /); assert.match(String(card(sent.id).props["aria-label"]), /\. to /);
  // Owner (23 Dec 2026): who sent it and who got it are seen by their photo; an anonymous tipper is not hinted at.
  const photo = "https://lh3.googleusercontent.com/a/consented-fixture";
  assert.deepEqual([received, sent, tipSent].map(row => people(row.id)), [[["sender_handle", photo, 22]], [["sender_handle", photo, 22]], [["sender_handle", photo, 22]]]);
  assert.deepEqual(people(tipReceived.id), []);
  // Owner (26 Dec 2026): in the tidy list too the drawings for Send and Receive must stay, never plain icons.
  for (const row of [received, sent, tipSent, vault]) assert.ok(nodes(card(row.id)).some(node => node.props.className === "art"), row.id);
  h.unmount();
  assert.deepEqual((["en", "tl", "id", "vi"] as const).map(locale => receiptCopyModule.receiptCopy(locale)("sideFor")), ["for", "para sa", "untuk", "cho"]);
  // Each kind has a Light and a Dark doodle, and every file the stylesheet names ships in public/.
  const css = readFileSync(new URL("../components/screens/ActivityDiary.module.css", import.meta.url), "utf8");
  for (const kind of ["sent", "received", "vault", "grant", "tip"]) {
    const rule = '.mark[data-art="' + kind + '"] > .art { background-image: url("/activity-art/' + kind;
    assert.ok(css.includes("\n" + rule + '-light.webp");'), kind + " light");
    assert.ok(css.includes('\n:global([data-theme="dark"]) ' + rule + '-dark.webp");'), kind + " dark");
  }
  for (const [, file] of css.matchAll(/url\("(\/activity-art\/[^"]+)"\)/g)) assert.ok(readFileSync(new URL("../public" + file, import.meta.url)).length > 1000, file);
});

test("the receipt's USDC estimate reads one number format in every language, as the amounts beside it (source, en-US)", () => {
  assert.equal(activityEstimateLabel(1234.5), "1,234.50");
  assert.equal(activityEstimateLabel(0.004321), "0.0043");
  assert.equal(activityEstimateLabel.length, 1, "no locale argument");
});

test("Today, Yesterday and the date follow the zone given, across a month and a year", () => {
  const now = new Date("2026-12-12T01:00:00Z"); // 08:00 on 12 Dec in Jakarta, 01:00 on 12 Dec in UTC
  assert.equal(activityDayLabel("2026-12-11T23:30:00Z", "en", now, "Asia/Jakarta"), "Today");
  assert.equal(activityDayLabel("2026-12-11T23:30:00Z", "en", now, "UTC"), "Yesterday");
  assert.equal(activityDayLabel("2026-12-01T20:00:00Z", "en", now, "Asia/Jakarta"), "Dec 2");
  assert.equal(activityDayLabel("2025-12-31T20:00:00Z", "en", now, "Asia/Jakarta"), "Jan 1");
  assert.equal(activityDayLabel("2025-12-31T20:00:00Z", "en", now, "UTC"), "Dec 31, 2025");
  const first = new Date("2026-12-01T01:00:00Z");
  assert.equal(activityDayLabel("2026-11-30T10:00:00Z", "en", first, "Asia/Jakarta"), "Yesterday");
  assert.equal(receiptCopyModule.valueDate("2026-12-01T20:00:00Z", "en", "Asia/Jakarta"), "Dec 2, 2026");
});
