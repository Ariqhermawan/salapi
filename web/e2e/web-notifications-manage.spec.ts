import { expect, test, type Page } from "@playwright/test";

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp"): on a computer with
// the web version on, Notifications and Saved causes draw their own web layout (title row, wide content) instead of the
// 480 px phone column; the phone screen stays mounted underneath, out of sight. A narrow window, and a computer without
// the web version, keep the phone screens. Your causes is a tab of the profile (owner, 24 Dec 2026).

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

const webOn = (page: Page, baseURL: string) => page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL }]);

test("Notifications on a computer is the web layout, with the guest state in its main column", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications");
  const web = page.locator("[data-web-notifications]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  // No session on these servers: the phone screen's sign-in state, in the web column, coming back here after sign-in.
  await expect(web.getByRole("heading", { name: "Sign in to see notifications" })).toBeVisible();
  await expect(web.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin?next=%2Fnotifications");
  // The title starts at the shared web column, not inside a 480 px phone frame.
  const title = await web.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.x).toBeCloseTo(72, 0);
  await expect(web.locator("~ *").first()).toBeHidden();
});

test("a narrower window keeps the phone Notifications, and without the web version nothing changes", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toBeHidden();

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toHaveCount(0);
});

test("the old address of Your causes opens the profile on that tab", async ({ page }) => {
  await page.goto("/manage");
  await expect(page).toHaveURL(/\/you\?tab=causes$/, { timeout: 30_000 });
});

test("Your causes fits a phone in every language: whole titles, both balances, and what waits first", async ({ page, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "An account's own causes without an account are the local preview's samples only");
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.goto("/you?causes=many");
    const cards = page.getByTestId("you-tabs").locator("[data-cause]");
    await expect(cards).toHaveCount(4, { timeout: 30_000 });
    await expect(cards.first()).toHaveAttribute("data-cause", "v5-3");
    const cut = await page.getByTestId("you-tabs").evaluate(node => [...node.querySelectorAll("h3, p, a, button")].filter(item => item.scrollWidth > item.clientWidth + 1).map(item => item.textContent));
    expect(cut, locale).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), locale).toBe(0);
  }
});

test("Your causes on a computer: rows with the balances beside them, their sheet, and a profile card the menu never covers", async ({ page, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "An account's own causes without an account are the local preview's samples only");
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto("/you?causes=many");
  const rows = page.getByTestId("you-tabs").locator("[data-cause]");
  await expect(rows).toHaveCount(5, { timeout: 30_000 });
  await rows.first().getByTestId("cause-balances").click();
  const sheet = page.getByRole("dialog", { name: "Money and history" });
  await expect(sheet.getByRole("link", { name: "Withdraw to your exchange" })).toHaveAttribute("href", "/manage/v5-3/withdraw");
  await expect(sheet.getByTestId("cause-history")).toContainText("$190.00 withdrawn");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  // The same list tells the organizer what of their fee and tips already moved.
  await page.getByRole("button", { name: /^Done/ }).click();
  await page.locator('[data-cause="v5-4"]').getByTestId("cause-balances").click();
  await expect(sheet.getByTestId("cause-history").getByRole("listitem").first()).toContainText("$148.10 moved to Personal");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);

  await page.mouse.move(900, 400);
  await page.mouse.wheel(0, 600);
  const card = page.locator("[data-profile-state]").first(), menu = page.locator("nav.sl-tabbar");
  await expect.poll(async () => Math.round((await card.boundingBox())!.y)).toBe(76);
  await expect.poll(async () => { const bar = (await menu.boundingBox())!; return bar.y + bar.height; }).toBeLessThan(76);
});

test("Saved causes on a computer shows Donate's cards, and a bookmark takes one off", async ({ page, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "Saved causes without an account reads the local preview's list only");
  await webOn(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("salapi.local-preview.prototype-causes.v1", JSON.stringify(["mei", "bantayan", "water-point"])));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/saved");
  const web = page.locator("[data-web-saved]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Saved causes" })).toBeVisible();
  await expect(web.locator("article")).toHaveCount(3);
  await expect(web.getByRole("link", { name: "Donate" })).toHaveCount(3);
  await expect(web.locator("~ *").first()).toBeHidden();
  await web.getByRole("button", { name: /^Remove .+ from saved causes$/ }).first().click();
  await expect(web.locator("article")).toHaveCount(2);
});
