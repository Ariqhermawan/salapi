import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { awake, streamedIn } from "./helpers";

// 27 Dec 2026 (Ariq's recording, an Android phone of 360 px): Donate, the organizer's page and the cause's page after Done each
// opened as grey boxes that stood in other places than what took them over. A loading frame now is the page's own shape, with what
// the screen before it knew already in it. The page's own answer is held here, so the frame can be measured. Nothing is sent.
const CAUSE = "/cause/v3-90001", DONATE = "/donate/v3-90001";

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The harness cause exists only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** The harness cause's page, for a signed-in donor. What the server says of `path` itself waits for what this returns; its loading
 *  frame, which a development server sends in the same answer, does not. */
async function causePage(page: Page, baseURL: string, path: string, locale = "en", more: Record<string, unknown> = {}) {
  await page.context().addCookies([["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "1000000000"], ["salapi_e2e_usdc", "700000000"],
    ["salapi_e2e_username", "rina_p"], ["salapi_locale", locale], ["salapi_currency", locale]].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(held => {
    localStorage.setItem("salapi.whats-new.seen.v1", "999999");
    const ask = window.fetch, gate = new Promise<void>(resolve => { (window as unknown as { land: () => void }).land = resolve; });
    window.fetch = async (input, init) => {
      const headers = new Headers(init?.headers), answer = await ask(input, init);
      if (new URL(answer.url || location.href).pathname !== held || !headers.has("rsc") || headers.has("next-router-prefetch") || headers.has("next-router-segment-prefetch")) return answer;
      const rows = (await answer.text()).split(/(?<=\n)/), page = rows.findIndex(row => /"routeId":|NEXT_HTTP_ERROR_FALLBACK|"address":/.test(row)), parts = new TextEncoder();
      const slow = new Response(new ReadableStream({ async start(out) {
        out.enqueue(parts.encode(rows.slice(0, page).join("")));
        await gate;
        out.enqueue(parts.encode(rows.slice(page).join("")));
        out.close();
      } }), { status: answer.status, headers: answer.headers });
      return Object.defineProperty(slow, "url", { value: answer.url });
    };
  }, path);
  const answers: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
    causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p", organizerTipsAvailable: true, ...more };
  await page.route("**/*", route => {
    const request = route.request(), headers = request.headers();
    if (request.method() === "POST" && headers["next-action"]) {
      const name = actionNames().get(headers["next-action"]) ?? "unknown";
      return Object.hasOwn(answers, name) ? route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(answers[name])}\n` }) : route.fallback();
    }
    return route.fallback();
  });
  // So Donate is typed in rupiah or pesos where that is the reader's own.
  const updatedAt = Math.floor(Date.now() / 1000);
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187 }, updatedAt }, usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt } } } }));
  return () => page.evaluate(() => (window as unknown as { land: () => void }).land());
}

/** Where Donate's parts stand on the screen, to the pixel. */
const places = (page: Page) => page.evaluate(() => {
  // A production build's class names keep only the last part of a development one's: "x_slot", "Screen-module__x__slot".
  const named = (part: Element, name: string) => [...part.classList].some(each => each.endsWith(`_${name}`));
  const screen = document.querySelector("[data-donate]")!, parts: Record<string, Element | null> = { title: screen.querySelector("header h1") };
  [...screen.querySelectorAll("section, section button")].filter(part => !part.parentElement || !named(part.parentElement, "slot")).forEach((part, i) => { parts[`${i} ${part.tagName}`] = part; });
  [...screen.querySelectorAll("section *")].filter(part => named(part, "row")).forEach((part, i) => { parts[`row ${i}`] = part; });
  parts.anonymous = screen.querySelector("input[type=checkbox]");
  parts.pay = document.querySelector("[data-pay]");
  parts.button = document.querySelector("[data-pay] > button");
  // How the amount is drawn moves its line by a pixel on Linux only: compared as such, so every computer sees it.
  const amount = getComputedStyle([...screen.querySelectorAll("section *")].find(part => named(part, "amountInput"))!);
  return { drawn: `${amount.textRendering} ${amount.fontSize} ${amount.lineHeight}`, ...Object.fromEntries(Object.entries(parts).filter(([, part]) => part).map(([name, part]) => {
    const { top, left, width, height } = part!.getBoundingClientRect();
    return [name, [top, left, width, height].map(Math.round).join(" ")];
  })) };
});

for (const [locale, width, height] of [["en", 360, 728], ["id", 320, 568], ["tl", 390, 844], ["vi", 360, 728]] as const) {
  test(`Donate's loading frame is the form itself: nothing moves when it lands (${locale}, ${width} px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    const land = await causePage(page, baseURL!, DONATE, locale);
    await page.goto(CAUSE);
    await streamedIn(page);
    const donate = page.getByTestId("cause-v2-donate");
    await awake(donate);
    await donate.click();
    const frame = page.getByTestId("donate-loading");
    await expect(frame).toBeVisible();
    await expect(frame.locator("header p")).toHaveText("Harness cause for flow navigation");
    await expect(frame.getByText("@harness_org")).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().filter(each => each.effect?.getTiming().iterations !== Infinity).map(each => each.finished.catch(() => {}))));
    const before = await places(page);
    expect(Object.keys(before), "its rows are measured").toEqual(expect.arrayContaining(["title", "row 0", "row 1", "pay", "button"]));
    await land();
    await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
    await expect(page.getByTestId("cause-v2-balance")).toContainText("$");
    expect(await places(page)).toEqual(before);
  });
}

