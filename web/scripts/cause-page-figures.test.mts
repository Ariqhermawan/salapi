import test from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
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
  } })<{ default: ComponentType<Record<string, unknown>> }>(`@/components/screens/${name}`);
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
  // The top of the page keeps the raised figure it had (which one it should be is the owner's decision).
  assert.match(proof.slice(0, confirmed), /400\.82 USDC/);
  // An organizer fee comes off that figure too, so the line does not blame the 2% alone.
  const withFee = v3(locale, { initialTab: "Proof", campaign: WITH_FEE });
  assert.ok(withFee.includes(t("After the 2% and organizer fees · {amount}", { amount: "$380.37" })));
  assert.ok(!withFee.includes(t("After the 2% fee · {amount}", { amount: "$380.37" })));
});

for (const locale of LOCALES) test(`Activity: the gifts add up to more than raised, and one line says why (${locale})`, () => {
  const t = causeCopy(locale), activity = { donationsAvailable: true, updatesAvailable: true, payouts: [], updates: [], donations: [{ id: "1", donor: null, donorPhotoUrl: null,
    confirmedAt: "2026-12-24T02:00:00Z", grossStroops: "4090000000", amountUsd: "409.00", transactionHash: "a".repeat(64) }] };
  assert.equal(v3(locale, { activity }).split(t("The raised figure is after the 2% fee.")).length, 2);
  assert.ok(v3(locale, { activity, campaign: WITH_FEE }).includes(t("The raised figure is after the 2% and organizer fees.")));
  assert.ok(!v3(locale, {}).includes(t("The raised figure is after the 2% fee.")), "no gift is listed");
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
