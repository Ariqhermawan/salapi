import { expect, test, type Page } from "@playwright/test";
import { readySheet } from "./helpers";
import { screenModules } from "./screen-modules";

// The organizer's real page in an empty document, with its sample money (lib/cause-v5-preview.ts): no server, wallet or
// network. `asked` is every action the page called.
const modules = screenModules(["components/cause-v5/ManageScreen", "components/I18nProvider", "lib/cause-v5-preview"], {
  "@stellar/stellar-sdk": "{ StrKey: { isValidEd25519PublicKey: () => true } }", "qr/decode.js": "{}",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
});

async function open(page: Page, state: string, change = "") {
  await page.setContent(`<div class="sl-app-frame"><div id="root"></div><div id="phone-layer"></div></div>`);
  await page.addScriptTag({ content: `${modules}
    const { previewActions, previewView } = require('lib/cause-v5-preview');
    window.asked = [];
    const books = previewActions('${state}', 'mainnet'), view = previewView('${state}', 'mainnet');
    const actions = Object.fromEntries(Object.entries(books).map(([name, call]) => [name, (...input) => { asked.push(name); return call(...input); }]));
    ${change}
    const { createElement } = require('react');
    require('react-dom/client').createRoot(document.getElementById('root')).render(
      createElement(require('components/I18nProvider').I18nProvider, null, createElement(require('components/cause-v5/ManageScreen').default, { view, actions })));` });
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: string[] }).asked);

test("Send again asks first: the organizer may already have sent that money from Home", async ({ page }) => {
  await open(page, "income-not-sent");
  const card = page.getByRole("region", { name: "Fee and tips" }), review = page.getByRole("dialog", { name: "Send fee and tips to Binance" });
  await expect(card.getByText("went to your Personal wallet. Salapi has not sent it on to Binance. If you already sent it yourself, choose Keep it in Personal.")).toBeVisible();
  await expect(card.getByText(/^Address G.+ · memo \d+$/)).toBeVisible();
  await card.getByRole("button", { name: "Send again" }).click();
  await expect(review.getByText("If you already sent it to Binance yourself, this sends it a second time.")).toBeVisible();
  await review.getByRole("button", { name: "Close" }).click();
  await expect(review).toBeHidden();
  expect(await asked(page), "opening it only asks for the review").toEqual(["prepareIncomeAgain"]);

  await card.getByRole("button", { name: "Send again" }).click();
  await readySheet(page).getByRole("button", { name: /^Send \$[\d.]+ to Binance$/ }).click();
  await expect(card.getByText(/^Sent to Binance · /)).toBeVisible();
  await expect(review).toBeHidden();
  expect(await asked(page)).toEqual(["prepareIncomeAgain", "prepareIncomeAgain", "confirmIncomeAgain"]);
});

