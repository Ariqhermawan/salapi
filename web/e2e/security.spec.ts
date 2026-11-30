import { test, expect } from "@playwright/test";

// The baseline security headers + the Content-Security-Policy must be present
// on the document response.
test("security headers + CSP present on /", async ({ request, baseURL }) => {
  const resp = await request.get(baseURL! + "/");
  const body = await resp.text();
  const h = resp.headers();
  expect(h["x-frame-options"]).toBe("SAMEORIGIN");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["permissions-policy"]).toContain("camera=()");
  expect(h["strict-transport-security"]).toContain("max-age=");

  const csp = h["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("object-src 'none'");
  if (body.includes("Interactive Salapi app preview")) {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("frame-src 'self'");
  } else {
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("frame-src 'none'");
  }
  expect(csp).toContain("base-uri 'self'");
  expect(csp).toContain("connect-src 'self' https://*.supabase.co");
});

test("landing embeds the live Salapi app and keeps navigation interactive", async ({ page, request, baseURL }) => {
  const landing = await request.get(`${baseURL!}/landing`);
  const landingHeaders = landing.headers();
  const landingCsp = landingHeaders["content-security-policy"] ?? "";
  expect(landingCsp).toContain("frame-ancestors 'none'");
  expect(landingCsp).toContain("frame-src 'self'");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/landing", { waitUntil: "domcontentloaded" });
  await expect(page.locator('iframe[title="Interactive Salapi app preview"]')).toHaveAttribute("src", "/app");
  const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
  await expect(app.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
  await expect(app.locator("html")).toHaveAttribute("data-landing-embed", "true", { timeout: 20000 });
  await expect(app.locator(".sl-prototype-statusbar")).toHaveCSS("display", "flex");
  const appViewport = await app.locator(".sl-app-frame").evaluate(el => {
    const view = el.ownerDocument.defaultView!;
    return { width: view.innerWidth, height: view.innerHeight };
  });
  expect(appViewport).toEqual({ width: 390, height: 844 });
  const frameFit = await page.locator(".mock-screen").evaluate(screen => {
    const frame = screen.querySelector("iframe.live-app")!;
    return {
      screen: [screen.clientWidth, screen.clientHeight],
      frame: [frame.clientWidth, frame.clientHeight],
      scale: Number(getComputedStyle(screen).getPropertyValue("--phone-fit-scale")),
    };
  });
  expect(frameFit.frame).toEqual([390, 844]);
  expect(frameFit.scale).toBeGreaterThan(0);
  expect(Math.abs(frameFit.frame[0] * frameFit.scale - frameFit.screen[0])).toBeLessThan(1);
  expect(Math.abs(frameFit.frame[1] * frameFit.scale - frameFit.screen[1])).toBeLessThan(1);
  const homeHeights = await app.locator('[data-testid="home-dashboard"]').evaluate(home => {
    const height = (selector: string) => home.querySelector<HTMLElement>(selector)?.getBoundingClientRect().height;
    return {
      wallet: height('section[aria-label="Your Testnet wallet"]'),
      actions: height('nav[aria-label="Wallet actions"]'),
      ticker: height('section[aria-label="Recent confirmed donations"]') ?? null,
      shortcuts: height('[data-testid="home-shortcuts"]'),
    };
  });
  if (await app.locator('section[aria-label="Your Testnet wallet"]').getByText("Guest account", { exact: true }).count()) {
    expect(homeHeights.wallet).toBe(154);
  } else {
    expect(homeHeights.wallet).toBeGreaterThanOrEqual(128);
    expect(homeHeights.wallet).toBeLessThanOrEqual(144);
  }
  expect(homeHeights).toMatchObject({ actions: 78, shortcuts: 68 });
  if (homeHeights.ticker !== null) expect(homeHeights.ticker).toBe(32);
  const navigation = app.getByRole("navigation", { name: "Main navigation", exact: true });
  await expect(navigation).toBeVisible();
  await navigation.getByRole("button", { name: "Arisan", exact: true }).click();
  await expect(app.getByRole("heading", { name: "Arisan", exact: true })).toBeVisible({ timeout: 20000 });
  await navigation.getByRole("button", { name: "Home", exact: true }).click();
  await expect.poll(() => page.frames().some(frame => new URL(frame.url()).pathname === "/app")).toBe(true);
  await expect(app.locator('iframe[title="Interactive Salapi app preview"]')).toHaveCount(0);
});

test("mobile landing keeps the live handset visible and interactive", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/landing", { waitUntil: "domcontentloaded" });
  const iframe = page.locator('iframe[title="Interactive Salapi app preview"]');
  await expect(iframe).toHaveCSS("display", "block");
  await iframe.scrollIntoViewIfNeeded();
  const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
  await expect(app.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
  await expect(app.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(app.locator("html")).toHaveAttribute("data-landing-embed", "true", { timeout: 20000 });
  await expect(app.locator(".sl-prototype-statusbar")).toHaveCSS("display", "flex");
  await app.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Arisan", exact: true }).click();
  await expect(app.getByRole("heading", { name: "Arisan", exact: true })).toBeVisible({ timeout: 20000 });
  await app.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Home", exact: true }).click();
  await expect.poll(() => page.frames().some(frame => new URL(frame.url()).pathname === "/app")).toBe(true);
  await expect(app.locator('iframe[title="Interactive Salapi app preview"]')).toHaveCount(0);
});
