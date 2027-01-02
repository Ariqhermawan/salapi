import { test, expect, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../lib/i18n/config";
import { addDays, type HistoryNote } from "../lib/release-history";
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

async function openHistory(page: Page) {
  await page.goto("/settings", { waitUntil: "domcontentloaded", timeout: 45000 });
  // Tap only once React owns the page (the app router marks history then).
  await expect.poll(() => page.evaluate(() => Boolean(window.history.state?.__salapiNavigation)), { timeout: 20000 }).toBe(true);
  const row = page.getByRole("button", { name: /What's new/ });
  await expect(row).toBeVisible({ timeout: 20000 });
  await row.click();
  await expect(sheet(page)).toBeVisible();
}

test("Settings > What's new opens the history and counts it as read", async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${RELEASE_NOTES[0].date}T05:00:00Z`));
  await seed(page, LATEST - 1);
  await openHistory(page);
  await expect(sheet(page).getByText(RELEASE_NOTES[0].items.en[0])).toBeVisible();
  expect(await mark(page)).toBe(String(LATEST));
  await sheet(page).getByRole("button", { name: "Got it" }).click();
  await expect(sheet(page)).toBeHidden();
});

// The 30-day history (Ariq, 23 Dec 2026). The clock and the archive are set here, so the tests never age: 5 January, notes
// 12 days before (seven of them), 20 days before, and one from 30 days before, a day too old to show.
const TODAY = "2028-01-05";
const BUSY = addDays(TODAY, -12), OLD = addDays(TODAY, -20), GONE = addDays(TODAY, -30);
const ARCHIVE: HistoryNote[] = [
  ...Array.from({ length: 7 }, (_, i) => ({ id: 60 - i, date: BUSY, items: [`Busy day ${i + 1}`] })),
  { id: 40, date: OLD, items: ["Older note"] }, { id: 30, date: GONE, items: ["Too old to show"] },
];
const long = (date: string) => new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const dayButton = (page: Page, date: string) => sheet(page).locator(`button[value="${date}"]`);
/** How far the heading of `date` sits from the top of the list, and whether it has the focus. */
const heading = (page: Page, date: string) => sheet(page).locator(`[data-date="${date}"] h3`).evaluate(node => {
  const list = node.closest('[role="region"]')!;
  return { fromTop: Math.round(node.getBoundingClientRect().top - list.getBoundingClientRect().top), focused: document.activeElement === node };
});

test("the history: the calendar jumps to a day over the new year, its date stays on top, a busy day opens in full", async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T05:00:00Z`));
  await page.route("**/release-notes/en.json", route => route.fulfill({ json: ARCHIVE }));
  await openHistory(page);
  await expect(sheet(page).getByText("Last 30 days")).toBeVisible();
  await expect(sheet(page).getByText("Too old to show")).toHaveCount(0);

  const pick = sheet(page).getByRole("button", { name: "Pick a date" });
  await pick.click();
  // It opens on the month being read; the 30 days reach one month back and no further.
  await expect(sheet(page).getByText("December 2027")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Previous month" })).toBeDisabled();
  await sheet(page).getByRole("button", { name: "Next month" }).click();
  await expect(sheet(page).getByText("January 2028")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Next month" })).toBeDisabled();
  await expect(dayButton(page, TODAY)).toBeDisabled();
  // Turned by keyboard to its last month, the arrow keeps the focus: it never falls out of the sheet.
  await sheet(page).getByRole("button", { name: "Previous month" }).focus();
  await page.keyboard.press("Enter");
  await expect(sheet(page).getByText("December 2027")).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Previous month" })).toBeFocused();
  await expect(dayButton(page, addDays(BUSY, 1))).toBeDisabled();
  await expect(dayButton(page, GONE)).toBeDisabled();

  // Keyboard: the arrows go from one day with notes to the next, Enter reads it.
  await dayButton(page, BUSY).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(dayButton(page, OLD)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dayButton(page, BUSY)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  expect(await heading(page, OLD)).toEqual({ fromTop: 0, focused: true });
  await expect(sheet(page).getByText("Older note")).toBeInViewport();

  await pick.click();
  await dayButton(page, BUSY).click();
  expect(await heading(page, BUSY)).toEqual({ fromTop: 0, focused: true });
  // Beside each date, the version that day ended on.
  await expect(sheet(page).locator(`[data-date="${BUSY}"] h3`)).toHaveText(`${long(BUSY)} · v4.2.60`);
  await expect(sheet(page).getByText("Busy day 5")).toBeAttached();
  await expect(sheet(page).getByText("Busy day 6")).toHaveCount(0);
  await sheet(page).getByRole("button", { name: "Show all 7" }).click();
  await expect(sheet(page).getByText("Busy day 7")).toBeAttached();
  // Half-way through the day its date is still on top.
  await sheet(page).getByRole("region").evaluate(list => { list.scrollTop += 60; });
  expect((await heading(page, BUSY)).fromTop).toBe(0);

  // Escape puts the calendar away first, then the sheet.
  await pick.click();
  await page.keyboard.press("Escape");
  await expect(pick).toHaveAttribute("aria-expanded", "false");
  await expect(pick).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
});

test("without the archive the newest notes stay, and Try again reads it", async ({ page }) => {
  const newest = RELEASE_NOTES[0].date, older = addDays(newest, -9);
  await page.clock.setFixedTime(new Date(`${newest}T05:00:00Z`));
  let online = false;
  await page.route("**/release-notes/en.json", route => online ? route.fulfill({ json: [{ id: 1, date: older, items: ["Older note"] }] }) : route.abort());
  await openHistory(page);
  await expect(sheet(page).getByText("Could not load older notes.")).toBeVisible();
  await expect(sheet(page).getByText(RELEASE_NOTES[0].items.en[0])).toBeVisible();
  await sheet(page).getByRole("button", { name: "Try again" }).click();
  await expect(sheet(page).getByText("Could not load older notes.")).toBeVisible();
  online = true;
  const pick = sheet(page).getByRole("button", { name: "Pick a date" });
  await pick.click();
  await sheet(page).getByRole("button", { name: "Try again" }).click();
  await expect(pick).toBeFocused();
  // The calendar opens on the newest note's month; nine days earlier can be the month before.
  if (older.slice(0, 7) !== newest.slice(0, 7)) await sheet(page).getByRole("button", { name: "Previous month" }).click();
  await dayButton(page, older).click();
  await expect(sheet(page).getByRole("heading", { name: long(older) })).toBeFocused();
  await expect(sheet(page).getByText("Could not load older notes.")).toHaveCount(0);
});
