import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";

// The landing's first screen: the words and figures of variant B "Editorial" (10 Dec 2026) beside or around two comic
// panels, with a comic and questions below it (Ariq's pick, 23 Dec 2026). At the sizes Ariq checks and in every language
// the landing offers, both panels are seen whole before any scroll (an upright tablet sees the top of the first one, under
// the words and the figures) and the figures stay inside theirs. The figures are mocked
// at today's real size and at a larger one, so the check does not wait on Production data. Both count the Sends too, so
// the longer "Donation & send volume" label is the one that has to fit. Sign-ups joined as a fourth count (owner, 10 Dec
// 2026) and grow first, so a set has them in the thousands; the larger set keeps three counts, as when the sign-ups read
// fails: four counts in the thousands do not fit the narrowest panel (1180 x 820) in Filipino.
const FIGURES = {
  today: { organizers: 13, causes: 13, raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: "0", raisedStroops: null, donors: 6, signups: 33 },
  "more sign-ups": { organizers: 13, causes: 13, raisedUsdcUnits: "395300000", sentUsdcUnits: "215800000", vaultUsdcUnits: "0", raisedStroops: null, donors: 6, signups: 1234 },
  larger: { organizers: 1234, causes: 1234, raisedUsdcUnits: "100000000000", sentUsdcUnits: "23450000000", vaultUsdcUnits: "0", raisedStroops: null, donors: 12345 },
};
const PHONES = [[360, 640], [390, 664], [390, 844]] as const;
// Narrower phones: the bar must still fit one row (no sideways scroll), with room to spare for other fonts.
const NARROW = [320, 340] as const;
// Tablets in portrait (iPad Mini, iPad, iPad Air, iPad Pro 11): one column with no phone (owner, 10 Dec 2026).
const TABLETS = [[768, 1024], [810, 1080], [820, 1180], [834, 1194]] as const;
const COMPUTERS = [[1024, 700], [1180, 820], [1280, 760], [1440, 900]] as const;

async function openHero(page: Page, language: string, figures: object) {
  await page.route("**/api/public/landing-stats", route => route.fulfill({ json: { ok: true, stats: figures } }));
  await page.addInitScript(lang => localStorage.setItem("salapi-lp-language", lang), language);
  await page.goto("/landing", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".lp-stats")).toHaveAttribute("data-state", "ready", { timeout: 15000 });
  // Measure the figures as they finally stand: rolling with number-flow, which loads on its own after the page.
  await expect(page.locator(".lp-stats [data-stat='raised'] number-flow")).toBeAttached();
}

async function expectFirstScreen(page: Page, uprightTablet = false) {
  const fit = await page.evaluate(uprightTablet => {
    const root = document.documentElement;
    // A computer's figures stay inside their glass panel; a phone has no panel (its amount card is 8 px wider than the
    // column on purpose), so there they stay inside the window.
    const panel = innerWidth < 640 ? { left: 0, right: innerWidth } : document.querySelector(".lp-stats")!.getBoundingClientRect();
    const outside = [...document.querySelectorAll(".lp-stats *")].filter(element => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && (box.left < panel.left - 0.5 || box.right > panel.right + 0.5);
    }).length;
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const whole = (selector: string) => box(selector).top >= 0 && box(selector).bottom <= innerHeight + 0.5;
    return {
      across: root.scrollWidth - innerWidth, outside,
      // Owner, 23 Dec 2026: on a phone too, the panels are seen without scrolling; there the figures follow under them.
      panels: uprightTablet ? box(".hs").top <= innerHeight - 200 : whole(".hs"), headline: whole("h1"), figures: innerWidth < 640 || whole(".lp-stats"),
      comicBelow: box("#comic").top >= box(".lp-stats").bottom && box("#comic").top >= box(".hs").bottom,
    };
  }, uprightTablet);
  expect(fit).toEqual({ across: 0, outside: 0, panels: true, headline: true, figures: true, comicBelow: true });
}

