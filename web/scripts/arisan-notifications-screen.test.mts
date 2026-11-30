import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as gathering from "../lib/arisan-gatherings.ts";
import { activityStroopsToXlm, USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET, type WalletActivityResult } from "../lib/wallet-activity.ts";
import { activityCopy } from "../lib/i18n/wallet-activity.ts";

// Execute the actual client component with deterministic hook and transport
// boundaries. No live session, network, database or wallet signer is accessed.
type Node = { type: string; props: Record<string, unknown> };
const code = ts.transpileModule(readFileSync(new URL("../components/screens/ArisanNotificationsScreen.tsx", import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const notification: gathering.ArisanGatheringNotification = { id: "11111111-1111-4111-8111-111111111111", kind: "scheduled", roomId: 9, contractId: "C" + "A".repeat(55), type: "meeting_updated", title: "Meeting updated", body: "Friday at Community Hall", roomName: "Neighbourhood circle", createdAt: "2026-10-11T08:00:00.000Z", readAt: null, gatheringRevision: 1, startsAt: "2026-10-15T12:00:00.000Z", href: "https://evil.example" };
const initial: gathering.ArisanGatheringInboxResult = { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [notification], unreadCount: 1, delivery: "in_app" };
const activity: Extract<WalletActivityResult, { ok: true }> = {
  ok: true, ownerId: "00000000-0000-4000-8000-000000000001", address: null,
  items: [{ id: "20:payment", hash: "a".repeat(64), createdAt: new Date().toISOString(), direction: "sent", amountStroops: "25000000", counterparty: null, kind: "soroban-transfer", asset: XLM_ACTIVITY_ASSET, fee: { status: "unavailable" }, context: { type: "campaign-donation", contractId: "C" + "A".repeat(55), referenceId: "9", title: "Neighborhood clinic" } }],
  nextCursor: null,
};
const nodes = (value: unknown): Node[] => Array.isArray(value) ? value.flatMap(nodes) : value && typeof value === "object" && "props" in value ? [value as Node, ...nodes((value as Node).props.children)] : [];
const text = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value) : Array.isArray(value) ? value.map(text).join("") : value && typeof value === "object" && "props" in value ? text((value as Node).props.children) : "";
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { resolve, reject, promise }; }

function setup({ preview = false, state = initial, locale = "en", activityState = { ...activity, items: [] }, activityStatus = "ready" }: { preview?: boolean; state?: gathering.ArisanGatheringInboxResult; locale?: "en" | "id" | "tl" | "vi"; activityState?: unknown; activityStatus?: "ready" | "loading" | "unavailable" | "guest" } = {}) {
  const cells: unknown[] = []; let cursor = 0, dirty = true, tree: unknown;
  const effects = new Map<number, { deps: readonly unknown[]; cleanup?: () => void }>();
  const scheduled: { index: number; callback: () => void | (() => void); deps: readonly unknown[] }[] = [];
  const timers = new Map<number, { callback: () => void; delay: number }>(); let timer = 0;
  const refreshActivity = () => {};
  let read = async () => state;
  let post: (body: Record<string, unknown>) => Promise<{ ok: boolean; marked?: number; error?: string }> = async () => ({ ok: true, marked: 1 });
  const calls: { method: string; body?: Record<string, unknown> }[] = [];
  const react = {
    useState(initial: unknown) { const index = cursor++; if (!(index in cells)) cells[index] = typeof initial === "function" ? initial() : initial; return [cells[index], (value: unknown) => { cells[index] = typeof value === "function" ? value(cells[index]) : value; dirty = true; }]; },
    useRef(value: unknown) { const index = cursor++; return cells[index] ?? (cells[index] = { current: value }); },
    useCallback(callback: unknown, deps: readonly unknown[]) { const index = cursor++; const previous = cells[index] as { callback: unknown; deps: readonly unknown[] } | undefined; if (!previous || deps.some((value, at) => !Object.is(value, previous.deps[at]))) cells[index] = { callback, deps }; return (cells[index] as { callback: unknown }).callback; },
    useEffect(callback: () => void | (() => void), deps: readonly unknown[]) { const index = cursor++; const old = effects.get(index); if (!old || deps.some((value, at) => !Object.is(value, old.deps[at]))) scheduled.push({ index, callback, deps }); },
  };
  const jsx = (type: unknown, props: Record<string, unknown>) => typeof type === "function" ? type(props) : { type: String(type), props };
  const component = { exports: {} as { default(): unknown } };
  runInNewContext(code, { module: component, exports: component.exports, AbortController, Date,
    document: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
    setTimeout(callback: () => void, delay = 0) { const id = ++timer; timers.set(id, { callback, delay }); return id; }, clearTimeout(id: number) { timers.delete(id); }, setInterval() { return 1; }, clearInterval() {},
    async fetch(url: string, options: { method?: string; body?: string } = {}) {
      assert.equal(url, "/api/arisan/gatherings/inbox"); const body = options.body ? JSON.parse(options.body) as Record<string, unknown> : undefined;
      calls.push({ method: options.method ?? "GET", ...(body ? { body } : {}) });
      const result = options.method === "POST" ? await post(body!) : await read();
      return { ok: result.ok, json: async () => result };
    },
    require(name: string) {
      if (name === "react") return react;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "next/link") return { default: (props: Record<string, unknown>) => jsx("a", props) };
      if (name === "@/components/ui/kit") return { AppBar: ({ title, leading }: Record<string, unknown>) => jsx("header", { children: [title, leading] }), IconButton: ({ ariaLabel, ...props }: Record<string, unknown>) => jsx("button", { ...props, "aria-label": ariaLabel }), Ico: { back: () => null, bell: () => null, send: () => null, arrowDown: () => null } };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name === "@/lib/ui/useOwnedAccountRead") return { useOwnedAccountRead(_path: string, validate: (value: unknown) => boolean) { return { status: activityStatus === "ready" && !validate(activityState) ? "unavailable" : activityStatus, value: activityStatus === "ready" && validate(activityState) ? activityState : null, refresh: refreshActivity }; } };
      if (name === "@/lib/local-preview") return { isLocalPreview: preview };
      if (name === "@/lib/arisan-gatherings") return gathering;
      if (name === "@/lib/wallet-activity") return { activityStroopsToXlm, USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", USDC_TESTNET_SAC: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" };
      if (name === "@/lib/i18n/wallet-activity") return { activityCopy };
      if (name.endsWith(".module.css")) return { default: {} };
      throw Error(`Unexpected inbox dependency ${name}`);
    },
  });
  function render() { dirty = false; cursor = 0; tree = component.exports.default(); while (scheduled.length) { const effect = scheduled.shift()!; effects.get(effect.index)?.cleanup?.(); effects.set(effect.index, { deps: effect.deps, cleanup: effect.callback() || undefined }); } }
  async function settle() { for (let turn = 0; turn < 40; turn++) { if (dirty) render(); for (const [id, value] of [...timers]) if (value.delay === 0) { timers.delete(id); value.callback(); } await Promise.resolve(); } if (dirty) render(); }
  render();
  return { calls, settle, get tree() { return tree; }, get text() { return text(tree); },
    read(value: typeof read) { read = value; }, post(value: typeof post) { post = value; },
    button(label: string) { const found = nodes(tree).find(node => node.type === "button" && text(node) === label); assert.ok(found, label); return found; },
    async click(label: string) { const found = this.button(label); assert.ok(!found.props.disabled, label); (found.props.onClick as (event: unknown) => void)({ currentTarget: { dataset: { notificationId: found.props["data-notification-id"] } } }); await settle(); },
    unmount() { for (const effect of effects.values()) effect.cleanup?.(); },
  };
}

