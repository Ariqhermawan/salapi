import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { previewPledgeAllocation } from "../lib/circles/pledge-allocation.ts";
import type { Circle, CircleCategory } from "../lib/circles/types.ts";
import type { CircleOrganizer } from "../lib/circles/organizers.ts";
import { CAUSES_CATALOG_PATH } from "../lib/campaign-discovery.ts";
import { parseCauseViewState } from "../lib/home-circles.ts";

// Evaluate only known pure fixture/helper modules. Normal Next imports are
// extensionless, so transpiling avoids changing production import conventions
// merely to satisfy Node's strip-types resolver. No server/browser is started.
const cache = new Map<string, Record<string, unknown>>();
function module(path: string): Record<string, unknown> {
  const cached = cache.get(path);
  if (cached) return cached;
  const output = {} as Record<string, unknown>;
  cache.set(path, output);
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, {
    exports: output,
    require(name: string) {
      if (name === "./organizers") return module("../lib/circles/organizers.ts");
      if (name === "./types") return module("../lib/circles/types.ts");
      if (name === "@/lib/ui/currency") return module("../lib/ui/currency.ts");
      throw new Error(`Unexpected fixture dependency: ${name}`);
    },
  });
  return output;
}
const catalog = module("../lib/circles/seed.ts") as {
  SEED_CIRCLES: Circle[];
  COMPLETED_CIRCLES: Circle[];
  getCircle(id: string): Circle | undefined;
};
const profiles = module("../lib/circles/organizers.ts") as {
  ORGANIZERS: CircleOrganizer[];
  getOrganizer(id: string): CircleOrganizer | undefined;
  getOrganizerForCircle(circle: Pick<Circle, "organizerId" | "organizer" | "organizerLocation">): CircleOrganizer | undefined;
};
const allowance = module("../lib/circles/allowance.ts") as {
  KYC_TIER_CEILING: Record<number, number>;
};
const { SEED_CIRCLES, COMPLETED_CIRCLES, getCircle } = catalog;
const { ORGANIZERS, getOrganizer, getOrganizerForCircle } = profiles;
const all = [...SEED_CIRCLES, ...COMPLETED_CIRCLES];
const categories: CircleCategory[] = ["disaster", "medical", "education", "community", "family", "creator", "animals", "care", "volunteer"];

test("each sector keeps three base causes from three distinct organizers; monthly causes reuse an existing organizer", () => {
  assert.equal(SEED_CIRCLES.length, 29);
  assert.equal(new Set(SEED_CIRCLES.map(circle => circle.category)).size, 9);
  const monthly = SEED_CIRCLES.filter(circle => circle.id.endsWith("-monthly"));
  assert.equal(monthly.map(circle => `${circle.id}:${circle.category}:${circle.organizerId}`).join(","),
    "road-rescue-monthly:animals:paws-home,nek-ijah-monthly:care:ruang-peduli");
  for (const category of categories) {
    const causes = SEED_CIRCLES.filter(circle => circle.category === category);
    const base = causes.filter(circle => !circle.id.endsWith("-monthly"));
    assert.equal(base.length, 3, category);
    assert.equal(new Set(base.map(circle => circle.organizerId)).size, 3, category);
    assert.ok(causes.filter(circle => circle.id.endsWith("-monthly")).every(circle => base.some(item => item.organizerId === circle.organizerId)), category);
    assert.ok(causes.every(circle => circle.status === "funding"));
  }
});

test("the six original IDs retain their canonical PHP raised and target amounts", () => {
  const original = {
    "tino-relief": [184500, 250000], "ate-mei-dialysis": [62300, 180000],
    "arisan-banjir-jakarta": [96750, 200000], "barangay-library": [38900, 150000],
    "ofw-family-tuition": [47200, 75000], "creator-baybayin": [24400, 60000],
  };
  for (const [id, [raised, target]] of Object.entries(original)) {
    const circle = getCircle(id)!;
    assert.equal(circle.pesoRaised, raised, id);
    assert.equal(circle.pesoTarget, target, id);
    assert.equal(circle.status, "funding");
  }
  assert.equal(getCircle("creator-baybayin")!.allowance!.tier, 2);
});

