// The admin panel's script (scripts/admin-panel/client.ts, as it is built in public/admin-panel.js) in a real browser, against a
// small server that answers pages made of the panel's own parts (lib/admin-kit.ts). What a page must do for it: lib/admin-view.ts.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { expect, test as base, type Page } from "@playwright/test";
import type { AdminCause } from "../lib/admin-causes.ts";
import type { SafeHtml } from "../lib/admin-html.ts";
import { data as money, gas, open, real } from "../scripts/admin-money-fixture.ts";
import { appRequire } from "../scripts/app-require.ts";

const load = appRequire(), { html, SafeHtml: Safe } = load<typeof import("../lib/admin-html.ts")>("@/lib/admin-html");
const kit = load<typeof import("../lib/admin-kit.ts")>("@/lib/admin-kit"), view = load<typeof import("../lib/admin-view.ts")>("@/lib/admin-view");
const { renderCausesPage, causesHref } = load<typeof import("../lib/admin-causes-view.ts")>("@/lib/admin-causes-view");
const CAUSES = Array.from({ length: 50 }, (_, i): AdminCause => ({ routeId: `v5-${i + 1}`, contractId: "CCAUSE", campaignId: String(i + 1), title: `Cause ${i + 1}`, category: "Community", photo: null, asset: "USDC", state: i > 47 ? "frozen" : "funding", unlisted: false, goal: 10n ** 9n, raised: 0n, withdrawn: 0n,
  donors: 0, organizerFeeBps: 100, createdAt: "2026-12-01T00:00:00Z", deadline: null, refundsAt: null, organizer: { wallet: `G${"A".repeat(55)}`, username: "wening", userId: null, segment: "real" }, reports: [], control: { held: null, hidden: null } }));
const SCRIPT = readFileSync("public/admin-panel.js"), NONCE = "dGVzdC1ub25jZS10ZXN0LW5vbmNl";
// The part of the panel's real policy (proxy.ts) that this script and its styles live under.
const CSP = `default-src 'self'; script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; form-action 'self'`;

