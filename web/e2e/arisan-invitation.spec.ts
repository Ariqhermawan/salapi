import { test, expect } from "@playwright/test";

// Explicit local preview only. These are browser interactions and storage,
// never Google login, live membership or on-chain funding acceptance tests.
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(process.env.E2E_ARISAN_PREVIEW !== "1", "Requires a separately started NEXT_PUBLIC_LOCAL_PREVIEW=1 server");
  expect(["localhost", "127.0.0.1"]).toContain(new URL(baseURL!).hostname);
  await page.route("**/*", async route => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(route.request().method()))
      return route.fulfill({ status: 403, body: "No server writes allowed in local preview QA" });
    return route.continue();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function review(page: import("@playwright/test").Page) {
  await page.goto("/arisan/join", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/arisan\/join$/);
  await expect(page).toHaveTitle(/Salapi/);
  await expect(page.getByText("Use FAM234 to try the local join flow. Example data only.", { exact: true })).toBeVisible();
  const input = page.locator('#room-code');
  await expect(input).toBeEnabled();
  await input.fill("FAM234");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const invitation = page.getByRole("dialog", { name: "Review invitation", exact: true });
  await expect(invitation).toBeVisible();
  await expect(invitation.getByRole("button", { name: "Continue", exact: true })).toBeEnabled();
  await expect(page.getByText(/Application error:|Runtime Error|Build Error/)).toHaveCount(0);
}

for (const width of [320, 390, 1280]) test(`invitation review discloses exact XLM and fits ${width}px`, async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
  await review(page);
  const invitation = page.getByRole("dialog", { name: "Review invitation", exact: true });
  const terms = invitation.locator("dl");
  await expect(terms).toContainText("Share per round");
  // The host's dollars (the create screen's fixed Testnet equivalent) with the exact XLM beside them.
  await expect(terms).toContainText("$2.50");
  await expect(terms).toContainText("22.3076923 XLM");
  await expect(terms).toContainText("$10.00");
  await expect(terms).toContainText("89.2307692 XLM");
  await expect(terms).toContainText("Weekly");
  await expect(page.getByText(/Illustrative display only: share/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(await terms.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`invitation-${width}.png`), fullPage: true });
  await invitation.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Lock your deposit.", exact: true })).toBeVisible();
  await expect(page.getByText("89.2307692 Testnet XLM", { exact: false })).toBeVisible();
  await expect(page.getByText(/predictable fallback rather than a fresh random draw/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("back invalidates accepted invite, invalid code cannot join, and confirmed preview membership is not host permission", async ({ page }) => {
  const financialRequests: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", request => { if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) financialRequests.push(request.url()); });
  await review(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator('#room-code')).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Review invitation", exact: true })).toHaveCount(0);
  await page.locator('#room-code').fill("BAD234");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByText("This local example uses invite code FAM234.", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Review invitation", exact: true })).toHaveCount(0);
  await page.locator('#room-code').fill("FAM234");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("dialog", { name: "Review invitation", exact: true }).getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Join local example", exact: true }).click();
  await expect(page).toHaveURL(/\/arisan\/1$/);
  await expect(page.getByText("Example data · no transactions", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("salapi.preview.arisan-joined"))).toBe("1");
  await expect(page.locator("details").filter({ hasText: "Local example controls" })).toHaveCount(0);
  const rules = page.locator("details").filter({ hasText: "How this room works" });
  await rules.locator("summary").click();
  await expect(rules).toContainText("89.2307692 Testnet XLM");
  await page.reload();
  await expect(page.getByText("Example data · no transactions", { exact: true })).toBeVisible();
  await expect(page.locator("details").filter({ hasText: "Local example controls" })).toHaveCount(0);
  expect(financialRequests).toEqual([]);
  expect(errors).toEqual([]);
});
