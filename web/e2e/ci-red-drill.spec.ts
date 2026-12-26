import { test, expect } from "@playwright/test";

// A drill, never to be merged: it fails on purpose, and only on its own branch, to see that one red part of the browser
// tests turns the summary red and that main refuses the merge.
test("drill: one part fails on purpose", () => {
  expect(process.env.GITHUB_HEAD_REF ?? "").not.toBe("test/ci-red-drill-20261226");
});