test("local preview performs no reads or writes and never simulates persisted notifications", async () => {
  const ui = setup({ preview: true }); await ui.settle(); assert.equal(ui.calls.length, 0); assert.match(ui.text, /No delivery has been simulated/); ui.unmount();
});
test("unauthorized inbox shows a return-to-inbox sign in link without private content", async () => {
  const ui = setup({ state: { ok: false, code: "unauthorized", error: "Signed saved wallet required" } }); await ui.settle();
  assert.ok(nodes(ui.tree).some(node => node.type === "a" && node.props.href === "/signin?next=%2Fnotifications")); assert.doesNotMatch(ui.text, /Community Hall/); ui.unmount();
});
test("notification room links derive the allowlisted scope and ignore arbitrary stored hrefs", async () => {
  const ui = setup(); await ui.settle();
  const links = nodes(ui.tree).filter(node => node.type === "a").map(node => node.props.href);
  assert.ok(links.includes("/arisan/scheduled/9")); assert.ok(!links.includes(notification.href)); assert.match(ui.text, /do not prove email, SMS or push delivery/); ui.unmount();
});
test("single mark read posts only the loaded UUID and does not update optimistically", async () => {
  const ui = setup(); await ui.settle(); const pending = deferred<{ ok: boolean; marked: number }>(); ui.post(() => pending.promise);
  const markButton = ui.button("Mark read"); const handler = markButton.props.onClick as (event: unknown) => void;
  const event = { currentTarget: { dataset: { notificationId: markButton.props["data-notification-id"] } } };
  handler(event); handler(event); await ui.settle();
  assert.equal(ui.calls.filter(call => call.method === "POST").length, 1); assert.deepEqual(ui.calls.find(call => call.body)!.body, { ids: [notification.id] });
  assert.match(ui.text, /Unread/); assert.doesNotMatch(ui.text, /Read status saved/);
  ui.read(async () => ({ ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [{ ...notification, readAt: "2026-10-11T08:10:00.000Z" }], unreadCount: 0, delivery: "in_app" }));
  pending.resolve({ ok: true, marked: 1 }); await ui.settle(); assert.match(ui.text, /Read status saved/); assert.ok(!nodes(ui.tree).some(node => node.type === "button" && text(node) === "Mark read")); ui.unmount();
});
test("mark all is limited to loaded unread records, not the global unread count", async () => {
  const readId = "22222222-2222-4222-8222-222222222222";
  const ui = setup({ state: { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [notification, { ...notification, id: readId, readAt: "2026-10-11T08:10:00.000Z" }], unreadCount: 99, delivery: "in_app" } }); await ui.settle(); await ui.click("Mark loaded updates read");
  assert.deepEqual(ui.calls.find(call => call.body)!.body, { ids: [notification.id] }); assert.match(ui.text, /older updates/); ui.unmount();
});
test("lost mark-read response remains unknown and never claims success", async () => {
  const ui = setup(); await ui.settle(); ui.post(async () => { throw Error("Lost response"); }); await ui.click("Mark read");
  assert.match(ui.text, /Read status could not be confirmed/); assert.doesNotMatch(ui.text, /Read status saved/); ui.unmount();
});
test("failed refresh clears previously loaded private notification content", async () => {
  const ui = setup(); await ui.settle(); assert.match(ui.text, /Community Hall/); ui.read(async () => { throw Error("Expired session"); }); await ui.click("Refresh");
  assert.doesNotMatch(ui.text, /Community Hall/); assert.match(ui.text, /could not be verified/); ui.unmount();
});
test("late initial read after unmount cannot populate the private inbox", async () => {
  const pending = deferred<gathering.ArisanGatheringInboxResult>(); const ui = setup(); ui.read(() => pending.promise); await ui.settle(); ui.unmount();
  pending.resolve(initial); await ui.settle(); assert.doesNotMatch(ui.text, /Community Hall/);
});
test("all four locales have real labels without changing stored notification content", async () => {
  for (const [locale, heading] of [["en", "Earlier"], ["id", "Sebelumnya"], ["tl", "Mas maaga"], ["vi", "Trước đó"]] as const) {
    const ui = setup({ locale }); await ui.settle(); assert.ok(ui.text.includes(heading)); assert.match(ui.text, /Friday at Community Hall/); ui.unmount();
  }
});

