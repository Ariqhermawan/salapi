import { expect, test, type Page } from "@playwright/test";
import { screenModules } from "./screen-modules";

// The organizer's real page in an empty document, with its sample money (lib/cause-v5-preview.ts): no server, wallet or
// network. `asked` is every action the page called.
const modules = screenModules(["components/cause-v5/ManageScreen", "components/I18nProvider", "lib/cause-v5-preview"], {
  "@stellar/stellar-sdk": "{ StrKey: { isValidEd25519PublicKey: () => true } }", "qr/decode.js": "{}",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
});

async function open(page: Page, state: string, change = "") {
  await page.setContent(`<div class="sl-app-frame" id="root"></div>`);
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
  expect(await asked(page)).toEqual([]);

  await card.getByRole("button", { name: "Send again" }).click();
  await review.getByRole("button", { name: /^Send \$[\d.]+ to Binance$/ }).click();
  await expect(card.getByText(/^Sent to Binance · /)).toBeVisible();
  await expect(review).toBeHidden();
  expect(await asked(page)).toEqual(["sendIncomeAgain"]);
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
