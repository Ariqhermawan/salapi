import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { saveCampaignPreview, CAMPAIGN_PREVIEW_KEY } from "../lib/campaign-preview-storage.ts";
import { PREVIEW_CAMPAIGNS, PREVIEW_TIME, PREVIEW_WALLET } from "../lib/local-preview.ts";
import { campaignAmount, campaignSplit } from "../lib/campaign-money.ts";
import type { Campaign } from "../lib/campaign.ts";
import { d4CampaignStatusPresentation } from "../lib/campaign-discovery.ts";
import { d4CampaignDisplayTitle } from "../lib/d4-campaign-title.ts";
import { formatIllustrativeUsd } from "../lib/money.ts";
import { formatStroops } from "../lib/format-stroops.ts";
import * as discoveryCopy from "../lib/i18n/revamp-campaign-discovery.ts";
import * as accountCopy from "../lib/i18n/revamp-account.ts";
import { campaignDonorBadge } from "../lib/ui/testnet-donor.ts";
import * as circlesCopy from "../lib/i18n/revamp-circles.ts";
import * as contentCopy from "../lib/i18n/circles-content.ts";

type Mode = "normal" | "throw" | "drop" | "tamper" | "partial" | "read-blocked";
function storage(mode: Mode, seed = "previous-draft") {
  const memory = new Map<string, string>([[CAMPAIGN_PREVIEW_KEY, seed]]);
  let writes = 0;
  return {
    memory, get writes() { return writes; },
    getItem(key: string) { if (mode === "read-blocked") throw Error("Blocked read"); return memory.get(key) ?? null; },
    setItem(key: string, value: string) {
      writes++;
      if (writes === 1) {
        if (mode === "throw") throw Error("Blocked write");
        if (mode === "drop") return;
        if (mode === "tamper") { memory.set(key, "corrupted"); return; }
        if (mode === "partial") { memory.set(key, "partial"); throw Error("Interrupted write"); }
      }
      memory.set(key, value);
    },
    removeItem(key: string) { memory.delete(key); },
  };
}

for (const mode of ["throw", "drop", "tamper", "partial", "read-blocked"] as const) {
  test(`campaign preview: ${mode} never reports saved and preserves the existing draft`, () => {
    const store = storage(mode);
    assert.equal(saveCampaignPreview(store, PREVIEW_CAMPAIGNS), false);
    assert.equal(store.memory.get(CAMPAIGN_PREVIEW_KEY), "previous-draft");
    if (mode === "read-blocked") assert.equal(store.writes, 0);
  });
}
test("campaign preview: a verified write stores all money, recipients and approvals exactly", () => {
  const store = storage("normal");
  assert.equal(saveCampaignPreview(store, PREVIEW_CAMPAIGNS), true);
  assert.deepEqual(JSON.parse(store.getItem(CAMPAIGN_PREVIEW_KEY)!), PREVIEW_CAMPAIGNS);
});
test("campaign preview: a failed rollback still returns unconfirmed, never fabricated success", () => {
  const memory = new Map([[CAMPAIGN_PREVIEW_KEY, "old-draft"]]);
  let writes = 0;
  const store = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem(key: string) { if (++writes === 1) memory.set(key, "partial"); throw Error("Storage unavailable"); },
    removeItem() { throw Error("Storage unavailable"); },
  };
  assert.equal(saveCampaignPreview(store, PREVIEW_CAMPAIGNS), false);
  assert.equal(memory.get(CAMPAIGN_PREVIEW_KEY), "partial");
});