// The tabs and the switch keep 8 px between them and from the window's edge, and Powered by Stellar (in the bar from
// 768 px) 16 px from the tabs: CI's fonts are a little wider than Windows'.
async function expectBarFits(page: Page) {
  const bar = await page.evaluate(() => {
    const tabs = document.querySelector(".lp-tabs")!.getBoundingClientRect();
    const lang = document.querySelector(".lp-lang")!.getBoundingClientRect();
    const powered = document.querySelector(".lp-bar-powered")!.getBoundingClientRect();
    return {
      across: document.documentElement.scrollWidth - innerWidth,
      roomy: lang.left - tabs.right >= 8 && innerWidth - lang.right >= 8 && (powered.width === 0 || tabs.left - powered.right >= 16),
    };
  });
  expect(bar).toEqual({ across: 0, roomy: true });
}

for (const [figuresName, figures] of Object.entries(FIGURES)) {
  for (const language of ["en", "id", "tl"]) {
    test.describe(`${language}, ${figuresName}'s figures`, () => {
      test.describe("phones", () => {
        test.use({ isMobile: true, hasTouch: true });
        for (const [width, height] of PHONES) {
          test(`${width} x ${height} shows both panels before any scroll`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await openHero(page, language, figures);
            await expectFirstScreen(page);
            await expectBarFits(page);
            // Owner, 10 Dec 2026 ("Hapus di HP"): a phone draws the page as it loads, with no veil.
            await expect(page.locator("#lp-veil")).toHaveCount(0);
          });
        }
        for (const width of NARROW) {
          test(`${width} wide keeps the bar in one row`, async ({ page }) => {
            await page.setViewportSize({ width, height: 640 });
            await openHero(page, language, figures);
            await expectBarFits(page);
          });
        }
      });
      test.describe("tablets", () => {
        test.use({ isMobile: false, hasTouch: true });
        for (const [width, height] of TABLETS) {
          test(`${width} x ${height} is one column with the panels under the figures, and no phone`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await openHero(page, language, figures);
            await expectFirstScreen(page, true);
            await expectBarFits(page);
            await expect(page.locator(".device-slot")).toBeHidden();
            await expect(page.locator("iframe.live-app")).not.toHaveAttribute("src", /./);
          });
        }
      });
      test.describe("computers", () => {
        test.use({ isMobile: false, hasTouch: false });
        for (const [width, height] of COMPUTERS) {
          test(`${width} x ${height} shows the words, the figures and both panels before any scroll`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await openHero(page, language, figures);
            await expectFirstScreen(page);
            await expectBarFits(page);
          });
        }
      });
    });
  }
}

