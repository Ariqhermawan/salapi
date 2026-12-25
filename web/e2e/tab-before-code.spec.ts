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
