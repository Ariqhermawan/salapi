import { expect, test, type Page } from "@playwright/test";
import { walletText } from "../lib/i18n/wallet-parity";
import { moneyText } from "../lib/i18n/revamp-money";
import { disasterVaultCopy } from "../lib/i18n/disaster-vault";
import { causeCopy } from "../lib/i18n/cause-v42";
import { balanceText } from "../lib/i18n/insufficient-balance";
import { untilSettled } from "./helpers";
import { moneyLine } from "./money-line";

// The same spendable-balance rule on Send (/send), Disaster Vault contribute (/vault/contribute) and Cause v2 donate
// (the cause harness's amount step), in Tagalog. The balance is set with the dev/CI harness cookie `salapi_e2e_balance`
// ("<native>:<reserve>" stroops, lib/server/e2eHarness) and the XLM quote is $0.25:
//   funded: 21 XLM held, 1 XLM reserve, 20 XLM ($5.00) spendable;  under: 2 XLM ($0.50) spendable.
// Before Review the screens leave a 0.1 XLM ceiling for the network fee, so 19.90 XLM ($4.97, floored) can be typed.
// $2 fits; $5 (20 XLM) fits alone but not with the fee; $10 (40 XLM) is more than the wallet holds; $5.10 (20.4 XLM)
// is held but kept by the reserve.
const local = (baseURL: string | undefined) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname);
const locale = "tl" as const;
const limit = "$4.97 (≈ 19.90 XLM)";
const feeLine = balanceText(locale, "With the Stellar network fee of up to {fee} XLM, you can use up to {limit}.", { fee: "0.10", limit });
const reserveLine = balanceText(locale, "Stellar keeps {reserve} XLM in your wallet as a minimum reserve, so you can use up to {limit}.", { reserve: "1.00", limit });

const BALANCES = { funded: "210000000:10000000", under: "30000000:10000000" } as const;

async function open(page: Page, path: string, balance: keyof typeof BALANCES = "funded") {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: BALANCES[balance], url: process.env.E2E_BASE_URL ?? "http://localhost:4747" }]);
  await page.route("**/api/market-prices", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.25, php: 14.5, idr: 4000, vnd: 6375 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const settled = untilSettled(page);
  await page.goto(path);
  // Type only once the screen is hydrated, so the value is not reset by hydration.
  await settled();
}

test.beforeEach(async ({ context, baseURL }) => {
  test.skip(!local(baseURL), "The balance harnesses are development and E2E only");
  await context.addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
});

test("Send: a fitting amount, more than the balance, the reserve, and under $1", async ({ page }) => {
  await open(page, "/send");
  const amount = page.locator("#send-amount");
  const line = page.locator("[data-shortfall]");
  await amount.fill("2");
  await expect(line).toHaveCount(0);

  await amount.fill("10");
  await expect(line).toHaveAttribute("data-shortfall", "balance");
  await expect(line).toHaveText(walletText(locale, "More than your balance of {amount}.", { amount: limit }));
  await expect(page.getByRole("button", { name: moneyText(locale, "Add money"), exact: true })).toBeVisible();
  await expect(page.locator("[data-wallet-cta] button")).toBeDisabled();
  // Quick amounts above what fits with the fee are off: $5 is the whole spendable balance, so it is off too.
  await expect(page.getByRole("button", { name: "$10", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$5", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$2", exact: true })).toBeEnabled();
  await expect.poll(moneyLine(page, "$4.97")).toBe(walletText(locale, "Available {amount}", { amount: "$4.97" }));

  // The amount alone fits; with the network fee it does not, and the line says the fee, never "up to $5.00".
  await amount.fill("5");
  await expect(line).toHaveAttribute("data-shortfall", "fee");
  await expect(line).toHaveText(feeLine);
  await expect(page.locator("[data-wallet-cta] button")).toBeDisabled();

  await amount.fill("5.10");
  await expect(line).toHaveAttribute("data-shortfall", "reserve");
  await expect(line).toHaveText(reserveLine);
  await expect(page.locator("[data-wallet-cta] button")).toBeDisabled();

  await open(page, "/send", "under");
  await expect(page.getByRole("heading", { name: moneyText(locale, "Your balance is under $1") })).toBeVisible();
  await expect(page.locator("[data-wallet-cta] button")).toHaveText(new RegExp(moneyText(locale, "Add money")));
});

test("Vault contribute: a fitting amount, more than the balance, the reserve, and under $1", async ({ page }) => {
  const copy = disasterVaultCopy(locale);
  await open(page, "/vault/contribute");
  const amount = page.locator("#disaster-contribution");
  const line = page.locator("[data-shortfall]");
  await amount.fill("2");
  await expect(line).toHaveCount(0);

  await amount.fill("10");
  await expect(line).toHaveAttribute("data-shortfall", "balance");
  await expect(line).toHaveText(copy("That is more than your Salapi balance of {amount}.").replace("{amount}", limit));
  await expect(page.getByRole("button", { name: copy("Add money"), exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "$10", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$5", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$2", exact: true })).toBeEnabled();

  await amount.fill("5");
  await expect(line).toHaveAttribute("data-shortfall", "fee");
  await expect(line).toHaveText(feeLine);

  await amount.fill("5.10");
  await expect(line).toHaveAttribute("data-shortfall", "reserve");
  await expect(line).toHaveText(reserveLine);

  await open(page, "/vault/contribute", "under");
  await expect(page.getByRole("heading", { name: copy("Your balance is under $1") })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(copy("Add money")) })).toBeVisible();
});

test("Cause v2 donate: a fitting amount, more than the balance, the reserve, and under $1", async ({ page }) => {
  const t = causeCopy(locale);
  const line = page.locator("[data-shortfall]");
  await open(page, "/qa-cause-v1-detail?surface=donate&amount=2");
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveValue("2");
  await expect(line).toHaveCount(0);

  await open(page, "/qa-cause-v1-detail?surface=donate&amount=10");
  await expect(line).toHaveAttribute("data-shortfall", "balance");
  await expect(line).toHaveText(t("That is more than your Salapi balance of {balance}.", { balance: limit }));
  await expect(page.getByRole("button", { name: t("Add money"), exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
  await expect(page.getByRole("button", { name: "$10", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$5", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "$2", exact: true })).toBeEnabled();

  await open(page, "/qa-cause-v1-detail?surface=donate&amount=5");
  await expect(line).toHaveAttribute("data-shortfall", "fee");
  await expect(line).toHaveText(feeLine);

  await open(page, "/qa-cause-v1-detail?surface=donate&amount=5.10");
  await expect(line).toHaveAttribute("data-shortfall", "reserve");
  await expect(line).toHaveText(reserveLine);

  await open(page, "/qa-cause-v1-detail?surface=donate", "under");
  await expect(page.getByTestId("cause-v2-low-balance")).toContainText(t("Your balance is under $1"));
});
