import { devices, expect, test, type Locator, type Page } from "@playwright/test";

// The phone mockup on an iPad (owner's report, real iPad Safari, 2026-12-06): on the landing's Home and Try the App
// pages the phone was drawn tiny (about 60 and 150 px tall) and upside down. Its scale came from
// tan(atan2(100dvh - Npx, 868px)), and that Safari read the angle atan2() gives in degrees as radians, so the scale was
// small and negative. The scale is now plain arithmetic on the window's size as numbers (--vw-n / --vh-n, written by a
// head script; lib/ui/viewport-size.ts and public/landing/index.html). These checks load each phone at iPad sizes in
// WebKit and assert it is upright (no rotation, no negative scale), big enough to use, inside the window, and that the
// scale is the one the numbers give.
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

for (const name of IPADS) {
  for (const landscape of [false, true]) {
    // defaultBrowserType forces a new worker, so it may not be set inside a describe; the file already uses WebKit.
    const device = { ...devices[landscape ? `${name} landscape` : name] } as Partial<(typeof devices)[string]>;
    delete device.defaultBrowserType;
    test.describe(`${name}${landscape ? " landscape" : ""}`, () => {
      test.use(device);

      test("the landing's Home phone is upright and sized like the design", async ({ page }) => {
        await page.goto("/landing", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-lp", "hero");
        const geometry = await phoneGeometry(page, page.locator(".stage-lp .device"));
        expectUpright(geometry, 450);
        const { vw, vh } = geometry.numbers;
        // lp.css: tablet (640-1023 wide) the phone under the panel; desktop (1024+) beside it, at most 0.88.
        const expected = vw >= 1024
          ? Math.min(0.88, (vh - 72 - 32) / 868, (vw - 620) / 700)
          : Math.min(1, (vh - 48) / 868, (vw - 48) / 700);
        expect(geometry.a).toBeCloseTo(expected, 4);
      });

      test("Try the App shows the live app in an upright phone that fills the page's height", async ({ page }) => {
        await page.goto("/landing?view=app", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-lp", "app");
        const geometry = await phoneGeometry(page, page.locator(".stage .device"));
        expectUpright(geometry, 600);
        const { vw, vh } = geometry.numbers;
        const expected = Math.min(1, vw >= 900 ? (vh - 72 - 40) / 868 : (vh - 160) / 868);
        expect(geometry.a).toBeCloseTo(expected, 4);
        expect(geometry.top + geometry.height).toBeLessThanOrEqual(geometry.viewport.height + 1);
        // The app inside is the right way up too: its tab bar is at the foot of the phone, not the top.
        const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
        await expect(app.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
        const nav = page.locator('iframe[title="Interactive Salapi app preview"]');
        const frameBox = (await nav.boundingBox())!;
        const tabBar = await app.getByRole("navigation", { name: "Main navigation", exact: true }).boundingBox();
        expect(tabBar).not.toBeNull();
        expect(tabBar!.y).toBeGreaterThan(frameBox.y + frameBox.height / 2);
      });

      test("the app opened by itself keeps an upright phone frame", async ({ page }) => {
        await page.goto("/app", { waitUntil: "domcontentloaded" });
        await expect(page.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
        const geometry = await phoneGeometry(page, page.locator(".sl-preview-device"));
        expectUpright(geometry, 600);
        expect(geometry.a).toBeCloseTo(Math.min(1, (geometry.numbers.vh - 48) / 868), 4);
      });
    });
  }
}
