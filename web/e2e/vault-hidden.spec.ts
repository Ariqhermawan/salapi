import { expect, test } from "@playwright/test";

// Owner decision, 24 Dec 2026: the Disaster Vault is hidden (VAULT_HIDDEN, lib/vault-key.ts). Everyone else's specs carry the
// cookie that opens it on a local server (playwright.config.ts); these run as a visitor does.
test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(() => { test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1", "Local preview keeps the Vault"); });

for (const route of ["/vault", "/vault?tab=activity", "/vault/contribute", "/vault/legacy-v4", "/vault/legacy-d3", "/vault?vault=usdc-v4&partner=storm-2026", "/transparency", "/profiles?type=ngo",
  "/ngo/GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72"]) {
  test(`an old link to ${route} goes to Donate`, async ({ request }) => {
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    const to = new URL(response.headers().location ?? "", "http://app.invalid");
    expect(to.pathname + to.search).toBe("/causes");
  });
}

test("the Vault's public reads answer that it is closed", async ({ request }) => {
  for (const path of ["", "/events?vault=usdc-v4", "/months?vault=usdc-v4"])
    expect((await request.get(`/api/public/disaster-vault${path}`)).status(), path).toBe(404);
});

test("a visitor following an old Vault link lands on Donate, on a phone and on a computer, and no page names or links the Vault", async ({ page, baseURL }) => {
  await page.goto("/vault");
  await expect(page).toHaveURL(/\/causes$/);
  await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/vault?tab=progress");
  await expect(page).toHaveURL(/\/causes$/);
  for (const path of ["/app", "/causes", "/learn", "/docs", "/terms", "/privacy"]) {
    await page.goto(path);
    await expect(page.locator("#app-content")).toBeVisible();
    await expect(page.locator('a[href^="/vault"], a[href^="/transparency"]'), path).toHaveCount(0);
    await expect(page.locator("#app-content").getByText(/Disaster Vault/), path).toHaveCount(0);
  }
});
