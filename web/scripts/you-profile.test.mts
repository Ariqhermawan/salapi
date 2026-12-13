import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { givingSummary, storedGift, storedTip } from "../lib/you-profile.ts";
import { YOU_COPY } from "../lib/i18n/you-profile.ts";

const USDC = "CUSDC", XLM = "CXLM";
const routeOf = (contract: string) => contract === USDC ? { asset: "USDC" as const, key: "v3" as const }
  : contract === XLM ? { asset: "XLM" as const, key: "v2" as const } : null;
const row = (over: Record<string, unknown> = {}) => ({ contract_id: USDC, campaign_id: "12", amount_stroops: "10000000",
  receipt: { grossStroops: "20000000" }, confirmed_at: "2026-12-10T03:00:00.000Z", ...over });

test("a stored donate row becomes a gift: gross from the receipt, route from the deployment", () => {
  assert.deepEqual(storedGift(row(), routeOf), { route: "v3-12", asset: "USDC", units: "20000000", at: "2026-12-10T03:00:00.000Z" });
  assert.equal(storedGift(row({ receipt: null }), routeOf)?.units, "10000000", "no receipt: the column");
  assert.equal(storedGift(row({ contract_id: XLM }), routeOf)?.route, "v2-12");
});

test("anything that does not check out is dropped, never guessed", () => {
  for (const bad of [row({ contract_id: "COTHER" }), row({ campaign_id: "x" }), row({ confirmed_at: "soon" }),
    row({ receipt: {}, amount_stroops: "0" }), row({ receipt: {}, amount_stroops: null }), null, "row"])
    assert.equal(storedGift(bad, routeOf), null, JSON.stringify(bad));
  assert.equal(storedTip({ asset: "EUR", amount_units: "1", confirmed_at: "2026-12-10T03:00:00Z" }), null);
  assert.deepEqual(storedTip({ asset: "USDC", amount_units: "5000000", confirmed_at: "2026-12-10T03:00:00Z" }),
    { asset: "USDC", units: "5000000", at: "2026-12-10T03:00:00Z" });
});

test("totals: USDC and XLM apart, this month in the reader's month, causes counted once, tips in USDC", () => {
  const gifts = [
    { route: "v3-1", asset: "USDC" as const, units: "865000000", at: "2026-09-20T10:00:00.000Z" },
    { route: "v3-1", asset: "USDC" as const, units: "120000000", at: "2026-12-02T10:00:00.000Z" },
    { route: "v2-4", asset: "XLM" as const, units: "50000000", at: "2026-12-03T10:00:00.000Z" },
  ];
  const tips = [{ asset: "USDC" as const, units: "30000000", at: "2026-12-05T10:00:00.000Z" }, { asset: "XLM" as const, units: "9", at: "2026-12-05T10:00:00.000Z" }];
  assert.deepEqual(givingSummary(gifts, tips, new Date("2026-12-14T12:00:00")), {
    usdcUnits: "985000000", xlmStroops: "50000000", causes: 2, since: "2026-09-20T10:00:00.000Z", monthUsdcUnits: "120000000", tipsUsdcUnits: "30000000",
  });
  assert.deepEqual(givingSummary([], [], new Date()), { usdcUnits: "0", xlmStroops: "0", causes: 0, since: null, monthUsdcUnits: "0", tipsUsdcUnits: "0" });
});

test("every You profile phrase is translated (only proper names stay English)", () => {
  const shared = new Set(["Stellar Testnet", "Followers", "Public view"]);
  for (const [phrase, row] of Object.entries(YOU_COPY)) {
    assert.equal(row.length, 3, phrase);
    row.forEach((text, index) => {
      assert.ok(text.trim(), `${phrase} [${index}]`);
      if (!shared.has(phrase)) assert.notEqual(text, phrase, `${["tl", "id", "vi"][index]}: ${phrase}`);
      for (const hole of phrase.match(/\{\w+\}/g) ?? []) assert.ok(text.includes(hole), `${phrase} [${index}] keeps ${hole}`);
    });
  }
});

test("You is a profile: header, centered card, counts and Your giving; the rows stay at /settings and in the panel", () => {
  const page = readFileSync(new URL("../app/you/page.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../app/settings/page.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/SettingsPanel.tsx", import.meta.url), "utf8");
  assert.match(page, /<SettingsScreen version=\{appVersion\(\)\} view="profile" header=\{<YouHeader \/>\} \/>/);
  assert.match(settings, /<SettingsScreen version=\{appVersion\(\)\} \/>/, "/settings keeps every row");
  assert.match(panel, /<SettingsScreen inPanel \/>/, "the panel keeps every row");
  assert.match(screen, /\{profileView \? null : <>\n\s+\{\/\* Salapi app first/, "the profile view draws no settings rows");
  assert.match(screen, /profileView && accountRows \? <YouProfileExtras/);
  assert.match(screen, /profileView && accountRows \? <YourGiving/);
  // The screen never imports the panel (the panel shows the screen): the header that opens it is its own module.
  assert.doesNotMatch(screen, /SettingsPanel/);
  const header = readFileSync(new URL("../components/YouHeader.tsx", import.meta.url), "utf8");
  assert.match(header, /<SettingsPanel open=\{open\}/);
});

test("public giving is off unless the owner turned it on, and the switch asks before it goes public", () => {
  const server = readFileSync(new URL("../lib/server/youProfile.ts", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../components/YouProfile.tsx", import.meta.url), "utf8");
  assert.match(server, /if \(user\.app_metadata\?\.salapi_show_giving !== true\) return null;/);
  assert.match(server, /showGiving: user\.app_metadata\?\.salapi_show_giving === true/);
  assert.match(server, /if \(!user \|\| user\.id !== expectedOwner/, "only the signed-in owner can change it");
  assert.match(ui, /onClick=\{\(\) => showGiving \? void save\(false\) : setAsking\(true\)\}/, "on asks first (Y3); off does not");
});
