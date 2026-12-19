import { expect, test, type Page, type Route } from "@playwright/test";

// Didit runs only where NEXT_PUBLIC_KYC_PROVIDER=didit is built in. CI's build keeps Sumsub (the default), so this file
// runs against a server started with the flag, e.g.:
//   NEXT_PUBLIC_KYC_PROVIDER=didit npx next dev -p 3119
//   E2E_KYC_PROVIDER=didit E2E_BASE_URL=http://localhost:3119 npx playwright test e2e/didit-kyc.spec.ts
test.skip(process.env.E2E_KYC_PROVIDER !== "didit", "needs a server built with NEXT_PUBLIC_KYC_PROVIDER=didit");

type Status = "not_started" | "pending" | "approved" | "retry" | "rejected";
type Fixture = { status: Status; configured: boolean; sessions: Record<string, unknown>[]; statusReads: string[] };

const draft = "/create?draft=123e4567-e89b-42d3-a456-426614174000&step=3";
const kyc = `/you/kyc-tier?returnTo=${encodeURIComponent(draft)}`;
const DIDIT_URL = "https://verify.didit.me/session/fixture-session";

async function installApi(page: Page, fixture: Fixture) {
  await page.route("**/api/verification/sumsub/**", (route: Route) => route.abort());
  await page.route("**/api/verification/didit/status?*", async (route: Route) => {
    fixture.statusReads.push(new URL(route.request().url()).searchParams.get("applicantType") ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, status: fixture.status }) });
  });
  await page.route("**/api/verification/didit/session", async (route: Route) => {
    fixture.sessions.push(route.request().postDataJSON() as Record<string, unknown>);
    if (!fixture.configured) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Didit is not configured." }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, url: DIDIT_URL, sessionId: "fixture", applicantType: "individual" }) });
  });
  // Didit's hosted page: it sends the browser back to the callback Salapi asked for (here, built from returnPath).
  await page.route("https://verify.didit.me/**", async (route: Route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Didit</title><h1>Didit hosted flow</h1>" });
  });
}

test("Verify identity hands off to Didit's hosted page and resumes on the way back", async ({ page, baseURL }) => {
  const fixture: Fixture = { status: "not_started", configured: false, sessions: [], statusReads: [] };
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });

  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Verify your identity" })).toBeVisible();
  await expect(main.getByText("Didit · not connected", { exact: true })).toBeVisible();
  await expect(main.getByText(/Sumsub/)).toHaveCount(0);
  await expect.poll(() => fixture.statusReads.length).toBeGreaterThan(0);

  const checks = main.getByRole("checkbox");
  await checks.nth(0).click();
  await checks.nth(1).click();
  await main.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Didit handoff" })).toBeVisible();

  // Not configured: an honest error, no redirect.
  await main.getByRole("button", { name: "Continue with Didit" }).click();
  await expect(main.getByRole("alert")).toContainText("Didit Sandbox is not configured");
  await expect(page).toHaveURL(/\/you\/kyc-tier/);

  // Configured: the session request carries the type, locale and this screen's path, then the browser goes to Didit.
  fixture.configured = true;
  await main.getByRole("button", { name: "Continue with Didit" }).click();
  await expect(page).toHaveURL(DIDIT_URL);
  const request = fixture.sessions.at(-1)!;
  expect(request.applicantType).toBe("individual");
  expect(request.language).toBe("en");
  expect(request.returnPath).toBe(kyc);

  // Didit's callback: back on Verify identity at the hand-off, reading the result.
  fixture.status = "pending";
  const callback = new URL(kyc, baseURL);
  callback.searchParams.set("didit", "return");
  callback.searchParams.set("applicantType", "individual");
  await page.goto(callback.toString(), { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  await expect(main.getByText(/Sumsub/)).toHaveCount(0);
});

test("a Didit result is read from the server and returns to the cause draft", async ({ page }) => {
  const fixture: Fixture = { status: "approved", configured: true, sessions: [], statusReads: [] };
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Sandbox test approved" })).toBeVisible();
  await expect(main.getByText(/Sumsub/)).toHaveCount(0);
  await main.getByRole("button", { name: "Return to cause draft" }).click();
  await expect(page).toHaveURL(new RegExp(`${draft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));

  for (const [status, heading] of [["retry", "Retry required"], ["rejected", "Not approved"]] as const) {
    fixture.status = status;
    await page.goto(kyc, { waitUntil: "domcontentloaded" });
    await expect(page.locator("#app-content").getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
  expect(fixture.sessions).toHaveLength(0);
});
