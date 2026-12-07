import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { countLandingDonors, summarizeLandingCauses, type LandingStatsCause } from "../lib/landing-stats.ts";

const V1 = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const V2 = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const wallet = (letter: string) => `G${letter.repeat(55)}`;
const cause = (contractId: string, id: string, creator: string, total: string, donorCount = 0): LandingStatsCause =>
  ({ contractId, id, creatorWallet: wallet(creator), total, donorCount });

test("the landing counts public causes, distinct organizers and the exact stroops they raised", () => {
  const summary = summarizeLandingCauses([
    cause(V1, "3", "A", "1000000000", 2),
    cause(V2, "3", "A", "25000000", 1), // the same number on another contract is another cause
    cause(V2, "4", "B", "99999999999999999999", 5),
    cause(V2, "4", "B", "99999999999999999999", 5), // a repeated row is counted once
  ]);
  assert.equal(summary.causes, 3);
  assert.equal(summary.organizers, 2);
  assert.equal(summary.raisedStroops, (1_000_000_000n + 25_000_000n + 99_999_999_999_999_999_999n).toString());
  assert.equal(summary.causeDonorFloor, 5);
  assert.deepEqual(summarizeLandingCauses([]), { organizers: 0, causes: 0, raisedStroops: "0", causeDonorFloor: 0 });
});

test("a malformed cause stops the count instead of becoming a figure", () => {
  assert.throws(() => summarizeLandingCauses([cause(V2, "1", "A", "12.5")]));
  assert.throws(() => summarizeLandingCauses([{ ...cause(V2, "1", "A", "1"), creatorWallet: "not-a-wallet" }]));
  assert.throws(() => summarizeLandingCauses([cause(V2, "1", "A", "1", -1)]));
});

test("donors are distinct wallets that gave to a public cause, never fewer than one cause's own count", () => {
  const causes = [cause(V1, "3", "A", "10"), cause(V2, "4", "B", "10")];
  const donations = [
    { contractId: V1, campaignId: "3", wallet: wallet("C") },
    { contractId: V2, campaignId: "4", wallet: wallet("C") }, // one person, two causes: one donor
    { contractId: V2, campaignId: "4", wallet: wallet("D") },
    { contractId: V2, campaignId: "9", wallet: wallet("E") }, // an unlisted or unpublished cause is not counted
    { contractId: V1, campaignId: "4", wallet: wallet("F") }, // the wrong contract is not counted
    { contractId: V2, campaignId: "4", wallet: "bad" },
  ];
  assert.equal(countLandingDonors(causes, donations, 1), 2);
  assert.equal(countLandingDonors(causes, donations, 4), 4);
  assert.equal(countLandingDonors(causes, [], 0), 0);
});

test("the landing reads its figures from the public route and never ships sample numbers", () => {
  const route = readFileSync(new URL("../app/api/public/landing-stats/route.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  assert.match(route, /readLandingStats/);
  assert.match(route, /every\(value => value === null\)[^]*status: 503[^]*no-store/);
  assert.match(route, /s-maxage=300/);
  // Both catalogs, as "See all" lists them (browse scope); the catalogs themselves leave unlisted causes out.
  assert.match(server, /publicCauseV1Catalog\(before, true\)/);
  assert.match(server, /publicCauseV2Catalog\(offset, true, deployment\)/);
  assert.match(server, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)/);
  assert.match(server, /if \(isLocalPreview\) return null;/);
});

test("a USDC cause's units are counted apart and never added to the XLM figure; XLM-only counts read as before", () => {
  const V3 = "CAJB74NEZWTK5HIDNXIY3R5CCSZQ74IPWRCESQMK2BZCC7JUOV35TLBH";
  const xlmOnly = summarizeLandingCauses([cause(V1, "3", "A", "1000000000", 2), cause(V2, "3", "B", "25000000", 1)]);
  assert.deepEqual(Object.keys(xlmOnly).sort(), ["causeDonorFloor", "causes", "organizers", "raisedStroops"]);
  const mixed = summarizeLandingCauses([cause(V2, "3", "A", "25000000", 1), { ...cause(V3, "3", "C", "20000000", 1), asset: "USDC" }]);
  assert.equal(mixed.raisedStroops, "25000000");
  assert.equal(mixed.raisedUsdcUnits, "20000000");
  assert.equal(mixed.causes, 2);
  assert.equal(mixed.organizers, 2);
});

test("once the phase is `default` the landing's raised figure is USDC, never XLM; phase only [C8]", () => {
  const server = readFileSync(new URL("../lib/server/landingStats.ts", import.meta.url), "utf8");
  const js = readFileSync(new URL("../public/landing/landing.js", import.meta.url), "utf8");
  assert.match(server, /if \(usdcListedPublicly\(\)\)\n\s+return \{ organizers: summary\.organizers, causes: summary\.causes, raisedStroops: null, raisedUsdcUnits: summary\.raisedUsdcUnits \?\? "0", donors \};/);
  assert.doesNotMatch(server, /usdcForUser/);
  // The USDC catalog joins only when listed (phase), so `off` and `preview` count exactly what they did.
  assert.match(server, /filter\(deployment => deployment\.wasm === 2 && causeDeploymentListed\(deployment\)\)/);
  assert.match(server, /\.\.\.\(deployment\.asset === "USDC" \? \{ asset: "USDC" as const \} : \{\}\)/);
  // The landing prefers the USDC figure and writes it as dollars; the XLM figure remains for `off`.
  const usdFigure = new Function(`const root = { lang: "en" }; ${js.match(/function numberLocale\(\) \{[^\n]+\}/)![0]}
    ${js.match(/function usdFigure\(units\) \{[^]*?\n {2}\}/)![0]} return usdFigure;`)() as (units: string) => string;
  assert.equal(usdFigure("20000000"), "$2");
  assert.equal(usdFigure("125000000"), "$12.50");
  assert.equal(usdFigure("12345670000000"), "$1,234,567");
  assert.match(js, /raised: typeof stats\.raisedUsdcUnits === "string" && UNITS\.test\(stats\.raisedUsdcUnits\) \? usdFigure\(stats\.raisedUsdcUnits\)\n\s+: typeof stats\.raisedStroops === "string"/);
});
