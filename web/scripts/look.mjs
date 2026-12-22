// A picture of any screen, from the local preview (no account, no money, sample data):
//   npm run look -- /username                     phone 390 x 844, Light, English
//   npm run look -- /causes /vault --web --dark --locale id
//   npm run look -- /learn --full                 the whole page, not only the first screen
//   npm run look -- "/app?username-popup" --wait 8     seconds before the picture, for what opens by itself (2 without it)
//   npm run look -- /app --guest --web            the live screens as a visitor without an account sees them. Home, Activity
//                                                 and Send draw their computer layout only there; amounts need the network
//   npm run look -- /send --url http://localhost:3101     use a dev server that is already running, and leave it running
// Every combination asked for is taken: --web and --phone together give both. Pictures land in out/look (git ignores it).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const LOCALES = ["en", "tl", "id", "vi"];
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  web: { type: "boolean" }, phone: { type: "boolean" }, dark: { type: "boolean" }, light: { type: "boolean" },
  full: { type: "boolean" }, guest: { type: "boolean" }, locale: { type: "string", multiple: true }, url: { type: "string" }, wait: { type: "string", default: "2" },
} });
const locales = values.locale?.includes("all") ? LOCALES : values.locale ?? ["en"];
// Git Bash on Windows turns "/username" into "C:/Program Files/Git/username" before Node sees it.
const paths = positionals.map(path => `/${path.replace(/^[A-Za-z]:\/.*?\/Git(?=\/|$)/, "").replace(/^\/+/, "")}`);
if (!paths.length || locales.some(locale => !LOCALES.includes(locale))) {
  console.error("Usage: npm run look -- /path [/path …] [--web] [--phone] [--dark] [--light] [--full] [--guest] [--locale en|tl|id|vi|all] [--wait seconds] [--url http://localhost:3101]");
  process.exit(1);
}
const layouts = [...(values.phone || !values.web ? ["phone"] : []), ...(values.web ? ["web"] : [])];
const themes = [...(values.light || !values.dark ? ["light"] : []), ...(values.dark ? ["dark"] : [])];

const web = fileURLToPath(new URL("..", import.meta.url));
const out = fileURLToPath(new URL("../out/look/", import.meta.url));
const freePort = () => new Promise(done => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)); });
});

// Next's dev server rewrites AGENTS.md when an agent starts it; a picture must not change a file.
const notes = fileURLToPath(new URL("../AGENTS.md", import.meta.url));
const notesBefore = readFileSync(notes);

let server, log = "";
function stop() {
  if (!server?.pid) return;
  if (process.platform === "win32") { if (server.exitCode === null) spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" }); }
  else try { process.kill(-server.pid); } catch { /* already gone */ }
  if (!readFileSync(notes).equals(notesBefore)) writeFileSync(notes, notesBefore);
}
async function start() {
  const port = await freePort();
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(port)], {
    cwd: web, detached: process.platform !== "win32", env: { ...process.env, NEXT_PUBLIC_LOCAL_PREVIEW: values.guest ? "0" : "1" } });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", text => { log += text; });
  for (let waited = 0; waited < 60_000; waited += 250) {
    if (log.includes("Ready in")) return `http://localhost:${port}`;
    if (server.exitCode !== null) break;
    await new Promise(done => setTimeout(done, 250));
  }
  throw new Error(`The preview server did not start. A dev server already running in this worktree? Pass its address with --url.\n${log.slice(-1500)}`);
}

async function shoot(browser, base, path, layout, theme, locale) {
  const phone = layout === "phone";
  const context = await browser.newContext({ baseURL: base, colorScheme: theme, isMobile: phone, hasTouch: phone,
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 2 : 1 });
  const cookie = (name, value) => ({ name, value, url: base });
  await context.addCookies([cookie("salapi_locale", locale), cookie("salapi-theme", theme), cookie("salapi_welcome", "1"),
    ...(phone ? [] : [cookie("salapi_view", "web")]),
    // Without a database the live lists are empty; this draws the test suite's own causes (lib/server/e2eHarness.ts, never in Production).
    ...(values.guest ? [cookie("salapi_e2e_first_list", "1"), cookie("salapi_e2e_phase", "default")] : [])]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message.split("\n")[0]));
  await page.goto(path, { waitUntil: "load", timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout((Number(values.wait) || 2) * 1_000);
  const name = `${path.replace(/^\//, "").replace(/[^\w-]+/g, "_") || "home"}-${layout}-${theme}-${locale}.png`;
  await page.screenshot({ path: out + name, fullPage: Boolean(values.full) });
  const { pathname, search } = new URL(page.url());
  console.log(`web/out/look/${name}${pathname + search === path ? "" : `   opened ${pathname + search}`}`);
  if (pathname.startsWith("/signin") && !path.startsWith("/signin")) console.log("  This screen needs a real account, so the preview cannot show it.");
  for (const error of errors) console.log(`  page error: ${error}`);
  await context.close();
}

let browser;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { stop(); process.exit(1); });
try {
  mkdirSync(out, { recursive: true });
  const base = values.url ?? await start();
  browser = await chromium.launch();
  for (const path of paths) for (const layout of layouts) for (const theme of themes) for (const locale of locales)
    await shoot(browser, base, path, layout, theme, locale);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  stop();
}
