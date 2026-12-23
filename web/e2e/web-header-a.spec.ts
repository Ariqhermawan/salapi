import { expect, test, type Page } from "@playwright/test";

// Header option A (owner, 17 Dec 2026: "A dan si salapi dan logo nya juga sama besar nya"). On a computer every web page
// shares one column (1296 px at most, a 32-72 px gutter) and one title: 48 px in a 56 px row 24 px from the top, its
// middle at y 52, starting where the column starts. Home's "Salapi" is that size and its mark as tall as it, starting at
// the column too. Back hangs in the gutter once it has room; the controls on the right sit on the title's middle.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

const PAGES = [["/", "home"], ["/causes", "donate"], ["/activity", "activity"], ["/you", "you"], ["/vault", "vault"]] as const;

/** Where the page's title (Home: its mark and wordmark), its Back and its right-hand controls sit. */
function header(page: Page, name: string) {
  return page.evaluate(name => {
    const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden"; };
    const app = document.querySelector("#app-content")!;
    const title = name === "home" ? app.querySelector('[data-testid="home-wordmark"]')! : [...app.querySelectorAll("h1")].find(shown)!;
    const head = title.closest("header")!;
    const box = title.getBoundingClientRect();
    const column = (head.closest("[data-web-wide]") ?? head.parentElement!).getBoundingClientRect();
    const mark = name === "home" ? head.querySelector("img")!.getBoundingClientRect() : null;
    const back = [...head.children].find(el => shown(el) && /back/i.test(el.getAttribute("aria-label") ?? ""))?.getBoundingClientRect() ?? null;
    const right = [...head.querySelectorAll("button, a, input"), ...(name === "activity" ? app.querySelectorAll('[role="tablist"]') : [])]
      .filter(el => shown(el) && el.getBoundingClientRect().left > box.right).map(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    const style = getComputedStyle(title);
    return { x: box.left, mid: box.top + box.height / 2, font: style.fontSize, line: style.lineHeight, weight: style.fontWeight, column: { left: column.left, width: column.width },
      mark: mark && { left: mark.left, width: mark.width, height: mark.height }, back: back && { left: back.left, right: back.right }, right };
  }, name);
}

/** The header once the web layout is on screen: a screen whose web layout comes with hydration (Activity) first paints its
 *  phone frame, so this waits for the shared column rather than reading that frame. */
async function webHeader(page: Page, name: string) {
  await expect(page.locator("#app-content header").first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await header(page, name)).column.width, { timeout: 15_000 }).toBeGreaterThan(1000);
  return header(page, name);
}

for (const theme of ["light", "dark"]) {
  for (const [width, height, left] of [[1440, 900, 72], [1707, 898, 205.5]] as const) {
    test(`every web page starts its 48 px title at the same place (${theme}, ${width} px)`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
      await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
      for (const [route, name] of PAGES) {
        await page.goto(route);
        const at = await webHeader(page, name);
        expect(at.column.left, `${name}: the shared column`).toBeCloseTo(left, 0);
        expect(at.column.width, `${name}: the shared column`).toBeCloseTo(1296, 0);
        expect(at.mid, `${name}: the title's middle`).toBeCloseTo(52, 0);
        // A title too long for the room beside the menu stands on two lines in the same row (lib/ui/web-title.ts).
        expect([at.font, at.line, at.weight], name).toEqual([...name === "vault" ? ["26px", "28px"] : ["48px", "56px"], "500"]);
        if (name === "home") {
          // The mark starts the title at the column, as tall as the wordmark.
          expect(at.mark).toEqual(expect.objectContaining({ width: 48, height: 48 }));
          expect(at.mark!.left).toBeCloseTo(left, 0);
          expect(at.x).toBeGreaterThan(at.mark!.left + 48);
        } else expect(at.x, `${name}: the title's left edge`).toBeCloseTo(left, 0);
        if (name === "home" || name === "vault") {
          // Back hangs in the gutter, inside the window.
          expect(at.back!.right).toBeLessThanOrEqual(left - 12 + 0.5);
          expect(at.back!.left).toBeGreaterThanOrEqual(0);
        }
        for (const mid of at.right) expect(Math.abs(mid - 52), `${name}: a control on the right`).toBeLessThanOrEqual(1);
      }
    });
  }
}

test("below 1416 px Back stays in the row, inside the window", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  for (const [route, name] of [["/", "home"], ["/vault", "vault"]] as const) {
    await page.goto(route);
    const at = await webHeader(page, name);
    expect(at.back!.left).toBeCloseTo(at.column.left, 0);
    expect(at.mid).toBeCloseTo(52, 0);
  }
});

test("the phone keeps its own header", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  await page.goto("/");
  const wordmark = page.getByTestId("home-wordmark");
  await expect(wordmark).toBeVisible({ timeout: 30_000 });
  expect(await wordmark.evaluate(el => getComputedStyle(el).fontSize)).toBe("22px");
  expect(await page.locator("#app-content header img").first().evaluate(el => el.getBoundingClientRect().height)).toBe(28);
  await page.goto("/you");
  await expect(page.locator("#app-content h1").first()).toBeVisible({ timeout: 30_000 });
  expect(await page.locator("#app-content h1").first().evaluate(el => getComputedStyle(el).fontSize)).toBe("28px");
});
