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
