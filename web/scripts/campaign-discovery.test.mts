import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { appRequire } from "./app-require.ts";
import { d4CampaignDisplayTitle } from "../lib/d4-campaign-title.ts";
import { campaignDiscoveryView, d4CampaignStatus, d4CampaignStatusFilterLabel, d4CampaignStatusPresentation, filterD4Campaigns, isInternalD4Campaign } from "../lib/campaign-discovery.ts";
import * as discoveryCopy from "../lib/i18n/revamp-campaign-discovery.ts";
import * as circlesCopy from "../lib/i18n/revamp-circles.ts";
import * as balanceCopy from "../lib/i18n/insufficient-balance.ts";
import * as money from "../lib/campaign-money.ts";
import * as currency from "../lib/ui/currency.ts";
import * as accountCopy from "../lib/i18n/revamp-account.ts";
import * as homeCircles from "../lib/home-circles.ts";
import { publicProofUrl, type Campaign } from "../lib/campaign.ts";
import { formatStroops } from "../lib/format-stroops.ts";
import { formatIllustrativeUsd } from "../lib/money.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import type { Circle, CircleCategory } from "../lib/circles/types.ts";
import { campaignDonorBadge } from "../lib/ui/testnet-donor.ts";
import * as contentCopy from "../lib/i18n/circles-content.ts";
import * as legacyXlmCopy from "../lib/i18n/legacy-xlm-donations.ts";
import { legacyXlmModule } from "./legacy-xlm-fixture.mts";

type Element = { type: unknown; props: Record<string, unknown>; key?: string };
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
const jsx = (type: unknown, props: Record<string, unknown>, key?: string): Element => typeof type === "function" ? type(props) : { type, props, key };
function compile(path: string, isJsx = false) {
  return ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(isJsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
  }).outputText;
}
const fixtures = new Map<string, Record<string, unknown>>();
function fixture(path: string): Record<string, unknown> {
  if (fixtures.has(path)) return fixtures.get(path)!;
  const exports: Record<string, unknown> = {}; fixtures.set(path, exports);
  runInNewContext(compile(path, path.endsWith(".tsx")), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (name === "./types") return fixture("../lib/circles/types.ts");
    if (name === "./organizers") return fixture("../lib/circles/organizers.ts");
    if (name === "@/lib/ui/currency") return currency;
    if (name === "@/lib/i18n/revamp-circles") return circlesCopy;
    if (name === "@/components/ui/CauseCategoryDoodle") return fixture("../components/ui/CauseCategoryDoodle.tsx");
    if (name.endsWith(".module.css")) return { default: {} };
    throw Error(`Unexpected pure fixture dependency: ${name}`);
  } });
  return exports;
}
const seed = fixture("../lib/circles/seed.ts") as { SEED_CIRCLES: Circle[] };
const circleTypes = fixture("../lib/circles/types.ts") as { CATEGORY_LABEL: Record<CircleCategory, string> };
function previewModule(preview: boolean) {
  const exports: Record<string, unknown> = {};
  runInNewContext(compile("../lib/local-preview.ts"), { exports, process: { env: { NEXT_PUBLIC_LOCAL_PREVIEW: preview ? "1" : "0" } } });
  return exports as { PREVIEW_CAMPAIGNS: Campaign[]; PREVIEW_TIME: number; PREVIEW_WALLET: { address: string }; isLocalPreview: boolean } & Record<string, unknown>;
}

function statusFixture(changes: Partial<Campaign> = {}): Campaign {
  const base: Campaign = {
    id: "1", title: "Status fixture", state: "Funding", total: "10000000", escrow: "10000000",
    proofHash: null, proofUrl: "", approvals: [], contribution: { amount: "0", refunded: false },
    config: { creator: "creator", beneficiary: "beneficiary", token: "XLM", creator_cut_bps: 500,
      funding_deadline: "2000", review_deadline: "3000", approvers: ["a", "b", "c"] },
  };
  return { ...base, ...changes, config: { ...base.config, ...changes.config } };
}

test("D4 lifecycle copy describes existing contract states in all four locales and preserves filter keys", () => {
  const now = 1000n;
  const cases = [
    { status: "Funding", campaign: statusFixture(), tone: "open", key: "Open for contributions", detail: "Funding closes" },
    { status: "Awaiting proof", campaign: statusFixture({ config: { ...statusFixture().config, funding_deadline: "1000" } }), tone: "review", key: "Closed to contributions · awaiting proof" },
    { status: "In review", campaign: statusFixture({ state: "PendingProof", proofHash: "a".repeat(64) }), tone: "review", key: "Closed to contributions · proof in review" },
    { status: "Proof approved", campaign: statusFixture({ state: "PendingProof", proofHash: "a".repeat(64), approvals: ["a", "b"] }), tone: "approved", key: "Closed to contributions · proof approved, release pending" },
    { status: "Refund available", campaign: statusFixture({ state: "Refundable", config: { ...statusFixture().config, review_deadline: "1000" } }), tone: "refund", key: "Closed · refund available" },
    { status: "Ready to close", campaign: statusFixture({ total: "0", escrow: "0", config: { ...statusFixture().config, review_deadline: "1000" } }), tone: "ready", key: "Closed to contributions · ready to close" },
    { status: "Released", campaign: statusFixture({ state: "Released", escrow: "0" }), tone: "released", key: "Closed · funds released" },
    { status: "Ended", campaign: statusFixture({ state: "Closed", total: "0", escrow: "0" }), tone: "closed", key: "Closed · no contributions received" },
    { status: "Ended", campaign: statusFixture({ state: "Closed", escrow: "0" }), tone: "closed", key: "Closed · refunds completed" },
  ] as const;
  for (const locale of LOCALES) {
    const copy = discoveryCopy.campaignDiscoveryCopy(locale);
    for (const scenario of cases) {
      assert.equal(d4CampaignStatus(scenario.campaign, now), scenario.status);
      const presentation = d4CampaignStatusPresentation(scenario.campaign, now, locale);
      assert.equal(presentation.tone, scenario.tone);
      assert.equal(presentation.label, copy(scenario.key));
      assert.equal(presentation.accessibleLabel, presentation.detail ? presentation.label + " · " + presentation.detail : presentation.label);
      assert.notEqual(d4CampaignStatusFilterLabel(scenario.status, locale), scenario.status);
      if (scenario.status === "Funding") {
        assert.ok(presentation.detail?.startsWith(copy(scenario.detail)));
        assert.ok(presentation.detail?.endsWith("UTC"));
      }
      if (locale !== "en") assert.notEqual(presentation.label, scenario.status);
    }
    assert.equal(d4CampaignStatusFilterLabel("Released", locale), copy("Closed · funds released"));
    assert.equal(d4CampaignStatusFilterLabel("Ended", locale), copy("Closed"));
  }
});

