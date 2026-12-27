import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { collectCspViolations } from "./helpers";

// The app opened from an Android phone's icon with nothing of ours on screen (public/sw.js, BOOT_HTML; lib/ui/cold-start.ts):
// a moving logo at once, one request for Home, and Home comes out from under it. Everything around it opens as before.
// Two things about these tests. No `route()` here: with one, Playwright turns the browser's cache off, each navigation then says
// "reload" to the worker, and that is never a cold start. And the browser answers no question about a page while another is on
// its way, so each page writes down what it showed as it leaves.
test.use({ serviceWorkers: "allow", launchOptions: { args: ["--user-agent=Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36"] } });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "A build of this branch on a development or CI server");
});

/** `despite`: the most that moved while Reduce motion was on. */
type Shown = { logo: boolean; moving: number; despite: number; theme: string | null; ground: string; steps: number };
const home = (page: Page) => page.locator('[data-testid="home-dashboard"], [data-testid="prototype-home"]');
const awake = (page: Page) => expect.poll(() => page.evaluate(() => Boolean((history.state as { __salapiNavigation?: unknown } | null)?.__salapiNavigation)), { timeout: 30_000 }).toBe(true);
/** What the pages of this window showed as they left, in order. */
const left = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("e2e-left") ?? "[]") as Shown[]);

/** The phone after its first visit: the worker is in charge and no window is open. */
async function closedApp(context: BrowserContext, baseURL: string, prepare?: () => void) {
  await context.addCookies([{ name: "salapi_welcome", value: "1", url: baseURL }]);
  const page = await context.newPage();
  await page.goto("/app", { waitUntil: "domcontentloaded" });
  if (prepare) await page.evaluate(prepare);
  await page.evaluate(async () => {
    const inCharge = new Promise(done => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
    await navigator.serviceWorker.register("/sw.js");
    if (!navigator.serviceWorker.controller) await inCharge;
  });
  await page.close();
  const [worker] = context.serviceWorkers();
  await expect.poll(() => worker.evaluate(async () => {
    const { clients } = self as unknown as { clients: { matchAll(query: object): Promise<unknown[]> } };
    return (await clients.matchAll({ type: "window", includeUncontrolled: true })).length;
  })).toBe(0);
}

/** A window that notes what each of its pages showed, and whether a page began under the cover. */
async function newWindow(context: BrowserContext) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    new MutationObserver(() => { (window as unknown as { covered: boolean }).covered = true; }).observe(document, { subtree: true, attributeFilter: ["data-boot"] });
    // Counted on screen: a page that is leaving no longer has the test's Reduce motion.
    let despite = 0;
    const look = () => { if (matchMedia("(prefers-reduced-motion: reduce)").matches) despite = Math.max(despite, document.getAnimations().length); requestAnimationFrame(look); };
    look();
    addEventListener("pagehide", () => {
      if (!location.protocol.startsWith("http")) return;
      const shown = { logo: !!document.querySelector("main > img[alt=Salapi]"), moving: document.getAnimations().length, despite, theme: document.documentElement.getAttribute("data-theme"),
        ground: getComputedStyle(document.documentElement).backgroundColor, steps: history.length };
      sessionStorage.setItem("e2e-left", JSON.stringify([...JSON.parse(sessionStorage.getItem("e2e-left") ?? "[]"), shown]));
    });
  });
  return page;
}
/** The boot page leaves by itself, so only the start of the first page is waited for here. */
const open = (page: Page) => page.goto("/app", { waitUntil: "commit" });
const covered = (page: Page) => page.evaluate(() => (window as unknown as { covered: boolean }).covered);

test("the app opened from its icon moves at once, asks for Home once, and Home comes out from under it", async ({ context, baseURL }) => {
  await closedApp(context, baseURL!);
  const asked: string[] = [];
  context.on("request", request => { if (request.serviceWorker() && request.url() === new URL("/app", baseURL).href) asked.push(request.url()); });
  const page = await newWindow(context), blocked = collectCspViolations(page);
  await open(page);
  await expect(home(page)).toHaveCount(1, { timeout: 30_000 });
  await awake(page); // Its scripts ran: the policy and nonce of the page are the server's own.
  expect(await left(page)).toEqual([{ logo: true, moving: 3, despite: 0, theme: null, ground: "rgb(247, 247, 247)", steps: await page.evaluate(() => history.length) }]);
  expect(asked, "one request for the two pages").toHaveLength(1);
  expect(blocked).toEqual([]);
  expect(new URL(page.url()).pathname).toBe("/app");
  expect(await covered(page)).toBe(true);
  await expect(page.locator("html")).not.toHaveAttribute("data-boot");

  // A reload and a second tab beside it open as they always did.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(home(page)).toHaveCount(1);
  expect((await left(page)).map(({ logo }) => logo)).toEqual([true, false]);
  expect(await covered(page)).toBeUndefined();
  const beside = await newWindow(context);
  await open(beside);
  await expect(home(beside)).toHaveCount(1, { timeout: 30_000 });
  expect(await left(beside)).toEqual([]);
  expect(asked).toHaveLength(3);
});

test("in Dark the moving page is dark, and with Reduce motion it stands still", async ({ context, baseURL }) => {
  await closedApp(context, baseURL!, () => localStorage.setItem("salapi-theme", "dark"));
  const page = await newWindow(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(home(page)).toHaveCount(1, { timeout: 30_000 });
  const [shown] = await left(page);
  expect(shown).toMatchObject({ logo: true, despite: 0, theme: "dark", ground: "rgb(23, 23, 23)" });
  // The cover is see-through when nothing may move.
  expect(await page.evaluate(() => {
    document.documentElement.setAttribute("data-boot", "");
    return ["::before", "::after"].map(part => { const { opacity, animationName, pointerEvents } = getComputedStyle(document.documentElement, part); return [opacity, animationName, pointerEvents]; });
  })).toEqual([["0", "none", "none"], ["0", "none", "none"]]);
});

test("opened without a connection it ends at the offline page, and Home comes once the connection is back", async ({ context, baseURL }) => {
  await closedApp(context, baseURL!);
  const page = await newWindow(context);
  await context.setOffline(true);
  await open(page);
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.locator("main > img[alt=Salapi]")).toHaveCount(0);
  await context.setOffline(false);
  // Two ways back, and both are right: the page opens Home by itself when the browser tells it the connection returned, and Try
  // again does when it does not (the browser forgets the test's "offline" when a window changes process, so that differs by machine).
  await expect(async () => {
    if (!await home(page).count()) await page.getByRole("link", { name: "Try again" }).click({ timeout: 2_000 });
    await expect(home(page)).toHaveCount(1, { timeout: 8_000 });
  }).toPass({ timeout: 25_000 });
});
