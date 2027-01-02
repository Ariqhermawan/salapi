// The server sends Supabase's secret key to this address. A copy of the app on a laptop may use the Supabase beside it,
// which has no https; the live app (NODE_ENV "production", as every `npm run build`) uses https and nothing else.
import assert from "node:assert/strict";
import test from "node:test";
import { appRequire } from "./app-require.ts";

const origin = (mode: string | undefined, address: string) => appRequire({ globals: { process: { env: { NODE_ENV: mode } } } })<
  typeof import("../lib/supabase/env.ts")>("@/lib/supabase/env").supabaseOrigin(address);
const LOCAL = ["http://127.0.0.1:54321", "http://localhost:54321"];

test("the live app refuses a Supabase without https, one on its own machine too", () => {
  for (const mode of ["production", "test", undefined]) {
    assert.equal(origin(mode, "https://project.supabase.co"), "https://project.supabase.co");
    for (const address of [...LOCAL, "http://project.supabase.co"]) assert.equal(origin(mode, address), null, `${mode} ${address}`);
  }
});

test("npm run dev may use the Supabase on the same computer, and no other one without https", () => {
  for (const address of LOCAL) assert.equal(origin("development", address), address);
  for (const address of ["http://project.supabase.co", "http://192.168.1.5:54321", "http://127.0.0.1.example.com", "ftp://127.0.0.1", "", "not an address",
    "http://user:pass@127.0.0.1:54321", "http://127.0.0.1:54321/rest", "https://project.supabase.co/?a=1", "https://project.supabase.co/#a"])
    assert.equal(origin("development", address), null, address);
});
