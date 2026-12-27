import { test, expect, type Page } from "@playwright/test";
import { causeV5RefundCopy } from "../lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "../lib/i18n/cause-v5-returns";
import { readyBar } from "./helpers";
import { screenModules } from "./screen-modules";

// A donor of a cause Salapi stopped: what the contract still held and their part of the withdrawal that never left the cause's
// own wallet are one amount, one review and one button, though they are two payments. The card alone, with the sample figures of
// the local preview ($14.3056789 and $5.8333334): no server, account or wallet.
const LOCALES = ["en", "tl", "id", "vi"] as const;
const modules = screenModules(["components/cause-v5/RefundCard", "lib/cause-v5-give-preview"], {
  "next/navigation": "{ useRouter: () => ({ push: path => { window.asked.push('go ' + path); }, refresh(){} }), usePathname: () => location.pathname }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "lib/ui/private-read": "{ keepActivityAfterWrite: async hash => { window.asked.push('activity ' + hash.slice(0, 4)); } }",
  "lib/ui/private-cache": "{ invalidateMoneyReads(){} }",
  "lib/passkey-approval": "{ usePasskeyCustody(){}, openPasskeyApproval: () => null, passkeyApprovalMessage: () => '' }",
  "@stellar/stellar-sdk": "{ StrKey: {} }",
});
/** `sample`: one of the preview's, `answers`: what the server's actions say instead. Every call is kept in `window.asked`. */
async function open(page: Page, locale: string, sample: string, answers = "") {
  page.on("pageerror", error => { throw error; });
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto("http://cause-v5.test/cause/v5-1");
  await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)}; window.asked = [];
    ${modules}
    const sample = require('@/lib/cause-v5-give-preview'), base = { ...sample.refundActions('${sample}'), ${answers} };
    const actions = Object.fromEntries(Object.entries(base).map(([name, act]) => [name, (...args) => { window.asked.push(name); return act(...args); }]));
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/RefundCard').default,
      { routeId: 'v5-1', stopped: true, quiet: false, status: sample.refundStatus('${sample}'), actions, onToast: text => { window.asked.push('toast'); } }));` });
}
const TIP_CUT = "The 2% Salapi took from a tip when you gave it does not come back.";
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: string[] }).asked);
const card = (page: Page) => page.getByTestId("cause-v5-refund");
async function confirm(page: Page) {
  await card(page).getByRole("button").click();
  await readyBar(page).getByRole("button").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("Take back counts only once its review could be read", async ({ page }) => {
  await open(page, "en", "frozen-back");
  await card(page).getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "Take back $20.13" }).click();
  expect(await asked(page)).toEqual(["prepareRefund"]);
  await readyBar(page).getByRole("button").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await asked(page)).toContain("confirmRefund");
});

for (const locale of LOCALES) test(`one amount, one review and one button take both payments back (${locale})`, async ({ page }) => {
  const r = causeV5RefundCopy(locale), b = causeV5ReturnsCopy(locale);
  await open(page, locale, "frozen-back");
  await expect(card(page)).toContainText("$20.13");
  await expect(card(page)).toContainText(b("Your part of the money that never reached the organizer."));
  // Only the contract's money has a last day.
  await expect(card(page)).toContainText(b("Take it by {date}. After that, {amount} of it goes to Salapi.", { amount: "$14.30" }).split("{date}")[1]);
  await card(page).getByRole("button").click();
  const review = page.getByRole("dialog");
  for (const figure of ["$12.3456789", "$1.96", "$5.8333334", "$20.1390123"]) await expect(review.getByText(figure, { exact: true })).toHaveCount(1);
  await expect(review).toContainText(b("It arrives in your Salapi wallet in USDC, in two payments."));
  await readyBar(page).getByRole("button", { name: r("Take back {amount}", { amount: "$20.13" }) }).click();
  await expect(card(page)).toContainText(r("{amount} is back in your wallet", { amount: "$14.3056789" }));
  await expect(card(page)).toContainText(r("{amount} is back in your wallet", { amount: "$5.8333334" }));
  await expect(card(page).getByRole("link", { name: r("See receipt") })).toHaveCount(2);
  expect((await asked(page)).filter(call => !/^activity/.test(call))).toEqual(["prepareRefund", "confirmRefund", "takeReturn", "refundStatus", "toast"]);
});

for (const locale of LOCALES) test(`tips that come back beside a gift, or beside a stopped withdrawal, say what was already taken from them (${locale})`, async ({ page }) => {
  for (const [sample, says] of [["frozen", true], ["frozen-back", true], ["frozen-backonly", false], ["closed", false]] as const) {
    await open(page, locale, sample);
    await expect(card(page).getByRole("button")).toBeVisible();
    await expect(card(page).getByText(causeV5RefundCopy(locale)(TIP_CUT))).toHaveCount(says ? 1 : 0);
    await page.unrouteAll();
  }
});

test("without anything left in the contract, their part of the stopped withdrawal is reviewed and taken alone", async ({ page }) => {
  await open(page, "en", "frozen-backonly");
  await expect(card(page)).toContainText("Your part of a withdrawal Salapi stopped before it reached the organizer.");
  await expect(card(page)).not.toContainText("Take it by");
  await card(page).getByRole("button").click();
  await expect(page.getByRole("dialog")).toContainText("in one payment");
  await readyBar(page).getByRole("button").click();
  await expect(card(page)).toContainText("$5.8333334 is back in your wallet");
  expect((await asked(page)).slice(0, 2)).toEqual(["takeReturn", "refundStatus"]);
});

test("a part Salapi can't cover the network fee for says so, and beside the contract's own payment never that nothing was sent", async ({ page }) => {
  const refused = "takeReturn: async () => ({ ok: false, code: 'network_fee' })", fee = "Salapi can't cover the network fee right now. Nothing was sent. Try again later.";
  await open(page, "en", "frozen-backonly", refused);
  await confirm(page);
  await expect(card(page)).toContainText(fee);
  await page.unrouteAll();
  await open(page, "en", "frozen-back", refused);
  await confirm(page);
  await expect(card(page)).toContainText("Your part of the stopped withdrawal is not sent yet.");
  await expect(card(page)).not.toContainText(fee);
});

test("when only the contract's payment lands, the card says which money is back and that the rest still waits, never that nothing was sent", async ({ page }) => {
  for (const answers of ["", "takeReturn: async () => ({ ok: false, code: 'unavailable' }),", "takeReturn: async () => { throw new Error('lost'); },"]) {
    await open(page, "en", "frozen-backbusy", answers);
    await confirm(page);
    await expect(card(page)).toContainText("$14.3056789 is back in your wallet");
    await expect(card(page)).toContainText("$5.83");
    await expect(card(page).getByRole("alert")).toHaveText("Your part of the stopped withdrawal is not sent yet. Try again in a minute.");
    await expect(card(page)).not.toContainText(/nothing was sent/i);
    await page.unrouteAll();
  }
});

test("a review the donor has to look at again stops there: their part of the stopped withdrawal is not asked for", async ({ page }) => {
  await open(page, "en", "frozen-back", "confirmRefund: async () => ({ ok: false, code: 'expired' }),");
  await confirm(page);
  await expect(card(page).getByRole("alert")).toContainText("Nothing was sent");
  expect(await asked(page)).not.toContain("takeReturn");
});

for (const locale of LOCALES) test(`when Salapi can't make the contract's payment now, their part of the stopped withdrawal is taken alone (${locale})`, async ({ page }) => {
  const r = causeV5RefundCopy(locale), some = causeV5ReturnsCopy(locale)("Only part of your refund was sent. The rest is still here for you. Try again later.");
  const still = async () => {
    await expect(card(page)).toContainText(r("{amount} is back in your wallet", { amount: "$5.8333334" }));
    await expect(card(page)).toContainText("$14.30");
    await expect(card(page).getByRole("alert")).toHaveText(some);
  };
  // Refused at the review: only what can be paid is reviewed, and it says that the rest is not in it.
  await open(page, locale, "frozen-backfee");
  await card(page).getByRole("button").click();
  const review = page.getByRole("dialog");
  await expect(review.getByRole("status")).toHaveText(causeV5ReturnsCopy(locale)("Only this part can be sent right now. The rest stays here for you."));
  await expect(review).not.toContainText("$12.3456789");
  await expect(review).toContainText(r("It arrives in your Salapi wallet in USDC, in one payment."));
  await readyBar(page).getByRole("button", { name: r("Take back {amount}", { amount: "$5.83" }) }).click();
  await still();
  expect(await asked(page)).not.toContain("confirmRefund");
  await page.unrouteAll();
  // Refused after it.
  await open(page, locale, "frozen-back", "confirmRefund: async () => ({ ok: false, code: 'unavailable' }),");
  await confirm(page);
  await still();
});

test("a contract that refuses for good, or figures that can't be read again, open no review of the part alone", async ({ page }) => {
  for (const answers of ["prepareRefund: async () => ({ ok: false, code: 'no_trustline' }),",
    "prepareRefund: async () => ({ ok: false, code: 'unavailable' }), refundStatus: async () => ({ ok: false, code: 'unavailable' }),"]) {
    await open(page, "en", "frozen-back", answers);
    await card(page).getByRole("button").click();
    await expect(card(page).getByRole("alert")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await asked(page)).not.toContain("takeReturn");
    await page.unrouteAll();
  }
});

for (const locale of LOCALES) test(`while one of the two payments is confirming, the other one can be taken (${locale})`, async ({ page }) => {
  const r = causeV5RefundCopy(locale), wait = causeV5ReturnsCopy(locale)("Another payment to you here is still confirming. It can take a minute, and it is never paid twice.");
  const take = (amount: string) => readyBar(page).getByRole("button", { name: r("Take back {amount}", { amount }) });
  // The contract's refund is on its way: their part of the stopped withdrawal is offered alone.
  await open(page, locale, "frozen-backrefund");
  await expect(card(page).getByRole("status")).toHaveText(wait);
  await expect(card(page)).toContainText("$5.83");
  await expect(card(page).getByRole("button")).toHaveCount(2);
  await card(page).getByRole("button").first().click();
  await expect(page.getByRole("dialog")).not.toContainText("$12.3456789");
  await take("$5.83").click();
  await expect(card(page)).toContainText(r("{amount} is back in your wallet", { amount: "$5.8333334" }));
  // What is left is only waited for, beside what landed.
  await expect(card(page)).toContainText(r("Your refund is confirming"));
  expect((await asked(page)).filter(call => !/^activity/.test(call))).toEqual(["takeReturn", "refundStatus", "toast"]);
  await page.unrouteAll();
  // And the other way round.
  await open(page, locale, "frozen-backsent");
  await expect(card(page).getByRole("status")).toHaveText(wait);
  await expect(card(page)).toContainText("$14.30");
  await card(page).getByRole("button").first().click();
  await expect(page.getByRole("dialog")).not.toContainText("$5.8333334");
  await take("$14.30").click();
  await expect(card(page)).toContainText(r("{amount} is back in your wallet", { amount: "$14.3056789" }));
  await expect(card(page)).toContainText(r("Your refund is confirming"));
  expect(await asked(page)).not.toContain("takeReturn");
  await card(page).getByRole("button").click();
  await expect.poll(async () => (await asked(page)).filter(call => call === "refundStatus").length).toBe(2);
});

test("a refund that turns out to be on its way when they ask is never offered again, and does not hold their part back", async ({ page }) => {
  const sent = "refundStatus: async () => sample.refundStatus('frozen-backrefund'),";
  for (const code of ["refund_checking", "unavailable"]) {
    await open(page, "en", "frozen-back", `${sent} prepareRefund: async () => ({ ok: false, code: '${code}' }),`);
    await card(page).getByRole("button").click();
    if (code === "refund_checking") { await expect(card(page).getByRole("status")).toBeVisible(); await card(page).getByRole("button").first().click(); }
    await expect(page.getByRole("dialog").getByRole("button", { name: "Take back $5.83" })).toBeVisible();
    await expect(page.getByRole("dialog")).not.toContainText("$12.3456789");
    await page.unrouteAll();
  }
});

test("after the contract's payment fails, the card says of the other one only what is known", async ({ page }) => {
  const failed = "confirmRefund: async () => ({ ok: false, code: 'unavailable' }),", lost = "takeReturn: async () => { throw new Error('lost'); },";
  const sent = "takeReturn: async () => ({ ok: true, back: sample.refundStatus('frozen-backsent').back }),";
  const reads = (status: string) => `refundStatus: async () => (${status}),`, back = (name: string) => `{ ...sample.refundStatus('frozen-back'), back: sample.refundStatus('${name}').back }`;
  const some = "Only part of your refund was sent. The rest is still here for you. Try again later.", waits = "Your part of the stopped withdrawal is not sent yet. Try again in a minute.";
  const confirming = "Another payment to you here is still confirming. It can take a minute, and it is never paid twice.", cant = "Your refund can't be read right now.";
  for (const [answers, says, alert] of [
    // Still confirming: neither "part of it was sent" nor "not sent" is known.
    [sent + reads(back("frozen-backsent")), confirming, null],
    [lost + reads(back("frozen-backsent")), confirming, null],
    [lost + reads("{ ok: false, code: 'unavailable' }"), cant, null],
    // The saved part answers for a reply that never came, and for a payment that did not land after all.
    [lost + reads(back("frozen-backdone")), "$5.8333334 is back in your wallet", some],
    [sent + reads(back("frozen-back")), "$20.13", waits],
    // Refused, so not sent, also when it can't be read afterwards.
    ["takeReturn: async () => ({ ok: false, code: 'unavailable' })," + reads(back("frozen-backunread")), "There may be more for you here", waits],
  ] as const) {
    await open(page, "en", "frozen-back", failed + answers);
    await confirm(page);
    await expect(card(page)).toContainText(says);
    if (alert) await expect(card(page).getByRole("alert")).toHaveText(alert); else await expect(card(page).getByRole("alert")).toHaveCount(0);
    if (says !== cant) await expect(card(page).getByRole("button", { name: "Review refund" })).toBeEnabled();
    expect((await asked(page)).includes("toast")).toBe(alert === some);
    await page.unrouteAll();
  }
});

test("while the contract's refund is confirming, a part that can't be read is still told", async ({ page }) => {
  await open(page, "en", "frozen-backunread", "refundStatus: async () => ({ ...sample.refundStatus('frozen-backrefund'), back: 'unavailable' }),");
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expect(card(page)).toContainText("Your refund is confirming");
  await expect(card(page)).toContainText("There may be more for you here");
  await expect(card(page)).toContainText("still confirming. It can take a minute, and it is never paid twice.");
  await expect(card(page)).not.toContainText("Nothing more to do");
  await expect(card(page).getByRole("button")).toHaveText("Check status");
});

test("a tap on one of the card's two buttons shows as work on that one only, and holds the other", async ({ page }) => {
  for (const [tapped, working, other] of [["Review refund", "Review refund", "Check status"], ["Check status", "Checking…", "Review refund"]]) {
    await open(page, "en", "frozen-backsent", "prepareRefund: () => new Promise(() => {}), refundStatus: () => new Promise(() => {}),");
    await card(page).getByRole("button", { name: tapped }).click();
    await expect(card(page).getByRole("button", { name: working })).toHaveAttribute("aria-busy", "true");
    await expect(card(page).getByRole("button", { name: other })).toBeDisabled();
    await expect(card(page).getByRole("button", { name: other })).not.toHaveAttribute("aria-busy");
    await page.unrouteAll();
  }
});

test("while it is on its way, or can't be read, nothing is offered as if it were known", async ({ page }) => {
  await open(page, "en", "frozen-backwait");
  await expect(card(page)).toContainText("Your refund is confirming");
  await expect(card(page).getByRole("button")).toHaveText("Check status");
  await open(page, "en", "frozen-backunread");
  await expect(card(page)).toContainText("There may be more for you here");
  await expect(card(page).getByRole("button")).toHaveText("Try again");
});

// Phone check, 25 Dec 2026: on a closed or stopped cause the bar held only Save and Share, and the way to the money was two
// swipes down. The cause's own page, with the real card and the real bar.
const causePage = screenModules(["components/cause-v5/DonorScreen", "lib/cause-v5-give-preview"], {
  "next/navigation": "{ useRouter: (router => () => router)({ replace(){}, push(){}, prefetch(){}, refresh(){ window.refreshes = (window.refreshes ?? 0) + 1; } }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false, WebColumn: ({ children }) => children }",
  "components/cause/CauseDonorComments": "{ __esModule: true, default: () => null, CauseRowComment: () => null, useCauseRowComments: () => ({ byHash: new Map(), standing: { own: [], free: [] }, reload: async () => {} }) }",
  "app/cause-v1-actions": "{ causeV1SignedInState: async () => ({ signedIn: false }) }",
  "components/screens/CauseV1DetailScreen": "{ CauseV1ReportSheet: () => null, submitCauseV1Report(){} }",
  "components/ui/CauseOrganizerRow": "{ __esModule: true, default: () => null }", "components/cause/CausePartner": "{ __esModule: true, default: () => null }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => value, MONEY_SLOT: {}, MoneyLine: ({ value }) => value }",
  "components/cause/CauseScreens": "{ loadDonateScreen(){} }",
  "lib/ui/useSavedCauses": "{ useSavedCauses: () => ({ status: 'ready', ids: [], pending: null, toggle(){}, retry(){} }) }",
  "lib/ui/session-owner": "{ sessionOwnerId: async () => null }", "lib/ui/private-read": "{ keepActivityAfterWrite: async () => {} }", "lib/ui/private-cache": "{ invalidateMoneyReads(){} }",
  "lib/passkey-approval": "{ usePasskeyCustody(){}, openPasskeyApproval: () => null, passkeyApprovalMessage: () => '' }", "@stellar/stellar-sdk": "{ StrKey: {} }",
});
for (const locale of LOCALES) test(`money to take back stands in the cause page's bar until it is taken, and a tap on it goes to its card (${locale})`, async ({ page }) => {
  const r = causeV5RefundCopy(locale);
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  const show = async (sample: string) => {
    await page.goto("http://cause-v5.test/cause/v5-1");
    await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)};
      ${causePage}
      const sample = require('@/lib/cause-v5-give-preview');
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/DonorScreen').default,
        { view: sample.giveView('${sample}'), isOwner: false, now: sample.GIVE_NOW, refund: ${sample ? `{ status: sample.refundStatus('${sample}'), actions: sample.refundActions('${sample}') }` : "undefined"} }));` });
  };
  const bar = page.locator(".ctaBar");
  for (const [sample, amount] of [["closed", "$12.09"], ["frozen-back", "$20.13"]]) {
    await show(sample);
    await bar.getByRole("button", { name: r("Take back {amount}", { amount }) }).click();
    const review = card(page).getByRole("button", { name: r("Review refund") });
    await expect(review).toBeFocused();
    await expect(review).toBeInViewport();
    await review.click();
    await readyBar(page).getByRole("button").click();
    await expect(card(page)).toContainText(r("Refund confirmed"));
    await expect(bar.getByRole("button")).toHaveCount(2);
  }
  // Nothing of theirs, or not known: the bar says nothing of a refund.
  for (const sample of ["closed-none", "closed-checking", "closed-guest", "closed-unread", "closed-done"]) {
    await show(sample);
    await expect(bar.getByRole("button"), sample).toHaveCount(2);
  }
  await show("");
  await expect(bar.getByTestId("cause-v5-donate")).toBeVisible();
});

// 27 Dec 2026: the popup fetches this page before it is tapped, so refunds can open in between.
test("refunds that opened after the page was fetched ask the server once, and the way to the money then stands in the bar", async ({ page }) => {
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto("http://cause-v5.test/cause/v5-1");
  await page.addScriptTag({ content: `window.locale = "en";
    ${causePage}
    const sample = require('@/lib/cause-v5-give-preview'), stopped = sample.giveView('frozen-back'), before = { ...sample.giveView(''), routeId: stopped.routeId };
    window.fetch = async () => new Response(JSON.stringify({ ok: true, cause: { ...stopped, page: stopped.page ?? before.page, withdrawals: stopped.withdrawals ?? [], proofs: stopped.proofs ?? [], gifts: stopped.gifts ?? [] } }));
    const root = require('react-dom/client').createRoot(document.getElementById('root')), Page = require('@/components/cause-v5/DonorScreen').default;
    window.show = answered => root.render(require('react').createElement(Page, { view: answered ? stopped : before, isOwner: false, now: sample.GIVE_NOW,
      refund: answered ? { status: sample.refundStatus('frozen-back'), actions: sample.refundActions('frozen-back') } : undefined }));
    window.show(false);` });
  await expect.poll(() => page.evaluate(() => (window as unknown as { refreshes?: number }).refreshes)).toBe(1);
  await page.evaluate(() => (window as unknown as { show(answered: boolean): void }).show(true));
  await expect(page.locator(".ctaBar").getByRole("button", { name: "Take back $20.13" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { refreshes?: number }).refreshes), "asked once").toBe(1);
});

test("the last day to take money back is a whole day before the limit, and every language counts that day", async ({ page }) => {
  // The sample's limit is 20 Dec 2027, 05:00 UTC: money taken on the evening of the 20th would be too late.
  for (const locale of LOCALES) {
    await open(page, locale, "closed");
    await expect(card(page)).toContainText(/\b19\b[^.]*2027/);
    await expect(card(page)).not.toContainText(/\b20\b[^.]*2027/);
    await expect(card(page)).toContainText({ en: "by 19", tl: "hanggang", id: "paling lambat", vi: "chậm nhất là" }[locale]);
    await page.unrouteAll();
  }
});
