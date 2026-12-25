import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { INSTALL_BOOT_SCRIPT, INSTALL_EVENT } from "../lib/install-boot.ts";
import { installHelp } from "../lib/ui/install.ts";
import { THEME_COLOR } from "../lib/ui/theme.ts";
import { appRequire } from "./app-require.ts";
import { DICTS } from "../lib/i18n/dictionaries.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const UA = {
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  androidWebView: "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36",
  whatsapp: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.1",
  instagram: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Instagram 350.0",
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
};

test("each browser gets the right way to install", () => {
  assert.equal(installHelp(UA.androidChrome, 5), "menu");
  assert.equal(installHelp(UA.firefoxAndroid, 5), "menu");
  assert.equal(installHelp(UA.androidWebView, 5), "inapp");
  assert.equal(installHelp(UA.whatsapp, 5), "inapp");
  assert.equal(installHelp(UA.instagram, 5), "inapp");
  assert.equal(installHelp(UA.iphoneSafari, 5), "ios");
  assert.equal(installHelp(UA.iphoneChrome, 5), "ios-other");
  assert.equal(installHelp(UA.ipad, 5), "ios", "iPadOS says Macintosh but has a touch screen");
  assert.equal(installHelp(UA.ipad, 0), "menu", "a Mac is not an iPad");
});

test("the boot script keeps Chrome's one-time event and leaves the browser's own prompt alone", () => {
  assert.match(INSTALL_BOOT_SCRIPT, /addEventListener\('beforeinstallprompt',function\(e\)\{w\.__salapiInstall\.prompt=e;/);
  assert.match(INSTALL_BOOT_SCRIPT, /addEventListener\('appinstalled'/);
  assert.ok(INSTALL_BOOT_SCRIPT.includes(INSTALL_EVENT));
  assert.doesNotMatch(INSTALL_BOOT_SCRIPT, /preventDefault/);
  new Function(INSTALL_BOOT_SCRIPT); // parses
  assert.match(source("../app/layout.tsx"), /<script nonce=\{nonce\} suppressHydrationWarning dangerouslySetInnerHTML=\{\{ __html: INSTALL_BOOT_SCRIPT \}\} \/>/);
});

test("You shows Install Salapi outside the installed app, with the browser's dialog first and steps otherwise", () => {
  const screen = source("../components/screens/SettingsScreen.tsx");
  assert.match(screen, /\{install !== "hidden" \? <SettingRow/);
  assert.match(screen, /if \(install !== "prompt" \|\| help === "inapp"\) return setInstallSteps\(help\);/);
  assert.match(screen, /if \(outcome === "unavailable"\) setInstallSteps\(help\);/);
  const copy = source("../lib/i18n/app-shell.ts");
  for (const phrase of ["Install Salapi", "Install from Safari", "Install on this device", "Open in your browser first"]) assert.ok(copy.includes(`"${phrase}": [`), phrase);
});

test("the landing page installs the app: it carries the app's manifest and a phone icon that exists", () => {
  const head = source("../public/landing/index.html").split("</head>")[0];
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(head, /<link rel="apple-touch-icon" href="\/apple-icon\.png" \/>/);
  assert.ok(existsSync(new URL("../app/apple-icon.png", import.meta.url)), "Next serves app/apple-icon.png at /apple-icon.png");
  assert.match(source("../app/manifest.ts"), /start_url: "\/app"/);
});

test("the installed app starts on the page's own ground and promises only what Salapi still does", () => {
  const { default: manifest } = appRequire()<typeof import("../app/manifest.ts")>("@/app/manifest");
  const app = manifest();
  assert.equal(app.background_color, THEME_COLOR.light, "no dark flash before a light first screen");
  assert.doesNotMatch(app.description ?? "", /save together/i, "Arisan is closed (8 Dec 2026)");
  // Without an id an app is known by its start address, read as an address on the site: what installed phones have.
  const site = "https://salapi.app", identity = (id?: string) => new URL(id ?? app.start_url!, new URL(app.start_url!, site).origin).href;
  assert.deepEqual([app.start_url, app.id, identity(app.id), identity()], ["/app", "/app", "https://salapi.app/app", "https://salapi.app/app"], "installs stay the same app");
  assert.deepEqual(app.shortcuts?.map(({ url }) => url), ["/send", "/causes", "/receive"]);
});

test("every install icon is the size it says, and the ones Android cuts to its own shape have no transparent corner", async () => {
  const { default: manifest } = appRequire()<typeof import("../app/manifest.ts")>("@/app/manifest");
  for (const { src, sizes, type, purpose } of manifest().icons!) {
    const picture = sharp(fileURLToPath(new URL(`../public${src}`, import.meta.url)));
    if (type === "image/png") { const { width, height } = await picture.metadata(); assert.equal(`${width}x${height}`, sizes, src); }
    if (purpose === "maskable") assert.equal((await picture.stats()).isOpaque, true, src);
  }
});

// Tester #30 (19 Dec 2026) read "Works offline" as sending money without signal; offline the app only says to reconnect.
test("the install banner promises faster opens, never offline use, in every language", () => {
  assert.equal(DICTS.en.install.body, "Add to your home screen for faster opens.");
  assert.equal(DICTS.id.install.body, "Tambahkan ke layar utama agar lebih cepat dibuka.");
  for (const dict of Object.values(DICTS)) assert.doesNotMatch(dict.install.body, /offline/i);
});
