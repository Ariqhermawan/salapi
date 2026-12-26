// The admin's money pages (lib/admin-money-view.ts) as a browser draws them, from the made-up ledger of
// scripts/admin-money-fixture.ts: no sideways scroll at any width, amounts inside their columns, readable text, one scale for the streams, and the keyboard.
import { expect, test, type Page } from "@playwright/test";
import { CAST, data, gas, ledger, LIMITS, MAIN, MOVES, open, real, row, SECOND, seven, SPONSOR } from "../scripts/admin-money-fixture.ts";

// The widest name and cause title people can type: 32 letters, and 90 without a space.
const LONG = { ...real(4), name: "w".repeat(32) }, TITLE = "Perpustakaan".padEnd(90, "supercalifragilistic"), crowd = [real(0), real(1), real(2), real(3), LONG, real(5), real(6), real(7), real(8)];
const acts = ["donate", "donate", "claim_username", "send", "vault_gift", "open_account", "tip", "trustline"];
const days = (n: number) => `2026-12-${String(8 + n % 17).padStart(2, "0")}T05:00:00Z`;
const rows = [
  row({ account: MAIN, kind: "other", units: 12_345_678_901n, at: days(0) }), gas(CAST.team.wallet, 9_000_001n, { at: days(9) }), gas(CAST.unknown.wallet, 3n, { at: days(16) }),
  ...crowd.flatMap((person, i) => acts.map((action, n) => gas(person.wallet, 9_876_543n / BigInt((i + 1) * (n * n + 1)), { action, at: days(i * 3 + n), contractId: "CCAUSE", campaignId: "7", amountUnits: 1_234_567_891n }))),
  ...crowd.slice(0, 4).flatMap((person, i) => (["tip", "gift_tip", "cause_withdrawal", "withdrawal_fee"] as const).map((kind, n) => row({ account: n % 2 ? SECOND : MAIN, kind, units: 1_236_559n * BigInt(n + 1) / BigInt(i + 1), payerWallet: person.wallet, toWallet: LONG.wallet, contractId: "CCAUSE", campaignId: "7", amountUnits: 123_655_916n, at: days(i + n * 4) }))),
  row({ payerWallet: CAST.team.wallet, units: 5_400_000n, at: days(3) }),
];
const from = (list = rows) => data(list, { causes: new Map([["CCAUSE:7", TITLE]]), moves: { ...MOVES, moves: [{ id: "1", actorId: CAST.team.user!.id, wallet: MAIN, destination: LONG.wallet, destinationName: LONG.name, memo: "", units: 123_456_789n, status: "done", failure: null, expiresAt: 0, hash: "a".repeat(64), createdAt: days(1), sentAt: days(1) }] } }, crowd);
const large = rows.map(item => ({ ...item, units: item.units * 100_003n, amountUnits: item.amountUnits && item.amountUnits * 100_003n }));
const lacking = () => ({ ...from(), ledger: ledger(rows, { caughtUp: false, accounts: ledger(rows).accounts.map(item => ({ ...item, gap: 1_234_567n })) }) });
const PAGES: Record<string, () => ReturnType<typeof open>> = {
  "Ringkasan": () => open("", from()), "Ringkasan, not complete": () => open("", lacking()), "Fee masuk, large amounts": () => open("section=fee-wallets", from(large)), "Gas fee, every kind of account": () => open("section=gas-fee", from([...large, ...seven()])), "Fee masuk": () => open("section=fee-wallets", from()), "Gas fee": () => open("section=gas-fee", from()), "Gas fee, one act": () => open("section=gas-fee&src=donate&by=minggu", from()),
  "Gas fee, one day": () => open("section=gas-fee&from=2026-12-12&to=2026-12-12", from()), "not complete": () => open("section=gas-fee", lacking()), "not real": () => open("section=gas-fee&who=timsatu", from()),
  "one person": () => open(`section=gas-fee&who=${LONG.name}`, from()), "cannot be read": () => open("section=fee-wallets", { ...from(), ledger: null }), "nothing yet": () => open("section=fee-wallets", data([])),
};