type Element = { type: unknown; props: Record<string, unknown> };
const media = {} as { vaultCampaignMedia: unknown };
runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/vault-campaign-media.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: media, require(name: string) {
  assert.equal(name, "./local-preview"); return { PREVIEW_CAMPAIGNS };
} });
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
function screen(mode: Mode, mockedTestnet = false, stateOverride?: {
  ok: true; contractId: string; now: string; viewer: string; campaigns: Campaign[]; circleLinks?: Record<string, string>;
}) {
  const code = ts.transpileModule(readFileSync(new URL("../components/screens/CampaignScreen.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const component = {} as { default(props: { id: string }): Element };
  const store = storage(mode, JSON.stringify(PREVIEW_CAMPAIGNS));
  const ownerId = "00000000-0000-4000-8000-000000000001";
  const hash = "a".repeat(64);
  const campaignState = stateOverride ?? { ok: true as const, contractId: "Testnet fixture", now: String(PREVIEW_TIME), viewer: PREVIEW_WALLET.address, campaigns: PREVIEW_CAMPAIGNS };
  const isTestnet = mockedTestnet || !!stateOverride;
  // Seed the loaded campaign state in the Testnet fixture, where effects are stubbed.
  const rootStates: unknown[] = isTestnet ? [campaignState] : [], cardStates: unknown[] = [];
  const donorRecords: { anonymous: boolean; publicProfileOk: boolean }[] = [];
  let states = rootStates, cursor = 0;
  const forbidden = () => { throw Error("No network or server actions permitted in campaign UI tests"); };
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const FixtureDate = class extends Date { static now() { return PREVIEW_TIME * 1000; } };
  runInNewContext(code, { exports: component, Date: FixtureDate, sessionStorage: store, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (name === "react") return {
      useState(initial: unknown) { const index = cursor++, active = states; if (!(index in active)) active[index] = typeof initial === "function" ? initial() : initial;
        return [active[index], (value: unknown) => { active[index] = typeof value === "function" ? value(active[index]) : value; }]; },
      useRef: () => ({ current: null }), useEffect: () => {}, useCallback: (fn: unknown) => fn,
    };
    if (name === "next/link") return { default: "Link" };
    if (name === "next/image") return { default: "Image" };
    if (name === "@/components/D4CampaignGallery") return { default: "D4CampaignGallery" };
    if (name === "@/components/ui/kit") return { T: {}, Ico: new Proxy({}, { get: () => () => null }), Btn: "Btn", Card: "Card", PoweredByStellar: "PoweredByStellar" };
    if (name === "@/components/ui/SuccessMotion") return { default: "SuccessMotion" };
    if (name === "@/lib/ui/useLegacyXlmDollars") return { useLegacyXlmDollars: () => ({ dollarsOnly: false, now: (stroops: string | bigint) => String(stroops) }) };
    if (name === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: () => ({
      locked: false, run: isTestnet ? (action: () => Promise<unknown>) => action() : forbidden,
    }) };
    if (name === "@/lib/ui/useCirclesSignupIdentity") return { useCirclesSignupIdentity: () => ({
      identity: isTestnet ? { status: "verified", ownerId } : { status: "guest" },
      refresh: () => {}, captureOwnerRevision: () => 0, isCurrentOwner: () => true,
    }) };
    if (name === "@/app/campaign-actions" && isTestnet) return {
      campaignState: async () => campaignState,
      prepareCampaignConfirmation: async () => ({ ok: true, intentId: "fixture-intent", action: "campaign_donate" }),
      cancelCampaignConfirmation: async () => ({ ok: true }),
      campaignDonate: async () => ({ ok: true, hash }),
    };
    if (name === "@/app/campaign-donor-actions") return { campaignDonorRecord: isTestnet
      ? async (campaignId: string, { anonymous, publicProfileOk }: (typeof donorRecords)[number]) => {
        donorRecords.push({ anonymous, publicProfileOk });
        return { ok: true, campaignId, hash, ownerId };
      } : forbidden };
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale: "en" }) };
    if (name === "@/lib/i18n/revamp-account") return accountCopy;
    if (name === "@/lib/i18n/revamp-circles") return circlesCopy;
    if (name === "@/lib/i18n/circles-content") return contentCopy;
    if (name === "@/lib/circles/seed") return { SEED_CIRCLES: [{ id: "road-rescue-monthly", category: "animals" }] };
    if (name === "@/lib/ui/testnet-donor") return { campaignDonorBadge };
    if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => { throw Error("Navigation forbidden in isolated campaign storage tests"); } };
    if (["@/components/AvailableWalletBalance", "@/components/CampaignDonationBadge"].includes(name)) return { __esModule: true, default: () => null };
    if (name === "@/lib/local-preview") return { isLocalPreview: !isTestnet, PREVIEW_WALLET, PREVIEW_CAMPAIGNS };
    if (name === "@/lib/campaign-preview-storage") return { saveCampaignPreview };
    if (name === "@/lib/campaign-money") return { campaignAmount, campaignSplit };
    if (name === "@/lib/money") return { formatIllustrativeUsd };
    if (name === "@/lib/format-stroops") return { formatStroops };
    if (name === "@/lib/campaign-discovery") return { d4CampaignStatusPresentation };
    if (name === "@/lib/d4-campaign-title") return { d4CampaignDisplayTitle };
    if (name === "@/lib/vault-campaign-media") return media;
    if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
    if (name.endsWith(".module.css")) return { default: {} };
    return {};
  }, crypto: { randomUUID: () => "00000000-0000-4000-8000-000000000001" },
  HTMLElement: class HTMLElement {}, window: { setTimeout(callback: () => void) { callback(); return 1; } },
  document: { activeElement: null, getElementById: () => null }, fetch: forbidden });
  let root: Element, card: Element;
  function render() {
    states = rootStates; cursor = 0; root = component.default({ id: campaignState.campaigns[0]?.id ?? "101" });
    const child = nodes(root).find(node => typeof node.type === "function" && node.type.name === "CampaignCard")!;
    assert.ok(child); states = cardStates; cursor = 0;
    card = (child.type as (props: unknown) => Element)(child.props);
  }
  render();
  function amountStage() {
    const child = nodes(root).find(node => typeof node.type === "function" && node.type.name === "CampaignDonationAmountStage")!;
    assert.ok(child);
    states = []; cursor = 0;
    return (child.type as (props: unknown) => Element)(child.props);
  }
  function startAmount(campaign = campaignState.campaigns[0], amount = "5") {
    const child = nodes(root).find(node => typeof node.type === "function" && node.type.name === "CampaignCard")!;
    const open = child.props.onOpenDonation as (campaign: unknown, amount: string) => void;
    open(campaign, amount);
    render();
    return amountStage();
  }
  function continueAmount(stage: Element) {
    assert.match(text(stage), /Beneficiary on release/); assert.match(text(stage), /Testnet XLM/);
    const continueButton = nodes(stage).find(node => node.type === "Btn" && text(node) === "Continue to review")!;
    assert.ok(continueButton);
    (continueButton.props.onClick as () => void)();
  }
  function openAmount() { startAmount(); }
  function continueReview() {
    const stage = amountStage();
    continueAmount(stage);
    render();
  }
  function reviewDonation() {
    openAmount();
    continueReview();
  }
  function changeAmount() {
    const stage = nodes(root).find(node => node.props["data-testid"] === "d4-donation-review")!;
    const button = nodes(stage).find(node => node.type === "Btn" && text(node) === "Change amount")!;
    (button.props.onClick as () => void)(); render();
  }
  return {
    store, review: reviewDonation, continueReview, changeAmount, donorRecords, startAmount, continueAmount,
    setDonorDisplay(checked: boolean) {
      const checkbox = nodes(root).find(node => node.type === "input" && node.props.type === "checkbox")!;
      assert.equal(checkbox.props.disabled, false);
      (checkbox.props.onChange as (event: unknown) => void)({ target: { checked } });
      render();
    },
    async settle() { await new Promise<void>(resolve => setImmediate(resolve)); render(); },
    confirmTestnet() {
      const confirm = nodes(root).find(node => node.type === "Btn" && text(node) === "Confirm Testnet donation")!;
      assert.ok(confirm, text(root));
      (confirm.props.onClick as () => void)();
    },
    get amountValue() { return (nodes(root).find(node => typeof node.type === "function" && node.type.name === "CampaignDonationAmountStage")?.props.amount as string | undefined); },
    async donate() {
      reviewDonation();
      const confirm = nodes(root).find(node => node.type === "Btn" && text(node) === "Confirm local example")!;
      assert.ok(confirm, text(root)); (confirm.props.onClick as () => void)();
      await Promise.resolve(); render();
    },
    get root() { return root; }, get card() { return card; },
  };
}
test("shared route motion cannot retain a transformed fixed-dialog containing block or modal stacking context", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const route = readFileSync(new URL("../components/RouteMotion.tsx", import.meta.url), "utf8");
  const entry = css.match(/\.sl-state-enter\s*\{([^}]+)\}/)?.[1];
  const keyframes = css.match(/@keyframes\s+sl-section-in\s*\{[\s\S]*?}\s*}/)?.[0];
  assert.ok(entry); assert.ok(keyframes);
  assert.match(route, /className="sl-state-enter sl-route" data-enter=\{motion\.current\.enter\}/);
  assert.match(entry, /animation:\s*sl-section-in\s+\.28s\s+ease-out\s+backwards/);
  assert.doesNotMatch(entry + keyframes, /transform\s*:|filter\s*:|will-change\s*:|contain\s*:|\bforwards\b|\bboth\b/);
  assert.match(keyframes, /opacity:\s*\.6/); assert.match(keyframes, /opacity:\s*1/);
  assert.match(css, /\.sl-state-enter:has\(\[aria-modal="true"\]\)\s*\{\s*animation:\s*none\s*}/);
  // The route wrapper does nothing on a direct load, and its slides (source `[data-enter]`) fill backwards only, so
  // a transform lives for the 280 ms entry alone; an open modal drops the entry at once.
  assert.match(css, /\.sl-route\{animation:none}/);
  const slides = [...css.matchAll(/\.sl-route\[data-enter="(?:forward|back|fade)"\]\{([^}]+)\}/g)].map(match => match[1]);
  assert.equal(slides.length, 3);
  for (const slide of slides) { assert.match(slide, /\bbackwards\b/); assert.doesNotMatch(slide, /\bforwards\b|\bboth\b|filter|will-change|contain/); }
  assert.match(css, /\.sl-route:has\(\[aria-modal="true"\]\)\{animation:none}/);
  // Reduced motion stops the entry through the one global switch (source index.css), not a rule of its own.
  const reducedMotion = /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}\s*\}/;
  assert.match(css, reducedMotion);
  assert.doesNotMatch(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^{}]*\.sl-(?:state-enter|route)/);
  // Cards and rows that rise in as a screen enters (owner, 10 Dec 2026) obey the same rules: backwards only, none under
  // an open dialog or with reduced motion, and only what RouteMotion marked as the screen entered.
  const rise = css.match(/\.sl-route\[data-enter\] \[data-rise\]\{([^}]+)\}/)?.[1];
  assert.ok(rise);
  assert.match(rise, /\bbackwards\b/); assert.doesNotMatch(rise, /\bforwards\b|\bboth\b|filter|will-change|contain/);
  assert.match(css, /@property --rise\{syntax:"<number>";inherits:false;/, "handed down, it has the whole screen worked out a second time");
  assert.match(css, /\.sl-route\[data-enter\] \[data-rise\]:has\(\[aria-modal="true"\]\)\{animation:none}/);
  // The screen that leaves is gone at once, so neither the next one nor its cards ever start from nothing (owner, 27 Dec 2026).
  for (const name of ["sl-enter-forward", "sl-enter-back", "sl-enter-tab", "sl-rise-in"])
    assert.ok(Number(css.match(new RegExp(`@keyframes ${name}\\{from\\{opacity:([\\d.]+)`))?.[1]) >= .5, name);
  assert.match(route, /if \(!enter \|\| marked\.current === key \|\| !screen\.current\) return;/, "marked once per entering screen");
});

