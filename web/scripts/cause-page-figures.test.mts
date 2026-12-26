import test from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { giveView, GIVE_NOW } from "../lib/cause-v5-give-preview.ts";
import { causeStoryStart } from "../lib/cause-v2-view.ts";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
import { causeHistoryCopy } from "../lib/i18n/cause-history.ts";
import { causeOrganizerCopy } from "../lib/i18n/cause-organizer.ts";
import { causesCopy } from "../lib/i18n/causes-catalog.ts";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { youCopy } from "../lib/i18n/you-profile.ts";
import { appRequire } from "./app-require.ts";

// The real cause pages, drawn as the server draws them.
const LOCALES = ["en", "tl", "id", "vi"] as const;
const WALLET = `G${"A".repeat(55)}`;
/** v3-9 on 25 Dec 2026: three gifts add up to 409.00 USDC, 400.82 after the 2% fee, and all of it is in escrow. */
const stage = { title: "Delivery", amount: "4008200000", netFunded: "4008200000", organizerFee: "0", dueDate: "0", proofHash: null, proofUri: "",
  proofSubmittedAt: null, released: false, ratingsCount: 0, ratingsSum: 0 };
const CAMPAIGN = {
  id: "9", title: "Formula for the twins", category: "Family", summary: "Formula and diapers for two newborns.", metadataUri: "", metadataHash: "0".repeat(64),
  config: { creator: WALLET, beneficiary: WALLET, token: WALLET, organizerFeeBps: 0, fundingDeadline: "1800000000", recurring: false },
  photoCount: 0, createdAt: "1798000000", state: "Funding", total: "4090000000", netTotal: "4008200000", donorCount: 3, goal: "4500000000", escrow: "4090000000",
  stages: [stage], currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, reviewDeadline: "0", proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0,
  paused: false, unlisted: false, feeClaims: null, refundsOpenAt: null,
};
/** 5% to the organizer of the same gifts: 20.45 of 409.00. */
const WITH_FEE = { ...CAMPAIGN, netTotal: "3803700000", config: { ...CAMPAIGN.config, organizerFeeBps: 500 }, stages: [{ ...stage, organizerFee: "204500000" }] };

function draw(name: string, locale: string, props: Record<string, unknown>, stubs: Record<string, unknown> = {}): string {
  const page = appRequire({ stubs: {
    "@/components/I18nProvider": { useT: () => ({ locale, t: (key: string) => key }) },
    "next/navigation": { useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }), usePathname: () => "/cause/v3-9", useSearchParams: () => new URLSearchParams() },
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => false },
    "@/lib/ui/useSavedCauses": { useSavedCauses: () => ({ status: "guest", ids: [], pending: null, toggle: async () => "guest", retry() {} }) },
    ...stubs,
  } })<{ default: ComponentType<Record<string, unknown>> }>(`@/components/${name.includes("/") ? name : `screens/${name}`}`);
  return renderToStaticMarkup(createElement(page.default, props));
}
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const v3 = (locale: string, props: Record<string, unknown>) => plain(draw("CauseV2DetailScreen", locale,
  { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: CAMPAIGN, now: "1799000000", asset: "USDC", ...props }));

for (const locale of LOCALES) test(`Proof: confirmed is every gift in full, never less than escrow, and names the figure after the fee (${locale})`, () => {
  const t = causeCopy(locale), proof = v3(locale, { initialTab: "Proof" });
  const [confirmed, escrow] = [proof.indexOf(t("Confirmed contributions")), proof.indexOf(t("Held in escrow"))];
  assert.ok(confirmed > 0 && escrow > confirmed);
  assert.match(proof.slice(confirmed, escrow), /409\.00 USDC/);
  assert.match(proof.slice(escrow), /409\.00 USDC/);
  assert.ok(proof.slice(confirmed, escrow).includes(t("After the 2% fee · {amount}", { amount: "$400.82" })));
  assert.ok(proof.includes(t("{n}% of what was donated", { n: 100 })));
  // The top of the page says the same: raised is every gift in full (owner, 26 Dec 2026).
  assert.match(proof.slice(0, confirmed), /409\.00 USDC/);
  assert.doesNotMatch(proof.slice(0, confirmed), /400\.82/);
  // An organizer fee comes off that figure too, so the line does not blame the 2% alone.
  const withFee = v3(locale, { initialTab: "Proof", campaign: WITH_FEE });
  assert.ok(withFee.includes(t("After the 2% and organizer fees · {amount}", { amount: "$380.37" })));
  assert.ok(!withFee.includes(t("After the 2% fee · {amount}", { amount: "$380.37" })));
});

