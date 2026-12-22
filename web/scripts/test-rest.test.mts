import test from "node:test";
import assert from "node:assert/strict";
import { restOf } from "./test-rest.mjs";

test("a test file no CI step reaches is run; one reached by name, by pattern or through an npm script is not run twice", () => {
  const workflow = ["      run: npm run test:money", "      run: node --test scripts/direct.test.mts", "      # run: npm run test:old"].join("\n");
  const scripts = { "test:money": "node --test scripts/money.test.mts && npm run test:more", "test:more": "node --test scripts/arisan-funding*.test.mts",
    "test:old": "node --test scripts/old.test.mts", "test:unused": "node --test scripts/forgotten.test.mts" };
  const files = ["money.test.mts", "money-extra.test.mts", "arisan-funding.test.mts", "arisan-funding-ui.test.mts", "direct.test.mts",
    "old.test.mts", "forgotten.test.mts", "helper.mts"];
  assert.deepEqual(restOf(workflow, scripts, files), ["money-extra.test.mts", "old.test.mts", "forgotten.test.mts"]);
});
