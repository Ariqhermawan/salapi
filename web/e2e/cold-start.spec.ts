import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { collectCspViolations } from "./helpers";

// The app opened from an Android phone's icon with nothing of ours on screen (public/sw.js, BOOT_HTML; lib/ui/cold-start.ts):
// a moving picture at once, one request for Home, and Home comes out from under it. Everything around it opens as before.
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
  await awake(page); // On a development server the page takes every worker away as it wakes.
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
      const shown = { logo: !!document.querySelector("main[aria-label=Salapi] .sl-boot-boat"), moving: document.getAnimations().length, despite, theme: document.documentElement.getAttribute("data-theme"),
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
  const [{ moving, ...boot }, ...rest] = await left(page);
  // The light runs round, the boat rocks on two waves; on its way in there is more.
  expect(moving).toBeGreaterThanOrEqual(4);
  expect([boot, ...rest]).toEqual([{ logo: true, despite: 0, theme: null, ground: "rgb(247, 247, 247)", steps: await page.evaluate(() => history.length) }]);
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

test("in Dark the moving page is dark, and with Reduce motion only its light breathes", async ({ context, baseURL }) => {
  await closedApp(context, baseURL!, () => localStorage.setItem("salapi-theme", "dark"));
  const page = await newWindow(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(home(page)).toHaveCount(1, { timeout: 30_000 });
  const [shown] = await left(page);
  expect(shown).toMatchObject({ logo: true, theme: "dark", ground: "rgb(23, 23, 23)" });
  expect(shown.despite, "at most the light, breathing; it had no frame yet when the answer came at once").toBeLessThanOrEqual(1);
  // The same style lies over the real page.
  expect(await page.evaluate(() => {
    document.documentElement.setAttribute("data-boot", "");
    const boot = document.querySelector(".sl-boot")!, { animationName: cover } = getComputedStyle(boot);
    // Never let go by a script: it goes by itself, and a tap on what shows through as it does is the page's.
    const [hold] = boot.getAnimations().filter(each => (each as CSSAnimation).animationName === cover);
    hold.pause();
    const taps = [1_400, 1_600].map(at => { hold.currentTime = at; return getComputedStyle(boot).pointerEvents; });
    const moving = [...document.querySelectorAll(".sl-boot-pic *")].map(part => getComputedStyle(part)).filter(({ animationName, display }) => animationName !== "none" && display !== "none").map(({ animationName }) => animationName);
    document.documentElement.removeAttribute("data-boot");
    return [cover, ...moving, ...taps];
  })).toEqual(["sl-boot-hold", "sl-boot-breathe", "auto", "none"]);
});

test("opened without a connection it ends at the offline page, and Home comes once the connection is back", async ({ context, baseURL }) => {
  await closedApp(context, baseURL!);
  const page = await newWindow(context);
  await context.setOffline(true);
  await open(page);
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.locator("main[aria-label=Salapi]")).toHaveCount(0);
  await context.setOffline(false);
  // Two ways back, and both are right: the page opens Home by itself when the browser tells it the connection returned, and Try
  // again does when it does not (the browser forgets the test's "offline" when a window changes process, so that differs by machine).
  await expect(async () => {
    if (!await home(page).count()) await page.getByRole("link", { name: "Try again" }).click({ timeout: 2_000 });
    await expect(home(page)).toHaveCount(1, { timeout: 8_000 });
  }).toPass({ timeout: 25_000 });
});

// Without a worker's page before it, as on an installed iPhone: the picture is the real page's own first paint.
test.describe("from an iPhone's icon", () => {
  test.use({ viewport: { width: 360, height: 728 }, serviceWorkers: "block", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148" });
  type Seen = { at: number; shown: boolean; opacity: number; waiting: boolean };
  /** Home opened by somebody signed in; `answers` lets its causes come. Every frame is written down: how much of the picture is there. */
  async function openFromIcon(page: Page, baseURL: string, theme = "light") {
    // No server here knows the made-up session, so Home draws a guest's once its code runs: the causes are what it waits for.
    await page.context().addCookies([["salapi_welcome", "1"], ["sb-e2e-auth-token", "base64-x"], ["salapi-theme", theme]].map(([name, value]) => ({ name, value, url: baseURL })));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { value: true });
      Object.defineProperty(history, "length", { value: 1 }); // The test's window had an empty page before this one.
      const seen: object[] = []; Object.assign(window, { seen });
      const look = () => {
        const cover = document.querySelector(".sl-boot"), style = cover && getComputedStyle(cover);
        if (style && document.querySelector("#app-content")) seen.push({ at: performance.now(), shown: style.display !== "none" && style.visibility === "visible", opacity: Number(style.opacity), waiting: !!document.querySelector('#app-content [aria-busy="true"]') });
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    let answers = () => {};
    const open = new Promise<void>(done => { answers = done; });
    await page.route("**/api/public/cause-campaign-v*/**", async route => { await open; await route.fulfill({ status: 503, json: { ok: false } }).catch(() => {}); });
    await page.goto("/app", { waitUntil: "domcontentloaded" });
    return { answers, seen: () => page.evaluate(() => (window as unknown as { seen: Seen[] }).seen) };
  }
  const gone = (page: Page) => expect.poll(() => page.evaluate(() => (window as unknown as { seen: Seen[] }).seen.at(-1)?.shown), { timeout: 10_000 }).toBe(false);

  test("the picture is there from the first frame, covers a Home that waits, and ends by itself", async ({ page, baseURL }) => {
    const { answers, seen } = await openFromIcon(page, baseURL!);
    // Home stands under it for a screen reader; only the picture itself is left out.
    await expect(page.locator(".sl-boot")).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("navigation").getByText("Home", { exact: true })).toBeAttached();
    await gone(page);
    const frames = await seen(), first = frames[0], last = frames.findLast(({ shown }) => shown)!;
    test.skip(!first.waiting, "This server drew the causes itself");
    expect([first.shown, first.opacity]).toEqual([true, 1]);
    expect(last.waiting, "nothing of Home had come: it went all the same").toBe(true);
    expect(last.at - first.at).toBeGreaterThan(1_300);
    expect(last.at - first.at).toBeLessThan(2_400);
    expect(await page.evaluate(() => document.elementFromPoint(180, 300)?.closest(".sl-boot") ?? null)).toBeNull();
    answers();
  });

  test("it goes as soon as Home has its causes, in Dark too", async ({ page, baseURL }) => {
    const { answers, seen } = await openFromIcon(page, baseURL!, "dark");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".sl-boot")!).backgroundColor)).toBe("rgb(23, 23, 23)");
    answers();
    await gone(page);
    // From the first frame without a waiting part, only its own fade is left (240 ms).
    const frames = await seen(), whole = frames.find(({ waiting }) => !waiting)!, last = frames.findLast(({ shown }) => shown)!;
    expect(last.at - whole.at).toBeLessThan(900);
    await expect(page.locator("html")).not.toHaveAttribute("data-boot");
  });
});
