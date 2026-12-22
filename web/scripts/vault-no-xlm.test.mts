import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as formatStroops from "../lib/format-stroops.ts";
import * as formatStroopsDisplay from "../lib/format-stroops-display.ts";
import * as vaultActivityAmounts from "../lib/vault-activity-amounts.ts";
import * as marketPrices from "../lib/market-prices.ts";
import * as splitStroops from "../lib/split-stroops.ts";
import * as disasterVaultI18n from "../lib/i18n/disaster-vault.ts";
import * as causeSeedContent from "../lib/i18n/cause-seed-content.ts";
import * as organizerProfileI18n from "../lib/i18n/organizer-profile.ts";
import * as vaultFlow from "../lib/vault-flow.ts";
import * as vaultKey from "../lib/vault-key.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as vaultUsdc from "../lib/vault-usdc.ts";
import * as confirmedContributions from "../lib/vault-confirmed-contributions.ts";
import * as xlmDollars from "../lib/xlm-dollars.ts";
import * as money from "../lib/money.ts";

// Owner decision (Farrel, 7 Dec 2026): once a viewer's money is USDC (a preview owner, or everyone in `default`), the
// XLM Disaster Vault (CB76, `/vault/legacy-v4`), its guardian controls, partner pages, receipts and the original D3
// archive show no XLM amount: today's "≈ $" for current figures, dollars at their time for past rows, "Value
// unavailable" without a price. For a viewer still on XLM (`off`, a non-owner in `preview`) they read exactly as before.
// Real React SSR; every server action, hook with a network read and portal is isolated.

