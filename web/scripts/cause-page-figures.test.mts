import test from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { CAUSE_HELD } from "../lib/cause-controls.ts";
import { formatCauseDate } from "../lib/cause-date.ts";
import { causeStageHistory } from "../lib/cause-history.ts";
import { giveView, GIVE_NOW } from "../lib/cause-v5-give-preview.ts";
import { causeStoryStart } from "../lib/cause-v2-view.ts";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
import { causeHistoryCopy } from "../lib/i18n/cause-history.ts";
import { causeOrganizerCopy } from "../lib/i18n/cause-organizer.ts";
import { causeV5GiveCopy } from "../lib/i18n/cause-v5-give.ts";
import { causeV5RefundCopy } from "../lib/i18n/cause-v5-refund.ts";
import { causeV5ReturnsCopy } from "../lib/i18n/cause-v5-returns.ts";
import { causesCopy } from "../lib/i18n/causes-catalog.ts";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { youCopy } from "../lib/i18n/you-profile.ts";
import { appRequire } from "./app-require.ts";

// The real cause pages, drawn as the server draws them.
const LOCALES = ["en", "tl", "id", "vi"] as const;
const WALLET = `G${"A".repeat(55)}`;
/** v3-9 on 25 Dec 2026: three gifts add up to 409.00 USDC, 400.82 after the 2% fee, and all of it is in escrow. */
const stage = { title: "Delivery", amount: "4008200000", netFunded: "4008200000", organizerFee: "0", grossFunded: "4090000000", dueDate: "0", proofHash: null, proofUri: "",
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

function draw(name: string, locale: string, props: Record<string, unknown>, stubs: Record<string, unknown> = {}, zone?: string): string {
  const load = appRequire({ stubs: {
    "@/components/I18nProvider": { useT: () => ({ locale, t: (key: string) => key }) },
    "next/navigation": { useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }), usePathname: () => "/cause/v3-9", useSearchParams: () => new URLSearchParams() },
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => false },
    "@/lib/ui/useSavedCauses": { useSavedCauses: () => ({ status: "guest", ids: [], pending: null, toggle: async () => "guest", retry() {} }) },
    ...stubs,
  } });
  const page = load<{ default: ComponentType<Record<string, unknown>> }>(`@/components/${name.includes("/") ? name : `screens/${name}`}`);
  const { ViewerTimeZone } = load<typeof import("../components/ViewerTimeZone.tsx")>("@/components/ViewerTimeZone");
  return renderToStaticMarkup(createElement(ViewerTimeZone, { zone }, createElement(page.default, props)));
}
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const v3 = (locale: string, props: Record<string, unknown>) => plain(draw("CauseV2DetailScreen", locale,
  { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: CAMPAIGN, now: "1799000000", asset: "USDC", ...props }));

