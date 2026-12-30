import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAuthSessionMissingError, AuthSessionMissingError } from "@supabase/supabase-js";
import { passkeyRefusal } from "../lib/passkey-wallet.ts";
import { USERNAME_REGISTRY, normalizedUsername, usernameNextPath, usernameProofUrl, type UsernameStatus, type UsernameSaveResult } from "../lib/username-onboarding.ts";
import { appRequire } from "./app-require.ts";

const ownerId = "00000000-0000-4000-8000-000000000001";
const otherId = "00000000-0000-4000-8000-000000000002";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const otherAddress = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const notFound = () => Error("Error(Contract, #3)");
const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
type Options = { preview?: boolean; configured?: boolean; admin?: boolean; user?: unknown; authError?: unknown; authThrows?: unknown;
  wallet?: unknown; walletError?: unknown; handles?: unknown[]; signer?: unknown; signerThrows?: boolean | Error; result?: unknown; invokeThrows?: boolean };
function setup(o: Options = {}) {
  const calls = { auth: 0, reads: 0, signers: 0, invokes: [] as unknown[][], queries: [] as unknown[][], cached: [] as unknown[][], dropped: [] as unknown[][] };
  const handles = o.handles ?? [notFound()];
  const api = appRequire({ stubs: {
    "@supabase/supabase-js": { isAuthSessionMissingError },
    "@/lib/local-preview": { isLocalPreview: o.preview ?? false },
    "@/lib/supabase/env": { supabaseConfigured: () => o.configured ?? true, supabaseAdminConfigured: () => o.admin ?? true },
    "@/lib/supabase/server": { async createSupabaseServer() { return { auth: { async getUser() {
      calls.auth++; if (o.authThrows) throw o.authThrows;
      return { data: { user: o.user === undefined ? { id: ownerId, is_anonymous: false, user_metadata: { username: "spoofed" } } : o.user }, error: o.authError ?? null };
    } } }; } },
    "@/lib/supabase/admin": { createSupabaseAdmin() { return { from(table: string) { return { select(columns: string) { return { eq(column: string, value: string) {
      calls.queries.push([table, columns, column, value]); return { async maybeSingle() { return { data: o.wallet === undefined ? { public_key: address } : o.wallet, error: o.walletError ?? null }; } };
    } }; } }; } }; } },
    "@/lib/server/userWallet": { async getAuthenticatedSigner() {
      calls.signers++; if (o.signerThrows) throw o.signerThrows === true ? Error("Private custody details") : o.signerThrows;
      return o.signer ?? { publicKey: address, secret: "fixture-secret-not-a-key", demo: false };
    } },
    "next/cache": { revalidateTag: (...args: unknown[]) => { calls.dropped.push(args); } },
    "@/lib/server/walletUsernameCache": { async cacheVerifiedWalletUsername(...args: unknown[]) { calls.cached.push(args); } },
    "@/lib/server/stellar": { CONTRACTS: { usernameRegistry: "registry" }, sc: { addr: (x: string) => x, str: (x: string) => x },
      async readContract() { const value = handles[Math.min(calls.reads++, handles.length - 1)]; if (value instanceof Error) throw value; if (value === "hang") return new Promise(() => {}); return value; },
      async invokeAs(...args: unknown[]) { calls.invokes.push(args); if (o.invokeThrows) throw Error("Private transport error"); return o.result ?? { ok: true, hash: "a".repeat(64) }; },
    },
  } })<{ readUsernameStatus(owner: unknown): Promise<UsernameStatus>; saveOnboardingUsername(owner: unknown, value: unknown): Promise<UsernameSaveResult>;
    ownerWithoutUsername(owner: unknown, timeoutMs?: number): Promise<boolean> }>("@/lib/server/usernameOnboarding");
  return { api, calls };
}