test.use({ isMobile: false, hasTouch: false });
async function show(page: Page, name: string) {
  await page.route("**/*", route => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setContent(PAGES[name]().document(), { waitUntil: "domcontentloaded" });
}

/** Every visible text under <main> below 4.5:1 against what is painted under it. A stream under a label counts at its strongest wash. */
const faint = (page: Page) => page.evaluate(() => {
  const light = (color: number[]) => { const [r, g, b] = color.map(value => (value /= 255) <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const parse = (color: string): [number[], number] => { const parts = color.match(/[\d.]+/g)!.map(Number); return [parts.slice(0, 3), parts[3] ?? 1]; }, mix = (over: number[], under: number[], alpha: number) => over.map((value, i) => value * alpha + under[i] * (1 - alpha));
  const found: string[] = [], walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = (walker.currentNode as Text).data.trim(), element = walker.currentNode.parentElement!;
    if (!text || element.closest("title,option,datalist,style") || !element.getClientRects().length) continue;
    const chain: Element[] = []; for (let at: Element | null = element; at; at = at.parentElement) chain.unshift(at);
    let under = [10, 18, 36], opacity = 1;
    for (const at of chain) { const style = getComputedStyle(at), [color, alpha] = parse(style.backgroundColor); if (alpha) under = mix(color, under, alpha); opacity *= Number(style.opacity); }
    if (element.closest(".nd.in") && !element.closest(".dim")) under = mix([229, 102, 127], under, .64);
    const [color, alpha] = parse(getComputedStyle(element).color), a = light(mix(color, under, alpha * opacity)), b = light(under), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (ratio < 4.5) found.push(`${ratio.toFixed(2)} ${element.className || element.tagName} "${text.slice(0, 30)}"`);
  }
  return found;
});

// 700 and 900: half a laptop's screen, without and with the menu beside it. 1024: the move form has its five fields.
for (const width of [360, 390, 700, 900, 1024, 1280]) test(`the admin money pages fit and read at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 });
  for (const name of Object.keys(PAGES)) await test.step(name, async () => {
    await show(page, name);
    // A wide list of moves scrolls inside its own box, the page never does, folded or with everything open.
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await over(), "sideways scroll").toBe(0);
    await page.evaluate(() => { for (const fold of document.querySelectorAll<HTMLDetailsElement>("main details")) fold.open = true; });
    expect(await over(), "sideways scroll, everything open").toBe(0);
    expect(await page.evaluate(() => [...document.querySelectorAll(".hist .amt,.recon .amt,.rank .amt")].filter(amount => { const own = amount.getBoundingClientRect(), cell = amount.closest("td")!.getBoundingClientRect(); return own.width && (own.left < cell.left - 1 || own.right > cell.right + 1); }).map(amount => amount.textContent)), "amounts outside their column").toEqual([]);
    expect(await faint(page)).toEqual([]);
    // Every name of the drawing is whole: inside its own box, its column, and off the next name.
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".flow .col")].flatMap(col => {
      const words = [...col.querySelectorAll<HTMLElement>(".nm,.amt,.el b,.el em")].filter(word => word.getClientRects().length), at = (item: HTMLElement) => item.getBoundingClientRect(), own = at(col);
      return words.filter((word, i) => { const box = at(word); return word.scrollWidth > word.clientWidth + 1 && getComputedStyle(word).display !== "inline" || getComputedStyle(word).textOverflow === "ellipsis" || box.left < own.left - 1 || box.right > own.right + 1
        || words.slice(i + 1).some(other => { const next = at(other); return Math.min(box.right, next.right) - Math.max(box.left, next.left) > 1 && Math.min(box.bottom, next.bottom) - Math.max(box.top, next.top) > 4; }); }).map(word => word.textContent);
    })), "names cut off or on top of each other").toEqual([]);
    // The stream and the wallet that catches it share one vertical scale.
    expect(await page.evaluate(() => [...document.querySelectorAll<SVGGraphicsElement>("svg.bowl .arc")].filter(arc => Math.abs(arc.getScreenCTM()!.d - 1) > .001).length), "bowl scale").toBe(0);
  });
});

// The hourly copy failed, or the day has only just begun: what the stored page cannot say yet keeps its room until the fresh page is in.
for (const width of [390, 1280, 1440]) test(`nothing in view moves when the days since come in, at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 }); await page.route("**/*", route => route.abort()); await page.emulateMedia({ reducedMotion: "reduce" });
  const all = [row({ account: SPONSOR, kind: "other", units: 100_000_000_000n, at: days(0) }), ...rows.filter(item => item.payerWallet !== CAST.unknown.wallet), gas(crowd[0].wallet, 3_456_789n, { at: "2026-12-25T02:00:00Z", amountUnits: 250_000_000n, contractId: "CCAUSE", campaignId: "7" })], known = all.filter(item => item.at < "2026-12-23");
  const left = all.reduce((sum, item) => item.account === SPONSOR ? sum + item.units : sum, 0n), limits = { ...LIMITS, account: { nativeStroops: left, availableStroops: left - 200n * 5_000_000n, sponsoring: 198, baseReserveStroops: 5_000_000n } };
  const feeBps = new Map([["CCAUSE", 200]]), stored = { ...from(known), feeBps, ledger: ledger(known, { stored: true, readAt: "2026-12-22T06:00:00Z" }), limits: { ...LIMITS, account: null } }, fresh = { ...from(all), feeBps, limits };
  const places = () => page.evaluate(() => [...document.querySelectorAll("main :is(h1,h2,.whens,.tile,.notice,.whole,.sifts,.bars)")].map(part => [part.id || part.querySelector(".tl")?.textContent || part.className, Math.round(part.getBoundingClientRect().top)] as const).filter(([, top]) => top < innerHeight));
  for (const query of ["", "periode=hari-ini", "section=gas-fee", "section=fee-wallets"]) await test.step(query || "Ringkasan", async () => {
    await page.setContent(open(query, stored).document(), { waitUntil: "domcontentloaded" }); await expect(page.locator(".legend")).toContainText("esudah 22 Des belum terbaca, bukan nol."); const before = await places();
    // What only takes up room is not on screen.
    for (const spare of await page.locator(".room>:last-child").all()) await expect(spare).toBeHidden();
    await page.setContent(open(query, fresh).document(), { waitUntil: "domcontentloaded" }); expect(await places()).toEqual(before); expect(before.length).toBeGreaterThan(5);
  });
});

