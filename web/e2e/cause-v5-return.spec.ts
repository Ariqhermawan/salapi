import { test, expect, type Page } from "@playwright/test";
import { causeV5RefundCopy } from "../lib/i18n/cause-v5-refund";
import { causeV5ReturnsCopy } from "../lib/i18n/cause-v5-returns";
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
  await page.getByRole("dialog").getByRole("button").last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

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
  await review.getByRole("button", { name: r("Take back {amount}", { amount: "$20.13" }) }).click();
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
  await page.getByRole("dialog").getByRole("button").last().click();
  await expect(card(page)).toContainText("$5.8333334 is back in your wallet");
  expect((await asked(page)).slice(0, 2)).toEqual(["takeReturn", "refundStatus"]);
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
  await review.getByRole("button", { name: r("Take back {amount}", { amount: "$5.83" }) }).click();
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

test("while it is on its way, or can't be read, nothing is offered as if it were known", async ({ page }) => {
  await open(page, "en", "frozen-backwait");
  await expect(card(page)).toContainText("Your refund is confirming");
  await expect(card(page).getByRole("button")).toHaveText("Check status");
  await open(page, "en", "frozen-backunread");
  await expect(card(page)).toContainText("There may be more for you here");
  await expect(card(page).getByRole("button")).toHaveText("Try again");
});
