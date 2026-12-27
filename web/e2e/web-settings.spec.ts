import { expect, test, type Page } from "@playwright/test";
import { REFERRAL_HIDDEN } from "../lib/referral";
import { untilSettled } from "./helpers";

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp!"): on a computer with
// the web version on, the settings pages, Learn and the legal pages have their own layout (title row, sticky rail, wide
// content), not the 480 px phone column. These pages read no live data, so this runs on any server.

test.use({ isMobile: false, hasTouch: false });

const RAIL = ["Username", "Account details", "Limits", ...(REFERRAL_HIDDEN ? [] : ["Invite friends"]), "Saved causes", "Language", "Currency", "Appearance",
  "Notifications", "Security", "Help center", "Contact support", "Privacy", "Terms", "Delete account"];

async function webVersion(page: Page, baseURL: string | undefined, width = 1440, height = 900) {
  await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
  await page.setViewportSize({ width, height });
}

test("Currency on a computer is the settings page: rail of every setting, the currencies as cards", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
  const settled = untilSettled(page);
  await page.goto("/settings/currency");
  const web = page.locator("[data-web-settings]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  const rail = web.getByRole("navigation", { name: "Settings" });
  await expect(rail.getByRole("link")).toHaveText(RAIL);
  await expect(rail.getByRole("link", { name: "Currency" })).toHaveAttribute("aria-current", "page");
  await expect(web.getByRole("heading", { level: 2, name: "Currency" })).toBeVisible();
  const cards = web.getByRole("radiogroup", { name: "Currency" }).getByRole("radio");
  await expect(cards).toHaveCount(4);
  // The phone screen stays mounted underneath, out of sight.
  await expect(web.locator("~ *").first()).toBeHidden();

  await settled();
  await cards.filter({ hasText: "Philippine Peso" }).click();
  await expect(cards.filter({ hasText: "Philippine Peso" })).toHaveAttribute("aria-checked", "true");
  await expect(cards.filter({ hasText: "US Dollar" })).toHaveAttribute("aria-checked", "false");

  await rail.getByRole("link", { name: "Appearance" }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/, { timeout: 30_000 });
  const looks = page.locator("[data-web-settings]").getByRole("radiogroup", { name: "Appearance" }).getByRole("radio");
  await expect(looks).toHaveCount(3);
  await page.locator("[data-web-settings]").getByRole("radio", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.locator("[data-web-settings]").getByRole("radio", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("Language, Security, Limits and Delete account open in the same settings page", async ({ page, baseURL }) => {
  await webVersion(page, baseURL, 1024, 768);
  for (const [url, name] of [["/settings/language", "Language"], ["/settings/security", "Security"], ["/you/tiers", "Limits"], ["/delete-account", "Delete account"]] as const) {
    await page.goto(url);
    const web = page.locator("[data-web-settings]");
    await expect(web.getByRole("heading", { level: 2, name, exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(web.getByRole("navigation", { name: "Settings" }).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
});

// The computer version's check, 25 Dec 2026: these four still opened the phone column in an empty window.
test("/settings on a computer is the settings page, and Back from it opens Profile; a narrow window keeps the list", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
  const web = page.locator("[data-web-settings]"), rail = web.getByRole("navigation", { name: "Settings" });
  // Opened from a link, Back has no screen to return to: Currency goes to /settings, and that goes to Profile.
  await page.goto("/settings/currency");
  await page.waitForFunction(() => Boolean(window.history.state?.__salapiNavigation));
  await web.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/settings$/, { timeout: 30_000 });
  await expect(rail.getByRole("link", { name: "Account details" })).toHaveAttribute("aria-current", "page", { timeout: 30_000 });
  await expect(web.locator("~ *").first()).toBeHidden();
  await web.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/you$/, { timeout: 30_000 });

  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/settings");
  await expect(page.getByRole("region", { name: "Preferences" })).toBeVisible({ timeout: 30_000 });
  await expect(web).toBeHidden();
});

test("Send feedback on a computer opens over the wide Profile, on a narrow window over the settings list", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
  await page.goto("/you/feedback");
  await expect(page.getByRole("dialog", { name: "Send feedback" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#app-content [data-web-you]")).toBeVisible();
  expect(await page.locator("#app-content").evaluate(main => main.clientWidth)).toBe(1440);
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.getByRole("region", { name: "Preferences" })).toBeVisible();
  await expect(page.locator("#app-content [data-web-you]")).toHaveCount(0);
});

test("Verify your identity on a computer is one card in the middle of the window, without the menu", async ({ page, baseURL }) => {
  // A real check costs money: nothing here may open one.
  let opened = 0;
  await page.route("**/api/verification/didit/session", route => { opened++; return route.abort(); });
  await webVersion(page, baseURL, 1536, 1000);
  await page.goto("/you/kyc-tier");
  const card = page.locator("[data-kyc-screen]");
  await expect(card.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".sl-tabbar")).toHaveCount(0);
  await expect.poll(async () => {
    const box = (await card.boundingBox())!;
    return { width: box.width, across: Math.abs(box.x * 2 + box.width - 1536) <= 1, down: Math.abs(box.y * 2 + box.height - 1000) <= 1 };
  }).toEqual({ width: 560, across: true, down: true });
  // Taller than the window, the page scrolls to its end; the card has no scroller of its own.
  await page.setViewportSize({ width: 1280, height: 400 });
  expect(await card.evaluate(node => { const main = document.getElementById("app-content")!; main.scrollTo({ top: main.scrollHeight, behavior: "instant" });
    return node.scrollHeight <= node.clientHeight && node.getBoundingClientRect().bottom <= main.clientHeight; })).toBe(true);
  expect(opened).toBe(0);
});

// Owner, 22 Dec 2026: inviting friends is hidden for now (lib/referral.ts).
for (const view of ["phone", "web"] as const) {
  test(`the old invite addresses open You, and nothing links to them (${view})`, async ({ page, baseURL }) => {
    test.skip(!REFERRAL_HIDDEN, "inviting is open");
    if (view === "web") await webVersion(page, baseURL);
    for (const path of ["/you/invite", "/you/referrals"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/you$/, { timeout: 30_000 });
      await expect(page.getByText("Page not found")).toHaveCount(0);
    }
    for (const path of ["/you", "/settings", "/settings/currency"]) {
      await page.goto(path);
      await expect(page.locator('a[href*="/you/invite"], a[href*="/you/referrals"]')).toHaveCount(0);
      await expect(page.getByText("Invite friends", { exact: true })).toHaveCount(0);
    }
  });
}

test("Learn on a computer opens every guide with a rail of their titles, and a tap scrolls to one", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
  const settled = untilSettled(page);
  await page.goto("/learn");
  const web = page.locator("[data-web-learn]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "How Salapi works" })).toBeVisible();
  const rail = web.getByRole("navigation", { name: "How Salapi works" });
  await expect(rail.getByRole("button").first()).toHaveText("How do causes work?");
  await expect(rail.getByRole("button").first()).toHaveAttribute("aria-current", "true");
  await expect(web.getByRole("heading", { level: 2 })).toHaveCount(await rail.getByRole("button").count());
  await expect(web.getByRole("link", { name: "Privacy" })).toHaveCount(1);
  await expect(web.locator("~ *").first()).toBeHidden();

  await settled();
  const last = rail.getByRole("button").last();
  const title = await last.textContent();
  await last.click();
  await expect(last).toHaveAttribute("aria-current", "true");
  await expect(web.getByRole("heading", { level: 2, name: title! })).toBeInViewport();
});

test("Privacy and Terms on a computer read as a page with a rail of their headings", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
  for (const [url, name] of [["/privacy", "Privacy"], ["/terms", "Terms"]] as const) {
    await page.goto(url);
    const web = page.locator("[data-web-legal]");
    await expect(web.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
    const headings = web.getByRole("navigation", { name }).getByRole("button");
    expect(await headings.count()).toBeGreaterThan(2);
    await expect(web.getByRole("heading", { level: 2 })).toHaveCount(await headings.count());
  }
});

test("a narrower window keeps the phone screens, and without the web version nothing changes", async ({ page, baseURL }) => {
  await webVersion(page, baseURL, 900, 800);
  await page.goto("/settings/currency");
  await expect(page.locator("[data-web-settings]")).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: "Currency" }).getByRole("radio")).toHaveCount(4, { timeout: 30_000 });
  await expect(page.getByRole("radiogroup", { name: "Currency" }).first()).toBeVisible();
  await page.goto("/learn");
  await expect(page.locator("[data-web-learn]")).toBeHidden();
  await expect(page.locator("details summary").first()).toBeVisible({ timeout: 30_000 });

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const url of ["/settings/currency", "/settings/appearance", "/learn", "/privacy"]) {
    await page.goto(url);
    await expect(page.locator("main, body").first()).toBeVisible();
    await expect(page.locator("[data-web-settings], [data-web-learn], [data-web-legal]")).toHaveCount(0);
  }
  await expect(page.locator("[data-legal-page='privacy']")).toBeVisible({ timeout: 30_000 });
});
