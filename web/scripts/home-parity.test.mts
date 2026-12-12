import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOME_COPY, homeCopy } from "../lib/i18n/revamp-home.ts";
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
  assert.match(homeScreen, /data-testid=\{liveData \? "social-feed-coming-soon" : undefined\} aria-disabled="true" onClick=\{showComingSoon\}/);
  assert.doesNotMatch(homeScreen, /data-coming-soon[^\n]*\sdisabled=/);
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
  assert.deepEqual(declarations(".tiles", "grid-template-columns"), ["repeat(3,minmax(0,1fr))"]);
  assert.ok(declarations(".action", "min-height").every(value => Number.parseFloat(value) >= 44));
  assert.ok(declarations(".tile", "min-height").some(value => Number.parseFloat(value) >= 44));
  assert.doesNotMatch(css, /transform:\s*scale\(\s*0\./);
  // Only the Vault figure spans its tile: the Coming soon pills keep the width of their words (source `.hc-soon`).
  sheet.walkDecls("align-self", declaration => {
    for (const selector of (declaration.parent as { selectors?: string[] }).selectors ?? []) {
      if (/\.tile\b.*>\s*span/.test(selector)) assert.match(selector, /\.tile:nth-child\(2\) > span:last-child$/, selector);
    }
  });
  assert.ok(home.includes('href="/vaults"'));
  assert.ok(home.includes('href="/vault"'));
  // The viewer's current vault (CB76 while the USDC rollout is off, PR-10).
  assert.match(vaultRoute, /const choice = await vaultPageChoice\(query\);/);
  assert.match(vaultRoute, /return <TransparencyScreen vaultKey=\{vaultKey\} contribute=\{vaultKey === current\} rollout=\{phase !== "off"\} \/>/);
  // The Home tile's bare /vault opens Activity (prototype, 2 Dec); the tabs write ?tab= into the address.
  assert.match(vaultScreen, /const activityView = vaultTabFromParams\(searchParams\) === "activity";/);
  assert.match(vaultScreen, /aria-selected=\{activityView === \(tab === "activity"\)\}/);
  assert.match(vaultScreen, /params\.set\("tab", tab\)/);
  assert.match(home, /<strong>\{copy\("Social feed"\)\}<\/strong>/);
});
