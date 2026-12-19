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

// On-page Google sign-in (NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID): every app page gets Google's exact sources and a
// popup-safe opener policy (soft navigation keeps the first document's CSP); unset, Sign in keeps today's policy. Nothing else loosens either way.
test("Sign in allows exactly the GIS origins when enabled and never sends COOP same-origin", async ({ request }) => {
  const directive = (csp: string, name: string) => csp.split("; ").find(source => source.startsWith(name + " ")) ?? "";
  const signin = await request.get("/signin");
  const h = signin.headers();
  const csp = h["content-security-policy"] ?? "";
  expect(h["cross-origin-opener-policy"] ?? "").not.toBe("same-origin");
  expect(directive(csp, "connect-src")).toContain("'self' https://*.supabase.co");
  expect(csp).toContain("frame-ancestors 'self'");
  expect(csp).toContain("object-src 'none'");
  expect(directive(csp, "script-src")).not.toContain("unsafe-inline");
  if (csp.includes("accounts.google.com")) {
    expect(directive(csp, "script-src")).toMatch(/ https:\/\/accounts\.google\.com\/gsi\/client(?: |$)/);
    expect(directive(csp, "frame-src")).toBe("frame-src https://accounts.google.com/gsi/");
    expect(directive(csp, "connect-src")).toContain(" https://accounts.google.com/gsi/");
    expect(directive(csp, "style-src")).toContain(" https://accounts.google.com/gsi/style");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
  } else {
    expect(directive(csp, "frame-src")).toBe("frame-src 'none'");
    expect(h["cross-origin-opener-policy"]).toBeUndefined();
  }
  // Next.js keeps the first document's CSP across page changes, so every app page carries the same Google sources.
  // /auth/google/callback (Salapi's own Google button) holds the ID token for a moment: it keeps the COOP too.
  for (const path of ["/learn", "/terms", "/you", "/auth/google/callback"]) {
    const other = await request.get(path);
    const otherCsp = other.headers()["content-security-policy"] ?? "";
    if (csp.includes("accounts.google.com")) {
      expect(directive(otherCsp, "connect-src"), path).toContain(" https://accounts.google.com/gsi/");
      expect(other.headers()["cross-origin-opener-policy"], path).toBe("same-origin-allow-popups");
    } else {
      expect(otherCsp, path).not.toContain("accounts.google.com");
      expect(other.headers()["cross-origin-opener-policy"], path).toBeUndefined();
    }
  }
});

