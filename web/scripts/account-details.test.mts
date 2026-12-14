import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import type { AccountDetailsResult, AccountSocialsResult } from "../lib/account-details.ts";
import * as organizerSocials from "../lib/organizer-socials.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const publicKey = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const user = (metadata: Record<string, unknown> = {}, app: Record<string, unknown> = { provider: "google" }) =>
  ({ id: ownerId, email: " fixture@example.invalid ", user_metadata: metadata, app_metadata: app });
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const source = compile("../lib/server/accountDetails.ts");
type Options = {
  preview?: boolean; configured?: boolean; adminConfigured?: boolean; currentUser?: unknown;
  authError?: unknown; authThrows?: unknown; factoryThrows?: unknown; malformedAuthData?: boolean;
  wallet?: unknown; walletError?: unknown; walletThrows?: boolean; handle?: unknown; handleThrows?: unknown; saveError?: unknown;
};

// Execute the real server helper with only Auth, saved-wallet SQL and public
// username RPC replaced. Any provisioning, signing or network access fails.
function setup(options: Options = {}) {
  const currentUser = options.currentUser === undefined ? user() : options.currentUser;
  const calls = { factories: 0, auth: 0, admin: 0, tables: [] as string[], selections: [] as string[],
    filters: [] as [string, unknown][], handles: [] as unknown[][], updates: [] as Record<string, unknown>[], logs: 0,
    adminUpdates: [] as [string, unknown][] };
  const api = {} as { readAccountDetails(expectedOwner: unknown): Promise<AccountDetailsResult>;
    saveAccountSocials(expectedOwner: unknown, input: unknown): Promise<AccountSocialsResult> };
  runInNewContext(source, { exports: api, Error,
    fetch() { throw Error("External network forbidden in isolated account tests"); },
    console: { log() { calls.logs++; }, warn() { calls.logs++; }, error() { calls.logs++; } },
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "@supabase/supabase-js") return { isAuthSessionMissingError };
      if (name === "@stellar/stellar-sdk") return { StrKey };
      if (name === "@/lib/local-preview") return { isLocalPreview: options.preview ?? false };
      if (name === "@/lib/organizer-socials") return organizerSocials;
      if (name === "@/lib/supabase/env") return {
        supabaseConfigured: () => options.configured ?? true, supabaseAdminConfigured: () => options.adminConfigured ?? true,
      };
      if (name === "@/lib/supabase/server") return { async createSupabaseServer() {
        calls.factories++;
        if (options.factoryThrows) throw options.factoryThrows;
        return { auth: {
          async getUser() {
            calls.auth++;
            if (options.authThrows) throw options.authThrows;
            return { data: options.malformedAuthData ? undefined : { user: currentUser }, error: options.authError ?? null };
          },
          async updateUser(input: Record<string, unknown>) { calls.updates.push(clone(input)); throw Error("Account details never write"); },
        } };
      } };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin() {
        calls.admin++;
        return { auth: { admin: { async updateUserById(id: string, attributes: unknown) {
          calls.adminUpdates.push([id, clone(attributes)]); return { data: {}, error: options.saveError ?? null };
        } } }, from(table: string) {
          calls.tables.push(table);
          return { select(columns: string) {
            calls.selections.push(columns);
            return { eq(column: string, value: unknown) {
              calls.filters.push([column, value]);
              return { async maybeSingle() {
                if (options.walletThrows) throw Error("Private database failure");
                return { data: options.wallet === undefined ? { public_key: publicKey } : options.wallet, error: options.walletError ?? null };
              } };
            } };
          } };
        } };
      } };
      if (name === "@/lib/server/stellar") return {
        CONTRACTS: { usernameRegistry: "readonly-registry" }, sc: { addr: (address: string) => address },
        async readContract(...args: unknown[]) {
          calls.handles.push(clone(args));
          if (options.handleThrows) throw options.handleThrows;
          return options.handle === undefined ? "fixture_user" : options.handle;
        },
      };
      // The @username read through lib/server/walletUsername.ts reaches the same registry stub.
      if (name === "@/lib/server/walletUsername") return { forgetWalletUsername() {}, async walletUsernameOf(address: string) {
        calls.handles.push(clone(["readonly-registry", "username_of", [address]]));
        if (options.handleThrows) throw options.handleThrows;
        return options.handle === undefined ? "fixture_user" : options.handle;
      } };
      if (instantTapStub(name)) return instantTapStub(name);
      throw Error(`Unexpected account-details dependency ${name}`);
    },
  });
  return { api, calls };
}

