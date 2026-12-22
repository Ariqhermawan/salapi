import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";

// Actual React components + private-read hook. Auth and HTTP are controlled
// fixtures, not proof of a real login, wallet balance or on-chain donation.
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const fixtureRequire = createRequire(join(process.cwd(), "package.json"));
const compile = (path: string) => ts.transpileModule(readFileSync(join(process.cwd(), path), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
const productionModule = (pkg: string, name: string) => readFileSync(join(dirname(fixtureRequire.resolve(`${pkg}/package.json`)), "cjs", name), "utf8");
const sources = {
  react: productionModule("react", "react.production.js"),
  "react/jsx-runtime": productionModule("react", "react-jsx-runtime.production.js"),
  "react-dom": productionModule("react-dom", "react-dom.production.js"),
  "react-dom/client": productionModule("react-dom", "react-dom-client.production.js"),
  scheduler: productionModule("scheduler", "scheduler.production.js"),
  "@/lib/format-stroops": compile("lib/format-stroops.ts"),
  "@/lib/format-stroops-display": compile("lib/format-stroops-display.ts"),
  "@/lib/market-prices": compile("lib/market-prices.ts"),
  "@/lib/campaign-support": compile("lib/campaign-support.ts"),
  "@/lib/ui/useOwnedAccountRead": compile("lib/ui/useOwnedAccountRead.ts"),
  // The real stale-while-revalidate cache: an account swap and a sign-out must clear it (asserted below).
  "@/lib/ui/private-cache": compile("lib/ui/private-cache.ts"),
  // AvailableWalletBalance's USDC mode (USDC Send) formats exact dollars and parses the USDC line; the XLM render here
  // never calls them, but the component imports them. Their own runtime imports use relative paths.
  "@/lib/usdc-money": compile("lib/usdc-money.ts"),
  "@/lib/usdc-spend-check": compile("lib/usdc-spend-check.ts"),
  "./usdc-money.ts": compile("lib/usdc-money.ts"),
  "./spend-check.ts": compile("lib/spend-check.ts"),
  "./format-stroops-display.ts": compile("lib/format-stroops-display.ts"),
  "./market-prices.ts": compile("lib/market-prices.ts"),
  "./market-price-history.ts": compile("lib/market-price-history.ts"),
  balance: compile("components/AvailableWalletBalance.tsx"),
  badge: compile("components/CampaignDonationBadge.tsx"),
};
const css = ["AvailableWalletBalance", "CampaignDonationBadge"].map(name => readFileSync(join(process.cwd(), `components/${name}.module.css`), "utf8")).join("\n");

async function mount(page: Page, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.setContent(`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px Arial;background:#f4f7fb;margin:0;padding:16px}main{max-width:430px;margin:auto}button{border:0;background:transparent}article{padding:12px;border:1px solid #ddd;border-radius:14px;background:white;margin:8px 0}${css}</style><main><h1>Before sending</h1><div id="fixture-root"></div></main>`);
  await page.addScriptTag({ content: `
    const f = window.fixture = {owner:'${owner}', reads:[], path:'/api/account/campaign-support?ids=1,2', amount:2000000000n};
    const auths = new Set();
    const cache = {};
    const modules = {${Object.entries(sources).map(([name, code]) => `${JSON.stringify(name)}:(module,exports,require)=>{${code}\n}`).join(",")}};
    const stubs = {
      '@/lib/supabase/env': {supabaseConfigured:()=>true},
      '@/lib/local-preview': {isLocalPreview:false},
      '@/components/I18nProvider': {useT:()=>({locale:'en'})},
      // A viewer still on XLM (the rollout off): the balance card reads as before (lib/server/xlmDisplay.ts).
      '@/components/XlmDisplayProvider': {useXlmDollarsOnly:()=>false},
      '@/lib/supabase/client': {createSupabaseBrowser:()=>({auth:{onAuthStateChange(cb){
        auths.add(cb);queueMicrotask(()=>cb('INITIAL_SESSION',f.owner?{user:{id:f.owner}}:null));
        return {data:{subscription:{unsubscribe(){auths.delete(cb)}}}};
      }}})},
      // The rolling figure (@number-flow/react) is checked in the app's own specs; here it is its element and text, with
      // the mark a balance being checked carries (components/ui/MoneyFlow.tsx).
      '@/components/ui/MoneyFlow':{__esModule:true,default:p=>require('react').createElement('number-flow-react',{'data-checking':p.checking?'':undefined},p.value)},
      './AvailableWalletBalance.module.css':{__esModule:true,default:new Proxy({},{get:(_,key)=>key})},
      './CampaignDonationBadge.module.css':{__esModule:true,default:new Proxy({},{get:(_,key)=>key})},
    };
    function require(id){if(id in stubs)return stubs[id];if(cache[id])return cache[id].exports;
      if(!modules[id])throw Error('Unexpected fixture dependency: '+id);
      const module=cache[id]={exports:{}};modules[id](module,module.exports,require);return module.exports;}
    window.fetch=(url,options)=>new Promise(resolve=>{const read={url,options,owner:f.owner};
      read.resolve=value=>{read.done=true;resolve({ok:true,json:async()=>value})};f.reads.push(read);});
    const React=require('react'), Balance=require('balance').default, Badge=require('badge').default;
    const valid=require('@/lib/campaign-support').validCampaignSupport;
    // f.action: a screen's money button over a headless balance, as Send and Tip have (off while it is being checked).
    function App(){const state=require('@/lib/ui/useOwnedAccountRead').useOwnedAccountRead(f.path,valid);
      const [checking,setChecking]=React.useState(false), [held,setHeld]=React.useState(null);
      return React.createElement(React.Fragment,null,React.createElement(Balance,{amountStroops:f.amount}),
        f.action?React.createElement(Balance,{headless:true,onChecking:setChecking,onBalance:setHeld}):null,
        f.action?React.createElement('button',{'data-testid':'money-action',disabled:checking||!held},'Review'):null,
        React.createElement('article',null,'Campaign one ',React.createElement(Badge,{support:state.value?.contributions['1']})),
        React.createElement('article',null,'Campaign two ',React.createElement(Badge,{support:state.value?.contributions['2']})),
        React.createElement('output',{'data-testid':'support-state'},state.status));}
    const root=require('react-dom/client').createRoot(document.getElementById('fixture-root'));
    f.render=()=>require('react-dom').flushSync(()=>root.render(React.createElement(App)));
    f.auth=id=>{f.owner=id;for(const cb of auths)cb(id?'SIGNED_IN':'SIGNED_OUT',id?{user:{id}}:null)};
    f.write=()=>require('@/lib/ui/private-cache').invalidateMoneyReads();
    f.render();
  ` });
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(2);
}
async function answer(page: Page, index: number, value: object) {
  await page.evaluate(({ index, value }) => (window as unknown as { fixture: { reads: { resolve(value: object): void }[] } }).fixture.reads[index].resolve(value), { index, value });
}
const spending = (ownerId = owner) => ({ ok: true, ownerId, balance: { nativeStroops: "1001234567", reserveStroops: "10000000", liabilitiesStroops: "0", availableStroops: "991234567", checkedAt: "2026-10-08T00:00:00.000Z" } });
const support = (ownerId = owner) => ({ ok: true, ownerId, contributions: { "1": { status: "donated", amount: "100000000" }, "2": { status: "none", amount: "0" } } });
async function answerInitial(page: Page) {
  const urls = await page.evaluate(() => (window as unknown as { fixture: { reads: { url: string }[] } }).fixture.reads.map(read => read.url));
  for (let index = 0; index < urls.length; index++) await answer(page, index, urls[index].includes("spending") ? spending() : support());
}

type Fixture = { reads: { url: string; done?: boolean; resolve(value: object): void }[]; action: boolean; render(): void; write(): void };
/** Answers every spending read still waiting, as the server would after the write. */
async function answerSpending(page: Page, value: object) {
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.reads.some(read => !read.done && read.url.includes("spending")))).toBe(true);
  await page.evaluate(value => { for (const read of (window as unknown as { fixture: Fixture }).fixture.reads) if (!read.done && read.url.includes("spending")) read.resolve(value); }, value);
}