test.describe("the landing's phone page on a computer", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("landing separates the still hero handset from the interactive app page", async ({ page, request, baseURL }) => {
    const landing = await request.get(`${baseURL!}/landing`);
    const landingHeaders = landing.headers();
    const landingCsp = landingHeaders["content-security-policy"] ?? "";
    expect(landingCsp).toContain("frame-ancestors 'none'");
    expect(landingCsp).toContain("frame-src 'self'");

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    const pages = page.getByRole("navigation", { name: "Pages", exact: true });
    await expect(page.locator(".lp-try")).toHaveCount(0);
    await expect(pages.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("aria-current", "page");
    // One language switch, in the bar, at every width (variant B, 10 Dec 2026).
    await expect(page.locator(".lp-bar .lp-lang")).toBeVisible();
    await expect(page.locator(".lp-lang")).toHaveCount(1);
    await expect(page.locator('iframe[title="Interactive Salapi app preview"]')).toHaveAttribute("src", "/app", { timeout: 12000 });
    await expect(page.locator(".device")).toHaveAttribute("inert", "");
    const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
    await expect(app.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
    await expect(app.locator("html")).toHaveAttribute("data-landing-embed", "framed", { timeout: 20000 });
    await expect(app.locator(".sl-prototype-statusbar")).toHaveCSS("display", "flex");
    const frameFit = await page.locator(".phone").evaluate(screen => {
      const frame = screen.querySelector<HTMLIFrameElement>("iframe.live-app")!;
      return {
        screen: [screen.clientWidth, screen.clientHeight],
        frame: [frame.clientWidth, frame.clientHeight],
      };
    });
    expect(frameFit.screen).toEqual([390, 844]);
    expect(frameFit.frame).toEqual([390, 844]);

    // A computer has two ways in (Farrel, 18 Dec 2026, checked in e2e/home-viewport-fit.spec.ts): Try with Web Version
    // and Try with Mobile Version, the phone page; the web version's "Phone version" (/web?version=phone) leads there too.
    await expect(pages.getByRole("link", { name: "Try with Web Version", exact: true })).toHaveAttribute("href", "/web");
    await expect(pages.getByRole("link", { name: "Try with Mobile Version", exact: true })).toHaveAttribute("href", "/landing?view=app");
    await page.goto("/web?version=phone", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/landing\?view=app$/);
    await expect(page.locator("html")).toHaveAttribute("data-lp", "app");
    await expect(page.locator(".device")).not.toHaveAttribute("inert", "");
    await expect(app.getByRole("heading", { name: "Welcome to Salapi" })).toBeVisible({ timeout: 20000 });
    const languages = page.locator(".lp-bar .lp-lang");
    for (const [name, lang] of [["Bahasa Indonesia", "id"], ["Filipino", "tl"], ["English", "en"]]) {
      const choice = languages.getByRole("button", { name, exact: true });
      await choice.click();
      await expect(choice).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(app.locator("html")).toHaveAttribute("lang", lang);
    }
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
    await navigation.getByRole("button", { name: "Donate", exact: true }).click();
    await expect(app.getByRole("heading", { name: "Donate", exact: true })).toBeVisible({ timeout: 20000 });
    await navigation.getByRole("button", { name: "Home", exact: true }).click();
    await expect.poll(() => page.frames().some(frame => new URL(frame.url()).pathname === "/app")).toBe(true);
    await expect(app.getByRole("heading", { name: "Welcome to Salapi" })).toBeVisible({ timeout: 20000 });
    await pages.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/\/landing$/);
    await expect(page.locator("html")).toHaveAttribute("data-lp", "hero");
    await expect(page.locator(".device")).toHaveAttribute("inert", "");
    // The hero's links and its phone open the web version at the screen they name.
    const give = page.getByRole("navigation", { name: "Try Salapi", exact: true }).getByRole("link", { name: "Give with clarity", exact: true });
    await expect(give).toHaveAttribute("href", "/web?screen=/causes");
    await give.click();
    await expect(page).toHaveURL(/\/causes$/, { timeout: 20000 });
    await expect(page.locator("html")).toHaveAttribute("data-view", "web");
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".device")).toHaveAttribute("inert", "");
    await page.locator(".device-slot").click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 20000 });
    await expect(page.locator("html")).toHaveAttribute("data-view", "web");
  });
});

// Owner, 10 Dec 2026 (Android Chrome): Try the App kept the landing's Home | Try the App bar above the app. A phone opens
// the app itself, full screen, with no bar and no drawn device; a shared phone-page link goes on to the screen it names.
test("a phone's Try the App opens the app itself, full screen, with no landing bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/landing", { waitUntil: "domcontentloaded" });
  const pages = page.getByRole("navigation", { name: "Pages", exact: true });
  await expect(page.locator(".lp-try")).toHaveCount(0);
  await expect(page.locator(".device-slot")).toHaveCSS("display", "none");
  await expect(page.locator(".lp-bar")).toBeVisible();
  await expect(page.locator(".lp-bar .lp-lang")).toBeVisible();
  await expect(page.locator(".lp-lang")).toHaveCount(1);
  await expect(page.locator('iframe[title="Interactive Salapi app preview"]')).not.toBeVisible();
  const tryApp = pages.getByRole("link", { name: "Try the App", exact: true });
  await expect(tryApp).toHaveAttribute("href", "/app");

  await tryApp.click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator(".sl-app-frame")).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".lp-bar")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).not.toHaveAttribute("data-landing-embed", /./);
  await expect(page.locator(".sl-prototype-statusbar")).toBeHidden();
  await expect(page.locator(".sl-preview-island")).toBeHidden();
  await expect(page.locator(".sl-preview-status-spacer")).toHaveCSS("height", "0px");
  await expect(page.locator(".sl-preview-home-indicator")).toBeHidden();
  await expect(page.locator(".sl-tabbar")).toHaveCSS("bottom", "12px");
  const navigation = page.getByRole("navigation", { name: "Main navigation", exact: true });
  await navigation.getByRole("button", { name: "Donate", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Donate", exact: true })).toBeVisible({ timeout: 20000 });

  await page.goto("/landing?view=app&utm_source=e2e#/causes", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/causes\?utm_source=e2e$/, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "Donate", exact: true })).toBeVisible({ timeout: 20000 });
  await expect(page.locator(".lp-bar")).toHaveCount(0);
});
