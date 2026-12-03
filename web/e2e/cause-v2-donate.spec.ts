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
  // View cause ends the flow on the cause (popping back to it when it is behind), so it is a button now.
  await expect(page.getByRole("button", { name: "View cause" })).toBeVisible();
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

test("Cause v2 Activity lists donors as Anonymous unless they opted in, and the organizer's updates", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?version=v2&donate=1&activity=1");
  const feed = page.getByTestId("cause-activity-feed");
  await expect(feed.getByText("Donor activity")).toBeVisible();
  await expect(feed.getByText("2 records shown")).toBeVisible();
  const donations = feed.getByTestId("cause-activity-donation");
  await expect(donations).toHaveCount(2);
  await expect(donations.nth(0)).toContainText("@rina_p");
  await expect(donations.nth(0)).toContainText("40.00 XLM");
  await expect(donations.nth(1)).toContainText("Anonymous");
  await donations.nth(1).getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("dialog", { name: "Donation" });
  await expect(sheet).toContainText("Anonymous");
  await expect(sheet.getByRole("link", { name: "bbbbbb…bbbb" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Organizer", exact: true }).click();
  await expect(feed.getByTestId("cause-activity-update")).toContainText("First supplies delivered");
});

test("Review offers the Activity opt-in off by default", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  const preview = { ok: true, campaignId: "90001", intentId: "intent-1", amountUsd: "10.00", amountStroops: "400000000", netStroops: "372000000",
    vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", feeStroops: "100000",
    expiresAt: new Date(Date.now() + 600_000).toISOString() };
  await page.addInitScript(value => sessionStorage.setItem("salapi.cause-v2-donation-review.90001.v1", JSON.stringify(value)), preview);
  await page.goto("/qa-cause-v1-detail?surface=donate&step=review&amount=10");
  await expect(page.getByText("You pay")).toBeVisible();
  await expect(page.getByText("$9.30")).toBeVisible();
  const optIn = page.getByTestId("cause-v2-show-username").getByRole("checkbox");
  await expect(optIn).not.toBeChecked();
  // No signed-in username in the harness: the donor stays Anonymous and cannot opt in.
  await expect(optIn).toBeDisabled();
  await expect(page.getByText("You appear as Anonymous. Claim a username to show it.")).toBeVisible();
});
