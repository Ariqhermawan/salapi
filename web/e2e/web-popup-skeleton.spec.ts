import { expect, test, type Page } from "@playwright/test";

// Owner, 17 Dec 2026: "buka donasi itu ada jeda yg terlihat seperti website murahan". On a computer the web version's
// popups keep the form's shape (WebFrameSkeleton) where their frame goes until the frame shows its form, then fade it
// in: never an empty panel. Contribute runs here (its frame renders without Supabase); Quick donate shares the hook
// (components/web/useFrameReady.ts) but gives a CI guest no frame. The frame's page is held back 1.5 s, as a slow
// network would, so the shape is on screen long enough to read.

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The held-back frame runs only on development and CI servers");
});

/** Every animation frame from the open: is the shape drawn, is the frame drawn, is the form in the frame. */
function sample(page: Page) {
  return page.evaluate(() => {
    const samples: Array<{ t: number; shape: boolean; frame: boolean; form: boolean }> = [];
    const start = performance.now();
    const drawn = (element: Element | null | undefined) => {
      if (!element) return false;
      const style = getComputedStyle(element);
      return style.visibility === "visible" && Number(style.opacity) > 0.05;
    };
    const tick = () => {
      const popup = document.querySelector('[data-testid="web-contribute"]');
      const frame = popup?.querySelector("iframe");
      let form = false;
      try { form = Boolean(frame?.contentDocument?.querySelector("#disaster-contribution")); } catch { /* not readable yet */ }
      if (popup) samples.push({ t: Math.round(performance.now() - start), shape: drawn(popup.querySelector('[data-testid="web-frame-skeleton"]')), frame: drawn(frame), form });
      if (performance.now() - start < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    (window as unknown as { popupSamples: typeof samples }).popupSamples = samples;
  });
}

for (const theme of ["light", "dark"]) {
  test(`Contribute shows the form's shape, never an empty panel, then fades its form in (${theme})`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
    await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
    await page.route("**/vault/contribute", async route => {
      if (route.request().resourceType() === "document") await new Promise(resolve => setTimeout(resolve, 1500));
      return route.fallback();
    });
    await page.goto("/learn");
    await page.waitForLoadState("load");

    const popup = page.getByTestId("web-contribute");
    // The popup's host listens once the page has hydrated: ask until it opens.
    await expect(async () => {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("salapi:web-contribute", { detail: "Contribute" })));
      await expect(popup).toBeAttached({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await sample(page);
    const shape = popup.getByTestId("web-frame-skeleton");
    await expect(shape).toBeVisible();
    await expect(shape).toHaveAttribute("role", "status");
    await expect(shape).toHaveAttribute("aria-busy", "true");
    // Close stays above the shape, so the popup can be left while it loads.
    const close = popup.getByRole("button", { name: "Close" });
    const box = (await close.boundingBox())!;
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label"), { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe("Close");

    await expect(page.frameLocator('[data-testid="web-contribute"] iframe').locator("#disaster-contribution")).toBeVisible({ timeout: 15_000 });
    await expect(shape).toHaveAttribute("data-ready", "true");
    await expect(shape).toBeHidden();
    await expect(shape).not.toHaveAttribute("role", "status");
    await expect.poll(() => popup.locator("iframe").evaluate(frame => Number(getComputedStyle(frame).opacity))).toBe(1);

    const samples = await page.evaluate(() => (window as unknown as { popupSamples: Array<{ t: number; shape: boolean; frame: boolean; form: boolean }> }).popupSamples);
    expect(samples[0]?.shape, "the shape is there from the popup's first frame").toBe(true);
    expect(samples.filter(at => !at.shape && !at.frame).map(at => at.t), "no frame without the shape or the form").toEqual([]);
    expect(samples.filter(at => at.frame && !at.form).map(at => at.t), "the frame is drawn only with its form").toEqual([]);
  });
}