/** VM-made objects have another realm's prototypes: compare their data. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(read(path),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;

type Prices = marketPrices.MarketPriceResult;
const unavailable: Prices = { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" };
const freshQuote = (): Prices => {
  const updatedAt = Math.floor(Date.now() / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { updatedAt, prices: { usd: 0.5, php: 28, idr: 8000, vnd: 13000 } }, usdc: { updatedAt, prices: { usd: 1, php: 58, idr: 16000, vnd: 26000 } } } } as Prices;
};

type Options = { dollarsOnly: boolean; prices?: Prices; values?: Record<string, string | null>; seeds?: Record<number, unknown>; locale?: "en" | "id";
  asked?: { movements: { key: string; stroops: string; at: unknown }[]; enabled: boolean }[] };
const icons = new Proxy({}, { get: (_, icon) => () => React.createElement("svg", { "data-icon": String(icon) }) });
const css = { default: new Proxy({}, { get: (_, key) => key }) };

/** Shared modules every vault screen reads; `extra` answers the rest. */
function modules(options: Options, extra: Record<string, unknown>) {
  // useState answers the seeded cells (data a server action would have loaded) by call order, else its initial value.
  let cursor = 0;
  const seededReact = { ...React, useState: (initial: unknown) => {
    const index = cursor++;
    const value = options.seeds && index in options.seeds ? options.seeds[index] : typeof initial === "function" ? (initial as () => unknown)() : initial;
    return [value, () => {}];
  } };
  const map: Record<string, unknown> = {
    react: seededReact, "react/jsx-runtime": jsxRuntime, "react-dom": { createPortal: () => null },
    "@remixicon/react": icons,
    "next/link": { default: (props: { href: string; children: React.ReactNode }) => React.createElement("a", { href: props.href }, props.children) },
    "next/navigation": { usePathname: () => "/vault/legacy-v4", useRouter: () => ({ push() {}, replace() {} }), useSearchParams: () => new URLSearchParams() },
    "@/components/I18nProvider": { useT: () => ({ locale: options.locale ?? "en", currency: "en" }) },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: options.prices ?? unavailable }) },
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => options.dollarsOnly },
    // The phone Vault: Contribute opens its route (the web popup is components/web/WebContribute).
    "@/components/web/WebContribute": { ContributeButton: ({ className, label, onContribute }: { className: string; label: string; onContribute?: () => void }) =>
      React.createElement("button", { type: "button", className, disabled: !onContribute }, label) },
    "@/lib/ui/useXlmValuesAtTime": { useXlmValuesAtTime: (movements: { key: string; stroops: string; at: unknown }[], enabled: boolean) => {
      options.asked?.push({ movements, enabled });
      return { figure: (key: string) => options.values && key in options.values ? options.values[key] : null };
    } },
    "@/lib/xlm-dollars": xlmDollars,
    "@/lib/format-stroops": formatStroops, "@/lib/format-stroops-display": formatStroopsDisplay,
    "@/lib/vault-activity-amounts": vaultActivityAmounts, "@/lib/market-prices": marketPrices, "@/lib/split-stroops": splitStroops,
    "@/lib/i18n/disaster-vault": disasterVaultI18n, "@/lib/i18n/cause-seed-content": causeSeedContent, "@/lib/i18n/organizer-profile": organizerProfileI18n, "@/lib/vault-flow": vaultFlow,
    "@/lib/vault-key": vaultKey, "@/lib/usdc-money": usdcMoney, "@/lib/vault-usdc": vaultUsdc, "@/lib/money": money,
    "@/lib/vault-confirmed-contributions": confirmedContributions,
    "@/lib/ui/useUnresolvedSubmission": { useUnresolvedSubmission: () => ({ locked: false, run: async (task: () => unknown) => task() }) },
    "@/components/ui/SubmissionStatusPanel": { default: () => null },
    "@/lib/ui/wallet-activity-read": { findOwnVaultContribution: async () => { throw Error("Activity is read only when Check Activity is pressed"); } },
    "@/components/ui/LoadingSkeleton": { SkeletonRows: () => null },
    "@/components/AccountAvatar": { default: () => null },
    "@/components/ui/MediaImg": { default: () => null },
    // The vault's piggy bank draws nothing to test here; the balance panel is its words (its waves are WebGL), and
    // the balance's figure is its plain text.
    "@/components/vault/VaultPiggyScene": { default: () => null },
    // The pool card waiting for its read, and the vault's rules under it: words this test does not read.
    "@/components/vault/VaultPoolPending": { default: () => null, VaultFacts: () => null },
    "@/components/vault/VaultBalance": { default: ({ figure, chip, sentence }: { figure: React.ReactNode; chip: string; sentence: string }) =>
      React.createElement("div", null, React.createElement("span", null, figure), React.createElement("span", null, chip), React.createElement("span", null, sentence)) },
    "@/components/ui/MoneyFlow": { default: ({ value }: { value: string }) => value },
    ...extra,
  };
  return { reset: () => { cursor = 0; }, require(name: string) {
    if (name.endsWith(".module.css")) return css;
    if (!(name in map)) throw new Error(`Unexpected dependency ${name}`);
    return map[name];
  } };
}

function component<P>(path: string, options: Options, extra: Record<string, unknown>, pick = "default") {
  const exports = {} as Record<string, React.FunctionComponent<Record<string, unknown>>>;
  const deps = modules(options, extra);
  runInNewContext(compile(path), { exports, URL, URLSearchParams, Intl, Date, BigInt, Math, Number, String, Object, Array, Map, Set, JSON, Error, document: { hidden: true },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, require: deps.require });
  return (props: P) => { deps.reset(); return renderToStaticMarkup(React.createElement(exports[pick], props as Record<string, unknown>)); };
}

const signers = ["GBYKBA4V3TN3L6LOAM5KWXHAWUGZD6C2NVOJC7NKGSZDOGJT46FUMOTT", "GAQFNAT4GDSYMSO56C45QPHUTB6SSLIA7YZVI2ARKBKGOJM5BI4F7FR3",
  "GCI3WTODXAKGEQV56IO4VBPWHCFWSSDTAM6QKLJYJ7LN36ZRLNY73TDK"];