test("confirmed Testnet receipts join room updates in newest-first order and open their transaction receipt", async () => {
  const ui = setup({ activityState: activity }); await ui.settle();
  assert.match(ui.text, /Your 2\.5 XLM donation was confirmed/);
  assert.match(ui.text, /Neighborhood clinic/);
  assert.ok(ui.text.indexOf("Your 2.5 XLM donation was confirmed") < ui.text.indexOf("Meeting updated"));
  const links = nodes(ui.tree).filter(node => node.type === "a").map(node => node.props.href);
  assert.ok(links.includes(`/tx/${"a".repeat(64)}`));
  assert.ok(links.includes("/arisan/scheduled/9"));
  assert.ok(links.includes("/activity"));
  ui.unmount();
});

test("recurring campaign receipts pass validation and show their recurring detail link", async () => {
  const recurring = { ...activity.items[0], context: { type: "campaign-donation" as const, referenceId: "r9", title: null } };
  const ui = setup({ state: { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [], unreadCount: 0, delivery: "in_app" }, activityState: { ...activity, items: [recurring] } });
  await ui.settle();
  assert.match(ui.text, /Your 2\.5 XLM donation was confirmed/);
  assert.match(ui.text, /Recurring cause #9/);
  assert.ok(nodes(ui.tree).some(node => node.type === "a" && node.props.href === `/tx/${"a".repeat(64)}`));
  assert.ok(nodes(ui.tree).some(node => node.type === "a" && node.props.href === "/activity"));
  ui.unmount();
});

test("Circle USDC receipts retain their exact Testnet token amount", async () => {
  const item = { ...activity.items[0], id: "21:payment", hash: "b".repeat(64), direction: "received" as const, amountStroops: "12345678", asset: USDC_ACTIVITY_ASSET, context: undefined };
  const ui = setup({ state: { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [], unreadCount: 0, delivery: "in_app" }, activityState: { ...activity, items: [item] } }); await ui.settle();
  assert.match(ui.text, /You received 1\.2345678 USDC/);
  assert.ok(nodes(ui.tree).some(node => node.type === "a" && node.props.href === `/tx/${"b".repeat(64)}`));
  ui.unmount();
});

test("activity outage keeps independently verified room updates visible", async () => {
  const ui = setup({ activityStatus: "unavailable" }); await ui.settle();
  assert.match(ui.text, /Wallet activity is temporarily unavailable/);
  assert.match(ui.text, /Friday at Community Hall/);
  assert.doesNotMatch(ui.text, /No notifications yet/);
  ui.unmount();
});

test("malformed receipt asset data is not displayed as a Testnet notification", async () => {
  const bad = { ...activity, items: [{ ...activity.items[0], asset: { code: "USDC", issuer: "G" + "A".repeat(55), contractId: "C" + "A".repeat(55), decimals: 7, network: "testnet" } }] };
  const ui = setup({ state: { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [], unreadCount: 0, delivery: "in_app" }, activityState: bad }); await ui.settle();
  assert.match(ui.text, /Wallet activity is temporarily unavailable/);
  assert.doesNotMatch(ui.text, /donation was confirmed/);
  assert.doesNotMatch(ui.text, /No notifications yet/);
  ui.unmount();
});

test("malformed receipt context is rejected before it can reach the notification UI", async () => {
  const malformed = { ...activity, items: [{ ...activity.items[0], context: { type: "campaign-donation", referenceId: { id: "9" }, title: { html: "<script>" } } }] } as unknown;
  const ui = setup({ state: { ok: true, ownerId: "00000000-0000-4000-8000-000000000001", notifications: [], unreadCount: 0, delivery: "in_app" }, activityState: malformed }); await ui.settle();
  assert.match(ui.text, /Wallet activity is temporarily unavailable/);
  assert.doesNotMatch(ui.text, /\[object Object\]|script/);
  ui.unmount();
});

test("notification route uses the shared source-shaped read-only inbox", () => {
  const source = ts.transpileModule(readFileSync(new URL("../app/notifications/page.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const route = { exports: {} as { default(): Node } };
  runInNewContext(source, { module: route, exports: route.exports,
    require(name: string) {
      if (name === "@/components/screens/NotificationsScreen") return { default: "source-shaped-inbox" };
      if (name === "react/jsx-runtime") return { jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }), jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }) };
      throw Error(`Unexpected route dependency ${name}`);
    },
  });
  assert.equal(route.exports.default().type, "source-shaped-inbox");
});

test("the reusable inbox link is named and touch-sized in every locale", () => {
  const source = ts.transpileModule(readFileSync(new URL("../components/ArisanInboxLink.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const component = { exports: {} as { default(props: { locale: string }): Node } };
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type: String(type), props });
  runInNewContext(source, { module: component, exports: component.exports, require(name: string) { if (name === "next/link") return { default: "a" }; if (name === "react/jsx-runtime") return { jsx, jsxs: jsx }; throw Error(name); } });
  for (const locale of ["en", "id", "tl", "vi"]) { const link = component.exports.default({ locale }); assert.equal(link.props.href, "/notifications"); assert.ok(String(link.props["aria-label"]).length > 0); assert.equal((link.props.style as { width: number }).width, 44); assert.equal((link.props.style as { height: number }).height, 44); }
});
