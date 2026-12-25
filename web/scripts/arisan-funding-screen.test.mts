import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as domain from "../lib/arisan-funding.ts";
import * as feePolicy from "../lib/arisan-funding-fees.ts";
import * as scheduleDomain from "../lib/arisan-schedule.ts";
import { arisanAvailability } from "../lib/arisan-availability.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as xlmDollars from "../lib/xlm-dollars.ts";
import * as balanceCopy from "../lib/i18n/insufficient-balance.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

// These tests execute the actual screen, status panel, hook and storage helper.
// React scheduling, browser storage and server action transports are isolated
// boundaries. No database, wallet signer, network or live contract is accessed.
type Node = { type: string; props: Record<string, unknown> };
type Effect = { callback: () => void | (() => void); deps: readonly unknown[]; cleanup?: () => void };
type Result = { ok: boolean; hash?: string; pending?: boolean; id?: number; link?: string; error?: string };
type RecordValue = { version: 1; id: string; hash: string | null };
type State = { kind: "clear" | "unavailable" } | { kind: "locked"; record: RecordValue };
type Library = {
  beginSubmission(context: string): RecordValue | null;
  resolveSubmission(context: string, record: RecordValue, result: Result): State;
  readSubmissionState(context: string): State;
};
const context = "arisan:installment-create";
const hash = "a".repeat(64), otherHash = "b".repeat(64);
const contractId = "C" + "A".repeat(55), otherContract = "C" + "B".repeat(55);
const viewer = "G" + "A".repeat(55), otherViewer = "G" + "B".repeat(55);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const sources = {
  helper: compile("../lib/ui/unresolved-submission.ts"),
  hook: compile("../lib/ui/useUnresolvedSubmission.ts"),
  panel: compile("../components/ui/SubmissionStatusPanel.tsx"),
  screen: compile("../components/screens/ArisanFundingScreen.tsx"),
};
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const node = value as Node;
  return [node, ...nodes(node.props.children)];
}
function content(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(content).join("");
  return value && typeof value === "object" && "props" in value ? content((value as Node).props.children) : "";
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup({ lockedHash, storageRemovalDenied = false, scheduled = false, roomId, roomState, dollarsOnly = false, prices }: { lockedHash?: string | null; storageRemovalDenied?: boolean; scheduled?: boolean;
  roomId?: number; roomState?: Record<string, unknown>; dollarsOnly?: boolean; prices?: MarketPriceResult } = {}) {
  const data = new Map<string, string>(), cells: unknown[] = [];
  const effects = new Map<number, Effect>(), queuedEffects = new Map<number, Effect>();
  const timers = new Map<number, () => void>(), intervals = new Map<number, () => void>();
  const browser = new EventTarget();
  const calls = { mutations: [] as { method: string; args: unknown[] }[], recoveries: [] as string[], status: [] as string[], paths: [] as string[], lists: 0 };
  let cursor = 0, timerId = 0, sequence = 0, dirty = true, tree: unknown;
  let listResult: Record<string, unknown> = { ready: true, contractId, viewer,
    cadenceSecs: { Weekly: 60, Biweekly: 120, Monthly: 300 }, firstCommitWindow: 300, rooms: [], nextCursor: null };
  let recovery: (reported: string) => Promise<Result> = async reported => ({ ok: true, hash: reported, id: 42, link });
  let status: (reported: string) => Promise<Result> = async reported => ({ ok: true, hash: reported });
  let create: (input: unknown) => Promise<Result> = async () => ({ ok: false, pending: true, hash, link, error: "Creation confirmed; room verification is pending." });
  let invitationResult: Record<string, unknown> = { ok: false, error: "No fixture invitation" };
  const globals = {
    window: browser, Event, sessionStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem(key: string, value: string) { data.set(key, value); },
      removeItem(key: string) { if (storageRemovalDenied) throw Error("Denied removal"); data.delete(key); },
    },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}` },
    setTimeout(callback: () => void) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id: number) { timers.delete(id); },
    setInterval(callback: () => void) { const id = ++timerId; intervals.set(id, callback); return id; },
    clearInterval(id: number) { intervals.delete(id); },
    document: { visibilityState: "visible" },
    fetch() { throw Error("Network forbidden in isolated screen tests"); },
  };
  function load<T>(source: string, dependencies: Record<string, unknown>): T {
    const sandboxModule = { exports: {} as T };
    runInNewContext(source, { ...globals, module: sandboxModule, exports: sandboxModule.exports, require(name: string) {
      if (instantTapStub(name)) return instantTapStub(name); assert.ok(name in dependencies, `Unexpected screen dependency: ${name}`);
      return dependencies[name];
    } });
    return sandboxModule.exports;
  }
  function useState(initial: unknown) {
    const index = cursor++;
    if (!(index in cells)) cells[index] = typeof initial === "function" ? initial() : initial;
    return [cells[index], (next: unknown) => {
      const value = typeof next === "function" ? next(cells[index]) : next;
      if (!Object.is(cells[index], value)) { cells[index] = value; dirty = true; }
    }] as const;
  }
  const react = {
    useState,
    useRef(initial: unknown) { const index = cursor++; return cells[index] ?? (cells[index] = { current: initial }); },
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const index = cursor++, previous = effects.get(index);
      if (!previous || deps.length !== previous.deps.length || deps.some((value, at) => !Object.is(value, previous.deps[at]))) {
        queuedEffects.set(index, { callback, deps });
      }
    },
    useCallback(callback: unknown, deps: readonly unknown[]) {
      const index = cursor++, previous = cells[index] as { callback: unknown; deps: readonly unknown[] } | undefined;
      if (!previous || deps.length !== previous.deps.length || deps.some((value, at) => !Object.is(value, previous.deps[at]))) cells[index] = { callback, deps };
      return (cells[index] as { callback: unknown }).callback;
    },
    useTransition() {
      const [pending, setPending] = useState(false);
      return [pending, (callback: () => unknown) => {
        setPending(true);
        Promise.resolve().then(callback).finally(() => setPending(false));
      }];
    },
  };
  const jsx = (type: unknown, props: Record<string, unknown>): unknown => typeof type === "function" ? type(props) : { type: String(type), props };
  const jsxRuntime = { jsx, jsxs: jsx };
  const localPreview = { isLocalPreview: false };
  const library = load<Library>(sources.helper, { "../local-preview": localPreview });
  const hook = load(sources.hook, { react, "@/lib/local-preview": localPreview, "./unresolved-submission": library,
    "@/app/actions": { checkSubmittedTransaction(reported: string) { calls.status.push(reported); return status(reported); } } });
  const css = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const panel = load<{ default(props: Record<string, unknown>): unknown }>(sources.panel, {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: (props: Record<string, unknown>) => jsx("a", props) },
    "./SubmissionStatusPanel.module.css": css,
  });
  const actions: Record<string, unknown> = {
    async fundingList() { calls.lists++; return listResult; },
    async fundingRecoverCreate(reported: string) { calls.recoveries.push(reported); return recovery(reported); },
    async fundingCreate(input: unknown) { calls.mutations.push({ method: "fundingCreate", args: [input] }); return create(input); },
  };
  for (const name of ["fundingState", "fundingResolveCode", "fundingJoin", "fundingDeposit", "fundingStart", "fundingLeave", "fundingCancel", "fundingCommit", "fundingReveal", "fundingFinalize"]) {
    actions[name] = async (...args: unknown[]) => { calls.mutations.push({ method: name, args }); throw Error(`Unexpected mutation ${name}`); };
  }
  actions.fundingResolveCode = async () => invitationResult;
  if (roomState) actions.fundingState = async () => roomState;
  const screen = load<{ default(props: { roomId?: number; scheduled?: boolean }): unknown }>(sources.screen, {
    react, "react/jsx-runtime": jsxRuntime,
    "@/components/I18nProvider": { useT: () => ({ locale: "en", currency: "en" }) },
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => dollarsOnly },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: prices ?? { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }) },
    "@/lib/xlm-dollars": xlmDollars, "@/lib/spend-check": spendCheck,
    "@/lib/i18n/insufficient-balance": balanceCopy,
    "next/link": { default: (props: Record<string, unknown>) => jsx("a", props) },
    "next/navigation": { useRouter: () => ({ push: (path: string) => { calls.paths.push(path); } }) },
    "@/components/ui/kit": { AppBar: (props: Record<string, unknown>) => jsx("header", props), Btn: (props: Record<string, unknown>) => jsx("button", props),
      IconButton: (props: Record<string, unknown>) => jsx("button", props), Ico: { back: () => null }, T: { fontSans: "test-font" } },
    "@/lib/ui/useGoBack": { useGoBack: () => () => undefined },
    "@/lib/ui/useArisanMemberIdentities": { useArisanMemberIdentities: () => new Map() },
    "@/components/ArisanMemberIdentity": { ArisanMemberAvatar: () => null, ArisanMemberIdentity: (props: Record<string, unknown>) => jsx("div", props) },
    "@/lib/ui/useUnresolvedSubmission": hook,
    "@/components/ui/SubmissionStatusPanel": panel,
    "@/lib/arisan-availability": arisanAvailability(!localPreview.isLocalPreview),
    "@/lib/local-preview": localPreview, "@/lib/arisan-funding": domain,
    "@/lib/arisan-funding-fees": feePolicy,
    "@/lib/arisan-schedule": scheduleDomain,
    "@/app/arisan-funding-actions": actions,
    "./ArisanFundingReminder": { default: () => null },
    "./ArisanGatheringPanel": { default: () => null },
    "@/components/ArisanInboxLink": { default: () => null },
    "./arisan-funding-preview": { FUNDING_PREVIEW_ACTORS: [viewer, otherViewer], FUNDING_PREVIEW_CONTRACT: contractId },
    "./ArisanFundingScreen.module.css": css,
  });
  if (lockedHash !== undefined) {
    const record = library.beginSubmission(context); assert.ok(record);
    library.resolveSubmission(context, record, { ok: false, pending: true, ...(lockedHash ? { hash: lockedHash } : {}) });
  }
  function render() {
    dirty = false; cursor = 0;
    tree = screen.default({ scheduled, roomId });
    for (const [index, effect] of queuedEffects) {
      effects.get(index)?.cleanup?.();
      effects.set(index, { ...effect, cleanup: effect.callback() || undefined });
    }
    queuedEffects.clear();
  }
  async function settle() {
    for (let loops = 0; loops < 20; loops++) {
      if (dirty) render();
      for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
      await Promise.resolve(); await Promise.resolve();
    }
    if (dirty || timers.size) throw Error("Screen did not settle");
  }
  render();
  return {
    calls, library, data, settle,
    get tree() { return tree; }, get text() { return content(tree); },
    button(label: string) { const button = nodes(tree).find(node => node.type === "button" && content(node) === label); assert.ok(button, label); return button; },
    click(label: string) {
      const button = this.button(label); assert.equal(!!button.props.disabled, false, `${label} must be enabled`);
      (button.props.onClick as () => void)();
    },
    input(label: string, value: string) {
      const field = nodes(tree).find(node => node.type === "label" && content(node).startsWith(label)); assert.ok(field, label);
      const input = nodes(field).find(node => node.type === "input"); assert.ok(input, label);
      assert.equal(!!input.props.disabled, false);
      (input.props.onChange as (event: unknown) => void)({ target: { value } });
    },
    select(label: string, value: string) {
      const field = nodes(tree).find(node => node.type === "label" && content(node).startsWith(label)); assert.ok(field, label);
      const input = nodes(field).find(node => node.type === "select"); assert.ok(input, label);
      assert.equal(!!input.props.disabled, false);
      (input.props.onChange as (event: unknown) => void)({ target: { value } });
    },
    recover(next: typeof recovery) { recovery = next; },
    status(next: typeof status) { status = next; },
    create(next: typeof create) { create = next; },
    invitation(next: Record<string, unknown>) { invitationResult = next; },
    list(next: Record<string, unknown>) { listResult = { ...listResult, ...next }; },
    state() { return library.readSubmissionState(context); },
    unmount() { for (const effect of effects.values()) effect.cleanup?.(); effects.clear(); },
  };
}

test("a locked create still exposes read-only recovery and opens only its original verified room", async () => {
  const ui = setup({ lockedHash: hash }); await ui.settle();
  assert.equal(ui.button("Review room terms").props.disabled, true);
  assert.equal(ui.button("Refresh verified state").props.disabled, true);
  ui.click("Refresh feature state"); await ui.settle();
  assert.deepEqual(ui.calls.recoveries, [hash]);
  assert.deepEqual(ui.calls.mutations, []);
  assert.deepEqual(ui.calls.paths, ["/arisan/funding/42"]);
  assert.equal(ui.state().kind, "clear");
  assert.match(ui.text, /No transaction was resubmitted/);
  ui.unmount();
});

test("scheduled invitation displays the agreed UTC first payout and exact interval before acceptance", async () => {
  const ui = setup({ scheduled: true }); await ui.settle();
  const first = Math.floor(Date.now() / 1000) + 5 * 86400;
  ui.invitation({ ok: true, room: { ready: true, name: "Agreed circle", memberCount: 1, memberTarget: 3, canJoin: true }, review: { contractId, roomId: 9, viewer, code: "ABC234", memberTarget: 3, shareStroops: "10000000", obligationStroops: "30000000", cadence: "Weekly", fundingDeadline: first - 2 * 86400, scheduledFirstDrawAt: first, scheduledIntervalDays: 14 } });
  ui.input("Invite code", "ABC234"); await ui.settle(); ui.click("Review invitation"); await ui.settle();
  const schedule = nodes(ui.tree).find(node => node.props["data-testid"] === "agreed-join-schedule"); assert.ok(schedule); assert.match(content(schedule), /UTC/); assert.match(content(schedule), /14 days/);
  assert.ok(ui.text.indexOf("First draw opens (UTC)") < ui.text.indexOf("Accept terms and join without deposit"));
  assert.equal(ui.calls.mutations.length, 0); ui.unmount();
});

for (const outcome of ["pending", "mismatch", "failure", "throw"] as const) {
  test(`recovery ${outcome} cannot clear the original hash, navigate or submit another operation`, async () => {
    const ui = setup({ lockedHash: hash });
    ui.recover(async () => {
      if (outcome === "throw") throw Error("Read-only transport interrupted");
      if (outcome === "mismatch") return { ok: true, hash: otherHash, id: 99, link };
      return { ok: false, pending: outcome === "pending", hash, error: "The original receipt is not verified." };
    });
    await ui.settle(); ui.click("Refresh feature state"); await ui.settle();
    const state = ui.state(); assert.equal(state.kind, "locked"); assert.ok(state.kind === "locked"); assert.equal(state.record.hash, hash);
    assert.deepEqual(ui.calls.recoveries, [hash]); assert.deepEqual(ui.calls.paths, []); assert.deepEqual(ui.calls.mutations, []);
    assert.equal(ui.button("Review room terms").props.disabled, true);
    assert.ok(nodes(ui.tree).some(node => node.props.role === "alert"));
    ui.unmount();
  });
}

test("generic RPC SUCCESS retains the lock until the screen independently recovers the original receipt", async () => {
  const ui = setup({ lockedHash: hash }); await ui.settle();
  ui.recover(async () => ({ ok: false, pending: true, hash, error: "Receipt still unresolved." }));
  ui.click("Check submitted status"); await ui.settle();
  assert.deepEqual(ui.calls.status, [hash]); assert.deepEqual(ui.calls.recoveries, [hash]);
  assert.equal(ui.state().kind, "locked"); assert.deepEqual(ui.calls.mutations, []); assert.deepEqual(ui.calls.paths, []);
  ui.recover(async reported => ({ ok: true, hash: reported, id: 42, link }));
  ui.click("Refresh feature state"); await ui.settle();
  assert.equal(ui.state().kind, "clear"); assert.deepEqual(ui.calls.paths, ["/arisan/funding/42"]);
  assert.deepEqual(ui.calls.mutations, []); ui.unmount();
});

test("rapid recovery clicks do not create concurrent reads or resubmit a transaction", async () => {
  const ui = setup({ lockedHash: hash }), response = deferred<Result>();
  ui.recover(() => response.promise); await ui.settle();
  const handler = ui.button("Refresh feature state").props.onClick as () => void;
  handler(); handler(); handler(); await ui.settle();
  assert.deepEqual(ui.calls.recoveries, [hash]); assert.equal(ui.state().kind, "locked");
  assert.deepEqual(ui.calls.mutations, []);
  response.resolve({ ok: true, hash, id: 42, link }); await ui.settle();
  assert.deepEqual(ui.calls.paths, ["/arisan/funding/42"]); assert.equal(ui.state().kind, "clear"); ui.unmount();
});

test("a no-hash unresolved marker cannot invent recovery evidence or unlock creation", async () => {
  const ui = setup({ lockedHash: null }); await ui.settle();
  ui.click("Refresh feature state"); await ui.settle();
  assert.deepEqual(ui.calls.recoveries, []); assert.deepEqual(ui.calls.mutations, []);
  assert.equal(ui.state().kind, "locked"); assert.deepEqual(ui.calls.paths, []); ui.unmount();
});

test("matching receipt cannot pretend a blocked storage removal cleared the safeguard", async () => {
  const ui = setup({ lockedHash: hash, storageRemovalDenied: true }); await ui.settle();
  ui.click("Refresh feature state"); await ui.settle();
  assert.equal(ui.state().kind, "locked"); assert.deepEqual(ui.calls.paths, []); assert.deepEqual(ui.calls.mutations, []);
  assert.match(ui.text, /safeguard could not be cleared/); ui.unmount();
});

test("an unmounted screen ignores a late recovery response without clearing or navigating", async () => {
  const ui = setup({ lockedHash: hash }), response = deferred<Result>();
  ui.recover(() => response.promise); await ui.settle();
  ui.click("Refresh feature state"); await ui.settle(); ui.unmount();
  response.resolve({ ok: true, hash, id: 42, link }); await Promise.resolve(); await Promise.resolve();
  assert.equal(ui.state().kind, "locked"); assert.deepEqual(ui.calls.paths, []); assert.deepEqual(ui.calls.mutations, []);
});

test("the actual create handler binds its reviewed creator and contract, and prevents rapid duplicate submits", async () => {
  const ui = setup(), response = deferred<Result>(); ui.create(() => response.promise); await ui.settle();
  ui.input("Room name", "Family"); await ui.settle(); ui.click("Review room terms"); await ui.settle();
  const handler = ui.button("Confirm room without deposit").props.onClick as () => void;
  handler(); handler(); await ui.settle();
  assert.equal(ui.calls.mutations.length, 1);
  assert.equal(ui.calls.mutations[0].method, "fundingCreate");
  assert.deepEqual(JSON.parse(JSON.stringify(ui.calls.mutations[0].args[0])), {
    contractId, expectedViewer: viewer, name: "Family", memberTarget: 3, shareXlm: "1", cadence: "Weekly", fundingDays: 7,
  });
  response.resolve({ ok: false, pending: true, hash, link, error: "Creation verified; room result still pending." }); await ui.settle();
  assert.equal(ui.state().kind, "locked");
  ui.click("Refresh feature state"); await ui.settle();
  assert.deepEqual(ui.calls.recoveries, [hash]); assert.equal(ui.calls.mutations.length, 1);
  assert.equal(ui.state().kind, "clear"); assert.deepEqual(ui.calls.paths, ["/arisan/funding/42"]); ui.unmount();
});

for (const changed of [{ viewer: otherViewer }, { contractId: otherContract }]) {
  test(`a refreshed ${"viewer" in changed ? "account" : "contract"} invalidates the previous create review`, async () => {
    const ui = setup(); await ui.settle(); ui.input("Room name", "Family"); await ui.settle();
    ui.click("Review room terms"); await ui.settle();
    assert.ok(ui.button("Confirm room without deposit"));
    ui.list(changed); ui.click("Refresh verified state"); await ui.settle();
    assert.equal(nodes(ui.tree).some(node => node.type === "button" && content(node) === "Confirm room without deposit"), false);
    assert.equal(ui.button("Review room terms").props.disabled, false); assert.deepEqual(ui.calls.mutations, []); ui.unmount();
  });
}

test("unconfigured and subsequently failed reads disable create review, confirmation and invite review", async () => {
  const fresh = setup(); fresh.list({ ready: false, error: "Installment contract is not configured." }); await fresh.settle();
  fresh.input("Room name", "Family"); fresh.input("Invite code", "FAM234"); await fresh.settle();
  assert.equal(fresh.button("Review room terms").props.disabled, true); assert.equal(fresh.button("Review invitation").props.disabled, true);
  assert.deepEqual(fresh.calls.mutations, []); fresh.unmount();
  const stale = setup(); await stale.settle(); stale.input("Room name", "Family"); await stale.settle();
  stale.click("Review room terms"); await stale.settle();
  stale.list({ ready: false, error: "Verified state unavailable." }); stale.click("Refresh verified state"); await stale.settle();
  assert.equal(stale.button("Confirm room without deposit").props.disabled, true); assert.deepEqual(stale.calls.mutations, []); stale.unmount();
});

const futureDate = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
const verifiedSchedule = { minIntervalDays: 1, maxIntervalDays: 365, firstCommitWindow: 86400, revealWindow: 21600, maxFirstDrawDelay: 366 * 86400 };
async function scheduledForm(customDays = "7") {
  const ui = setup({ scheduled: true }); ui.list({ scheduleInfo: verifiedSchedule }); await ui.settle();
  ui.input("Room name", "Agreed schedule");
  ui.input("Funding closes on", futureDate(2)); ui.input("First draw date", futureDate(5)); ui.input("Agreed timezone", "Asia/Jakarta");
  ui.select("Draw interval", "Custom"); await ui.settle(); ui.input("Days between draws", customDays); await ui.settle();
  return ui;
}

test("scheduled creation requires verified limits and explicit agreed dates", async () => {
  const ui = setup({ scheduled: true }); await ui.settle(); ui.input("Room name", "Scheduled"); await ui.settle();
  assert.equal(ui.button("Review room terms").props.disabled, true);
  assert.match(ui.text, /timing limits are verified/);
  assert.deepEqual(ui.calls.mutations, []); ui.unmount();
});

test("scheduled create reviews exact timezone/UTC terms and uses its isolated destination", async () => {
  const ui = await scheduledForm("30");
  assert.equal(ui.button("Review room terms").props.disabled, false);
  ui.click("Review room terms"); await ui.settle();
  assert.match(ui.text, /Asia\/Jakarta/); assert.match(ui.text, /30 days/); assert.match(ui.text, /Full cycle per member3 XLM/);
  ui.create(async () => ({ ok: true, id: 42, hash, link })); ui.click("Confirm room without deposit"); await ui.settle();
  const input = ui.calls.mutations[0].args[0] as domain.FundingCreateReview;
  assert.equal(input.cadence, "Monthly"); assert.equal(input.schedule?.intervalDays, 30);
  assert.equal(input.schedule?.firstDrawAt, scheduleDomain.parseArisanZonedDateTime(futureDate(5), "19:00", "Asia/Jakarta"));
  assert.equal(input.schedule?.fundingDeadlineAt, scheduleDomain.parseArisanZonedDateTime(futureDate(2), "19:00", "Asia/Jakarta"));
  assert.deepEqual(ui.calls.paths, ["/arisan/scheduled/42"]); ui.unmount();
});

test("custom intervals and funding cutoff errors cannot be reviewed or submitted", async () => {
  const ui = await scheduledForm("366"); assert.equal(ui.button("Review room terms").props.disabled, true);
  ui.input("Days between draws", "1"); ui.input("Funding closes on", futureDate(5)); await ui.settle();
  assert.equal(ui.button("Review room terms").props.disabled, true); assert.deepEqual(ui.calls.mutations, []); ui.unmount();
});

/** An Open installment room the viewer belongs to: 1 of 3 XLM paid, 6 XLM pooled across members, one past payout. */
function fundingRoom(): Record<string, unknown> {
  return { ready: true, contractId, id: 7, name: "Funding circle", status: "Open", code: "ABC234", viewer, viewerIdentity: "personal", host: viewer,
    isHost: true, isMember: true, memberTarget: 3, memberCount: 2, shareStroops: "10000000", obligationStroops: "30000000", pooledStroops: "60000000",
    fullyFundedCount: 1, fundingDeadline: Math.floor(Date.now() / 1000) + 86_400, firstKocok: Math.floor(Date.now() / 1000) + 172_800, cadence: "Weekly",
    cadenceSecs: 60, round: 1, seats: [
      { addr: viewer, isYou: true, paidStroops: "10000000", remainingStroops: "20000000", fullyFunded: false, won: false, committed: false, revealed: false },
      { addr: otherViewer, isYou: false, paidStroops: "50000000", remainingStroops: "0", fullyFunded: true, won: false, committed: false, revealed: false }],
    winners: [{ round: 1, addr: otherViewer }], drawPhase: null, commitAt: 0, revealAt: 0, commitCount: 0, revealCount: 0, canJoin: false,
    canDeposit: true, readyToStart: false, canLeave: true, canCancel: true, canCommit: false, canReveal: false, canFinalize: false };
}
function fundingQuote(): MarketPriceResult {
  const at = Math.floor(Date.now() / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: { xlm: { prices: { usd: 0.5, php: 0.5, idr: 0.5, vnd: 0.5 }, updatedAt: at },
    usdc: { prices: { usd: 1, php: 1, idr: 1, vnd: 1 }, updatedAt: at } } } as unknown as MarketPriceResult;
}
function section(ui: ReturnType<typeof setup>, heading: string): string {
  const card = nodes(ui.tree).find(node => node.type === "section" && nodes(node).some(child => child.type === "h2" && content(child) === heading));
  assert.ok(card, heading);
  return content(card);
}

test("a viewer whose money is USDC sees an installment room in dollars; only the XLM contribution they sign stays exact", async () => {
  const ui = setup({ roomId: 7, roomState: fundingRoom(), dollarsOnly: true, prices: fundingQuote() });
  await ui.settle();
  const progress = section(ui, "Funding progress"), members = section(ui, "Members and funding"), payouts = section(ui, "Payout history");
  for (const figures of [progress, members, payouts]) assert.doesNotMatch(figures, /XLM/);
  assert.match(progress, /Total obligation per member≈ \$1\.50/);
  assert.match(progress, /Room pool remaining≈ \$3\.00/);
  assert.match(members, /≈ \$0\.50 deposited/); assert.match(members, /≈ \$1\.00 remaining/);
  // A past payout has no time on record, so it has no dollars from its time: never today's quote.
  assert.match(payouts, /Paid Value unavailable/);
  // The contribution the member types and signs is in exact XLM.
  assert.match(section(ui, "Your contribution"), /1 XLM/);
});

test("a viewer still on XLM sees the installment room in exact XLM, as before", async () => {
  const ui = setup({ roomId: 7, roomState: fundingRoom(), prices: fundingQuote() });
  await ui.settle();
  assert.match(section(ui, "Funding progress"), /Total obligation per member3 XLM/);
  assert.match(section(ui, "Funding progress"), /Room pool remaining6 XLM/);
  assert.match(section(ui, "Members and funding"), /1 XLM deposited/);
  assert.match(section(ui, "Payout history"), /Paid 3 XLM/);
  assert.doesNotMatch(content(ui.tree), /≈|Value unavailable/);
});