/** `asked`: every request but the files, as "GET /?x=1". `hold`: answers with fresh=1 wait for it. */
function panel() {
  const state = { asked: [] as string[], folded: new Set<string>(), folds: [] as string[], saves: true, signedIn: true, stored: false, holes: false, added: 0, fresh: 200, hold: Promise.resolve(), slow: {} as Record<string, Promise<void>> };
  const viewer = () => ({ viewerId: "00000000-0000-4000-8000-000000000001", viewerEmail: null, appUrl: "https://salapi.app", folded: state.folded });
  const days = (period: string) => period === "30-hari" ? 30 : 7;
  function overview(params: URLSearchParams, live: boolean): SafeHtml {
    const period = params.get("periode") ?? "7-hari", kind = params.get("jenis") ?? "", n = days(period), more = kind === "tip" ? 3n : 1n, stored = state.stored && !live;
    return html`<header class="head"><div><h1>Ringkasan ${period} ${kind}</h1><p class="read stamp"${live && state.holes && html` data-partial`}>${stored ? html`<span data-failed="belum terbaca">sedang dibaca</span>` : "terbaca"} <a href="/">Baca ulang</a></p></div></header>
      ${kit.tiles("Angka utama", [{ key: "masuk", label: "Masuk", text: stored ? "9.987,94" : "9.990,00" }, { key: "kecil", label: "Kecil", text: "0,0000004" }, { key: "minus", label: "Keluar", text: "−12,50" }, { key: "panjang", label: "Panjang", text: "123.456.789.012,1234567" }])}
      ${period === "30-hari" && html`<p id="tambahan" style="height:60px">Satu bulan penuh.</p>`}
      ${kit.choices("Periode", [["7-hari", "7 hari"], ["30-hari", "30 hari"]].map(([id, label]) => ({ label, href: `/?periode=${id}`, on: id === period })))}
      ${kit.choices("Jenis", [["", "Semua"], ["tip", "Tip"]].map(([id, label]) => ({ label, href: `/?periode=${period}${id && `&jenis=${id}`}#hari`, on: id === kind })))}
      ${kit.bars({ id: "hari", label: "Per hari", list: Array.from({ length: n }, (_, i) => ({ href: `/?periode=${period}&hari=${i + 1}`, label: String(i + 1), name: `Hari ${i + 1}`, value: i === n - 1 ? 9n : BigInt(i + 1) * more % 9n, show: String(i) })) })}
      ${kit.foldCard(state.folded, { id: "perangkat", title: "Perangkat" }, html`<p>Isi kartu perangkat</p>`)}
      <form class="filters" method="get" action="/"><label>Bulan <input type="month" name="month" value="${params.get("month") ?? ""}"></label><label>Dari <input type="date" name="from" value="${params.get("from") ?? ""}"></label>
        <label>Segmen <select name="jenis"><option value="">Semua</option><option value="tip"${kind === "tip" && html` selected`}>Tip</option></select></label><label>Cari <input type="search" name="q" value="${params.get("q") ?? ""}"></label>
        <div class="filter-actions"><button class="button" type="submit">Terapkan</button></div></form>
      <form class="filters" method="post" action="/?section=fee-wallets"><input type="hidden" name="action" value="prepare"><label>Jumlah <input name="amount"></label><div class="filter-actions"><button class="button" type="submit">Tinjau pemindahan</button></div></form>
      ${kit.scrollRows({ id: "daftar", label: "Daftar", rows: Array.from({ length: 12 + state.added }, (_, i) => html`<span><a href="#bawah">Baris ${i + 1 - state.added} ${kind}</a></span>`), ids: Array.from({ length: 12 + state.added }, (_, i) => `t-${i + 1 - state.added}`) })}
      <p><a href="#bawah">Ke bawah</a> <a href="/?section=users&format=xlsx">Unduh Excel</a> <a href="/?section=keluar">Sesi habis</a> <a href="/?section=users">Pengguna</a> ${kit.copy("GABC", "alamat")}</p>
      <form class="find" method="get" action="/" data-now role="search">${kind && html`<input type="hidden" name="jenis" value="${kind}">`}<input type="search" name="cari" aria-label="Akun"><button class="button">Lihat</button></form>
      <div style="height:1400px"></div><p id="bawah">Bawah</p>`;
  }
  async function answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url!, "http://panel"), params = url.searchParams, section = params.get("section") ?? "";
    if (url.pathname === "/admin-panel.js") return response.writeHead(200, { "content-type": "text/javascript" }).end(SCRIPT);
    if (url.pathname !== "/") return response.writeHead(404).end();
    state.asked.push(`${request.method} ${request.url}`);
    let body = ""; for await (const part of request) body += part;
    const live = params.get("fresh") === "1", page = (status: number, title: string, main: SafeHtml) => response.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, "cache-control": "no-store" }).end(view.renderAdminDocument(title, main, NONCE));
    if (request.method === "POST" && section === "folds") {
      state.folds.push(body); if (!state.saves) return response.writeHead(503).end();
      const fold = new URLSearchParams(body); if (fold.get("open") === "1") state.folded.delete(fold.get("id")!); else state.folded.add(fold.get("id")!);
      return response.writeHead(204).end();
    }
    if (section === "causes") {
      if (request.method === "POST") { const form = new URLSearchParams(body); return response.writeHead(303, { location: causesHref(params, { contractId: form.get("contract")!, campaignId: form.get("campaign")! }, state.saves ? "updated" : "unavailable") }).end(); }
      return page(200, "Cause", renderCausesPage(viewer(), { causes: CAUSES, partial: false, held: 0, reports: { open: 0, review: 0 }, log: [], gifts: { byCause: new Map(), since: "2026-12-08", readAt: "2026-12-26T04:59:00Z" }, admins: new Map(), problems: [], now: new Date("2026-12-26T05:00:00Z") }, params).body);
    }
    if (section === "gas-fee") return page(200, "Gas fee", new Safe(open(url.search, money([gas(real(1).wallet, 5_000_000n), gas(real(2).wallet, 4_000_000n)], {}, [real(1), real(2)])).body.value));
    if (request.method === "POST") return page(422, "Fee masuk", view.renderShell(viewer(), "fee-wallets", html`<h1>Ditolak</h1><p class="stamp">terbaca</p><p role="alert">Tujuan belum ada di Stellar.</p>
      <form class="filters" method="post" action="/?section=fee-wallets"><input name="amount" value="${new URLSearchParams(body).get("amount")}"><button class="button">Tinjau pemindahan</button></form>`));
    if (params.has("format")) return response.writeHead(200, { "content-type": "application/vnd.ms-excel", "content-disposition": "attachment; filename=salapi.xlsx" }).end("x");
    if (section === "keluar" || !state.signedIn) return page(401, "Masuk", view.renderAdminGate({ status: "signin" }, "https://salapi.app"));
    if (section === "users") return page(200, "Pengguna", view.renderShell(viewer(), "users", html`<h1>Pengguna</h1><div style="height:1400px"></div>`));
    // Written as things are when it is asked for, however long the answer takes.
    const drawn = overview(params, live);
    if (live) await state.hold;
    await state.slow[url.search];
    if (live && state.fresh !== 200) return page(state.fresh, "Ringkasan", view.renderShell(viewer(), "", html`<h1>Ringkasan belum bisa dibaca.</h1>`));
    params.delete("fresh");
    return page(200, "Ringkasan", view.renderShell(viewer(), "", drawn, state.stored && !live ? `/?${new URLSearchParams([...params, ["fresh", "1"]])}` : ""));
  }
  return { state, server: createServer((request, response) => void answer(request, response).catch(error => response.writeHead(500).end(String(error)))) };
}
const test = base.extend<{ salapi: ReturnType<typeof panel>["state"] }>({
  salapi: [async ({ page }, run) => {
    const { state, server } = panel(), errors: string[] = [];
    await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
    page.on("pageerror", error => errors.push(String(error)));
    page.on("console", line => { if (line.type() === "error" && !/status of (?:4\d\d|503)|fonts\.g|icon\.svg/.test(line.text())) errors.push(line.text()); });
    await page.route(/fonts\.(?:googleapis|gstatic)/, route => route.abort());
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await page.evaluate(() => { (window as unknown as { first: boolean }).first = true; }).catch(() => {});
    await run(state);
    expect(errors).toEqual([]);
    server.closeAllConnections(); server.close();
  }, { auto: true }],
});
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 800 } });

/** The document that was opened first is still the one on screen. */
const kept = (page: Page) => page.evaluate(() => (window as unknown as { first?: boolean }).first === true);
const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
const period = (page: Page, name: string) => page.getByRole("navigation", { name: "Periode" }).getByRole("link", { name, exact: true });
/** A figure once it stopped rolling: the server's own text again. */
const figure = (page: Page, key: string) => page.locator(`.nf[data-n="${key}"]`);
const settled = (page: Page) => page.waitForFunction(() => !document.querySelector("number-flow") && document.getAnimations().every(move => move.playState !== "running" || move.timeline !== document.timeline));

test("a filter changes the page in place: no reload, the scroll and the keyboard stay, the bars move, and back brings it all back", async ({ page, salapi }) => {
  await settled(page); await page.evaluate(() => scrollTo(0, 220));
  const link = period(page, "30 hari"), kind = page.getByRole("navigation", { name: "Jenis" }).getByRole("link", { name: "Tip" });
  await link.focus(); const spot = await link.boundingBox();
  const grown = page.waitForFunction(() => { const all = document.querySelectorAll("#hari .stack"); return all.length === 30 && all[20].getAnimations().length > 0; });
  await page.keyboard.press("Enter"); await grown;
  await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari"); await expect(page).toHaveURL(/\?periode=30-hari$/);
  expect(await kept(page)).toBe(true); await expect(link).toBeFocused(); await expect(link).toHaveAttribute("aria-current", "true");
  // 60 px came in above it.
  expect(Math.abs((await link.boundingBox())!.y - spot!.y)).toBeLessThanOrEqual(1);
  await expect(page.locator("#said")).toHaveText(/Ringkasan 30-hari/);
  // The same days with another measure: each bar goes from its old height to the new one, never through the floor.
  await settled(page); const y = await scrolled(page);
  const moved = page.waitForFunction(() => { const move = document.querySelectorAll("#hari .stack")[1].getAnimations().find(item => !(item instanceof CSSAnimation)); return move && (move.effect as KeyframeEffect).getKeyframes()[0].transform; });
  await kind.click(); expect(await (await moved).jsonValue()).toMatch(/^scaleY\(0\.3\d*\)$/);
  await expect(page.locator("#daftar li").first()).toHaveText("Baris 1 tip"); expect(await scrolled(page)).toBe(y);
  await page.goBack(); await expect(page.locator("#daftar li").first()).toHaveText("Baris 1"); await page.goBack();
  await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari"); await expect.poll(() => scrolled(page)).toBe(220);
  await page.goForward(); await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari"); await expect.poll(() => scrolled(page)).toBe(y);
  expect(await kept(page)).toBe(true); expect(salapi.asked.every(line => line.startsWith("GET /"))).toBe(true);
});

test("another section starts at its top with the focus on it, and the way back is where it was left", async ({ page, salapi }) => {
  await page.evaluate(() => scrollTo(0, 300)); await page.waitForTimeout(200);
  await page.getByRole("link", { name: "Pengguna", exact: true }).first().click();
  await expect(page).toHaveTitle("Pengguna"); await expect(page.locator("main#isi")).toBeFocused(); expect(await scrolled(page)).toBe(0);
  await expect(page.locator('.side nav a[aria-current="page"]').first()).toHaveText("Pengguna");
  await page.goBack(); await expect(page).toHaveTitle("Ringkasan"); await expect.poll(() => scrolled(page)).toBe(300);
  // A jump inside the page is the browser's own, there and back, and asks nobody.
  const asked = salapi.asked.length, down = page.getByRole("link", { name: "Ke bawah" });
  // While the page change is still on screen a click is refused, and each new try scrolls the link somewhere else: it ends first.
  // Back then goes to where the page last rested (kept 150 ms after a scroll), so it is let to rest at the link before the click.
  await settled(page); await down.scrollIntoViewIfNeeded(); await expect.poll(() => page.evaluate(() => history.state?.y === scrollY)).toBe(true);
  const from = await scrolled(page);
  await down.click(); await expect(page.locator("#bawah")).toBeInViewport(); expect(await scrolled(page)).toBeGreaterThan(from);
  await page.goBack(); await expect.poll(() => scrolled(page)).toBe(from);
  expect(salapi.asked.length).toBe(asked); expect(await kept(page)).toBe(true);
});

test("a page from what was stored gets its newer figures behind it, and what was typed, opened and scrolled meanwhile stays", async ({ page, salapi }) => {
  let release = () => {}; salapi.stored = true; salapi.hold = new Promise(done => { release = done; });
  await page.reload(); await page.evaluate(() => { (window as unknown as { first: boolean }).first = true; });
  await expect(figure(page, "masuk")).toHaveText("9.987,94"); await expect(page.locator(".read")).toContainText("sedang dibaca");
  const amount = page.getByLabel("Jumlah"), list = page.locator("#daftar"), entries = await page.evaluate(() => history.length);
  await amount.fill("12.5"); await list.evaluate(item => { item.scrollTop = 200; }); await amount.focus();
  release(); await expect(page.locator(".read")).toContainText("terbaca Baca ulang"); await expect(figure(page, "masuk")).toHaveText("9.990,00");
  await expect(amount).toHaveValue("12.5"); await expect(amount).toBeFocused(); expect(await list.evaluate(item => item.scrollTop)).toBe(200);
  expect(await page.evaluate(() => history.length)).toBe(entries); await expect(page).toHaveURL(/\/$/); expect(await kept(page)).toBe(true);
  expect(salapi.asked.filter(line => line.includes("fresh=1"))).toEqual(["GET /?fresh=1"]);
  // It cannot be read: the stored figures stay, and the page says so.
  salapi.fresh = 503; await page.reload();
  await expect(page.locator("#said.on")).toHaveText("Angka terbaru belum bisa dibaca. Yang tampil adalah catatan terakhir.");
  await expect(page.locator(".read")).toContainText("belum terbaca"); await expect(figure(page, "masuk")).toHaveText("9.987,94");
});

test("a page left open is read again each minute it is in view, and when somebody comes back to it, never over a click", async ({ page, salapi }) => {
  await page.clock.install(); await page.reload(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari"); salapi.asked.length = 0;
  const list = page.locator("#daftar"), hide = (hidden: boolean) => page.evaluate(value => { Object.defineProperty(document, "hidden", { configurable: true, value }); document.dispatchEvent(new Event("visibilitychange")); }, hidden);
  await list.evaluate(item => { item.scrollTop = 200; });
  await page.clock.runFor(45_000); expect(salapi.asked).toEqual([]);
  await page.clock.runFor(15_000); await expect.poll(() => salapi.asked).toEqual(["GET /?fresh=1"]);
  expect(await list.evaluate(item => item.scrollTop)).toBe(200); await expect(page).toHaveURL(/\/$/);
  // Out of view nobody is asked, however long. Back in view: at once.
  await hide(true); await page.clock.runFor(600_000); expect(salapi.asked.length).toBe(1);
  await hide(false); await expect.poll(() => salapi.asked.length).toBe(2);
  await hide(true); await hide(false); expect(salapi.asked.length).toBe(2);
  // What was clicked is still on its way: that is not interrupted.
  let release = () => {}; salapi.slow["?periode=30-hari"] = new Promise(done => { release = done; });
  await period(page, "30 hari").click(); await page.clock.runFor(120_000); expect(salapi.asked.filter(line => line.includes("fresh")).length).toBe(2);
  release(); await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari");
  await page.clock.runFor(60_000); await expect.poll(() => salapi.asked.at(-1)).toBe("GET /?periode=30-hari&fresh=1");
  // Pengguna has no figures of the ledger: it is left alone.
  await page.getByRole("link", { name: "Pengguna", exact: true }).first().click(); await expect(page).toHaveTitle("Pengguna"); const asked = salapi.asked.length;
  await page.clock.runFor(180_000); expect(salapi.asked.length).toBe(asked);
});

test("a re-read never takes a form that moves money from under somebody: while it is filled in, or after it came back refused", async ({ page, salapi }) => {
  await page.clock.install(); await page.reload(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari"); salapi.asked.length = 0;
  const amount = page.locator('[name="amount"]');
  await amount.fill("12.5"); await page.clock.runFor(180_000); expect(salapi.asked).toEqual([]);
  await amount.fill(""); await page.clock.runFor(15_000); await expect.poll(() => salapi.asked).toEqual(["GET /?fresh=1"]);
  await amount.fill("12.5"); await page.getByRole("button", { name: "Tinjau pemindahan" }).click(); await expect(page.locator("h1")).toHaveText("Ditolak");
  salapi.asked.length = 0; await page.clock.runFor(180_000); expect(salapi.asked).toEqual([]);
  await expect(page.getByRole("alert")).toHaveText("Tujuan belum ada di Stellar."); await expect(amount).toHaveValue("12.5");
});

test("a whole page is not swapped for one with holes in it, and the next whole answer takes its warning back, only its own", async ({ page, salapi }) => {
  await page.clock.install(); await page.reload(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari");
  const said = page.locator("#said"), stamp = page.locator(".stamp"), rows = page.locator("#daftar li");
  salapi.holes = true; salapi.added = 1; await page.clock.runFor(60_000);
  await expect(said).toHaveText("Angka terbaru belum bisa dibaca. Yang tampil adalah catatan terakhir."); await expect(rows).toHaveCount(12); await expect(stamp).not.toHaveAttribute("data-partial");
  salapi.holes = false; await page.clock.runFor(60_000); await expect(rows).toHaveCount(13); await expect(said).toHaveText("");
  // A card that could not be saved as minimised says so, and newer figures do not take that back.
  salapi.saves = false; await page.locator('[data-fold="perangkat"] summary').click(); await expect(said).not.toHaveText(""); const words = (await said.textContent())!;
  salapi.added = 2; await page.clock.runFor(60_000); await expect(rows).toHaveCount(14); await expect(said).toHaveText(words);
});

test("new rows of the history come in above what is being read, and a card opened meanwhile stays open", async ({ page, salapi }) => {
  await page.clock.install(); await page.reload(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari");
  await settled(page); const row = page.getByRole("link", { name: "Baris 6", exact: true }), places = () => row.evaluate(link => [link, link.closest("#daftar")!].map(part => Math.round(part.getBoundingClientRect().top))), card = page.locator('[data-fold="perangkat"]');
  // Minimised by hand, so that is what the server is told, and opened again while its answer is on the way.
  const press = () => card.evaluate((details: HTMLDetailsElement) => { details.querySelector("summary")!.click(); });
  await press(); await expect.poll(() => [...salapi.folded]).toEqual(["perangkat"]); await row.focus();
  let release = () => {}; salapi.hold = new Promise(done => { release = done; }); salapi.added = 2; salapi.asked.length = 0;
  await page.clock.runFor(60_000); await expect.poll(() => salapi.asked).toEqual(["GET /?fresh=1"]);
  await press(); await expect(card).toHaveAttribute("open", "");
  await settled(page); const before = await places(); release(); await expect(page.locator("#daftar li")).toHaveCount(14);
  await settled(page); await expect(row).toBeFocused(); expect(await places(), "the row, and the list around it").toEqual(before); await expect(card).toHaveAttribute("open", "");
});

test("the last click wins, and Baca ulang really reads again", async ({ page, salapi }) => {
  let release = () => {}; salapi.slow["?periode=30-hari"] = new Promise(done => { release = done; });
  await period(page, "30 hari").click(); await expect(page.locator("html")).toHaveClass(/busy/);
  await page.getByRole("navigation", { name: "Jenis" }).getByRole("link", { name: "Tip" }).click(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari tip");
  release(); await page.waitForTimeout(150); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari tip"); await expect(page.locator("html")).not.toHaveClass(/busy/);
  await page.goBack(); await expect(page.locator("h1")).toHaveText("Ringkasan 7-hari");
  salapi.asked.length = 0; const again = page.getByRole("link", { name: "Baca ulang" });
  for (let i = 1; i < 3; i++) { await again.click(); await expect.poll(() => salapi.asked).toEqual(Array(i).fill("GET /?fresh=1")); }
  await expect(page).toHaveURL(/\/$/);
});

test("a link is asked for once it is rested on, once, and a download or a page that reads again never before the click", async ({ page, salapi }) => {
  const at = async (name: string) => { const box = (await page.getByRole("main").getByRole("link", { name, exact: true }).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };
  const month = await at("30 hari"), tip = await at("Tip"), again = await at("Baca ulang"); await settled(page); salapi.asked.length = 0;
  // Every bar is a link, and a hover is how its amount is read: that asks the server for nothing.
  for (const bar of await page.locator("#hari a").all()) { await bar.hover(); await page.waitForTimeout(90); }
  expect(salapi.asked).toEqual([]);
  await page.mouse.move(...month); await page.mouse.move(...tip); await page.mouse.move(5, 5); await page.waitForTimeout(120); expect(salapi.asked).toEqual([]);
  await page.mouse.move(...again); await page.waitForTimeout(150); expect(salapi.asked).toEqual([]);
  await page.mouse.move(...month); await expect.poll(() => salapi.asked).toEqual(["GET /?periode=30-hari"]);
  await page.mouse.move(5, 5); await page.mouse.move(...month); await page.waitForTimeout(150);
  await page.mouse.click(...month); await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari"); expect(salapi.asked).toEqual(["GET /?periode=30-hari"]);
  const excel = page.getByRole("link", { name: "Unduh Excel" }), before = salapi.asked.length;
  await excel.hover(); await page.waitForTimeout(150); expect(salapi.asked.length).toBe(before);
  const file = page.waitForEvent("download"); await excel.click(); expect((await file).suggestedFilename()).toBe("salapi.xlsx");
  expect(salapi.asked.filter(line => line.includes("xlsx")).length).toBe(1); expect(await kept(page)).toBe(true);
});

test("a card is minimised with one click, saved once, and says so when it is not saved", async ({ page, salapi }) => {
  const card = page.locator("#perangkat"), head = card.locator("summary");
  await expect(card).toHaveAttribute("open", ""); await head.click(); await expect.poll(() => salapi.folds).toEqual(["id=perangkat&open=0"]);
  await period(page, "30 hari").click(); await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari"); await expect(card).not.toHaveAttribute("open");
  await page.reload(); await expect(card).not.toHaveAttribute("open"); await settled(page); expect(salapi.folds.length).toBe(1);
  // Two at once are saved one after another.
  await head.click(); await head.click(); await expect.poll(() => salapi.folds.slice(1)).toEqual(["id=perangkat&open=1", "id=perangkat&open=0"]);
  salapi.saves = false; await head.click(); await expect(page.locator("#said.on")).toContainText("belum tersimpan");
});

test("filters apply by themselves, but never a date half typed, and a form that sends something is left alone", async ({ page, salapi }) => {
  const day = page.getByLabel("Dari"), month = page.getByLabel("Bulan"), send = page.getByRole("button", { name: "Tinjau pemindahan" });
  await expect(page.getByRole("button", { name: "Terapkan" })).toBeHidden(); await expect(send).toBeVisible();
  await month.fill("2026-12"); await expect(page).toHaveURL(/\?month=2026-12$/); salapi.asked.length = 0;
  await day.click({ position: { x: 10, y: 10 } }); await day.press("Home");
  // Day and month alike: which of them a browser asks for first is its own language's.
  await page.keyboard.type("05"); await page.waitForTimeout(900); await page.keyboard.type("05"); await page.keyboard.type("20"); await page.waitForTimeout(900);
  expect(salapi.asked).toEqual([]);
  await page.keyboard.type("26"); await expect(page).toHaveURL(/\?from=2026-05-05$/); expect(salapi.asked).toEqual(["GET /?from=2026-05-05"]); await expect(month).toHaveValue("");
  await page.getByLabel("Segmen").selectOption("tip"); await expect(page).toHaveURL(/from=2026-05-05&jenis=tip/);
  // Leaving the filter by a link empties the fields too.
  await page.getByRole("link", { name: "Ringkasan" }).first().click(); await expect(page).toHaveURL(/\/$/); await expect(day).toHaveValue(""); await expect(page.getByLabel("Segmen")).toHaveValue("");
  salapi.asked.length = 0; await page.getByLabel("Jumlah").fill("2.5"); await page.getByLabel("Cari").focus(); await page.waitForTimeout(900); expect(salapi.asked).toEqual([]);
  await send.click(); await expect(page.locator("h1")).toHaveText("Ditolak"); await expect(page.locator('main [name="amount"]')).toHaveValue("2.5"); expect(await kept(page)).toBe(false);
});

test("a word typed while a filter loads stays, with the cursor in it, though the form gets a hidden field for that filter", async ({ page, salapi }) => {
  let release = () => {}; salapi.slow["?periode=7-hari&jenis=tip"] = new Promise(done => { release = done; });
  await page.getByRole("navigation", { name: "Jenis" }).getByRole("link", { name: "Tip" }).click();
  const field = page.getByLabel("Akun"), hidden = page.locator('form.find [type="hidden"]'); await field.click(); await page.keyboard.type("may"); await expect(hidden).toHaveCount(0);
  release(); await expect(hidden).toHaveValue("tip"); await expect(field).toHaveValue("may"); await expect(field).toBeFocused();
  await page.keyboard.press("Enter"); await expect(page).toHaveURL(/\?jenis=tip&cari=may$/);
});

test("on the way back a search field says what the list is filtered by, also when it still has the focus", async ({ page }) => {
  const field = page.getByLabel("Cari");
  for (const word of ["carlo", "zzz"]) { await field.fill(word); await field.press("Enter"); await expect(page).toHaveURL(new RegExp(`q=${word}$`)); await expect(field).toBeFocused(); await expect(field).toHaveValue(word); }
  await page.goBack(); await expect(page).toHaveURL(/q=carlo$/); await expect(field).toHaveValue("carlo");
  await page.goBack(); await expect(page).not.toHaveURL(/q=/); await expect(field).toHaveValue("");
});

test("a choice about one person that was not saved never lands on the next one", async ({ page }) => {
  await page.goto(new URL("/?section=gas-fee&who=orang1", page.url()).href); await page.evaluate(() => { (window as unknown as { first: boolean }).first = true; });
  const form = page.locator("details.mark"); await form.locator("summary").click(); await form.getByLabel("Akun tim").check();
  const who = page.locator('[name="who"]'); await who.fill("@orang2"); await who.press("Enter");
  await expect(form).toContainText("@orang2 adalah"); expect(await kept(page)).toBe(true);
  expect(await form.locator('[name="userId"]').inputValue()).toBe(real(2).user.id); await expect(form.getByLabel("Akun tim")).not.toBeChecked(); await expect(form.getByLabel("Orang asli")).toBeChecked();
});

test("causes: a reason that could not be saved is put back once, and one that was saved is forgotten", async ({ page, salapi }) => {
  await page.goto(new URL("/?section=causes", page.url()).href);
  const row = page.locator("#c-CCAUSE-3"), reason = row.getByLabel(/Alasan/), hold = row.getByRole("button", { name: "Tahan cause" });
  salapi.saves = false; await row.locator("summary").first().click(); await reason.fill("Foto milik orang lain"); await hold.click();
  await expect(row.getByRole("status")).toContainText("Belum tersimpan"); await expect(reason).toBeVisible(); await expect(reason).toHaveValue("Foto milik orang lain"); expect(page.url()).not.toContain("Foto");
  await page.reload(); await expect(reason).toHaveValue("");
  salapi.saves = true; await reason.fill("Foto milik orang lain"); await hold.click(); await expect(row.getByRole("status")).toContainText("Tersimpan");
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

test("causes: more of the list is read on from its first new row, and on a phone the chosen filter is in view", async ({ page }) => {
  await page.goto(new URL("/?section=causes", page.url()).href);
  const more = page.getByRole("link", { name: /Tampilkan \d+ lagi/ }); await more.focus(); await page.keyboard.press("Enter");
  await expect(page.locator(".cz > li")).toHaveCount(48); await expect(more).toHaveCount(0); await expect(page.locator("#c-CCAUSE-41 a.ti")).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(new URL("/?section=causes&status=beku", page.url()).href);
  const line = page.getByRole("navigation", { name: "Status" }), chosen = line.locator("[aria-current]"); await expect(chosen).toContainText("Dibekukan");
  await expect.poll(async () => { const [out, own] = [(await line.boundingBox())!, (await chosen.boundingBox())!]; return own.x >= out.x && own.x + own.width <= out.x + out.width; }).toBe(true);
});

test("an answer that is no page of the panel is opened by the browser itself", async ({ page, salapi }) => {
  await page.getByRole("link", { name: "Sesi habis" }).click();
  await expect(page.getByRole("heading", { name: "Masuk sebagai admin" })).toBeVisible(); expect(await kept(page)).toBe(false);
  await page.goBack(); await expect(page).toHaveTitle("Ringkasan"); salapi.signedIn = false;
  await period(page, "30 hari").click(); await expect(page.getByRole("heading", { name: "Masuk sebagai admin" })).toBeVisible(); await expect(page).toHaveURL(/periode=30-hari/);
});

test("figures roll to exactly what the server wrote, are read out once, and stand still with less motion", async ({ page }) => {
  const WRITTEN = { masuk: "9.990,00", kecil: "0,0000004", minus: "−12,50", panjang: "123.456.789.012,1234567" };
  await page.addInitScript(() => {
    const seen = { rolling: 0, tall: [] as number[] }; Object.assign(window, { seen });
    const look = () => { const rolling = document.querySelectorAll("number-flow").length, tiles = document.querySelector(".tiles"); seen.rolling = Math.max(seen.rolling, rolling);
      if (tiles) { const tall = Math.round(tiles.getBoundingClientRect().height); if (!seen.tall.includes(tall)) seen.tall.push(tall); } requestAnimationFrame(look); };
    look();
  });
  await page.reload(); await page.waitForFunction(() => (window as unknown as { seen: { rolling: number } }).seen.rolling);
  await settled(page);
  // Three of the four: the longest is past what a number can hold to its last digit. And nothing below them moved.
  const seen = await page.evaluate(() => (window as unknown as { seen: { rolling: number; tall: number[] } }).seen); expect(seen.rolling).toBe(3); expect(seen.tall.length).toBe(1);
  for (const [key, text] of Object.entries(WRITTEN)) expect(await figure(page, key).innerHTML()).toBe(text);
  await expect(page.locator(".tiles")).toMatchAriaSnapshot(`- region "Angka utama": Masuk 9.990,00 Kecil 0,0000004 Keluar −12,50 Panjang 123.456.789.012,1234567`);
  await page.emulateMedia({ reducedMotion: "reduce" }); await page.reload(); await page.waitForTimeout(100);
  expect(await page.locator("number-flow").count()).toBe(0); expect(await figure(page, "masuk").innerHTML()).toBe(WRITTEN.masuk);
  await period(page, "30 hari").click(); await expect(page.locator("h1")).toHaveText("Ringkasan 30-hari"); expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("every link, filter and card works", async ({ page, salapi }) => {
    await period(page, "30 hari").click(); await expect(page).toHaveURL(/periode=30-hari/); await expect(page.locator("#hari > li")).toHaveCount(30);
    await expect(page.getByRole("button", { name: "Salin alamat" })).toBeHidden();
    await page.getByLabel("Segmen").selectOption("tip"); await page.getByRole("button", { name: "Terapkan" }).click(); await expect(page).toHaveURL(/jenis=tip/);
    await page.locator("#perangkat summary").click(); await expect(page.getByText("Isi kartu perangkat")).toBeHidden(); expect(salapi.folds).toEqual([]);
  });
});