for (const locale of LOCALES) test(`Proof: money that left the cause names the fees that came out with it (${locale})`, () => {
  const c = causeHistoryCopy(locale), both = (salapi: string, organizer: string) => c("Fees: Salapi 2% {salapi} · organizer {organizer}", { salapi, organizer });
  // The figures of v4-1 on Stellar Testnet.
  const paid = { ...stage, amount: "502200000", funded: "502200000", vaultFee: "5400000", salapiFee: "5400000", organizerFee: "27000000", proofHash: "ab".repeat(32), released: true };
  const page = (changes: Record<string, unknown>, props: Record<string, unknown> = {}) => v3(locale, { initialTab: "Proof", campaign: { ...CAMPAIGN, stages: [{ ...paid, ...changes }] }, ...props }).replace(/ (?= )/g, "");
  const fees = causeHistoryCopy(locale)("Fees: Salapi 2% {salapi}", { salapi: "" }).trim();
  assert.ok(page({}).includes(both("$1.08", "$2.70")), page({}));
  assert.ok(!page({ released: false }).includes(fees), "nothing left the cause yet");
  // The cause that held XLM names it, and says that a value is not known to someone whose money is USDC.
  const held = { asset: "XLM" };
  assert.ok(page({}, held).includes(both("1.08 XLM", "2.70 XLM")));
  const inDollars = page({}, { ...held, dollarsOnly: true }).replaceAll("&#x27;", "'");
  assert.ok(inDollars.includes(c("The fees of this withdrawal can't be shown right now.")));
  assert.ok(!inDollars.includes(fees));
  // A fee worth less than half a cent is small, never nothing.
  const at = Math.floor(Date.now() / 1000), prices = (usd: number) => ({ updatedAt: at, prices: { usd, php: usd * 58, idr: usd * 16_000, vnd: usd * 25_000 } });
  const market = { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: { xlm: prices(.2), usdc: prices(1) } };
  const tiny = { funded: "9500000", vaultFee: "100000", salapiFee: "100000", organizerFee: "500000" };
  for (const dollarsOnly of [false, true]) assert.ok(page(tiny, { ...held, market, dollarsOnly }).replaceAll("&lt;", "<").includes(both("< $0.01", dollarsOnly ? "≈ $0.01" : "$0.01")));
  // Cause v5, every withdrawal of its own page.
  const view = giveView("open")!, money = plain(draw("cause-v5/MoneyWent", locale, { view }));
  assert.ok(view.withdrawals!.length > 0);
  assert.equal(money.split(fees).length - 1, view.withdrawals!.length);
  // One that Salapi stopped: the page never says the organizer's fee is gone while its refund card offers it.
  const back = c("Fees: Salapi 2% {salapi} · {organizer} back to donors", { salapi: "$1.07", organizer: "$2.69" });
  assert.ok(!money.includes(back));
  assert.ok(plain(draw("cause-v5/MoneyWent", locale, { view: giveView("frozen-back") })).replace(/ (?= )/g, "").includes(back));
});

for (const locale of LOCALES) test(`Activity: the page says raised for all that was given, so its gifts add up to it (${locale})`, () => {
  const activity = { donationsAvailable: true, updatesAvailable: true, payouts: [], updates: [], donations: [{ id: "1", donor: null, donorPhotoUrl: null,
    confirmedAt: "2026-12-24T02:00:00Z", grossStroops: "4090000000", amountUsd: "409.00", transactionHash: "a".repeat(64) }] };
  for (const campaign of [CAMPAIGN, WITH_FEE]) {
    const page = v3(locale, { activity, campaign });
    assert.match(page, /409\.00 USDC/);
    assert.doesNotMatch(page, /400\.82|380\.37/, "no figure after the fees beside them");
  }
});

for (const locale of LOCALES) test(`the goal reached before the fees, while the contract still takes gifts, is said in words (${locale})`, () => {
  const words = causeCopy(locale)("The goal is reached, and you can still give.");
  // 455 donated of 450, 445.90 after the fee: the contract closes at 450 after the fee.
  const page = (changes: Record<string, unknown>) => v3(locale, { campaign: { ...CAMPAIGN, total: "4550000000", netTotal: "4459000000", ...changes } });
  assert.ok(page({}).includes(words));
  for (const [what, changes] of [["short of the goal", { total: "4499999999" }], ["the contract refuses gifts", { netTotal: "4500000000", state: "AwaitingProof" }], ["paused", { paused: true }]] as const)
    assert.ok(!page(changes).includes(words), what);
});