test("visible app frame explicitly contains fixed dialogs without a transformed scroll wrapper", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const frame = css.match(/\.sl-app-frame\s*\{([^}]+)\}/)?.[1]; assert.ok(frame);
  assert.match(frame, /container:\s*phone \/ size\s*;/);
  assert.match(frame, /contain:\s*layout\s*;/);
  assert.doesNotMatch(frame, /transform\s*:|filter\s*:|will-change\s*:/);
  const route = css.match(/\.sl-state-enter\s*\{([^}]+)\}/)?.[1]; assert.ok(route);
  assert.doesNotMatch(route, /contain\s*:|transform\s*:/);
});

test("actual donation review is a full screen stage and changing amount cannot submit", () => {
  const ui = screen("normal"); ui.review();
  const stage = nodes(ui.root).find(node => node.props["data-testid"] === "d4-donation-review")!; assert.ok(stage);
  assert.equal(nodes(ui.root).some(node => node.props.role === "dialog"), false);
  assert.match(text(stage), /Review before sending/); assert.match(text(stage), /On release/);
  assert.match(text(stage), /No disaster relief share/);
  assert.ok(nodes(stage).some(node => node.props["data-testid"] === "d4-donation-review-actions"));
  const source = readFileSync(new URL("../components/screens/CampaignScreen.tsx", import.meta.url), "utf8");
  assert.match(source, /donationHeadingRef\.current\?\.focus\(\{ preventScroll: true }\)/);
  assert.match(source, /previousFocus\?\.focus\(\{ preventScroll: true }\)/);
  const change = nodes(stage).find(node => node.type === "Btn" && text(node) === "Change amount")!; assert.ok(change);
  (change.props.onClick as () => void)();
  ui.review();
  assert.equal(ui.store.writes, 0);
  assert.equal(ui.store.memory.get(CAMPAIGN_PREVIEW_KEY), JSON.stringify(PREVIEW_CAMPAIGNS));
});

