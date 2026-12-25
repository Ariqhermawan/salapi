import { test, expect } from "@playwright/test";
import { mockHomeCauses } from "./helpers/home-campaigns";

// On a slow line the page is drawn seconds before its code arrives. The tabs are real links, so a tap in that gap opens the
// tab (the browser's own move) instead of doing nothing.
test("a tap on a tab works before the app's code has arrived", async ({ page }) => {
  await mockHomeCauses(page, []);
  let hold = true;
  await page.route("**/_next/static/**/*.js*", route => hold ? undefined : route.continue()); // never answered while held
  await page.goto("/app", { waitUntil: "commit" });
  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  const donate = tabs.locator("a, button").filter({ hasText: "Donate" }), home = tabs.locator("a, button").filter({ hasText: "Home" });
  await expect(home).toHaveAttribute("aria-current", "page");

  // The open tab stays put, as it does once the app is awake.
  let documents = 0;
  page.on("request", request => { if (request.isNavigationRequest()) documents++; });
  await home.click();
  expect(await page.evaluate(() => location.pathname)).toBe("/app");
  expect(documents).toBe(0);

  // The tapped tab lights at once, then its page opens.
  await donate.click({ noWaitAfter: true });
  hold = false;
  await expect(page).toHaveURL(/\/causes$/);
  await expect(donate).toHaveAttribute("aria-current", "page");
  expect(documents).toBe(1);

  // Once awake, the app takes the tap itself: no page load.
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.__salapiNavigation)), { timeout: 20_000 }).toBe(true);
  await home.click();
  await expect(page).toHaveURL(/\/app$/);
  expect(documents).toBe(1);
});

// The router's warm-up leaves out the tab on screen, so the first return to the tab a visit started on (nearly always Home)
// asked the server again while every other tab opened at once.
test("the tab a visit started on opens without asking the server on the first return", async ({ page }) => {
  await mockHomeCauses(page, []);
  await page.goto("/app");
  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.__salapiNavigation)), { timeout: 20_000 }).toBe(true);
  const asked: string[] = [];
  page.on("request", request => { if (request.method() === "GET" && new URL(request.url()).pathname === "/app") asked.push(request.url()); });
  await tabs.getByRole("link", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await tabs.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(asked).toEqual([]);
});