test("the organizer's page opens with their photo, rating and figures before Stellar has named the wallet", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 728 });
  await causePage(page, baseURL!, "/organizer/harness_org");
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await page.route("**/api/public/account-photo/**", route => route.fulfill({ contentType: "image/png", body: pixel }));
  let asked = 0, answer = () => {};
  const profile = new Promise<void>(resolve => { answer = resolve; });
  await page.route(/\/api\/public\/cause-organizers\/G/, async route => {
    const url = new URL(route.request().url()), wallet = url.pathname.split("/").at(-1)!;
    const summary = { handle: "harness_org", photoUrl: `/api/public/account-photo/${wallet}?v=${"a".repeat(16)}`, rating: { figure: "4.7", count: 3 }, profile: null };
    if (url.searchParams.get("scope") !== "profile") return route.fulfill({ json: summary });
    asked++;
    await profile;
    const now = Math.floor(Date.now() / 1000);
    const cause = { version: "v3", asset: "USDC", id: "90001", title: "Harness cause for flow navigation", category: "Education", location: "Another town", coverSrc: null, createdAt: String(now - 86400),
      state: "Funding", paused: false, total: "2500000000", netTotal: "2400000000", goal: "10000000000", goalUsdCents: null, fundingDeadline: String(now + 864000), donorCount: 4,
      ratings: { count: 0, sum: 0 }, proofDocumented: false, stageFunded: [] };
    return route.fulfill({ json: { ...summary, joined: "2026-10", following: 2, profile: { partial: false, now: String(now), causes: [cause], reviews: [], v2Reviews: [], activity: [] } } });
  });
  await page.goto(CAUSE);
  await streamedIn(page);
  const row = page.locator('a[href="/organizer/harness_org"]').first();
  await expect(row.getByText("4.7", { exact: true })).toBeVisible();
  const place = await row.locator("small > span").first().innerText();
  await awake(row);
  await row.click();
  // The frame, with the page's own answer still held: who they are, as the row had it.
  const frame = page.getByTestId("organizer-loading");
  await expect(frame).toBeVisible();
  await expect(frame.locator("[data-account-avatar] img")).toHaveAttribute("src", /account-photo/);
  await expect(frame.getByTestId("organizer-figures")).toContainText("4.7");
  await expect(frame.locator("[aria-label='Organizer profile']").getByText(place, { exact: true })).toBeVisible();
  await expect(frame.getByText(/^Joined/), "a month not read yet is never shown").toHaveCSS("color", "rgba(0, 0, 0, 0)");
  const card = () => frame.locator("section").first().evaluate(node => Math.round(node.getBoundingClientRect().height));
  const height = await card();
  // Their profile, read by the frame itself, once.
  answer();
  await expect(frame.getByTestId("organizer-figures")).toContainText("Total raised");
  await expect(frame.getByTestId("organizer-figures").locator("[class*='sl-skel']")).toHaveCount(0);
  await expect(frame.locator("[aria-label='Organizer profile']").getByText(place, { exact: true }), "the place they were opened from stays").toBeVisible();
  expect(await card(), "the card keeps its height").toBe(height);
  expect(asked, "one read, begun by the tap").toBe(1);
});

