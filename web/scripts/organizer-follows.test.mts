// Organizer follows (20261204170000_organizer_follows.sql): a signed-in, non-anonymous account follows an organizer's
// wallet; only the count is public. The server module runs in a VM with every dependency stubbed: no database,
// network or session is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as follows from "../lib/organizer-follows.ts";
import { ORGANIZER_PROFILE_COPY } from "../lib/i18n/organizer-profile.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const owner = "00000000-0000-4000-8000-000000000001";
const organizer = `G${"A".repeat(55)}`;
const mine = `G${"B".repeat(55)}`;

test("the follow RPC result is read strictly; anything unexpected is unavailable, never a follow", () => {
  assert.deepEqual(follows.organizerFollowResult({ ok: true, following: true, followers: 31 }), { ok: true, following: true, followers: 31 });
  assert.deepEqual(follows.organizerFollowResult({ ok: true, following: false, followers: 0 }), { ok: true, following: false, followers: 0 });
  for (const code of ["self", "rate_limited", "limit", "invalid"] as const)
    assert.deepEqual(follows.organizerFollowResult({ ok: false, code }), { ok: false, code, error: follows.ORGANIZER_FOLLOW_ERRORS[code] });
  for (const bad of [null, "ok", { ok: true, following: "yes", followers: 1 }, { ok: true, following: true, followers: -1 },
    { ok: true, following: true, followers: 1.5 }, { ok: false, code: "drop table" }, []])
    assert.equal((follows.organizerFollowResult(bad) as { code?: string }).code, "unavailable", JSON.stringify(bad));
});

test("the old per-device flag is read defensively, offered once to a signed-in visitor, and cleared on any answer", () => {
  assert.equal(follows.legacyOrganizerFollowKey("readers_club"), "salapi.organizer.follow.readers_club");
  assert.equal(follows.legacyOrganizerFollowKey("Bad Handle"), null);
  const store = new Map([["salapi.organizer.follow.readers_club", "1"], ["salapi.organizer.follow.other", "0"]]);
  const storage = { getItem: (key: string) => store.get(key) ?? null, removeItem: (key: string) => { store.delete(key); } };
  assert.equal(follows.readLegacyOrganizerFollow(storage, "readers_club"), true);
  assert.equal(follows.readLegacyOrganizerFollow(storage, "other"), false);
  assert.equal(follows.readLegacyOrganizerFollow({ getItem() { throw new Error("blocked"); } }, "readers_club"), false);
  assert.equal(follows.readLegacyOrganizerFollow(null, "readers_club"), false);
  follows.clearLegacyOrganizerFollow(storage, "readers_club");
  assert.equal(store.has("salapi.organizer.follow.readers_club"), false);
  assert.doesNotThrow(() => follows.clearLegacyOrganizerFollow({ removeItem() { throw new Error("blocked"); } }, "readers_club"));

  const state = (viewer: follows.OrganizerFollowViewer, following: boolean) => ({ ok: true as const, followers: 3, viewer, following });
  assert.equal(follows.legacyFollowOffer(state("account", false), true), "offer");
  assert.equal(follows.legacyFollowOffer(state("account", true), true), "clear", "already following: nothing to convert");
  assert.equal(follows.legacyFollowOffer(state("self", false), true), "clear", "your own profile: the flag means nothing");
  assert.equal(follows.legacyFollowOffer(state("guest", false), true), "keep", "a guest keeps the flag until they sign in");
  assert.equal(follows.legacyFollowOffer(state("account", false), false), "keep");
  assert.equal(follows.legacyFollowOffer({ ok: false, code: "unavailable", error: "" }, true), "keep");
  assert.equal(follows.legacyFollowOffer(null, true), "keep");
});