test.describe("links", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

  test("the award badges open their news in a new tab and the panels open the app's screens", async ({ page }) => {
    await openHero(page, "en", FIGURES.today);
    const award = page.locator(".lp-chips .lp-award:not(.lp-insta)");
    await expect(award).toHaveAttribute("href", "https://aibc.world/news/aibc-startup-pitch-2026-finalists-announced/");
    await expect(award).toHaveAttribute("target", "_blank");
    await expect(award).toHaveAttribute("rel", "noopener noreferrer");
    // Owner, 10 Dec 2026: the Stellar Instawards badge stands beside AIBC's and opens the announcement on X.
    const insta = page.getByRole("link", { name: "Stellar Instawards $10K Winner, opens x.com in a new tab", exact: true });
    await expect(insta).toHaveAttribute("href", "https://x.com/salapiapp/status/2124381294864056560");
    await expect(insta).toHaveAttribute("target", "_blank");
    await expect(insta).toHaveAttribute("rel", "noopener noreferrer");
    await expect(insta).toHaveText(/Stellar\s*Instawards \$10K Winner/);
    // Powered by Stellar moves to the bar, over the panel's left edge.
    const powered = await page.evaluate(() => [
      document.querySelector(".lp-bar-powered")!.getBoundingClientRect().left,
      document.querySelector(".lp-name")!.getBoundingClientRect().left,
    ]);
    expect(Math.abs(powered[0] - powered[1])).toBeLessThanOrEqual(1);
    const panels = page.getByRole("navigation", { name: "Try Salapi", exact: true });
    // On a computer the panels open the web version at their screen (Farrel, 18 Dec 2026, farreledwin/salapi#24).
    await expect(panels.getByRole("link", { name: "Give with clarity", exact: true })).toHaveAttribute("href", "/web?screen=/causes");
    await expect(panels.getByRole("link", { name: "Send by @username", exact: true })).toHaveAttribute("href", "/web?screen=/send");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Community\s*giving,\s*traced\s*on-chain\./);
    await expect(page.locator(".lp-stats [data-stat='raised'] dt")).toHaveText("Donation & send volume");
    // The figure rolls with number-flow (owner, 10 Dec 2026), which draws its digits in a shadow tree.
    const raised = page.locator(".lp-stats [data-stat='raised'] number-flow");
    await expect(raised).toHaveJSProperty("value", "61.11");
    await expect(raised).toHaveJSProperty("numberPrefix", "$");
    await expect(page.locator(".lp-unit")).toBeVisible();
    await expect(page.getByText(/save together|Money for everyone/i)).toHaveCount(0);
  });

  // 24 Dec 2026: the drawn phone belongs to Try with Mobile Version. The web version and the landing itself have no phone,
  // so the veil before them is plain.
  test("the loading veil draws a phone only on the way to the page that has one", async ({ page }) => {
    await page.addInitScript(() => {
      const drawn: boolean[] = [];
      Object.assign(window, { drawn });
      new MutationObserver(() => {
        const veil = document.querySelector<HTMLElement>("#lp-veil");
        if (veil?.dataset.state === "on") drawn.push(veil.querySelector("svg")!.getClientRects().length > 0);
      }).observe(document, { childList: true, subtree: true });
    });
    const opened = () => page.evaluate(() => (window as unknown as { drawn: boolean[] }).drawn);
    // Read as the link is pressed: the next page is on its way a moment later.
    const press = (link: string) => page.evaluate(link => {
      document.querySelector<HTMLElement>(link)!.click();
      const veil = document.querySelector<HTMLElement>("#lp-veil")!;
      return { state: veil.dataset.state, phone: veil.querySelector("svg")!.getClientRects().length > 0 };
    }, link);
    await openHero(page, "en", FIGURES.today);
    expect(new Set(await opened())).toEqual(new Set([false]));
    expect(await press("[data-tab='app']")).toEqual({ state: "on", phone: true });
    await page.waitForURL(/view=app/);
    await expect(page.locator("#lp-veil")).toHaveAttribute("data-state", "off", { timeout: 15000 });
    expect(new Set(await opened())).toEqual(new Set([true]));
    expect(await press(".lp-back")).toEqual({ state: "on", phone: false });
    await page.waitForURL(/\/landing$/);
    await expect(page.locator("#lp-veil")).toHaveAttribute("data-state", "off", { timeout: 15000 });
    expect(new Set(await opened())).toEqual(new Set([false]));
    expect(await press(".lp-tab-web")).toEqual({ state: "on", phone: false });
    await page.waitForURL(/\/app$/);
  });

  // Owner, 10 Dec 2026: Sign-ups stands second, after the amount; a window 800 px tall or more stacks each count's doodle
  // over its figure, a shorter one keeps it beside the figure.
  test("Sign-ups stands after the amount, stacked on a tall window and in one row on a short one", async ({ page }) => {
    await openHero(page, "en", FIGURES.today);
    await expect(page.locator(".lp-stats [data-stat]")).toHaveCount(5);
    expect(await page.locator(".lp-stats [data-stat]").evaluateAll(figures => figures.map(figure => (figure as HTMLElement).dataset.stat)))
      .toEqual(["raised", "signups", "organizers", "causes", "donors"]);
    const signups = page.locator(".lp-stats [data-stat='signups']");
    await expect(signups.locator("dt")).toHaveText("Sign-ups");
    await expect(signups.locator("number-flow")).toHaveJSProperty("value", "33");
    await expect(signups.locator("img.lp-ic")).toHaveAttribute("src", "/landing/assets/icon-signups.webp");
    const below = () => signups.evaluate(figure => figure.querySelector(".lp-n")!.getBoundingClientRect().top
      >= figure.querySelector(".lp-ic")!.getBoundingClientRect().bottom - 1);
    expect(await below()).toBe(true);
    await page.setViewportSize({ width: 1280, height: 760 });
    expect(await below()).toBe(false);
  });
});

