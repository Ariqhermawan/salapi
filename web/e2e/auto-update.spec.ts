import { test, expect, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../lib/i18n/config";
import { homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// A newer build is applied by itself at the next route change (lib/ui/auto-update.ts, owner report 5 Dec 2026).
// The worker is blocked so `/version.json` reaches the page's route stub.
test.use({ serviceWorkers: "block" });

const homeSelector = '[data-testid="home-dashboard"], [data-testid="prototype-home"]';

async function stubStamp(page: Page, served: "newer" | "unavailable") {
  await page.route("**/version.json*", route => served === "newer"
    ? route.fulfill({ json: { version: "4.2.0 · e2e9999", build: "dpl_e2e_newer_build" }, headers: { "Cache-Control": "no-store" } })
    : route.fulfill({ status: 503, body: "" }));
}

async function openHome(page: Page) {
  await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.locator(homeSelector)).toHaveCount(1, { timeout: 20000 });
  await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.__salapiNavigation)), { timeout: 20000 }).toBe(true);
  // Marks this document: a client move keeps it, a full page load drops it.
  await page.evaluate(() => { (window as unknown as { __sameDocument?: boolean }).__sameDocument = true; });
}

const sameDocument = (page: Page) => page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true);
const activityTab = (page: Page) => page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Activity", exact: true });

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: LOCALE_COOKIE, value: "en", url: new URL(baseURL ?? "http://localhost:4747").origin }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockHomeCauses(page, [homeCause("20", "Auto update QA cause")]);
});

test("with a newer build out, a tab tap loads the destination as a full page", async ({ page }) => {
  await stubStamp(page, "newer");
  await openHome(page);
  // The Home strip still offers the update at once.
  await expect(page.getByTestId("update-strip")).toBeVisible({ timeout: 20000 });
  await activityTab(page).click();
  await expect(page).toHaveURL(/\/activity$/);
  await expect.poll(() => sameDocument(page)).toBe(false);
  // The full page load is the newer build, and it says nothing by itself: no version toast (owner, 12 Dec 2026).
  await page.waitForLoadState("load");
  await page.waitForTimeout(1500); // the old toast showed right after the load, for 2.2 s
  await expect(page.getByText(/Updated to version/)).toHaveCount(0);
});

test("with a newer build out, a link loads the destination as a full page", async ({ page }) => {
  await stubStamp(page, "newer");
  await openHome(page);
  await expect(page.getByTestId("update-strip")).toBeVisible({ timeout: 20000 });
  await page.getByRole("link", { name: "See all", exact: true }).click();
  await expect(page).toHaveURL(/\/causes/);
  await expect.poll(() => sameDocument(page)).toBe(false);
});

test("with no newer build known, a tab tap stays a client move", async ({ page }) => {
  await stubStamp(page, "unavailable");
  await openHome(page);
  await activityTab(page).click();
  await expect(page).toHaveURL(/\/activity$/);
  expect(await sameDocument(page)).toBe(true);
  await expect(page.getByTestId("update-strip")).toHaveCount(0);
});