const [first, second] = [signers[1], signers[2]];
const pool = { ok: true, vaultKey: "legacy-v4", asset: "XLM", contractId: "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK", legacyContractId: null,
  config: { signers, cap_bps: 2000, timelock_ledgers: 20 },
  status: { balance: "80307692", cap: "16061538", allowance: "16061538", spent_24h: "0", paused: false, epoch: "0", ledger: 100, next_id: "2" } };
const feed = { ok: true, complete: true, windowDays: 7, counts: { contributions: 1, payouts: 1 }, events: [
  { id: "fee-42", ledger: 90, hash: "abcdef0123456789", link: "https://stellar.expert/explorer/testnet/tx/abc", action: "Cause donation fee", kind: "contribution",
    counterparty: null, amount: "100000", time: "2026-12-04T00:00:00Z", causeId: "42", stageIndex: 1 },
  { id: "pay-1", ledger: 95, hash: "0123456789abcdef", link: "https://stellar.expert/explorer/testnet/tx/def", action: "Pair payout", kind: "payout",
    counterparty: null, amount: "16061538", time: "2026-12-05T00:00:00Z", recipients: [{ wallet: first, amount: "8030769" }, { wallet: second, amount: "8030769" }] },
] };
const proposals = { ok: true, viewer: signers[0], proposals: [{ id: "1", kind: "Release", amount: "16061538", releaseId: "flood-1", first, second,
  firstAmount: "8030769", secondAmount: "8030769", approvals: [signers[1]], readyLedger: null, executed: false, epoch: "0" }] };

function controls(options: Options) {
  return component<Record<string, unknown>>("../components/DisasterControls.tsx", options, {
    "@/app/disaster-v4-actions": { disasterV4Approve() {}, disasterV4Events() {}, disasterV4Execute() {}, disasterV4Proposals() {}, disasterV4Control() {} },
    "@/components/ui/kit": { Btn: (props: { children: React.ReactNode }) => React.createElement("button", null, props.children), Ico: new Proxy({}, { get: () => () => null }), T: { action: "blue" } },
    "@/components/VaultParts": { VaultSheet: (props: { open: boolean; children: React.ReactNode }) => props.open ? React.createElement("div", { "data-sheet": "" }, props.children) : null,
      vaultPartStyles: css.default },
    // The pool figure rolls through MoneyFlow (@number-flow/react); here it is its plain text.
    "@/components/ui/MoneyFlow": { default: ({ value }: { value: string }) => value },
  });
}
// DisasterControls' useState cells: 0 list, 1 feed, 2 before, 3 review, 4 busy, 5 error, 6 receipt.
// Row H (12 Dec 2026): the pool card (Vault tab), the test payouts (Progress) and the contributions (Activity) are three
// views of one feed; together they are what the single Activity tab drew before.
const activity = (options: Options) => (["balance", "progress", "activity"] as const).map(tab => controls({ ...options, seeds: { 1: feed } })(
  { pool, vaultKey: "legacy-v4", onRefresh: async () => {}, tab, plainCauseLabel: true })).join("");
const guardianTab = (options: Options) => controls({ ...options, seeds: { 0: proposals } })({ pool, vaultKey: "legacy-v4", onRefresh: async () => {}, tab: "vault" });