test("cause discovery uses cause wording while keeping D4 contract copy explicit", () => {
  const expected = {
    en: ["Causes", "Testnet causes", "Recurring causes", "Search causes"],
    tl: ["Mga fundraiser", "Mga fundraiser sa Testnet", "Mga paulit-ulit na fundraiser", "Maghanap ng fundraiser"],
    id: ["Galang dana", "Galang dana Testnet", "Galang dana berulang", "Cari galang dana"],
    vi: ["Các mục đích", "Các mục đích Testnet", "Các mục đích định kỳ", "Tìm mục đích"],
  } as const;
  for (const locale of LOCALES) {
    const c = discoveryCopy.campaignDiscoveryCopy(locale);
    assert.deepEqual([c("Causes"), c("Testnet causes"), c("Recurring causes"), c("Search causes")], expected[locale]);
    assert.ok(c("Cause terms and balances are read from the Stellar Testnet D4 contract. Category labels are Salapi discovery metadata; they are not contract fields.").includes("D4"));
  }
});

test("D4 lifecycle filters keep their existing state values and still isolate open and released campaigns", () => {
  const open = statusFixture();
  const released = statusFixture({ id: "3", state: "Released", escrow: "0" });
  const awaiting = statusFixture({ id: "2", config: { ...statusFixture().config, funding_deadline: "1000" } });
  const campaigns = [open, awaiting, released] as Campaign[];
  assert.deepEqual(filterD4Campaigns(campaigns, "Funding", "", null, 1000n).map(c => c.id), ["1"]);
  assert.deepEqual(filterD4Campaigns(campaigns, "Released", "", null, 1000n).map(c => c.id), ["3"]);
});

test("the examples catalog renders only in local preview while explicit Testnet id and create intents stay authoritative", () => {
  for (const preview of [false, true]) {
    for (const mode of [undefined, "examples", "testnet", "unknown", "", "TESTNET"]) {
      // Owner decision, 2 Dec 2026: outside local preview, every request that
      // is not a D4 id, D4 create or the D4 list goes to the live catalog.
      const expected = mode === "testnet" ? "testnet" : preview ? "examples" : "causes";
      assert.equal(campaignDiscoveryView({ mode }, preview), expected, `${preview}:${mode}`);
      assert.equal(campaignDiscoveryView({ mode, create: "0" }, preview), expected);
      assert.equal(campaignDiscoveryView({ mode, create: "true" }, preview), expected);
      assert.equal(campaignDiscoveryView({ mode, create: "1" }, preview), "testnet");
      for (const id of ["101", "999999", "cats-recovery", "not-a-number", "0", "-1", " "]) {
        assert.equal(campaignDiscoveryView({ mode, id }, preview), "testnet", `${preview}:${mode}:${id}`);
      }
      assert.equal(campaignDiscoveryView({ mode, id: "" }, preview), expected);
    }
  }
});

test("actual server page dispatches without action calls and preserves direct D4 props/remount keys", async () => {
  const code = compile("../app/campaigns/page.tsx", true);
  class Redirect extends Error { path: string; constructor(path: string) { super(`redirect ${path}`); this.path = path; } }
  for (const preview of [false, true]) {
    const exports = {} as { default(props: unknown): Promise<Element> };
    runInNewContext(code, { exports, require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "next/navigation") return { redirect(path: string) { throw new Redirect(path); } };
      if (name === "@/components/screens/CampaignScreen") return { default: "CampaignScreen" };
      if (name === "@/components/screens/RecurringCampaignScreen") return { default: "RecurringCampaignScreen" };
      if (name === "@/components/screens/CampaignCausesScreen") return { default: "CampaignCausesScreen" };
      if (name === "@/components/screens/CirclesDiscoverScreen") return { default: "CirclesDiscoverScreen" };
      if (name === "@/components/CampaignDiscoveryNav") return { default: "CampaignDiscoveryNav" };
      if (name === "@/lib/campaign-discovery") return { campaignDiscoveryView, CAUSES_CATALOG_PATH: "/causes" };
      if (name === "@/lib/local-preview") return previewModule(preview);
      // The rollout switch is unset (`off`), as in CI; scripts/legacy-xlm-donations.test.mts drives `default` [C17].
      if (name === "@/lib/server/e2eHarness") return { harnessRolloutPhase: async () => null };
      if (name === "@/lib/server/usdcRollout") return { usdcRolloutPhase: () => "off" };
      if (name === "@/lib/server/legacyXlmDonations") return legacyXlmModule();
      throw Error(`Forbidden server page dependency: ${name}`);
    } });
    for (const params of [{}, { mode: "examples" }, { mode: "testnet" }, { mode: "unknown" }, { mode: "recurring" },
      { id: "101", mode: "examples" }, { id: "r12", mode: "examples" }, { id: "not-a-number", mode: "examples" },
      { create: "1", mode: "examples" }, { id: "101", create: "1", mode: "examples" }] as Array<Record<string, string>>) {
      const expected = campaignDiscoveryView(params, preview);
      const recurring = params.mode === "recurring" || params.id?.startsWith("r");
      const direct = Boolean(params.id || params.create === "1");
      if (expected === "causes" && !recurring) {
        // Production closes the fictional catalog before rendering any screen.
        await assert.rejects(exports.default({ searchParams: Promise.resolve(params) }),
          (error: unknown) => error instanceof Redirect && error.path === "/causes");
        assert.equal(preview, false);
        continue;
      }
      const tree = await exports.default({ searchParams: Promise.resolve(params) });
      if (recurring) {
        const screen = nodes(tree).find(node => node.type === "RecurringCampaignScreen")!;
        assert.ok(screen);
        assert.equal(screen.props.id, params.id ?? "");
        assert.equal(screen.props.donationsClosed, false);
        assert.equal(nodes(tree).some(node => node.type === "CampaignScreen"), false);
        continue;
      }
      const nav = nodes(tree).find(node => node.type === "CampaignDiscoveryNav");
      assert.equal(nav?.props.view, !direct ? expected : undefined);
      if (nav) assert.equal(nav.props.examples, preview);
      if (expected === "examples") {
        assert.equal(nodes(tree).find(node => node.type === "CirclesDiscoverScreen")?.props.campaignEntry, true);
        assert.equal(nodes(tree).some(node => node.type === "CampaignScreen"), false);
      } else if (direct) {
        const screen = nodes(tree).find(node => node.type === "CampaignScreen")!; assert.ok(screen);
        const id = "id" in params ? params.id : "", create = "create" in params && params.create === "1";
        assert.equal(screen.props.id, id); assert.equal(screen.props.initialCreate, create);
        assert.equal(screen.props.donationsClosed, false);
        assert.equal(screen.key, `${id}:${create ? "create" : "view"}:${params.report === "1" ? "report" : "normal"}`);
        assert.equal(nodes(tree).some(node => node.type === "CirclesDiscoverScreen"), false);
      } else assert.ok(nodes(tree).some(node => node.type === "CampaignCausesScreen"));
    }
  }
});