/** The Proof tab's one card, as drawn, and as text. A date is drawn as its ledger seconds: "[1800604800]". */
const DATES = { "@/components/cause/CauseParts": { DatedText: ({ text, seconds }: { text: string; seconds: string | number }) => text.replace("\u0000", `[${seconds}]`) } };
const proofCard = (html: string) => html.match(/<section[^>]* data-testid="cause-proof">.*?<\/section>/s)![0];
const words = (html: string) => plain(html).replaceAll("&#x27;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replace(/ ([.,)])/g, "$1");
const proofOf = (locale: string, campaign: unknown, props: Record<string, unknown> = {}, stubs: Record<string, unknown> = {}) => proofCard(draw("CauseV2DetailScreen", locale,
  { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign, now: "1799000000", asset: "USDC", initialTab: "Proof", ...props }, { ...DATES, ...stubs }));
const proofOfV5 = (locale: string, view: unknown, props: Record<string, unknown> = {}) => proofCard(draw("cause-v5/MoneyWent", locale, { view, now: GIVE_NOW, ...props }, DATES));
/** Its money rows as printed: label, figure in cents, and the total under them when there is one. */
function moneyOn(card: string) {
  const list = card.match(/<ul class="moneyRows">(.*?)<\/ul>/s)?.[1] ?? "";
  const rows = [...list.matchAll(/<li( data-total="true")?>(.*?)<\/li>/gs)].map(([, total, row]) => ({ total: !!total, label: words(row.match(/<b>(.*?)<\/b>/)?.[1] ?? ""),
    cents: Number(row.match(/<strong>\$([\d,]+\.\d\d)<\/strong>/)![1].replace(/[,.]/g, "")) }));
  return { rows: rows.filter(row => !row.total), total: rows.find(row => row.total)?.cents ?? null };
}

/** A stage of `gross` with 2% for Salapi and 5% for the organizer, each rounded down as the contract does. */
function monthly(title: string, dueDate: number, gross: bigint, change: Record<string, unknown> = {}) {
  const one = gross / 100n, five = gross * 5n / 100n;
  return { ...stage, title, dueDate: String(dueDate), amount: "4800000000", grossFunded: String(gross), vaultFee: String(one), salapiFee: String(one), organizerFee: String(five),
    funded: String(gross - 2n * one - five), reviewDeadline: "0", approved: false, approvedAt: null, ...change };
}
const DAY = 86_400, CLOSES = 1_800_000_000, HASH = "ab".repeat(32);
const GIFTS = [1_882_666_667n, 1_882_566_666n, 1_882_566_667n];
/** The cause of the owner's recording: $564.78 for three monthly stages, photos from 30, 60 and 90 days after it closes. */
const months = (state: string, change: Record<string, unknown> = {}, ...stages: Record<string, unknown>[]) => {
  const all = GIFTS.map((gross, index) => monthly(`Month ${index + 1} meals`, CLOSES + 30 * DAY * (index + 1), gross, stages[index]));
  const kept = all.reduce((sum, item) => "released" in item && item.released ? sum : sum + BigInt(item.grossFunded), 0n);
  return { ...CAMPAIGN, state, total: String(GIFTS.reduce((sum, gross) => sum + gross, 0n)), escrow: String(kept), config: { ...CAMPAIGN.config, recurring: true, organizerFeeBps: 500 }, stages: all, ...change };
};
const PAID = { released: true, approved: true, approvedAt: "1802700000", proofHash: HASH, ratingsCount: 3, ratingsSum: 15 };
const once = (state: string, change: Record<string, unknown> = {}, item: Record<string, unknown> = {}) => ({ ...CAMPAIGN, state, stages: [{ ...monthly("Delivery", 0, 4_090_000_000n), ...item }], ...change });

for (const locale of LOCALES) test(`a story that can't be shown says so, and one that is being updated says that (${locale})`, () => {
  const v = causeV5GiveCopy(locale), unread = v("The full story can't be read right now."), updating = v("The full story is being updated. Check again in a few minutes.");
  const v5 = (change: Record<string, unknown>) => words(draw("cause-v5/DonorScreen", locale, { view: { ...giveView("open"), ...change }, isOwner: false, now: GIVE_NOW, refund: undefined, initialTab: "Story" }));
  const older = (display?: Record<string, unknown>) => words(draw("CauseV2DetailScreen", locale, { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: CAMPAIGN, now: "1799000000", asset: "USDC", initialTab: "Story", display }));
  const said = (page: string) => [page.includes(unread), page.includes(updating)];
  assert.deepEqual([said(v5({})), said(v5({ page: null })), said(v5({ page: null, storyUpdating: true }))], [[false, false], [true, false], [false, true]]);
  assert.deepEqual([said(older({ place: "Leyte", story: "Two newborns need formula." })), said(older())], [[false, false], [true, false]]);
  assert.equal(causeCopy(locale)("The full story can't be read right now."), unread);
});

for (const locale of LOCALES) test(`Proof: one card says where the money is, and its rows add up to what was raised (${locale})`, () => {
  const t = causeCopy(locale), v = causeV5GiveCopy(locale);
  const held = t("Held safely"), paid = t("Paid out"), back = t("Returned to donors"), inCause = v("In the cause now"), out = v("Withdrawn so far");
  const v5 = (sample: string, change: Record<string, unknown> = {}) => ({ ...giveView(sample), contractId: `C${"A".repeat(55)}`, ...change });
  const open = giveView("open");
  const cases: [string, string, string, string[]][] = [
    ["nothing paid yet", months("AwaitingProof").total, proofOf(locale, months("AwaitingProof")), [held]],
    ["one stage paid", months("Funding").total, proofOf(locale, months("AwaitingProof", { currentStage: 1 }, PAID)), [held, paid]],
    ["one paid, refunds under way", months("Funding").total, proofOf(locale, months("Refundable", { currentStage: 1, escrow: "1882566667" }, PAID)), [held, paid, back]],
    ["all paid", CAMPAIGN.total, proofOf(locale, once("Released", { escrow: "0" }, PAID)), [paid]],
    ["v4, the organizer's fee not taken", CAMPAIGN.total, proofOf(locale, once("Released", { escrow: "0", feeClaims: [null] }, PAID), { routeId: "v4-9" }), [held, paid]],
    ["v4, the organizer's fee taken", CAMPAIGN.total, proofOf(locale, once("Released", { escrow: "0", feeClaims: ["1802800000"] }, PAID), { routeId: "v4-9" }), [paid]],
    ["all taken back", CAMPAIGN.total, proofOf(locale, once("Closed", { escrow: "0" })), [back]],
    ["v5 open", open.donatedUnits, proofOfV5(locale, v5("open")), [inCause, out]],
    ["v5 before a withdrawal", open.donatedUnits, proofOfV5(locale, v5("open", { withdrawnUnits: "0", poolUnits: open.donatedUnits, withdrawals: [], proofs: [], lastProofAt: null })), [inCause]],
    ["v5 refunds under way", open.donatedUnits, proofOfV5(locale, v5("closed", { refundedUnits: "123456789", refundFee: true })), [inCause, out, back]],
    ["v5 stopped", open.donatedUnits, proofOfV5(locale, v5("frozen", { refundedUnits: "123456789" })), [inCause, out, back]],
    ["v5 closed", open.donatedUnits, proofOfV5(locale, v5("closed", { state: "Closed", poolUnits: "0", refundedUnits: "123456789", refundFee: true })), [v("Never taken back by donors"), out, back]],
  ];
  for (const [what, raised, card, labels] of cases) {
    const { rows, total } = moneyOn(card), cents = Number((BigInt(raised) + 99n) / 100_000n);
    assert.deepEqual(rows.map(row => row.label), labels, what);
    assert.equal(rows.reduce((sum, row) => sum + row.cents, 0), cents, `${what}: the cents add up`);
    assert.equal(total, labels.length > 1 ? cents : null, `${what}: the total stands under more than one row only`);
    assert.equal(card.includes("moneyBar"), labels.length > 1, what);
    assert.doesNotMatch(words(card), /escrow|\bhash\b|anchored|on-chain|mã băm|ký quỹ/i, what);
    assert.doesNotMatch(card.replace(/ (?:href|class|id|aria-labelledby)="[^"]*"/g, ""), new RegExp(HASH), what);
    assert.equal(card.match(/href="https:\/\/stellar\.expert\/explorer\/testnet\/contract\/C[A-Z]+"/g)?.length, 1, `${what}: one way to check it on Stellar`);
  }
  // The top of the page says the same: raised is every gift in full (owner, 26 Dec 2026).
  assert.match(v3(locale, { initialTab: "Proof" }).split(t("Where the money is now"))[0], /409\.00 USDC/);
  // A fee the organizer has not taken is said to be theirs, and a cause's 2% is not called theirs.
  assert.ok(words(cases[4][2]).includes(t("The organizer's fee, not taken yet")) && words(cases[4][2]).includes(t("Includes Salapi's 2%")));
  assert.ok(words(proofOf(locale, months("AwaitingProof", { currentStage: 1, feeClaims: [null, null, null] }, PAID), { routeId: "v4-9" })).includes(t("Includes the organizer's {amount} fee, not taken yet", { amount: "$9.41" })));
  // Salapi's 2% comes off a v5 refund, and off none once Salapi stopped the cause.
  assert.ok(words(cases[9][2]).includes(t("Includes Salapi's 2%")) && !words(cases[10][2]).includes(t("Includes Salapi's 2%")));
  // A withdrawal Salapi stopped on its way is not said to have reached anyone, nor the fee the organizer had not earned.
  for (const [view, small] of [[giveView("frozen-back"), causeV5ReturnsCopy(locale)("Part of it goes back to donors")], [v5("open", { state: "Frozen" }), t("Fees included")]] as const)
    assert.ok(words(proofOfV5(locale, view)).includes(`${out} ${small}`));
  assert.ok(words(cases[11][2]).includes(`${v("Never taken back by donors")} ${v("Goes to Salapi")}`));
  // What was paid keeps the figure its own payment has in the history: $188.2666667 is $188.26 in both.
  assert.deepEqual(moneyOn(cases[1][2]).rows.map(row => row.cents), [37_652, 18_826]);
  // A cause that holds XLM: 1.005 and 1.005 are 2.01 in all, so one of them is printed 1.00.
  const xlm = proofOf(locale, { ...once("AwaitingProof", { total: "20100000", escrow: "10050000", config: { ...CAMPAIGN.config, recurring: true } }), currentStage: 1,
    stages: [monthly("Month 1 meals", CLOSES, 10_050_000n, PAID), monthly("Month 2 meals", CLOSES, 10_050_000n)] }, { asset: "XLM" });
  assert.deepEqual([...words(xlm).matchAll(/\d\.\d\d XLM/g)].map(String), ["1.00 XLM", "1.01 XLM", "2.01 XLM", "1.00 XLM", "1.01 XLM"], "the rows, their total, and the stages");
  // A contract's rounding dust is no row, a record that contradicts itself has none, and nothing given is said in words.
  assert.deepEqual(moneyOn(proofOfV5(locale, v5("open", { withdrawnUnits: String(BigInt(open.donatedUnits) - 3n), poolUnits: "0" }))), { rows: [{ total: false, label: out, cents: 12_000 }], total: null });
  assert.deepEqual(moneyOn(proofOf(locale, once("AwaitingProof", { escrow: "4090000001" }))), { rows: [], total: 40_900 });
  assert.deepEqual(moneyOn(proofOfV5(locale, v5("open", { refundedUnits: undefined }))), { rows: [], total: 12_000 }, "an older answer: what went back is not known");
  const none = { total: "0", netTotal: "0", escrow: "0" };
  assert.ok(words(proofOf(locale, once("Funding", none, { grossFunded: "0" }))).includes(t("No money has come in yet.")));
  assert.ok(words(proofOf(locale, once("Closed", none, { grossFunded: "0" }))).includes(t("This cause ended before anyone gave.")));
  assert.ok(words(proofOfV5(locale, v5("new"))).includes(t("No money has come in yet.")));
  // "Yet" is only for a cause that can still show something.
  for (const [ended, card] of [[false, proofOfV5(locale, v5("new"))], [true, proofOfV5(locale, v5("new", { state: "Frozen" }))], [true, proofOfV5(locale, v5("new", { state: "Closed" }))],
    [true, proofOf(locale, once("Closed", none, { grossFunded: "0" }))], [false, proofOf(locale, once("AwaitingProof"))]] as const)
    assert.ok(words(card).includes(t(ended ? "No photos were posted." : "No photos or payments yet.")));
});

for (const locale of LOCALES) test(`Proof: what happens next, and what if it does not, for every state of a cause (${locale})`, () => {
  const t = causeCopy(locale), v = causeV5GiveCopy(locale), say = (key: Parameters<typeof t>[0], vars = {}) => t(key, vars);
  const all = t("Donors can take their money back, fees included."), rest = t("Donors can take back the money for the unpaid stages, fees included.");
  const photo = (n: number, date: number) => say("The organizer posts a photo for stage {n} ({stage}) by {date}. After 3 donors rate it, that stage can be paid out.", { n, stage: `Month ${n} meals`, date: `[${date}]` });
  const work = say("The organizer posts a photo of the work by {date}. After 3 donors rate it, the money can be paid out.", { date: `[${CLOSES + 7 * DAY}]` }), late = t("If no photo comes by then, refunds open.");
  const review = { proofHash: HASH, ratingsCount: 2, ratingsSum: 9, reviewDeadline: "1801000000" }, rated = { proofHash: HASH, approved: true, approvedAt: "1801000000", ratingsCount: 3, ratingsSum: 14 };
  const wait = say("3 donors rated the photo. The organizer can take the payout no earlier than {date}.", { date: `[${1_801_000_000 + DAY}]` });
  const ready = t("3 donors rated the photo. The organizer can take the payout next."), few = (n: number, date: number) => say("A payout needs ratings from 3 donors, and only {n} gave. Refunds open by {date}.", { n, date: `[${date}]` });
  const check = say("If their identity check is not done by {date}, refunds open.", { date: `[${1_801_000_000 + 30 * DAY}]` });
  const cases: [string, unknown, string, Record<string, unknown>?][] = [
    ["taking gifts", once("Funding"), `${work} ${late} ${all}`],
    ["stage 1, 7 days after its own day", months("AwaitingProof"), `${photo(1, CLOSES + 37 * DAY)} ${late} ${all}`],
    ["stage 2, one paid", months("AwaitingProof", { currentStage: 1, lastReleaseAt: "1802800000" }, PAID), `${photo(2, CLOSES + 67 * DAY)} ${late} ${rest}`],
    ["donors are rating", once("InReview", {}, review), `${say("Donors are rating the photo, {n} of 3 so far. After the third rating, the payout can follow.", { n: 2 })} ${say("If 3 donors have not rated it by {date}, refunds open.", { date: "[1801000000]" })} ${all}`],
    ["rated today, no identity check yet", once("Approved", { identityPassed: false }, rated), `${wait} ${check} ${all}`, { now: "1801000100" }],
    ["rated two days ago", once("Approved", { identityPassed: false }, rated), `${ready} ${check} ${all}`, { now: String(1_801_000_000 + 2 * DAY) }],
    ["rated, the check done", once("Approved", { identityPassed: true }, rated), wait, { now: "1801000100" }],
    ["rated, the check unread", once("Approved", {}, rated), wait, { now: "1801000100" }],
    ["still approved after the last day of the check", once("Approved", { identityPassed: false }, rated), ready, { now: String(1_801_000_000 + 30 * DAY) }],
    ["two donors, donations open", once("Funding", { donorCount: 2 }), `${work} ${late} ${all}`],
    ["two donors, donations closed", once("AwaitingProof", { donorCount: 2 }), `${few(2, CLOSES + 14 * DAY)} ${all}`],
    ["one donor, the photo is in", once("InReview", { donorCount: 1 }, { ...review, ratingsCount: 1 }), `${few(1, 1_801_000_000)} ${all}`],
    ["rated, the check waived", once("TestnetWaived", {}, rated), wait, { now: "1801000100" }],
    ["refunds open", once("Refundable"), `${t("Refunds are open now.")} ${all}`],
    ["refunds open, one stage paid", months("Refundable", { currentStage: 1 }, PAID), `${t("Refunds are open now.")} ${rest}`],
    ["all paid", once("Released", { escrow: "0" }, PAID), t("Nothing more. All the money was paid out.")],
    ["all paid but the organizer's fee", once("Released", { escrow: "0", feeClaims: [null] }, PAID), t("All the money was paid out except the organizer's own fee, which they have not taken yet.")],
    ["all taken back", once("Closed", { escrow: "0" }), t("Nothing more. All refunds are done.")],
    ["the unpaid stages taken back, a fee of the paid one not taken", months("Closed", { currentStage: 1, escrow: "0", feeClaims: [null, null, null] }, PAID), t("All refunds are done. The organizer has not taken their own fee yet.")],
    ["Salapi holds it", once("AwaitingProof"), t("No money is paid out until Salapi finishes its check."), { display: { held: true } }],
    ["Salapi holds it since the page was fetched", once("AwaitingProof", { held: true, paused: true }), t("No money is paid out until Salapi finishes its check.")],
  ];
  // The step ends where the list of stages, the way to Stellar or the card itself begins.
  const next = (card: string) => words(card).split(t("What happens next"))[1]?.split(t("See all {n} stages", { n: 3 }))[0].split(t("Check it on Stellar"))[0].trim();
  for (const [what, campaign, sentence, props] of cases) assert.equal(next(proofOf(locale, campaign, props)), sentence, what);
  assert.equal(next(proofOf(locale, once("Closed", { total: "0", escrow: "0" }))), undefined, "nobody gave: nothing happens next");
  // Cause v5 has no day for its photos, so none is said, and refunds are named only once they are open.
  const plan = v("The organizer takes money out when they need it, then posts photos of what it bought. There is no set date."), photos = v("Next come photos of what the last withdrawal bought. There is no set date."), locked = v("Until they post photos, any fee or tips for them stay locked."), since = v("Any fee or tips since their last photos stay locked until they post new ones.");
  const open = giveView("open"), refunds = causeV5RefundCopy(locale), returns = causeV5ReturnsCopy(locale), theirs = refunds("Donors can take back their part of what was never withdrawn.");
  const later: [string, unknown, string][] = [
    ["v5 open, nothing given", giveView("new"), `${plan} ${locked}`],
    ["v5 with a first withdrawal and no photos", { ...open, proofCount: 0, proofs: [], lastProofAt: null }, `${photos} ${locked}`],
    ["v5 with a withdrawal after the last photos", { ...open, lastProofAt: open.withdrawals![0].at - 1 }, `${photos} ${since}`],
    ["v5 with photos of the last withdrawal", { ...open, lastProofAt: open.withdrawals![0].at + 1 }, `${plan} ${since}`],
    ["v5 all withdrawn and shown", { ...open, withdrawnUnits: open.donatedUnits, poolUnits: "0", lastProofAt: open.withdrawals![0].at + 1 }, v("Everything given so far was withdrawn, and photos were posted after that.")],
    ["v5 its withdrawals unread", { ...open, withdrawals: null, poolUnits: "0" }, `${plan} ${since}`],
    ["v5 refunds open", giveView("closed"), theirs],
    ["v5 refunds open, nothing left, photos still to come", { ...giveView("closed"), poolUnits: "0", lastProofAt: null }, `${photos} ${locked}`],
    ["v5 refunds open, nothing left", { ...giveView("closed"), poolUnits: "0", lastProofAt: GIVE_NOW }, v("Nothing more. This cause is closed.")],
    ["v5 closed", { ...open, state: "Closed", poolUnits: "0" }, v("Nothing more. This cause is closed.")],
    ["v5 stopped", { ...open, state: "Frozen" }, theirs],
    ["v5 stopped, nothing left", { ...open, state: "Frozen", poolUnits: "0" }, v("Nothing more can be withdrawn.")],
    ["v5 stopped with a withdrawal on its way", giveView("frozen-back"), returns("Donors can take back their part of the money that never reached the organizer.")],
    ["v5 held by Salapi", giveView("held"), t("No money is paid out until Salapi finishes its check.")],
  ];
  for (const [what, view, sentence] of later) assert.equal(next(proofOfV5(locale, view)), sentence, what);
  // The page says why a cause is stopped, closed or held over its tabs, once. In the web Activity nothing does, so the tab says it whole.
  const pages: [string, string, (props: Record<string, unknown>) => string][] = [
    [refunds("Salapi stopped this cause. It takes no donations, the organizer can't withdraw, and donors can take back their part of what was never withdrawn."), "v5 stopped", props => proofOfV5(locale, { ...open, state: "Frozen" }, props)],
    [refunds("Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn."), "v5 refunds open", props => proofOfV5(locale, giveView("closed"), props)],
    [v("Donations and withdrawals are closed."), "v5 closed", props => proofOfV5(locale, { ...open, state: "Closed", poolUnits: "0" }, props)],
    [t(CAUSE_HELD), "v5 held", props => proofOfV5(locale, giveView("held"), props)],
    [t(CAUSE_HELD), "v3 held", props => proofCard(draw("cause/CauseProofOfDelivery", locale, { campaign: once("AwaitingProof"), routeId: "v3-9", now: "1799000000", held: true, ...props }, DATES))]];
  for (const [line, what, card] of pages) { assert.equal(next(card({ alone: true })), line, what); assert.notEqual(next(card({})), line, what); }
  for (const [line, page] of [[t(CAUSE_HELD), draw("CauseV2DetailScreen", locale, { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: once("AwaitingProof"), now: "1799000000", asset: "USDC", initialTab: "Proof", display: { held: true } }, DATES)],
    [pages[0][0], draw("cause-v5/DonorScreen", locale, { view: { ...open, state: "Frozen" }, isOwner: false, now: GIVE_NOW, refund: undefined, initialTab: "Proof" }, DATES)]])
    assert.equal(words(page).split(line).length - 1, 1, line);
  // Nor does the rest of an earlier cause's page call it escrow.
  for (const state of ["AwaitingProof", "Refundable"]) for (const campaign of [once(state), months(state), months(state, { currentStage: 1 }, PAID)])
    assert.doesNotMatch(v3(locale, { campaign, initialTab: "Proof" }), /escrow|ký quỹ|gross|\{\w+\}/i, state);
  // The stages, each with what was given to it (its cents add up to $564.78 too), and the first day of a photo only where one is still to come.
  const list = (card: string) => words(card.match(/<details.*?<\/details>/s)![0]);
  const from = (index: number) => t("Photos from {date}", { date: `[${CLOSES + 30 * DAY * index}]` });
  assert.equal(list(proofOf(locale, months("AwaitingProof", { currentStage: 1 }, PAID))).trim(), [t("See all {n} stages", { n: 3 }), "Month 1 meals $188.26", t("Paid"),
    "Month 2 meals $188.26", from(2), t("Awaiting proof"), "Month 3 meals $188.26", from(3), t("Waiting")].join(" "));
  assert.equal(list(proofOf(locale, months("Refundable"))).split(t("Refunds open")).length - 1, 3, "refunds are open for every stage not paid");
  // Stage 2 opened when stage 1 was paid, after its own day: its photo is due already, and stage 3 waits for stage 2 too.
  const late2 = (paidAt: number) => words(proofOf(locale, months("AwaitingProof", { currentStage: 1, lastReleaseAt: String(CLOSES + paidAt * DAY) }, PAID), { now: String(CLOSES + paidAt * DAY + 60) })).split(t("See all {n} stages", { n: 3 }))[1];
  assert.ok(!late2(65).includes(from(2)) && late2(65).includes(from(3)));
  assert.ok(!late2(95).includes(t("Photos from {date}", { date: "[" }).split("[")[0] + "["), "no day is known any more");
  // A stage nobody gave to gets no photo and no payout once donations closed, and nothing to refund.
  const short = (state: string, change: Record<string, unknown>, ...stages: Record<string, unknown>[]) => list(proofOf(locale, { ...months(state, change, ...stages), total: String(GIFTS[0]) }));
  const empty = { grossFunded: "0", organizerFee: "0", funded: "0" };
  assert.equal(short("Released", { currentStage: 0, escrow: "0" }, PAID, empty, empty).trim(), [t("See all {n} stages", { n: 3 }), "Month 1 meals $188.26", t("Paid"),
    "Month 2 meals $0.00", t("No money given"), "Month 3 meals $0.00", t("No money given")].join(" "));
  assert.equal(short("Refundable", { escrow: String(GIFTS[0]) }, {}, empty, empty).split(t("Refunds open")).length - 1, 1);
  assert.ok(!short("Funding", { escrow: String(GIFTS[0]) }, {}, empty, empty).includes(t("No money given")), "it can still be given to");
  // A paid stage whose organizer has not taken their fee yet says so (K14).
  assert.ok(list(proofOf(locale, months("AwaitingProof", { currentStage: 1, feeClaims: [null, null, null] }, PAID), { routeId: "v4-9" }))
    .includes(`$188.26 ${t("Includes the organizer's {amount} fee, not taken yet", { amount: "$9.41" })} ${t("Paid")}`));
});

// Production, 30 Dec 2026: "The organizer posts a photo by [nothing]" until the app woke, then the date came in.
for (const locale of LOCALES) test(`Proof: every date stands in the server's own HTML, in the viewer's zone, or keeps its place while that is unknown (${locale})`, () => {
  const drawn = (zone?: string) => [draw("CauseV2DetailScreen", locale, { routeId: "v3-9", contractId: `C${"A".repeat(55)}`, campaign: months("AwaitingProof"), now: "1799000000", asset: "USDC", initialTab: "Proof" }, {}, zone),
    draw("cause-v5/MoneyWent", locale, { view: giveView("open"), now: GIVE_NOW }, {}, zone)]
    .map(html => [...proofCard(html).matchAll(/<time([^>]*) dateTime="([^"]+)"([^>]*)>([^<]*)<\/time>/g)].map(([, before, at, after, text]) => ({ seconds: Date.parse(at) / 1000, text, hidden: /visibility:hidden/.test(before + after) })));
  // The next photo and the three stages; each withdrawal and each set of photos.
  const spelled = [{ withYear: true }, { withYear: false, withTime: true }];
  for (const zone of ["Asia/Jakarta", "America/New_York"]) drawn(zone).forEach((dates, which) => {
    assert.ok(dates.length >= 3, `${dates.length} dates`);
    for (const { seconds, text, hidden } of dates) {
      assert.equal(text, formatCauseDate(seconds, locale, { ...spelled[which], timeZone: zone }));
      assert.ok(text && !hidden);
    }
  });
  // Zone unknown: hidden, and the same text in every browser while it hydrates. Another text there and React keeps the
  // server's for good (suppressHydrationWarning), so the page showed the UTC day (found in review, 2 Jan 2027).
  const host = process.env.TZ;
  try {
    for (const zone of ["Asia/Jakarta", "America/New_York"]) {
      process.env.TZ = zone;
      assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, zone);
      drawn().forEach((dates, which) => { for (const { seconds, text, hidden } of dates) {
        assert.ok(hidden, "its place is kept, and no day of another zone is shown");
        assert.equal(text, formatCauseDate(seconds, locale, { ...spelled[which], timeZone: "UTC" }));
      } });
    }
  } finally { if (host === undefined) delete process.env.TZ; else process.env.TZ = host; }
});

for (const locale of LOCALES) test(`Proof: money that left the cause names the fees that came out with it (${locale})`, () => {
  const c = causeHistoryCopy(locale), both = (salapi: string, organizer: string) => c("Fees: Salapi 2% {salapi} · organizer {organizer}", { salapi, organizer });
  // The figures of v4-1 on Stellar Testnet. The history is read in the browser, so it is drawn here with what the page gave it.
  const paid = { ...stage, amount: "502200000", funded: "502200000", grossFunded: "540000000", vaultFee: "5400000", salapiFee: "5400000", organizerFee: "27000000", proofHash: HASH, released: true };
  const page = (changes: Record<string, unknown>, props: Record<string, unknown> = {}) => {
    let given: Record<string, unknown> | undefined;
    const item = { ...paid, ...changes }, campaign = { ...CAMPAIGN, escrow: String(BigInt(CAMPAIGN.total) - (item.released ? 540_000_000n : 0n)), stages: [item] };
    proofOf(locale, campaign, props, { "@/components/cause/CauseHistory": { default: (props: Record<string, unknown>) => { given = props; return null; } } });
    if (!item.released) { assert.ok(given!.items === undefined, "a photo alone is history to read too"); return ""; }
    return words(draw("cause/CauseHistory", locale, { ...given, items: causeStageHistory({ key: "v4", contractId: "C", campaign: campaign as never, operations: [], notes: new Map() }) }));
  };
  const fees = c("Fees: Salapi 2% {salapi}", { salapi: "" }).trim();
  assert.ok(page({}).includes(both("$1.08", "$2.70")), page({}));
  assert.ok(!page({ released: false }).includes(fees), "nothing left the cause yet");
  // The cause that held XLM names it, and says that a value is not known to someone whose money is USDC.
  const held = { asset: "XLM" };
  assert.ok(page({}, held).includes(both("1.08 XLM", "2.70 XLM")));
  const inDollars = page({}, { ...held, dollarsOnly: true });
  assert.ok(inDollars.includes(c("These fees can't be shown right now.")));
  assert.ok(!inDollars.includes(fees));
  // A fee worth less than half a cent is small, never nothing.
  const at = Math.floor(Date.now() / 1000), prices = (usd: number) => ({ updatedAt: at, prices: { usd, php: usd * 58, idr: usd * 16_000, vnd: usd * 25_000 } });
  const market = { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: { xlm: prices(.2), usdc: prices(1) } };
  const tiny = { funded: "9500000", vaultFee: "100000", salapiFee: "100000", organizerFee: "500000" };
  for (const dollarsOnly of [false, true]) assert.ok(page(tiny, { ...held, market, dollarsOnly }).includes(both("< $0.01", dollarsOnly ? "≈ $0.01" : "$0.01")));
  // Cause v5, every withdrawal of its own page.
  const view = giveView("open")!, money = words(proofOfV5(locale, view));
  assert.ok(view.withdrawals!.length > 0);
  assert.equal(money.split(fees).length - 1, view.withdrawals!.length);
  // One that Salapi stopped: the page never says the organizer's fee is gone while its refund card offers it.
  const back = c("Fees: Salapi 2% {salapi} · {organizer} back to donors", { salapi: "$1.07", organizer: "$2.69" });
  assert.ok(!money.includes(back));
  assert.ok(words(proofOfV5(locale, giveView("frozen-back"))).includes(back));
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
  assert.ok(v3(locale, { initialTab: "Proof", campaign: GAP }).includes(causeCopy(locale)("No photos or payments yet.")));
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