test("the XLM vault's Activity tab for a USDC viewer: dollars at their time, today's estimate for the pool, no XLM", () => {
  const asked: NonNullable<Options["asked"]> = [];
  const html = activity({ dollarsOnly: true, prices: freshQuote(), asked, values: { "fee-42": "≈ $0.05", "pay-1": "≈ $4.00", "pay-1:0": "≈ $2.00", "pay-1:1": null } });
  assert.doesNotMatch(html, /XLM/);
  assert.match(html, /≈ \$4\.02/, "the pool today: 8.0307692 XLM × $0.50");
  assert.match(html, /Earlier Testnet vault/);
  assert.match(html, /≈ \+\$0\.05/, "a contribution: its dollars at its time, signed");
  // Board H3: Money sent says it went out, so the row's dollars at its time carry no sign; never a test wallet's page.
  assert.match(html, /Test payout · 5 Dec<\/strong><b>≈ \$4\.00<\/b>/, "a payout: its dollars at its time");
  assert.match(html, /To 2 test wallets, not aid groups\. <a href="https:\/\/stellar\.expert\/explorer\/testnet\/tx\/def" target="_blank" rel="noopener noreferrer">See it on Stellar<\/a>/);
  assert.doesNotMatch(html, /\/ngo\/G|Test wallet/);
  assert.doesNotMatch(html, /≈ \$0\.05<\/small>/, "never today's estimate under a past row");
  // Only the movements are valued, each at its own time, and only for this viewer.
  assert.deepEqual(plain(asked.at(-1)), { enabled: true, movements: [
    { key: "fee-42", stroops: "100000", at: "2026-12-04T00:00:00Z" },
    { key: "pay-1", stroops: "16061538", at: "2026-12-05T00:00:00Z" },
  ] });
  // No quote: the pool says so, and still no XLM.
  const noQuote = activity({ dollarsOnly: true, values: {} });
  assert.doesNotMatch(noQuote, /XLM/);
  assert.match(noQuote, /Market estimate unavailable/);
});

test("the XLM vault's Activity tab for a viewer on XLM reads exactly as before, and nothing is valued", () => {
  const asked: NonNullable<Options["asked"]> = [];
  const html = activity({ dollarsOnly: false, prices: freshQuote(), asked });
  assert.match(html, /8\.03 XLM/);
  assert.match(html, /\+0\.01 XLM/);
  assert.match(html, /<b title="1\.6061538 XLM">1\.61 XLM<\/b>/);
  assert.match(html, /To 2 test wallets, not aid groups\./);
  assert.match(html, /title="0\.01 XLM"/);
  assert.doesNotMatch(html, /Value unavailable|Earlier Testnet vault/);
  assert.deepEqual(plain(asked.at(-1)), { enabled: false, movements: [] });
});

