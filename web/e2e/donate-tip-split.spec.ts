import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import { causeCopy } from "../lib/i18n/cause-v42";
import { causeV5GiveCopy } from "../lib/i18n/cause-v5-give";
import { readyDonate } from "./helpers";
import { screenModules } from "./screen-modules";

// Owner, 26 Dec 2026: a $2 tip never said that 2% of it is Salapi's, in the tip's popup or on Donate, where "Platform fee"
// ($0.04) is the donation's alone. Both say it now, and Donate, with the line more under the tip, is still one page: on a
// phone and in the web version's popup, in every language, typed in dollars or in the Currency setting, with the longest
// name an organizer can have. The other causes' Donate is the harness cause's own page; a Cause v5 has none on this server,
// so its screen is drawn into that page's styles from its own modules (screen-modules.ts), with the local preview's cause.
const LOCALES = ["en", "tl", "id", "vi"] as const;
type Locale = (typeof LOCALES)[number];
const LONG_NAME = "maria_clara_delacruz_santos_26";
const PHONES = [[390, 844], [360, 740], [390, 667], [360, 640]] as const;
/** A computer's window, and how tall the Donate popup's frame is in it (held to the real popup below). */
const WINDOWS = [[1440, 900, 617], [1280, 720, 560], [1024, 768, 598], [1280, 560, 451]] as const;
const FRAME_WIDTH = 440;
/** $2 for the tip, $20 for the gift, one over any balance here ($249 and the tip, of $250 or $97), and one under $1. */
const TYPED = { en: { tip: "2", gift: "20", over: "249", under: "0.5" }, id: { tip: "32000", gift: "320000", over: "3990000", under: "5000" },
  tl: { tip: "116", gift: "1160", over: "14450", under: "50" }, vi: { tip: "51000", gift: "510000", over: "6350000", under: "5000" } } as const;
type Currency = keyof typeof TYPED;

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
});

/** Today's rates, as fresh as the moment they are asked for: a tip typed in another currency waits for a fresh one. */
const prices = (now = Math.floor(Date.now() / 1000)) => ({ status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
  xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: now }, usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } });
const ANSWERS: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
  causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p", organizerTipsAvailable: true };

/** A donor with $250 in the harness, whose Server Actions are answered here. */
async function harness(page: Page, baseURL: string, { locale, currency = "en", web, theme = "light" }: { locale: string; currency?: string; web: boolean; theme?: string }) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies(Object.entries({ salapi_view: web ? "web" : "phone", salapi_welcome: "1", salapi_e2e_phase: "default", salapi_e2e_balance: "1000000000",
    salapi_e2e_usdc: "2500000000", salapi_locale: locale, salapi_currency: currency }).map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  await page.route("**/api/market-prices*", route => route.fulfill({ json: prices() }));
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const manifest = process.env.E2E_SERVER_ACTION_MANIFEST
      ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
    const name = (JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>)[request.headers()["next-action"]]?.exportedName ?? "";
    if (!Object.hasOwn(ANSWERS, name)) return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(ANSWERS[name])}\n` });
  });
}

// The screens' own class names, found in the page's style sheets: one prefix for each file, "File-module__hash__" on a dev server
// and "hash_" in a build, so a file is known by the names it holds.
const CSS = ["screens/PrototypeDonationScreen", "cause/CauseSource", "cause/DonateTipSheet", "wallet/TypeInRow", "ui/MoneyFlow", "wallet/WalletKit"];
const CLASSES = Object.fromEntries(CSS.map(path => [path.split("/").at(-1)!, [...new Set([...readFileSync(`components/${path}.module.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([A-Za-z][\w-]*)/g)].map(([, name]) => name))]]));
const v5 = () => screenModules(["components/cause-v5/DonateScreen", "lib/cause-v5-give-preview"], {
  ...Object.fromEntries(CSS.map(path => [`components/${path}.module.css`, `window.css(${JSON.stringify(path.split("/").at(-1))})`])),
  "@remixicon/react": "new Proxy({}, { get: () => ({ size = 24, className }) => require('react').createElement('svg', { width: size, height: size, className }) })",
  "next/navigation": "{ useRouter: () => ({ replace(){}, push(){}, prefetch(){}, refresh(){} }), usePathname: () => '/donate/v5-1', useSearchParams: () => new URLSearchParams() }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.look.locale, currency: window.look.currency, t: key => key }) }",
  "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: window.look.prices, loading: false, refresh(){} }) }",
  "components/RouteMotion": "{ replaceInPlace(){} }", "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => require('react').createElement('span', { className: window.css('MoneyFlow').default.money, role: 'img', 'aria-label': value }, value), MONEY_SLOT: '~', MoneyLine: ({ value }) => value }",
  "components/UsernameOnboarding": "{ __esModule: true, default: () => null }", "components/cause/CauseDonorComments": "{ CauseDonorCommentButton: () => null }",
  "components/cause/CauseScreens": "{ loadCauseScreen(){} }",
  "lib/cause-gift-poster": "{}", "lib/ui/private-read": "{ keepActivityAfterWrite: async () => {} }", "lib/ui/useOwnAccountPhoto": "{ useOwnAccountPhoto: () => null }",
  "lib/ui/usePublicCauseOrganizer": "{ usePublicCauseOrganizer: () => null }", "app/actions": "{ myHandle: async () => 'rina_p' }",
  "lib/ui/session-owner": "{ sessionCookieOwner: () => null }", "lib/supabase/client": "{}", "lib/supabase/env": "{ supabaseConfigured: () => false }", "@supabase/ssr": "{}",
  "@stellar/stellar-sdk": "{ StrKey: {} }",
});

