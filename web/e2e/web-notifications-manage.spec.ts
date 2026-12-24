import { existsSync, readFileSync } from "node:fs";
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

/** The texts and buttons of Your causes that do not fit their own box. */
const cutIn = (page: Page) => page.getByTestId("you-tabs").evaluate(node => [...node.querySelectorAll("div, article, h3, p, a, button, b, small")]
  .filter(item => item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== "inline").map(item => item.textContent));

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
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    for (const [causes, shown] of [["many", 4], ["money", 3], ["old", 3], ["xlm", 1]] as const) {
      await page.goto(`/qa-your-causes?causes=${causes}`);
      const cards = page.getByTestId("you-tabs").locator("[data-cause]");
      await expect(cards).toHaveCount(shown, { timeout: 30_000 });
      if (causes === "many" || causes === "money") await expect(cards.first()).toHaveAttribute("data-cause", "v5-3");
      expect(await cutIn(page), `${locale} ${causes}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${locale} ${causes}`).toBe(0);
    }
  }
});

test("Your causes fits every computer width in every language, with nothing over its neighbour", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await webOn(page, baseURL!);
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    for (const causes of ["one", "act", "money", "many", "old", "xlm"]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/qa-your-causes?causes=${causes}`);
      const rows = page.getByTestId("you-tabs").locator("[data-cause]");
      await expect(rows).toHaveCount({ one: 1, act: 3, money: 3, many: 5, old: 3, xlm: 1 }[causes]!, { timeout: 30_000 });
      for (const width of [1024, 1180, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const where = `${locale} ${causes} ${width}`;
        expect(await cutIn(page), where).toEqual([]);
        // Every part stands inside its row, and the row inside the window.
        expect(await rows.evaluateAll(items => items.flatMap(item => { const row = item.getBoundingClientRect();
          return [...item.querySelectorAll("h3, p, a, button, small, b, span")].filter(part => { const box = part.getBoundingClientRect(); return box.width > 0 && (box.right > row.right + 1 || box.bottom > row.bottom + 1); }).map(part => part.textContent); })), where).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), where).toBeLessThanOrEqual(0);
        // The status and the number of donors stay on one line each, and a button on at most two.
        expect(await rows.locator("a, button").evaluateAll(items => items.filter(item => item.getBoundingClientRect().height > 72).map(item => item.textContent)), where).toEqual([]);
      }
    }
  }
});

test("the Ongoing and Done switch keeps the keyboard's focus, and Show more hands it to the first cause it brings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-your-causes?causes=many");
  const tabs = page.getByTestId("you-tabs"), cards = tabs.locator("[data-cause]"), done = tabs.getByRole("button", { name: /^Done/ });
  await expect(cards).toHaveCount(4, { timeout: 30_000 });
  await done.focus();
  await page.keyboard.press("Enter");
  await expect(done).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(3);
  await expect(done).toBeFocused();
  await tabs.getByRole("button", { name: /^Ongoing/ }).click();
  const more = tabs.getByRole("button", { name: "Show 3 more" });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(cards).toHaveCount(7);
  await expect(cards.nth(4)).toBeFocused();
});

/** Answers the organizer's own history of a cause (readOwnedCauseHistory), which needs their account. */
async function answerHistory(page: Page, rows: (routeId: string) => unknown[] | Promise<unknown[]>) {
  const manifest = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(existsSync)!;
  const names = new Map(Object.entries(JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
  await page.route("**/*", async route => {
    if (names.get(route.request().headers()["next-action"] ?? "") !== "readOwnedCauseHistory") return route.fallback();
    const items = await rows(/v\d-\d+/.exec(route.request().postData() ?? "")?.[0] ?? "");
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(items)}\n` });
  });
}

