import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { appRequire } from "./app-require.ts";

const ownerId = "11111111-1111-4111-8111-111111111111";
const publicKey = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 41)).publicKey();
const verified = { id: ownerId, is_anonymous: false };
type Reply = { data: { user: unknown }; error: unknown };
const valid: Reply = { data: { user: verified }, error: null };
function setup(replies: Reply[]) {
  const sequence = [...replies];
  const calls = { auth: 0, publicReads: 0, custodyReads: 0, decrypts: 0, invokes: 0 };
  const forbid = () => { throw Error("No provisioning/funding/demo access allowed"); };
  const load = appRequire({ stubs: {
    "@stellar/stellar-sdk": { Keypair: { random: forbid, fromSecret: () => ({ publicKey: () => publicKey }) } },
    "@supabase/supabase-js": { isAuthSessionMissingError },
    "@/lib/supabase/env": { supabaseConfigured: () => true, supabaseAdminConfigured: () => true },
    "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { getUser: async () => {
      calls.auth++; const reply = sequence.shift(); assert.ok(reply, "Unexpected extra auth lookup"); return reply;
    } } }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => {
      assert.equal(table, "wallets");
      return { select: (columns: string) => ({ eq: (column: string, owner: string) => {
        assert.equal(column, "user_id"); assert.equal(owner, ownerId);
        return { maybeSingle: async () => {
          if (columns === "public_key") { calls.publicReads++; return { data: { public_key: publicKey }, error: null }; }
          assert.equal(columns, "public_key, secret_cipher, custody"); calls.custodyReads++;
          return { data: { public_key: publicKey, secret_cipher: "isolated-cipher", custody: "server" }, error: null };
        } };
      } }) };
    } }) },
    "@/lib/server/walletReadiness": { ensureTestnetAccount: forbid, ensureTestnetAccountRead: forbid },
    "@/lib/server/walletCrypto": { encryptSecret: forbid, decryptSecret: () => { calls.decrypts++; return "isolated-secret"; } },
    "@/lib/server/landingStats": { refreshLandingStatsAfter() {} },
    "@/lib/server/stellar": { demoPublic: forbid, createSponsoredAccountAs: forbid, arisanRoomContractId: () => "isolated-room",
      sc: { u32: (value: unknown) => value, addr: (value: unknown) => value },
      invokeAs: async () => { calls.invokes++; return { ok: false, pending: true, hash: "a".repeat(64), error: "Pending" }; },
      txLink: (hash: string) => `https://isolated.invalid/${hash}`,
    },
  }, globals: { process: { env: {} }, fetch: () => { throw Error("No network allowed"); } } });
  const wallet = load<{ getAuthenticatedSigner(): Promise<{ demo: boolean; publicKey: string }> }>("@/lib/server/userWallet");
  const actions = load<{ arisanLeave(id: number): Promise<{ ok: boolean; pending?: boolean; hash?: string }> }>("@/app/actions");
  return { calls, wallet, actions };
}
const unsafe: Reply[] = [
  { data: { user: verified }, error: Error("Auth unavailable") },
  { data: { user: { ...verified, is_anonymous: true } }, error: null },
  { data: { user: { id: ownerId } }, error: null },
  { data: { user: { ...verified, id: "not-an-owner-id" } }, error: null },
  { data: { user: null }, error: null },
];
for (let index = 0; index < unsafe.length; index++) {
  test(`actual privileged signer rejects unsafe auth ${index} before custody`, async () => {
    const { wallet, calls } = setup([unsafe[index]]);
    await assert.rejects(wallet.getAuthenticatedSigner());
    assert.equal(calls.custodyReads, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.invokes, 0);
  });
  test(`actual Arisan action rejects second auth read ${index} even after valid first auth`, async () => {
    const { actions, calls } = setup([valid, unsafe[index]]);
    assert.equal((await actions.arisanLeave(1)).ok, false);
    assert.equal(calls.auth, 2); assert.equal(calls.publicReads, 1);
    assert.equal(calls.custodyReads, 0); assert.equal(calls.decrypts, 0); assert.equal(calls.invokes, 0);
  });
}
test("verified nonanonymous actual signer remains read-only until the intentional action", async () => {
  const direct = setup([valid]);
  const signer = await direct.wallet.getAuthenticatedSigner();
  assert.equal(signer.demo, false); assert.equal(signer.publicKey, publicKey); assert.equal(direct.calls.invokes, 0);
  const action = setup([valid, valid]);
  const result = await action.actions.arisanLeave(1);
  assert.equal(result.ok, false); assert.equal(result.pending, true); assert.equal(result.hash, "a".repeat(64));
  assert.equal(action.calls.auth, 2); assert.equal(action.calls.custodyReads, 1);
  assert.equal(action.calls.decrypts, 1); assert.equal(action.calls.invokes, 1);
});