/** Draws a Cause v5's Donate where the harness cause's stands: the page's own document and styles, without its scripts. */
async function drawV5(target: Frame, look: { locale: string; currency: string }) {
  const html = await target.evaluate(() => {
    const copy = document.documentElement.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("script, link[as=script], [data-pay], dialog, iframe").forEach(node => node.remove());
    copy.querySelector("#app-content .sl-route")!.innerHTML = "";
    return copy.outerHTML;
  });
  const script = `window.look = ${JSON.stringify({ ...look, prices: prices() })};
    const all = new Set(), names = {};
    const read = rules => { for (const rule of rules) { if (rule.cssRules) read(rule.cssRules); for (const [, name] of (rule.selectorText ?? '').matchAll(/\\.([\\w-]+)/g)) all.add(name); } };
    for (const sheet of document.styleSheets) read(sheet.cssRules);
    for (const [file, keys] of Object.entries(${JSON.stringify(CLASSES)})) {
      const prefixes = [...new Set([...all].flatMap(name => keys.filter(key => name.endsWith('_' + key)).map(key => name.slice(0, -key.length))))], has = prefix => keys.filter(key => all.has(prefix + key));
      const best = prefixes.sort((a, b) => has(b).length - has(a).length)[0];
      if (!best && file === 'PrototypeDonationScreen') throw new Error('no style sheet of ' + file);
      if (!best) continue; // The popup's frame leaves the tip's own sheet to the page over it.
      names[file] = Object.fromEntries(has(best).map(key => [key, best + key]));
    }
    window.css = file => ({ __esModule: true, default: new Proxy({}, { get: (_, key) => names[file]?.[key] ?? key }) });
    ${v5()}
    const { createElement } = require('react'), sample = require('@/lib/cause-v5-give-preview'), view = sample.giveView('');
    require('react-dom/client').createRoot(document.querySelector('#app-content .sl-route')).render(createElement(require('@/components/cause-v5/DonateScreen').default, { actions: sample.giveActions(''),
      sample: { ...sample.giveSample(''), handle: 'rina_p' }, cause: { routeId: view.routeId, title: view.title, photoUrl: null, creator: view.creator, organizer: ${JSON.stringify(LONG_NAME)}, organizerFeeBps: 500, taking: 'open' } }));`;
  const body = `<!doctype html>${html.replace("</body>", () => `<script>addEventListener("load", () => { ${script.replaceAll("</script", "<\\/script")} })</script></body>`)}`;
  await target.page().unroute("**/donate-v5-drawn");
  await target.page().route("**/donate-v5-drawn", route => route.fulfill({ contentType: "text/html; charset=utf-8", body }));
  await target.goto("/donate-v5-drawn");
}

