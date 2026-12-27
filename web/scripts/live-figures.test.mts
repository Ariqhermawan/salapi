// Owner (13 Dec 2026): the organizer page came in four steps (skeleton, letter avatar with Follow alone, Tip, then the
// photo, place and flag), Tip opened on the organizer's frame, a tab tap jumped back to the top, Home's LIVE strip
// pushed the picks down on a cold start after a break, and every figure should move as soon as money moves.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { catalogFreshQuery, catalogPageBody, catalogStale, noteLiveGift, readPastWarmCopies } from "../lib/catalog-fresh.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const storage = { getItem: () => null, setItem: () => {} };

test("a gift anywhere has this tab's catalog reads ask past the warm copies for a minute, in the fresh tag's shape", () => {
  const now = 1_800_000_000_000;
  assert.equal(catalogFreshQuery(storage, now), "");
  noteLiveGift("not a time", now);
  assert.equal(catalogFreshQuery(storage, now), "", "only a gift time marks");
  noteLiveGift(String(now - 2_000), now);
  const query = catalogFreshQuery(storage, now + 59_000);
  assert.match(query, /^&fresh=[a-f0-9]{8}$/, "the catalog route's own shape");
  assert.equal(catalogFreshQuery(storage, now + 60_000), "", "a minute later the warm copies answer again");
  assert.equal(catalogFreshQuery(storage, now - 1), "", "a clock set back marks nothing");
});

// Orchestrator's signed-in check of #489 (16 Dec 2026): a quiet site's first visitor got a catalog copy minutes old.
test("a first catalog read older than both warm windows is read once more past them, on Causes and Home", () => {
  const now = 1_800_000_000_000;
  const seconds = (ago: number) => String(Math.floor(now / 1000) - ago);
  assert.equal(catalogStale(seconds(100), now), false, "a warm answer (up to ~100 s old) stays fast");
  assert.equal(catalogStale(seconds(121), now), true);
  assert.equal(catalogStale("0", now), false, "an unlisted namespace's page");
  assert.equal(catalogStale("not a time", now), false);
  readPastWarmCopies(now);
  assert.match(catalogFreshQuery(storage, now + 1_000), /^&fresh=[a-f0-9]{8}$/);
  const causes = read("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(causes, /void refresh\(signal\)\.then\(now => \{\n\s*if \(!now \|\| !catalogStale\(now\) \|\| signal\.aborted\) return;\n\s*readPastWarmCopies\(\);\n\s*void refresh\(signal\)\.catch\(\(\) => \{\}\);/);
  assert.match(read("../app/page.tsx"), /void loadCatalog\(\)\.then\(now => \{ if \(now && catalogStale\(now\)\) \{ readPastWarmCopies\(\); void loadCatalog\(\); \} \}\);/);
});

// Phone audit, 25 Dec 2026: Home had just read the three lists past the warm copies, and the first Donate tap read them again
// from Stellar (1.6 s of placeholders instead of 0.3 s).
test("a page read past the warm copies serves the next screen too, until a new gift", async context => {
  const asked: string[] = [];
  let answer: (body: unknown) => void = () => {};
  context.mock.method(globalThis, "fetch", (address: string) => {
    asked.push(address);
    return new Promise(resolve => { answer = body => resolve({ ok: body !== null, json: async () => body }); });
  });
  const page = "/api/public/cause-campaign-v3/catalog?offset=0&scope=browse", stays = new AbortController().signal;
  const whole = { ok: true, page: { causes: [] } };
  readPastWarmCopies();
  // Donate opens while Home is still reading: Home stops waiting, and the read it started answers Donate.
  const home = new AbortController(), left = catalogPageBody(page, home.signal);
  home.abort(new Error("left"));
  await assert.rejects(left, /left/);
  const donate = catalogPageBody(page, stays);
  assert.equal(asked.length, 1, "Donate waits for the read Home started");
  answer(whole);
  assert.equal(await donate, whole);
  assert.equal(await catalogPageBody(page, stays), whole);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /&fresh=[a-f0-9]{8}$/);
  // A new gift asks again; a short list or a failure answers once and is not kept.
  noteLiveGift(String(Date.now() + 1));
  for (const body of [{ ok: true, partial: true }, null, whole]) {
    const read = catalogPageBody(page, stays);
    answer(body);
    assert.equal(await read, body);
  }
  assert.equal(asked.length, 4);
});