test("actual mode navigation has explicit links, one current page, and truthful four-locale boundaries", () => {
  for (const locale of LOCALES) for (const [view, examples] of [["examples", true], ["testnet", true], ["testnet", false]] as const) {
    const exports = {} as { default(props: unknown): Element };
    runInNewContext(compile("../components/CampaignDiscoveryNav.tsx", true), { exports, require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "next/link") return { default: "Link" };
      if (name === "./I18nProvider") return { useT: () => ({ locale }) };
      if (name === "./XlmDisplayProvider") return { useCatalogDollarsOnly: () => false };
      if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
      if (name.endsWith(".module.css")) return { default: {} };
      throw Error(`Unexpected navigation dependency: ${name}`);
    } });
    const tree = exports.default({ view, examples }), c = discoveryCopy.campaignDiscoveryCopy(locale);
    const links = nodes(tree).filter(node => node.type === "Link");
    // Outside local preview the first tab opens the live catalog, not the closed examples.
    assert.deepEqual(links.map(node => node.props.href), [examples ? "/campaigns?mode=examples" : "/causes", "/campaigns?mode=testnet", "/campaigns?mode=recurring"]);
    assert.equal(text(links[0]), c(examples ? "Browse examples" : "Current causes"));
    // The live-catalog tab must not read the same as the saved empty-state link or the nav's own label.
    if (!examples) for (const other of ["Browse causes", "Cause discovery", "Testnet causes", "Recurring causes"] as const)
      assert.notEqual(text(links[0]), c(other), `${locale}: tab label duplicates ${other}`);
    assert.ok(!text(tree).includes("Circles") || examples);
    assert.ok(text(tree).includes(c("Recurring causes")));
    assert.match(readFileSync(new URL("../components/CampaignDiscoveryNav.module.css", import.meta.url), "utf8"), /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
    assert.equal(links.filter(node => node.props["aria-current"] === "page").length, 1);
    assert.equal(links.find(node => node.props["aria-current"] === "page")?.props.href, `/campaigns?mode=${view}`);
    assert.ok(text(tree).includes(c(view === "examples" ? "Categories, organizer profiles and updates. Fictional examples, no payments."
      : examples ? "Separate D4 escrow in valueless Testnet XLM. Circles example totals are not contract balances."
        : "Earlier D4 causes in valueless Testnet XLM. Refunds and releases follow each cause's original terms.")));
    assert.equal(nodes(tree).find(node => node.type === "nav")?.props["aria-label"], c("Cause discovery"));
  }
});

