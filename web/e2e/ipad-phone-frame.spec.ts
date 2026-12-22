import { devices, expect, test, type Locator, type Page } from "@playwright/test";

// The phone mockup on an iPad (owner's report, real iPad Safari, 2026-12-06): on the landing's Home and Try the App
// pages the phone was drawn tiny (about 60 and 150 px tall) and upside down. Its scale came from
// tan(atan2(100dvh - Npx, 868px)), and that Safari read the angle atan2() gives in degrees as radians, so the scale was
// small and negative. The scale is now plain arithmetic on the window's size as numbers (--vw-n / --vh-n, written by a
// head script; lib/ui/viewport-size.ts and public/landing/index.html). These checks load each phone at iPad sizes in
// WebKit and assert it is upright (no rotation, no negative scale), big enough to use, inside the window, and that the
// scale is the one the numbers give. Since 10 Dec 2026 (owner) only the landing's Home in landscape (1024 px wide or more)
// draws a phone on an iPad: in portrait the Home is one column with no phone, and Try the App and the app itself open
// full screen, as on a phone.
test.use({ browserName: "webkit", serviceWorkers: "block" });

const IPADS = ["iPad Pro 11", "iPad (gen 7)", "iPad Mini"] as const;

async function phoneGeometry(page: Page, device: Locator) {
  return device.evaluate(element => {
    const box = element.getBoundingClientRect();
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    const root = document.documentElement;
    return {
      a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d,
      height: box.height, width: box.width, top: box.top, left: box.left, right: box.right,
      viewport: { width: root.clientWidth, height: root.clientHeight },
      numbers: { vw: Number(root.style.getPropertyValue("--vw-n")), vh: Number(root.style.getPropertyValue("--vh-n")) },
    };
  });
}

function expectUpright(geometry: Awaited<ReturnType<typeof phoneGeometry>>, minHeight: number) {
  // Upright: a pure positive scale, the same on both axes.
  expect(geometry.a).toBeGreaterThan(0);
  expect(geometry.d).toBeGreaterThan(0);
  expect(Math.abs(geometry.b)).toBeLessThan(1e-6);
  expect(Math.abs(geometry.c)).toBeLessThan(1e-6);
  expect(geometry.a).toBeCloseTo(geometry.d, 6);
  expect(geometry.a).toBeLessThanOrEqual(1);
  // Big enough to read and use, and inside the window.
  expect(geometry.height).toBeGreaterThanOrEqual(minHeight);
  expect(geometry.left).toBeGreaterThanOrEqual(-1);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewport.width + 1);
  // The head script wrote the window's size as numbers.
  expect(geometry.numbers).toEqual({ vw: geometry.viewport.width, vh: geometry.viewport.height });
}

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

      test(landscape ? "the landing's Home phone is upright and sized like the design" : "the landing's Home is one column with no phone", async ({ page }) => {
        await page.goto("/landing", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-lp", "hero");
        if (!landscape) {
          // lp.css: a tablet (640-1023 wide) has one column and no hand; the app never loads behind it (landing.js).
          await expect(page.locator(".stage-lp .device-slot")).toBeHidden();
          await expect(page.locator("iframe.live-app")).not.toHaveAttribute("src", /./);
          return;
        }
        const geometry = await phoneGeometry(page, page.locator(".stage-lp .device"));
        expectUpright(geometry, 450);
        const { vw, vh } = geometry.numbers;
        // lp.css: desktop (1024+) the phone beside the panel, at most 0.88.
        expect(vw).toBeGreaterThanOrEqual(1024);
        expect(geometry.a).toBeCloseTo(Math.min(0.88, (vh - 72 - 32) / 868, (vw - 620) / 700), 4);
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
