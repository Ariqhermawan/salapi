import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { screenModules } from "./screen-modules";

// Real Activity component, refresh transport and ledger watcher. Auth, ledger
// signals and confirmed pages are isolated fixtures, not actual transactions.
const owner = "00000000-0000-4000-8000-000000000001";
const wallet = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const counterparty = "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL";
const coverPath = "/circles/generated/tino-relief.png";
const campaignTitle = "Tino survivors, Cebu - rebuild a fishing barangay";
const explorerReceipt = `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`;
/** Everything else Activity imports is the real module (screen-modules.ts). */
const modules = screenModules(["components/screens/ActivityScreen", "lib/wallet-activity"], {
  "lib/supabase/env": "{supabaseConfigured:()=>true}",
  "lib/supabase/client": `{hasAuthCookie:()=>Boolean(f.owner),createSupabaseBrowser:()=>({auth:{getUser:async()=>({data:{user:f.owner?{id:f.owner}:null}}),
    onAuthStateChange(cb){auths.add(cb);return {data:{subscription:{unsubscribe:()=>auths.delete(cb)}}}}}})}`,
  "app/referral-actions": "{}",
  "components/MarketPricesProvider": "{useMarketPrices:()=>({prices:priceSnapshot})}",
  "components/I18nProvider": "{useT:()=>({currency:'en',locale:f.locale})}",
  // The web version (only with its cookie on a computer) is never drawn here.
  "components/WebView": "{useWebView:()=>false,useWebLayoutShown:()=>false}",
  "components/web/WebActivity": "{WebActivityRail:()=>null,WebActivityHistory:()=>null,WebActivityRailWaiting:()=>null,WebActivityHistoryWaiting:()=>null}",
  "components/screens/ActivityReceiptSheet.module.css": "{__esModule:true,default:new Proxy({},{get:(_,key)=>'receiptSheet-'+key})}",
  "components/screens/ActivityDiary.module.css": "{__esModule:true,default:new Proxy({},{get:(_,key)=>'diary-'+key})}",
});
const readCss = (name: string) => readFileSync(join(process.cwd(), `components/screens/${name}.module.css`), "utf8");
const css = `${readCss("ActivityRevamp")}\n${readCss("ActivityReceiptSheet").replace(/\.([a-zA-Z][\w-]*)/g, ".receiptSheet-$1")}\n${
  readCss("ActivityDiary").replace(/:global\(([^()]*(?:\([^)]*\))?[^()]*)\)/g, "$1").replace(/(?<![\w-])\.(?!sl-|webp)([a-zA-Z][\w-]*)(?![^{]*\})/g, ".diary-$1")}`;
