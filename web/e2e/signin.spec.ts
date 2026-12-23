import { test, expect } from "@playwright/test";

test.describe("sign-in safety", () => {
  test.beforeEach(({ baseURL }) => {
    test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
      "This smoke test targets the local build without Supabase credentials");
  });

  test("does not pretend email sign-in succeeded when Supabase is absent", async ({ page }) => {
    await page.goto("/signin?next=%2Ftransparency");
    const main = page.locator("#app-content");
    await expect(main.getByRole("heading", { name: "Sign in to Salapi", exact: true })).toBeVisible();
    // No open cause to show here (CI has no catalog): the drawing stands in for the photos.
    await expect(main.locator('img[src*="doodle-people.png"]')).toBeVisible();
    await expect(main.getByRole("button", { name: "Not now", exact: true })).toBeVisible();
    await expect(main.getByText(/Sandbox sign-in seam/)).toBeVisible();
    // Email and password are off the public screen, at their own address, where nothing can be sent without Supabase.
    await expect(main.locator("form, input")).toHaveCount(0);
    await expect(main.getByText(/email/i)).toHaveCount(0);
    await page.goto("/signin?email=1&next=%2Ftransparency");
    await expect(main.getByLabel("Email", { exact: true })).toBeDisabled();
    await expect(main.getByLabel("Password", { exact: true })).toBeDisabled();
    await expect(main.getByRole("button", { name: "Sign in", exact: true })).toBeDisabled();
  });

  test("the email form is never in the page's own HTML, where a browser would send the password in the address", async ({ page }) => {
    const html = await (await page.request.get("/signin?email=1")).text();
    expect(html).toContain("Sign in to Salapi");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="password"');
  });

  test("the cause photos fill what the sign-in leaves: one page on every phone and language, still for reduced motion", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await page.context().addCookies([{ name: "salapi_e2e_wall", value: "1", url: baseURL! }]);
    const main = page.locator("#app-content");
    const wall = main.getByTestId("signin-wall");
    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      for (const locale of ["en", "tl", "id", "vi"]) {
        await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
        await page.goto("/signin?next=%2Fapp");
        await expect(main.getByRole("img", { name: "Stellar" })).toBeInViewport({ ratio: 1 });
        const at = `${locale} ${viewport.width}x${viewport.height}`;
        const fit = await main.evaluate(element => [element.scrollHeight - element.clientHeight, element.scrollWidth - element.clientWidth]);
        expect(fit.every(extra => extra <= 0), `${at} scrolls by ${fit}`).toBe(true);
        const box = (await wall.boundingBox())!;
        expect(box.height, at).toBeGreaterThan(viewport.height / 5);
        // Every row still reaches the far edge at the end of its way (a third of its length).
        const ends = await wall.evaluate(element => [...element.children].filter(row => (row as HTMLElement).offsetWidth)
          .map(row => (row as HTMLElement).offsetLeft + (row as HTMLElement).offsetWidth * 2 / 3));
        expect(Math.min(...ends), `${at}: no bare end`).toBeGreaterThan(viewport.width);
        expect([box.x, box.width], `${at}: edge to edge`).toEqual([0, viewport.width]);
      }
    }
    const moving = () => wall.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length);
    expect(await moving()).toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await moving()).toBe(0);
  });

  test("explains a Google callback failure without exposing provider details", async ({ page }) => {
    await page.goto("/signin?error=oauth&next=%2Fsend&error_description=private-provider-detail");
    const alert = page.locator("#app-content").getByRole("alert");
    await expect(alert).toHaveText("Google sign-in did not complete. Please try again.");
    await expect(page.locator("body")).not.toContainText("private-provider-detail");
  });

  test("keeps the sign-in screen complete on compact phones and desktop", async ({ page }) => {
    const main = page.locator("#app-content");
    const screen = main.locator(":scope > div > div").first();
    const viewports = [
      { width: 390, height: 844 },
      { width: 320, height: 568 },
      { width: 1280, height: 800 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto("/signin?next=%2Fapp");
      await expect(main.getByRole("heading", { name: "Sign in to Salapi", exact: true })).toBeVisible();
      await expect(main.getByRole("button", { name: "Not now", exact: true })).toBeVisible();
      await expect(main.getByRole("link", { name: "Terms", exact: true })).toHaveAttribute("href", "/terms");
      await expect(main.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute("href", "/privacy");
      await expect(main.getByRole("link", { name: "Terms", exact: true })).toBeVisible();
      await expect(main.getByRole("img", { name: "Stellar" })).toBeInViewport();
      // The screen lets the frame's page colour and wave mesh show through (globals.css `.sl-app-frame::before`).
      await expect(screen).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(page.locator(".sl-app-frame")).toHaveCSS("background-color", "rgb(247, 247, 247)");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }

    // Sign in follows the look chosen in You › Appearance: the Dark page colour once Dark is kept (lib/ui/theme.ts).
    await page.context().addCookies([{ name: "salapi-theme", value: "dark", url: new URL(page.url()).origin }]);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".sl-app-frame")).toHaveCSS("background-color", "rgb(23, 23, 23)");
    await page.context().clearCookies({ name: "salapi-theme" });
    await page.reload();

    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(main.getByRole("button", { name: "Not now", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    const google = main.getByRole("button", { name: /Continue with Google|Explore demo/ });
    await expect(google).toBeFocused();
    await expect(google).toHaveCSS("outline-style", "solid");
  });

  test("callback falls back to home for an external next URL", async ({ request, baseURL }) => {
    const response = await request.get("/auth/callback?next=%2F%2Fevil.example", {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe(`${baseURL}/app`);
  });

  test("callback preserves an explicit public-root destination", async ({ request, baseURL }) => {
    const response = await request.get("/auth/callback?next=%2F", { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe(`${baseURL}/`);
  });
});
