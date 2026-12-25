import { test, expect, type Page } from "@playwright/test";
import { homeFit } from "../lib/home-fit";
import { homeCopy } from "../lib/i18n/revamp-home";

// An organizer's Home: their own causes first, then what fits under them. It stood half empty on 23 Dec 2026 because no
// test drew Home for an account that owns a Cause v5 (every other Home spec is a guest's).
const phones = [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 320, height: 640 }];

async function open(page: Page, causes: string, donate = "", locale = "en") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies([{ name: "salapi_locale", value: locale, url: test.info().project.use.baseURL! }]);
  const response = await page.goto(`/qa-home-organizer?causes=${causes}&donate=${donate}`);
  test.skip(response?.status() === 404, "The organizer's Home is drawn from sample data on development and CI servers only.");
  const { width, height } = page.viewportSize()!;
  // Home takes its size once the page's code is in.
  await expect(page.getByTestId("home-dashboard")).toHaveAttribute("data-fit", homeFit(width, height).tier);
  await expect(page.getByTestId("home-dashboard")).toHaveCSS("zoom", String(homeFit(width, height).zoom));
  await expect(page.getByTestId("home-your-causes")).toBeVisible();
}

/** What stands under the organizer's list, in the phone's own pixels. */
const measure = (page: Page) => page.evaluate(() => {
  const seen = (element: Element | null | undefined) => {
    const box = element?.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0 ? box : null;
  };
  const main = document.querySelector<HTMLElement>("#app-content")!;
  const nav = document.querySelector("nav.sl-tabbar")!.getBoundingClientRect().top;
  const list = seen(document.querySelector('[data-testid="home-your-causes"]'))!;
  const live = seen(document.querySelector('[data-testid="home-donation-ticker"]'));
  const donate = seen(document.querySelector('section[aria-labelledby="prototype-home-causes"]'));
  const card = document.querySelector<HTMLElement>('[data-testid="home-cause-pick"]');
  const cardBox = seen(card);
  const photo = seen(card?.querySelector("img")?.closest("button > span"));
  const title = card?.querySelector("strong");
  return {
    rows: document.querySelectorAll('[data-testid="home-your-causes"] li').length,
    scrolls: main.scrollHeight - main.clientHeight, sideways: main.scrollWidth - main.clientWidth,
    listBottom: list.bottom, live: live && { top: live.top, bottom: live.bottom }, donateTop: donate?.top ?? null,
    left: nav - Math.max(list.bottom, live?.bottom ?? 0, donate?.bottom ?? 0),
    card: cardBox && photo && title ? {
      photo: Math.min(photo.width, photo.height), shape: photo.width / photo.height, nav: nav - cardBox.bottom,
      // How far any line of the card stands out of it, at the top or at the bottom.
      out: Math.max(...[...card!.children].map(seen).filter(box => box !== null).map(box => Math.max(box.bottom - cardBox.bottom, cardBox.top - box.top))),
      titleCut: title.scrollHeight - title.clientHeight,
      money: seen(card!.lastElementChild)!.height,
    } : null,
  };
});

for (const phone of phones) for (const causes of [1, 2, 3]) {
  test(`organizer's Home with ${causes} own cause(s) fills ${phone.width}x${phone.height} without scrolling`, async ({ page }) => {
    await page.setViewportSize(phone);
    for (const locale of ["en", "tl", "id", "vi"]) for (const long of [false, true]) {
      // Long: as long as a cause's title may be, 90 characters.
      await open(page, String(causes), long ? "long" : "", locale);
      const home = await measure(page);
      const where = `${locale}${long ? ", a long title" : ""}: ${JSON.stringify(home)}`;
      expect(home.rows, where).toBe(causes);
      expect(home.scrolls, where).toBeLessThanOrEqual(0);
      expect(home.sideways, where).toBeLessThanOrEqual(0);
      // Never an empty lower half again: under 30 px is left over the tab bar, and nothing slides under it.
      expect(home.left, where).toBeGreaterThanOrEqual(0);
      expect(home.left, where).toBeLessThan(30);
      // Their money stays first. Donate stands under it; three causes on a short phone leave room for the LIVE strip only.
      if (causes === 3 && phone.height < 700) {
        expect(home.live, where).not.toBeNull();
        expect(home.card, where).toBeNull();
        continue;
      }
      expect(home.donateTop, where).toBeGreaterThanOrEqual(home.live?.bottom ?? home.listBottom);
      expect(home.card, where).not.toBeNull();
      // No squashed photo, no line out of the card, no cut title or amount.
      expect(home.card!.photo, where).toBeGreaterThanOrEqual(72);
      expect(home.card!.shape, where).toBeLessThan(3);
      expect(home.card!.out, where).toBeLessThanOrEqual(1.5);
      expect(home.card!.titleCut, where).toBeLessThanOrEqual(1);
      expect(home.card!.money, where).toBeGreaterThanOrEqual(17);
    }
  });
}

test("organizer's Home holds its shape while Donate loads, fails or has nothing open", async ({ page }) => {
  for (const phone of phones) for (const causes of [1, 2, 3]) for (const donate of ["loading", "unavailable", "none"]) {
    await page.setViewportSize(phone);
    await open(page, String(causes), donate);
    const { where, inside, scrolls } = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>("#app-content")!;
      const nav = document.querySelector("nav.sl-tabbar")!.getBoundingClientRect().top;
      const parts = [...document.querySelectorAll('section[aria-labelledby="prototype-home-causes"] *')]
        .filter(part => !part.closest(".sr-only")).map(part => part.getBoundingClientRect()).filter(box => box.width > 0 && box.height > 0);
      return { where: parts.length, inside: nav - Math.max(0, ...parts.map(box => box.bottom)), scrolls: main.scrollHeight - main.clientHeight };
    });
    const label = `${phone.width}x${phone.height}, ${causes} cause(s), ${donate}, ${where} parts`;
    expect(scrolls, label).toBeLessThanOrEqual(0);
    expect(inside, label).toBeGreaterThanOrEqual(0);
  }
});

test("the Stellar mark stays whole on the balance card beside the longest label", async ({ page }) => {
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await open(page, "1", "", "tl");
    // Everyone but an organizer reads "Total balance" here, and only an organizer's Home can be drawn without signing in.
    const mark = await page.getByRole("img", { name: "Powered by Stellar" }).evaluate((image, label) => {
      image.parentElement!.querySelector("span > span")!.textContent = label;
      const box = image.getBoundingClientRect();
      return { width: box.width, past: Math.round(box.right - image.parentElement!.getBoundingClientRect().right) };
    }, homeCopy("tl", "Total balance"));
    expect(mark.past, JSON.stringify({ width, ...mark })).toBeLessThanOrEqual(0);
    expect(mark.width, JSON.stringify({ width, ...mark })).toBeGreaterThan(30);
  }
});
