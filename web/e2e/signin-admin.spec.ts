import { devices, expect, test, type Page } from "@playwright/test";
import { untilSettled } from "./helpers";
import { localTarget } from "./helpers/google-own-domain";

// Sign in on the admin host looks as the app's own does (Ariq, 26 Dec 2026): the guest welcome on a computer, the photo
// wall on a phone. That host serves only what lib/admin-host.ts names, so each test also fails on a file or a read this
// page asks for and the host refuses (the mark, the Stellar wordmark and the font were missing there until then).
test.use({ ...devices["Desktop Chrome"], serviceWorkers: "block" });

test.beforeEach(async ({ baseURL }) => {
  test.skip(!localTarget(baseURL), "admin.localhost answers only on a local dev or CI server");
});

/** Opens the admin host's Sign in and answers its HTML, what the host refused so far (the proxy's own 404) and when all is in. */
async function open(page: Page, baseURL: string) {
  const at = new URL(baseURL); at.hostname = "admin.localhost";
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_first_list", "1"], ["salapi_e2e_google", "1"], ["salapi_e2e_wall", "1"]]
    .map(([name, value]) => ({ name, value, url: at.origin })));
  await page.context().route("https://salapi.app/**", route => route.fulfill({ contentType: "text/html", body: "Salapi" }));
  const refused: string[] = [];
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.host === at.host && response.status() >= 400 && (response.status() === 404 || url.pathname === "/_next/image")) refused.push(url.pathname + url.search);
  });
  const settled = untilSettled(page), response = await page.goto(`${at.origin}/signin?next=%2F`);
  return { html: await response!.text(), refused, settled };
}
/** Pictures that did not load; the harness cause's own cover is no real address. */
const broken = (page: Page) => page.evaluate(() => [...document.images].filter(image => image.complete && !image.naturalWidth && !image.src.includes("salapi.invalid")).map(image => image.src));

test("a computer gets the web version's Sign in, whose causes and guest button open the app", async ({ page, context, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // The story floats, so its title is never still to click.
  // What the page fetches ahead counts too: the open causes (WebCauseLinks), and before or after them the offline drawings.
  const readAhead = page.waitForRequest(/\/catalog\?/);
  const { html, refused, settled } = await open(page, baseURL!);
  expect(html, "drawn by the server, so no phone frame first").toContain('data-testid="welcome"');
  await expect(page.getByTestId("welcome-google")).toBeEnabled();
  await expect(page.getByRole("img", { name: "Stellar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Not now" })).toHaveCount(0);
  await readAhead;
  await settled(page, 3_000);
  expect(refused).toEqual([]);
  expect(await broken(page)).toEqual([]);

  const cause = context.waitForEvent("page");
  await page.getByTestId("welcome-cause-title").click();
  await expect.poll(async () => (await cause).url()).toMatch(/^https:\/\/salapi\.app\/cause\/v3-\d+$/);
  await page.getByTestId("welcome-guest").click();
  await expect(page).toHaveURL("https://salapi.app/app");
});

test.describe("on a phone", () => {
  const { userAgent, viewport, isMobile, hasTouch, deviceScaleFactor } = devices["Pixel 7"];
  test.use({ userAgent, viewport, isMobile, hasTouch, deviceScaleFactor });
  test("the app's own Sign in: the photo wall, the mark and links that open the app", async ({ page, baseURL }) => {
    const { html, refused, settled } = await open(page, baseURL!);
    expect(html, "never the computer's layout first").not.toContain('data-testid="welcome"');
    await expect(page.getByTestId("signin-wall")).toBeVisible();
    // A build without Supabase, as CI's, has the demo button in Google's place.
    await expect(page.getByRole("button", { name: /^(?:Continue with Google|Explore demo)$/ })).toBeEnabled();
    await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "https://salapi.app/terms");
    await expect(page.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "https://salapi.app/privacy");
    await settled();
    expect(refused).toEqual([]);
    expect(await broken(page)).toEqual([]);
  });
});

test("a picture that is not there never runs the app on the admin host", async ({ request, baseURL }) => {
  // Named in the header, not the address: Chromium knows every *.localhost, Node asks the machine, and CI did not know it.
  const at = new URL(baseURL!), headers = { host: `admin.localhost:${at.port}` };
  const missing = await request.get(`${at.origin}/illustrations/missing.png`, { headers });
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-security-policy"]).toBe("default-src 'none'; sandbox");
  expect((await request.get(`${at.origin}/app`, { headers })).status()).toBe(404);
});
