import { expect, test, type Page } from "@playwright/test";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase";

// Laptop windows (audit, 22 Dec 2026). On /vault the banner's title, laid over the photo, printed across the organizer's
// name once it took three lines (Vietnamese always, English on a 709 px tall window). Home's "Phone version" sat on the
// week list, and Tab stopped on buttons under the floating dock.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

const web = (page: Page, baseURL: string, locale = "en") => page.context().addCookies(
  [["salapi_view", "web"], ["salapi_e2e_phase", "default"], ["salapi_locale", locale]].map(([name, value]) => ({ name, value, url: baseURL })));

// Each disaster has a closed cause (v3) and the one that takes donations now (v4): the banner shows a slide per disaster.
const feedOf = (key: "v3" | "v4") => DISASTER_SHOWCASES.filter(showcase => showcase.routeId.startsWith(`${key}-`)).map(showcase => ({
  id: showcase.routeId.slice(3), title: showcase.chainTitle, summary: "Fixture", story: "Fixture", location: "Guiuan, Eastern Samar, Philippines",
  coverSrc: "https://example.com/cover.jpg", media: [{ url: "https://example.com/cover.jpg", cover: true }], goal: "15000000000", raised: "1200000000",
  createdAt: "1796000000", state: key === "v4" ? "Funding" : "AwaitingProof", fundingDeadline: "1799000000", organizer: "organizer_name", organizerPhoto: null, donors: 12,
}));

for (const [width, height] of [[1536, 709], [1100, 750], [1440, 900]]) {
  for (const locale of ["en", "vi"]) {
    test(`the Vault banner's words clear the organizer and the pills (${width}x${height}, ${locale})`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await web(page, baseURL!, locale);
      for (const key of ["v3", "v4"] as const)
        await page.route(`**/api/public/cause-campaign-${key}/featured-disaster`, route => route.fulfill({ json: { ok: true, featured: feedOf(key)[0], disasters: feedOf(key) } }));
      await page.goto("/vault");
      const banner = page.locator('[data-web-vault] [aria-roledescription="carousel"]');
      await expect(banner.locator("h2")).toBeVisible({ timeout: 30_000 });
      for (let slide = 0; slide < 2; slide++) {
        if (slide) await banner.press("ArrowRight");
        const boxes = await banner.evaluate(node => {
          const box = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
          const foot = node.querySelector("h2")!.parentElement!;
          return { by: box([...node.querySelectorAll("b")].find(el => el.textContent!.includes("@organizer_name"))!.parentElement!), words: [...foot.children].map(box),
            pills: box(node.querySelector("[class*=pills]")!), banner: box(node) };
        });
        for (const words of boxes.words) {
          expect(words.top, "the words start under the organizer").toBeGreaterThan(boxes.by.bottom);
          expect(words.bottom, "the words end inside the banner").toBeLessThan(boxes.banner.bottom);
          const apart = words.right <= boxes.pills.left || words.left >= boxes.pills.right || words.bottom <= boxes.pills.top || words.top >= boxes.pills.bottom;
          expect(apart, "the words clear the pills").toBe(true);
        }
      }
      expect(await banner.locator("[class*=pills] button[aria-current]").count(), "one pill per disaster").toBe(2);
    });
  }
}

test("Tab never stops on a control under the dock", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  // Learn on a short window: long enough on every server for Tab to scroll it.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await web(page, baseURL!);
  for (const route of ["/learn", "/"]) {
    await page.goto(route);
    await expect(page.locator(".sl-tabbar")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#app-content h1, #app-content [data-testid=home-wordmark]").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("load");
    for (let stop = 0; stop < 30; stop++) {
      await page.keyboard.press("Tab");
      const under = await page.evaluate(() => {
        const at = document.activeElement!, dock = document.querySelector(".sl-tabbar")!;
        if (at === document.body || dock.contains(at) || !at.closest("#app-content")) return null;
        const a = at.getBoundingClientRect(), d = dock.getBoundingClientRect();
        const wide = Math.min(a.right, d.right) - Math.max(a.left, d.left), tall = Math.min(a.bottom, d.bottom) - Math.max(a.top, d.top);
        // A panel taller than the room above the dock always reaches it; what counts is a control hidden there.
        return a.height < 400 && wide > 1 && tall > 1 ? `${at.tagName} ${at.textContent!.trim().slice(0, 40)}: ${Math.round(tall)} px` : null;
      });
      expect(under, `${route}, Tab ${stop + 1}`).toBeNull();
    }
  }
});

test("Phone version never covers Home's content on a laptop", async ({ page, baseURL }) => {
  await web(page, baseURL!, "vi");
  for (const [width, height] of [[1280, 720], [1440, 900], [1700, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const button = page.getByTestId("web-phone-version");
    await expect(button).toBeVisible({ timeout: 30_000 });
    // In the page's own flow, not over it, and last: under the week's causes whether or not the LIVE strip has a row.
    await expect(button).toHaveCSS("position", "static");
    expect(await button.evaluate(node => [...node.parentElement!.children].filter(el => el !== node && el.getBoundingClientRect().height > 0)
      .every(el => el.getBoundingClientRect().bottom <= node.getBoundingClientRect().top)), "the last part of the page").toBe(true);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(page.getByTestId("web-phone-version")).toHaveCSS("position", "fixed");
});

test("a link to nothing is one card in the middle of a computer's window, and the phone keeps its page", async ({ page, baseURL }) => {
  await web(page, baseURL!, "vi");
  for (const path of ["/no-such-page", "/cause/v3-999999", "/organizer/no_such_organizer"]) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(path);
    const card = page.locator("[data-web-missing]");
    await expect(card, path).toBeVisible({ timeout: 30_000 });
    const box = (await card.boundingBox())!;
    expect(box.width, path).toBe(560);
    expect(Math.abs(box.x + box.width / 2 - 640), path).toBeLessThanOrEqual(1);
    expect(box.y, path).toBeGreaterThanOrEqual(24);
    // Clear of the dock, whose + starts 96 px above the window's edge.
    expect(box.y + box.height, path).toBeLessThanOrEqual(720 - 96);
    expect(await page.locator(".sl-main").evaluate(main => main.scrollHeight - main.clientHeight), `${path} does not scroll`).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await card.boundingBox())!.width, path).toBe(390);
  }
});