/** "ok" where Donate does not scroll, ends above its panel, and the tip's line is one whole line with both its figures. */
const fit = (target: Frame) => target.evaluate(() => {
  const main = document.querySelector("#app-content")!, screen = main.querySelector("[data-one-page]")!, line = screen.querySelector("[data-testid=donate-tip-split]");
  const box = (element: Element) => element.getBoundingClientRect();
  const parts = [...screen.querySelectorAll(":scope > *, :scope > * > *")].filter(part => box(part).height > 0
    && !part.closest("header, [data-testid=web-donate-cause], [data-pay]") && !part.querySelector("[data-pay]"));
  const scroll = main.scrollHeight - main.clientHeight, room = Math.round(box(document.querySelector("[data-pay]")!).top - Math.max(...parts.map(part => box(part).bottom)));
  const whole = !!line && [...line.children].every(part => box(part).height < 22 && box(part).left >= box(line).left - 1 && box(part).right <= box(line).right + 1);
  return scroll <= 0 && room >= 0 && whole ? "ok" : JSON.stringify({ scroll, room, line: line?.textContent ?? null, whole });
});

/** Donate with a $2 tip added: a Cause v5's, or the harness cause's with the same long name written over its organizer's. */
async function donateWithTip(page: Page, cause: "v2" | "v5", locale: Locale, currency: Currency, frame: boolean) {
  let target = page.mainFrame();
  if (frame) {
    await page.goto("/causes", { waitUntil: "domcontentloaded" });
    await page.evaluate(width => {
      const element = Object.assign(document.createElement("iframe"), { name: "fit", className: "sl-quick-frame", src: "/donate/v3-90001" });
      element.dataset.webPopup = "donate";
      element.style.cssText = `position:fixed;z-index:2147483647;top:0;left:0;width:${width}px;height:617px;border:0`;
      document.body.append(element);
    }, FRAME_WIDTH);
    await expect.poll(() => !!page.frame("fit")).toBe(true);
    target = page.frame("fit")!;
  } else await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(target.getByTestId("cause-v2-tip-pill")).toBeEnabled({ timeout: 60_000 });
  if (cause === "v5") await drawV5(target, { locale, currency });
  const pill = target.getByTestId(`cause-${cause}-tip-pill`), line = target.getByTestId("donate-tip-split"), platform = target.getByTestId(`cause-${cause}-donate-fees`).locator(":scope > div").nth(1);
  await expect(pill).toBeEnabled({ timeout: 30_000 });
  await target.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(line, "no tip, no line").toHaveCount(0);
  const t = causeCopy(locale), typed = TYPED[currency];
  await expect(platform).not.toContainText(t("Platform fee on your donation"));
  if (frame) await page.evaluate(() => document.querySelector<HTMLIFrameElement>("iframe[name=fit]")!.contentWindow!.postMessage({ type: "salapi:donate-tip-result", usd: "2.00", typed: "" }, location.origin));
  else {
    await pill.click();
    await page.getByTestId("cause-v2-tip-amount").fill(typed.tip);
    await page.getByTestId("cause-v2-tip-add").click();
    await expect(page.getByTestId("cause-v2-tip-sheet")).toHaveCount(0);
  }
  await target.getByTestId(`cause-${cause}-donation-amount`).fill(typed.gift);
  await expect(line).toHaveText(t("{amount} to @{name}, {fee} to Salapi (2%)", { amount: "$1.96", name: cause === "v5" ? LONG_NAME : "harness_org", fee: "$0.04" }));
  // The fee row is the $20 donation's alone, and says so.
  await expect(platform).toContainText(t("Platform fee on your donation"));
  await expect(platform.getByRole("img", { name: "$0.40", exact: true })).toBeVisible();
  await expect(target.getByTestId(`cause-${cause}-you-pay`).getByRole("img", { name: "$22.00", exact: true })).toBeVisible();
  if (cause === "v2") await target.evaluate(name => document.querySelectorAll("[data-testid=cause-v2-donate-fees] [class*=rowName] strong, [data-testid=donate-tip-split] > :nth-child(2)")
    .forEach(node => { node.textContent = `@${name}`; }), LONG_NAME);
  return target;
}

// A build has a service worker, and what it fetches passes by the pages drawn here.
test.use({ serviceWorkers: "block" });