test("valid usernames normalize case and one @, invalid symbols are not silently removed", () => {
  assert.equal(normalizedUsername(" @Ariq_123 "), "ariq_123");
  for (const value of [null, 17, "ab", "a-bc", "a bc", "@@abc", "a".repeat(33), "éabc"]) assert.equal(normalizedUsername(value), null);
});
test("only an in-app path may follow a claim; anything else goes back", () => {
  for (const route of ["/receive", "/send", "/arisan/9", "/circles/tino-relief/donate"]) assert.equal(usernameNextPath(route), route);
  for (const route of [null, undefined, "", "//evil.example", "https://evil.example", "/send?to=x", "/a b", "/username", "/%2F%2Fevil", "\\evil"]) assert.equal(usernameNextPath(route), null);
});
test("username missing is established only by registry NotFound, never editable metadata", async () => {
  const h = setup(); assert.deepEqual(copy(await h.api.readUsernameStatus(ownerId)), { status: "required", ownerId, address });
  assert.deepEqual(h.calls.queries, [["wallets", "public_key", "user_id", ownerId]]);
  assert.equal(h.calls.signers, 0); assert.equal(h.calls.invokes.length, 0);
});
test("sign-in offers Claim username only on proof of no name, and never waits long or guesses on doubt", async () => {
  // Proven: the registry's NotFound, or no wallet yet (one made now cannot hold a name).
  assert.equal(await setup().api.ownerWithoutUsername(ownerId), true);
  assert.equal(await setup({ wallet: null }).api.ownerWithoutUsername(ownerId), true);
  // A name, an outage, another account, a guest or a registry that does not answer in time: not offered.
  for (const options of [{ handles: ["real_username"] }, { handles: [Error("RPC unavailable")] }, { walletError: { message: "down" } },
    { user: { id: otherId, is_anonymous: false } }, { user: null }, { authThrows: Error("Auth outage") }, { preview: true }] as Options[])
    assert.equal(await setup(options).api.ownerWithoutUsername(ownerId), false, JSON.stringify(options));
  const slow = setup({ handles: ["hang"] }); const started = Date.now();
  assert.equal(await slow.api.ownerWithoutUsername(ownerId, 30), false);
  assert.ok(Date.now() - started < 1_000, "bounded by its own deadline");
  assert.equal(slow.calls.signers, 0); assert.equal(slow.calls.invokes.length, 0);
});
test("existing registered owner is ready without signing or registering again", async () => {
  const h = setup({ handles: ["real_username"] });
  assert.deepEqual(copy(await h.api.saveOnboardingUsername(ownerId, "new_username")), { ok: true, ownerId, handle: "real_username" });
  assert.equal(h.calls.signers, 0); assert.equal(h.calls.invokes.length, 0);
  assert.deepEqual(h.calls.cached, [[address, "real_username"]]);
});
for (const [options, status] of [
  [{ user: null }, "guest"], [{ user: { id: ownerId, is_anonymous: true } }, "guest"],
  [{ user: null, authError: new AuthSessionMissingError() }, "guest"], [{ authThrows: new AuthSessionMissingError() }, "guest"],
  [{ authError: Error("outage") }, "unavailable"], [{ user: null, authError: Error("outage") }, "unavailable"],
  [{ authThrows: Error("outage") }, "unavailable"], [{ user: { id: ownerId } }, "unavailable"],
  [{ user: { id: otherId, is_anonymous: false } }, "account_changed"], [{ admin: false }, "unavailable"],
  [{ walletError: Error("outage") }, "unavailable"], [{ wallet: null }, "wallet_missing"],
  [{ wallet: { public_key: "bad-wallet" } }, "unavailable"], [{ handles: [Error("RPC outage")] }, "unavailable"],
  [{ handles: [Error("Error(Contract, #1)")] }, "unavailable"], [{ handles: [null] }, "unavailable"],
  [{ handles: ["bad-name"] }, "unavailable"], [{ configured: false }, "unavailable"], [{ preview: true }, "unavailable"],
] as [Options, string][]) test(`fails closed without signing: ${JSON.stringify(options)} => ${status}`, async () => {
  const h = setup(options); assert.equal((await h.api.readUsernameStatus(ownerId)).status, status);
  assert.equal((await h.api.saveOnboardingUsername(ownerId, "fixture_user")).ok, false);
  assert.equal(h.calls.signers, 0); assert.equal(h.calls.invokes.length, 0);
});
for (const owner of [null, "", "not-an-owner", otherId]) test(`claim cannot target another or malformed owner: ${owner}`, async () => {
  const h = setup(); assert.equal((await h.api.saveOnboardingUsername(owner, "fixture_user")).ok, false);
  assert.equal(h.calls.invokes.length, 0);
});
test("a wallet that signs with a passkey is told so, and nothing is claimed", async () => {
  const h = setup({ signerThrows: passkeyRefusal("passkey_wallet") });
  assert.deepEqual(copy(await h.api.saveOnboardingUsername(ownerId, "fixture_user")), { ok: false, code: "passkey" });
  assert.equal(h.calls.invokes.length, 0);
});
test("invalid claim never reaches auth or wallet", async () => {
  const h = setup(); assert.equal((await h.api.saveOnboardingUsername(ownerId, "bad name")).ok, false); assert.equal(h.calls.auth, 0);
});
for (const options of [{ signerThrows: true }, { signer: { publicKey: otherAddress, secret: "fixture", demo: false } }, { signer: { publicKey: address, secret: "fixture", demo: true } }])
  test(`unverified or mismatched signer cannot claim: ${JSON.stringify(options)}`, async () => {
    const h = setup(options); assert.equal((await h.api.saveOnboardingUsername(ownerId, "fixture_user")).ok, false); assert.equal(h.calls.invokes.length, 0);
  });