test("nine fictional organizer profiles each have active causes and exactly three completed histories", () => {
  assert.equal(ORGANIZERS.length, 9);
  assert.equal(new Set(ORGANIZERS.map(profile => profile.id)).size, 9);
  assert.equal(ORGANIZERS.filter(profile => profile.kind === "individual").length, 4);
  assert.equal(ORGANIZERS.filter(profile => profile.kind === "ngo").length, 5);
  assert.equal(COMPLETED_CIRCLES.length, 27);
  for (const profile of ORGANIZERS) {
    assert.match(profile.bio, /fictional/i);
    assert.ok(SEED_CIRCLES.some(circle => circle.organizerId === profile.id));
    assert.equal(profile.historyIds.length, 3, profile.id);
    assert.equal(new Set(profile.historyIds).size, 3);
    assert.equal(COMPLETED_CIRCLES.filter(circle => circle.organizerId === profile.id).length, 3);
    for (const id of profile.historyIds) {
      const history = getCircle(id)!;
      assert.ok(history, id);
      assert.equal(history.organizerId, profile.id);
      assert.equal(history.status, "completed");
      assert.match(history.completedOn!, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(history.daysRemaining, 0);
    }
  }
});

test("all 56 IDs resolve without collisions and organizer lookup preserves legacy circles", () => {
  assert.equal(all.length, 56);
  assert.equal(new Set(all.map(circle => circle.id)).size, 56);
  for (const circle of all) {
    assert.equal(getCircle(circle.id), circle);
    const organizer = getOrganizer(circle.organizerId!)!;
    assert.equal(getOrganizerForCircle(circle), organizer);
    assert.equal(circle.organizer, organizer.name);
    assert.equal(circle.organizerLocation, organizer.location);
    assert.equal(getOrganizerForCircle({ organizer: circle.organizer, organizerLocation: circle.organizerLocation }), organizer);
  }
  assert.equal(getCircle("not-a-demo-cause"), undefined);
  assert.equal(getOrganizer("not-a-demo-organizer"), undefined);
});

test("synthetic reviews link only to the reviewer's organizer's completed examples and aggregate coherently", () => {
  const reviewIds = new Set<string>();
  for (const profile of ORGANIZERS) {
    assert.ok(profile.rating >= 1 && profile.rating <= 5);
    assert.ok(profile.reviews.length >= 3);
    assert.equal(profile.reviewCount, profile.reviews.length);
    let total = 0;
    for (const review of profile.reviews) {
      assert.equal(reviewIds.has(review.id), false);
      reviewIds.add(review.id);
      assert.ok(review.score >= 1 && review.score <= 5);
      assert.match(review.body, /synthetic demo review/i);
      assert.match(review.reviewer, /example/i);
      const cause = getCircle(review.causeId)!;
      assert.ok(cause);
      assert.equal(cause.status, "completed");
      assert.equal(cause.organizerId, profile.id);
      assert.ok(profile.historyIds.includes(cause.id));
      assert.ok(review.date >= cause.completedOn!);
      total += review.score;
    }
    assert.equal(profile.rating, Math.round(total / profile.reviews.length * 10) / 10);
    assert.equal(Object.keys(profile).some(key => /wallet|email|secret|address/i.test(key)), false);
  }
});

test("all configured organizer allocations respect the mock tier and conserve the pledge without extra fees", () => {
  const percentages = new Set<number>();
  for (const circle of all) {
    const config = circle.allowance!;
    percentages.add(config.percentage);
    assert.ok(config.percentage >= 0 && config.percentage <= allowance.KYC_TIER_CEILING[config.tier]);
    assert.equal(config.organizerName, circle.organizer);
    assert.equal(config.proofRequired, config.percentage > 0);
    assert.equal(config.escrowed, config.percentage > 0);
    for (const currency of ["en", "tl", "id", "vi"] as const) {
      const pledge = previewPledgeAllocation(currency === "id" || currency === "vi" ? "100000" : "100.01", currency, config.percentage)!;
      assert.equal(pledge.beneficiaryPct + pledge.organizerPct, 100);
      assert.equal(pledge.beneficiaryMinor + pledge.organizerMinor, pledge.totalMinor);
    }
    assert.equal(Object.keys(config).some(key => /platform|fee/i.test(key)), false);
  }
  assert.deepEqual([...percentages].sort((a, b) => a - b), [0, 2, 3, 5, 7, 8, 10]);
});

test("each cause points to a unique generated cover with explicit fictional-image wording", () => {
  const paths = new Set<string>();
  for (const circle of all) {
    assert.equal(circle.coverImage, `/circles/generated/${circle.id}.png`);
    assert.equal(paths.has(circle.coverImage!), false);
    paths.add(circle.coverImage!);
    assert.match(circle.imageAlt!, /generated.*fictional.*not verified/i);
    assert.match(circle.summary!, /fictional example/i);
    assert.match(circle.story, /synthetic examples/);
    assert.doesNotMatch(circle.story, /every peso.*on-chain|keep more.*kitabisa|receipts.*build-award/i);
  }
  assert.equal(paths.size, 56);
});

test("each active and completed cause has dated milestone, spend and delivery updates marked as synthetic", () => {
  const updateIds = new Set<string>();
  for (const circle of all) {
    const updates = circle.updates!;
    assert.ok(updates.length >= 3);
    assert.equal(new Set(updates.map(update => update.kind)).size, 3);
    let previousDate = "";
    for (const [index, update] of updates.entries()) {
      assert.equal(updateIds.has(update.id), false);
      updateIds.add(update.id);
      assert.match(update.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(Number.isFinite(Date.parse(update.date)));
      assert.ok(update.date >= previousDate);
      previousDate = update.date;
      assert.match(update.body, /fictional demo update/i);
      assert.match(update.proofLabel!, /synthetic|generated/i);
      assert.equal(update.image, circle.gallery![index].src);
      assert.doesNotMatch(update.body + update.proofLabel, /\b[a-f0-9]{64}\b/i);
      if (update.kind === "spend") {
        assert.ok(Number.isFinite(update.amountPHP));
        assert.ok(update.amountPHP! > 0 && update.amountPHP! <= circle.pesoRaised);
      }
    }
    if (circle.status === "completed") assert.equal(previousDate, circle.completedOn);
  }
  assert.equal(updateIds.size, 168);
});

test("all 56 causes have at least three distinct existing illustrative gallery photos", () => {
  for (const circle of all) {
    const gallery = circle.gallery!;
    assert.equal(gallery.length, 3, circle.id);
    assert.equal(new Set(gallery.map(photo => photo.src)).size, 3, circle.id);
    assert.equal(gallery[0].src, circle.coverImage);
    for (const photo of gallery) {
      assert.match(photo.src, /^\/circles\/generated\/[a-z0-9-]+\.png$/);
      assert.ok(existsSync(new URL("../public" + photo.src, import.meta.url)), photo.src);
      assert.match(photo.alt, /AI.generated|generated/i);
      assert.match(photo.alt, /fictional.*not verified|not verified/i);
      assert.match(photo.caption, /AI concept/i);
      assert.match(photo.caption, /not|fictional/i);
    }
    assert.equal(new Set(circle.updates!.map(update => update.image)).size, 3);
  }
  assert.ok(getCircle("tino-relief")!.gallery!.every(photo => /tino-relief/.test(photo.src)));
});

test("individual organizers have distinct illustrative portraits and NGOs have distinct example logos", () => {
  for (const profile of ORGANIZERS) {
    assert.ok(profile.avatarSrc);
    assert.ok(existsSync(new URL("../public" + profile.avatarSrc, import.meta.url)), profile.id);
    assert.match(profile.avatarAlt!, /illustrative.*fictional/i);
    if (profile.kind === "individual") assert.match(profile.avatarSrc!, /face-\d\.png$/);
    else {
      assert.match(profile.avatarSrc!, /organizers\/.+\.svg$/);
      const svg = readFileSync(new URL("../public" + profile.avatarSrc, import.meta.url), "utf8");
      assert.match(svg, /fictional/i);
      assert.doesNotMatch(svg, /<script|<foreignObject|https?:\/\/[^w]/i);
    }
  }
  assert.equal(new Set(ORGANIZERS.map(profile => profile.avatarSrc)).size, 9);
});

test("example donor feeds include named comments and anonymous records without leaked identity", () => {
  const donorIds = new Set<string>();
  for (const circle of all) {
    const donors = circle.donorExamples!;
    assert.equal(donors.length, 5, circle.id);
    assert.ok(donors.some(donor => donor.anonymous && donor.comment));
    assert.ok(donors.some(donor => !donor.anonymous && donor.comment && donor.avatarSrc));
    let previousTime = Infinity;
    for (const donor of donors) {
      assert.equal(donorIds.has(donor.id), false);
      donorIds.add(donor.id);
      assert.ok(Number.isFinite(donor.amountPesos) && donor.amountPesos > 0);
      const time = Date.parse(donor.createdAt);
      assert.ok(Number.isFinite(time) && time <= previousTime);
      previousTime = time;
      if (donor.comment) assert.match(donor.comment, /example comment/i);
      if (donor.anonymous) {
        assert.equal(donor.displayName, undefined);
        assert.equal(donor.avatarSrc, undefined);
      } else {
        assert.match(donor.displayName!, /example/i);
        assert.ok(existsSync(new URL("../public" + donor.avatarSrc, import.meta.url)));
      }
    }
    assert.ok(donors.length < circle.donorCount, "sample feed is not the full synthetic donor count");
  }
  assert.equal(donorIds.size, 280);
});

test("all displayed goals and synthetic totals are finite and statuses have coherent timelines", () => {
  for (const circle of all) {
    assert.ok(Number.isFinite(circle.pesoTarget) && circle.pesoTarget > 0);
    assert.ok(Number.isFinite(circle.pesoRaised) && circle.pesoRaised > 0);
    assert.ok(circle.pesoRaised <= circle.pesoTarget);
    assert.ok(Number.isInteger(circle.donorCount) && circle.donorCount >= 0);
    if (circle.status === "funding") {
      assert.ok(circle.daysRemaining > 0);
      assert.equal(circle.completedOn, undefined);
    } else {
      assert.equal(circle.pesoRaised, circle.pesoTarget);
      assert.ok(circle.completedOn! <= "2026-10-06");
    }
    assert.ok(circle.recentDonations.every(entry => /example/i.test(entry.donorLabel) && /fictional/i.test(entry.note!)));
  }
});

// Owner decision, 2 Dec 2026: the fictional catalog is closed in production.
// Every /circles page redirects to the live Cause catalog before reading a
// slug, so unknown slugs redirect too; local preview keeps the example screens.
type PageElement = { type: unknown; props: Record<string, unknown> };
class PageRedirect extends Error { path: string; constructor(path: string) { super(`redirect ${path}`); this.path = path; } }
class PageNotFound extends Error {}
type ArchiveMapping = { circleId: string; campaignId: string };
function circlesPage(path: string, preview: boolean, lookups: string[], mappings: ArchiveMapping[] | Error = []) {
  const transpile = (file: string, jsx: boolean) => ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
  }).outputText;
  const navigation = {
    redirect(target: string): never { throw new PageRedirect(target); },
    notFound(): never { throw new PageNotFound("not found"); },
  };
  const closed = {} as Record<string, unknown>;
  runInNewContext(transpile("../app/circles/closed.ts", false), { exports: closed, require(name: string) {
    if (name === "next/navigation") return navigation;
    if (name === "@/lib/campaign-discovery") return { CAUSES_CATALOG_PATH };
    if (name === "@/lib/local-preview") return { isLocalPreview: preview };
    if (name === "@/lib/circles/testnet") return { canonicalCircleTestnetSlug: (slug: unknown) =>
      typeof slug === "string" && SEED_CIRCLES.some(circle => circle.id === slug) ? slug : null };
    if (name === "@/lib/server/circlesTestnet") return { async readCircleDiscoveryMappings() {
      if (mappings instanceof Error) throw mappings;
      return mappings;
    } };
    throw new Error(`Unexpected closure dependency: ${name}`);
  } });
  const exports = {} as { default(props: unknown): PageElement | Promise<PageElement> };
  runInNewContext(transpile(path, true), { exports, require(name: string) {
    if (name === "react/jsx-runtime") return { jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }) };
    if (name === "next/navigation") return navigation;
    if (name === "@/app/circles/closed") return closed;
    if (name === "@/lib/circles/seed") return { SEED_CIRCLES, getCircle(id: string) { lookups.push(id); return getCircle(id); } };
    if (name === "@/lib/circles/organizers") return { getOrganizerForCircle };
    if (name.startsWith("@/components/screens/")) return { default: name.slice("@/components/screens/".length) };
    throw new Error(`Unexpected Circles page dependency: ${name}`);
  } });
  return exports.default;
}
const CIRCLES_PAGES = [
  { path: "../app/circles/page.tsx", screen: "CirclesDiscoverScreen" },
  { path: "../app/circles/create/page.tsx", screen: "CirclesCreateScreen" },
  { path: "../app/circles/supported/page.tsx", screen: "SupportedCirclesScreen" },
  { path: "../app/circles/[id]/page.tsx", screen: "CircleDetailScreen", slug: true },
  { path: "../app/circles/[id]/donate/page.tsx", screen: "CirclesDonateScreen", slug: true },
  { path: "../app/circles/[id]/manage/page.tsx", screen: "CircleManageScreen", slug: true },
  { path: "../app/circles/[id]/organizer/page.tsx", screen: "CirclesOrganizerScreen", slug: true },
];
const pageProps = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });

