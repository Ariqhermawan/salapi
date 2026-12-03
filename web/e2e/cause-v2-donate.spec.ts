import { expect, test } from "@playwright/test";

const local = (baseURL: string | undefined) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname);

test("Cause v2 detail opens the donate flow from the pinned bar", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?version=v2&donate=1");
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v2-90001");
  await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/stroops/)).toHaveCount(0);
});

test("Cause v2 amount step validates before Review and keeps the field at 56px", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=0.5");
  const field = page.getByTestId("cause-v2-donation-amount");
  await expect(field).toHaveValue("0.5");
  await expect(field).toHaveAttribute("inputmode", "decimal");
  expect(await field.evaluate(element => getComputedStyle(element).fontSize)).toBe("56px");
  await expect(page.getByText("Enter $1 or more.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-review-donation")).toBeDisabled();

  await page.getByRole("button", { name: "$5", exact: true }).click();
  await expect(field).toHaveValue("5");
  await expect(page.getByRole("button", { name: "$5", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("≈ 20.00 XLM")).toBeVisible();
  await expect(page).toHaveURL(/\/donate\/v2-90001\?amount=5$/);
});

test("a paused Cause v2 says why instead of showing a donation form", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.goto("/qa-cause-v1-detail?surface=donate&paused=1");
  await expect(page.getByRole("heading", { name: "Donations are paused" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View cause" })).toHaveAttribute("href", "/cause/v2-90001");
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveCount(0);
});

test("a link to no cause, or to a sample cause in production, shows CauseMissing", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "Sample causes stay reachable in local preview builds");
  for (const path of ["/cause/v2-999999", "/donate/v2-999999", "/cause/not-a-cause", "/cause/mei", "/donate/mei"]) {
    await page.goto(path);
    await expect(page.getByTestId("cause-missing"), path).toBeVisible();
    await expect(page.getByRole("heading", { name: "This cause doesn't exist" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse causes" })).toHaveAttribute("href", "/causes");
  }
});