function catalog(preview = true, campaignEntry = true) {
  let cursor = 0; const states: unknown[] = [];
  // One isolated history entry per harness. These snapshots contain UI-only
  // category/sort, not browser storage, ledger balances or donor preferences.
  const navigationViews = new Map<string, string>();
  const backCalls: string[] = [];
  const calls = { network: 0, action: 0, storage: 0 };
  const forbidden = (kind: keyof typeof calls) => () => { calls[kind]++; throw Error(`Forbidden ${kind}`); };
  const exports = {} as { default(props: unknown): Element };
  runInNewContext(compile("../components/screens/CirclesDiscoverScreen.tsx", true), {
    exports, fetch: forbidden("network"), sessionStorage: { getItem: forbidden("storage"), setItem: forbidden("storage") },
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "react") return { useState(initial: unknown) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], (value: unknown) => { states[i] = value; }]; } };
      if (name === "next/link") return { default: "Link" };
      if (name === "next/image") return { default: "Image" };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale: "en", t(key: string) { let value: unknown = DICTS.en; for (const part of key.split(".")) value = (value as Record<string, unknown>)[part]; assert.equal(typeof value, "string"); return value; } }) };
      if (name === "@/components/ui/kit") return { Ico: new Proxy({}, { get: () => () => null }), T: {}, PoweredByStellar: "PoweredByStellar" };
      if (name === "@/components/ui/OrganizerVerification") return { default: "OrganizerVerification" };
      if (name === "@/components/ui/ExampleOrganizerAvatar") return { default: "ExampleOrganizerAvatar" };
      if (name === "@/components/CauseCategoryPicker") return fixture("../components/CauseCategoryPicker.tsx");
      if (name === "@/lib/circles/seed") return seed;
      if (name === "@/lib/circles/types") return circleTypes;
      if (name === "@/lib/circles/organizers") return fixture("../lib/circles/organizers.ts");
      if (name === "@/lib/i18n/revamp-circles") return circlesCopy;
      if (name === "@/lib/i18n/circles-content") return contentCopy;
      if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
      if (name === "@/lib/home-circles") return homeCircles;
      if (name === "@/lib/ui/useNavigationViewState") return { useNavigationViewState: (key: string) => navigationViews.get(key) ?? "" };
      if (name === "@/lib/ui/app-navigation") return { writeNavigationViewState(key: string, value: Record<string, unknown>) {
        assert.equal(key, "circles-discovery");
        assert.deepEqual(Object.keys(value).sort(), ["category", "sort"]);
        navigationViews.set(key, JSON.stringify(value));
      } };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: (fallback: string) => () => { backCalls.push(fallback); } };
      if (name === "@/components/CampaignDonationBadge") return { __esModule: true, default: () => null };
      if (name === "@/lib/ui/useOwnedAccountRead") return { useOwnedAccountRead: () => ({ status: "guest", value: null }) };
      if (name === "@/lib/campaign-support") return { validCampaignSupport: () => false };
      if (name === "@/lib/local-preview") return previewModule(preview);
      if (name.endsWith(".module.css")) return { default: {} };
      if (name === "@/app/actions") return new Proxy({}, { get: () => forbidden("action") });
      throw Error(`Unexpected catalog dependency: ${name}`);
    },
  });
  const render = () => { cursor = 0; return exports.default({ campaignEntry }); };
  let tree = render();
  return { calls, backCalls, get tree() { return tree; }, back() {
    const button = nodes(tree).find(node => node.type === "button" && text(node) === "Back")!; assert.ok(button);
    assert.equal(button.props.type, "button"); (button.props.onClick as () => void)();
  }, filter(category: CircleCategory | "all") {
    const label = category === "all" ? "All examples" : circlesCopy.circlesCategory("en", category);
    const button = nodes(tree).find(node => node.type === "button" && (node.props["aria-label"] === label || text(node) === label))!; assert.ok(button);
    (button.props.onClick as () => void)(); tree = render();
  } };
}

test("default local catalog renders all 29 causes with nine filters, original photos/profiles, and no D4 ID conversion", () => {
  const before = JSON.stringify(seed.SEED_CIRCLES), screen = catalog();
  const articles = nodes(screen.tree).filter(node => node.type === "article"); assert.equal(articles.length, 29);
  assert.equal(Object.keys(circleTypes.CATEGORY_LABEL).length, 9);
  for (let i = 0; i < articles.length; i++) {
    const circle = seed.SEED_CIRCLES[i], article = articles[i];
    assert.equal(text(nodes(article).find(node => node.type === "h2")), contentCopy.circleDisplayContent(circle, "en").title);
    assert.equal(nodes(article).find(node => node.type === "Image")?.props.src, circle.coverImage);
    assert.ok(nodes(article).some(node => node.props.href === `/circles/${circle.id}`));
    assert.ok(nodes(article).some(node => node.props.href === `/circles/${circle.id}/organizer`));
    assert.equal(nodes(article).some(node => String(node.props.href ?? "").startsWith("/campaigns?id=")), false);
  }
  for (const category of Object.keys(circleTypes.CATEGORY_LABEL) as CircleCategory[]) {
    screen.filter(category);
    const expected = seed.SEED_CIRCLES.filter(circle => circle.category === category);
    assert.equal(expected.length, ["animals", "care"].includes(category) ? 4 : 3); // monthly causes (2026-11-28)
    assert.deepEqual(nodes(screen.tree).filter(node => node.type === "article").map(node => text(nodes(node).find(child => child.type === "h2"))), Array.from(expected, circle => contentCopy.circleDisplayContent(circle, "en").title));
    assert.equal(nodes(screen.tree).filter(node => node.type === "button" && node.props["aria-pressed"] === true).length, 1);
  }
  screen.filter("all"); assert.equal(nodes(screen.tree).filter(node => node.type === "article").length, 29);
  assert.equal(JSON.stringify(seed.SEED_CIRCLES), before);
  assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
});

test("catalog entry and explicit flag0 examples retain truthful labels and separate D4/draft/support paths", () => {
  for (const preview of [true, false]) {
    const screen = catalog(preview), all = nodes(screen.tree);
    assert.ok(all.some(node => node.type === "button" && node.props.type === "button" && text(node) === "Back"));
    screen.back(); assert.deepEqual(screen.backCalls, ["/"]);
    assert.equal(all.some(node => node.type === "Link" && node.props.href === "/campaigns?mode=testnet"), false, "Campaign entry uses its separate mode navigation, not a duplicate bridge");
    assert.ok(all.some(node => node.type === "Link" && node.props.href === "/circles/create"));
    assert.equal(all.some(node => node.type === "Link" && node.props.href === "/circles/supported"), preview);
    assert.match(text(screen.tree), /Fictional causes, AI photos and example ratings/);
    assert.match(text(screen.tree), /No live donations or on-chain receipts/);
    const standalone = catalog(preview, false);
    standalone.back(); assert.deepEqual(standalone.backCalls, ["/vaults"]);
    assert.ok(nodes(standalone.tree).some(node => node.type === "Link" && node.props.href === "/campaigns?mode=testnet" && text(node).includes("Open donation causes")));
    assert.ok(text(standalone.tree).includes(preview ? "local sample data. No transactions." : "Testnet cause escrow, proof review and two wallet approvals."));
    assert.deepEqual(standalone.calls, { network: 0, action: 0, storage: 0 });
    assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
  }
});