test("every live screen follows the landing snapshot and reads past the edge copy", () => {
  const hook = read("../lib/ui/useLiveGiftAt.ts");
  assert.match(hook, /table: "landing_stats_snapshot"/);
  assert.match(hook, /if \(!channelName \|\| !supabaseConfigured\(\)\) return;/);
  const profile = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(profile, /const giftAt = useLiveGiftAt\(pending \|\| preview \? "" : "organizer-live"\);/);
  assert.match(profile, /usePublicCauseOrganizer\(address, "profile", attempt, giftAt\)/);
  assert.match(profile, /\{roll \? <MoneyFlow value=\{figure\.text\} \/> : figure\.text\}/, "Total raised rolls to a new sum");
  assert.match(profile, /const total = totalOf\(true\);/);
  assert.match(profile, /total=\{totalOf\(false\)\}/, "the sheet reads it still");
  const organizer = read("../lib/ui/usePublicCauseOrganizer.ts");
  assert.match(organizer, /\.\.\.\(\/\^\\d\{1,13\}\$\/\.test\(at\) \? \{ at \} : \{\}\)/);
  assert.match(organizer, /known\.get\(`\$\{wallet\}:\$\{scope\}`\) \?\? \{ handle: null, rating: null, profile: null \}/, "a failed live read keeps the profile");
  const route = read("../app/api/public/cause-organizers/[wallet]/route.ts");
  assert.match(route, /\(at !== null && !\/\^\\d\{1,13\}\$\/\.test\(at\)\)\) return new Response\(null, \{ status: 400, headers \}\);/);
  const vault = read("../app/api/public/disaster-vault/route.ts");
  assert.match(vault, /if \(query\.size > \(at === null \? 0 : 1\) \|\| \(at !== null && !\/\^\\d\{1,13\}\$\/\.test\(at\)\)\)/);
  const causes = read("../components/screens/CauseV1CausesScreen.tsx");
  assert.match(causes, /const giftAt = useLiveGiftAt\("causes-live"\);/);
  assert.match(causes, /noteLiveGift\(giftAt\);/);
});

test("the organizer page arrives in one step: its loading frame is the page itself, every part in its place", () => {
  assert.match(read("../components/route-loading/OrganizerLoading.tsx"), /<OrganizerProfileScreen key=\{handle\} handle=\{handle\} address=\{null\} pending \/>/);
  const profile = read("../components/screens/OrganizerProfileScreen.tsx");
  assert.match(profile, /const loading = address \? organizer === null : pending;/);
  assert.match(profile, /\{loading && !preview && !photoUrl \? <span className=\{`\$\{styles\.avatarPending\} sl-skel`\} aria-hidden="true" \/>/, "no letter avatar before the photo");
  assert.match(profile, /: loading && !preview \? <p aria-hidden="true" className=\{styles\.pendingLine\}><SkeletonLine width="70%" \/><\/p>/, "the place line is held");
  assert.match(profile, /\{!\(reportId && address\) && loading && !preview && !donor && <button type="button" className=\{styles\.flag\} disabled aria-hidden="true" tabIndex=\{-1\}>/);
  assert.match(profile, /const savedCauses = useSavedCauses\(!preview && !pending\);/, "the frame reads nothing of its own");
  // Each shimmer holds one line of what replaces it, and Total raised keeps its info button's place (22 px moved before).
  assert.equal(profile.match(/<dd className=\{arrive \?\? \(loading \? styles\.pendingLine : undefined\)\}>/g)?.length, 3, "and the rating, known from the row");
  // On a phone "Joined" is a line of its own, which pushed all below it down (27 Dec 2026).
  assert.match(profile, /: loading && !preview && <span className=\{`\$\{card\.profileSub\} \$\{you\.joined\}`\}><span aria-hidden="true" className=\{`\$\{styles\.pendingWords\} sl-skel`\}>/);
  assert.match(read("../components/screens/OrganizerProfileScreen.module.css"), /\.pendingWords \{[^}]*color: transparent;/, "a month not read yet is never shown");
  assert.match(profile, /if \(!address \|\| pending \|\| followBusy\) return;/, "the frame writes nothing");
  assert.match(profile, /: loading && <button type="button" disabled aria-hidden="true" tabIndex=\{-1\}><Info size=\{17\}/);
  assert.match(read("../components/screens/OrganizerProfileScreen.module.css"), /\.pendingLine \{ height: 1lh; display: flex; align-items: center; \}/);
  // A tab tap keeps the panel's height that holds the scroll, so the tab bar stays where it was tapped.
  assert.match(profile, /panel\.style\.minHeight = scroller\.scrollTop > 0 \? `\$\{Math\.max\(0, panel\.offsetHeight - below\)\}px` : "";/);
});

test("the tip page has its own loading frame, not the organizer's", () => {
  assert.match(read("../app/organizer/[username]/tip/loading.tsx"), /return <TipLoading \/>;/);
  const frame = read("../components/route-loading/TipLoading.tsx");
  assert.match(frame, /<WalletHeader title=\{c\("Tip"\)\}/);
  assert.match(frame, /<CtaBar><WalletButton chevron disabled>\{c\("Review tip"\)\}<\/WalletButton><\/CtaBar>/);
});

test("a signed-in cold start never greets the account as a guest", () => {
  const home = read("../app/page.tsx");
  assert.match(home, /knownOwner\(\) \? keptHandle\(knownOwner\(\)\) : noSessionCookie \|\| !supabaseConfigured\(\) \? null : undefined\);/);
});