// Ariq's pick of 23 Dec 2026: under the first screen, a comic in which one coin is followed, then the questions.
test.describe("the comic and the questions", () => {
  for (const [name, width, height] of [["a phone", 390, 844], ["a computer", 1440, 900]] as const) {
    test(`on ${name} every line is in the language picked, and says how many organizers there are`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openHero(page, "en", FIGURES.today);
      const comic = page.locator("#comic");
      await expect(comic.getByRole("heading", { level: 2 }).first()).toHaveText("Follow one coin.");
      await expect(comic.locator("[data-organizers]")).toHaveText(/^13 organizers have registered on Testnet so far\.$/);
      for (const [language, first, count] of [["Bahasa Indonesia", "Ikuti satu koin.", /^13 penggalang /], ["Filipino", "Sundan ang coin.", /^13 organizer /],
        ["English", "Follow one coin.", /^13 organizers /]] as const) {
        await page.locator(".lp-lang").getByRole("button", { name: language, exact: true }).click();
        await expect(comic.getByRole("heading", { level: 2 }).first()).toHaveText(first);
        await expect(comic.locator("[data-organizers]")).toHaveText(count);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      }
    });
  }

  // 24 Dec 2026: the way is worked out in comic.js, because reading it from the browser froze the page for 1.5 s.
  for (const [name, width, height, step] of [["a phone", 390, 844, 5.4], ["a computer", 1440, 900, 1.95]] as const) {
    test(`on ${name} the coin's trail lies where the browser itself draws its way, and the page never asks it`, async ({ page }) => {
      await page.addInitScript(() => {
        const real = SVGGeometryElement.prototype.getPointAtLength;
        SVGGeometryElement.prototype.getPointAtLength = function (length) { Object.assign(window, { asked: true }); return real.call(this, length); };
      });
      await page.setViewportSize({ width, height });
      await openHero(page, "en", FIGURES.today);
      await page.locator("#questions").scrollIntoViewIfNeeded();
      await expect(page.locator(".dots .past").first()).toBeAttached();
      const { asked, count, worst } = await page.evaluate(async ({ phone, step }) => {
        const asked = "asked" in window;
        const ways = [...(await (await fetch("/landing/comic.js")).text()).matchAll(/^ {4}"(M[^"]+)",$/gm)].map(([, way]) => way);
        const way = document.createElementNS("http://www.w3.org/2000/svg", "path");
        way.setAttribute("d", ways[phone ? 1 : 0]);
        const dots = [...document.querySelectorAll(".dots path")];
        let worst = 0;
        for (let i = 0; i < dots.length; i += 12) {
          const [x, y] = dots[i].getAttribute("d")!.slice(1).split(/[ L]/).map(Number), there = way.getPointAtLength(i * step);
          worst = Math.max(worst, Math.hypot(x - there.x, y - there.y));
        }
        return { asked, count: dots.length, worst };
      }, { phone: width < 820, step });
      expect(asked).toBe(false);
      expect(count).toBeGreaterThan(400);
      // In hundredths of the page's width: a quarter of the trail's own line.
      expect(worst).toBeLessThan(0.15);
    });
  }

  for (const language of ["en", "id", "tl"])
    test(`on a 360 px phone no speech bubble lies over the line about test money, in ${language}`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await openHero(page, language, FIGURES.today);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      // Where the comic lays them out (offset), whatever the pop-in is doing: one line ends above the bubble, a second ran under it.
      expect(await page.evaluate(async () => {
        await document.fonts.ready;
        const bubble = document.querySelector<HTMLElement>("#from")!, note = bubble.previousElementSibling as HTMLElement;
        return bubble.offsetTop - note.offsetTop - note.offsetHeight;
      })).toBeGreaterThanOrEqual(0);
    });

  test("a question opens on its own and closes the one before it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openHero(page, "en", FIGURES.today);
    const [money, fee] = ["Is this real money?", "Who pays the network fee?"].map(name => page.locator("details", { has: page.getByText(name, { exact: true }) }));
    await expect(money).toHaveAttribute("open", "");
    await fee.locator("summary").click();
    await expect(fee.getByText("Stellar calls that a fee bump.")).toBeVisible();
    await expect(money).not.toHaveAttribute("open", "");
  });

  test("the organizers' line is gone, not wrong, while their number is unknown", async ({ page }) => {
    await openHero(page, "en", { ...FIGURES.today, organizers: null });
    await expect(page.locator("[data-organizers]")).toBeHidden();
  });

  test("with Reduce motion on nothing in the drawings moves", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openHero(page, "en", FIGURES.today);
    await page.locator("#comic").scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.getAnimations().filter(motion => motion.playState === "running").length)).toBe(0);
  });
});

