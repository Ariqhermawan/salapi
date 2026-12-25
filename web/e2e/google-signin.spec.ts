import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Sign in with Google on the page (GIS + FedCM, then signInWithIdToken), against a mocked GIS script and a mocked
// Auth origin. The dev/CI harness (`salapi_e2e_google=1`, lib/server/e2eHarness) gives /signin a well-formed client id
// and an Auth origin only these routes answer. Server Actions are mocked; nothing reaches Google or Supabase.
const CLIENT_ID = "000000000000-e2eharnessclient00000000000000000.apps.googleusercontent.com";
const AUTH_ORIGIN = "https://e2e-harness.supabase.co";
const TOKEN = "mock-google-id-token-for-e2e";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

// google.accounts.id as far as Salapi uses it. Its "button" offers the outcomes a person can choose.
const MOCK_GIS = `(() => {
  const state = window.__mockGis = { configs: [], options: [] };
  const control = (parent, label, run) => {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = label; button.onclick = run; parent.append(button);
  };
  window.google = { accounts: { id: {
    initialize(config) {
      state.configs.push({ client_id: config.client_id, nonce: config.nonce, use_fedcm_for_button: config.use_fedcm_for_button, auto_select: config.auto_select });
      state.callback = config.callback;
    },
    renderButton(parent, options) {
      state.options.push(options);
      control(parent, "Mock: choose Google account", () => state.callback({ credential: ${JSON.stringify(TOKEN)}, select_by: "btn" }));
      control(parent, "Mock: double tap", () => { state.callback({ credential: ${JSON.stringify(TOKEN)} }); state.callback({ credential: ${JSON.stringify(TOKEN)} }); });
      control(parent, "Mock: close the account sheet", () => {});
    },
    cancel() {},
  } } };
})();`;

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Answers the named Server Actions; any other action gets an error result, never a real write. */
async function mockActions(page: Page, answers: Record<string, unknown>) {
  const calls: { name: string; body: string }[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    // Anything else goes on to the other routes (the mocked Google script and Auth origin), never past them.
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    calls.push({ name, body: request.postData() ?? "" });
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return calls;
}

type TokenRequest = { url: string; body: { provider?: string; id_token?: string; nonce?: string } };

/** Turns the harness on, serves the mock GIS script, and answers the Auth token endpoint in order. */
async function harness(page: Page, baseURL: string, { statuses = [200], hold }: { statuses?: number[]; hold?: Promise<void> } = {}) {
  await page.context().addCookies([{ name: "salapi_e2e_google", value: "1", url: baseURL }]);
  await page.route("https://accounts.google.com/gsi/client*", route => route.fulfill({ contentType: "text/javascript", body: MOCK_GIS }));
  const tokens: TokenRequest[] = [];
  const cors = { "access-control-allow-origin": new URL(baseURL).origin, "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
  await page.route(`${AUTH_ORIGIN}/**`, async route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (new URL(request.url()).pathname !== "/auth/v1/token") return route.fulfill({ status: 404, headers: cors, json: {} });
    tokens.push({ url: request.url(), body: request.postDataJSON() });
    const status = statuses.shift() ?? 200;
    if (hold) await hold;
    if (status !== 200) return route.fulfill({ status, headers: cors, json: { code: status, error_code: "bad_jwt", msg: "Bad ID token PRIVATE-PROVIDER-DETAIL" } });
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ headers: cors, json: {
      access_token: "mock-access-token", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "mock-refresh-token",
      user: { id: "00000000-0000-4000-8000-0000000000e2", aud: "authenticated", role: "authenticated", email: "e2e@example.invalid",
        app_metadata: { provider: "google" }, user_metadata: {}, created_at: "2026-12-03T00:00:00Z" },
    } });
  });
  return tokens;
}

const gis = (page: Page) => page.evaluate(() => (window as unknown as { __mockGis: { configs: { client_id: string; nonce: string; use_fedcm_for_button: boolean; auto_select: boolean }[]; options: Record<string, unknown>[] } }).__mockGis);

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The sign-in harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
});

