import { expect, test, type Page } from "@playwright/test";

// Owner's QA, 17 Dec 2026 (web version, signed in): from You's Supported, a cause opened Quick donate; its View profile
// moved the address to /organizer/<handle> while the popup stayed over the page. The popups' hosts stay mounted across
// pages (components/WebView.tsx), so the popup closes itself whenever the page changes (useClosesOnPageChange), and
// View profile closes it before opening the profile, as Full page does. Back must not bring it back.
//
// The CI server lists the harness cause v3-90001 (organizer @harness_org) for the `salapi_e2e_phase` cookie; a guest's
// popup shows the organizer row too.

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause lists only on development and CI servers");
});

const popup = (page: Page) => page.getByTestId("web-quick-donate");

/** Opens Quick donate on the harness cause from /causes. The click handler loads after the page: a click before it opens
 *  the cause page, so go back to /causes and click again. */
async function openQuickDonate(page: Page) {
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').first();
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    await link.evaluate(anchor => (anchor as HTMLAnchorElement).click());
    await expect(popup(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

// `lost`: the dialog's `close` event never arrives. React hears no event while a page transition starts, and on a slow
// computer Chrome sends it just then (CI, 23 Dec 2026, at 85 to 155 ms a frame): the closed popup stayed mounted, and its
// cause opened no popup again until a reload.
for (const lost of [false, true]) test(`Quick donate closes when its View profile opens the organizer, and when Forward changes the page${lost ? ", also without the dialog's close event" : ""}`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  if (lost) await page.addInitScript(() => window.addEventListener("close", event => event.stopImmediatePropagation(), true));
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await openQuickDonate(page);

  // View profile: the profile opens with no popup over it.
  await popup(page).getByTestId("web-quick-organizer").click();
  await expect(page).toHaveURL(/\/organizer\/harness_org$/);
  await expect(popup(page)).toHaveCount(0);

  // Back to Causes: the popup stays closed.
  await page.goBack();
  await expect(page).toHaveURL(/\/causes$/);
  await page.waitForTimeout(500);
  await expect(popup(page)).toHaveCount(0);

  // Any page change closes it, not only its own links: Forward with the popup open.
  await openQuickDonate(page);
  await page.goForward();
  await expect(page).toHaveURL(/\/organizer\/harness_org$/);
  await expect(popup(page)).toHaveCount(0);
});
