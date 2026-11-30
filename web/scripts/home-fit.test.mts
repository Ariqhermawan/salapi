import test from "node:test";
import assert from "node:assert/strict";
import { HOME_MIN_ZOOM, homeFit, homeGreetingWraps } from "../lib/home-fit.ts";

test("Home fits compact and primary phone frames", () => {
  assert.deepEqual(homeFit(320, 568), { tier: "short", zoom: 0.887 });
  assert.deepEqual(homeFit(360, 640), { tier: "short", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), { tier: "full", zoom: 1 });
  assert.deepEqual(homeFit(390, 844), homeFit(1440, 900));
  assert.deepEqual(homeFit(240, 320), { tier: "short", zoom: HOME_MIN_ZOOM });
  assert.deepEqual(homeFit(0, 0), { tier: "full", zoom: 1 });
});

test("long greetings may wrap only below the 390 px Home frame", () => {
  assert.equal(homeGreetingWraps(320), true);
  assert.equal(homeGreetingWraps(360), true);
  assert.equal(homeGreetingWraps(390), false);
  assert.equal(homeGreetingWraps(0), false);
});
