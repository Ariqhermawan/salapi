import { test, expect, type Page } from "@playwright/test";
import { causeV5GiveCopy } from "../lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "../lib/i18n/cause-v5-refund";
import { screenModules } from "./screen-modules";

// Ariq, 24 Dec 2026: a Cause v5 takes one Salapi fee of 2%, and nothing of it goes to the Disaster Vault. The donors' own
// screens (Donate, Thank you, its poster, the refund) with the sample cause of the local preview: no server, account or wallet.
const HASH = "7b2e94c1d05f3a68e1c7b94d20f6a853b9e4d17c06a2f58be3d9147a5c0f8e61";
const LOCALES = ["en", "tl", "id", "vi"] as const;
const modules = screenModules(["components/cause-v5/DonateScreen", "components/cause-v5/RefundCard", "lib/cause-v5-give-preview"], {
  "next/navigation": "{ useRouter: () => ({ replace(){}, push(){}, prefetch(){}, refresh(){} }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams(location.search) }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: { status: 'unavailable', source: 'CoinGecko', reason: 'preview' }, loading: false, refresh(){} }) }",
  "components/RouteMotion": "{ replaceInPlace: path => history.replaceState(null, '', path) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => value, MONEY_SLOT: {}, MoneyLine: ({ value }) => value }",
  "components/UsernameOnboarding": "{ __esModule: true, default: () => null }",
  "components/cause/CauseDonorComments": "{ CauseDonorCommentButton: () => null }",
  "lib/cause-gift-poster": "{ drawGiftPoster: async input => { window.poster = JSON.stringify(input); return null; } }",
  "lib/ui/private-read": "{ keepActivityAfterWrite: async () => {} }",
  "lib/ui/useOwnAccountPhoto": "{ useOwnAccountPhoto: () => null }",
  "lib/ui/usePublicCauseOrganizer": "{ usePublicCauseOrganizer: () => null }",
  "app/actions": "{ myHandle: async () => null }",
  "lib/supabase/client": "{}", "lib/supabase/env": "{ supabaseConfigured: () => false }", "@supabase/ssr": "{}",
  "@stellar/stellar-sdk": "{ StrKey: {} }",
});

async function open(page: Page, locale: string, path: string, screen: "Donate" | "Refund", props = "") {
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto(`http://cause-v5.test${path}`);
  await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)};
    ${modules}
    const { createElement } = require('react'), sample = require('@/lib/cause-v5-give-preview'), view = sample.giveView('');
    require('react-dom/client').createRoot(document.getElementById('root')).render(${screen === "Donate"
      ? `createElement(require('@/components/cause-v5/DonateScreen').default, { actions: sample.giveActions(''), sample: sample.giveSample(''), ${props}
          cause: { routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page.organizer, organizerFeeBps: 500, taking: 'open' } })`
      : `createElement(require('@/components/cause-v5/RefundCard').default, { routeId: view.routeId, stopped: false, quiet: false, status: sample.refundStatus('closed'), actions: sample.refundActions('closed'), onToast(){} })`});` });
}
const text = (page: Page) => page.evaluate(() => document.body.innerText + [...document.querySelectorAll("[aria-label], [alt]")].map(node => `${node.getAttribute("aria-label") ?? ""} ${node.getAttribute("alt") ?? ""}`).join("\n")
  + [...document.images].map(image => image.getAttribute("src")).join("\n"));

for (const locale of LOCALES) test(`one Salapi fee of 2% from Donate to the refund, never the Vault (${locale})`, async ({ page }) => {
  page.on("pageerror", error => { throw error; });
  // $1.50: the two parts are $0.015 each, so together 3 cents. Rounding each to a cent first would say 4.
  for (const [amount, fee, receives] of [["25", "$0.50", "$23.25"], ["1.50", "$0.03", "$1.39"]]) {
    await open(page, locale, `/donate/v5-1?amount=${amount}`, "Donate", `initialAmount: '${amount}',`);
    const rows = page.getByTestId("cause-v5-donate-fees").locator(":scope > div");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("Salapi");
    await expect(rows.nth(1)).toContainText(fee);
    await expect(rows.nth(1)).toContainText(/2\s?%/);
    await expect(page.locator(".causeReceives")).toContainText(receives);
    expect(await text(page)).not.toMatch(/vault/i);
  }

  await open(page, locale, `/donate/v5-1/success?tx=${HASH}`, "Donate", `transactionHash: '${HASH}',`);
  await expect(page.locator('[data-state="confirmed"]')).toBeVisible();
  await expect(page.locator(".giftFoot > div")).toHaveCount(1);
  expect(await text(page)).not.toMatch(/vault/i);
  await page.locator(".sl-app-frame > .ctaBar button").first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { poster?: string }).poster ?? "")).toContain(causeV5GiveCopy(locale)("Gets 2% at withdrawal"));
  expect(await page.evaluate(() => (window as unknown as { poster: string }).poster)).not.toMatch(/Vault|disaster/);

  await open(page, locale, "/cause/v5-1", "Refund");
  const refund = causeV5RefundCopy(locale), card = page.getByTestId("cause-v5-refund");
  await expect(card).toContainText(refund("Your part of what was never withdrawn, after 2% to Salapi."));
  await expect(card).toContainText(refund("Take it by {date}. After that, it goes to Salapi.").split("{date}")[1]);
  await card.getByRole("button").click();
  const review = page.getByRole("dialog");
  // Their part is $12.3456789: 1% rounded down twice is $0.2469134, and 2% in one go would be $0.2469135.
  await expect(review.getByText("Salapi (2%)")).toHaveCount(1);
  await expect(review).toContainText("-$0.2469134");
  await expect(review).toContainText("$12.0987655");
  expect(await text(page)).not.toMatch(/vault/i);
});