test("outside local preview every Circles page redirects to /causes before reading the catalog", async () => {
  assert.equal(CAUSES_CATALOG_PATH, "/causes");
  for (const page of CIRCLES_PAGES) for (const id of ["tino-relief", "cats-recovery", "not-a-real-cause"]) {
    const lookups: string[] = [];
    const render = circlesPage(page.path, false, lookups);
    await assert.rejects(async () => render(pageProps(id)),
      (error: unknown) => error instanceof PageRedirect && error.path === "/causes", page.path);
    assert.deepEqual(lookups, [], `${page.path} must not read a fictional cause before redirecting`);
  }
});

test("outside local preview a slug linked to a D4 campaign opens that campaign, never the fictional page", async () => {
  // Donors with Testnet XLM in that D4 escrow must still reach the campaign to claim a refund.
  const mappings = [{ circleId: "tino-relief", campaignId: "7" }, { circleId: "cats-recovery", campaignId: "12" }];
  for (const page of CIRCLES_PAGES.filter(page => page.slug)) {
    for (const [id, target] of [["tino-relief", "/campaigns?id=7"], ["cats-recovery", "/campaigns?id=12"],
      ["ate-mei-dialysis", "/causes"], ["not-a-real-cause", "/causes"], ["../../settings", "/causes"]] as const) {
      const lookups: string[] = [];
      await assert.rejects(async () => circlesPage(page.path, false, lookups, mappings)(pageProps(id)),
        (error: unknown) => error instanceof PageRedirect && error.path === target, `${page.path} ${id}`);
      assert.deepEqual(lookups, [], `${page.path} must not read a fictional cause before redirecting`);
    }
    // A failed or malformed mapping read falls back to the live catalog.
    for (const broken of [new Error("mapping read failed"), [{ circleId: "tino-relief", campaignId: "07&next=evil" }]]) {
      await assert.rejects(async () => circlesPage(page.path, false, [], broken)(pageProps("tino-relief")),
        (error: unknown) => error instanceof PageRedirect && error.path === "/causes", page.path);
    }
  }
  // The catalog-level routes never resolve a slug.
  for (const page of CIRCLES_PAGES.filter(page => !page.slug)) {
    await assert.rejects(async () => circlesPage(page.path, false, [], mappings)(pageProps("tino-relief")),
      (error: unknown) => error instanceof PageRedirect && error.path === "/causes", page.path);
  }
});