function campaignCard(campaign: Campaign, preview: boolean, locale: Locale = "en", viewer?: string | null) {
  const local = previewModule(preview), media = {} as { vaultCampaignMedia: unknown };
  runInNewContext(compile("../lib/vault-campaign-media.ts"), { exports: media, require(name: string) { assert.equal(name, "./local-preview"); return local; } });
  let cursor = 0; const states: unknown[] = [], donationOpens: { campaign: Campaign; amount: string }[] = [], saveCalls: number[] = [];
  const calls = { network: 0, action: 0, storage: 0 };
  const forbidden = (kind: keyof typeof calls) => () => { calls[kind]++; throw Error(`Forbidden ${kind}`); };
  const exports = {} as { cardForTest(props: unknown): Element };
  runInNewContext(`${compile("../components/screens/CampaignScreen.tsx", true)}\nexports.cardForTest = CampaignCard;`, {
    exports, fetch: forbidden("network"), sessionStorage: { getItem: forbidden("storage"), setItem: forbidden("storage") },
    require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "react") return { useState(initial: unknown) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], (value: unknown) => { states[i] = value; }]; }, useRef: () => ({ current: null }), useEffect() {}, useCallback: (fn: unknown) => fn };
      if (name === "next/link") return { default: "Link" };
      if (name === "next/image") return { default: "Image" };
      if (name === "@phosphor-icons/react") return { BookmarkSimple: "BookmarkSimple", Heart: "Heart", ShareNetwork: "ShareNetwork", UserCircle: "UserCircle" };
      if (name === "@/components/D4CampaignGallery") return { default: "D4CampaignGallery" };
      // Independently tested ledger/subscription/organizer panels are isolated
      // boundaries here. Discovery still forbids all action/network/storage use.
      if (name === "@/components/CampaignDonorActivity") return { default: "CampaignDonorActivity" };
      if (name === "@/components/OrganizerProfileLink") return { default: "OrganizerProfileLink" };
      if (name === "@/components/CampaignUpdateSubscription") return { default: "CampaignUpdateSubscription" };
      if (name === "@/components/PressGuard") return { Guarded: "div" };
      if (name === "@/components/CampaignOrganizerUpdates") return { default: "CampaignOrganizerUpdates" };
      if (name === "@/components/I18nProvider") return { useT: () => ({ locale }) };
      if (name === "@/components/ui/kit") return { Ico: new Proxy({}, { get: () => () => null }), T: {}, Btn: "Btn", Card: "Card", PoweredByStellar: "PoweredByStellar" };
      if (name === "@/lib/campaign-money") return money;
      if (name === "@/lib/campaign-discovery") return { d4CampaignStatusPresentation, CAUSES_CATALOG_PATH: "/causes" };
      if (name === "@/lib/d4-campaign-title") return { d4CampaignDisplayTitle };
      if (name === "@/lib/i18n/legacy-xlm-donations") return legacyXlmCopy;
      if (name === "@/lib/money") return { formatIllustrativeUsd };
      if (name === "@/lib/format-stroops") return { formatStroops };
      if (name === "@/lib/campaign") return { publicProofUrl };
      if (name === "@/lib/campaign-evidence") return {};
      if (name === "@/lib/local-preview") return local;
      if (name === "@/lib/vault-campaign-media") return media;
      if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
      if (name === "@/lib/i18n/revamp-account") return accountCopy;
      if (name === "@/lib/i18n/revamp-circles") return circlesCopy;
      if (name === "@/lib/i18n/circles-content") return contentCopy;
      if (name === "@/lib/circles/seed") return seed;
      if (name === "@/lib/ui/testnet-donor") return { campaignDonorBadge };
      if (name === "@/lib/ui/useCirclesSignupIdentity") return { useCirclesSignupIdentity: () => ({ identity: { status: "guest" }, refresh: () => {}, captureOwnerRevision: () => 0, isCurrentOwner: () => true }) };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => forbidden("action") };
      if (name === "@/lib/ui/useLegacyXlmDollars") return { useLegacyXlmDollars: () => ({ dollarsOnly: false, now: (stroops: string | bigint) => String(stroops) }) };
      if (["@/components/AvailableWalletBalance", "@/components/CampaignDonationBadge"].includes(name)) return { __esModule: true, default: () => null };
      if (name === "@/app/campaign-actions") return new Proxy({}, { get: () => forbidden("action") });
      if (name === "@/app/campaign-donor-actions") return { campaignDonorRecord: forbidden("action") };
      if (name === "@/app/campaign-saved-actions") return { readAccountSavedCampaigns: forbidden("action"), setAccountSavedCampaign: forbidden("action") };
      if (name === "@/lib/ui/useUnresolvedSubmission") return { useUnresolvedSubmission: forbidden("action") };
      if (name === "@/lib/campaign-preview-storage") return { saveCampaignPreview: forbidden("storage") };
      if (name === "@/components/ui/SubmissionStatusPanel" || name === "@/components/ui/SuccessMotion") return { default: "Stub" };
      if (name === "@/components/screens/CampaignReviews" || name === "@/components/screens/CampaignReportSheet") return { default: name.split("/").at(-1) };
      if (name.endsWith(".module.css")) return { default: {} };
      if (name === "@/lib/i18n/insufficient-balance") return balanceCopy;
      throw Error(`Unexpected actual campaign dependency: ${name}`);
    },
  });
  const render = () => { cursor = 0; return exports.cardForTest({ c: campaign, now: BigInt(local.PREVIEW_TIME), viewer: viewer === undefined ? local.PREVIEW_WALLET.address : viewer, busy: false, detail: true,
    run() {}, saved: false, saveBusy: false, saveMessage: "", onSave() { saveCalls.push(Date.now()); }, onOpenDonation(c: Campaign, amount: string) { donationOpens.push({ campaign: c, amount }); }, onPreviewUpdate: forbidden("storage") }); };
  let tree = render();
  return { calls, donationOpens, saveCalls, get tree() { return tree; }, selectTab(tab: string) {
    const button = nodes(tree).find(node => node.type === "button" && node.props.role === "tab" && text(node) === tab); assert.ok(button);
    (button.props.onClick as () => void)(); tree = render();
  }, save() {
    const button = nodes(tree).find(node => node.type === "button" && node.props["aria-label"] === "Save this cause"); assert.ok(button);
    (button.props.onClick as () => void)(); tree = render();
  }, openDonation() {
    const button = nodes(tree).find(node => node.type === "button" && node.props.id === `campaign-donate-${campaign.id}`); assert.ok(button);
    (button.props.onClick as () => void)(); tree = render();
  } };
}