for (const [locale, width, height] of [["en", 360, 728], ["id", 320, 568], ["tl", 390, 844], ["vi", 360, 728]] as const) {
  test(`a cause's loading frame is its page: nothing moves when it lands (${locale}, ${width} px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    const land = await causePage(page, baseURL!, CAUSE, locale);
    await page.goto(CAUSE);
    await streamedIn(page);
    const donate = page.getByTestId("cause-v2-donate");
    await awake(donate);
    await donate.click();
    await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
    // As a card's link does. A development server fetches no page ahead, so its loading frame always shows.
    await page.evaluate(path => (window as unknown as { next: { router: { push: (path: string) => void } } }).next.router.push(path), CAUSE);
    const parts = (id: string) => page.evaluate(id => {
      const screen = document.querySelector(`[data-testid="${id}"]`)!, shown = new Map<string, Element | null>();
      for (const name of ["hero", "title", "organizer", "fee", "funding", "fundingAmounts", "progress", "reach", "story", "cardTitle"]) shown.set(name, [...screen.querySelectorAll("*")].find(part => [...part.classList].some(each => each.endsWith(`_${name}`))) ?? null);
      const bar = document.querySelector("[data-cause][class*='ctaBar']");
      [bar, ...bar?.children ?? []].forEach((part, i) => shown.set(`bar ${i}`, part));
      return Object.fromEntries([...shown].map(([name, part]) => {
        const box = part?.getBoundingClientRect();
        // The story is as long as it is: only where it begins is known.
        return [name, box && [box.top, box.left, box.width, ...name === "story" ? [] : [box.height]].map(Math.round).join(" ")];
      }));
    }, id);
    const frame = page.getByTestId("cause-detail-loading");
    await expect(frame).toBeVisible();
    await expect(frame.getByRole("heading", { level: 1 })).toHaveText("Harness cause for flow navigation");
    await expect(page.locator("[data-cause][class*='ctaBar']")).toHaveCount(1);
    await page.evaluate(() => Promise.all(document.getAnimations().filter(each => each.effect?.getTiming().iterations !== Infinity).map(each => each.finished.catch(() => {}))));
    const before = await parts("cause-detail-loading");
    expect(Object.values(before).filter(Boolean).length, "its parts are measured").toBeGreaterThan(9);
    await land();
    await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
    await expect(frame).toHaveCount(0);
    expect(await parts("cause-v2-detail")).toEqual(before);
  });
}

// Done showed the page's loading frame for 0.7 s, then the cause (his recording, 85.5 to 87 s).
for (const from of ["its page", "somewhere else"] as const) {
  test(`Done on Thank you opens the cause with the gift counted, for a Donate opened from ${from}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 360, height: 728 });
    const hash = "d".repeat(64), link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
    await causePage(page, baseURL!, "/nothing", "en", {
      causeV2IsOrganizer: { ok: true, owner: false },
      causeV2ReadPendingOperation: { ok: true, pending: { transactionHash: hash, link } },
      causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash, link, receipt: { campaignId: "90001", action: "donate", transactionHash: hash, amountUsd: "40.00",
        grossStroops: "400000000", vaultFeeStroops: "0", salapiFeeStroops: "8000000", organizerFeeStroops: "20000000", netStroops: "372000000" } } });
    const answer = await page.request.get(CAUSE, { headers: { rsc: "1" } }), body = await answer.text(), start = body.indexOf('"campaign":{') + '"campaign":'.length;
    // Only a production server fetches pages ahead (next/link and router.prefetch do nothing on a development one).
    const built = !answer.headers()["content-security-policy"].includes("unsafe-eval");
    let end = start, depth = 0;
    do { if (body[end] === "{") depth++; else if (body[end] === "}") depth--; end++; } while (depth);
    const campaign = JSON.parse(body.slice(start, end)) as Record<string, unknown>, contractId = /"contractId":"(C[A-Z0-9]{55})"/.exec(body)![1];
    let reads = 0;
    await page.route("**/api/public/cause-campaign-v3/90001", route => { reads++; return route.fulfill({ json: { ok: true, contractId, campaign: { ...campaign, total: "400000000", netTotal: "372000000", escrow: "372000000", donorCount: 1 } } }); });
    const fetched = page.waitForRequest(request => new URL(request.url()).pathname === CAUSE && !!request.headers().rsc && request.headers()["next-router-prefetch"] !== "1", { timeout: 15_000 }).then(async request => { await request.response(); return true; }).catch(() => false);
    if (from === "its page") {
      await page.goto(CAUSE);
      await streamedIn(page);
      await awake(page.getByTestId("cause-v2-donate"));
      await page.getByTestId("cause-v2-donate").click();
    } else {
      await page.goto("/qa-cause-v1-detail?surface=entry");
      await awake(page.getByTestId("flow-entry"));
      await page.evaluate(path => (window as unknown as { next: { router: { push: (path: string) => void } } }).next.router.push(path), DONATE);
    }
    const done = page.getByTestId("cause-v2-donation-done");
    await expect(done).toBeVisible();
    await expect.poll(() => reads, "the cause is read again while Thank you stands").toBeGreaterThan(0);
    if (built && from !== "its page") expect(await fetched, "and its page fetched").toBe(true);
    // Every frame drawn from the tap on: what it says of the goal, and whether it is a loading frame.
    await page.evaluate(() => {
      const seen = (window as unknown as { seen: string[] }).seen = [] as string[];
      const look = () => {
        const now = document.querySelector('[data-testid="cause-detail-loading"]') ? "loading" : document.querySelector('[data-testid="cause-v2-detail"] [role="img"][aria-label$="of goal"]')?.getAttribute("aria-label");
        if (now && seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      look();
    });
    await done.click();
    await expect(page.getByTestId("cause-v2-detail").getByRole("img", { name: "40% of goal", exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${CAUSE}$`));
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen, "never the amount from before the gift").toEqual(built || !seen.includes("loading") ? ["40% of goal"] : ["loading", "40% of goal"]);
  });
}
