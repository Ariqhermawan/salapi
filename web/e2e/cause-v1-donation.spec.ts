import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The development-only Cause v1 donation harness never targets a live deployment");
});

test("Cause v1 amount screen keeps the prototype presets and gates an unverified wallet", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/cause-v1-qa-assets/cover.jpg", route => route.fulfill({
    path: resolve("e2e/fixtures/cause-v1-assets/cover.jpg"), contentType: "image/jpeg",
  }));
  await page.goto("/qa-cause-v1-donation");
  await expect(page.getByRole("heading", { name: "Donate" })).toBeVisible();
  const amount = page.getByTestId("cause-v1-donation-amount");
  await expect(amount).toHaveValue("5");
  await page.getByRole("button", { name: "$10" }).click();
  await expect(amount).toHaveValue("10");
  await expect(page.getByRole("button", { name: "$10" })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: testInfo.outputPath("cause-v1-donation-amount-390x844.png") });

  await amount.fill("0.5");
  await expect(page.getByRole("status")).toContainText("Enter $1 or more.");
  await expect(page.getByTestId("cause-v1-review-donation")).toBeDisabled();
  await amount.fill("10");
  await expect(page.getByTestId("cause-v1-review-donation")).toBeDisabled();
  await expect(page.getByText("Sign-in and donation status could not be verified. Try again before donating.")).toBeVisible();
  await expect(page.getByText("Thank you")).toHaveCount(0);
});
