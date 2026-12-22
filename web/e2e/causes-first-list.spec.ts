import { expect, test } from "@playwright/test";

/**
 * Opened at its address, /causes has the causes in its HTML, so they show before the app's code is in (22 Dec 2026: grey
 * boxes for about 6 s on a slow phone). Against the build with SALAPI_E2E_HARNESS=1 (CI).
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
});

for (const web of [false, true]) test(`the app takes the drawn list over as it is${web ? " (web version)" : ""}`, async ({ page, context }) => {
  if (web) await page.setViewportSize({ width: 1440, height: 900 });
  await context.addCookies(cookies(web));
  const problems: string[] = [];
  page.on("console", message => { if (message.type() === "error" && /hydrat|did not match|#4(?:18|19|2[0-5])\b/i.test(message.text())) problems.push(message.text()); });
  page.on("pageerror", error => problems.push(error.message));
  // The screen's own read never answers: what shows is the list the page came with.
  await page.route("**/api/public/cause-campaign-*/catalog**", () => {});
  await page.goto("/causes");
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
  await page.waitForLoadState("load");
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("a failed re-read keeps the drawn list", async ({ page, context }) => {
  await context.addCookies(cookies());
  await page.route("**/api/public/cause-campaign-*/catalog**", route => route.fulfill({ status: 503, json: { ok: false, error: "down" } }));
  const read = page.waitForResponse(response => response.url().includes("/cause-campaign-v3/catalog"));
  await page.goto("/causes");
  await read;
  await page.waitForTimeout(500);
  await expect(page.getByText(TITLE).locator("visible=true").first()).toBeVisible();
});

test("a tab tap or the warmed tab carries no list", async ({ request }) => {
  const answer = await request.get("/causes", { headers: { accept: "*/*", rsc: "1", cookie: cookies().map(({ name, value }) => `${name}=${value}`).join("; ") } });
  expect(answer.ok()).toBe(true);
  expect(await answer.text()).not.toContain(TITLE);
});
