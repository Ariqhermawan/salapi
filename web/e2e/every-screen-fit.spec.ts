import { readdirSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { LOCALE_COOKIE, LOCALES, type Locale } from "../lib/i18n/config";

// 26 Dec 2026: more than 20 fixes in three days were a text or a screen that did not fit, each found by a person. So every
// page in app/ is opened here on the shortest phone in every language, and on a small computer in the longest one: nothing
// is wider than the screen, no line is cut off, and a screen marked one page does not scroll. The list is app/ itself: a
// new screen is measured without a word here.

/** What stands in an address for `[name]`; a page that needs another one is named by its whole route in ADDRESS. */
const NAMED: Record<string, string> = {
  id: "v3-90001", hash: "a".repeat(64), category: "education", topic: "grow", slug: "dompet-dhuafa", username: "mariasantos",
  code: "abc", method: "card", step: "review",
};
const ADDRESS: Record<string, string> = {
  "/activity/[id]": `/activity/${NAMED.hash}`, "/arisan/[id]": "/arisan/71", "/arisan/funding/[id]": "/arisan/funding/1", "/campaign/[id]": "/campaign/1",
  "/ngo/[id]": "/ngo/GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOZPI",
  "/cause-v1/[id]": "/cause-v1/1", "/cause-v1/[id]/review": "/cause-v1/1/review", "/cause-v2/[id]": "/cause-v2/1",
  "/send/success/[id]": `/send/success/${NAMED.hash}`, "/topup/success/[id]": `/topup/success/${NAMED.hash}`,
  "/withdraw/success/[id]": `/withdraw/success/${NAMED.hash}`,
};
/** Pages the CI server cannot draw (no Supabase: nobody is signed in), and why. One that answers after all must leave. */
const UNSEEN: Record<string, string> = {
  "/manage/[id]": "its organizer only", "/onboarding/username": "signed in only", "/username": "signed in only",
  "/passkey-wallet": "wallet.salapi.app only", "/passkey-wallet/sign": "wallet.salapi.app only", "/sprint-2/settlement": "its own settings; drawn at /qa-settlement",
  "/you/verify/preview": "the local preview only",
};

/** A cause's title is written by its organizer, at any length, so a row may cut it. */
const WRITTEN = ["Reading corner for the barangay library"];
const PHONE = { width: 360, height: 640 }, COMPUTER = { width: 1280, height: 720 };
const CASES: [Locale, typeof PHONE][] = [...LOCALES.map((locale): [Locale, typeof PHONE] => [locale, PHONE]), ["tl", COMPUTER]];

const ROUTES = readdirSync("app", { recursive: true, encoding: "utf8" }).map(file => file.split(/[\\/]/))
  .filter(parts => parts.at(-1) === "page.tsx")
  .map(parts => `/${parts.slice(0, -1).filter(part => !/^\(.*\)$|^\[\[/.test(part)).join("/")}`).sort();

/** "ok", or what does not fit. Read in the page. */
function misfit({ path, written }: { path: string; written: string[] }): string {
  const main = document.querySelector<HTMLElement>("#app-content"), wide = [document.documentElement, main].filter(Boolean)
    .map(box => box!.scrollWidth - box!.clientWidth).filter(over => over > 0);
  const text = (element: HTMLElement) => element.innerText.replace(/\s+/g, " ").trim().slice(0, 60);
  const cut = [...document.body.querySelectorAll<HTMLElement>("*")].filter(element => {
    if (![...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())) return false;
    // A box of a pixel is a word for a screen reader; one that is not drawn (a closed <details>) has no words to cut.
    if (element.clientWidth < 2 || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
    const css = getComputedStyle(element);
    return (/hidden|clip/.test(css.overflowX) && element.scrollWidth > element.clientWidth + 1)
      || (/hidden|clip/.test(css.overflowY) && element.scrollHeight > element.clientHeight + 3);
  }).map(text).filter(words => words && !written.includes(words));
  // Create is one page for somebody signed in (e2e/one-page-screens.spec.ts); a guest's says more and scrolls.
  const scrolls = path !== "/create" && main?.querySelector(":scope > .sl-route > [data-one-page]") ? main.scrollHeight - main.clientHeight : 0;
  return [wide.length && `${wide} px wider than the screen`, cut.length && `cut off: ${cut.join(" | ")}`, scrolls > 0 && `one page, yet scrolls ${scrolls} px`]
    .filter(Boolean).join("; ") || "ok";
}

for (const route of ROUTES) test(`${route} fits a short phone in every language, and a small computer`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const address = ADDRESS[route] ?? route.replace(/\[(.+?)\]/g, (_, name: string) => NAMED[name] ?? expect(NAMED, `an address for [${name}] in ${route}`).toHaveProperty(name));
  for (const [locale, size] of CASES) {
    await page.setViewportSize(size);
    await page.context().addCookies(Object.entries({ [LOCALE_COOKIE]: locale, salapi_view: size === COMPUTER ? "web" : "app", salapi_welcome: "1" })
      .map(([name, value]) => ({ name, value, url: baseURL! })));
    const answer = await page.goto(address, { timeout: 45_000 });
    // Settled: its words have stood still for a moment (some screens keep asking the server, and figures may keep counting).
    await page.waitForFunction(() => {
      const seen = window as unknown as { words?: string; since: number }, words = document.body.innerText, now = performance.now();
      if (seen.words !== words) Object.assign(seen, { words, since: now });
      return now - seen.since > 600 || now > 8_000;
    });
    const path = new URL(page.url()).pathname;
    const seen = answer!.status() < 400 && (route === "/signin" || path !== "/signin");
    expect(seen, `${route} answers ${answer!.status()} at ${path}. A new screen must be drawn here, or be named in UNSEEN with its reason.`).toBe(!(route in UNSEEN));
    if (!seen) return;
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.evaluate(misfit, { path, written: WRITTEN }), { message: `${path} in ${locale}, ${size.width} px wide` }).toBe("ok");
    // A page that only leads to another one is that one, measured under its own name.
    if (path !== address && ROUTES.includes(path)) return;
  }
});

test("every page named here is still one of app's", () => {
  expect([...Object.keys(ADDRESS), ...Object.keys(UNSEEN)].filter(route => !ROUTES.includes(route))).toEqual([]);
});