test("mapped Circle title, D4 id and beneficiary stay consistent from Amount through Review", async () => {
  const campaign: Campaign = { ...PREVIEW_CAMPAIGNS[0], id: "37", title: "QA Circles: road-rescue-monthly" };
  const beneficiary = campaign.config.beneficiary;
  const ui = screen("normal", true, { ok: true, contractId: "Testnet fixture", now: String(PREVIEW_TIME),
    viewer: PREVIEW_WALLET.address, campaigns: [campaign], circleLinks: { "37": "road-rescue-monthly" } });
  const amount = ui.startAmount(campaign, "5");
  assert.equal(amount.props["data-campaign-id"], "37");
  assert.equal(amount.props["data-beneficiary-wallet"], beneficiary);
  assert.match(text(amount), /Save street dogs and cats hit by traffic in Yogyakarta/);
  assert.doesNotMatch(text(amount), /QA Circles:|Verified|Funding goal/);
  assert.ok(text(amount).includes(beneficiary));

  ui.continueAmount(amount);
  await ui.settle();
  const review = nodes(ui.root).find(node => node.props["data-testid"] === "d4-donation-review")!;
  assert.ok(review);
  assert.equal(review.props["data-campaign-id"], "37");
  assert.equal(review.props["data-beneficiary-wallet"], beneficiary);
  assert.match(text(review), /Cause #37/);
  assert.match(text(review), /Save street dogs and cats hit by traffic in Yogyakarta/);
  assert.doesNotMatch(text(review), /QA Circles:/);
  assert.ok(text(review).includes(beneficiary));
});

test("D4 uses the verified donor's current checkbox choice, including opt-out after changing amount", async () => {
  for (const publicProfileOk of [true, false]) {
    const ui = screen("normal", true);
    ui.review(); await ui.settle();
    assert.match(text(ui.root), /Anonymous in Salapi/);
    ui.setDonorDisplay(true);
    assert.match(text(ui.root), /Wallet, @username and permitted photo/);
    if (!publicProfileOk) {
      ui.changeAmount(); ui.continueReview(); await ui.settle();
      assert.match(text(ui.root), /Wallet, @username and permitted photo/);
      ui.setDonorDisplay(false);
      assert.match(text(ui.root), /Anonymous in Salapi/);
    }
    assert.deepEqual(ui.donorRecords, []);
    ui.confirmTestnet(); await ui.settle();
    assert.deepEqual(ui.donorRecords, [{ anonymous: !publicProfileOk, publicProfileOk }]);
  }
});

test("actual opening handler captures its opener before a disabled commit and Escape restores it without scrolling", () => {
  const source = readFileSync(new URL("../components/screens/CampaignScreen.tsx", import.meta.url), "utf8");
  const file = ts.createSourceFile("CampaignScreen.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let runSource = "", cancelSource = "", effectSource = "";
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (node.name.getText(file) === "run") runSource = node.initializer.getText(file);
      if (node.name.getText(file) === "cancelConfirm" && ts.isCallExpression(node.initializer)) {
        cancelSource = node.initializer.arguments[0]?.getText(file) ?? "";
      }
    }
    if (ts.isCallExpression(node) && node.expression.getText(file) === "useEffect" && node.arguments[0]?.getText(file).includes("function handleKey")) effectSource = node.arguments[0].getText(file);
    ts.forEachChild(node, visit);
  }
  visit(file); assert.ok(runSource); assert.ok(cancelSource); assert.ok(effectSource);
  const events: string[] = [], focusOptions: Record<string, unknown>[] = [];
  const listeners = new Map<string, (event: unknown) => void>();
  let active: FocusElement;
  function setActive(element: FocusElement) { active = element; }
  class FocusElement {
    disabled = false;
    readonly name: string;
    constructor(name: string) { this.name = name; }
    focus(options: Record<string, unknown>) {
      events.push(`focus:${this.name}`);
      if (this.disabled) return;
      focusOptions.push(options); setActive(this);
    }
    querySelectorAll() { return []; }
  }
  const opener = new FocusElement("review"), body = new FocusElement("body"), dialog = new FocusElement("dialog");
  active = opener;
  const forbidden = () => { throw Error("Opening or cancelling a local dialog must not call a server action"); };
  const context = {
    exports: {} as { open(...args: unknown[]): void; cancel(): void; effect(): (() => void) | undefined },
    HTMLElement: FocusElement, openerRef: { current: null as FocusElement | null }, dialogRef: { current: dialog },
    confirm: null as unknown, busy: false, submittingBusy: false, submission: { locked: false }, isLocalPreview: true,
    prepareCampaignConfirmation: forbidden, cancelCampaignConfirmation: forbidden,
    cancelConfirm() { context.exports.cancel(); },
    document: {
      get activeElement() { events.push(`active:${active.name}`); return active; },
      getElementById() { return null; },
      addEventListener(name: string, listener: (event: unknown) => void) { listeners.set(name, listener); },
      removeEventListener(name: string) { listeners.delete(name); },
    },
    window: { setTimeout(callback: () => void) { callback(); return 1; } },
    state: { ok: true, campaigns: [{ ...PREVIEW_CAMPAIGNS[0], id: "1" }], circleLinks: {} },
    identity: { status: "guest" }, captureOwnerRevision: () => 0, isCurrentOwner: () => true,
    locale: "en", showDonorProfile: false,
    d4CampaignDisplayTitle,
    setDone() {}, setLocalDone() {}, setDonorRecordStatus() {}, setDonorRecordError() {}, setError() {},
    setConfirm(value: unknown) {
      context.confirm = value;
      opener.disabled = value !== null;
      if (opener.disabled) { events.push("disable:review"); active = body; }
    },
  };
  const code = ts.transpileModule(`export const open = ${runSource}; export const cancel = ${cancelSource}; export const effect = ${effectSource};`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, context);
  const request = { kind: "donate", campaignId: "1", amountStroops: "50000000" };
  context.exports.open("Review", request, forbidden, false, forbidden);
  assert.equal(context.openerRef.current, opener);
  assert.ok(events.indexOf("active:review") < events.indexOf("disable:review"));
  assert.equal(active, body); assert.equal(opener.disabled, true);
  const cleanup = context.exports.effect(); assert.ok(cleanup);
  assert.equal(active, dialog);
  listeners.get("keydown")!({ key: "Escape" });
  assert.equal(context.confirm, null); assert.equal(opener.disabled, false);
  cleanup();
  assert.equal(active, opener); assert.equal(listeners.has("keydown"), false);
  assert.deepEqual(focusOptions.map(options => options.preventScroll), [true, true]);
  context.submission.locked = true;
  context.openerRef.current = null;
  const eventCount = events.length;
  context.exports.open("Locked", request, forbidden, false, forbidden);
  assert.equal(context.openerRef.current, null); assert.equal(events.length, eventCount);
});

