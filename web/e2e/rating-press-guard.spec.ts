import { expect, test } from "@playwright/test";
import { readyBar } from "./helpers";
import { screenModules } from "./screen-modules";

// A donor's rating sheet opens by itself, over the Donate bar, with five stars already chosen: a tap that was on its way to
// Donate landed on "Send rating" and put five stars on Stellar for good. The real cause page alone, its server actions
// answered here.
const ACTIONS = "window.actions";
const modules = screenModules(["components/screens/CauseV2DetailScreen"], {
  ...Object.fromEntries(["actions", "cause-donor-comment-actions", "cause-saved-actions", "cause-v1-actions", "cause-v2-actions", "cause-v2-review-actions", "google-signin-actions",
    "organizer-tip-actions", "username-onboarding-actions", "username/actions"].map(name => [`app/${name}`, ACTIONS])),
  "lib/supabase/client": "{ createClient: () => null }", "lib/supabase/env": "{ supabaseConfigured: () => false }", "@supabase/ssr": "{}", "@stellar/stellar-sdk": "{ StrKey: {} }",
  "@number-flow/react": "{ __esModule: true, default: () => null }", "next/dynamic": "{ __esModule: true, default: () => () => null }", "@radix-ui/react-popover": "{}",
  "components/I18nProvider": "{ useT: () => ({ locale: 'en', currency: 'USD', t: key => key }) }", "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: null }) }",
  "next/navigation": "{ useRouter: () => router, usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }",
});

test("a tap that lands as the rating sheet opens sends no stars, one on the sheet that was read does", async ({ page }) => {
  page.on("pageerror", error => { throw error; });
  await page.route("https://cause.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><main id='app-content' class='sl-main'><div id='root'></div></main><div id='phone-layer'></div></div>" }));
  await page.goto("https://cause.test/cause/v4-1");
  const wallet = "G".padEnd(56, "A");
  const campaign = { id: "1", title: "Clean water for Leyte", category: "Community", summary: "Clean water after the storm.",
    config: { creator: wallet, beneficiary: wallet, token: "", organizerFeeBps: 400, fundingDeadline: "4102444800", recurring: false }, metadataUri: "", metadataHash: "0".repeat(64), photoCount: 0, createdAt: "1796079291",
    state: "InReview", total: "1000000000", netTotal: "940000000", donorCount: 4, goal: "1000000000", escrow: "940000000",
    stages: [{ amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "940000000", grossFunded: "1000000000", vaultFee: "10000000", salapiFee: "10000000", organizerFee: "40000000", proofHash: "0".repeat(63) + "1",
      proofUri: "", reviewDeadline: "4102444800", ratingsCount: 0, ratingsSum: 0, approved: false, released: false, approvedAt: null }],
    currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, paused: false, unlisted: false, refundStarted: false, feeClaims: [null] };
  await page.addScriptTag({ content: `window.asked = []; const router = { push(){}, replace(){}, refresh(){}, prefetch(){} };
    const answers = { causeV2ReadRatingStatus: { ok: true, eligible: true }, causeV2ReadPendingOperation: { ok: true, pending: null }, causeV2IsOrganizer: { ok: true, owner: false }, causeV1SignedInState: { signedIn: true } };
    window.actions = new Proxy({}, { get: (_, name) => (...args) => { window.asked.push([name, ...args]); return answers[name] ? Promise.resolve(answers[name]) : new Promise(() => {}); } });
    ${modules}
    window.fetch = () => new Promise(() => {});
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/CauseV2DetailScreen').default,
      { routeId: 'v4-1', contractId: 'C', campaign: ${JSON.stringify(campaign)}, now: '1796900000', asset: 'USDC' }));` });
  const send = page.getByRole("button", { name: "Send rating" }), rated = () => page.evaluate(() => (window as unknown as { asked: unknown[][] }).asked.filter(([name]) => name === "causeV2PrepareRating"));
  // The sheet comes 0.6 s after the page knows this donor may rate. What is pressed the moment it is there counts for nothing.
  await send.waitFor({ state: "attached" });
  await send.evaluate((button: HTMLElement) => { button.click(); button.click(); });
  expect(await rated()).toEqual([]);
  await readyBar(page).getByRole("button", { name: "Send rating" }).click();
  expect(await rated()).toEqual([["causeV2PrepareRating", "v4-1", 5]]);
});