for (const width of [375, 1280]) test(`available balance and confirmed donation marks remain compact at ${width}px`, async ({ page }, testInfo) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await mount(page, width); await answerInitial(page);
  const balance = page.getByTestId("available-wallet-balance");
  await expect(balance).toContainText("99.1234567 XLM");
  await expect(balance).toContainText("Leave room for network fees");
  await expect(balance.getByRole("alert")).toContainText("exceeds");
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(1);
  await expect(page.locator("article").first()).toContainText("Already donated");
  await expect(page.locator("article").nth(1)).not.toContainText("Already donated");
  const button = await balance.getByRole("button", { name: "Refresh balance" }).boundingBox();
  expect(button!.width).toBeGreaterThanOrEqual(43.99); expect(button!.height).toBeGreaterThanOrEqual(43.99);
  for (const locator of [balance, page.locator("article").first()]) {
    const box = await locator.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  }
  expect(errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath(`balance-and-donation-${width}.png`) });
});

test("account swap and logout discard both private balance and donation badges, even after late responses", async ({ page }) => {
  await mount(page); await answerInitial(page);
  await expect(page.getByTestId("campaign-donated-badge")).toBeVisible();
  await page.evaluate(other => (window as unknown as { fixture: { auth(id: string | null): void } }).fixture.auth(other), other);
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(0);
  await expect(page.getByTestId("available-wallet-balance")).not.toContainText("99.1234567");
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(4);
  await page.evaluate(() => (window as unknown as { fixture: { auth(id: string | null): void } }).fixture.auth(null));
  await answer(page, 2, spending(other)); await answer(page, 3, support(other));
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(0);
  await expect(page.getByTestId("available-wallet-balance")).toHaveCount(0);
  await expect(page.getByTestId("support-state")).toHaveText("guest");
  // The first owner signs in again: nothing kept from before the sign-out is drawn (lib/ui/private-cache.ts was
  // cleared), so both reads wait for their own fresh answers.
  await page.evaluate(id => (window as unknown as { fixture: { auth(id: string | null): void } }).fixture.auth(id), owner);
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(6);
  await expect(page.getByTestId("support-state")).toHaveText("loading");
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(0);
  await expect(page.getByTestId("available-wallet-balance")).not.toContainText("99.1234567");
});