// The owner's question: how much XLM is left to pay network fees with, and in which wallet.
for (const width of [390, 1280]) test(`Gas fee opens with what is left, bigger than every other figure, at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 700 });
  await show(page, "Gas fee");
  const [first, ...rest] = await page.locator(".tile").evaluateAll(tiles => tiles.map(tile => ({ text: tile.textContent, bottom: tile.getBoundingClientRect().bottom, size: parseFloat(getComputedStyle(tile.querySelector(".fig")!).fontSize) })));
  expect(first.text).toMatch(/^\s*Sisa XLM untuk gas fee.+XLM.+Wallet gas/s);
  expect(first.bottom).toBeLessThan(700);
  for (const other of rest) expect(first.size).toBeGreaterThan(other.size * 1.2);
});

// 12.345,67 with its unit on every laptop, and bars as tall as their amounts. The tallest carries its amount on top, the days beside it do not.
const parts = [35_000_000_000n, 34_000_000_000n, 33_000_000_000n, 20_000_000_000n, 1_456_700_000n], thousands = parts.flatMap((units, i) => [row({ units, payerWallet: crowd[i].wallet, at: days(3 + i) }), gas(crowd[i].wallet, units, { at: days(3 + i), contractId: "CCAUSE", campaignId: "7", amountUnits: units })]);
for (const width of [390, 1280, 1366, 1440]) test(`no tile cuts its figure, and a larger amount never has a shorter bar, at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 860 }); await page.route("**/*", route => route.abort()); await page.emulateMedia({ reducedMotion: "reduce" });
  for (const query of ["", "section=fee-wallets", "section=gas-fee"]) await test.step(query || "Ringkasan", async () => {
    await page.setContent(open(query, from([row({ account: SPONSOR, kind: "other", units: 999_999_900_000n, at: days(0) }), ...thousands])).document(), { waitUntil: "domcontentloaded" });
    await expect(page.locator(".tiles").first()).toContainText("12.345,67");
    expect(await page.locator(".tile").evaluateAll(tiles => tiles.flatMap(tile => { const end = tile.getBoundingClientRect().right - parseFloat(getComputedStyle(tile).paddingRight); return [...tile.querySelectorAll(".fig,.fig *,p")].filter(part => part.getBoundingClientRect().right > end + 1).map(part => part.textContent); })), "cut").toEqual([]);
    const tall = (await page.locator(".bars .stack").evaluateAll(stacks => stacks.map(stack => ({ share: parseFloat((stack as HTMLElement).style.height), px: stack.getBoundingClientRect().height })))).filter(bar => bar.share).sort((a, b) => a.share - b.share);
    expect(tall.length).toBe(5); for (let i = 1; i < 5; i++) expect(tall[i].px, JSON.stringify(tall)).toBeGreaterThan(tall[i - 1].px);
  });
});

