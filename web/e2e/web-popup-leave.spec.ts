import { expect, test, type Locator, type Page } from "@playwright/test";
import { pageLink } from "./web-money";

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

// Ariq, 25 Dec 2026: Full page went unnoticed, and the title did nothing. Both are links to the cause's page, over the
// photos and in the story: a click closes the popup first; a middle click opens a tab and leaves the popup as it is.
test("the title and Full page open the cause's page from the photos and from the story, and close the popup", async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  const story = popup(page).getByTestId("web-quick-story");
  for (const inStory of [false, true]) for (const name of ["title", "Full page"]) {
    await openQuickDonate(page);
    if (inStory) await popup(page).getByTestId("web-quick-read-story").click();
    const link = name === "title" ? inStory ? story.locator("h2 a") : popup(page).getByTestId("web-quick-title")
      : inStory ? story.getByRole("link", { name: "Full page" }) : popup(page).getByTestId("web-quick-full-page");
    await expect(link).toHaveAttribute("href", "/cause/v3-90001");
    if (!inStory) {
      const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click({ button: "middle" })]);
      await tab.close();
      await expect(popup(page)).toBeVisible();
    }
    // By keyboard over the photos, by mouse in the story.
    if (inStory) await link.click(); else { await link.focus(); await page.keyboard.press("Enter"); }
    await expect(page).toHaveURL(/\/cause\/v3-90001$/);
    await expect(popup(page)).toHaveCount(0);
  }
});

// 25 Dec 2026: the second click of a double click on a cause landed on what the popup had just drawn there. It closed it
// (beside it, or on Close), left for another page (Full page, View profile) or turned its photo.
test("the rest of a double click that opens Quick donate presses nothing in it", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await page.route(/\/api\/public\/cause-campaign-v3\/catalog/, async route => {
    const response = await route.fetch(), json = await response.json();
    for (const cause of json.page?.causes ?? []) cause.media.push(...[1, 2].map(n => ({ ...cause.media[0], url: `https://salapi.invalid/more-${n}.jpg`, sha256: `${n}`.repeat(64), cover: false })));
    await route.fulfill({ response, json });
  });
  await openQuickDonate(page);
  const close = popup(page).getByRole("button", { name: "Close", exact: true }), photo = popup(page).getByRole("region", { name: "Photo 1 of 3" });
  const middle = async (at: Locator) => { const box = (await at.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
  const spots = { "beside it": [20, 450], Close: await middle(close), "Full page": await middle(popup(page).getByTestId("web-quick-full-page")),
    "View profile": await middle(popup(page).getByTestId("web-quick-organizer")), "a photo": await middle(photo) };
  await close.click();
  for (const [name, [x, y]] of Object.entries(spots)) {
    await expect(popup(page), name).toHaveCount(0);
    const link = await pageLink(page, "/cause/v3-90001");
    await link.evaluate((node, [left, top]) => { node.style.left = `${left - 16}px`; node.style.top = `${top - 16}px`; }, [x, y]);
    await page.mouse.click(x, y);
    await expect.poll(() => middle(close), `${name}: the popup stands where it ends up`).toEqual(spots.Close);
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect(photo, name).toBeVisible();
    await expect(popup(page), name).toHaveCount(1);
    await expect(page, name).toHaveURL(/\/causes$/);
    // From then on its clicks are the person's own: the next one closes it.
    await close.click();
  }
  await expect(popup(page)).toHaveCount(0);
});
