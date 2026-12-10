import { test, expect } from "@playwright/test";

test.describe("sign-in safety", () => {
  test.beforeEach(({ baseURL }) => {
    test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
      "This smoke test targets the local build without Supabase credentials");
  });

  test("does not pretend email sign-in succeeded when Supabase is absent", async ({ page }) => {
    await page.goto("/signin?next=%2Ftransparency");
    const main = page.locator("#app-content");
    await expect(main.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    await expect(main.locator('img[src*="doodle-people.png"]')).toBeVisible();
    await expect(main.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    const email = page.getByRole("button", { name: "Use email instead", exact: true });
    await expect(email).toBeDisabled();
    await expect(main.getByText(/Sandbox sign-in seam/)).toBeVisible();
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
      await expect(main.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
      await expect(main.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
      // The source's footer: "Explore Salapi on Stellar. Read the terms and privacy information before using an account."
      await expect(main.getByRole("link", { name: "terms", exact: true })).toHaveAttribute("href", "/terms");
      await expect(main.getByRole("link", { name: "privacy", exact: true })).toHaveAttribute("href", "/privacy");
      await expect(main.getByRole("link", { name: "terms", exact: true })).toBeVisible();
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