test("account reads authenticate with getUser and select only the current owner's public wallet", async () => {
  const h = setup(); const result = await h.api.readAccountDetails(ownerId);
  assert.deepEqual(clone(result), { ok: true, account: {
    ownerId, email: "fixture@example.invalid", address: publicKey, handle: "fixture_user", identityUnavailable: false, socials: {},
  } });
  assert.equal(h.calls.auth, 1);
  assert.deepEqual(h.calls.tables, ["wallets"]); assert.deepEqual(h.calls.selections, ["public_key"]);
  assert.deepEqual(h.calls.filters, [["user_id", ownerId]]);
  assert.deepEqual(h.calls.handles, [["readonly-registry", "username_of", [publicKey]]]);
  assert.deepEqual(h.calls.updates, []); assert.equal(h.calls.logs, 0);
});

test("no photo-sharing preference is read or returned, and stored legacy consent keys are left as they are", async () => {
  const legacy = { salapi_receipt_photo_consent: false, salapi_transfer_preview_photo_consent: false, role: "admin" };
  const h = setup({ currentUser: user(legacy) });
  const result = await h.api.readAccountDetails(ownerId); assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(Object.keys(result.account).sort(), ["address", "email", "handle", "identityUnavailable", "ownerId", "socials"]);
  assert.deepEqual(h.calls.updates, []);
  assert.doesNotMatch(readFileSync(new URL("../lib/server/accountDetails.ts", import.meta.url), "utf8"), /consent|updateUser\(/i, "the only write is the social links into app_metadata (updateUserById)");
});

for (const expected of [undefined, null, 1, {}, "", "../../owner", "not-a-uuid", `${ownerId}suffix`]) {
  test(`invalid owner never reaches authentication, SQL or mutation: ${JSON.stringify(expected)}`, async () => {
    const h = setup();
    assert.deepEqual(clone(await h.api.readAccountDetails(expected)), { ok: false, code: "invalid_input" });
    assert.equal(h.calls.auth, 0); assert.equal(h.calls.factories, 0); assert.equal(h.calls.admin, 0); assert.equal(h.calls.updates.length, 0);
  });
}

for (const options of [{ preview: true }, { configured: false }]) {
  test(`preview or unconfigured auth cannot read or alter an account: ${JSON.stringify(options)}`, async () => {
    const h = setup(options);
    assert.deepEqual(clone(await h.api.readAccountDetails(ownerId)), { ok: false, code: "unavailable" });
    assert.equal(h.calls.factories, 0); assert.equal(h.calls.admin, 0); assert.equal(h.calls.updates.length, 0);
  });
}

for (const [options, code] of [
  [{ currentUser: null }, "unauthenticated"],
  [{ currentUser: null, authError: new AuthSessionMissingError() }, "unauthenticated"],
  [{ authThrows: new AuthSessionMissingError() }, "unauthenticated"],
  [{ factoryThrows: new AuthSessionMissingError() }, "unauthenticated"],
  [{ authError: Error("Private Auth outage") }, "unavailable"],
  [{ currentUser: null, authError: Error("Auth outage is not a guest") }, "unavailable"],
  [{ authError: new AuthSessionMissingError() }, "unavailable"],
  [{ authThrows: Error("Private Auth outage") }, "unavailable"],
  [{ factoryThrows: Error("Private client failure") }, "unavailable"],
  [{ malformedAuthData: true }, "unavailable"],
  [{ currentUser: {} }, "unavailable"],
  [{ currentUser: { id: 17 } }, "unavailable"],
  [{ currentUser: { ...user(), id: otherId } }, "account_changed"],
] as [Options, string][]) {
  test(`unverified identity fails closed (${code}): ${Object.keys(options).join(",")}`, async () => {
    const h = setup(options);
    assert.deepEqual(clone(await h.api.readAccountDetails(ownerId)), { ok: false, code });
    assert.equal(h.calls.admin, 0); assert.equal(h.calls.handles.length, 0); assert.equal(h.calls.updates.length, 0); assert.equal(h.calls.logs, 0);
  });
}

test("a missing saved wallet remains absent and never provisions a keypair or invokes username RPC", async () => {
  const h = setup({ wallet: null }); const result = await h.api.readAccountDetails(ownerId); assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.account.address, null); assert.equal(result.account.handle, null); assert.equal(result.account.identityUnavailable, false);
  }
  assert.equal(h.calls.handles.length, 0); assert.equal(h.calls.updates.length, 0);
});

