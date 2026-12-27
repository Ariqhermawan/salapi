import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";

// Owner, 27 Dec 2026: another person's photo and name in Activity, in comments and in donor lists open their profile.
const draw = (handle: string | null | undefined, locale = "en") => {
  const { default: PersonLink } = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale }) } } })<typeof import("../components/ui/PersonLink.tsx")>("@/components/ui/PersonLink");
  return renderToStaticMarkup(React.createElement(PersonLink, { handle, photo: 52 }));
};

test("a @username opens that person's profile, said in the app's language", () => {
  for (const [locale, said] of Object.entries({ en: "Open @ana_reyes&#x27;s profile", tl: "Buksan ang profile ni @ana_reyes", id: "Buka profil @ana_reyes", vi: "Mở hồ sơ của @ana_reyes" }))
    for (const handle of ["ana_reyes", "@ana_reyes"]) {
      const html = draw(handle, locale);
      assert.match(html, /href="\/organizer\/ana_reyes"/);
      assert.ok(html.includes(`aria-label="${said}"`), html);
    }
});

test("nobody without a @username to show has a link, or any markup that says so", () => {
  for (const nobody of [null, undefined, "", "Anonymous", "Stellar wallet", "Salapi", "GDWYDM…U3RRB72", "G".padEnd(56, "A"), "ab", "../settings", "a b c"]) assert.equal(draw(nobody), "", String(nobody));
});

// A new list of people is written as the ones before it: `{row.donor ?? t("Anonymous")}`. Each such name is a link unless
// it is listed here with its reason.
const OWN_NAME: Record<string, string> = { "components/organizer/TipThanks.tsx": "the viewer's own name on their tip" };
const files = (readdirSync("components", { recursive: true }) as string[]).map(file => `components/${file.replaceAll("\\", "/")}`).filter(file => file.endsWith(".tsx"));

test("every place that writes a person's name, or Anonymous, has their link beside it", () => {
  const places = files.flatMap(file => [...readFileSync(file, "utf8").matchAll(/\{[\w.]+ \?\? \w+\("Anonymous"\)\}/g)].map(match => ({ file, at: match.index, name: match[0] })));
  const known = places.filter(place => !OWN_NAME[place.file]);
  assert.ok(known.length >= 6, `found ${known.length} places: the pattern no longer reads the app`);
  for (const { file, at, name } of known) {
    const source = readFileSync(file, "utf8"), next = source.slice(at + name.length).search(/\{[\w.]+ \?\? \w+\("Anonymous"\)\}/);
    // Up to the next such name, and never further than one row's own markup.
    const row = source.slice(at, at + name.length + Math.min(next < 0 ? Infinity : next, 2400));
    assert.match(row, /<PersonLink /, `${file}: ${name} is a person who cannot be opened (components/ui/PersonLink.tsx)`);
  }
});

test("Activity's rows, its receipts, tips and the popup's gifts link the person they picture", () => {
  const read = (file: string) => readFileSync(file, "utf8");
  const activity = read("components/screens/ActivityScreen.tsx");
  for (const row of ["function webItem(", "function phoneItem("]) assert.match(activity.slice(activity.indexOf(row)).split("\n  function ").slice(0, 2).join(""), /<PersonLink handle=\{personHandle\}/, row);
  // Never a cause, Salapi, or the viewer; an anonymous tipper has no identity to take a name from.
  assert.match(activity, /personHandle = kind === "transfer" && !purpose && !receipt\.grant && receipt\.counterparty !== address \? counterpartIdentity\?\.handle : null/);
  assert.match(activity, /counterpartIdentity = receipt\.counterparty && !hiddenTipper \?/);
  assert.match(read("components/screens/TransferActivityDetail.tsx"), /handle: kind === "transfer" && !context && !receipt\.grant && !hiddenTipper \? other\?\.handle : null/);
  for (const file of ["components/screens/TransferActivityDetail.tsx", "components/screens/ActivityReceiptSheet.tsx", "components/organizer/OrganizerTipsSection.tsx", "components/web/WebQuickStory.tsx", "components/CampaignDonorActivity.tsx", "components/cause-v5/DonateAfter.tsx", "components/screens/CauseV2DonationScreen.tsx"])
    assert.match(read(file), /<PersonLink handle=/, file);
});