type Account = { ok: true; ownerId: string; address: string } | { ok: false; code: string; ownerId?: string };
function server(options: { account?: Account; count?: number | null; own?: boolean; ownError?: boolean; rpc?: unknown; rpcError?: boolean;
  preview?: boolean; configured?: boolean } = {}) {
  const calls = { rpc: [] as unknown[], counts: [] as unknown[][], own: [] as unknown[][], account: 0 };
  const result = (value: unknown) => ({ abortSignal: () => ({ then: (resolve: (value: unknown) => unknown) => Promise.resolve(value).then(resolve),
    maybeSingle: async () => value }) });
  const admin = {
    from(table: string) {
      assert.equal(table, "organizer_follows");
      return { select(columns: string, opts?: { count?: string; head?: boolean }) {
        const filters: unknown[] = [];
        const chain = {
          eq(column: string, value: string) {
            filters.push([column, value]);
            if (opts?.head) {
              calls.counts.push(filters);
              return result(options.count === null ? { count: null, error: { code: "x" } } : { count: options.count ?? 0, error: null });
            }
            if (filters.length < 2) return chain;
            assert.equal(columns, "organizer_wallet");
            calls.own.push(filters);
            return result(options.ownError ? { data: null, error: { code: "x" } } : { data: options.own ? { organizer_wallet: value } : null, error: null });
          },
        };
        assert.ok(opts?.head ? columns === "follower_id" && opts.count === "exact" : true);
        return chain;
      } };
    },
    rpc(name: string, args: unknown) {
      assert.equal(name, "set_organizer_follow");
      calls.rpc.push(args);
      return result(options.rpcError ? { data: null, error: { code: "x" } } : { data: options.rpc ?? { ok: true, following: true, followers: 1 }, error: null });
    },
  };
  const exports = {} as typeof import("../lib/server/organizerFollows.ts");
  const code = ts.transpileModule(read("../lib/server/organizerFollows.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports, AbortSignal, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@stellar/stellar-sdk") return { StrKey: { isValidEd25519PublicKey: (value: string) => /^G[A-Z2-7]{55}$/.test(value) } };
    if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
    if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => admin };
    if (name === "@/lib/supabase/env") return { supabaseAdminConfigured: () => options.configured ?? true };
    if (name === "@/lib/server/accountWallet") return { async readAccountWallet() { calls.account++; return options.account ?? { ok: true, ownerId: owner, address: mine }; } };
    if (name === "@/lib/organizer-follows") return follows;
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return { ...exports, calls };
}

test("anyone reads the count; only the signed-in viewer learns their own follow, and never who else follows", async () => {
  const guest = server({ account: { ok: false, code: "guest" }, count: 12 });
  assert.deepEqual(plain(await guest.readOrganizerFollowState(organizer)), { ok: true, followers: 12, viewer: "guest", following: false });
  assert.deepEqual(guest.calls.own, [], "a guest's read never looks up follower rows");
  assert.deepEqual(plain(guest.calls.counts), [[["organizer_wallet", organizer]]]);

  const account = server({ count: 31, own: true });
  assert.deepEqual(plain(await account.readOrganizerFollowState(organizer)), { ok: true, followers: 31, viewer: "account", following: true });
  assert.deepEqual(plain(account.calls.own), [[["follower_id", owner], ["organizer_wallet", organizer]]], "only the viewer's own row");

  const noWallet = server({ account: { ok: false, code: "no_wallet", ownerId: owner }, count: 2, own: false });
  assert.deepEqual(plain(await noWallet.readOrganizerFollowState(organizer)), { ok: true, followers: 2, viewer: "account", following: false });

  const self = server({ account: { ok: true, ownerId: owner, address: organizer }, count: 5 });
  assert.deepEqual(plain(await self.readOrganizerFollowState(organizer)), { ok: true, followers: 5, viewer: "self", following: false });

  const anonymous = server({ account: { ok: false, code: "unavailable" }, count: 1 });
  assert.equal((await anonymous.readOrganizerFollowState(organizer) as { viewer?: string }).viewer, "guest");

  for (const broken of [server({ count: null }), server({ ownError: true }), server({ preview: true }), server({ configured: false })])
    assert.equal((await broken.readOrganizerFollowState(organizer) as { code?: string }).code, "unavailable");
  assert.equal((await server().readOrganizerFollowState("not-a-wallet") as { code?: string }).code, "invalid");
});