for (const options of [{ adminConfigured: false }, { walletError: Error("Private DB error") }, { walletThrows: true },
  { wallet: {} }, { wallet: { public_key: "not-an-address" } }, { wallet: { public_key: 17 } }]) {
  test(`wallet lookup failure preserves verified email and reports unavailable identity: ${Object.keys(options).join(",")}`, async () => {
    const h = setup(options); const result = await h.api.readAccountDetails(ownerId); assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.account.ownerId, ownerId); assert.equal(result.account.email, "fixture@example.invalid");
      assert.equal(result.account.address, null); assert.equal(result.account.identityUnavailable, true);
    }
    assert.equal(h.calls.handles.length, 0); assert.equal(h.calls.updates.length, 0); assert.equal(h.calls.logs, 0);
  });
}

test("known username NotFound is not an identity outage, other RPC errors do not erase the wallet", async () => {
  for (const [error, unavailable] of [[Error("Error(Contract, #3)"), false], [Error("Private RPC outage"), true]] as const) {
    const h = setup({ handleThrows: error }); const result = await h.api.readAccountDetails(ownerId); assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.account.address, publicKey); assert.equal(result.account.handle, null); assert.equal(result.account.identityUnavailable, unavailable);
    }
  }
  for (const handle of [null, "", "<script>", "UPPERCASE", "a".repeat(33), {}]) {
    const h = setup({ handle }); const result = await h.api.readAccountDetails(ownerId); assert.equal(result.ok, true);
    if (result.ok) { assert.equal(result.account.handle, null); assert.equal(result.account.identityUnavailable, true); assert.equal(result.account.address, publicKey); }
  }
});

test("the public server-action wrapper exposes only the guarded read, the social links save and the two profile switches", async () => {
  const h = setup(); const api = {} as Record<string, (owner: unknown) => Promise<AccountDetailsResult>>;
  runInNewContext(compile("../app/account-details-actions.ts"), { exports: api, require(name: string) {
    if (name === "@/lib/server/youProfile") return { saveShowGiving: async () => ({ ok: false }), saveShownCauses: async () => ({ ok: false }) };
    assert.equal(name, "@/lib/server/accountDetails"); return h.api;
  } });
  assert.deepEqual(Object.keys(api), ["accountDetails", "saveSocials", "setShowGiving", "setShownCauses"]);
  assert.equal((await api.accountDetails(ownerId)).ok, true);
  assert.deepEqual(clone(await api.accountDetails(otherId)), { ok: false, code: "account_changed" });
  assert.equal(h.calls.updates.length, 0);
});