/** 455 donated of 450, 445.90 after the fee: the bar is full and the contract still takes gifts. */
const GAP = { ...CAMPAIGN, total: "4550000000", netTotal: "4459000000" };
const WEB = { "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: { status: "unavailable" }, refresh() {} }) },
  "@/components/WebView": { useWebView: () => true, useWebLayoutShown: () => true, WebColumn: ({ children }: { children: unknown }) => children } };

for (const locale of LOCALES) test(`the Donate screen's cause panel never says you can still give beside a cause that takes no gift (${locale})`, () => {
  const words = causeCopy(locale)("The goal is reached, and you can still give.");
  const screen = (props: Record<string, unknown>, change: Record<string, unknown> = {}) => plain(draw("CauseV2DonationScreen", locale, { routeId: "v3-9", contractId: `C${"A".repeat(55)}`,
    campaign: { ...GAP, ...change }, step: "amount", xlmPriceUsd: null, quoteFresh: false, now: "1799000000", asset: "USDC", ...props }, WEB));
  assert.ok(screen({}).includes(words), "open");
  for (const [what, props, change] of [["its deadline passed", { now: "1800000001" }], ["paused", {}, { paused: true }], ["held by Salapi", { display: { held: true } }],
    ["archived", { archived: true }], ["proof is awaited", {}, { state: "AwaitingProof" }]] as const) {
    const page = screen(props, change);
    assert.match(page, /455\.00 USDC/, `${what}: the panel is there`);
    assert.ok(!page.includes(words), what);
  }
});

for (const locale of LOCALES) test(`a full bar on an older cause that still takes gifts is explained to its organizer, and proof waits for donations to close (${locale})`, () => {
  const c = causeOrganizerCopy(locale), words = c("Donors gave the full goal. This cause closes when the amount after fees reaches it too, or at the deadline.");
  const manage = (section: string, change: Record<string, unknown> = {}) => plain(draw("CauseV2ManageScreen", locale, { routeId: "v3-9", campaign: { ...GAP, stages: [{ ...stage, grossFunded: GAP.total, funded: GAP.netTotal, vaultFee: "45500000", salapiFee: "45500000" }], ...change }, section, asset: "USDC" }, WEB));
  for (const section of ["hub", "payout"]) {
    assert.ok(manage(section).includes(words), section);
    for (const change of [{ total: "4499999999", netTotal: "4409999999" }, { state: "AwaitingProof" }]) assert.ok(!manage(section, change).includes(words), `${section} ${JSON.stringify(change)}`);
  }
  assert.ok(manage("payout").includes(c("After donations close.")) && manage("payout").includes(c("Proof opens after donations close.")));
  const proof = v3(locale, { initialTab: "Proof", campaign: GAP }), t = causeCopy(locale);
  assert.ok(proof.includes(t("No proof yet. The organizer sends it after donations close.")) && proof.includes(t("After donations close.")));
});

for (const locale of LOCALES) test(`the share picture of a full bar says the cause is still open, on every version (${locale})`, () => {
  const words = causesCopy(locale, "Goal met, still open");
  const note = (name: string, props: Record<string, unknown>) => {
    let drawn: { progress?: { note?: string } } = {};
    draw(name, locale, props, { "@/lib/cause-poster": { drawCausePoster: (poster: typeof drawn) => { drawn = poster; } },
      "@/components/cause/CausePosterSheet": { default: ({ draw: picture }: { draw: () => void }) => { picture(); return null; } } });
    assert.ok(drawn.progress, "the picture has a bar");
    return drawn.progress.note ?? "";
  };
  const earlier = (change: Record<string, unknown>) => note("CauseV2DetailScreen", { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: { ...GAP, ...change }, now: "1799000000", asset: "USDC" });
  assert.ok(earlier({}).startsWith(words));
  for (const change of [{ paused: true }, { total: "4499999999", netTotal: "4409999999" }, { state: "AwaitingProof", netTotal: "4500000000" }]) assert.ok(!earlier(change).includes(words), JSON.stringify(change));
  const v5 = (sample: string, change: Record<string, unknown> = {}) => note("cause-v5/DonorScreen", { view: { ...giveView(sample), ...change }, isOwner: false, now: GIVE_NOW, refund: undefined });
  assert.ok(v5("goal").startsWith(words));
  assert.ok(!v5("").includes(words) && !v5("goal", { held: true }).includes(words) && !v5("goal", { state: "Paused" }).includes(words));
});

test("a Cause v1 reads the same way", () => {
  const proof = plain(draw("CauseV1DetailScreen", "en", { campaign: CAMPAIGN, metadata: {}, initialTab: "Proof", xlmPriceUsd: null }));
  const tile = proof.slice(proof.indexOf("Confirmed contributions"), proof.indexOf("Held in escrow"));
  assert.match(tile, /409 XLM/);
  assert.match(tile, /After the 2% fee · 400\.82 XLM/);
});