test("a return visit for the same owner shows the kept balance and badge at once, then reads them again", async ({ page }) => {
  await mount(page); await answerInitial(page);
  await expect(page.getByTestId("campaign-donated-badge")).toBeVisible();
  // Unmount and mount again for the same owner (an in-app tap back): the kept answers draw before any response.
  await page.evaluate(() => { const f = (window as unknown as { fixture: { path: string | null; render(): void } }).fixture; const path = f.path; f.path = null; f.render(); f.path = path; f.render(); });
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId("support-state")).toHaveText("ready");
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(1);
});

test("cookie owner mismatch and a changed catalog query cannot carry a previous user's donation mark", async ({ page }) => {
  await mount(page);
  const urls = await page.evaluate(() => (window as unknown as { fixture: { reads: { url: string }[] } }).fixture.reads.map(read => read.url));
  for (let index = 0; index < urls.length; index++) await answer(page, index, urls[index].includes("spending") ? spending(other) : support(other));
  await expect(page.getByTestId("support-state")).toHaveText("unavailable");
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(0);
  await page.evaluate(() => { const f = (window as unknown as { fixture: { path: string; render(): void } }).fixture; f.path = null as unknown as string; f.render(); });
  await expect(page.getByTestId("support-state")).toHaveText("guest");
  await page.evaluate(() => { const f = (window as unknown as { fixture: { path: string; render(): void } }).fixture; f.path = "/api/account/campaign-support?ids=2"; f.render(); });
  await expect(page.getByTestId("support-state")).toHaveText("loading");
  await expect(page.getByTestId("campaign-donated-badge")).toHaveCount(0);
});

// Owner decision, 16 Dec 2026 ("Ya, bergulir juga"): after a write from this device the figure is never blanked, so it rolls
// to the new balance as a payment in does; meanwhile it is marked as being checked and no money action can use it.
test("after a money write the figure stays the same element, marked as checked, then takes the new value; money actions wait", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await mount(page); await answerInitial(page);
  const balance = page.getByTestId("available-wallet-balance"), flow = balance.locator("number-flow-react");
  await expect(flow).toHaveText("99.1234567");
  await page.evaluate(() => { const f = (window as unknown as { fixture: Fixture }).fixture; f.action = true; f.render(); });
  const action = page.getByTestId("money-action");
  await expect(action).toBeEnabled();
  // Every removal of the figure's element is recorded: a new element would land on its value without rolling.
  await page.evaluate(() => {
    const element = document.querySelector("[data-testid=available-wallet-balance] number-flow-react")!;
    const w = window as unknown as { flow: Element; flowGone: boolean };
    w.flow = element; w.flowGone = false;
    new MutationObserver(() => { if (!element.isConnected) w.flowGone = true; }).observe(document.body, { subtree: true, childList: true });
  });
  await page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.write());
  await expect(flow).toHaveAttribute("data-checking", "");
  await expect(flow).toHaveText("99.1234567");
  await expect(action).toBeDisabled();
  await answerSpending(page, { ...spending(), balance: { ...spending().balance, availableStroops: "881234567" } });
  await expect(flow).toHaveText("88.1234567");
  await expect(flow).not.toHaveAttribute("data-checking", /.*/);
  await expect(action).toBeEnabled();
  expect(await page.evaluate(() => {
    const w = window as unknown as { flow: Element; flowGone: boolean };
    return !w.flowGone && w.flow === document.querySelector("[data-testid=available-wallet-balance] number-flow-react");
  })).toBe(true);
  // A second write whose read fails: the old figure is not left as if it were right, and the action stays off.
  await page.evaluate(() => (window as unknown as { fixture: Fixture }).fixture.write());
  await expect(flow).toHaveAttribute("data-checking", "");
  await answerSpending(page, { ok: false });
  await expect(flow).toHaveCount(0);
  await expect(balance).toContainText("Balance unavailable");
  await expect(action).toBeDisabled();
  expect(errors).toEqual([]);
});
