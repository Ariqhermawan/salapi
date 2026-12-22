import { expect, test } from "@playwright/test";

/**
 * Opened at its address, /causes and Home have the causes in their HTML, so they show before the app's code is in
 * (22 Dec 2026: grey boxes for about 6 s on a slow phone). Against the build with SALAPI_E2E_HARNESS=1 (CI).
 */
const base = process.env.E2E_BASE_URL ?? "http://localhost:4747";
const TITLE = "Harness cause in USDC";
const cookies = (web = false) => ["salapi_e2e_phase=default", "salapi_e2e_first_list=1", ...(web ? ["salapi_view=web"] : [])]
  .map(pair => ({ name: pair.split("=")[0], value: pair.split("=")[1], url: base }));

test.describe("without the app's code", () => {
  test.use({ javaScriptEnabled: false });
  test("the causes are on the page", async ({ page, context }) => {
    await context.addCookies(cookies());
    await page.goto("/causes");
    await expect(page.getByText(TITLE).first()).toBeVisible();
  });
  test("Home has them too, and a tap on one opens its page", async ({ page, context }) => {
    await context.addCookies(cookies());
    await page.goto("/app");
    await page.getByTestId("home-cause-pick").filter({ hasText: TITLE }).click();
    await page.waitForURL(url => url.pathname === "/cause/v3-90001");
  });
});

for (const [path, web, welcome] of [["/causes", false, false], ["/causes", true, false], ["/app", false, false], ["/app", true, false],
  // A new guest's first Home is the Welcome screen, which draws a cause too.
  ["/app", false, true], ["/app", true, true]] as const) test(`${path}: the app takes the drawn list over as it is${web ? " (web version)" : ""}${welcome ? " under the Welcome screen" : ""}`, async ({ page, context }) => {
  if (web) await page.setViewportSize({ width: 1440, height: 900 });
  await context.addCookies(cookies(web));
  if (welcome) await context.addCookies([{ name: "salapi_e2e_welcome", value: "1", url: base }]);
  const problems: string[] = [];
  page.on("console", message => { if (message.type() === "error" && /hydrat|did not match|#4(?:18|19|2[0-5])\b/i.test(message.text())) problems.push(message.text()); });
  page.on("pageerror", error => problems.push(error.message));
  // The screen's own read never answers: what shows is the list the page came with.
  await page.route("**/api/public/cause-campaign-*/catalog**", () => {});
  await page.goto(path);
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
  await page.waitForLoadState("load");
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
  expect(problems).toEqual([]);
});

for (const path of ["/causes", "/app"]) test(`${path}: a failed re-read keeps the drawn list`, async ({ page, context }) => {
  await context.addCookies(cookies());
  await page.route("**/api/public/cause-campaign-*/catalog**", route => route.fulfill({ status: 503, json: { ok: false, error: "down" } }));
  const read = page.waitForResponse(response => response.url().includes("/cause-campaign-v3/catalog"));
  await page.goto(path);
  await read;
  await page.waitForTimeout(500);
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
});

for (const path of ["/causes", "/app"]) test(`${path}: an older answer or device copy never takes the place of the drawn list`, async ({ page, context }) => {
  const answered: string[] = [];
  await page.route("**/api/public/cause-campaign-*/catalog**", async route => {
    const response = await route.fetch(), body = await response.json();
    if (body.page) body.page = { ...body.page, now: "1796079300", causes: body.page.causes.map((cause: object) => ({ ...cause, title: "An older answer" })) };
    await route.fulfill({ response, json: body });
    answered.push(route.request().url());
  });
  // Without the list in the page the older answer is what there is, and this device keeps it.
  await context.addCookies([{ name: "salapi_e2e_phase", value: "default", url: base }]);
  await page.goto(path);
  await expect(page.getByText("An older answer").locator("visible=true").first()).toBeVisible();
  await context.addCookies(cookies());
  answered.length = 0;
  await page.goto(path);
  await expect.poll(() => answered.filter(url => url.includes("-v3/")).length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
  await expect(page.getByText("An older answer")).toHaveCount(0);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) test(`Home keeps the LIVE strip's row at ${viewport.width}x${viewport.height}, so its donations never move the cards`, async ({ page, context }) => {
  await context.addCookies(cookies());
  await page.setViewportSize(viewport);
  let answer = () => {};
  const measured = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", async route => {
    await measured;
    await route.fulfill({ json: { ok: true, page: { now: "1796079400", causes: [
      { id: "90001", recentDonors: [{ id: "1", amountStroops: "50000000", createdAt: "1796079300", display: { kind: "anonymous" } }] }] } } });
  });
  const card = page.getByTestId("home-cause-pick").first();
  await page.goto("/app");
  await expect(page.locator("[data-live-hold]")).toBeVisible();
  // Home has measured its phone (a short one draws smaller): from here only the strip could move the card.
  await page.waitForFunction(() => document.querySelector<HTMLElement>("[data-testid=home-dashboard]")?.style.getPropertyValue("--home-zoom"));
  const before = await card.boundingBox();
  answer();
  await expect(page.getByTestId("home-donation-ticker")).toBeVisible();
  await expect(page.locator("[data-live-hold]")).toHaveCount(0);
  expect(await card.boundingBox()).toEqual(before);
});

for (const path of ["/causes", "/app"]) test(`${path}: a tab tap or the warmed tab carries no list`, async ({ request }) => {
  const answer = await request.get(path, { headers: { accept: "*/*", rsc: "1", cookie: cookies().map(({ name, value }) => `${name}=${value}`).join("; ") } });
  expect(answer.ok()).toBe(true);
  expect(await answer.text()).not.toContain(TITLE);
});
