import { expect, test, type Page } from "@playwright/test";
import { REFERRAL_HIDDEN } from "../lib/referral";

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp!"): on a computer with
// the web version on, the settings pages, Learn and the legal pages have their own layout (title row, sticky rail, wide
// content), not the 480 px phone column. These pages read no live data, so this runs on any server.

test.use({ isMobile: false, hasTouch: false });

const RAIL = ["Username", "Account details", ...(REFERRAL_HIDDEN ? [] : ["Invite friends"]), "Your causes", "Saved causes", "Language", "Currency", "Appearance",
  "Notifications", "Security", "Help center", "Contact support", "Privacy", "Terms"];

async function webVersion(page: Page, baseURL: string | undefined, width = 1440, height = 900) {
  await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
  await page.setViewportSize({ width, height });
}

test("Currency on a computer is the settings page: rail of every setting, the currencies as cards", async ({ page, baseURL }) => {
  await webVersion(page, baseURL);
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

  await page.waitForLoadState("networkidle");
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

test("Language and Security open in the same settings page", async ({ page, baseURL }) => {
  await webVersion(page, baseURL, 1024, 768);
  for (const [url, name] of [["/settings/language", "Language"], ["/settings/security", "Security"]] as const) {
    await page.goto(url);
    const web = page.locator("[data-web-settings]");
    await expect(web.getByRole("heading", { level: 2, name, exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(web.getByRole("navigation", { name: "Settings" }).getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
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

  await page.waitForLoadState("networkidle");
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
