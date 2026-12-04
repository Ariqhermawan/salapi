import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEARN } from "../lib/learn-content.ts";

test("Arisan Learn explains upfront, installment and scheduled room rules", () => {
  const en = LEARN.en.circle;
  assert.match(en.p1, /full-cycle obligation.*transferred into contract escrow/i);
  assert.match(en.p2, /joining transfers no contribution.*only when the member confirms it.*voluntary parts/i);
  assert.match(en.p3, /draw dates and intervals agreed in advance.*Start only when every seat is filled and every member has funded the full cycle/i);
  assert.match(en.promise, /Start is blocked until the full roster and funding are ready/i);
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    assert.match(LEARN[locale].circle.p1, /escrow/i);
    assert.match(LEARN[locale].circle.p2, /escrow/i);
    assert.match(LEARN[locale].circle.p3, /contract|kontrak|hợp đồng/i);
  }
  assert.match(LEARN.id.circle.p2, /Mode cicilan/);
  assert.match(LEARN.tl.circle.p3, /Scheduled na room/);
  assert.match(LEARN.vi.circle.p1, /Room trả trước/);
});

test("upfront room creation matches prototype terms and stores its selected schedule", () => {
  const source = readFileSync(new URL("../components/screens/ArisanCreateScreen.tsx", import.meta.url), "utf8");
  const route = readFileSync(new URL("../app/arisan/upfront/page.tsx", import.meta.url), "utf8");
  assert.match(route, /ArisanCreateScreen/);
  const newRoute = readFileSync(new URL("../app/arisan/new/page.tsx", import.meta.url), "utf8");
  assert.match(newRoute, /ArisanCreateScreen/);
  assert.match(source, /copy\("Step \{n\} \/ 3"\)/);
  assert.match(source, /share <= 1000/);
  assert.match(source, /INTERVAL_DAYS = \[7, 14, 30\]/);
  assert.match(source, /memberTarget: members/);
  assert.match(source, /firstKocok,/);
  assert.match(source, /joinDeadline,/);
  assert.match(source, /timeZone,/);
  assert.match(source, /editable,/);
  assert.match(source, /placeKind,/);
  assert.match(source, /mapsUrl:/);
  const action = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");
  assert.match(action, /create_prototype_room/);
  assert.match(action, /prototype_rooms_version/);
  const contract = readFileSync(new URL("../../contracts/arisan_rooms/src/lib.rs", import.meta.url), "utf8");
  assert.match(contract, /pub fn create_prototype_room/);
  assert.match(contract, /pub fn update_room_schedule/);
  const funding = readFileSync(new URL("../components/screens/ArisanFundingScreen.tsx", import.meta.url), "utf8");
  assert.match(funding, /href="\/arisan\/upfront"/);
  assert.match(funding, /href="\/arisan\/funding"/);
  assert.match(funding, /href="\/arisan\/scheduled"/);
});
