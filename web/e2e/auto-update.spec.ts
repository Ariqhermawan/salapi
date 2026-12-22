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

test("the update card folds like Catatu's: notes closed at first, open on a tap, and put away with Later", async ({ page }) => {
  const note = (id: number, date: string, text: string) => ({ id, date, items: { en: [text], tl: [text], id: [text], vi: [text] } });
  let served = { version: "4.2.0 · e2e9999", build: "dpl_e2e_newer_build",
    notes: [note(999002, "2026-12-22", "First change."), note(999001, "2026-12-22", "Second change."), note(999000, "2026-12-21", "Third change.")] };
  await page.route("**/version.json*", route => route.fulfill({ json: served }));
  await openHome(page);
  const card = page.getByTestId("update-strip"), notes = page.getByTestId("update-notes");
  const seen = () => page.evaluate(() => localStorage.getItem("salapi.whats-new.seen.v1"));
  await expect(card).toBeVisible({ timeout: 20000 });
  await expect(notes).toBeHidden();
  const before = await seen();
  expect(before).not.toBe("999002");

  await card.getByRole("button", { name: "What's new" }).click();
  await expect(notes).toBeVisible();
  await expect(notes.getByRole("listitem")).toHaveText(["First change.", "Second change.", "Third change."]);
  await expect(notes.getByRole("heading")).toHaveText(["December 22, 2026", "December 21, 2026"]); // one date a day
  expect(await seen()).toBe("999002"); // read here, so Home's What's new does not repeat them after the update
  await expect(card.getByRole("button", { name: "Update", exact: true })).toBeInViewport({ ratio: 1 });

  await card.getByRole("button", { name: "Hide details" }).click();
  await expect(notes).toBeHidden();
  await card.getByRole("button", { name: "What's new" }).press("Enter");
  await expect(notes).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notes).toBeHidden();
  await expect(card.getByRole("button", { name: "What's new" })).toBeFocused();

  // An even newer build while the notes are open: the card changes to it and folds again, and its notes are not read yet.
  await card.getByRole("button", { name: "What's new" }).click();
  served = { version: "4.2.0 · e2e8888", build: "dpl_e2e_newest_build", notes: [note(999003, "2026-12-22", "Fourth change."), ...served.notes] };
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(card).toContainText("4.2.0 · e2e8888");
  await expect(notes).toBeHidden();
  expect(await seen()).toBe("999002");
  await card.getByRole("button", { name: "What's new" }).click();
  await expect(notes.getByRole("listitem").first()).toHaveText("Fourth change.");
  expect(await seen()).toBe("999003");

  await card.getByRole("button", { name: "Later" }).click();
  await expect(card).toHaveCount(0);
});