test("D4 detail opens the separate donation amount stage without changing campaign data", () => {
  const campaign = previewModule(true).PREVIEW_CAMPAIGNS[0];
  for (const preview of [false, true]) {
    const screen = campaignCard(campaign, preview);
    assert.equal(nodes(screen.tree).some(node => node.type === "input" && node.props.inputMode === "decimal"), false);
    screen.openDonation();
    assert.deepEqual(screen.donationOpens, [{ campaign, amount: "" }]);
    assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
  }
});

test("D4 detail has working in-place Story, Activity, and Proof tabs plus selected-cause Save action", () => {
  const campaign = previewModule(true).PREVIEW_CAMPAIGNS[0], screen = campaignCard(campaign, false);
  const detailNodes = nodes(screen.tree);
  const fundingSummaryIndex = detailNodes.findIndex(node => node.props["data-testid"] === "campaign-detail-funding-summary");
  const actionsIndex = detailNodes.findIndex(node => node.props["aria-label"] === "Cause actions");
  const tabsIndex = detailNodes.findIndex(node => node.props.role === "tablist");
  const fundingSummary = detailNodes[fundingSummaryIndex];
  assert.ok(fundingSummaryIndex >= 0 && fundingSummaryIndex < actionsIndex && actionsIndex < tabsIndex, "funding summary stays between organizer and tabs");
  assert.match(text(fundingSummary), /Total donated/);
  assert.match(text(fundingSummary), /Funding goal/);
  assert.match(text(fundingSummary), /Not recorded/);
  const tabs = nodes(screen.tree).filter(node => node.props.role === "tab");
  assert.deepEqual(tabs.map(tab => text(tab)), ["Story", "Activity", "Proof"]);
  assert.match(text(screen.tree), /No story has been shared for this cause/);
  screen.selectTab("Activity");
  assert.ok(nodes(screen.tree).some(node => node.props.role === "tabpanel" && nodes(node).some(child => child.type === "CampaignReviews")));
  screen.selectTab("Proof");
  assert.match(text(screen.tree), /Public proof and fixed terms/);
  assert.match(text(screen.tree), /Locked terms and recipients/);
  const escrow = nodes(screen.tree).find(node => node.props["data-testid"] === "campaign-detail-escrow");
  assert.ok(escrow && !escrow.props.hidden, "remaining escrow stays available in Proof");
  assert.match(text(escrow), /Remaining escrow/);
  screen.save(); assert.equal(screen.saveCalls.length, 1);
  assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
});

test("guest D4 detail sends sign-in back to the same campaign", () => {
  const campaign = previewModule(true).PREVIEW_CAMPAIGNS[0];
  const screen = campaignCard(campaign, false, "en", null);
  assert.ok(nodes(screen.tree).some(node => node.type === "Link"
    && node.props.href === `/signin?next=${encodeURIComponent(`/campaigns?id=${campaign.id}`)}`));
});

test("actual D4 media is restricted to canonical preview identity and never applied to flag0/rebound IDs", () => {
  const fixtures = previewModule(true).PREVIEW_CAMPAIGNS;
  for (const campaign of fixtures) for (const preview of [true, false]) {
    const screen = campaignCard(campaign, preview);
    assert.equal(nodes(screen.tree).filter(node => node.type === "Image").length, 0, "D4 detail never invents organizer/profile photos");
    assert.equal(nodes(screen.tree).some(node => String(node.props.href ?? "").startsWith("/circles/")), false);
    if (preview) assert.equal((nodes(screen.tree).find(node => node.type === "D4CampaignGallery")?.props.examplePhotos as unknown[]).length, 3);
    assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
  }
  const original = fixtures[0];
  for (const campaign of [{ ...original, id: "unknown" }, { ...original, title: "A new user draft" }, { ...original, config: { ...original.config, creator: fixtures[1].config.creator } }]) {
    const screen = campaignCard(campaign, true);
    assert.equal(nodes(screen.tree).filter(node => node.type === "Image").length, 0);
    assert.equal(nodes(screen.tree).some(node => String(node.props.href ?? "").startsWith("/circles/")), false);
    assert.match(text(screen.tree), new RegExp(`Cause #${campaign.id}`));
  }
});

test("D4 photo presentation preserves exact escrow/splits/recipients/proof controls in both modes", () => {
  const fixtures = previewModule(true).PREVIEW_CAMPAIGNS, before = JSON.stringify(fixtures);
  for (const campaign of fixtures) for (const preview of [true, false]) {
    const screen = campaignCard(campaign, preview), split = money.campaignSplit(BigInt(campaign.total), BigInt(campaign.config.creator_cut_bps));
    screen.selectTab("Proof");
    assert.ok(text(screen.tree).includes(`${formatStroops(campaign.total)} Testnet XLM`));
    assert.ok(text(screen.tree).includes(`${formatStroops(campaign.escrow)} Testnet XLM`));
    assert.ok(text(screen.tree).includes(`On release: ≈ ${formatIllustrativeUsd(split.beneficiary)} to beneficiary (${formatStroops(split.beneficiary)} XLM), ≈ ${formatIllustrativeUsd(split.creator)} to creator (${formatStroops(split.creator)} XLM, ${campaign.config.creator_cut_bps / 100}%).`));
    assert.equal(split.beneficiary + split.creator, BigInt(campaign.total));
    for (const address of [campaign.config.creator, campaign.config.beneficiary, ...campaign.config.approvers]) assert.ok(text(screen.tree).includes(address));
    if (campaign.state === "Funding") {
      screen.openDonation();
      assert.equal(screen.donationOpens[0]?.campaign.id, campaign.id);
    } else {
      assert.equal(nodes(screen.tree).some(node => node.type === "Btn" && text(node) === "Approve proof"), true);
      assert.equal(nodes(screen.tree).some(node => node.type === "Btn" && text(node) === "Release funds"), false);
      assert.ok(text(screen.tree).includes(campaign.proofHash!));
    }
    assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
  }
  assert.equal(JSON.stringify(fixtures), before);
});

