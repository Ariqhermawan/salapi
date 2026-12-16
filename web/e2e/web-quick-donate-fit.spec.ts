import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Owner's QA, 17 Dec 2026 (00:30 WIB, 1707 × 932): Quick donate's Amount step had a 457 px frame under the organizer and
// Recent donations, so its $2…$20 chips and Pay from sat under the pinned Review donation. On the web version's laptop
// sizes, in Light and Dark, the amount, the chips and Pay from must show whole above Review, with no scrolling.
//
// The CI server has no Supabase, so the popup draws its guest box where the frame goes (the same slot). The test reads
// that slot, then opens the harness cause's Amount step in a same-origin frame of exactly that size on the same page,
// as the popup does, with a title on two lines (the card's clamp) and an error line under the amount.

const SIZES = [[1366, 768], [1440, 900], [1600, 870], [1707, 932]] as const;
const TWO_LINES = "Solar study lamps so children along the hamlet lane can read after dark";

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
});

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** A signed-in donor in the harness (Server Actions answered here); the cause's last gifts at the per-cause cap of two. */
async function harness(page: Page, baseURL: string, theme: string) {
  const now = Math.floor(Date.now() / 1000);
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "1000000000"],
    ["salapi_e2e_usdc", "150000000"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  const answers: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
    causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p" };
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    if (!Object.hasOwn(answers, name)) return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(answers[name])}\n` });
  });
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", route => route.fulfill({ json: { ok: true, page: { now: String(now), causes: [
    { id: "90001", recentDonors: [{ id: "1", amountStroops: "300000000", createdAt: String(now - 60), display: { kind: "anonymous" } },
      { id: "2", amountStroops: "70000000", createdAt: String(now - 3600), display: { kind: "anonymous" } }] }] } } }));
}

/** Where the Amount step's parts sit in the frame, and the top of the pinned Review bar. */
function measure(page: Page) {
  return page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>("iframe[data-fit]")!.contentDocument!;
    const box = (element: Element | null | undefined) => { const rect = element!.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; };
    const presets = [...doc.querySelectorAll("button")].filter(button => /^\$(2|5|10|20)$/.test(button.textContent ?? ""));
    return {
      height: doc.documentElement.clientHeight,
      amount: box(doc.querySelector('[data-testid="cause-v2-donation-amount"]')),
      chips: { top: Math.min(...presets.map(button => box(button).top)), bottom: Math.max(...presets.map(button => box(button).bottom)) },
      payFrom: box([...doc.querySelectorAll("section")].find(section => /^Pay from/.test(section.textContent ?? ""))),
      review: box(doc.querySelector('[data-testid="cause-v2-review-donation"]')?.parentElement),
    };
  });
}

for (const theme of ["light", "dark"]) for (const [width, height] of SIZES) {
  test(`Quick donate Amount shows the amount, chips and Pay from above Review at ${width} × ${height} (${theme})`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await harness(page, baseURL!, theme);
    await page.setViewportSize({ width, height });
    const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
    // The popup's click handler loads after the page: a click before it opens the cause page, so go back and click again.
    await expect(async () => {
      if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
      await page.waitForLoadState("load");
      await page.waitForTimeout(1_500);
      await link.evaluate(anchor => (anchor as HTMLAnchorElement).click());
      await expect(page.getByTestId("web-quick-donate")).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000 });
    const slot = page.getByTestId("web-quick-guest");
    await expect(slot).toBeVisible();
    await expect(page.getByTestId("web-quick-donate").getByTestId("web-quick-recent")).toBeVisible();
    // The frame takes the slot's whole column (the box's -16px margins) under its 1px top border. Layout sizes, not the
    // on-screen box: the popup still scales in while it opens.
    const frame = await slot.evaluate(element => ({ width: (element as HTMLElement).offsetWidth + 32, height: (element as HTMLElement).offsetHeight - 1 }));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);

    await page.evaluate(({ width: w, height: h }) => {
      const element = document.createElement("iframe");
      element.src = "/donate/v3-90001";
      element.className = "sl-quick-frame";
      element.dataset.fit = "";
      element.style.cssText = `position:fixed;z-index:2147483647;top:0;left:0;width:${w}px;height:${h}px;border:0`;
      document.body.append(element);
    }, frame);
    const donate = page.frameLocator("iframe[data-fit]");
    await expect(donate.getByTestId("cause-v2-donation-amount")).toBeVisible();
    await expect(donate.locator("section", { hasText: /^Pay from/ })).toContainText("$15.00");
    await expect(donate.getByTestId("cause-v2-review-donation")).toBeVisible();
    await donate.locator(".sl-cause-title").evaluate((title, text) => { title.textContent = text; }, TWO_LINES);

    const states: Array<[string, Awaited<ReturnType<typeof measure>>]> = [["a two-line title", await measure(page)]];
    await donate.getByTestId("cause-v2-donation-amount").fill("0.5");
    await expect(donate.getByText("Enter $1 or more.")).toBeVisible();
    states.push(["Enter $1 or more", await measure(page)]);
    for (const [state, at] of states) {
      expect(Math.abs(at.height - frame.height), `${state}: frame height ${at.height} for a ${frame.height} px slot`).toBeLessThanOrEqual(1);
      expect(at.amount.top, `${state}: amount`).toBeGreaterThanOrEqual(0);
      expect(at.chips.bottom, `${state}: chips above Review`).toBeLessThanOrEqual(at.review.top);
      expect(at.payFrom.bottom, `${state}: Pay from above Review`).toBeLessThanOrEqual(at.review.top);
    }
  });
}