test("guardian controls for a USDC viewer: the release is 20% of the pool with today's estimate, never an XLM amount", () => {
  const html = guardianTab({ dollarsOnly: true, prices: freshQuote() });
  assert.doesNotMatch(html, /XLM/);
  assert.match(html, /20% of the pool when proposed · ≈ \$0\.80 · flood-1/);
  assert.match(html, /≈ \$0\.40 → /);
  assert.match(html, /<dd>≈ \$4\.02<\/dd>/, "vault balance");
  assert.match(html, /<dd>\$0\.00<\/dd>/, "nothing paid in 24h is exact zero");
  // Without a quote it says so rather than falling back to XLM.
  const noQuote = guardianTab({ dollarsOnly: true });
  assert.doesNotMatch(noQuote, /XLM/);
  assert.match(noQuote, /Value unavailable/);
  // A viewer on XLM: the exact figures as before.
  const before = guardianTab({ dollarsOnly: false, prices: freshQuote() });
  assert.match(before, /1\.6061538 Testnet XLM · flood-1/);
  assert.match(before, /0\.8030769 XLM → /);
  assert.match(before, /<dd>8\.0307692 XLM<\/dd>/);
  assert.doesNotMatch(before, /20% of the pool when proposed/);
  // The approve review a guardian confirms names the percentage and the estimate.
  const controlsSource = read("../components/DisasterControls.tsx");
  assert.match(controlsSource, /proposal\.kind === "Release" && dollarsOnly\n\s+\? t\("Proposal #\{id\}: release 20% of the pool as it stood when proposed \(\{amount\}\)/);
});

test("the partner (NGO) page for a USDC viewer: XLM payouts at their time, the total as today's estimate", () => {
  const payouts = [{ id: "v4:1", amount: "8030769", link: "https://stellar.expert/explorer/testnet/tx/def", time: "2026-12-05T00:00:00Z", reference: "flood-1", asset: "XLM" },
    { id: "d3:9", amount: "20000000", link: "https://stellar.expert/explorer/testnet/tx/9", time: null, asset: "XLM" }];
  const extra = {
    "next/image": { default: () => null }, "@phosphor-icons/react/dist/csr/Flag": { Flag: () => null },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} }, "@/app/disaster-actions": { disasterEvents() {} },
    "@/app/disaster-v4-actions": { disasterV4Events() {} }, "@/app/ngo-actions": { ngoVaultPayouts() {} },
    "./CauseOrganizerParts": { CauseScreenHeader: (props: { title: string }) => React.createElement("h1", null, props.title) },
    "@/lib/disaster-ngos": { DISASTER_NGO_CATEGORIES: [], findDisasterNgo: () => undefined },
    "@/components/ui/kit": { Ico: new Proxy({}, { get: () => () => null }), PoweredByStellar: () => null },
    // Report this NGO: the sheet stays closed here, and nothing is read until the flag is tapped.
    "@/lib/i18n/cause-v42": { causeCopy: () => (text: string) => text }, "@/app/cause-v1-actions": { causeV1SignedInState() {} },
    "@/lib/cause-reports": { VAULT_REPORT_SCOPE: "vault" }, "./CauseV1DetailScreen": { CauseV1ReportSheet: () => null, submitCauseV1Report() {} },
  };
  // useState cell 0 is the feed.
  const seeds = { 0: { ok: true, payouts, complete: true, usdcLine: null } };
  const asked: NonNullable<Options["asked"]> = [];
  const html = component<Record<string, unknown>>("../components/screens/DisasterRecipientScreen.tsx", { dollarsOnly: true, prices: freshQuote(), seeds, asked,
    values: { "v4:1": "≈ $0.40" } }, extra)({ address: first, vaultKey: "legacy-v4" });
  assert.doesNotMatch(html, /XLM/);
  assert.match(html, /≈ \$1\.40/, "both payouts today (2.8030769 XLM × $0.50)");
  assert.match(html, /<b>≈ \$0\.40<\/b>/);
  assert.match(html, /<b>Value unavailable<\/b>/, "a payout with no time has no price from then");
  assert.equal(asked.at(-1)?.enabled, true);
  const before = component<Record<string, unknown>>("../components/screens/DisasterRecipientScreen.tsx", { dollarsOnly: false, prices: freshQuote(), seeds }, extra)({ address: first, vaultKey: "legacy-v4" });
  assert.match(before, /<b>0\.8030769 XLM<\/b>/);
  assert.match(before, /2\.8030769 XLM/);
});

test("an XLM vault receipt for a USDC viewer: its dollars at its time, the vault today, no XLM", () => {
  const extra = { "@/components/ui/VaultGift": { VaultGiftCard: (props: { amount: string }) => React.createElement("p", { "data-gift": props.amount }), VaultGiftShareSheet: () => null } };
  const asked: NonNullable<Options["asked"]> = [];
  const props = { hash: "a".repeat(64), link: "https://stellar.expert/explorer/testnet/tx/aaa", amountStroops: "50000000", vaultBalanceStroops: "80307692", onDone() {}, time: 1_764_900_000 };
  const render = (options: Options) => component<Record<string, unknown>>("../components/VaultParts.tsx", options, extra, "VaultContributionReceipt")(props);
  const html = render({ dollarsOnly: true, prices: freshQuote(), asked, values: { ["a".repeat(64)]: "≈ $2.10" } });
  assert.doesNotMatch(html, /XLM/);
  assert.match(html, /You gave ≈ \$2\.10 to the Disaster Vault/);
  assert.match(html, /The vault now holds ≈ \$4\.02/);
  assert.deepEqual(plain(asked.at(-1)), { enabled: true, movements: [{ key: "a".repeat(64), stroops: "50000000", at: 1_764_900_000_000 }] });
  const noPrice = render({ dollarsOnly: true });
  assert.doesNotMatch(noPrice, /XLM/);
  assert.match(noPrice, /Value unavailable/);
  const before = render({ dollarsOnly: false, prices: freshQuote() });
  assert.match(before, /You gave 5\.00 XLM to the Disaster Vault/);
  assert.match(before, /5\.0000000 XLM|5 XLM/);
});

