import { devices, expect, test, type Page } from "@playwright/test";

// The phone mockup on an iPad (owner's report, real iPad Safari, 2026-12-06): on the landing's Home and Try the App
// pages the phone was drawn tiny (about 60 and 150 px tall) and upside down. Its scale came from
// tan(atan2(100dvh - Npx, 868px)), and that Safari read the angle atan2() gives in degrees as radians, so the scale was
// small and negative. The scale is now plain arithmetic on the window's size as numbers (--vw-n / --vh-n, written by a
// head script; lib/ui/viewport-size.ts and public/landing/index.html; scripts/landing-parity.test.mts keeps it so).
// Since 10 Dec 2026 (owner) Try the App and the app itself open full screen on an iPad, as on a phone, and since 23 Dec
// 2026 (Ariq) the landing's Home has two drawings and no phone at any size: sideways WebKit draws both panels inside the
// window, upright they start on the first screen and go on below it.
test.use({ browserName: "webkit", serviceWorkers: "block" });

const IPADS = ["iPad Pro 11", "iPad (gen 7)", "iPad Mini"] as const;

// The app on a touch screen: full height, unscaled and unrounded, no status bar or island drawn, no marketing panel,
// and its tab bar at the foot of the window.
async function expectFullScreenApp(page: Page, landscape = false) {
  const frame = page.locator(".sl-app-frame");
  await expect(frame).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".lp-bar")).toHaveCount(0);
  await expect(page.locator(".sl-preview-device")).toHaveCSS("transform", "none");
  await expect(page.locator(".sl-preview-device")).toHaveCSS("border-radius", "0px");
  await expect(page.locator(".sl-prototype-statusbar")).toBeHidden();
  await expect(page.locator(".sl-preview-island")).toBeHidden();
  await expect(page.locator(".sl-marketing")).toBeHidden();
  const box = await frame.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top, height: rect.height, left: rect.left, width: rect.width, window: document.documentElement.clientHeight, windowWidth: document.documentElement.clientWidth };
  });
  expect(box.top).toBe(0);
  // Upright the app takes the whole width (owner, 11 Dec 2026); sideways from 1024 px it is a 480 px column in the
  // middle, never the phone layout stretched across (farreledwin/salapi#28, 18 Dec 2026).
  const column = landscape && box.windowWidth >= 1024;
  expect(box.width).toBe(column ? 480 : box.windowWidth);
  expect(Math.abs(box.left - (box.windowWidth - box.width) / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.height - box.window)).toBeLessThanOrEqual(1);
  const tabBar = await page.getByRole("navigation", { name: "Main navigation", exact: true }).boundingBox();
  expect(tabBar).not.toBeNull();
  expect(tabBar!.y).toBeGreaterThan(box.window / 2);
}

for (const name of IPADS) {
  for (const landscape of [false, true]) {
    // defaultBrowserType forces a new worker, so it may not be set inside a describe; the file already uses WebKit.
    const device = { ...devices[landscape ? `${name} landscape` : name] } as Partial<(typeof devices)[string]>;
    delete device.defaultBrowserType;
    test.describe(`${name}${landscape ? " landscape" : ""}`, () => {
      test.use(device);

      test("the landing's Home shows the two panels and no phone", async ({ page }) => {
        await page.goto("/landing", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-lp", "hero");
        await page.waitForLoadState("load");
        await expect(page.locator(".stage-lp .device-slot")).toBeHidden();
        await expect(page.locator("iframe.live-app")).not.toHaveAttribute("src", /./);
        const fit = await page.locator(".hs").evaluate((scene, landscape) => {
          const box = scene.getBoundingClientRect();
          return { big: box.height > 300, across: document.documentElement.scrollWidth - innerWidth,
            seen: landscape ? box.top >= 0 && box.bottom <= innerHeight + 0.5 : box.top <= innerHeight - 200,
            drawn: [...scene.querySelectorAll("img")].every(image => image.complete && image.naturalWidth > 0) };
        }, landscape);
        expect(fit).toEqual({ big: true, across: 0, seen: true, drawn: true });
      });

      // Owner, 10 Dec 2026 (real iPad Safari): Try the App drew the app inside a phone. A tablet is a touch screen, so
      // it opens the app itself, full screen: no landing bar, no drawn phone, the tab bar at the foot of the window.
      test("Try the App opens the app itself, full screen, with no phone drawn", async ({ page }) => {
        await page.goto("/landing", { waitUntil: "domcontentloaded" });
        const tryApp = page.getByRole("navigation", { name: "Pages", exact: true }).getByRole("link", { name: "Try the App", exact: true });
        await expect(tryApp).toHaveAttribute("href", "/app");
        await tryApp.click();
        await expect(page).toHaveURL(/\/app$/);
        await expectFullScreenApp(page, landscape);
      });

      test("a shared phone-page link opens its screen in the app itself", async ({ page }) => {
        await page.goto("/landing?view=app#/causes", { waitUntil: "domcontentloaded" });
        await expect(page).toHaveURL(/\/causes$/, { timeout: 20000 });
        await expect(page.locator(".lp-bar")).toHaveCount(0);
        await expect(page.getByRole("heading", { name: "Donate", exact: true })).toBeVisible({ timeout: 20000 });
      });

      test("the app opened by itself fills the window, with no phone frame and no side panel", async ({ page }) => {
        await page.goto("/app", { waitUntil: "domcontentloaded" });
        await expectFullScreenApp(page, landscape);
      });
    });
  }
}