async function mount(page: Page, width = 390, stream = true, withQuote = false, over: { locale?: string; items?: unknown[]; identities?: unknown[] } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.clock.install();
  await page.route("https://activity-fixture.test/**", route => {
    const path = join(process.cwd(), "public", new URL(route.request().url()).pathname);
    return existsSync(path) ? route.fulfill({ path }) : route.abort();
  });
  await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><base href="https://activity-fixture.test/"><title>Activity live update QA</title><style>body{font:16px Arial;background:#f4f7fb;margin:0}*{box-sizing:border-box}button{font:inherit;cursor:pointer}#app-content{height:844px;overflow:auto;max-width:660px;margin:auto}${css}</style><main id="app-content"><div id="fixture-root"></div></main>`);
  await page.addScriptTag({ content: `${modules}
    const f=window.fixture={locale:'en',owner:'${owner}',streams:[],reads:[],hold:false,pending:[],items:[],online:true,visibility:'visible',clipboard:null};
    const quoteTime=Math.floor(Date.now()/1000);
    const priceSnapshot=${withQuote}
      ? {status:'fresh',source:'CoinGecko',fetchedAt:quoteTime,assets:{xlm:{prices:{usd:0.2},updatedAt:quoteTime},usdc:{prices:{usd:1},updatedAt:quoteTime}}}
      : {status:'unavailable',source:'CoinGecko'};
    const auths=new Set(),React=()=>require('react');
    f.item=(id,amount='10000000')=>({id:id+':payment',hash:'a'.repeat(64),createdAt:'2026-10-08T09:00:00Z',direction:'received',amountStroops:amount,counterparty:'${counterparty}',kind:'payment',asset:require('@/lib/wallet-activity').XLM_ACTIVITY_ASSET,fee:{status:'unavailable'}});
    f.items=Array.from({length:12},(_,i)=>f.item(String(200-i)));
    f.items[2].fee={status:'available',amountStroops:'321',payer:'${wallet}',paidByWallet:true,transactionHash:'a'.repeat(64),feeBump:false};
    const campaign={type:'campaign-donation',contractId:'C'+'A'.repeat(55),referenceId:'9',title:${JSON.stringify(campaignTitle)}};
    f.items[3]={...f.items[3],direction:'sent',kind:'soroban-transfer',counterparty:campaign.contractId,context:{...campaign,circleId:'tino-relief'}};
    f.items[4]={...f.items[4],direction:'sent',kind:'soroban-transfer',counterparty:campaign.contractId,context:{...campaign,referenceId:'10'}};
    f.identities=[{address:'${wallet}',handle:'wallet_handle',photoUrl:null},{address:'${counterparty}',handle:'counterparty_handle',photoUrl:null}];
    Object.assign(f,${JSON.stringify(over)});
    window.fetch=(url,options)=>{if(!String(url).startsWith('/api/account/activity')||(options.method&&options.method!=='GET'))throw Error('Unexpected write');f.reads.push({url,owner:f.owner});const value={ok:true,ownerId:f.owner,address:'${wallet}',items:[...f.items],identities:[...f.identities],nextCursor:null};return f.hold?new Promise(resolve=>f.pending.push(()=>resolve({ok:true,json:async()=>value}))):Promise.resolve({ok:true,json:async()=>value});};
    window.EventSource=${stream ? `class{constructor(url){this.url=url;this.closed=false;f.streams.push(this)}close(){this.closed=true}}` : "undefined"};
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>f.visibility});
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>f.online});
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{f.clipboard=value;}}});
    f.incoming=()=>{f.items=[f.item('300','70000000'),...f.items];for(const s of f.streams)if(!s.closed)s.onmessage?.()};
    f.auth=id=>{f.owner=id;for(const cb of auths)cb(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null)};
    require('react-dom/client').createRoot(document.getElementById('fixture-root')).render(React().createElement(require('@/components/screens/ActivityScreen').default));
  ` });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.clock.runFor(250);
  // No headline or refresh line over the list (DESIGN.md, "History and inbox rows"): the ready list is the signal.
  await expect(page.locator('[data-personal-history-state="ready"]')).toBeVisible();
  await expect(page.locator("[data-activity-auto-update]")).toHaveCount(0);
}
async function incoming(page: Page) {
  await page.evaluate(() => (window as unknown as { fixture: { incoming(): void } }).fixture.incoming());
  await page.clock.runFor(250);
}
for (const width of [375, 1280]) test(`compact Activity and open receipt survive a background transfer at ${width}px`, async ({ page }, testInfo) => {
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await mount(page, width, true, true);
  const first = page.locator("[data-activity-native-amount]").first(); await expect(first).toHaveText("+1 XLM");
  const firstReceipt = page.locator("[data-activity-receipt-trigger]").first();
  // A fresh quote shows the row in dollars, the exact XLM under it, and the hour under who sent it, left of the amount.
  const firstDollars = firstReceipt.locator('[data-activity-equivalent="fresh"]');
  await expect(firstDollars).toHaveText("≈ +$0.20");
  const amountBounds = await firstDollars.boundingBox();
  const dateBounds = await firstReceipt.locator("time").boundingBox();
  expect(amountBounds && dateBounds && dateBounds.x + dateBounds.width <= amountBounds.x + 1).toBe(true);
  const primary = await first.boundingBox();
  expect(primary && primary.width > 0 && primary.height > 0).toBe(true);
  await expect(page.locator('[data-activity-equivalent="fresh"]')).toHaveCount(12);

  const campaigns = page.locator('[data-activity-purpose="campaign-donation"]');
  const linked = campaigns.first();
  await expect(linked).toContainText(campaignTitle);
  // A gift's figure takes no sign: its cause's photo stands beside it.
  await expect(linked.locator("[data-activity-native-amount]")).toHaveText("1 XLM");
  await expect(linked.locator('[data-activity-equivalent="fresh"]')).toHaveText("≈ $0.20");
  const cover = linked.locator(`[data-cover] img[src="${coverPath}"]`);
  await expect(cover).toHaveCount(1);
  await expect(cover).toBeVisible();
  await expect(cover).toHaveAttribute("loading", "lazy");
  await expect.poll(() => cover.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(campaigns.nth(1)).toContainText(campaignTitle);
  await expect(campaigns.nth(1).locator(`img[src="${coverPath}"]`)).toHaveCount(0);

  const trigger = page.locator('[data-activity-receipt-trigger="198:payment"]');
  await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  await expect(trigger).toContainText("@counterparty_handle");
  await page.locator("#app-content").evaluate(e => { e.scrollTop = 120; });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Transaction details" });
  await expect(dialog).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-controls", "activity-receipt-198:payment");
  await expect(dialog).toHaveAttribute("id", "activity-receipt-198:payment");
  const bounds = (await dialog.boundingBox())!;
  const verticalAnchor = width < 641 ? bounds.y + bounds.height : bounds.y + bounds.height / 2;
  expect(verticalAnchor).toBeCloseTo(width < 641 ? 844 : 422, 0);
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  const close = dialog.getByRole("button", { name: "Close transaction details" });
  await expect(close).toBeFocused();
  await expect(dialog.getByText("Amount received", { exact: true })).toBeVisible();
  await expect(dialog).not.toContainText("Arisan / Paluwagan");
  await expect(dialog.locator("[data-activity-receipt-amount]")).toHaveText("+1 XLM");
  await expect(dialog.locator('[data-activity-receipt-estimate="fresh"]')).toHaveText("≈ 0.20 USDC · Market estimate");
  await expect(dialog).toContainText("@counterparty_handle");
  await expect(dialog).toContainText("@wallet_handle");
  await expect(dialog).toContainText("0.0000321 XLM");
  const stellarLink = dialog.getByRole("link", { name: "View transaction on Stellar ↗" });
  await expect(stellarLink).toBeVisible();
  await expect(stellarLink).toHaveAttribute("href", explorerReceipt);
  await page.screenshot({ path: testInfo.outputPath(`transfer-receipt-${width}.png`) });
  const details = dialog.locator("[data-activity-on-chain-details]");
  await expect(details).toBeVisible();
  await expect(details.locator("summary")).toContainText("On-chain details");
  await expect(dialog.locator("[data-activity-receipt-hash]")).toHaveText("aaaaaaaa…aaaaaaaa");
  const fullHash = details.getByText("a".repeat(64), { exact: true });
  await expect(fullHash).toBeHidden();
  await dialog.getByRole("button", { name: "Copy transaction hash" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Transaction hash copied");
  expect(await page.evaluate(() => (window as unknown as { fixture: { clipboard: string } }).fixture.clipboard)).toBe("a".repeat(64));
  await details.locator("summary").click();
  await expect(fullHash).toBeVisible();
  await expect(details.getByText("10000000", { exact: true })).toBeVisible();
  await expect(details.getByText(counterparty, { exact: true })).toBeVisible();
  await expect(stellarLink).toBeVisible();
  const scrollPosition = await page.locator("#app-content").evaluate(e => e.scrollTop);
  await incoming(page); await expect(first).toHaveText("+7 XLM");
  await expect(page.locator("[data-activity-native-amount]")).toHaveCount(13);
  await expect(dialog).toBeVisible();
  await expect(details).toHaveAttribute("open", "");
  await expect(dialog).toContainText("@counterparty_handle");
  expect(await page.locator("#app-content").evaluate(e => e.scrollTop)).toBeGreaterThanOrEqual(scrollPosition);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  const campaignTrigger = linked.getByRole("button");
  await campaignTrigger.click();
  await expect(dialog.locator("[data-activity-receipt-amount]")).toHaveText("−1 XLM");
  await expect(dialog.locator('[data-activity-receipt-estimate="fresh"]')).toHaveText("≈ 0.20 USDC · Market estimate");
  await expect(dialog.locator(`img[src="${coverPath}"]`)).toBeVisible();
  // The mapped Circles slug keeps the title and cover; the link opens the D4 campaign, where refunds stay claimable.
  await expect(dialog.getByRole("link", { name: "View cause", exact: true })).toHaveAttribute("href", "/campaigns?id=9");
  await page.screenshot({ path: testInfo.outputPath(`donation-receipt-${width}.png`) });
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(campaignTrigger).toBeFocused();
  expect(await page.locator("#app-content").evaluate(e => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await page.locator("#app-content").evaluate(e => { e.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath(`activity-live-${width}.png`) }); expect(errors).toEqual([]);
});
// The tidy list (owner pick A, 26 Dec 2026) on the narrowest phone: one row height, one right edge, nothing cut or over
// another part, in every language, with the longest title, name and figure a person can meet.
const usdc = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", decimals: 7, network: "testnet" };
const cause = "C" + "D".repeat(55);
const move = (n: number, createdAt: string, direction: "sent" | "received", dollars: number, extra: object = {}) => ({ id: `${25791987282128900 + n * 4}:sac-0`, hash: "a".repeat(64),
  createdAt, direction, amountStroops: String(Math.round(dollars * 1e7)), counterparty, kind: "soroban-transfer", asset: usdc, fee: { status: "unavailable" }, ...extra });
const onCause = (type: string, more: object = {}) => ({ counterparty: cause, context: { type, contractId: cause, referenceId: "4", title: `${campaignTitle} together!`, causeVersion: 3, coverSrc: coverPath, organizer: counterparty, ...more } });
const unvalued = { asset: { ...usdc, code: "XLM", issuer: null, contractId: null }, usdAtTime: null };
const longName = { address: "G" + "E".repeat(55), handle: "maria_clara_delacruz_of_batangas", photoUrl: null };
const everyKind = [
  move(9, "2026-10-08T09:10:10Z", "sent", 200, { tip: { anonymous: false, vaultUnits: "0", salapiUnits: "4000000" } }),
  move(8, "2026-10-08T09:10:00Z", "sent", 1034.56, onCause("campaign-donation")),
  move(7, "2026-10-08T09:00:00Z", "received", 1234.56), move(6, "2026-10-08T08:00:00Z", "sent", 1234.56),
  move(5, "2026-10-08T07:00:00Z", "sent", 2, { tip: { anonymous: false, vaultUnits: "0", salapiUnits: "400000" } }),
  move(4, "2026-10-08T06:00:00Z", "received", 100, { grant: true }), move(3, "2026-10-08T05:00:00Z", "received", 10, { topup: true }),
  move(2, "2026-10-08T04:00:00Z", "sent", 15, { cashout: true, context: { type: "wallet-withdrawal", referenceId: null, title: null } }),
  move(1, "2026-10-08T03:00:00Z", "received", 1234.56, onCause("campaign-payout")),
  move(0, "2026-10-08T02:00:00Z", "sent", 3, unvalued),
  ...["disaster-contribution", "arisan-funding", "arisan-refund", "savings-deposit"].map((type, n) => move(-1 - n, `2026-10-07T0${8 - n}:00:00Z`, type === "arisan-refund" ? "received" : "sent", 4, { ...unvalued, counterparty: cause, context: { type, contractId: cause, referenceId: "12", title: null } })),
  move(-5, "2026-10-07T03:00:00Z", "sent", 1234.56, { counterparty: longName.address, context: { type: "wallet-withdrawal", referenceId: null, title: null } }),
];
for (const locale of ["en", "tl", "id", "vi"]) test(`every kind of row keeps one shape at 360 px (${locale})`, async ({ page }) => {
  await mount(page, 360, true, false, { locale, items: everyKind, identities: [{ address: wallet, handle: "wallet_handle", photoUrl: null }, { address: counterparty, handle: "counterparty_handle", photoUrl: null }, longName] });
  await page.addStyleTag({ content: `@font-face{font-family:Outfit;src:url("/landing/assets/outfit-latin.woff2");font-weight:100 900}body{font-family:Outfit}` });
  await page.evaluate(() => document.fonts.load('16px Outfit'));
  const rows = page.locator("[data-activity-receipt-trigger]");
  await expect(rows).toHaveCount(14);
  // The gift holds the tip sent right after it, and both receipts stay reachable.
  await expect(rows.first()).toContainText("$1,234.56");
  await expect(rows.first().locator("[data-activity-tip]")).toContainText("$200.00");
  await expect(rows.first()).toHaveAttribute("href", /^\/activity\/a{64}\.\d+\.sac-0\?tip=a{64}\.\d+\.sac-0$/);
  const shape = await rows.evaluateAll(all => all.map(row => {
    const at = (name: string) => row.querySelector(`.diary-${name}`)!.getBoundingClientRect(), sub = row.querySelector(".diary-sub")!;
    return { height: row.getBoundingClientRect().height, right: Math.round(at("amount").right), apart: at("words").right <= at("amount").left, whole: sub.scrollWidth <= sub.clientWidth,
      cut: [...sub.firstElementChild!.children].filter(part => part.scrollWidth > part.clientWidth).map(part => `${part.textContent} (${getComputedStyle(part).textOverflow})`) };
  }));
  // Only a name too long for the line is shortened, and it says so with an ellipsis.
  for (const row of shape.slice(0, -1)) expect(row).toEqual({ height: 68, right: shape[0].right, apart: true, whole: true, cut: [] });
  expect(shape.at(-1)).toEqual({ height: 68, right: shape[0].right, apart: true, whole: true, cut: [expect.stringMatching(/@maria_clara_delacruz_of_batangas \(ellipsis\)$/)] });
  expect(await page.locator("#app-content").evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
  // Owner (26 Dec 2026): the app's drawings for money sent and received stay, with the other person on them.
  for (const art of ["sent", "received"]) {
    const row = page.locator(`[data-activity-receipt-trigger][data-art="${art}"]`).first();
    expect(await row.locator(".diary-art").evaluate(e => getComputedStyle(e).backgroundImage)).toContain(`/activity-art/${art}-light.webp`);
    await expect(row.locator("[data-account-avatar]")).toBeVisible();
  }
});
test("periodic fallback catches an incoming transfer without a functioning ledger stream", async ({ page }) => {
  await mount(page, 390, false); await incoming(page);
  await expect(page.locator("[data-activity-native-amount]").first()).toHaveText("+1 XLM");
  await page.clock.fastForward(15_000); await page.clock.runFor(250);
  await expect(page.locator("[data-activity-native-amount]").first()).toHaveText("+7 XLM");
});
test("hidden/public-proof pages stop reads, foreground resumes and logout rejects a late private response", async ({ page }) => {
  await mount(page);
  await page.getByRole("tab", { name: "Public proof", exact: true }).click();
  const reads = await page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length);
  await page.clock.fastForward(30_000);
  expect(await page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(reads);
  await page.getByRole("tab", { name: "My activity", exact: true }).click(); await page.clock.runFor(250);
  await page.evaluate(() => { const f=(window as unknown as {fixture:{visibility:string}}).fixture;f.visibility='hidden';document.dispatchEvent(new Event('visibilitychange')); });
  await incoming(page); await page.clock.fastForward(30_000);
  await expect(page.locator("[data-activity-native-amount]").first()).toHaveText("+1 XLM");
  await page.evaluate(() => { const f=(window as unknown as {fixture:{visibility:string}}).fixture;f.visibility='visible';document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(250); await expect(page.locator("[data-activity-native-amount]").first()).toHaveText("+7 XLM");
  await page.evaluate(() => { (window as unknown as {fixture:{hold:boolean}}).fixture.hold=true; });
  // There is no refresh button (DESIGN.md); a ledger signal starts the background read that is held here.
  await expect(page.getByRole("button", { name: "Refresh activity", exact: true })).toHaveCount(0);
  await incoming(page);
  await expect(page.locator("[data-activity-native-amount]").first()).toHaveText("+7 XLM");
  await page.evaluate(() => { const f=(window as unknown as {fixture:{auth(id:null):void;pending:(()=>void)[]}}).fixture;f.auth(null);for(const reply of f.pending)reply(); });
  await expect(page.getByRole("heading", { name: "Sign in to see your activity" })).toBeVisible();
  await expect(page.locator("[data-activity-native-amount]")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("From @counterparty_handle", { exact: true })).toHaveCount(0);
});
