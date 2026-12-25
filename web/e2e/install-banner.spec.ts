import { expect, test, type Page } from "@playwright/test";

// The install banner is an overlay, so it may lie only where no control is (components/InstallBanner.tsx).
test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

/** Chrome's offer to install, heard by the app (it calls preventDefault once its code is awake), and drawn. */
async function offerInstall(page: Page) {
  await expect.poll(() => page.evaluate(async () => {
    const offer = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: async () => {}, userChoice: new Promise(() => {}) });
    dispatchEvent(offer);
    await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    return offer.defaultPrevented;
  })).toBe(true);
}

/** The controls the banner lies over: none when it is not on this screen. */
const covered = (page: Page) => page.evaluate(() => {
  const banner = document.querySelector('[data-testid="install-banner"]');
  const at = banner?.getBoundingClientRect();
  if (!banner || !at?.height) return [];
  return [...document.querySelectorAll<HTMLElement>("a[href], button, input, summary, [role=button]")].filter(control => {
    const box = control.getBoundingClientRect();
    return !banner.contains(control) && !control.closest(".sl-skip") && box.width > 0 && box.height > 0
      && box.left < at.right && box.right > at.left && box.top < at.bottom && box.bottom > at.top;
  }).map(control => control.getAttribute("aria-label") ?? control.innerText.trim());
});

test("the install banner covers no control on any screen, and still shows where there is room", async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of ["/app", "/causes", "/you", "/activity", "/learn", "/signin", "/send"]) {
    await page.goto(path);
    await offerInstall(page);
    expect(await covered(page), path).toEqual([]);
  }
  for (const locale of ["en", "id", "tl", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: new URL(page.url()).origin }]);
    await page.goto("/notifications");
    await offerInstall(page);
    await expect(page.getByTestId("install-banner")).toBeVisible();
    expect(await covered(page), `/notifications in ${locale}`).toEqual([]);
  }
  // A shorter phone has no empty strip there.
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(page.getByTestId("install-banner")).toBeHidden();
});