// Board J1 (owner pick, 13 Dec 2026): the USDC receipt holds the vault balance live. useState cells, by call order:
// 0 share URL, then useLiveBalance: 1 the balance last seen, 2 what came in since, 3 the opening roll.
test("a USDC vault receipt: the balance opens less this gift and rolls up to it, then names what comes in later", () => {
  const extra = { "@/components/ui/VaultGift": { VaultGiftShareSheet: () => null } };
  const props = { hash: "b".repeat(64), link: "https://stellar.expert/explorer/testnet/tx/bbb", amountStroops: "10000000", amountUsd: "1",
    vaultBalanceStroops: "4915200000", onDone() {}, asset: "USDC" };
  const render = (options: Options, more: Record<string, unknown> = {}) =>
    component<Record<string, unknown>>("../components/VaultParts.tsx", options, extra, "VaultContributionReceipt")({ ...props, ...more });
  const flow = render({ dollarsOnly: false }, { fresh: true });
  assert.match(flow, /Thank you!/);
  assert.match(flow, /You gave \$1 to the Disaster Vault\./);
  assert.match(flow, />\$490\.52</, "the flow receipt opens on the balance less this gift");
  assert.match(flow, /The vault now holds \$491\.52/, "assistive tech reads the balance read after the write");
  assert.match(flow, /\+\$1 from you/);
  assert.match(render({ dollarsOnly: false }), />\$491\.52</, "a reopened receipt shows the balance as read");
  const later = render({ dollarsOnly: false, seeds: { 2: { units: "50000000", count: 1 } } });
  assert.match(later, /\+\$5 just now/);
  assert.doesNotMatch(later, /from you/);
  const reading = render({ dollarsOnly: false }, { vaultBalanceStroops: undefined, fresh: true });
  assert.doesNotMatch(reading, /\$49[01]/, "while the pool is read again, no figure: never the balance from before");
  assert.doesNotMatch(render({ dollarsOnly: false }, { vaultBalanceStroops: null }), /The vault now holds/, "a failed read drops the panel");
  assert.doesNotMatch(flow, /XLM/);
});

test("the D3 settlement keeps the exact XLM a payout fixes for its configured signers only", () => {
  const d3Pool = { ok: true, contractId: "CCKQ", config: { signers }, status: { paused: false, ledger: 100, epoch: "0", allowance: "100000000" } };
  const d3Proposals = [{ id: "7", kind: "Disburse", amount: "20000000", recipient: first, approvals: [], readyLedger: null, executed: false, epoch: "0" }];
  const extra = { "@/app/disaster-actions": { disasterApprove() {}, disasterExecute() {}, disasterLegacyProposals() {}, disasterPropose() {}, disasterState() {} },
    "@/lib/ui/currency": { CURRENCY: { en: { code: "USD" } } } };
  const render = (options: Options, viewer: string | null, dollarsOnly: boolean) => component<Record<string, unknown>>("../components/LegacyD3Settlement.tsx", options, extra)(
    { pool: d3Pool, proposals: d3Proposals, viewer, dollarsOnly });
  const guest = render({ dollarsOnly: true, prices: freshQuote() }, null, true);
  assert.doesNotMatch(guest, /XLM/);
  assert.match(guest, /≈ \$1\.00 to GAQFNAT4/);
  const signer = render({ dollarsOnly: true, prices: freshQuote() }, signers[0], true);
  assert.match(signer, /2 XLM to GAQFNAT4/, "a signer approves a fixed amount a person chose: exact");
  assert.match(render({ dollarsOnly: false }, null, false), /2 XLM to GAQFNAT4/, "a viewer on XLM: unchanged");
  const id = render({ dollarsOnly: true, prices: freshQuote(), locale: "id" }, null, true);
  assert.match(id, /≈ \$1\.00 ke GAQFNAT4/, "the line reads in the viewer's language; the figure keeps one format");
  assert.match(id, /0\/3 persetujuan · Menunggu dua persetujuan/);
  assert.match(id, /Penyelesaian guardian D3 yang ada/);
});

