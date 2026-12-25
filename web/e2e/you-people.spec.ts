import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Owner, 24 Dec 2026: on the account's own Profile, Followers and Following open the names behind them and Causes supported
// opens the Supported tab. The card and the sheet are the real ones (app/qa-your-causes `?card=`); the server's answer is
// set here, since no account is signed in (scripts/organizer-follows.test.mts tests the read itself).

/** The web layout needs a computer: a mouse, and no touch screen. */
const computer = { isMobile: false, hasTouch: false };

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The fixture page runs only on development and CI servers");
});

type Person = { username: string | null; photoUrl: string | null; day: string };
type Answer = { ok: true; total: number; people: Person[] } | { ok: false };
const person = (username: string | null, day = "2026-12-04"): Person => ({ username, photoUrl: null, day });
const list = (people: Person[], total = people.length): Answer => ({ ok: true, total, people });

/** Answers readOwnFollows; `asked` holds what the page asked with: the list and the account the card shows. */
async function answerFollows(page: Page, answer: (kind: string, times: number) => Answer | Promise<Answer>) {
  const asked: string[] = [];
  await page.route("**/*", async route => {
    const id = route.request().headers()["next-action"];
    if (!id) return route.fallback();
    const manifest = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(existsSync)!;
    const names = JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>;
    if (names[id]?.exportedName !== "readOwnFollows") return route.fallback();
    const body = route.request().postData() ?? "", kind = /followers|following/.exec(body)?.[0] ?? "";
    asked.push(body);
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:{"list":"$@2"}\n2:${JSON.stringify(await answer(kind, asked.length))}\n` });
  });
  return asked;
}

const webOn = (page: Page, baseURL: string) => page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL }]);
const counts = (page: Page) => page.getByTestId("you-counts").getByRole("button");
async function open(page: Page, card: string, causes = "many") {
  await page.goto(`/qa-your-causes?causes=${causes}&card=${card}`);
  await expect(counts(page)).toHaveCount(3, { timeout: 30_000 });
}

test("Followers opens the names, newest first; only a row with a username opens a profile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const asked = await answerFollows(page, () => list([person("rina_p", "2026-12-24"), person(null, "2026-12-10"), person("a_very_long_username_of_32_chars", "2026-12-04")]));
  await open(page, "3,0");
  // A real button of at least 44 px, named with its number, that never changes the card.
  for (const button of await counts(page).all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const card = await page.getByTestId("you-counts").boundingBox();
  await page.getByRole("button", { name: "Followers, 3" }).click();
  const sheet = page.getByRole("dialog", { name: "Followers" }), rows = sheet.getByRole("listitem");
  await expect(rows).toHaveText([/@rina_p.*Followed 24 Dec 2026/, /Salapi user.*Followed 10 Dec 2026/, /@a_very_long_username_of_32_chars.*Followed 4 Dec 2026/]);
  await expect(sheet.getByRole("link")).toHaveCount(2);
  await expect(rows.first().getByRole("link")).toHaveAttribute("href", "/organizer/rina_p");
  expect(await rows.evaluateAll(items => items.filter(item => item.scrollWidth > item.clientWidth).length)).toBe(0);
  expect(asked[0]).toBe('["followers","qa-owner"]');
  expect(await page.getByTestId("you-counts").boundingBox()).toEqual(card);
  // Closing hands the focus back to the number.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Followers, 3" })).toBeFocused();
});

test("the card takes over the count its list has just read", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // Followed once more, and unfollowed, since the card was drawn.
  await answerFollows(page, kind => kind === "followers" ? list([person("rina_p"), person("budi_h")]) : list([]));
  await open(page, "1,1");
  for (const [before, after, title] of [["Followers, 1", "Followers, 2", "Followers"], ["Following, 1", "Following, 0", "Following"]]) {
    await page.getByRole("button", { name: before }).click();
    await expect(page.getByRole("dialog", { name: title }).getByText(/@budi_h|You don't follow anyone yet/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: after })).toBeFocused();
  }
});

test("a focused number has a white ring on the blue card, inside its own cell", async ({ page }) => {
  await open(page, "3,0");
  await page.getByRole("button", { name: "Followers, 3" }).focus();
  await page.keyboard.press("Tab");
  const ring = (name: string) => page.getByRole("button", { name }).evaluate(node => { const { outlineColor, outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(node); return [outlineColor, outlineStyle, outlineWidth, outlineOffset]; });
  await expect(page.getByRole("button", { name: "Following, 0" })).toBeFocused();
  expect(await ring("Following, 0")).toEqual(["rgb(255, 255, 255)", "solid", "2px", "-4px"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Edit profile" })).toBeFocused();
  expect(await ring("Edit profile")).toEqual(["rgb(255, 255, 255)", "solid", "2px", "3px"]);
});

test("the list keeps its height from the first moment to the names, and says when there are more", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  let answer = () => {};
  const waits = new Promise<void>(resolve => { answer = resolve; });
  await answerFollows(page, async kind => { await waits; return kind === "followers" ? list([person("rina_p"), person("budi_h"), person(null)]) : list(Array.from({ length: 50 }, (_, index) => person(`organizer_${index}`)), 1_204); });
  await open(page, "3,1204");
  await page.getByRole("button", { name: "Followers, 3" }).click();
  const box = page.getByTestId("follow-list");
  await expect(box.getByRole("status", { name: "Loading…" })).toBeVisible();
  const before = (await box.boundingBox())!.height;
  answer();
  await expect(box.getByRole("listitem")).toHaveCount(3);
  expect((await box.boundingBox())!.height).toBe(before);
  await expect(box).not.toContainText("Showing the newest");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Following, 1,204" }).click();
  await expect(page.getByRole("dialog", { name: "Following" }).getByRole("listitem")).toHaveCount(50);
  await expect(box).toContainText("Following since 4 Dec 2026");
  await expect(box).toContainText("Showing the newest 50 of 1,204.");
});

test("a count of 0 shows a row loading too, and its empty list takes the same room", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  let answer = () => {};
  const waits = new Promise<void>(resolve => { answer = resolve; });
  await answerFollows(page, async () => { await waits; return list([]); });
  await open(page, "0,0");
  await page.getByRole("button", { name: "Following, 0" }).click();
  const box = page.getByTestId("follow-list");
  await expect(box.locator("li")).toHaveCount(1);
  await expect(box.locator("li strong")).toBeVisible();
  const before = (await box.boundingBox())!.height;
  answer();
  await expect(box).toContainText("You don't follow anyone yet");
  expect((await box.boundingBox())!.height).toBe(before);
});

test("See causes in the empty list reads on its sheet in Light and Dark", async ({ page, baseURL }) => {
  await answerFollows(page, () => list([]));
  for (const theme of ["light", "dark"]) {
    await page.context().addCookies([{ name: "salapi-theme", value: theme, url: baseURL! }]);
    await open(page, "3,0");
    await page.getByRole("button", { name: "Following, 0" }).click();
    const link = page.getByRole("link", { name: "See causes" });
    await expect(link).toBeVisible();
    const contrast = await link.evaluate(node => {
      const rgb = (color: string) => color.match(/[\d.]+/g)!.map(Number);
      const light = (color: string) => rgb(color).slice(0, 3).map(part => part / 255).map(part => part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4)
        .reduce((sum, part, index) => sum + part * [.2126, .7152, .0722][index], 0);
      let back: Element = node;
      while ((rgb(getComputedStyle(back).backgroundColor)[3] ?? 1) === 0) back = back.parentElement!;
      const [low, high] = [getComputedStyle(node).color, getComputedStyle(back).backgroundColor].map(light).sort((a, b) => a - b);
      return (high + .05) / (low + .05);
    });
    expect(contrast, theme).toBeGreaterThanOrEqual(4.5);
  }
});

test("a list that could not be read says so and tries again; an empty one says there is nobody", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let down = true;
  await answerFollows(page, kind => kind === "following" ? list([]) : down ? { ok: false } : list([person("rina_p")]));
  await open(page, "1,0");
  await page.getByRole("button", { name: "Followers, 1" }).click();
  const sheet = page.getByRole("dialog", { name: "Followers" });
  await expect(sheet.getByRole("alert")).toContainText("This list couldn't be loaded right now.");
  await expect(sheet).not.toContainText("No followers yet");
  down = false;
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet.getByRole("listitem")).toHaveCount(1);
  // The button is gone, and the keyboard is still inside the sheet.
  expect(await sheet.evaluate(node => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Following, 0" }).click();
  const none = page.getByRole("dialog", { name: "Following" });
  await expect(none).toContainText("You don't follow anyone yet");
  await expect(none.getByRole("link", { name: "See causes" })).toHaveAttribute("href", "/causes");
});

test("a number that is not read yet cannot be opened", async ({ page }) => {
  const asked = await answerFollows(page, () => list([]));
  await open(page, "-,-");
  await expect(page.getByRole("button", { name: "Followers", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Following", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Causes supported, 3" })).toBeEnabled();
  expect(asked).toEqual([]);
});

/** Causes supported is pressed: its tab is picked, focused, whole on screen and under none of the page's own bars. */
async function openSupported(page: Page) {
  await page.getByRole("button", { name: "Causes supported, 3" }).click();
  const tab = page.locator("#you-tab-supported");
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(tab).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tab).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#you-panel-supported li")).toHaveCount(3);
  await expect.poll(() => tab.evaluate(node => {
    const box = node.getBoundingClientRect();
    return [2, box.height / 2, box.height - 2].every(y => node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + y)));
  })).toBe(true);
}

test("Causes supported opens the Supported tab, in view and focused, on a phone", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 480 });
  // From an empty News, so the page only becomes tall enough to scroll once the causes are drawn.
  await open(page, "3,0", "none");
  await openSupported(page);
  await expect(page.locator("#you-panel-supported li").last()).toBeInViewport({ ratio: 1 });
});

async function fitsEveryLanguage(page: Page, baseURL: string) {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await answerFollows(page, kind => kind === "followers" ? list([person("rina_p"), person(null)], 2) : list([]));
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL }]);
    await open(page, "2,0");
    const cut = () => page.evaluate(() => [...document.querySelectorAll("[data-testid=you-counts] button, [data-testid=follow-list] :is(li, h2, p, a, strong, small)")]
      .filter(item => item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== "inline").map(item => item.textContent));
    expect(await cut(), locale).toEqual([]);
    for (const at of [0, 1]) {
      await counts(page).nth(at).click();
      const box = page.getByTestId("follow-list");
      await expect(at ? box.getByRole("link") : box.getByRole("listitem").first()).toBeVisible();
      expect(await cut(), `${locale} ${at}`).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(box).toHaveCount(0);
    }
  }
}

test("the join date and the two buttons read whole on a phone in every language", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  // 25 Dec 2026: "Bergabung No…", and the eye of Public view squeezed to nothing beside "Tampilan publik".
  for (const locale of ["en", "tl", "id", "vi"]) for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await open(page, "2,0");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const bad = await page.evaluate(() => {
      const box = (node: Node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); };
      const meta = document.querySelector<HTMLElement>("[data-testid=you-meta]")!, joined = meta.lastElementChild!, found: string[] = [];
      if (box(joined).right > meta.getBoundingClientRect().right + 0.5 || joined.scrollWidth > joined.clientWidth) found.push(joined.textContent!);
      for (const button of document.querySelectorAll<HTMLElement>("[data-testid=you-counts] ~ div button:not([aria-label])")) {
        const edge = button.getBoundingClientRect(), words = box(button.lastChild!), icon = button.querySelector("svg")!.getBoundingClientRect();
        if (words.left < edge.left + 8 || words.right > edge.right - 8 || Math.abs((words.top + words.bottom - edge.top - edge.bottom) / 2) > 2) found.push(button.textContent!);
        // The icon is whole beside the words, or out of sight.
        if (icon.top < edge.bottom && Math.abs(icon.width - 18) > 0.5) found.push(`${button.textContent}: icon ${icon.width}`);
      }
      return { found, buttons: document.querySelectorAll("[data-testid=you-counts] ~ div button:not([aria-label])").length };
    });
    expect(bad, `${locale} at ${width}`).toEqual({ found: [], buttons: 2 });
  }
});

test("the counts and both lists fit a small phone in every language", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await fitsEveryLanguage(page, baseURL!);
});

test.describe("on a computer", () => {
  test.use(computer);

  test("the counts and both lists fit the narrowest web layout in every language", async ({ page, baseURL }) => {
    await webOn(page, baseURL!);
    await page.setViewportSize({ width: 1024, height: 768 });
    await fitsEveryLanguage(page, baseURL!);
    await expect(page.locator("[data-web-column]")).toHaveCount(2);
  });

  test("Causes supported brings its tab back under the menu from anywhere on the page", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await webOn(page, baseURL!);
    await page.setViewportSize({ width: 1440, height: 300 });
    await open(page, "3,0");
    const tab = page.locator("#you-tab-supported");
    // From far down the account's own causes, then from the middle of the Supported list itself, which runs past both
    // edges of this window: bringing the list into view would move nothing.
    for (const [from, y] of [["your causes", 900], ["supported", 130]] as const) {
      // A page that has just loaded starts at its top, so the scroll is repeated until it holds.
      await expect(async () => {
        await page.locator("#app-content").evaluate((node, top) => node.scrollTo(0, top), y);
        await expect(tab, from).not.toBeInViewport({ ratio: 1, timeout: 500 });
      }).toPass();
      await openSupported(page);
    }
  });
});
