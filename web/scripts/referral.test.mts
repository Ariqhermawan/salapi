import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isSignupSourceChoice, referralCode, referralCodeFromNext, referralSignupEligible, signupReturnPath } from "../lib/referral.ts";

test("printed codes and exact referral links resolve to the same code", () => {
  assert.equal(referralCode("  a1b2 C3D4 "), "A1B2C3D4");
  assert.equal(referralCodeFromNext("/r/a1b2c3d4"), "A1B2C3D4");

  for (const path of ["/r/A1B2C3D", "/r/A1B2C3D4/extra", "/r/A1B2C3D4?other=1", "//r/A1B2C3D4", "/%72/A1B2C3D4"]) {
    assert.equal(referralCodeFromNext(path), null, path);
  }
  assert.equal(referralCode("oops1234"), null);
});

test("only a recent account with a sign-in near account creation can be attributed", () => {
  const now = Date.parse("2026-11-26T14:00:00Z");
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  assert.equal(referralSignupEligible(at(2), at(1), now), true);
  assert.equal(referralSignupEligible(at(5), at(3), now), true);
  assert.equal(referralSignupEligible(at(6), at(5), now), false);
  assert.equal(referralSignupEligible(at(4), at(1), now), false);
  assert.equal(referralSignupEligible(at(2), at(3), now), false);
  assert.equal(referralSignupEligible(at(2), at(-1), now), false);
  assert.equal(referralSignupEligible(at(2), undefined, now), false);
});

test("signup source preserves the original in-app destination and rejects selection states", () => {
  assert.equal(signupReturnPath("/send?to=ariq"), "/send?to=ariq");
  assert.equal(signupReturnPath("/"), "/");
  for (const path of ["/you/heard?next=/send", "/r/A1B2C3D4", "/wallet/setup", "//example.test", "/signin", "/auth/callback"]) {
    assert.equal(signupReturnPath(path), "/app", path);
  }
  assert.equal(isSignupSourceChoice("direct"), true);
  assert.equal(isSignupSourceChoice("referral"), true);
  assert.equal(isSignupSourceChoice("community"), true);
  assert.equal(isSignupSourceChoice("invite_link"), false);
  assert.equal(isSignupSourceChoice("unanswered"), false);
});

// Owner, 22 Dec 2026: inviting friends is hidden for now, behind REFERRAL_HIDDEN in lib/referral.ts.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the old invite addresses go to You while referral is hidden, and work again when it is not", async () => {
  async function open(path: string, hidden: boolean): Promise<string> {
    const page = {} as { default: () => unknown };
    const out: string[] = [];
    const jsx = (type: unknown) => { out.push(String(type)); return null; };
    runInNewContext(ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
      exports: page, require: (name: string) => ({
        "react/jsx-runtime": { jsx, jsxs: jsx },
        "next/navigation": { redirect: (to: string) => { throw new Error(to); } },
        "@/lib/referral": { REFERRAL_HIDDEN: hidden },
        "@/lib/server/referrals": { readOwnReferral: async () => { assert.ok(!hidden, "a hidden page creates no code"); return null; } },
        "@/components/screens/PrototypeReferralsScreen": { default: "invite screen" },
      } as Record<string, unknown>)[name] });
    try { await page.default(); } catch (error) { return (error as Error).message; }
    return out.join();
  }
  assert.equal(await open("app/you/invite/page.tsx", true), "/you");
  assert.equal(await open("app/you/referrals/page.tsx", true), "/you");
  assert.equal(await open("app/you/invite/page.tsx", false), "invite screen");
  assert.equal(await open("app/you/referrals/page.tsx", false), "/you/invite");
});

test("every screen that links to the invite page, or promises an inviter, asks the switch first", () => {
  const files = ["app", "components", "lib"].flatMap(root => readdirSync(new URL(`../${root}`, import.meta.url), { recursive: true, encoding: "utf8" })
    .map(file => `${root}/${file.replaceAll("\\", "/")}`)).filter(file => /\.tsx?$/.test(file));
  const linking = files.filter(file => /["'`]\/you\/(invite|referrals)/.test(read(file))).sort();
  assert.deepEqual(linking, [
    "app/you/referrals/page.tsx",
    "components/PrototypePreviewAside.tsx", // the local-preview navigator, never on salapi.app
    "components/screens/PrototypeActivityDetailScreen.tsx", // sample receipts, local preview only
    "components/screens/SettingsScreen.tsx",
    "components/web/WebSettings.tsx",
  ]);
  assert.match(read("components/screens/SettingsScreen.tsx"), /\{REFERRAL_HIDDEN \? null : <SettingRow\s+icon=\{doodle\("invite-friends"\)\}/);
  assert.match(read("components/web/WebSettings.tsx"), /\.\.\.\(REFERRAL_HIDDEN \? \[\] : \[\["invite"/);
  // The question at sign-up stays; its code field, the inviter's name on Sign in and the invite link of a shared transfer go.
  assert.match(read("components/screens/HeardScreen.tsx"), /choice === "referral" && canAnswer && !REFERRAL_HIDDEN && </);
  assert.match(read("lib/server/referrals.ts"), /if \(!code \|\| REFERRAL_HIDDEN\) return \{ status: "unknown" \};/);
  assert.match(read("components/wallet/TransferShareSheet.tsx"), /useState<string \| null>\(REFERRAL_HIDDEN \? SHARE_SITE : null\)/);
});