for (const locale of LOCALES) test(`refunds that still wait have their way in the bar of v2 to v4, beside the card at the end of the page (${locale})`, () => {
  // The bar is drawn into the phone's frame in the browser, and in the page on the web version: the server draws that one.
  const bar = (changes: Record<string, unknown>) => draw("CauseV2DetailScreen", locale, { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, now: "1799000000", asset: "USDC",
    campaign: { ...CAMPAIGN, state: "Refundable", ...changes } }, { "@/components/WebView": { useWebView: () => true, useWebLayoutShown: () => true, WebColumn: ({ children }: { children: unknown }) => children } })
    .match(/<div class="[^"]*" data-cause="".*?<\/div>/)![0];
  assert.match(bar({}), new RegExp(`href="/manage/v3-9/refund">${causeCopy(locale)("Review refund")}</a>`));
  assert.ok(!bar({}).includes("data-closed"), "a place for it in the grid");
  assert.ok(!bar({ escrow: "0" }).includes("/refund"), "every refund was taken");
  assert.ok(!bar({ state: "Funding" }).includes("/refund"));
});

for (const locale of LOCALES) test(`a v5 cause says raised after its amount, and centres Powered by Stellar (${locale})`, () => {
  const page = draw("cause-v5/DonorScreen", locale, { view: giveView(""), isOwner: false, now: GIVE_NOW, refund: undefined });
  assert.match(plain(page), new RegExp(`120\\.00 USDC ${causeCopy(locale)("raised")} `));
  assert.match(page, /<div class="[^"]*powered[^"]*"><p [^>]*data-brand-attribution="stellar"/);
});

test("Read more opens a story at a whole word, and only when more than a few words are left", () => {
  const words = "shelves here and ".repeat(40);
  const start = causeStoryStart(words)!;
  assert.ok(start.length <= 361 && start.length > 340);
  assert.ok(words.startsWith(`${start.slice(0, -1)} `), "it stops where a word ends");
  assert.equal(causeStoryStart(words.slice(0, 440)), null, "the last 80 characters are not worth a tap");
  assert.equal(causeStoryStart("x".repeat(500)), `${"x".repeat(360)}…`, "a story without a space");
});

test("in Vietnamese a goal follows a slash, never the word that also means over", () => {
  for (const copy of [causesCopy, homeCopy, youCopy]) assert.match(copy("vi", "raised of {goal}"), /(^|[^ê]) ?\/ \{goal\}$/);
  for (const copy of [causesCopy, youCopy]) assert.equal(copy("vi", "of {goal}"), "/ {goal}");
});

test("a card's goal has the dollar sign of its raised figure, and an earlier cause's XLM goal has none", () => {
  const { raisedLine } = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale: "en", t: (key: string) => key }) }, "next/navigation": {} } })<{
    raisedLine: (locale: string, cause: Record<string, unknown>, goal: string | null, web?: boolean) => string }>("@/components/screens/PrototypeCausesScreen");
  assert.equal(raisedLine("en", { raised: 0 }, "1,200.00"), "raised of $1,200.00");
  assert.equal(raisedLine("en", { raised: 100, raisedDisplay: "2,143.79 XLM" }, "3,000.00"), "raised of 3,000.00");
  assert.equal(raisedLine("en", { raised: 0 }, "1,200.00", true), "raised of 1,200.00 USDC", "the web version names the asset");
});

test("Manage prints a whole percent without .00, as every other screen does", () => {
  for (const version of ["V1", "V2"]) {
    const source = readFileSync(new URL(`../components/screens/Cause${version}ManageScreen.tsx`, import.meta.url), "utf8");
    const percents = [...source.matchAll(/\bpercent: `\$\{(.*?)\}%`/g)].map(match => match[1]);
    assert.equal(percents.length, 2);
    for (const percent of percents) assert.match(percent, /^Number\(\w+\.toFixed\(2\)\)$/);
  }
});

test("See all on a cause's photos has 44 px to tap and leaves the photos under it alone", () => {
  const css = readFileSync(new URL("../components/vault/DisasterShowcase.module.css", import.meta.url), "utf8");
  const [, up, , down] = css.match(/\.photosHead button::after \{ position: absolute; inset: -(\d+)px -(\d+)px -(\d+)px;/)!.map(Number);
  const line = Number(css.match(/\.photosHead button \{[^}]*font: 500 15px\/(\d+)px/)![1]), gap = Number(css.match(/\.photosHead \{[^}]*margin: 12px 0 (\d+)px/)![1]);
  assert.ok(line + up + down >= 44, `${line + up + down} px`);
  assert.ok(down <= gap);
});