// Owner, 10 Dec 2026: leaving for Try the App before the figures answered, then Back, left the panel empty (the page
// came back from the back/forward cache with its read cut short). The figures are read again on Back, and while the
// page is open a new figure rolls in with number-flow.
test.describe("live figures", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });

  test("Back after leaving before the figures answered still shows them, and a new figure rolls in", async ({ page }) => {
    let figures: object = FIGURES.today;
    // The first read is cut off by leaving, as a browser does to a page it puts in the back/forward cache.
    let reads = 0;
    await page.route("**/api/public/landing-stats", async route => {
      if (++reads === 1) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        await route.abort().catch(() => {});
        return;
      }
      await route.fulfill({ json: { ok: true, stats: figures } }).catch(() => {});
    });
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".lp-stats")).toHaveAttribute("data-state", "loading");
    await page.getByRole("navigation", { name: "Pages", exact: true }).getByRole("link", { name: "Try with Web Version", exact: true }).click();
    await page.waitForURL(/\/app/);
    await page.waitForTimeout(2000);
    await page.goBack();
    await expect(page.locator(".lp-stats")).toHaveAttribute("data-state", "ready", { timeout: 15000 });
    const donors = page.locator(".lp-stats [data-stat='donors'] number-flow");
    await expect(donors).toHaveJSProperty("value", "6");

    figures = { ...FIGURES.today, donors: 7 };
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(donors).toHaveJSProperty("value", "7");
  });
  test("a confirmed change rolls an open landing at once over Realtime, and an older read never steps it back", async ({ page }) => {
    // Owner, 11 Dec 2026 ("bikin jadi instan aja angkanya"): the server writes the figures' row after a confirmed write
    // and the page follows it over Supabase Realtime, mocked here at the socket.
    const at = Date.now();
    let read = { stats: FIGURES.today as object, asOf: at };
    let reads = 0;
    await page.route("**/api/public/landing-stats", route => { reads += 1;
      return route.fulfill({ json: { ok: true, ...read, live: { url: "https://e2e-landing.supabase.co", key: "e2e.anon.key" } } }); });
    let socket: WebSocketRoute | null = null;
    const joins: Array<Record<string, unknown>> = [];
    await page.routeWebSocket(/^wss:\/\/e2e-landing\.supabase\.co\/realtime\/v1\/websocket\?apikey=e2e\.anon\.key&vsn=1\.0\.0$/, ws => {
      socket = ws;
      ws.onMessage(message => {
        const data = JSON.parse(String(message));
        if (data.event !== "phx_join") return;
        joins.push(data.payload);
        ws.send(JSON.stringify({ topic: data.topic, event: "phx_reply", payload: { status: "ok", response: {} }, ref: data.ref }));
      });
    });
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".lp-stats")).toHaveAttribute("data-state", "ready", { timeout: 15000 });
    const donors = page.locator(".lp-stats [data-stat='donors'] number-flow");
    const signups = page.locator(".lp-stats [data-stat='signups'] number-flow");
    await expect(donors).toHaveJSProperty("value", "6");
    await expect.poll(() => joins.length).toBe(1);
    expect(joins[0]).toMatchObject({ access_token: "e2e.anon.key",
      config: { postgres_changes: [{ event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }] } });

    const push = (stats: object, asOf: number) => socket!.send(JSON.stringify({ topic: "realtime:landing-stats", event: "postgres_changes",
      payload: { data: { type: "UPDATE", schema: "public", table: "landing_stats_snapshot", record: { id: 1, stats, as_of: new Date(asOf).toISOString() } } }, ref: null }));
    push({ ...FIGURES.today, donors: 7, signups: 34 }, at + 5000);
    await expect(donors).toHaveJSProperty("value", "7");
    await expect(signups).toHaveJSProperty("value", "34");

    // An edge copy of the 30 s read made before that change, and an older push, are both ignored.
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => reads).toBe(2);
    push({ ...FIGURES.today, donors: 5 }, at + 1000);
    await page.waitForTimeout(500);
    await expect(donors).toHaveJSProperty("value", "7");
    await expect(signups).toHaveJSProperty("value", "34");

    // A newer read still draws as before.
    read = { stats: { ...FIGURES.today, donors: 8, signups: 34 }, asOf: at + 10000 };
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(donors).toHaveJSProperty("value", "8");
  });
  test("a failed first read keeps the row's place and tries again soon, so the row never drops out", async ({ page }) => {
    // Owner, 11 Dec 2026 ("kadang ke load kadang engga"): a slow first read dropped the row for 30 s and moved the hero.
    let reads = 0;
    await page.route("**/api/public/landing-stats", route => (++reads <= 2
      ? route.fulfill({ status: 503, json: { ok: false, error: "Landing figures are unavailable." } })
      : route.fulfill({ json: { ok: true, stats: FIGURES.today } })));
    await page.addInitScript(() => {
      const states: string[] = [];
      Object.assign(window, { lpStates: states });
      new MutationObserver(records => records.forEach(record => {
        const element = record.target as HTMLElement;
        if (element.classList?.contains("lp-stats")) states.push(element.dataset.state ?? "");
      })).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-state"] });
    });
    await page.goto("/landing", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".lp-stats")).toHaveAttribute("data-state", "ready", { timeout: 15000 });
    expect(reads).toBe(3);
    expect(await page.evaluate(() => (window as unknown as { lpStates: string[] }).lpStates)).not.toContain("off");
  });
});

