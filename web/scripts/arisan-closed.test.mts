import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { ARISAN_CLOSED_HOME, arisanAvailability, closedArisanRoute } from "../lib/arisan-availability.ts";
import { learnGuidesCopy } from "../lib/i18n/learn-guides.ts";
import { legalPage } from "../lib/i18n/legal.ts";

// Owner decision, 3 Dec 2026: Arisan is closed to new rooms in production
// ("close new, keep existing rooms"). Local preview keeps everything.
const CLOSED = ["arisan/page.tsx", "arisan/new/page.tsx", "arisan/join/page.tsx", "arisan/upfront/page.tsx",
  "arisan/funding/page.tsx", "arisan/scheduled/page.tsx", "vaults/page.tsx", "vaults/room/page.tsx", "vaults/join/page.tsx",
  "vaults/empty/page.tsx", "vaults/sample/[[...parts]]/page.tsx", "paluwagan/page.tsx"];
const KEPT = ["arisan/[id]/page.tsx", "arisan/funding/[id]/page.tsx", "arisan/scheduled/[id]/page.tsx"];

class Redirect extends Error { to: string; constructor(to: string) { super(`redirect ${to}`); this.to = to; } }

/** Run a route page with isolated imports; report where it redirects, or that it rendered. */
async function visit(page: string, closed: boolean, params: Record<string, unknown> = { id: "7", parts: ["state", "countdown"] }) {
  const source = readFileSync(new URL(`../app/${page}`, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports: { default?: (props: unknown) => unknown } = {};
  const reads: string[] = [];
  runInNewContext(code, { exports, Promise, URLSearchParams, require(name: string) {
    if (name === "next/navigation") return { redirect: (to: string) => { throw new Redirect(to); }, notFound: () => { throw new Error("not found"); } };
    if (name === "@/lib/arisan-availability") return arisanAvailability(closed);
    if (name === "@/lib/local-preview") return { isLocalPreview: !closed };
    if (name === "@/lib/supabase/env") return { supabaseConfigured: () => { reads.push("auth"); return false; } };
    if (name === "@/lib/server/userWallet") return { currentUserId: async () => { reads.push("auth"); return null; } };
    if (name === "react/jsx-runtime") return { jsx: () => "rendered", jsxs: () => "rendered", Fragment: "Fragment" };
    // Screens are stand-ins: a closed route must leave before rendering any of them.
    return new Proxy({}, { get: (_target, key) => key === "__esModule" ? true : "Screen" });
  } });
  try {
    await exports.default!({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });
    return { to: null, reads };
  } catch (error) {
    if (error instanceof Redirect) return { to: error.to, reads };
    throw error;
  }
}

test("production sends the Arisan list and every way to create or join a room Home, before any form", async () => {
  for (const page of CLOSED) {
    const result = await visit(page, true);
    assert.equal(result.to, ARISAN_CLOSED_HOME, `${page} redirects Home`);
    assert.deepEqual(result.reads, [], `${page} leaves before reading the session or rendering`);
  }
  assert.equal(ARISAN_CLOSED_HOME, "/app");
});

test("existing room pages stay reachable for their members in production", async () => {
  for (const page of KEPT) assert.equal((await visit(page, true)).to, null, `${page} renders`);
  // The /vaults/rooms/:id alias still opens the room; only its "joined" shortcut avoided the closed list.
  assert.equal((await visit("vaults/rooms/[id]/page.tsx", true, { id: "12" })).to, "/arisan/12");
  assert.equal((await visit("vaults/rooms/[id]/page.tsx", true, { id: "joined" })).to, ARISAN_CLOSED_HOME);
});

test("local preview keeps every Arisan route", async () => {
  for (const page of ["arisan/page.tsx", "arisan/funding/page.tsx", "arisan/scheduled/page.tsx", "vaults/page.tsx", "vaults/empty/page.tsx", "paluwagan/page.tsx"])
    assert.equal((await visit(page, false)).to, null, `${page} renders in local preview`);
  assert.equal((await visit("vaults/rooms/[id]/page.tsx", false, { id: "joined" })).to, "/arisan");
});

test("the closed-route list names the list and the create/join routes, never a room page", () => {
  for (const path of ["/arisan", "/arisan/", "/arisan/new", "/arisan/join?code=FAM234", "/arisan/upfront", "/arisan/preview",
    "/arisan/funding", "/arisan/scheduled", "/vaults", "/vaults/room", "/vaults/join", "/vaults/empty", "/vaults/sample",
    "/vaults/sample/state/countdown", "/paluwagan"]) assert.equal(closedArisanRoute(path, true), true, path);
  for (const path of ["/arisan/12", "/arisan/funding/3", "/arisan/scheduled/4", "/vaults/rooms/9", "/vault", "/vault?tab=activity", "/app"])
    assert.equal(closedArisanRoute(path, true), false, path);
  assert.equal(closedArisanRoute("/arisan", false), false, "local preview keeps the list");
});

// Owner, 17 Dec 2026: Home drops the Arisan tile (it read Coming soon since 3 Dec) and its toast, in production and in
// local preview alike; the closed routes above still send anyone who types them to the right place.
test("Home has no Arisan tile, Coming soon or otherwise", () => {
  const home = readFileSync(new URL("../components/screens/PrototypeHomeScreen.tsx", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../lib/i18n/revamp-home.ts", import.meta.url), "utf8");
  assert.doesNotMatch(home, /arisan-coming-soon|showArisanComingSoon|copy\("Arisan"\)|href="\/vaults"|arisanClosed/);
  assert.doesNotMatch(copy, /"Arisan is coming soon"/);
});

test("existing rooms drop links to the closed list and to new rooms, and other entry points go quiet", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const room = read("../components/screens/ArisanRoomScreen.tsx");
  assert.match(room, /useGoBack\(arisanHref\("\/arisan"\)\)/);
  assert.match(room, /router\.replace\(arisanHref\("\/arisan"\)\)/);
  assert.match(room, /\{arisanClosed \? null : <><Link href="\/arisan\/new">\{roomCopy\.newCycle\}<\/Link><Link href="\/arisan">\{roomCopy\.allRooms\}<\/Link><\/>\}<Link href="\/app">/);
  assert.match(read("../components/screens/ArisanFundingScreen.tsx"), /useGoBack\(arisanHref\(roomId \? basePath : "\/arisan"\)\)/);
  assert.match(read("../components/MarketingAside.tsx"), /\{arisanClosed \? null : <Link href="\/arisan">Save together/);
  assert.match(read("../components/Wallet.tsx"), /href=\{arisanHref\("\/vaults"\)\}/);
  assert.match(read("../components/screens/PrototypeLearnScreen.tsx"), /guide\.href && guide\.link && !closedArisanRoute\(guide\.href\)/);
  assert.match(read("../components/screens/LearnArticleScreen.tsx"), /\{closedArisanRoute\(CTA_ROUTE\[topic\]\) \? null : <LearnCTA/);
  // /docs (10 Dec 2026) states the closure and links no Arisan list.
  assert.doesNotMatch(read("../components/screens/DocsScreen.tsx"), /href="\/arisan/);
  assert.match(read("../lib/i18n/docs.ts"), /Arisan is closed to new rooms/);
  const dictionaries = read("../lib/i18n/dictionaries.ts");
  assert.equal((dictionaries.match(/    closedNotice: "/g) ?? []).length, 4, "EN/TL/ID/VI closed notice");
});

test("Learn and Terms never offer Arisan as something to join, in any language", () => {
  // 22 Dec 2026: Learn still had "How does Arisan work?" with a link that goes Home, and Terms opened with joining a pool.
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const { guides } = learnGuidesCopy(locale);
    assert.equal(guides.length, learnGuidesCopy("en").guides.length, locale);
    assert.doesNotMatch(JSON.stringify(guides), /arisan/i, locale);
    for (const { href } of guides) assert.equal(href ? closedArisanRoute(href) : false, false, `${locale} ${href}`);
    const terms = legalPage(locale, "terms").sections;
    assert.doesNotMatch(terms[0].paragraphs[0], /arisan/i, locale);
    assert.equal(terms.flatMap(section => section.paragraphs).filter(line => /arisan/i.test(line)).length, 1, `${locale}: one line, that it is closed`);
  }
});
