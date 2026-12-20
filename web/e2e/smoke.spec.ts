import { test, expect } from "@playwright/test";
import { collectCspViolations } from "./helpers";

// Every launch-critical route must render its expected page and produce NO CSP
// violations (proves the Content-Security-Policy doesn't break a real asset).
const ROUTES = [
  "/",
  "/send",
  "/activity",
  "/settings",
  "/causes",
  "/campaigns?mode=testnet",
  "/campaigns?mode=recurring",
  "/receive",
  "/transparency",
  "/savings",
  "/topup",
  "/withdraw",
  "/docs",
  "/privacy",
  "/terms",
  "/learn/grow",
];

// Owner decision, 3 Dec 2026: Arisan is closed to new rooms in production. The list and
// every way to create or join a room redirect to the app's Home before any form renders.
for (const route of ["/arisan", "/arisan/new", "/arisan/join", "/arisan/funding", "/arisan/scheduled", "/arisan/upfront",
  "/vaults", "/vaults/room", "/vaults/join", "/vaults/empty", "/vaults/sample", "/paluwagan"]) {
  // Checked over HTTP without rendering Home: leaving Home mid-load aborts its image requests,
  // which later Home tests in the same server run would then wait on.
  test(`production closes ${route} and sends it Home`, async ({ request }) => {
    test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1", "Local preview keeps Arisan");
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status(), `HTTP status for ${route}`).toBe(307);
    expect(new URL(response.headers().location ?? "", "http://app.invalid").pathname).toBe("/app");
    expect(await response.text()).not.toMatch(/id="room-code"|id="arisan-room-name"/);
  });
}

for (const route of ROUTES) {
  test(`renders ${route} with no CSP violations`, async ({ page }) => {
    const csp = collectCspViolations(page);
    const resp = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 45000 });
    expect(resp?.status(), `HTTP status for ${route}`).toBeLessThan(400);
    if (route === "/" && await page.locator("iframe.live-app").count()) {
      await expect(page.getByRole("heading", { name: /Community giving,.*traced on-chain\./ })).toBeVisible({ timeout: 12000 });
      // The hero draws the handset only from 1024px (landing/lp.css): a phone and a tablet have one column
      // (owner, 10 Dec 2026). Assert both sides of that breakpoint so neither can regress silently.
      // A phone never loads the app behind the hidden handset; it loads once the handset shows (landing.js).
      await expect(page.locator(".device-slot")).toBeHidden({ timeout: 12000 });
      await expect(page.locator("iframe.live-app")).not.toHaveAttribute("src", /./);
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(page.locator("iframe.live-app")).toHaveAttribute("src", "/app", { timeout: 12000 });
      await expect(page.locator("iframe.live-app")).toBeVisible({ timeout: 12000 });
      await expect(page.frameLocator("iframe.live-app").locator("#app-content")).toBeVisible({ timeout: 12000 });
    } else if (route === "/docs") {
      await expect(page.getByRole("heading", { name: /Rules you can read\.\s*Proof you can check\./ })).toBeVisible({ timeout: 12000 });
      await expect(page.getByRole("heading", { name: "Evidence", exact: true })).toBeVisible({ timeout: 12000 });
      // Contract ids are short with copy and Stellar Expert, never a 56-character line (owner, 10 Dec 2026).
      // K14: new causes run on the split-claims contract; earlier USDC causes keep their row, marked earlier.
      await expect(page.getByText("CAMC…PV55", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Open Causes · USDC on Stellar Expert", exact: true }))
        .toHaveAttribute("href", "https://stellar.expert/explorer/testnet/contract/CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55");
      await expect(page.getByText("CAJB…TLBH", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Open Causes · USDC · earlier on Stellar Expert", exact: true }))
        .toHaveAttribute("href", "https://stellar.expert/explorer/testnet/contract/CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH");
      expect(await page.locator("#app-content").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    } else if (route === "/privacy" || route === "/terms") {
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 12000 });
    } else {
      // The app shell may hide navigation on focused transaction routes.
      // The main landmark is the stable signal that the route mounted.
      await expect(page.locator("#app-content")).toBeVisible({ timeout: 12000 });
    }
    await page.waitForTimeout(600);
    expect(csp, `CSP violations on ${route}:\n${csp.join("\n")}`).toHaveLength(0);
  });
}

// Owner decision, 2 Dec 2026: the fictional Circles catalog is closed in
// production. Each route must answer with a real HTTP redirect to the live
// Cause catalog, then render it with no CSP violations. Local preview keeps
// the examples, so this check only applies to production-mode builds.
// Since 3 Dec (web/app/circles/closed.ts) a /circles/<slug> whose reviewed
// Testnet mapping names a D4 campaign goes to /campaigns?id=N instead, so its
// donors can still reach the escrow and claim refunds; without a mapping (or
// when the mapping can't be read) it still goes to /causes.
const CLOSED_EXAMPLE_ROUTES = [
  "/circles",
  "/circles/tino-relief",
  "/circles/tino-relief/donate",
  "/circles/tino-relief/organizer",
  "/circles/supported",
  "/campaigns",
  "/campaigns?mode=examples",
];

for (const route of CLOSED_EXAMPLE_ROUTES) {
  test(`redirects closed example route ${route} to /causes (or its linked D4 campaign) with no CSP violations`, async ({ page, request }) => {
    test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1", "Local preview keeps the Circles examples");
    // Only a /circles/<slug> address may name a linked D4 campaign; the catalog, /circles/supported and /campaigns
    // without an id always open /causes.
    const slugRoute = /^\/circles\/(?!supported$)[^/?]+/.test(route);
    const direct = await request.get(route, { maxRedirects: 0 });
    expect(direct.status(), `redirect status for ${route}`).toBe(307);
    const target = new URL(direct.headers().location ?? "", "http://salapi.invalid");
    const linkedCampaign = slugRoute && target.pathname === "/campaigns" && /^[1-9]\d{0,19}$/.test(target.searchParams.get("id") ?? "");
    if (!linkedCampaign) expect(target.pathname, `redirect target for ${route}`).toBe("/causes");
    const csp = collectCspViolations(page);
    const resp = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 45000 });
    expect(resp?.status(), `HTTP status after ${route}`).toBeLessThan(400);
    await expect(page).toHaveURL(linkedCampaign ? new RegExp(`/campaigns\\?id=${target.searchParams.get("id")}$`) : /\/causes$/);
    await expect(page.locator("#app-content")).toBeVisible({ timeout: 12000 });
    await page.waitForTimeout(600);
    expect(csp, `CSP violations after ${route}:\n${csp.join("\n")}`).toHaveLength(0);
  });
}

test("Smart Savings Learn CTA opens the guest savings screen", async ({ page }) => {
  await page.goto("/learn/grow", { waitUntil: "domcontentloaded" });
  const cta = page.getByRole("link", { name: /See Smart Savings/ });
  await expect(cta).toHaveAttribute("href", "/savings");
  await cta.click();
  await expect(page).toHaveURL(/\/savings$/);
  await expect(page.locator("#app-content").getByText("Smart Savings", { exact: true }).first()).toBeVisible();
});