test.describe("without NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID", () => {
  test("Sign in and Home keep today's redirect flow and load no Google script", async ({ page, request }) => {
    const signin = await request.get("/signin?next=%2Fsend");
    test.skip((signin.headers()["content-security-policy"] ?? "").includes("accounts.google.com"), "This server has a Google Web client id set");
    const google: string[] = [];
    page.on("request", item => { if (new URL(item.url()).hostname === "accounts.google.com") google.push(item.url()); });
    await page.goto("/signin?next=%2Fsend");
    const main = page.locator("#app-content");
    await expect(main.getByRole("button", { name: /^(Continue with Google|Explore demo)$/ })).toBeVisible();
    await expect(page.locator("[data-google-signin]")).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Other way to sign in with Google" })).toHaveCount(0);
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome to Salapi" })).toBeVisible({ timeout: 20000 });
    await expect(page.locator("[data-google-signin]")).toHaveCount(0);
    if (await page.getByText("Guest account", { exact: true }).count()) {
      await expect(page.getByRole("link", { name: "Sign in with Google" })).toHaveAttribute("href", "/signin?next=%2Fapp");
    }
    expect(google).toEqual([]);
  });
});

test.describe("with a Google Web client id (harness)", () => {
  test.use({ userAgent: ANDROID_CHROME });

  test("the credential becomes a session with the raw nonce, the post-login action decides, and Sign in is replaced", async ({ page, baseURL }) => {
    let release!: () => void;
    const tokens = await harness(page, baseURL!, { hold: new Promise<void>(resolve => { release = resolve; }) });
    const actions = await mockActions(page, { completeGoogleSignIn: { ok: true, destination: "/privacy" } });
    const urls: string[] = [];
    page.on("request", item => urls.push(item.url()));
    await page.goto("/terms");
    await page.goto("/signin?next=%2Flearn");

    const choose = page.getByRole("button", { name: "Mock: choose Google account" });
    await expect(choose).toBeVisible();
    // The button exists only after GIS holds the hash of a ready nonce.
    const before = await gis(page);
    expect(before.configs).toHaveLength(1);
    expect(before.configs[0]).toEqual({ client_id: CLIENT_ID, nonce: expect.stringMatching(/^[0-9a-f]{64}$/), use_fedcm_for_button: true, auto_select: false });
    expect(before.options[0]).toMatchObject({ type: "standard", theme: "outline", size: "large", text: "continue_with", shape: "pill", locale: "en" });
    expect(before.options[0].width as number).toBeLessThanOrEqual(400);
    expect(before.options[0].width as number).toBeGreaterThanOrEqual(200);

    await choose.click();
    // Locked while signing in: one attempt, nothing else on the screen starts.
    await expect(page.getByRole("status").filter({ hasText: "Signing you in…" })).toBeVisible();
    await expect(page.locator("#app-content").getByRole("button", { name: "Not now", exact: true })).toBeDisabled();
    release();

    await expect(page).toHaveURL(/\/privacy$/);
    expect(tokens).toHaveLength(1);
    expect(new URL(tokens[0].url).searchParams.get("grant_type")).toBe("id_token");
    expect(tokens[0].body).toMatchObject({ provider: "google", id_token: TOKEN });
    expect(tokens[0].body.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256(tokens[0].body.nonce!)).toBe(before.configs[0].nonce);
    expect(actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
    expect(actions[0].body).toContain("/learn");
    expect(actions[0].body).not.toContain(TOKEN);
    expect(urls).toContain("https://accounts.google.com/gsi/client?hl=en");
    expect(urls.filter(url => url.includes(TOKEN))).toEqual([]);
    expect(page.url()).not.toContain(TOKEN);
    // Replaced, not pushed: Back returns to the screen Sign in was opened from.
    await page.goBack();
    await expect(page).toHaveURL(/\/terms$/);
  });

  test("closing the account sheet leaves the button usable; a rejected attempt shows a friendly error and re-arms with a new nonce", async ({ page, baseURL }) => {
    const tokens = await harness(page, baseURL!, { statuses: [400, 200] });
    const actions = await mockActions(page, { completeGoogleSignIn: { ok: true, destination: "/privacy" } });
    await page.goto("/signin?next=%2Flearn");
    const main = page.locator("#app-content");
    const choose = page.getByRole("button", { name: "Mock: choose Google account" });
    await expect(choose).toBeVisible();

    await page.getByRole("button", { name: "Mock: close the account sheet" }).click();
    await expect(main.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Signing you in…")).toHaveCount(0);
    await expect(choose).toBeEnabled();
    expect((await gis(page)).configs).toHaveLength(1);

    await choose.click();
    await expect(main.getByRole("alert")).toHaveText("Google sign-in did not complete. Please try again.");
    await expect(page.locator("body")).not.toContainText("PRIVATE-PROVIDER-DETAIL");
    await expect(page.locator("body")).not.toContainText("bad_jwt");
    await expect.poll(async () => (await gis(page)).configs.length).toBe(2);
    const { configs } = await gis(page);
    expect(configs[1].nonce).not.toBe(configs[0].nonce);
    expect(sha256(tokens[0].body.nonce!)).toBe(configs[0].nonce);
    expect(actions).toEqual([]);

    // Two fast taps make one sign-in, with the new nonce.
    await page.getByRole("button", { name: "Mock: double tap" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    expect(tokens).toHaveLength(2);
    expect(sha256(tokens[1].body.nonce!)).toBe(configs[1].nonce);
    expect(actions.map(call => call.name)).toEqual(["completeGoogleSignIn"]);
  });

  // The owner's rule of 23 Dec 2026: one button until another is needed. The app's code is held back, as on a slow line:
  // what the server sent already has the one button that stays, and nothing moves once the code runs.
  for (const own of [true, false]) test(`one button while the page is still loading, and nothing moves after it (${own ? "Salapi's own button" : "Google's button"})`, async ({ page, baseURL }) => {
    await harness(page, baseURL!);
    if (own) await page.context().addCookies([{ name: "salapi_e2e_google_own", value: "1", url: baseURL! }]);
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/_next/static/**/*.js*", async route => { await held; await route.fallback(); });
    await page.goto("/signin?next=%2Flearn", { waitUntil: "commit" });
    const title = page.getByRole("heading", { name: "Sign in to Salapi" });
    const other = page.getByRole("button", { name: "Other way to sign in with Google" });
    await expect(title).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = (await title.boundingBox())!.y;
    await expect(page.locator('[data-google-signin]')).toHaveAttribute("data-google-signin", own ? "own" : "loading");
    await expect(other).toHaveCount(0);

    release();
    if (own) await expect(page.locator('[data-google-signin="own"]').getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    else await expect(page.locator('[data-google-signin="ready"]')).toBeVisible();
    await expect(other).toHaveCount(own ? 0 : 1);
    expect((await title.boundingBox())!.y).toBe(before);
  });

  test("a blocked GIS script falls back to today's button", async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "salapi_e2e_google", value: "1", url: baseURL! }]);
    await page.route("https://accounts.google.com/gsi/client*", route => route.abort("blockedbyclient"));
    await page.goto("/signin?next=%2Flearn");
    await expect(page.locator("#app-content").getByRole("button", { name: /^(Continue with Google|Explore demo)$/ })).toBeVisible();
    await expect(page.locator("[data-google-signin]")).toHaveCount(0);
  });

  test("Home never draws Google's button or loads its script; the guest pill keeps Sign in as its link", async ({ page, baseURL }) => {
    await harness(page, baseURL!);
    const google: string[] = [];
    page.on("request", item => { if (new URL(item.url()).hostname === "accounts.google.com") google.push(item.url()); });
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "Welcome to Salapi" })).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(1500); // Past the screen settling, when Home used to load GIS for its card.
    await expect(page.locator("[data-google-signin]")).toHaveCount(0);
    expect(google).toEqual([]);
    const pill = page.getByRole("link", { name: "Sign in with Google" });
    if (!await page.getByText("Guest account", { exact: true }).count()) return; // No Auth on this server: no guest card.
    await expect(pill).toHaveAttribute("href", "/signin?next=%2Fapp");
    // On a computer the tap signs in from Home as the welcome does (components/useGoogleDirect, Ariq 20 Dec 2026), and
    // elsewhere it opens Sign in; scripts/welcome.test.mts pins which.
  });
});

for (const [name, userAgent, hint] of [
  ["iPhone Safari (Google requires redirect mode on WebKit)", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", false],
  ["an in-app browser", "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Instagram 350.0.0", true],
] as const) {
  test.describe(name, () => {
    test.use({ userAgent });
    test("keeps the redirect button and loads no Google script", async ({ page, baseURL }) => {
      await page.context().addCookies([{ name: "salapi_e2e_google", value: "1", url: baseURL! }]);
      const google: string[] = [];
      page.on("request", item => { if (new URL(item.url()).hostname === "accounts.google.com") google.push(item.url()); });
      await page.goto("/signin?next=%2Flearn");
      const main = page.locator("#app-content");
      await expect(main.getByRole("button", { name: /^(Continue with Google|Explore demo)$/ })).toBeVisible();
      await expect(main.getByRole("note")).toHaveCount(hint ? 1 : 0);
      if (hint) await expect(main.getByRole("note")).toHaveText("Google sign-in doesn't work in this app's browser. Open Salapi in Chrome or Safari.");
      expect(google).toEqual([]);
    });
  });
}