for (const web of [false, true]) test.describe(web ? "in the web version's popup" : "on a phone", () => {
  if (web) test.use({ isMobile: false, hasTouch: false });
  for (const cause of ["v2", "v5"] as const) for (const locale of LOCALES)
    test(`Donate says where a $2 tip goes and is still one page (Cause ${cause}, ${locale})`, async ({ page, baseURL }) => {
      test.setTimeout(150_000);
      for (const currency of ["en", locale === "en" ? "id" : locale] as Currency[]) {
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await page.setViewportSize(web ? { width: 1440, height: 900 } : { width: 390, height: 844 });
        await harness(page, baseURL!, { locale, currency, web });
        const target = await donateWithTip(page, cause, locale, currency, web), amount = target.getByTestId(`cause-${cause}-donation-amount`);
        for (const state of ["gift", "over", "under"] as const) {
          await amount.fill(TYPED[currency][state]);
          for (const [width, height, frame] of web ? WINDOWS : PHONES.map(size => [...size, 0] as const)) {
            await page.setViewportSize({ width, height });
            if (web) await page.locator("iframe[name=fit]").evaluate((element, px) => { (element as HTMLElement).style.height = `${px}px`; }, frame);
            await expect.poll(() => fit(target), { message: `${state} in ${currency} at ${width}x${height}`, timeout: 10_000 }).toBe("ok");
          }
        }
        if (cause === "v2") continue;
        // Thank you: the tip went along whole, and the organizer gets 98% of it later. In the popup the frame grows by the
        // organizer's card then; under 680 px only the first of the two lines is there.
        await amount.fill(TYPED[currency].gift);
        await readyDonate(web ? page.frameLocator("iframe[name=fit]") : page).click();
        await expect(target.getByTestId("cause-v5-tip-status")).toContainText(causeV5GiveCopy(locale)("@{name} gets {amount} after posting photos, Salapi {fee} (2%).", { name: LONG_NAME, amount: "$1.96", fee: "$0.04" }));
        for (const [width, height, frame] of web ? [[1440, 900, 680], ...WINDOWS] : PHONES.map(size => [...size, 0] as const)) {
          await page.setViewportSize({ width, height });
          if (web) await page.locator("iframe[name=fit]").evaluate((element, px) => { (element as HTMLElement).style.height = `${px}px`; }, frame);
          if (frame === 680) await expect(target.getByTestId("cause-v5-tip-status").locator("small")).toBeVisible();
          await expect.poll(() => target.evaluate(() => { const main = document.querySelector("#app-content")!;
            return document.querySelector("[data-testid=cause-v5-tip-status]") ? main.scrollHeight - main.clientHeight : "no Thank you"; }),
            { message: `Thank you in ${currency} at ${width}x${height} (${frame})`, timeout: 10_000 }).toBeLessThanOrEqual(0);
        }
      }
    });
});

test.describe("on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });

  for (const locale of LOCALES) test(`the page of its own, beside the cause, is one page with a tip too (${locale})`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    for (const currency of ["en", locale === "en" ? "id" : locale] as Currency[]) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.setViewportSize({ width: 1440, height: 900 });
      await harness(page, baseURL!, { locale, currency, web: true });
      const target = await donateWithTip(page, "v2", locale, currency, false);
      for (const state of ["gift", "over", "under"] as const) {
        await target.getByTestId("cause-v2-donation-amount").fill(TYPED[currency][state]);
        for (const [width, height] of [[1440, 900], [1280, 720], [1024, 768], [1280, 600], [1280, 560]]) {
          await page.setViewportSize({ width, height });
          await expect.poll(() => fit(target), { message: `${state} in ${currency} at ${width}x${height}`, timeout: 10_000 }).toBe("ok");
        }
      }
    }
  });

  test("the popup's frame is as tall as the sizes held above", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await harness(page, baseURL!, { locale: "en", web: true });
    for (const [width, height, frame] of WINDOWS) {
      await page.setViewportSize({ width, height });
      await openPopup(page);
      const slot = page.getByTestId("web-quick-guest");
      await expect(slot).toBeVisible();
      const size = await slot.evaluate(box => ({ width: (box as HTMLElement).offsetWidth, height: (box as HTMLElement).offsetHeight - 1 }));
      expect(size.width, `${width}x${height}`).toBe(FRAME_WIDTH);
      expect(size.height, `${width}x${height}`).toBeGreaterThanOrEqual(frame);
    }
  });

  test("the tip's dialog over the popup says what each gets", async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await harness(page, baseURL!, { locale: "en", web: true });
    await signedIn(page, baseURL!);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPopup(page);
    const frame = page.frameLocator("iframe[data-web-popup=donate]");
    await expect(frame.getByTestId("cause-v2-tip-pill")).toBeEnabled({ timeout: 30_000 });
    await frame.getByTestId("cause-v2-tip-pill").click();
    await saysWhatEachGets(page.getByTestId("web-quick-tip"), "harness_org");
    await expect(frame.getByTestId("donate-tip-split")).toHaveText("$1.96 to @harness_org, $0.04 to Salapi (2%)");
  });
});

