import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// A promise a Server Component passes to a Client Component as a prop arrives as React Flight's own thenable
// (ReactPromise: Promise.prototype underneath, but its then() returns undefined). Chaining it directly
// (`read.then(a).then(b)`, `read.catch(...)`) throws or loses the value. That broke /donate on 7 Dec 2026 with
// "Cannot read properties of undefined (reading 'then')". Every consumer adopts it with Promise.resolve first.

function flightThenable<T>(value: T) {
  type Thenable = { then(resolve?: (v: T) => unknown, reject?: (e: unknown) => unknown): void };
  const chunk = Object.create(Promise.prototype) as Thenable;
  chunk.then = (resolve) => { queueMicrotask(() => resolve?.(value)); };
  return chunk as unknown as Promise<T>;
}

test("a Flight-style thenable cannot be chained directly, and Promise.resolve adopts it", async () => {
  const raw = flightThenable({ ok: true });
  assert.equal(raw.then(value => value), undefined);
  assert.throws(() => (raw.then(value => value) as unknown as Promise<unknown>).then(() => null), TypeError);
  assert.deepEqual(await Promise.resolve(flightThenable({ ok: true })).then(value => value).then(value => value), { ok: true });
  assert.equal(await Promise.resolve(flightThenable(null)).catch(() => "caught"), null);
});

const root = fileURLToPath(new URL("..", import.meta.url));
const source = (path: string) => readFileSync(join(root, path), "utf8");

test("every consumer of a server-started read adopts it before chaining", () => {
  assert.match(source("lib/ui/useOwnedAccountRead.ts"), /Promise\.resolve\(started\)\.then\(/);
  const donate = source("components/screens/CauseV2DonationScreen.tsx");
  assert.match(donate, /Promise\.resolve\(started\)\.then\(result => result \?\? causeV1SignedInState\(\)\)/);
  assert.match(donate, /Promise\.resolve\(started\)\.then\(result => result \?\? causeV2ReadPendingOperation\(id, "donate"\)\)/);
  assert.match(source("components/screens/AccountDetailsScreen.tsx"), /await Promise\.resolve\(early\)\.catch\(/);
  assert.match(source("components/screens/UsdcWithdrawScreen.tsx"), /await Promise\.resolve\(early\)\.catch\(/);
});

test("no client code chains a server-started read directly", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name)) files.push(path);
    }
  };
  for (const dir of ["components", "lib/ui"]) walk(join(root, dir));
  const direct = /\b(started|early|initialRead\.current|firstReads\.current\?\.\w+)\s*\.(then|catch|finally)\(/;
  const offenders = files.filter(file => direct.test(readFileSync(file, "utf8"))).map(file => file.slice(root.length));
  assert.deepEqual(offenders, []);
});
