import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";

// 27 Dec 2026 (Ariq's recording): the organizer's page, Donate and the cause after Done each opened on an empty screen or a grey
// frame, then jumped. e2e/arrive-whole.spec.ts measures the frames; these hold the reads and the hand-over behind them.
const flush = () => new Promise<void>(done => setImmediate(done));

/** One mount of a hook: what it returned, and its effects run once, as on a phone. */
function hooks() {
  let effects: (() => void | (() => void))[] = [];
  const states: unknown[] = [];
  let at = 0;
  const react = {
    useState: (first: unknown) => { const n = at++; if (!(n in states)) states[n] = typeof first === "function" ? (first as () => unknown)() : first;
      return [states[n], (next: unknown) => { states[n] = next; }]; },
    useRef: (current: unknown) => { const n = at++; return states[n] ??= { current }; },
    useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => void | (() => void)) => { effects.push(effect); },
  };
  return { react, mount<Result>(hook: () => Result) {
    states.length = 0; at = 0; effects = [];
    const first = hook(), run = effects;
    run.forEach(effect => effect());
    return { first, again: () => { at = 0; return hook(); } };
  } };
}

test("a page that slides or fades in never starts from nothing, and moves by transform and opacity alone", () => {
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  for (const how of ["forward", "back", "fade"]) {
    const name = new RegExp(`\\.sl-route\\[data-enter="${how}"\\]\\{animation:([\\w-]+) (\\d+)ms`).exec(css)!;
    const from = new RegExp(`@keyframes ${name[1]}\\{from\\{([^}]+)\\}\\}`).exec(css)![1];
    assert.ok(Number(/opacity:([\d.]+)/.exec(from)![1]) >= .5, `${how}: its first frame is the page, not an empty screen`);
    assert.deepEqual(from.split(";").map(rule => rule.split(":")[0]).filter(rule => !["opacity", "transform"].includes(rule)), [], how);
    // Owner, 28 Dec 2026: react-bits' own movement. Its curve has nine tenths of the way behind it after 150 ms.
    assert.ok(Number(name[2]) <= 420, how);
  }
});

test("the cause opens with what Thank you read of it, once, and is still read again", async () => {
  const { react, mount } = hooks();
  const { keepNewest, useNewest } = appRequire({ stubs: { react } })<typeof import("../lib/ui/useNewReads.ts")>("@/lib/ui/useNewReads");
  const before = { total: "0" }, given = { total: "40" }, newest = { total: "41" };
  let reads = 0;
  const open = (cause: string) => mount(() => useNewest(cause, before, Date.now(), async () => { reads++; return newest; }));
  keepNewest("v3-1", given);
  assert.equal(open("v3-2").first, before, "another cause keeps its own figures");
  assert.equal(reads, 0, "a page read a moment ago is not read again");
  const page = open("v3-1");
  assert.equal(page.first, given, "the gift is counted in the first frame");
  await flush();
  assert.deepEqual([reads, page.again()], [1, newest]);
  assert.equal(open("v3-1").first, before, "a later visit trusts its own page");
});

test("an organizer's answer is read once for the tap, the loading frame and the page; a failed one is asked again", async () => {
  const { react, mount } = hooks(), wallet = `G${"A".repeat(55)}`, asked: string[] = [];
  let ok = true;
  const { keepOrganizer, keptOrganizer, readOrganizerAhead, usePublicCauseOrganizer } = appRequire({ stubs: { react }, globals: { Image: class {},
    fetch: async (url: string) => { asked.push(url); return { ok, json: async () => ({ handle: "rina_p", photoUrl: null, rating: null, profile: null }) }; } } })<
    typeof import("../lib/ui/usePublicCauseOrganizer.ts")>("@/lib/ui/usePublicCauseOrganizer");
  const page = () => mount(() => usePublicCauseOrganizer(wallet, "profile"));
  ok = false;
  readOrganizerAhead(wallet); await flush();
  ok = true;
  readOrganizerAhead(wallet);
  assert.equal(page().first, null, "nothing is made up before it answers");
  await flush();
  assert.equal(page().first?.handle, "rina_p", "the page that takes the frame's place has it at once");
  assert.equal(asked.length, 2, "the failed read, then one for all three");
  readOrganizerAhead("not-a-wallet");
  assert.equal(asked.length, 2);
  keepOrganizer("rina_p", { wallet, photoUrl: null, place: "Cebu", rating: { figure: "4.7", count: 3 } });
  assert.equal(keptOrganizer("rina_p")?.place, "Cebu");
  assert.equal(keptOrganizer("budi"), null);
});

test("Done replaces Thank you first and refreshes the cause only once it is there", async () => {
  const { react, mount } = hooks(), done: string[] = [], frames: (() => void)[] = [];
  const window = { location: { pathname: "/donate/v3-1/success", href: "https://salapi.test/donate/v3-1/success" }, requestAnimationFrame: (look: () => void) => { frames.push(look); } };
  const frame = () => frames.splice(0).forEach(look => look());
  const { useExitFlow } = appRequire({ globals: { window }, stubs: { react,
    "next/navigation": { useRouter: () => ({ replace: (to: string) => done.push(`replace ${to}`), refresh: () => done.push("refresh") }) },
    "@/lib/ui/app-navigation": { appHistoryAncestors: () => [], appHistorySteps: () => 0, claimAppBack: () => "fallback", safeAppFallback: (to: string) => to } } })<
    typeof import("../lib/ui/useExitFlow.ts")>("@/lib/ui/useExitFlow");
  const exit = mount(() => useExitFlow()).first;
  exit({ dest: "/cause/v3-1" } as Parameters<typeof exit>[0], { refresh: true });
  frame(); frame();
  assert.deepEqual(done, ["replace /cause/v3-1"], "a refresh in the same breath takes the replace's place, and the page fetched ahead is thrown away");
  window.location.pathname = "/cause/v3-1";
  frame(); frame();
  assert.deepEqual(done, ["replace /cause/v3-1", "refresh"], "then once");
});