/** Opens the harness cause's Quick donate from /causes. Its click handler loads after the page: a click before it opens
 *  the cause's page, so go back and click again (web-quick-donate-fit.spec.ts). */
async function openPopup(page: Page) {
  await page.goto("/causes");
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    await page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first().evaluate(anchor => (anchor as HTMLAnchorElement).click(), undefined, { timeout: 30_000 });
    await expect(page.getByTestId("web-quick-donate")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}
/** The auth cookie is found under a made-up server name, so the popup draws its real frame (web-quick-donate-fit.spec.ts).
 *  The development server's own socket also asks for an empty address: it keeps its answer, or the page never starts. */
async function signedIn(page: Page, baseURL: string) {
  await page.context().addCookies([{ name: "sb-e2e-auth-token", value: "base64-x", url: baseURL }]);
  await page.addInitScript(() => {
    if (window === window.top) window.URL = new Proxy(URL, { construct: (url, args) => new url(...(args[0] === "" && !/getSocket/.test(new Error().stack ?? "") ? ["https://e2e.supabase.co"] : args) as [string]) });
  });
}

/** The tip's popup: shares and $0.00 before an amount, then both parts of it, and nothing moves at the first digit. Leaves $2 added. */
async function saysWhatEachGets(sheet: Locator, name: string) {
  const rows = sheet.getByTestId("tip-sheet-split").locator("p"), amount = sheet.getByTestId("cause-v2-tip-amount"), add = sheet.getByTestId("cause-v2-tip-add");
  const gets = async (organizer: string, salapi: string) => {
    for (const [row, words, figure, share] of [[rows.nth(0), `@${name} gets`, organizer, "98%"], [rows.nth(1), "Salapi fee", salapi, "2%"]] as const) {
      await expect(row).toContainText(words);
      await expect(row.getByRole("img", { name: figure, exact: true })).toBeVisible();
      await expect(row).toContainText(share);
    }
  };
  // The name, its figure and its share stand on one line of text.
  for (const row of [rows.nth(0), rows.nth(1)]) expect(await row.evaluate(line => {
    const middle = (part: Element) => { const box = part.getBoundingClientRect(); return (box.top + box.bottom) / 2; };
    const [words, , share] = line.children; return Math.abs(middle(words) - middle(share));
  })).toBeLessThanOrEqual(2);
  const places = async () => Promise.all([rows.nth(0), rows.nth(1), add].map(async part => Math.round((await part.boundingBox())!.y)));
  await gets("$0.00", "$0.00");
  const before = await places();
  await amount.fill("2");
  await gets("$1.96", "$0.04");
  expect(await places(), "the first digit moves nothing").toEqual(before);
  await sheet.getByRole("button", { name: "$1", exact: true }).click();
  await gets("$0.98", "$0.02");
  await sheet.getByRole("button", { name: "$10", exact: true }).click();
  await gets("$9.80", "$0.20");
  await sheet.getByRole("button", { name: "Where does a tip go?" }).click();
  await expect(sheet).toContainText("Salapi's 2% pays for the team and the servers.");
  await sheet.getByRole("button", { name: "$2", exact: true }).click();
  await add.click();
  await expect(sheet).toHaveCount(0);
}

test("the tip's sheet on a phone says what each gets, in dollars and typed in rupiah", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await harness(page, baseURL!, { locale: "en", web: false });
  const pill = page.getByTestId("cause-v2-tip-pill"), sheet = page.getByTestId("cause-v2-tip-sheet");
  await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded" });
  await expect(pill).toBeEnabled({ timeout: 60_000 });
  await pill.click();
  await saysWhatEachGets(sheet, "harness_org");
  await expect(pill).toHaveText("Extra tip $2");

  await page.context().addCookies([{ name: "salapi_currency", value: "id", url: baseURL! }]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(pill).toBeEnabled({ timeout: 60_000 });
  await pill.click();
  await sheet.getByTestId("cause-v2-tip-amount").fill("32000");
  await expect(sheet.getByTestId("tip-sheet-split").getByRole("img", { name: "$1.96", exact: true })).toBeVisible();
  await expect(sheet.getByTestId("tip-sheet-split").getByRole("img", { name: "$0.04", exact: true })).toBeVisible();
});