// Both cards of money that waits: a withdrawal in the cause's own wallet, and the fee and tips in Personal.
for (const { state, title, prepare, confirm, sent } of [
  { state: "not-sent", title: "Check before you send", prepare: "prepareSendAgain", confirm: "confirmSendAgain", sent: "Do you see" },
  { state: "income-not-sent", title: "Send fee and tips to Binance", prepare: "prepareIncomeAgain", confirm: "confirmIncomeAgain", sent: "Sent to Binance" },
]) {
  test(`Send again shows the server's review, and nothing of the page's own: ${state}`, async ({ page }) => {
    // The page was read a while ago; the review says what is saved now.
    await open(page, state, `const ask = actions.${prepare};
      actions.${prepare} = async id => ({ ...await ask(id), intentId: 'review-1', amountUnits: '123456789', memo: '4242', address: 'G' + 'B'.repeat(51) + 'WXYZ' });
      const pay = actions.${confirm}; actions.${confirm} = id => { asked.push(id); return pay(${state === "not-sent" ? "view.withdrawals[0].id" : "id"}); };`);
    const review = page.getByRole("dialog", { name: title });
    await page.getByRole("button", { name: "Send again" }).click();
    for (const figure of ["$12.34", "4242", /WXYZ$/]) await expect(review.getByText(figure).last()).toBeVisible();
    await expect(review.getByText(/^It can't be reversed\. You can send this until \d/)).toBeVisible();
    await readySheet(page).getByRole("button", { name: "Send $12.34 to Binance" }).click();
    await expect(review).toBeHidden();
    await expect(page.getByText(sent).first()).toBeVisible();
    expect(await asked(page)).toEqual([prepare, "review-1", confirm]);
  });

  test(`a review of Send again left open for two minutes says so, and only a new one can be sent: ${state}`, async ({ page }) => {
    await page.clock.install();
    await open(page, state);
    const review = page.getByRole("dialog", { name: title }), send = review.getByRole("button", { name: /^Send \$/ });
    await page.getByRole("button", { name: "Send again" }).click();
    await page.clock.runFor(1_000);
    await expect(send).toBeVisible();
    await page.clock.runFor(120_000);
    await expect(review.getByRole("alert")).toHaveText("This took too long, so nothing was sent. Check it and try again.");
    await expect(send).toHaveCount(0);
    await review.getByRole("button", { name: "Try again" }).click();
    await page.clock.runFor(1_000);
    await expect(review.getByRole("alert")).toHaveCount(0);
    await send.click();
    await page.clock.runFor(1_000);
    await expect(page.getByText(sent).first()).toBeVisible();
    expect((await asked(page)).filter(name => name !== "reconcile")).toEqual([prepare, prepare, confirm]);
  });

  test(`a review the server refuses is not sent again by itself: ${state}`, async ({ page }) => {
    await open(page, state, `actions.${confirm} = async () => { asked.push('${confirm}'); return { ok: false, code: 'expired', view }; };`);
    const review = page.getByRole("dialog", { name: title });
    await page.getByRole("button", { name: "Send again" }).click();
    await readySheet(page).getByRole("button", { name: /^Send \$/ }).click();
    await expect(review.getByRole("alert")).toHaveText("This took too long, so nothing was sent. Check it and try again.");
    await expect(review.getByRole("button", { name: "Try again" })).toBeVisible();
    expect(await asked(page)).toEqual([prepare, confirm]);
  });
}

// Reports or records that can't be read say nothing of the money, so neither does the card: the answer keeps its own words.
for (const { state, unread } of [
  { state: "not-sent", unread: "{ ...view, can: { ...view.can, send: { allowed: false, reason: 'unavailable' } } }" },
  { state: "income-not-sent", unread: "{ ...view, income: { ...view.income, last: { ...view.income.last, again: { allowed: false, reason: 'unavailable' } } } }" },
]) for (const step of ["prepare", "confirm"])
  test(`when Stellar can't be read, Send again says so: ${state}, ${step}`, async ({ page }) => {
    await open(page, state, `actions.${step}${state === "not-sent" ? "SendAgain" : "IncomeAgain"} = async () => ({ ok: false, code: 'unavailable', view: ${unread} });`);
    await page.getByRole("button", { name: "Send again" }).click();
    if (step === "confirm") await readySheet(page).getByRole("button", { name: /^Send \$/ }).click();
    await expect(page.getByRole("alert")).toHaveText("Stellar can't be checked right now. Nothing was sent. Try again in a moment.");
    await expect(page.getByRole("button", { name: "Send again" })).toBeEnabled();
  });

test("a payment nobody can tell the outcome of yet is not taken for one that worked", async ({ page }) => {
  await open(page, "income-not-sent", "actions.confirmIncomeAgain = async () => ({ ok: false, code: 'checking', view: { ...view, income: { ...view.income, recordsAvailable: false, last: null } } });");
  await page.getByRole("button", { name: "Send again" }).click();
  await readySheet(page).getByRole("button", { name: /^Send \$/ }).click();
  await expect(page.getByRole("alert")).toHaveText("We lost the connection, so we don't know yet if this worked. Wait a moment, then check this page again.");
});

test("a review that comes late opens over no other sheet, and while a new one is asked for its own stays", async ({ page }) => {
  await open(page, "income-not-sent", `const ask = actions.prepareIncomeAgain;
    actions.prepareIncomeAgain = id => new Promise(resolve => { window.answer = () => ask(id).then(resolve); });
    actions.confirmIncomeAgain = async () => ({ ok: false, code: 'expired', view });`);
  const answer = () => page.evaluate(() => (window as unknown as { answer: () => Promise<void> }).answer());
  const review = page.getByRole("dialog", { name: "Send fee and tips to Binance" }), how = page.getByRole("dialog", { name: "How your fee and tips open" });
  await page.getByRole("button", { name: "Send again" }).click();
  await page.getByRole("button", { name: "How your fee and tips open" }).click();
  await answer();
  await expect(page.locator("button", { hasText: "Send again" })).toBeEnabled();
  await expect(how).toBeVisible();
  await expect(review).toBeHidden();
  await readySheet(page).getByRole("button", { name: "Got it" }).click();

  await page.getByRole("button", { name: "Send again" }).click();
  await answer();
  await readySheet(page).getByRole("button", { name: /^Send \$/ }).click();
  await review.getByRole("button", { name: "Try again" }).click();
  await expect(review.getByRole("button", { name: "Close" })).toBeDisabled();
  await answer();
  await expect(review.getByRole("button", { name: "Close" })).toBeEnabled();
  await expect(review.getByRole("button", { name: /^Send \$/ })).toBeVisible();
});

test("the donations card says why the payment after a withdrawal was refused", async ({ page }) => {
  await open(page, "not-sent", "view.withdrawals[0].refused = 'network_fee';");
  const card = page.getByRole("region", { name: "This cause's donations" });
  await expect(card.getByText("Not sent to Binance yet")).toBeVisible();
  await expect(card.getByRole("status")).toHaveText("The network fee is too high right now. Nothing was sent. Try again later.");
  await expect(card.getByRole("button", { name: "Send again" })).toBeVisible();
});

test("the card says why the payment after the claim was refused", async ({ page }) => {
  await open(page, "income-refused");
  const card = page.getByRole("region", { name: "Fee and tips" });
  await expect(card.getByText("The network fee is too high right now. Nothing was sent. Try again later.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Send again" })).toBeVisible();
});

test("the card says it when a claim's amount can't be read any more, and nothing will be sent on", async ({ page }) => {
  await open(page, "income-unknown-amount");
  const card = page.getByRole("region", { name: "Fee and tips" });
  await expect(card.getByText("we couldn't read the exact amount, so Salapi won't send them on to Binance.")).toBeVisible();
  await expect(card.getByRole("button", { name: "Send again" })).toHaveCount(0);
});

for (const [reason, says] of [["address_not_confirmed", "You withdraw to a different address now"], ["passkey_wallet", "Your wallet uses a passkey now"],
  ["withdrawal_in_flight", "once your last withdrawal has arrived"], ["frozen", "Salapi stopped this cause"]] as const)
  test(`money that can't go on says why and stays in Personal: ${reason}`, async ({ page }) => {
    await open(page, "income-not-sent", `view.income.last.again = { allowed: false, reason: '${reason}' };`);
    const card = page.getByRole("region", { name: "Fee and tips" });
    await expect(card.getByText(says)).toBeVisible();
    await expect(card.getByRole("button", { name: "Send again" })).toHaveCount(0);
    await card.getByRole("button", { name: "Keep it in Personal" }).click();
    await expect(card.getByText("Salapi has not sent it on to")).toHaveCount(0);
    expect(await asked(page)).toEqual(["keepIncome"]);
  });

for (const [reason, says] of [["frozen", "Salapi stopped this cause, so this can only move to your Personal wallet."],
  ["under_review", "Salapi is checking this cause. For now this can only move to your Personal wallet."]] as const)
  test(`fee and tips that can only move to Personal say why: ${reason}`, async ({ page }) => {
    await open(page, "income-reviewing", `view.income.can = { allowed: false, reason: '${reason}' };`);
    const card = page.getByRole("region", { name: "Fee and tips" });
    await expect(card.getByText(says)).toBeVisible();
    await expect(card.getByRole("button", { name: /^Send to / })).toHaveCount(0);
  });

test("sends that can't be read are not called moved to Personal, and the page keeps asking", async ({ page }) => {
  await open(page, "income-unread");
  const card = page.getByRole("region", { name: "Fee and tips" });
  await expect(card.getByText("We can't load where your fee and tips went right now.")).toBeVisible();
  await expect(card.getByText("Moved to Personal")).toHaveCount(0);
  await expect.poll(() => asked(page), { timeout: 8_000 }).toContain("reconcile");
});