test("a stream says its amount under the pointer, and only the stream takes it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await show(page, "Gas fee");
  await page.locator(".flow").scrollIntoViewIfNeeded();
  // Down the start of the streams on the right until one is under the pointer.
  const spot = await page.evaluate(() => { const { left, top, bottom } = document.querySelector(".g2")!.getBoundingClientRect(); for (let y = top; y < bottom; y += 3) { const link = document.elementFromPoint(left + 4, y)?.closest<HTMLElement>(".rb"); if (link) return { x: left + 4, y, tip: link.dataset.tip! }; } return null; });
  expect(spot!.tip).toMatch(/: [\d.,]+ XLM, \d+ transaksi$/);
  await page.mouse.move(spot!.x, spot!.y);
  await expect.poll(() => page.evaluate(tip => { const link = [...document.querySelectorAll<HTMLElement>(".rb")].find(item => item.dataset.tip === tip)!; return getComputedStyle(link, "::after").opacity; }, spot!.tip)).toBe("1");
});

test("Tab reaches every node of the flow with a visible ring, and skips the streams", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await show(page, "Gas fee");
  const reached = new Set<string>(), nodes = await page.locator(".flow a.nd").count();
  // Five people and three kinds, each with one line for the rest.
  expect(nodes).toBe(10);
  for (let i = 0; i < 140 && reached.size < nodes; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => { const link = document.activeElement!, style = getComputedStyle(link), said = getComputedStyle(link, "::after"); return { node: link.matches(".flow a.nd") ? link.getAttribute("aria-label")! : "", ring: style.outlineStyle, tip: Number(said.opacity) ? said.content : "", stream: Boolean(link.closest("svg")) }; });
    expect(at.stream).toBe(false);
    if (at.node) { reached.add(at.node); expect(at.ring, at.node).not.toBe("none"); expect(at.tip, "the amounts of its streams show").toContain(at.node.slice(0, 20)); }
  }
  expect(reached.size).toBe(nodes);
});

// CI falls back to a wider letter than the page's own, and so does a computer that could not load it: the amounts must still stay in their column.
test("large amounts stay in their column with a wide letter at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 860 });
  await show(page, "Fee masuk, large amounts");
  await page.evaluate(() => { document.body.style.fontFamily = "Verdana, 'DejaVu Sans', sans-serif"; });
  expect(await page.evaluate(() => [...document.querySelectorAll(".hist .amt")].filter(amount => amount.getBoundingClientRect().right > amount.closest("td")!.getBoundingClientRect().right + 1).map(amount => amount.textContent))).toEqual([]);
});