test("D4 details keep illustrative organizer profiles out while example galleries stay labelled", () => {
  const campaign = previewModule(true).PREVIEW_CAMPAIGNS[0];
  const screen = campaignCard(campaign, true);
  const gallery = nodes(screen.tree).find(node => node.type === "D4CampaignGallery");
  assert.ok(gallery);
  assert.equal((gallery.props.examplePhotos as unknown[]).length, 3);
  assert.doesNotMatch(text(screen.tree), /Fictional organizer example|Maria S\.|Illustrative profile photo/);
  assert.ok(text(screen.tree).includes(formatStroops(campaign.escrow)));
});

test("D4 details bind organizer galleries to campaign identity without rebinding fictional media to live campaigns", () => {
  for (const campaign of previewModule(true).PREVIEW_CAMPAIGNS) {
    for (const preview of [true, false]) {
      const screen = campaignCard(campaign, preview);
      const gallery = nodes(screen.tree).find(node => node.type === "D4CampaignGallery");
      assert.ok(gallery);
      assert.equal(gallery.props.campaignId, campaign.id);
      assert.equal(gallery.props.creatorWallet, campaign.config.creator);
      assert.equal(gallery.props.localPreview, preview);
      const photos = gallery.props.examplePhotos as { src: string }[] | undefined;
      if (preview) {
        assert.equal(photos?.length, 3);
        assert.equal(new Set(photos!.map(photo => photo.src)).size, 3);
      } else assert.equal(photos, undefined);
      assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
    }
  }
});

test("only a positive unrefunded contract-read contribution for the current viewer renders Testnet donor, never an example or zero balance", () => {
  const base = previewModule(true).PREVIEW_CAMPAIGNS[0];
  for (const preview of [true, false]) for (const amount of ["0", "1", "50000000"]) for (const refunded of [true, false]) for (const viewer of [null, base.config.creator]) {
    const campaign = { ...base, contribution: { amount, refunded } };
    const screen = campaignCard(campaign, preview, "en", viewer);
    screen.selectTab("Proof");
    const badge = nodes(screen.tree).find(node => node.props["data-testid"] === "campaign-donor-badge");
    const eligible = viewer !== null && BigInt(amount) > 0n && !refunded;
    assert.equal(Boolean(badge), eligible);
    if (eligible) {
      assert.equal(badge?.props["data-evidence"], preview ? "example" : "testnet");
      assert.equal(text(badge), preview ? "Example donor" : "Testnet donor");
      assert.ok(text(screen.tree).includes(preview ? "Browser-only example" : "Confirmed by this wallet's D4 contract record"));
    }
    assert.deepEqual(screen.calls, { network: 0, action: 0, storage: 0 });
  }
  for (const amount of ["-1", "1.2", "bad", "", "NaN"]) assert.equal(campaignDonorBadge({ contribution: { amount, refunded: false } }, base.config.creator, false), null);
});

test("confirmed donor labels are four-locale and a pending action does not substitute for a refreshed contribution read", () => {
  const base = previewModule(true).PREVIEW_CAMPAIGNS[0];
  for (const locale of LOCALES) {
    const c = circlesCopy.circlesCopy(locale);
    for (const preview of [true, false]) {
      const screen = campaignCard({ ...base, contribution: { amount: "1", refunded: false } }, preview, locale);
      screen.selectTab("Proof");
      const badge = nodes(screen.tree).find(node => node.props["data-testid"] === "campaign-donor-badge");
      assert.equal(text(badge), c(preview ? "Example donor" : "Testnet donor"));
    }
  }
  const awaitingRead = campaignCard({ ...base, contribution: { amount: "0", refunded: false } }, false);
  awaitingRead.selectTab("Proof");
  awaitingRead.openDonation();
  assert.equal(awaitingRead.donationOpens.length, 1);
  assert.equal(nodes(awaitingRead.tree).some(node => node.props["data-testid"] === "campaign-donor-badge"), false);
  const source = readFileSync(new URL("../app/campaign-actions.ts", import.meta.url), "utf8");
  assert.match(source, /readContract\(contractId, "contribution", \[sc\.u64\(c\.id\), sc\.addr\(viewer\)\]\)/);
});

test("once the phase is `default` the earlier D4 list's note names no XLM, in every language (owner decision, 7 Dec 2026)", () => {
  for (const locale of LOCALES) for (const dollarsOnly of [false, true]) {
    const exports = {} as { default(props: unknown): Element };
    runInNewContext(compile("../components/CampaignDiscoveryNav.tsx", true), { exports, require(name: string) {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
      if (name === "next/link") return { default: "Link" };
      if (name === "./I18nProvider") return { useT: () => ({ locale }) };
      if (name === "./XlmDisplayProvider") return { useCatalogDollarsOnly: () => dollarsOnly };
      if (name === "@/lib/i18n/revamp-campaign-discovery") return discoveryCopy;
      if (name.endsWith(".module.css")) return { default: {} };
      throw Error(`Unexpected navigation dependency: ${name}`);
    } });
    const shown = text(exports.default({ view: "testnet", examples: false }));
    // `off` and a preview reads exactly as before; `default` drops the asset name.
    assert.equal(shown.includes("XLM"), !dollarsOnly, `${locale} ${dollarsOnly}`);
  }
});

