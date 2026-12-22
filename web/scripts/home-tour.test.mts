import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { HOME_TOUR_METADATA_KEY, placeBubble, tourDone, TOUR_LINES } from "../lib/ui/home-tour.ts";

// K12: the tour after a first sign-in (components/HomeTour.tsx).
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("every tour line, Skip, Next and the step count read in all four languages", () => {
  assert.equal(TOUR_LINES.length, 9, "four wallet actions, Donate, Cause, Activity, the Disaster Vault and the photo");
  for (const phrase of [...TOUR_LINES, "Skip", "Next", "Got it", "{n} of {total}"]) {
    for (const locale of ["tl", "id", "vi"] as const) {
      const said = homeCopy(locale, phrase);
      assert.ok(said.trim() && said !== phrase, `${locale}: ${phrase}`);
    }
  }
  for (const locale of ["en", "tl", "id", "vi"] as const) assert.match(homeCopy(locale, "{n} of {total}"), /\{n\}.*\{total\}/);
  assert.match(homeCopy("en", TOUR_LINES[2]), /@username/, "Send pays a friend by @username");
  assert.match(homeCopy("en", TOUR_LINES[1]), /bank, an exchange or your own wallet/, "Withdraw takes money out");
});

test("only the account's own true flag counts as seen", () => {
  assert.equal(tourDone({ [HOME_TOUR_METADATA_KEY]: true, avatar: "x" }), true);
  for (const metadata of [undefined, null, {}, "x", { [HOME_TOUR_METADATA_KEY]: "true" }, { [HOME_TOUR_METADATA_KEY]: 1 }]) assert.equal(tourDone(metadata), false);
});

test("the card hangs under a lit part in the top half and stands over one in the bottom half, inside the layer", () => {
  const phone = { w: 390, h: 844 };
  const withdraw = placeBubble({ x: 100, y: 300, w: 90, h: 90 }, phone);
  assert.deepEqual(withdraw, { below: true, left: 16, width: 358, top: 402, arrow: 123 });
  const activity = placeBubble({ x: 250, y: 760, w: 64, h: 64 }, phone);
  assert.equal(activity.below, false);
  assert.equal(activity.bottom, 844 - 760 + 12);
  assert.equal(activity.top, undefined);
  // A computer's window: the card keeps its width and centres on the part, clamped to the edge.
  const web = { w: 1600, h: 1000 };
  assert.deepEqual(placeBubble({ x: 700, y: 200, w: 100, h: 60 }, web), { below: true, left: 570, width: 360, top: 272, arrow: 174 });
  assert.equal(placeBubble({ x: 1550, y: 20, w: 40, h: 40 }, web).left, 1600 - 360 - 16);
  for (const box of [{ x: 0, y: 10, w: 20, h: 20 }, { x: 370, y: 10, w: 20, h: 20 }]) {
    const { arrow, width } = placeBubble(box, phone);
    assert.ok(arrow >= 14 && arrow <= width - 26, "the arrow stays on the card's straight edge");
  }
});

test("wiring: Home mounts the tour for a signed-in account only; the tour remembers it on the account and stands in for the MenuTip", () => {
  const home = source("../components/screens/PrototypeHomeScreen.tsx");
  assert.match(home, /\{liveData\?\.guest \? null : <HomeTour \/>\}/);
  assert.match(home, /aria-label=\{copy\("Wallet actions"\)\} data-tour="wallet-actions"/);
  const tour = source("../components/HomeTour.tsx");
  assert.match(tour, /auth\.updateUser\(\{ data: \{ \[HOME_TOUR_METADATA_KEY\]: true \} \}\)/);
  assert.match(tour, /if \(!alive \|\| !user \|\| user\.is_anonymous\) return;/, "no session, no tour");
  assert.match(tour, /homeIsQuiet\(\)/, "waits for What's new and any sheet, as the MenuTip does");
  assert.match(tour, /localStorage\.setItem\(MENU_TIP_KEY, "1"\)/);
  assert.match(tour, /onSkip=\{end\} onNext=\{\(\) => \(last \? end\(\) : setAt\(at \+ 1\)\)\}/, "Skip and Got it end it and keep it on the account");
  assert.match(tour, /event\.key === "Escape"\) return skipNow\.current\(\)/);
});