test("the vault screen, partner review and D3 page follow the viewer; copy for a USDC viewer drops XLM", () => {
  const screen = read("../components/screens/TransparencyScreen.tsx");
  assert.match(screen, /const viewerDollarsOnly = useXlmDollarsOnly\(\);/);
  assert.match(screen, /const dollarsOnly = \(archive \|\| viewerDollarsOnly\) && !usdc;/);
  assert.match(screen, /\{ step: "Contribute 5 XLM", plain: "Contribute",/);
  assert.match(screen, /\{viewerDollarsOnly && "plain" in tx \? tx\.plain : tx\.step\}/);
  assert.match(screen, /copy\("Earlier Disaster Vault · Testnet"\)/);
  assert.match(screen, /copy\("Review the earlier vault, its proposals and guardian controls"\)/);
  assert.doesNotMatch(screen, /copy\("[^"]*Testnet XLM · archived|copy\("Earlier Disaster Vault · Testnet XLM"\)/);
  const partners = read("../components/DisasterPartnersV4.tsx");
  assert.match(partners, /const dollarsOnly = useXlmDollarsOnly\(\) && !usdc;/);
  assert.match(partners, /review\.kind === "release" && dollarsOnly \? <>/);
  const d3 = read("../app/vault/legacy-d3/page.tsx");
  assert.match(d3, /const \{ viewer: dollarsOnly \} = await xlmDisplayFlags\(\);/);
  assert.match(read("../app/vault/legacy-d3/LegacyD3Archive.tsx"), /<LegacyD3Settlement pool=\{archive\.state\} proposals=\{archive\.proposals\} viewer=\{archive\.viewer\} dollarsOnly=\{dollarsOnly\} \/>/);
  const receipt = read("../components/screens/VaultContributionReceiptScreen.tsx");
  assert.match(receipt, /time=\{receipt\.time \?\? null\}/);
  // Every new line ships in the four languages.
  for (const phrase of ["Earlier Testnet vault", "Half", "20% of the pool when proposed", "Sent to test wallets. No aid group has been paid yet."]) {
    const row = (disasterVaultI18n.DISASTER_VAULT_COPY as Record<string, readonly string[]>)[phrase];
    assert.ok(row && row.length === 3 && row.every(text => text.trim() && !/XLM/.test(text)), phrase);
  }
});

test("vaultDollarRow signs a past row's dollars and never shows XLM", () => {
  assert.equal(vaultActivityAmounts.vaultDollarRow("≈ $1.23", "in", "Value unavailable"), "≈ +$1.23");
  assert.equal(vaultActivityAmounts.vaultDollarRow("≈ $2.00", "out", "Value unavailable"), "≈ −$2.00");
  assert.equal(vaultActivityAmounts.vaultDollarRow("< $0.01", "out", "Value unavailable"), "< $0.01");
  assert.equal(vaultActivityAmounts.vaultDollarRow(null, "in", "Nilai tidak tersedia"), "Nilai tidak tersedia");
  assert.equal(vaultActivityAmounts.vaultDollarRow(undefined, "in", "Value unavailable"), "…");
});