test("social links: a username, @username or profile link becomes the username; anything else is refused", () => {
  const { socialUsername, socialUrl, parseOrganizerSocials } = organizerSocials;
  const cases: [Parameters<typeof socialUsername>[0], string, string | null | undefined][] = [
    ["instagram", "", null], ["instagram", "   ", null],
    ["instagram", "salapi.app", "salapi.app"], ["instagram", "@salapi_app", "salapi_app"],
    ["instagram", "https://www.instagram.com/salapi.app/?igsh=abc", "salapi.app"], ["instagram", "instagram.com/salapi", "salapi"],
    ["instagram", "https://instagram.com/p/C0deX/", undefined], ["instagram", "https://evil.example/instagram.com/salapi", undefined],
    ["instagram", "javascript:alert(1)//instagram.com", undefined], ["instagram", "sala pi", undefined],
    ["tiktok", "https://www.tiktok.com/@salapi.app?lang=en", "salapi.app"], ["tiktok", "@salapi", "salapi"],
    ["tiktok", "https://vm.tiktok.com/ZMabc/", undefined], ["tiktok", "https://www.tiktok.com/salapi", undefined],
    ["facebook", "https://web.facebook.com/salapi.app", "salapi.app"], ["facebook", "fb.com/salapi", "salapi"],
    ["facebook", "https://www.facebook.com/profile.php?id=100012345678", "100012345678"],
    ["facebook", "https://facebook.com/groups/123", undefined], ["facebook", "https://facebook.com/share/abc", undefined],
    ["x", "https://twitter.com/salapi_app", "salapi_app"], ["x", "x.com/salapi", "salapi"], ["x", "@salapi", "salapi"],
    ["x", "a_name_far_too_long", undefined], ["x", "https://x.com/i/status/1", undefined], ["x", "https://x.com.evil.example/salapi", undefined],
  ];
  for (const [platform, input, expected] of cases) assert.equal(socialUsername(platform, input), expected, `${platform}: ${input}`);
  assert.equal(socialUrl("instagram", "salapi.app"), "https://www.instagram.com/salapi.app/");
  assert.equal(socialUrl("tiktok", "salapi"), "https://www.tiktok.com/@salapi");
  assert.equal(socialUrl("facebook", "100012345678"), "https://www.facebook.com/100012345678");
  assert.equal(socialUrl("x", "salapi"), "https://x.com/salapi");
  // A stored or served value is used only when it is already a bare username.
  assert.deepEqual(clone(parseOrganizerSocials({ instagram: "salapi", tiktok: "@salapi", facebook: "facebook.com/salapi", x: 7, other: "x" })), { instagram: "salapi" });
  assert.deepEqual(clone(parseOrganizerSocials("salapi")), {}); assert.deepEqual(clone(parseOrganizerSocials(null)), {});
});

test("the account read returns the saved social usernames from app_metadata, dropping anything malformed", async () => {
  const h = setup({ currentUser: user({}, { provider: "google", salapi_socials: { instagram: "salapi.app", x: "https://x.com/salapi" } }) });
  const result = await h.api.readAccountDetails(ownerId);
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(clone(result.account.socials), { instagram: "salapi.app" });
});

test("saving social links writes only the usernames to the signed-in owner's app_metadata, never user_metadata", async () => {
  const h = setup();
  const saved = await h.api.saveAccountSocials(ownerId, { instagram: "https://www.instagram.com/salapi.app/", tiktok: "", facebook: "  ", x: "@salapi" });
  assert.deepEqual(clone(saved), { ok: true, socials: { instagram: "salapi.app", x: "salapi" } });
  assert.deepEqual(h.calls.adminUpdates, [[ownerId, { app_metadata: { salapi_socials: { instagram: "salapi.app", x: "salapi" } } }]]);
  assert.deepEqual(h.calls.updates, []);
  // Clearing every field removes the key (GoTrue deletes a key set to null and keeps provider and the rest).
  const cleared = await h.api.saveAccountSocials(ownerId, { instagram: "", tiktok: "", facebook: "", x: "" });
  assert.deepEqual(clone(cleared), { ok: true, socials: {} });
  assert.deepEqual(h.calls.adminUpdates[1], [ownerId, { app_metadata: { salapi_socials: null } }]);
});

test("a social link that is not a profile, another owner, or a failed write saves nothing it should not", async () => {
  const invalid = setup();
  assert.deepEqual(clone(await invalid.api.saveAccountSocials(ownerId, { instagram: "https://evil.example/x" })), { ok: false, code: "invalid_input", platform: "instagram" });
  assert.deepEqual(clone(await invalid.api.saveAccountSocials(ownerId, { tiktok: 42 })), { ok: false, code: "invalid_input", platform: "tiktok" });
  assert.deepEqual(clone(await invalid.api.saveAccountSocials(ownerId, "salapi")), { ok: false, code: "invalid_input" });
  assert.equal(invalid.calls.auth, 0, "refused before reading the session"); assert.deepEqual(invalid.calls.adminUpdates, []);
  const other = setup();
  assert.deepEqual(clone(await other.api.saveAccountSocials(otherId, { x: "salapi" })), { ok: false, code: "account_changed" });
  assert.deepEqual(other.calls.adminUpdates, []);
  const failed = setup({ saveError: { message: "Auth unavailable" } });
  assert.deepEqual(clone(await failed.api.saveAccountSocials(ownerId, { x: "salapi" })), { ok: false, code: "save_failed" });
});
