import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { donateTabWord, HOME_COPY, homeCopy } from "../lib/i18n/revamp-home.ts";
import { LOCALES } from "../lib/i18n/config.ts";
import { parse } from "postcss";

// Tagalog writes "donor" as English does, so a donor count row matches its own key there, and keeps "Wallet" as the
// source's `tl.ts` does ("Wallet": "Wallet").
const SHARED_WITH_ENGLISH = new Set(["Status", "{count} donor", "{count} donors", "Wallet"]);

test("home copy covers four languages and keeps currency separate from language", () => {
  for (const phrase of Object.keys(HOME_COPY)) {
    assert.equal(homeCopy("en", phrase), phrase);
    assert.equal(homeCopy(undefined, phrase), phrase);
    for (const locale of LOCALES.filter(locale => locale !== "en")) {
      assert.ok(homeCopy(locale, phrase).trim());
      if (phrase === "TESTNET") assert.equal(homeCopy(locale, phrase), phrase, "the network name stays unchanged across locales");
      else if (!SHARED_WITH_ENGLISH.has(phrase)) assert.notEqual(homeCopy(locale, phrase), phrase, `${locale}: ${phrase}`);
    }
  }
  assert.equal(homeCopy("id", "TESTNET BALANCE"), "SALDO TESTNET");
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  assert.match(home, /PrototypeHomeScreen/);
  assert.match(screen, /homeCopy\(locale, phrase\)/);
  assert.doesNotMatch(screen, /homeCopy\(currency/);
});

// Tester D4 (board farreledwin/salapi#18, 17 Dec 2026): Home called its section "Causes", its "See all" opened the
// Donate tab, and the page there said "Causes" on the web. One name for one place: Home's section, the Donate page's
// title and the tab bar all say the Donate tab's word, and every "See all" to it lights the tab as it is tapped.
test("Home's section, the Donate page and the tab bar share the Donate tab's word", () => {
  assert.deepEqual(Object.fromEntries(LOCALES.map(locale => [locale, donateTabWord(locale)])),
    { en: "Donate", tl: "Donate", id: "Donasi", vi: "Quyên góp" });
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const picks = read("../components/HomeCausePicks.tsx");
  const sample = read("../components/screens/PrototypeHomeScreen.tsx");
  for (const [name, code] of [["HomeCausePicks", picks], ["PrototypeHomeScreen", sample]]) {
    assert.match(code, /<h2 id="prototype-home-causes">\{donateTabWord\(locale\)\}<\/h2>/, `${name}: the section takes the tab's word`);
    assert.doesNotMatch(code, /copy\("Causes"\)/, `${name}: no "Causes" heading is left`);
  }
  assert.match(picks, /<Link prefetch=\{false\} href=\{browseHref\} data-tab-link="">\{copy\("See all"\)\}<\/Link>/);
  assert.match(picks, /href="\/causes" className=\{styles\.seeAllCauses\} data-tab-link="">/);
  assert.match(sample, /<Link prefetch=\{false\} href="\/causes" data-tab-link="">\{copy\("See all"\)\}<\/Link>/);
  assert.match(read("../components/web/WebHome.tsx"), /<Link href="\/causes" data-tab-link="">\{homeCopy\(locale, "See all"\)\}<\/Link>/);
  assert.match(read("../components/web/WebCauses.tsx"), /<h1>\{donateTabWord\(locale\)\}<\/h1>/);
  assert.match(read("../components/screens/PrototypeCausesScreen.tsx"),
    /const title = savedOnly \? copy\("Saved causes"\) : headerCategory \? copy\(headerCategory\) : donateTabWord\(locale\);/);
  assert.match(read("../components/BottomNav.tsx"), /\{ id: "\/causes", label: donateTabWord\(locale\),/);
});

test("cause labels match the prototype's wording across all home locales", () => {
  assert.equal(homeCopy("en", "Cause"), "Cause");
  assert.equal(homeCopy("en", "Causes"), "Causes");
  assert.equal(homeCopy("tl", "Cause"), "Fundraiser");
  assert.equal(homeCopy("id", "Cause"), "Galang dana");
  assert.equal(homeCopy("vi", "Cause"), "Mục đích");
  for (const locale of LOCALES) {
    for (const phrase of ["View cause", "Start a cause", "Open Testnet causes"]) {
      assert.doesNotMatch(homeCopy(locale, phrase), /campaign/i, `${locale}: ${phrase}`);
    }
  }
});
test("Smart Savings uses the Testnet contract for signed-in wallets and keeps preview funds local", () => {
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const vaults = readFileSync(new URL("../components/screens/VaultsScreen.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(home, /href="\/savings"/);
  const homeScreen = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  // Owner, 17 Dec 2026: Home has no Social feed or Arisan tile, Coming soon or otherwise.
  assert.doesNotMatch(homeScreen, /social-feed-coming-soon|arisan-coming-soon|data-coming-soon|copy\("Social feed"\)/);
  assert.match(vaults, /<Link href="\/savings"/);
  assert.doesNotMatch(vaults, /aria-disabled="true" data-testid="vault-savings-coming-soon"/);
  const route = readFileSync(new URL("../app/savings/page.tsx", import.meta.url), "utf8");
  assert.match(route, /import SavingsScreen/);
  assert.match(route, /return <SavingsScreen \/>/);
  const savingsScreen = readFileSync(new URL("../components/screens/SavingsScreen.tsx", import.meta.url), "utf8");
  assert.match(savingsScreen, /return isLocalPreview \? <PreviewSavingsScreen \/> : <LiveSavingsScreen \/>/);
  assert.match(savingsScreen, /Experimental Testnet savings/);
  const actions = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");
  assert.match(actions, /authenticatedSavingsSigner/);
});

test("Home actions and cause tiles retain the prototype's mobile layout", () => {
  const home = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/screens/PrototypeHomeScreen.module.css", import.meta.url), "utf8");
  const vaultRoute = readFileSync(new URL("../app/vault/(home)/page.tsx", import.meta.url), "utf8");
  const vaultScreen = readFileSync(new URL("../components/screens/TransparencyScreen.tsx", import.meta.url), "utf8");
  const sheet = parse(css);
  const declarations = (selector: string, property: string) => {
    const values: string[] = [];
    sheet.walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(property, declaration => { values.push(declaration.value); });
    });
    return values;
  };
  assert.deepEqual(declarations(".actions", "display"), ["grid"]);
  assert.deepEqual(declarations(".actions", "grid-template-columns"), ["repeat(4,minmax(0,1fr))"]);
  // Owner, 17 Dec 2026: the Disaster Vault is the row's only tile, across its width (Arisan and Social feed are gone).
  assert.deepEqual(declarations(".tiles", "grid-template-columns"), ["minmax(0,1fr)"]);
  assert.ok(declarations(".action", "min-height").every(value => Number.parseFloat(value) >= 44));
  assert.ok(declarations(".tile", "min-height").some(value => Number.parseFloat(value) >= 44));
  assert.doesNotMatch(css, /transform:\s*scale\(\s*0\./);
  assert.doesNotMatch(css, /data-coming-soon|\.tile:nth-child\(2\)/);
  assert.ok(!home.includes('href="/vaults"'), "Home no longer links to the closed Arisan list");
  assert.ok(home.includes('href="/vault"'));
  // The viewer's current vault (CB76 while the USDC rollout is off, PR-10).
  assert.match(vaultRoute, /const choice = await vaultPageChoice\(query\);/);
  assert.match(vaultRoute, /return <TransparencyScreen vaultKey=\{vaultKey\} contribute=\{vaultKey === current\} rollout=\{phase !== "off"\} \/>/);
  // The Home tile's bare /vault opens the Vault tab (row H, owner 12 Dec 2026); the tabs write ?tab= into the address.
  assert.match(vaultScreen, /const view = vaultTabFromParams\(searchParams\);/);
  assert.match(vaultScreen, /aria-selected=\{view === tab\}/);
  assert.match(vaultScreen, /params\.set\("tab", tab\)/);
});

// Owner pick H-D, 14 Dec 2026: the header is the mark, the wordmark, the bell and the photo; Help moved into the panel.
test("Home header opens profile and settings from the photo, once shown by a one-time tip", () => {
  const screen = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  const header = screen.slice(screen.indexOf("<header className={styles.greeting}>"), screen.indexOf("</header>"));
  assert.match(header, /data-testid="home-wordmark">Salapi</);
  assert.match(header, /<h1 className="sr-only">\{greeting\}<\/h1>/, "the greeting stays the page heading for screen readers");
  assert.doesNotMatch(header, /href="\/learn"/, "Help center lives in the settings panel");
  assert.ok(header.indexOf('href="/notifications"') < header.indexOf("<HomeAccountButton"), "the photo is the last control");
  const button = readFileSync(new URL("../components/HomeAccountButton.tsx", import.meta.url), "utf8");
  assert.match(button, /MENU_TIP_KEY = "salapi\.menu-tip\.v1"/);
  assert.match(button, /unreadNotes\(startSeen\(localStore\(\), hasAuthCookie\(\)\)\)\.length/, "the tip waits for What's new");
  assert.match(button, /readGuards\(document, window\.sessionStorage, false\)\.sheetOpen/, "the tip waits for an open sheet");
  assert.match(button, /if \(guest \|\|/, "a guest gets no tip");
  const panel = readFileSync(new URL("../components/SettingsPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /<SettingsScreen inPanel \/>/, "the panel holds You's own settings list");
  assert.match(panel, /panel\.current\?\.contains\(focus\)/, "Escape closes a sheet opened from the panel before the panel");
  for (const locale of LOCALES.filter(locale => locale !== "en")) {
    for (const phrase of ["Profile and settings", "Settings", "Close", "Your profile and settings", "Got it"]) {
      assert.notEqual(homeCopy(locale, phrase), phrase, `${locale}: ${phrase}`);
    }
  }
});