test("local preview keeps every Circles example screen and its 404 for unknown slugs", async () => {
  for (const page of CIRCLES_PAGES) {
    const lookups: string[] = [];
    const render = circlesPage(page.path, true, lookups);
    const tree = await render(pageProps("tino-relief"));
    assert.equal(tree.type, page.screen, page.path);
    if (!page.slug) continue;
    assert.equal((tree.props.circle as Circle).id, "tino-relief");
    await assert.rejects(async () => render(pageProps("not-a-real-cause")), PageNotFound, page.path);
    assert.equal(lookups[0], "tino-relief");
    assert.equal(lookups.at(-1), "not-a-real-cause");
  }
});

test("saved list state accepts only bounded discovery fields and ignores corrupt or financial values", () => {
  const neutral = { category: "all", index: 0, sort: "all" };
  for (const snapshot of ["", "{", "null", "[]", JSON.stringify("animals"), " ".repeat(2049)]) assert.deepEqual(parseCauseViewState(snapshot), neutral);
  assert.deepEqual(parseCauseViewState(JSON.stringify({ category: "animals", index: 1, sort: "closeToGoal", balance: 999, kyc: true })), { category: "animals", index: 1, sort: "closeToGoal" });
  assert.deepEqual(parseCauseViewState(JSON.stringify({ category: "__proto__", index: -1, sort: "<script>" })), neutral);
  assert.deepEqual(parseCauseViewState(JSON.stringify({ category: "medical", index: 1.5 })), { category: "medical", index: 0, sort: "all" });
  assert.deepEqual(parseCauseViewState(JSON.stringify({ category: "all", index: 1026 })), { category: "all", index: 1026, sort: "all" });
  for (const index of [1027, Number.MAX_SAFE_INTEGER, -1, "29", null]) assert.deepEqual(parseCauseViewState(JSON.stringify({ category: "all", index })), neutral);
});