test("actual campaign donation failure keeps amount/escrow/input and has no success animation", async () => {
  for (const mode of ["throw", "drop", "tamper", "partial", "read-blocked"] as const) {
    const ui = screen(mode); await ui.donate();
    assert.match(text(ui.root), /Could not verify browser storage/);
    assert.equal(nodes(ui.root).some(node => node.type === "SuccessMotion"), false);
    ui.changeAmount();
    assert.ok(nodes(ui.root).some(node => typeof node.type === "function" && node.type.name === "CampaignDonationAmountStage"));
    assert.equal(ui.amountValue, "5");
    assert.equal(ui.store.memory.get(CAMPAIGN_PREVIEW_KEY), JSON.stringify(PREVIEW_CAMPAIGNS));
    assert.match(text(ui.card), /740/);
    assert.equal(nodes(ui.card).some(node => node.type === "input" && node.props.id === "campaign-donation-amount-101"), false);
  }
});
test("actual campaign donation announces success only after verified storage and reload sees the new amount", async () => {
  const ui = screen("normal"); await ui.donate();
  const success = nodes(ui.root).find(node => node.type === "SuccessMotion");
  assert.equal(success?.props.title, "Local donation preview complete");
  assert.equal(nodes(ui.root).some(node => node.type === "SuccessMotion" && node.props.title === "Testnet transaction confirmed"), false);
  assert.match(text(ui.root), /No wallet was called, no tokens moved, and no on-chain transaction exists/);
  assert.match(text(ui.root), /Local receipt ID/);
  assert.match(text(ui.root), /local-d4-/);
  assert.match(text(ui.root), /No part of this D4 donation goes to the shared disaster relief fund/);
  assert.match(text(ui.root), /Share cause/); assert.match(text(ui.root), /Done/);
  assert.doesNotMatch(text(ui.root), /Testnet donation confirmed|Transaction hash|View verified Stellar receipt|Donor record saved/);
  const saved = JSON.parse(ui.store.getItem(CAMPAIGN_PREVIEW_KEY)!);
  const donated = campaignAmount({ amount: "5", currency: "en" });
  assert.equal(saved[0].total, String(7400000000n + donated)); assert.equal(saved[0].escrow, String(7400000000n + donated));
  assert.equal(saved[0].contribution.amount, String(donated));
  assert.equal(nodes(ui.root).some(node => typeof node.type === "function" && node.type.name === "CampaignDonationAmountStage"), false);
});