test("follow and unfollow run the rate-limited database function for the signed-in account only", async () => {
  const h = server({ rpc: { ok: true, following: true, followers: 32 } });
  assert.deepEqual(plain(await h.setOrganizerFollow(organizer, true)), { ok: true, following: true, followers: 32 });
  assert.deepEqual(plain(h.calls.rpc), [{ p_follower: owner, p_organizer: organizer, p_follow: true }]);

  const guest = server({ account: { ok: false, code: "guest" } });
  assert.equal((await guest.setOrganizerFollow(organizer, true) as { code?: string }).code, "guest");
  const self = server({ account: { ok: true, ownerId: owner, address: organizer } });
  assert.equal((await self.setOrganizerFollow(organizer, true) as { code?: string }).code, "self");
  const anonymous = server({ account: { ok: false, code: "unavailable" } });
  assert.equal((await anonymous.setOrganizerFollow(organizer, true) as { code?: string }).code, "unavailable");
  for (const h2 of [guest, self, anonymous]) assert.deepEqual(h2.calls.rpc, [], "nothing is written for them");

  const invalid = server();
  for (const [wallet, follow] of [["nope", true], [organizer, "yes"], [organizer, 1]] as const)
    assert.equal((await invalid.setOrganizerFollow(wallet, follow) as { code?: string }).code, "invalid");
  assert.equal(invalid.calls.account, 0, "invalid input is refused before the account is read");

  assert.equal((await server({ rpc: { ok: false, code: "rate_limited" } }).setOrganizerFollow(organizer, false) as { code?: string }).code, "rate_limited");
  assert.equal((await server({ rpcError: true }).setOrganizerFollow(organizer, false) as { code?: string }).code, "unavailable");
  assert.equal((await server({ preview: true }).setOrganizerFollow(organizer, true) as { code?: string }).code, "unavailable");
});

test("the server actions only forward to the follow module", () => {
  const actions = read("../app/organizer-follow-actions.ts");
  assert.match(actions, /^"use server";/);
  assert.match(actions, /return readOrganizerFollowState\(organizerWallet\);/);
  assert.match(actions, /return setOrganizerFollow\(organizerWallet, follow\);/);
});

test("the profile shows the count where the prototype does, follows through the account, and never converts the old flag silently", () => {
  const screen = read("../components/screens/OrganizerProfileScreen.tsx");
  const css = read("../components/screens/OrganizerProfileScreen.module.css");
  assert.doesNotMatch(screen, /localStorage\.setItem|on this device", \{/, "follows are no longer kept in the browser");
  assert.match(screen, /readOrganizerFollow\(address\)/);
  assert.match(screen, /setOrganizerFollowing\(address, next\)/);
  // Prototype Organizer30 og-follow: the group icon and "N followers" above Follow, Donate and Report.
  assert.match(screen, /<RiGroupLine size=\{16\} aria-hidden="true" \/>\s*\{c\(followers === 1 \? "1 follower" : "\{count\} followers", \{ count: followers\.toLocaleString\("en-US"\) \}\)\}/);
  assert.ok(screen.indexOf("organizer-followers") < screen.indexOf("className={styles.actions}"), "the count sits above the actions");
  assert.match(css, /\.followers \{ display: flex; align-items: center; gap: 6px;[^}]*margin: 10px 0 0; color: var\(--sl-sub\)/);
  assert.match(css, /\.actions > :is\(\.follow, \.donate\) \{ min-width: 0; flex: 1; \}/);
  // A guest is sent to sign-in; the organizer never sees Follow on their own profile.
  assert.match(screen, /if \(follow\?\.ok && follow\.viewer === "guest"\) return goSignIn\(\);/);
  assert.match(screen, /router\.push\(`\/signin\?next=\$\{encodeURIComponent\(/);
  assert.match(screen, /\{!ownProfile && <button type="button" className=\{styles\.follow\}/);
  // The old flag: offered once to a signed-in visitor (legacyFollowOffer), cleared by Follow or No thanks.
  assert.match(screen, /const step = legacyFollowOffer\(state, readLegacyOrganizerFollow\(localStore\(\), handle\)\);/);
  assert.match(screen, /onClick=\{\(\) => void toggleFollow\(true\)\}>\{c\("Follow"\)\}/);
  assert.match(screen, /onClick=\{answerLegacyOffer\}>\{c\("No thanks"\)\}/);
  for (const key of ["1 follower", "{count} followers", "Following @{handle}", "No thanks", "Anonymous",
    "You followed @{handle} on this device before. Follow with your Salapi account?",
    "Following could not be updated. Try again.", "Too many follow changes. Try again in a few minutes."] as const) {
    assert.equal(ORGANIZER_PROFILE_COPY[key].length, 3, key);
    assert.ok(ORGANIZER_PROFILE_COPY[key].every(text => text.length > 0), key);
  }
  assert.equal(ORGANIZER_PROFILE_COPY["{count} followers"][1], "{count} pengikut");
  assert.equal(ORGANIZER_PROFILE_COPY["Following @{handle}"][0], "Sinusundan mo na si @{handle}", "the prototype's own Tagalog");
});
