import { expect, test, type Page, type Route } from "@playwright/test";

type Status = "not_started" | "pending" | "approved" | "retry" | "rejected";
type Fixture = { status: Status; statusCode?: number; configured: boolean; tokenRequests: number; statusReads: number; latestToken: string };

const draft = "/create?draft=123e4567-e89b-42d3-a456-426614174000&step=3";
const kyc = `/you/kyc-tier?returnTo=${encodeURIComponent(draft)}`;
const sandboxToken = (n: number) => {
  const payload = Buffer.from(JSON.stringify({ url: "https://api.sumsub.com" })).toString("base64");
  return `_act-sbx-jwt-${payload}.fixture-${n}`;
};

async function installApi(page: Page, fixture: Fixture) {
  await page.route("**/api/verification/sumsub/status?*", async (route: Route) => {
    fixture.statusReads++;
    await route.fulfill({
      status: fixture.statusCode ?? 200,
      contentType: "application/json",
      body: JSON.stringify(fixture.statusCode === 401 ? { ok: false, error: "Sign in required" } : { ok: true, status: fixture.status }),
    });
  });
  await page.route("**/api/verification/sumsub/access-token", async (route: Route) => {
    fixture.tokenRequests++;
    if (!fixture.configured) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Sumsub Sandbox is not configured." }) });
      return;
    }
    fixture.latestToken = sandboxToken(fixture.tokenRequests);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, accessToken: fixture.latestToken, applicantType: "individual", expiresIn: 600 }) });
  });
  await page.route("https://api.sumsub.com/websdk/websdk.html*", async (route: Route) => {
    const frameId = `id_${Buffer.from(fixture.latestToken).toString("base64")}`;
    const html = `<!doctype html><html><body>
      <button id="expire">Expire token</button><button id="submit">Submit to Sumsub</button>
      <script>
        const frameId = ${JSON.stringify(frameId)};
        const sessionId = "fixture-session";
        document.getElementById("expire").onclick = () => parent.postMessage({method:"idCheck.onError",code:"invalid-token",frameId,sessionId},"*");
        document.getElementById("submit").onclick = () => parent.postMessage({method:"idCheck.onApplicantSubmitted",frameId,sessionId},"*");
        addEventListener("message", event => { if (event.data?.method === "idCheck.updateAccessToken" && event.data.accessToken) document.documentElement.dataset.tokenRefreshed = "true"; });
        parent.postMessage({method:"idCheck.onReady",frameId,sessionId},"*");
      </script>
    </body></html>`;
    await route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
}

test("Sumsub KYC keeps the prototype checklist, reports missing config, and refreshes only server status", async ({ page }) => {
  const fixture: Fixture = { status: "not_started", configured: false, tokenRequests: 0, statusReads: 0, latestToken: "" };
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });

  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Verify your identity" })).toBeVisible();
  await expect(main.getByText("Sumsub · not connected", { exact: true })).toBeVisible();
  await expect(main.getByText("A government-issued ID in a future live flow. Do not upload it here.", { exact: true })).toBeVisible();
  await expect(main.getByText("A future live face-match step.", { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await expect.poll(() => fixture.statusReads).toBe(1);
  await expect(main.getByText("Checking your verification status…", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await expect(main.getByText("Sample photo", { exact: false })).toHaveCount(0);

  const checks = main.getByRole("checkbox");
  await checks.nth(0).click();
  await expect(checks.nth(0)).toHaveAttribute("aria-checked", "true");
  await checks.nth(1).click();
  await expect(checks.nth(1)).toHaveAttribute("aria-checked", "true");
  await main.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Sumsub handoff" })).toBeVisible();
  await main.getByRole("button", { name: "Continue with Sumsub" }).click();
  await expect(main.getByRole("alert")).toContainText("Sumsub Sandbox is not configured");

  fixture.configured = true;
  await main.getByRole("button", { name: "Continue with Sumsub" }).click();
  const sdk = page.frameLocator("iframe");
  await expect(sdk.getByRole("button", { name: "Expire token" })).toBeVisible();
  await sdk.getByRole("button", { name: "Expire token" }).click();
  await expect.poll(() => fixture.tokenRequests).toBe(3);
  await expect.poll(async () => page.frameLocator("iframe").locator("html").getAttribute("data-token-refreshed")).toBe("true");

  await sdk.getByRole("button", { name: "Submit to Sumsub" }).click();
  await expect.poll(() => fixture.statusReads).toBeGreaterThan(1);
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toHaveCount(0);

  fixture.status = "pending";
  await main.getByRole("button", { name: "Refresh status" }).click();
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
});

test("KYC auth failure keeps returnTo through sign-in", async ({ page }) => {
  const fixture: Fixture = { status: "not_started", statusCode: 401, configured: false, tokenRequests: 0, statusReads: 0, latestToken: "" };
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("alert")).toContainText("Sign in with a verified Salapi account");
  await main.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/signin\?/);
  const next = new URL(page.url()).searchParams.get("next");
  expect(next).toBe(`/you/kyc-tier?returnTo=${encodeURIComponent(draft)}`);
});

test("KYC refreshes a pending review from the server until a terminal result arrives", async ({ page }) => {
  const fixture: Fixture = { status: "pending", configured: false, tokenRequests: 0, statusReads: 0, latestToken: "" };
  await installApi(page, fixture);
  await page.addInitScript(() => {
    const realSetInterval = window.setInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) =>
      realSetInterval(handler, timeout === 5_000 ? 20 : timeout, ...args)) as typeof window.setInterval;
  });
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  fixture.status = "approved";
  await expect(main.getByRole("heading", { name: "Sandbox test approved", exact: true })).toBeVisible();
  expect(fixture.statusReads).toBeGreaterThan(1);
});

test("KYC outcomes follow authenticated server status and safely return to the cause draft", async ({ page }) => {
  const fixture: Fixture = { status: "approved", configured: true, tokenRequests: 0, statusReads: 0, latestToken: "" };
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");

  await expect(main.getByRole("heading", { name: "Sandbox test approved" })).toBeVisible();
  await expect(main.getByText(/does not verify your production identity/)).toBeVisible();
  await main.getByRole("button", { name: "Return to cause draft" }).click();
  await expect(page).toHaveURL(new RegExp(`${draft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));

  for (const [status, heading] of [["pending", "Under review"], ["retry", "Retry required"], ["rejected", "Not approved"]] as const) {
    fixture.status = status;
    await page.goto(kyc, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#app-content").getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }

  fixture.status = "retry";
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await main.getByRole("button", { name: "Try again with Sumsub" }).click();
  await expect(page.locator("#app-content").getByText("Step 2 / 3", { exact: true })).toBeVisible();
  await expect(page.frameLocator("iframe").getByRole("button", { name: "Submit to Sumsub" })).toBeVisible();

  fixture.status = "rejected";
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await page.locator("#app-content").getByRole("button", { name: "Return to cause draft" }).click();
  await expect(page).toHaveURL(new RegExp(`${draft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
});

// Limits offered a Verify button that led to a check no provider could run (owner decision 13 Dec 2026, #405: Verify stays
// off and says it opens soon, as on Create and Manage). This build has no provider connected.
test("Limits keeps Verify off and says identity checks open soon while no provider is connected", async ({ page }) => {
  await page.route("**/api/verification/sumsub/status**", route => route.fulfill({ json: { ok: true, status: "not_started" } }));
  await page.goto("/you/tiers");
  await expect(page.getByText("Identity checks open soon.", { exact: true })).toBeVisible();
  await expect(page.getByText("Not verified", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify your identity", exact: true })).toBeDisabled();
});