test("claim invokes existing registry once and confirms its canonical result", async () => {
  const h = setup({ handles: [notFound(), "fixture_user"] });
  assert.deepEqual(copy(await h.api.saveOnboardingUsername(ownerId, "Fixture_User")), { ok: true, ownerId, handle: "fixture_user", hash: "a".repeat(64) });
  assert.equal(h.calls.invokes.length, 1); assert.deepEqual(copy(h.calls.invokes[0].slice(1)), ["registry", "register", [address, "fixture_user"]]);
  assert.deepEqual(h.calls.cached, [[address, "fixture_user"]]);
  assert.deepEqual(h.calls.dropped, [["public-usernames", { expire: 1 }]], "no server keeps saying this wallet has no name");
});
test("a claim's transaction is handed out only when it registered the name the registry gives", async () => {
  // The other accounts of this file's outcomes carry no hash: a name the account already had, or one a parallel claim won.
  const other = setup({ handles: [notFound(), "another_name"] });
  assert.deepEqual(copy(await other.api.saveOnboardingUsername(ownerId, "fixture_user")), { ok: true, ownerId, handle: "another_name" });
  // The link: this claim's own transaction, else the registry the server writes to.
  assert.equal(usernameProofUrl("a".repeat(64)), `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`);
  assert.equal(usernameProofUrl(null), `https://stellar.expert/explorer/testnet/contract/${USERNAME_REGISTRY}`);
  assert.match(readFileSync(new URL("../lib/server/stellar.ts", import.meta.url), "utf8"), new RegExp(`usernameRegistry: "${USERNAME_REGISTRY}"`));
});
test("successful transport alone does not complete onboarding without a confirmed registry name", async () => {
  const h = setup(); const result = await h.api.saveOnboardingUsername(ownerId, "fixture_user");
  assert.deepEqual(copy(result), { ok: false, code: "pending", hash: "a".repeat(64) }); assert.doesNotMatch(JSON.stringify(result), /fixture-secret/);
});
test("concurrent registration confirms existing username and never renames it", async () => {
  const h = setup({ handles: [notFound(), "concurrent_name"], result: { ok: false, error: "Error(Contract, #2)" } });
  assert.deepEqual(copy(await h.api.saveOnboardingUsername(ownerId, "other_name")), { ok: true, ownerId, handle: "concurrent_name" });
  assert.equal(h.calls.invokes.length, 1); assert.equal(h.calls.invokes[0][2], "register");
  assert.deepEqual(h.calls.cached, [[address, "concurrent_name"]]);
});
for (const [options, code] of [
  [{ result: { ok: false, error: "Error(Contract, #1)" } }, "taken"],
  [{ result: { ok: false, error: "Private upstream detail" } }, "failed"],
  [{ result: { ok: false, pending: true, hash: "b".repeat(64), error: "Private pending detail" } }, "pending"],
  [{ invokeThrows: true }, "pending"],
] as [Options, string][]) test(`registration outcome is sanitized: ${code}`, async () => {
  const h = setup(options); const result = await h.api.saveOnboardingUsername(ownerId, "fixture_user");
  assert.equal(result.ok, false); if (!result.ok) assert.equal(result.code, code);
  assert.doesNotMatch(JSON.stringify(result), /Private|fixture-secret/);
});
test("the username screen is optional at /username and its GET transport is private/no-store", () => {
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const route = readFileSync(new URL("../app/api/account/username-onboarding/route.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/username/page.tsx", import.meta.url), "utf8");
  const alias = readFileSync(new URL("../app/onboarding/username/page.tsx", import.meta.url), "utf8");
  // plan-v42 Home needs a "signed in, no username" state: no screen is covered by a mandatory claim dialog
  // (Home's own popup, components/UsernameOnHome.tsx, can be closed; its form loads only for an account that sees it).
  assert.doesNotMatch(layout, /UsernameOnboarding/);
  assert.match(page, /<Suspense fallback=\{null\}><UsernameOnboarding \/><\/Suspense>/);
  assert.match(alias, /redirect\(safeNext \? `\/username\?next=/); assert.match(alias, /usernameNextPath/);
  assert.match(route, /private, no-store/); assert.match(route, /X-Salapi-Owner/);
  assert.doesNotMatch(route, /getSigner|invokeAs|initializeWallet|prepareAuthenticatedWallet/);
});
