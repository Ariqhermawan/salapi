import { test, expect, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../lib/i18n/config";
import { RELEASE_NOTES } from "../lib/release-notes";
import { homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// What's new (owner decision 11 Dec 2026, plan-v42 "What's new sesudah update"): once on Home for unread notes,
// never for someone new, and again on demand from You.
const SEEN_KEY = "salapi.whats-new.seen.v1";
const LATEST = RELEASE_NOTES[0].id;
const homeSelector = '[data-testid="home-dashboard"], [data-testid="prototype-home"]';
const sheet = (page: Page) => page.getByRole("dialog", { name: /What's new in Salapi|Yang baru di Salapi/ });

async function openHome(page: Page) {
  await page.goto("/app", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.locator(homeSelector)).toHaveCount(1, { timeout: 20000 });
}
/** Seeds the mark once, as a device that has read everything up to `seen`; later loads keep what the app wrote. */
const seed = (page: Page, seen: number) => page.addInitScript(([key, value]) => {
  if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
}, [SEEN_KEY, String(seen)] as const);
const mark = (page: Page) => page.evaluate(key => localStorage.getItem(key), SEEN_KEY);

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: LOCALE_COOKIE, value: "en", url: new URL(baseURL ?? "http://localhost:4747").origin }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockHomeCauses(page, [homeCause("20", "Clean water for Barangay Malinao")]);
});

test("someone new never sees it: the first start marks every note read", async ({ page }) => {
  await openHome(page);
  await expect.poll(() => mark(page)).toBe(String(LATEST));
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("whats-new")).toHaveCount(0);
});

test("an unread note shows once on Home, Got it closes it, and it stays closed", async ({ page }) => {
  await seed(page, LATEST - 1);
  await openHome(page);
  await expect(sheet(page)).toBeVisible({ timeout: 5000 });
  await expect(sheet(page).getByText(RELEASE_NOTES[0].items.en[0])).toBeVisible();
  await expect(sheet(page).getByText("You can read this again in Profile > What's new.")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Got it" }).click();
  await expect(sheet(page)).toBeHidden();
  expect(await mark(page)).toBe(String(LATEST));
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(homeSelector)).toHaveCount(1, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("whats-new")).toHaveCount(0);
});

test("it waits for Home: an unread note never opens on another screen", async ({ page }) => {
  await seed(page, LATEST - 1);
  await page.goto("/learn", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("whats-new")).toHaveCount(0);
  expect(await mark(page)).toBe(String(LATEST - 1));
});

test("Indonesian: title, points and a dated heading in Indonesian", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: LOCALE_COOKIE, value: "id", url: new URL(baseURL ?? "http://localhost:4747").origin }]);
  await page.addInitScript(() => localStorage.setItem("salapi_locale", "id"));
  await seed(page, LATEST - 1);
  await openHome(page);
  await expect(sheet(page)).toBeVisible({ timeout: 5000 });
  await expect(sheet(page).getByText(RELEASE_NOTES[0].items.id[0])).toBeVisible();
  await expect(sheet(page).getByRole("heading", { name: new Intl.DateTimeFormat("id", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${RELEASE_NOTES[0].date}T00:00:00Z`)) })).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Oke, mengerti" })).toBeVisible();
});

test("Settings > What's new opens the history and counts it as read", async ({ page }) => {
  await seed(page, LATEST - 1);
  await page.goto("/settings", { waitUntil: "domcontentloaded", timeout: 45000 });
  // Tap only once React owns the page (the app router marks history then).
  await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.__salapiNavigation)), { timeout: 20000 }).toBe(true);
  const row = page.getByRole("button", { name: /What's new/ });
  await expect(row).toBeVisible({ timeout: 20000 });
  await row.click();
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).getByText(RELEASE_NOTES[0].items.en[0])).toBeVisible();
  expect(await mark(page)).toBe(String(LATEST));
  await sheet(page).getByRole("button", { name: "Got it" }).click();
  await expect(sheet(page)).toBeHidden();
});