// 22 Dec 2026: opening salapi.app wrote the landing's own guess over the language picked in the app.
for (const [picked, landing] of [["id", "id"], ["vi", "en"]] as const) {
  test(`the landing keeps the app's language: ${picked}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, locale: "en-US" });
    const page = await context.newPage();
    await page.addInitScript(lang => { if (!localStorage.getItem("salapi_locale")) localStorage.setItem("salapi_locale", lang); }, picked);
    await page.goto("/landing", { waitUntil: "load" });
    // Vietnamese has no landing copy: English here, still Vietnamese in the app.
    await expect(page.locator("html")).toHaveAttribute("lang", landing);
    expect(await page.evaluate(() => localStorage.getItem("salapi_locale"))).toBe(picked);
    expect((await context.cookies()).find(cookie => cookie.name === "salapi_locale")?.value).toBe(picked);
    await context.close();
  });
}

// The same day: a shared link opened in English on an Indonesian, Filipino or Vietnamese phone.
for (const [phone, language] of [["id-ID", "id"], ["fil-PH", "tl"], ["vi-VN", "vi"], ["en-PH", "en"]] as const) {
  test(`a first visit from a ${phone} phone gets its first HTML in "${language}"`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, locale: phone });
    const page = await context.newPage();
    const response = await page.goto("/learn", { waitUntil: "domcontentloaded" });
    expect(await response!.text()).toContain(`<html lang="${language}"`);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    expect((await context.cookies()).find(cookie => cookie.name === "salapi_locale")?.value).toBe(language === "en" ? undefined : language);
    await context.close();
  });
}
