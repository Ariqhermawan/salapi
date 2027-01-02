import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Production, 30 Dec 2026: on a computer the first Quick donate after a page load took 470 ms, the next ones 85 to 115. Its
// donation was there already; the form's Salapi mark was not, so React showed the grey loading frame and kept it for 300 ms
// (lib/ui/no-wait.ts). And the cause being looked at waited its turn behind those above it on the page.

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

type Frame = Window & { salapiGo?: unknown; e2eHere?: boolean; e2eGrey?: boolean };
const PHOTOS = "https://photos.googleusercontent.com", PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const FRAME = 'iframe[data-web-popup="donate"]';

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}
/** A signed-in donor in the web version: only then a frame waits. The CI build has no Supabase, so its project is named here.
 *  Each frame notes when a donation is in it (`e2eHere`): a test that waits for `requestfinished` of what it fetches ahead hangs. */
async function donor(page: Page, baseURL: string) {
  await page.context().addCookies([["salapi_view", "web"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "1000000000"],
    ["salapi_e2e_usdc", "150000000"], ["salapi_locale", "en"], ["sb-e2e-harness-auth-token", "held"]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(() => {
    const Native = URL, ask = window.fetch;
    window.URL = class extends Native { constructor(url: string | URL, base?: string | URL) { super(url === "" && base === undefined ? "https://e2e-harness.supabase.co" : url, base); } };
    window.fetch = async (input, init) => {
      const answer = await ask(input, init), headers = new Headers(init?.headers);
      if (new Native(answer.url || location.href).pathname.startsWith("/donate/v3-") && headers.has("rsc") && !headers.has("next-router-segment-prefetch"))
        void answer.clone().text().then(() => { (window as Frame).e2eHere = true; });
      return answer;
    };
  });
  const answers: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
    causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p", organizerTipsAvailable: true };
  await page.route("**/*", route => {
    const request = route.request(), name = actionNames().get(request.headers()["next-action"] ?? "") ?? "";
    return request.method() === "POST" && Object.hasOwn(answers, name)
      ? route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(answers[name])}\n` }) : route.fallback();
  });
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
}
const inFrame = (page: Page, key: "salapiGo" | "e2eHere") => expect.poll(() => page.evaluate(([frame, name]) =>
  Boolean((document.querySelector<HTMLIFrameElement>(frame)?.contentWindow as Frame | undefined)?.[name as "e2eHere"]), [FRAME, key]), { timeout: 30_000 }).toBe(true);

test("the first popup opens on the form itself, also before the form's pictures are in", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await donor(page, baseURL!);
  await page.goto("/causes");
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
  await inFrame(page, "salapiGo");
  await link.evaluate(node => { node.scrollIntoView({ block: "center" }); document.dispatchEvent(new Event("scrollend")); });
  await inFrame(page, "e2eHere");
  // No picture asked for from here on ever arrives.
  await page.route("**/*", route => route.request().resourceType() === "image" ? undefined : route.fallback());
  await page.locator(FRAME).evaluate(node => {
    const own = (node as HTMLIFrameElement).contentWindow as Frame & typeof globalThis;
    new own.MutationObserver(() => { own.e2eGrey ||= Boolean(own.document.querySelector("[data-testid=donate-loading]")); }).observe(own.document, { childList: true, subtree: true });
    return new Promise<void>(done => own.requestIdleCallback(() => done()));
  });
  await link.evaluate((node: HTMLElement) => node.click());
  const popup = page.getByTestId("web-quick-donate");
  await expect(popup.frameLocator(FRAME).getByTestId("cause-v2-donation-amount")).toBeVisible();
  expect(await popup.locator(FRAME).evaluate(node => Boolean(((node as HTMLIFrameElement).contentWindow as Frame).e2eGrey)), "the grey loading frame came first").toBe(false);
});

test("the cause nearest the middle of the screen has its donation fetched first, and each only once", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await donor(page, baseURL!);
  const now = Math.floor(Date.now() / 1000), wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
  const causes = Array.from({ length: 12 }, (_, index) => ({ id: String(30 + index), title: `Reading room number ${index + 1}`, category: index % 2 ? "Education" : "Community", summary: "A room.",
    creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: `${PHOTOS}/${index}.png`, media: [{ url: `${PHOTOS}/${index}.png`, type: "image", sha256: "a".repeat(64), cover: true }], createdAt: String(now - 86_400 * (index + 1)), fundingDeadline: String(now + 9 * 86_400),
    goal: "1000000000", goalUsdCents: null, total: "60000000", netTotal: "60000000", donorCount: 6, recentDonorCount: index < 3 ? 5 - index : 0, state: "Funding", paused: false, recurring: false, ratings: { count: 0, sum: 0 } }));
  for (const key of ["v3", "v4", "v5"]) await page.route(`**/api/public/cause-campaign-${key}/catalog*`, route => route.fulfill({ json: { ok: true, role: "current", listed: true,
    page: { contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: String(now), nextOffset: null, causes: key === "v3" ? causes : [] } } }));
  await page.route(`${PHOTOS}/**`, route => route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/api/public/cause-campaign-*/recent-donations*", route => route.fulfill({ status: 503, json: { ok: false } }));
  // The donation itself, not its route's tree. None is opened here, so what the server says of these causes does not matter.
  const asked: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (request.method() === "GET" && pathname.startsWith("/donate/v3-") && !request.headers()["next-router-segment-prefetch"]) asked.push(pathname.replace("/donate/", ""));
  });
  await page.goto("/causes");
  await inFrame(page, "salapiGo");
  await expect.poll(() => page.locator('a[href^="/cause/v3-"]:not([data-full-story])').count()).toBeGreaterThan(12);
  // The one at the top of the page is in the frame before the scroll.
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBeGreaterThan(0);
  const before = [...asked];
  // Where the cause in the middle is not the first on the page. Looked for in one go: only the last place has a scroll that ends.
  const seen = await page.evaluate(() => {
    const links = [...document.querySelectorAll('a[href^="/cause/v3-"]:not([data-full-story])')].filter(link => link.getBoundingClientRect().height);
    let shown: { page: string[]; near: string[] } = { page: [], near: [] };
    for (const middle of links) {
      middle.scrollIntoView({ block: "center", behavior: "instant" });
      const far = new Map<string, number>();
      for (const link of links) {
        const at = link.getBoundingClientRect(), id = link.getAttribute("href")!.split("/")[2];
        if (at.bottom > 0 && at.top < innerHeight && at.right > 0 && at.left < innerWidth) far.set(id, Math.min(far.get(id) ?? Infinity, Math.hypot(at.left + at.right - innerWidth, at.top + at.bottom - innerHeight)));
      }
      shown = { page: [...far.keys()], near: [...far.keys()].sort((a, b) => far.get(a)! - far.get(b)!) };
      if (shown.near.length > 2 && shown.near[0] !== shown.page[0]) break;
    }
    return shown;
  });
  const due = seen.near.filter(id => !before.includes(id));
  expect(due, "in another order than on the page, or this shows nothing").not.toEqual(seen.page.filter(id => due.includes(id)));
  await expect.poll(() => due.every(id => asked.includes(id)), { timeout: 15_000 }).toBe(true);
  expect(asked.filter(id => due.includes(id)), "from the middle outwards").toEqual(due);
  expect(new Set(asked).size, "each asked for once").toBe(asked.length);
});
