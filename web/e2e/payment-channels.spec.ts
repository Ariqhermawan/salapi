import { test, expect } from "@playwright/test";
import { collectCspViolations } from "./helpers";

// Read-only checks for the prototype payment choices. Hosted checkout and
// bank payout are intentionally disconnected on the production app.
test("top-up providers remain visible and disabled until checkout is connected", async ({ page }) => {
  const csp = collectCspViolations(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));

  await page.goto("/topup?method=provider&cur=idr", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "IDR", exact: true })).toHaveAttribute("aria-selected", "true");
  for (const name of [/QRIS/, /Virtual account/, /Debit or credit card/]) {
    const method = page.getByRole("button", { name });
    await expect(method).toBeVisible();
    await expect(method).toBeDisabled();
    await expect(method).toContainText("Coming soon");
  }
  await expect(page.getByText("Payment provider not connected yet", { exact: true }).first()).toBeVisible();

  await page.goto("/topup?method=provider&cur=php", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "PHP", exact: true })).toHaveAttribute("aria-selected", "true");
  const gcash = page.getByRole("button", { name: /GCash/ });
  await expect(gcash).toBeVisible();
  await expect(gcash).toBeDisabled();
  await expect(gcash).toContainText("Coming soon");
  await expect(page.locator('input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);

  // Global (owner decision 10 Dec 2026): card networks on the row, then a greyed card method and no card fields.
  await page.goto("/topup", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("radio", { name: /Global · Other countries/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Card networks: Visa, Mastercard, Amex, JCB" })).toBeVisible();
  await page.goto("/topup?cur=global", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "Global", exact: true })).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("button", { name: /Debit or credit card/ });
  await expect(card).toBeDisabled();
  await expect(card).toContainText("Coming soon");
  await expect(card).toContainText("Payment provider not connected yet");
  await expect(page.locator('input[autocomplete^="cc-"],input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(csp).toEqual([]);
});

test("local preview preserves a valid top-up amount after returning to methods", async ({ page }) => {
  await page.goto("/topup?method=provider&channel=qris&via=qris&cur=idr", { waitUntil: "domcontentloaded" });
  const amount = page.getByLabel("Amount · USD");
  await amount.waitFor({ state: "visible", timeout: 5000 }).catch(() => undefined);
  if (!await amount.isVisible()) test.skip(true, "This build does not enable local preview payment flows");

  await amount.fill("20");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("tab", { name: "IDR", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: /QRIS/ }).click();
  await expect(page.getByLabel("Amount · USD")).toHaveValue("20");
});

test("bank withdrawal discovery does not collect bank details or claim payout support", async ({ page }) => {
  const csp = collectCspViolations(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));

  for (const currency of ["idr", "php"]) {
    await page.goto(`/withdraw?cur=${currency}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: currency.toUpperCase(), exact: true })).toHaveAttribute("aria-selected", "true");
    // Withdraw52.tsx shows the bank method; payouts are not connected, so it is visible and disabled like top up's.
    const bank = page.getByRole("button", { name: /Bank account/ });
    await expect(bank).toBeVisible();
    await expect(bank).toBeDisabled();
    await expect(bank).toContainText("Coming soon");
    await expect(bank).toContainText("Payout provider not connected yet");
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    await expect(page.getByText("No bank details are collected or stored here.", { exact: false })).toBeVisible();
    await expect(page.getByLabel("Account number")).toHaveCount(0);
    await expect(page.getByLabel("Legal name")).toHaveCount(0);
    await expect(page.locator('input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);
  }

  await page.goto("/withdraw?cur=global", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "Global", exact: true })).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("button", { name: /Debit card/ });
  await expect(card).toBeDisabled();
  await expect(card).toContainText("Coming soon");
  await expect(card).toContainText("Payout provider not connected yet");
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await expect(page.getByText("No card details are collected or stored here.", { exact: false })).toBeVisible();
  await expect(page.locator('input[autocomplete^="cc-"],input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);

  expect(errors).toEqual([]);
  expect(csp).toEqual([]);
});