test("legacy cause chips key their colour on the English category, so a translated label keeps it", () => {
  const source = readFileSync(new URL("../components/screens/CampaignCausesScreen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/screens/CampaignCausesScreen.module.css", import.meta.url), "utf8");
  assert.match(source, /const categoryId = circle \? circlesCategory\("en", circle\.category\)/);
  const slug = (label: string) => label.toLowerCase().replace(/[^a-z]+/g, "-");
  const categories: CircleCategory[] = ["disaster", "medical", "education", "community", "family", "creator", "animals", "care", "volunteer"];
  for (const category of categories) {
    assert.ok(css.includes(`.categoryChip[data-category="${slug(circlesCopy.circlesCategory("en", category))}"]`), category);
    // The bug this guards: the Indonesian label slugged to a key no rule matches.
    assert.ok(!css.includes(`[data-category="${slug(circlesCopy.circlesCategory("id", category))}"]`), `id ${category}`);
  }
});

test("internal D4 test causes are pinned by id and immutable config, hidden from public lists, and never titled QA", () => {
  const internal = statusFixture({ id: "35", title: "QA Salapi Revamp 2026-11-26T09:52:56", state: "Released",
    config: { ...statusFixture().config, creator: "GBIA3XYGWIA56GR5EXYW4HFIAJOTVKSWUUOKAGLW6RBPM4WKTXRFK6LT", funding_deadline: "1795687260" } });
  assert.equal(isInternalD4Campaign(internal), true);
  // Never a title pattern: the same id with another creator or deadline, or a QA-looking title elsewhere, stays listed.
  assert.equal(isInternalD4Campaign({ ...internal, config: { ...internal.config, creator: "creator" } }), false);
  assert.equal(isInternalD4Campaign({ ...internal, config: { ...internal.config, funding_deadline: "1795687261" } }), false);
  assert.equal(isInternalD4Campaign(statusFixture({ id: "34", title: "QA Salapi Revamp" })), false);
  for (const locale of LOCALES) {
    const title = d4CampaignDisplayTitle(internal, undefined, locale);
    assert.doesNotMatch(title, /\bQA\b/, locale);
    assert.equal(title, `${discoveryCopy.campaignDiscoveryCopy(locale)("Testnet cause")} #35`);
  }
  assert.equal(d4CampaignDisplayTitle(statusFixture({ title: "PAWSPH" }), undefined, "en"), "PAWSPH");
  assert.equal(d4CampaignDisplayTitle(statusFixture({ title: "QA Circles: nek-ijah-monthly" }), "nek-ijah-monthly", "id"),
    contentCopy.circleDisplayTitle("nek-ijah-monthly", "id"));
  // A catalog cause whose link is not known, or could not be read, never shows its on-chain label either.
  for (const locale of LOCALES) assert.equal(d4CampaignDisplayTitle(statusFixture({ id: "36", title: "QA Circles: nek-ijah-monthly" }), undefined, locale),
    `${discoveryCopy.campaignDiscoveryCopy(locale)("Testnet cause")} #36`, locale);
  // Both public D4 lists (the Testnet causes list and an organizer's profile) leave internal causes out.
  for (const path of ["../components/screens/CampaignCausesScreen.tsx", "../lib/server/d4CreatorCampaigns.ts"])
    assert.match(readFileSync(new URL(path, import.meta.url), "utf8"), /!isInternalD4Campaign\(campaign\)/, path);
});

test("under a category, causes whose category could not be read never read as \"No causes match\"", async () => {
  const cells: unknown[] = [], effects: (() => unknown)[] = [];
  let at = 0, linksUnread = true;
  const cell = (first: () => unknown) => { const index = at++; if (!(index in cells)) cells[index] = first(); return index; };
  const element = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const { default: Screen } = appRequire({ stubs: {
    "react/jsx-runtime": { jsx: element, jsxs: element },
    react: {
      useState: (first: unknown) => { const index = cell(() => typeof first === "function" ? first() : first); return [cells[index], (next: unknown) => { cells[index] = typeof next === "function" ? next(cells[index]) : next; }]; },
      useRef: (first: unknown) => cells[cell(() => ({ current: first }))], useEffect: (run: () => unknown) => { cell(() => effects.push(run)); },
      useContext: () => ({ locale: "en", currency: "en", t: (key: string) => key }),
    },
    "next/navigation": { useSearchParams: () => new URLSearchParams("c=medical"), usePathname: () => "/campaigns", useRouter: () => ({ replace() {} }) },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} }, "@/lib/ui/useNavigationViewState": { useNavigationViewState: () => "" },
    "@/lib/ui/app-navigation": { getNavigationViewStateSnapshot: () => "", writeNavigationViewState() {} },
    "@/components/I18nProvider": { useT: () => ({ locale: "en", currency: "en", t: (key: string) => key }) },
    "@/lib/ui/useCirclesSignupIdentity": { useCirclesSignupIdentity: () => ({ identity: { status: "loading" }, captureOwnerRevision: () => 0, isCurrentOwner: () => true }) },
    "@/app/campaign-actions": { campaignState: async () => ({ ok: true, contractId: "C", viewer: null, now: "1790000000", campaigns: [statusFixture({ id: "36" })], ...(linksUnread ? { linksUnread: true } : {}) }) },
  }, globals: { setTimeout: (run: () => void) => { run(); return 0; }, clearTimeout() {} } })<{ default(props: object): unknown }>("@/components/screens/CampaignCausesScreen");
  type Node = { type: unknown; props: Record<string, unknown> };
  const draw = () => { at = 0; let tree = Screen({ donationsClosed: false }) as Node; while (typeof tree.type === "function") tree = (tree.type as (props: object) => Node)(tree.props); return tree; };
  const settle = async () => { draw(); for (const run of effects.splice(0)) run(); await new Promise(resolve => setImmediate(resolve)); return draw(); };
  const shown = (tree: unknown) => JSON.stringify(tree, (_, value) => typeof value === "bigint" ? String(value) : value);
  const unread = shown(await settle());
  assert.match(unread, /Causes could not load/); assert.match(unread, /Try again/); assert.doesNotMatch(unread, /No causes match/);
  cells.length = 0; linksUnread = false;
  assert.match(shown(await settle()), /No causes match/, "a list whose links were read says so");
});