test("Money and history does not move its buttons when the history arrives", async ({ page, baseURL }) => {
  const history = Array.from({ length: 6 }, (_, index) => ({ id: `out:${index}`, kind: "out", at: Date.UTC(2026, 11, 20 - index, 8), units: "150000000", note: "Tents and rope for 30 families", hash: "a".repeat(64) }));
  for (const web of [false, true]) {
    if (web) await webOn(page, baseURL!);
    let answer = () => {};
    const asked = new Promise<void>(resolve => { answer = resolve; });
    await answerHistory(page, async () => { await asked; return history; });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(web ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    await page.goto("/qa-your-causes?causes=act");
    await page.locator('[data-cause="v5-3"]').getByTestId("cause-balances").click();
    const sheet = page.getByRole("dialog", { name: "Money and history" }), withdraw = sheet.getByRole("link", { name: "Withdraw to your exchange" });
    await expect(sheet.getByRole("status", { name: "Loading…" })).toBeVisible();
    await expect.poll(async () => { const [a, b] = [await withdraw.boundingBox(), (await page.waitForTimeout(100), await withdraw.boundingBox())]; return a!.y - b!.y; }).toBe(0);
    const before = (await withdraw.boundingBox())!.y;
    answer();
    await expect(sheet.getByTestId("cause-history").getByRole("listitem")).toHaveCount(4);
    expect((await withdraw.boundingBox())!.y, web ? "computer" : "phone").toBe(before);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("an earlier cause has the same History button, with what it raised, its own fee, and its own money", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const hash = "a".repeat(64), at = Date.UTC(2026, 11, 20, 8);
  await answerHistory(page, routeId => routeId === "v4-1" ? [{ id: "fee:0", kind: "moved", fee: true, at, units: "25100000", hash }, { id: "out:0", kind: "out", at, units: "477100000", hash }]
    : routeId === "v2-61" ? [{ id: "out:0", kind: "out", at, units: "4541500000", hash, stage: 1 }] : []);
  for (const web of [false, true]) {
    if (web) await webOn(page, baseURL!);
    await page.setViewportSize(web ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    const sheet = page.getByRole("dialog", { name: "Money and history" }), rows = sheet.getByTestId("cause-history").getByRole("listitem");
    await page.goto("/qa-your-causes?causes=old");
    const cards = page.getByTestId("you-tabs").locator("[data-cause]");
    await expect(cards).toHaveCount(3, { timeout: 30_000 });
    await expect(cards.getByRole("button", { name: /^History of / })).toHaveCount(3);
    await expect(cards.getByTestId("cause-balances")).toHaveCount(0);
    // The next step keeps its own place above the card, so the footer is the history and the page.
    await expect(page.locator('[data-cause="v4-3"]')).toContainText("Share your cause");
    await page.locator('[data-cause="v4-1"]').getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("This cause's donations");
    await expect(sheet).toContainText("$50.22");
    await expect(rows.first()).toContainText("$2.51 fee paid to you");
    await expect(rows.nth(1)).toContainText("$47.71 withdrawn");
    await expect(sheet).not.toContainText(/To withdraw|Fee and tips|exchange/);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await page.locator('[data-cause="v4-3"]').getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("No withdrawals yet.");

    // Causes that held Testnet XLM say XLM, in the sheet too, and one cause alone has the button beside its step.
    await page.goto("/qa-your-causes?causes=xlm");
    await expect(cards).toHaveCount(1, { timeout: 30_000 });
    await cards.getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("936.40 XLM");
    await expect(rows.filter({ hasText: "withdrawn" })).toContainText("454.15 XLM withdrawn");
    await expect(sheet).not.toContainText("$");
  }
});

test("Your causes on a computer: rows with the balances beside them, their sheet, and a profile card the menu never covers", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  const hash = "a".repeat(64), at = Date.UTC(2026, 11, 20, 8);
  await answerHistory(page, routeId => routeId === "v5-4" ? [{ id: "moved:a", kind: "moved", at, units: "1481000000", hash }] : [{ id: "out:1", kind: "out", at, units: "1900000000", note: "Tents and rope", hash }]);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto("/qa-your-causes?causes=many");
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
  await expect(sheet).toContainText("Already moved out of this cause.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);

  // The ongoing ones make the page long enough to scroll.
  await page.getByRole("button", { name: /^Ongoing/ }).click();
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
