import { readFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { walletSetupCopy } from "../lib/i18n/wallet-setup";
import { entryCopy } from "../lib/i18n/home-entry";
import { LOCALES, type Locale } from "../lib/i18n/config";

// Browser plugin not available. Use the existing Playwright candidate workflow.
// Local HTTP fixtures only: no actual login, saved wallet, Friendbot funding,
// provider calls or signed transfer. Run with --output outside the repository.
const address = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
type SetupResult = { ok: true; address: string } | { ok: false };

async function setupFixture(page: Page, locale: Locale = "en") {
  const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8"));
  const actionNames = new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
  expect([...actionNames.values()]).toContain("initializeWallet");
  const responses: ((value: SetupResult) => void)[] = [];
  const calls = { setup: 0, forbidden: [] as string[], reads: [] as string[] };
  let continuationReads = false;
  const appErrors: string[] = [];
  page.on("pageerror", error => appErrors.push(error.message));
  await page.addInitScript(value => localStorage.setItem("salapi_locale", value), locale);
  await page.route("**/*", async route => {
    const request = route.request();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) return route.continue();
    const name = actionNames.get(request.headers()["next-action"]);
    let value: unknown;
    if (request.method() === "POST" && name === "initializeWallet" && request.postData() === "[]") {
      calls.setup++;
      value = await new Promise<SetupResult>(resolve => responses.push(resolve));
    } else if (continuationReads && (name === "myHandle" || name === "unresolvedSendReceipt")) {
      // Send's own reads once setup goes on to /send (D4: an unresolved server receipt; none here).
      calls.reads.push(name); value = null;
    } else if (continuationReads && name === "campaignState") {
      calls.reads.push(name); value = { ok: true, viewer: null, now: "1791244800", campaigns: [], contractId: null };
    } else {
      calls.forbidden.push(name ?? `${request.method()} ${request.url()}`);
      return route.fulfill({ status: 403, body: "Isolated wallet setup QA: real mutation blocked" });
    }
    await route.fulfill({ status: 200, contentType: "text/x-component; charset=utf-8", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  return { calls, appErrors,
    allowContinuationReads() { continuationReads = true; },
    respond(value: SetupResult) { const release = responses.shift(); expect(release, "An explicit retry request must precede its fixture response").toBeDefined(); release!(value); },
  };
}
const copy = (key: Parameters<typeof walletSetupCopy>[1], locale: Locale = "en") => walletSetupCopy(locale, key);
const entry = (phrase: Parameters<typeof entryCopy>[1], locale: Locale = "en") => entryCopy(locale, phrase);
// The screen is the source's `WalletSetup07`: a warning banner, Retry, "Sign in again". A confirmed retry says
// "Wallet ready" in the phone's toast and goes straight on to `next`; there is no Continue step.
const liveStatus = (main: Locator) => main.locator('p[role="status"][aria-live="polite"]');
const banner = (main: Locator) => main.getByTestId("wallet-setup-banner");
const here = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
type Stub = Awaited<ReturnType<typeof setupFixture>>;
/** Starts one retry. A click that lands before hydration does nothing, so it is repeated until a request is
 *  seen; once hydrated, the first click disables the button and later clicks cannot start another request. */
async function startRetry(retry: Locator, stub: Stub, expected: number, clicks = 1) {
  await expect(async () => {
    if (stub.calls.setup < expected) await retry.evaluate((element, n) => { for (let i = 0; i < n; i++) (element as HTMLButtonElement).click(); }, clicks);
    expect(stub.calls.setup).toBe(expected);
  }).toPass({ timeout: 10_000 });
}
async function expectFailed(page: Page, main: Locator, locale: Locale = "en") {
  await expect(banner(main)).toHaveAttribute("role", "alert");
  await expect(banner(main)).toContainText(entry("Wallet setup is not confirmed yet", locale));
  await expect(banner(main)).toContainText(entry("Check your connection and retry, or sign in again. Your saved wallet will not be replaced.", locale));
  await expect(page.getByTestId("phone-toast")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/wallet/setup");
}
async function openSetup(page: Page, next = "/send", locale: Locale = "en") {
  await page.goto(`/wallet/setup?next=${encodeURIComponent(next)}`, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: copy("title", locale), exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Wallet setup · Salapi");
  await expect(main).not.toBeEmpty();
  await expect(page.locator("nextjs-portal")).toHaveCount(0);
  return main;
}
async function requireNonPreview(page: Page) {
  test.skip(await page.locator(".sl-preview-banner").count() > 0, "Retry/success fixture flow requires local preview disabled; preview deny is tested separately");
}
/** The screen first checks once by itself behind a calm "Preparing your Testnet wallet" (no warning, no buttons).
 *  Fails that check (the `expected`-th setup request) so Retry and "Sign in again" appear. Local preview has none. */
async function failFirstCheck(page: Page, main: Locator, stub: Stub, expected = 1, locale: Locale = "en") {
  if (await page.locator(".sl-preview-banner").count()) return;
  await expect(main.getByTestId("wallet-setup-checking")).toContainText(copy("waiting", locale));
  await expect(main.getByRole("button", { name: copy("retry", locale), exact: true })).toHaveCount(0);
  await expect(main.getByRole("link", { name: copy("signin", locale), exact: true })).toHaveCount(0);
  await expect(banner(main)).toHaveCount(0);
  await expect.poll(() => stub.calls.setup).toBe(expected);
  stub.respond({ ok: false });
  await expect(banner(main)).toHaveAttribute("role", "alert");
}

test.describe("wallet setup recovery, isolated localhost UI", () => {
  test.beforeEach(({ baseURL }) => test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Wallet setup fixtures must never target live deployments"));

  test("GET renders a calm check, asks for the wallet once by itself, and shows the warning only if that fails", async ({ page }) => {
    const stub = await setupFixture(page), main = await openSetup(page, "/campaigns?create=1");
    await expect(main.getByRole("button", { name: copy("continue"), exact: true })).toHaveCount(0);
    if (await page.locator(".sl-preview-banner").count()) {
      await expect(main.getByRole("button", { name: copy("retry"), exact: true })).toBeDisabled();
      await expect(main).toContainText(copy("preview"));
      expect(stub.calls.setup).toBe(0);
    } else {
      await failFirstCheck(page, main, stub);
      await expectFailed(page, main);
      await expect(main.getByRole("button", { name: copy("retry"), exact: true })).toBeEnabled();
      // One silent check only: the next one waits for the person.
      await page.waitForTimeout(500); expect(stub.calls.setup).toBe(1);
    }
    await expect(main.getByRole("link", { name: copy("signin"), exact: true })).toHaveAttribute("href", "/signin?next=%2Fcampaigns%3Fcreate%3D1");
    expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  test("funded late: the screen's own check confirms the wallet and goes on, with no warning ever shown", async ({ page }) => {
    const stub = await setupFixture(page), main = await openSetup(page, "/send"); await requireNonPreview(page);
    await expect(main.getByTestId("wallet-setup-checking")).toContainText(copy("waiting"));
    await expect(main.locator('section[aria-busy="true"]')).toBeVisible();
    await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…"));
    await expect.poll(() => stub.calls.setup).toBe(1);
    await expect(banner(main)).toHaveCount(0); await expect(main.getByRole("button", { name: copy("retry"), exact: true })).toHaveCount(0);
    stub.allowContinuationReads(); stub.respond({ ok: true, address });
    await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready"));
    await expect.poll(() => here(page)).toBe("/send");
    expect(stub.calls.setup).toBe(1); expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  for (const next of ["/send", "/campaigns?create=1"]) test(`one explicit retry waits for confirmation, then goes straight on to ${next}`, async ({ page }, testInfo) => {
    const stub = await setupFixture(page), main = await openSetup(page, next); await requireNonPreview(page);
    await failFirstCheck(page, main, stub);
    const retry = main.getByRole("button", { name: copy("retry"), exact: true });
    await startRetry(retry, stub, 2, 2);
    await expect(retry).toBeDisabled(); await expect(main.locator('section[aria-busy="true"]')).toBeVisible();
    await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…"));
    await expect(main.getByRole("link", { name: copy("signin"), exact: true })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("phone-toast")).toHaveCount(0);
    await expect(main.getByRole("button", { name: copy("continue"), exact: true })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe("/wallet/setup");
    expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`wallet-setup-waiting-${next.startsWith("/send") ? "send" : "campaigns"}.png`), fullPage: false });
    stub.allowContinuationReads(); stub.respond({ ok: true, address });
    await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready"));
    await expect.poll(() => here(page)).toBe(next);
    expect(stub.calls.setup).toBe(2); expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  test("failed setup keeps retry/sign-in, never claims ready, and a second confirmed retry recovers", async ({ page }) => {
    const stub = await setupFixture(page), main = await openSetup(page); await requireNonPreview(page);
    await failFirstCheck(page, main, stub);
    const retry = main.getByRole("button", { name: copy("retry"), exact: true });
    await startRetry(retry, stub, 2); stub.respond({ ok: false });
    await expectFailed(page, main); await expect(retry).toBeEnabled();
    await expect(main.getByRole("button", { name: copy("continue"), exact: true })).toHaveCount(0);
    await expect(main.getByRole("link", { name: copy("signin"), exact: true })).toHaveAttribute("href", "/signin?next=%2Fsend");
    await retry.click(); await expect.poll(() => stub.calls.setup).toBe(3);
    stub.allowContinuationReads(); stub.respond({ ok: true, address });
    await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready"));
    await expect.poll(() => here(page)).toBe("/send");
    expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  test("reduced motion keeps the waiting state without animated geometry", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const stub = await setupFixture(page), main = await openSetup(page); await requireNonPreview(page);
    // The calm check's spinner is still too.
    const spinner = main.getByTestId("wallet-setup-checking").locator("span").first();
    await expect(spinner).toBeVisible();
    expect(await spinner.evaluate(element => getComputedStyle(element).animationName)).toBe("none");
    await failFirstCheck(page, main, stub);
    const retry = main.getByRole("button", { name: copy("retry"), exact: true });
    await startRetry(retry, stub, 2);
    await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…"));
    expect(await retry.evaluate(element => [element, ...element.querySelectorAll("span,svg,circle,path,i")].every(node => getComputedStyle(node).animationName === "none"))).toBe(true);
    stub.allowContinuationReads(); stub.respond({ ok: true, address });
    await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready"));
    await expect.poll(() => here(page)).toBe("/send");
    expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  for (const locale of LOCALES) test(`${locale}: retry failure/success remains localized and mobile-safe`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const stub = await setupFixture(page, locale), main = await openSetup(page, "/campaigns?create=1", locale); await requireNonPreview(page);
    await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…", locale));
    expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    if (locale === "id") await page.screenshot({ path: testInfo.outputPath("wallet-setup-checking-id-320.png"), fullPage: false });
    await failFirstCheck(page, main, stub, 1, locale);
    const retry = main.getByRole("button", { name: copy("retry", locale), exact: true });
    await startRetry(retry, stub, 2); await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…", locale));
    stub.respond({ ok: false }); await expectFailed(page, main, locale);
    await expect(main.getByRole("link", { name: copy("signin", locale), exact: true })).toBeVisible();
    expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    if (locale === "id") await page.screenshot({ path: testInfo.outputPath("wallet-setup-failed-id-320.png"), fullPage: false });
    await retry.click(); await expect.poll(() => stub.calls.setup).toBe(3);
    stub.allowContinuationReads(); stub.respond({ ok: true, address });
    await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready", locale));
    await expect.poll(() => here(page)).toBe("/campaigns?create=1");
    expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
  });

  test.describe("desktop wallet setup evidence", () => {
    test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
    test("1280×800 explicit retry confirms the fixture wallet before going on", async ({ page }, testInfo) => {
      const stub = await setupFixture(page), main = await openSetup(page, "/campaigns?create=1"); await requireNonPreview(page);
      await failFirstCheck(page, main, stub);
      const retry = main.getByRole("button", { name: copy("retry"), exact: true });
      await startRetry(retry, stub, 2);
      await expect(retry).toBeDisabled(); await expect(liveStatus(main)).toHaveText(entry("Checking your wallet…"));
      await expect(page.getByTestId("phone-toast")).toHaveCount(0);
      expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath("wallet-setup-waiting-desktop-1280.png"), fullPage: false });
      stub.allowContinuationReads(); stub.respond({ ok: true, address });
      await expect(page.getByTestId("phone-toast")).toHaveText(entry("Wallet ready"));
      await expect.poll(() => here(page)).toBe("/campaigns?create=1");
      expect(stub.calls.setup).toBe(2); expect(stub.calls.forbidden).toEqual([]); expect(stub.appErrors).toEqual([]);
    });
  });

  test("initializeWallet rejects a guest direct HTTP request without mocked auth or provisioning", async ({ request, baseURL }) => {
    const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8"));
    const id = Object.entries(manifest.node as Record<string, { exportedName: string }>).find(([, value]) => value.exportedName === "initializeWallet")?.[0];
    expect(id).toBeTruthy();
    // A fresh Playwright request context has no Supabase session. The real
    // strict-auth action must refuse before any wallet/Friendbot write.
    const response = await request.post("/wallet/setup", { headers: { "Next-Action": id!, "Content-Type": "application/json", Origin: baseURL! }, data: "[]" });
    expect(response.ok()).toBeTruthy(); const body = await response.text();
    expect(body).toContain('"ok":false'); expect(body).not.toContain('"address":');
  });

  test("unsafe/self-target next paths sanitize sign-in destination without side-effecting GET", async ({ page }) => {
    const stub = await setupFixture(page);
    const preview = async () => await page.locator(".sl-preview-banner").count() > 0;
    let checks = 0;
    for (const next of ["https://evil.invalid", "//evil.invalid", "/%5Cevil.invalid", "/wallet/setup#again", "/wallet/setup/", "/x/../wallet/setup?next=/send", "/%77allet/setup"]) {
      const main = await openSetup(page, next);
      // Each opening checks the wallet once by itself (never in local preview); the GET does no setup of its own.
      if (!await preview()) checks++;
      await failFirstCheck(page, main, stub, checks);
      await expect(main.getByRole("link", { name: copy("signin"), exact: true })).toHaveAttribute("href", "/signin?next=%2Fapp");
      expect(stub.calls.setup).toBe(checks); expect(stub.calls.forbidden).toEqual([]);
    }
    expect(stub.appErrors).toEqual([]);
  });
});
