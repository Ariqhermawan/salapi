import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sdk from "@stellar/stellar-sdk";
import { appRequire } from "./app-require.ts";
import { nextCache } from "./next-cache.ts";
import * as photo from "../lib/account-photo.ts";
import * as shared from "../lib/public-account-photo.ts";
import * as version from "../lib/server/accountPhotoVersion.ts";
import { XLM_ACTIVITY_ASSET, activityUsdcEquivalent, USDC_ACTIVITY_ASSET } from "../lib/wallet-activity.ts";
import type { WalletActivityIdentity, WalletActivityItem } from "../lib/wallet-activity.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";

const wallet = (index: number) => sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, index));
const address = wallet(7), other = wallet(8), unrelated = wallet(9);
const uid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const googleUrl = "https://lh3.googleusercontent.com/a/fixture=s96-c";
// Other people only ever get Salapi's same-origin public photo URL (lib/public-account-photo.ts), never a signed Storage
// URL, a storage path, a user id or the raw Google URL.
const googlePhoto = (wallet: string) => shared.publicAccountPhotoPath(wallet, version.accountPhotoVersion({ kind: "google", url: googleUrl }));
const customPhoto = (wallet: string, path: string) => shared.publicAccountPhotoPath(wallet, version.accountPhotoVersion({ kind: "custom", path, google: googleUrl }));
const user = (id = uid(1), consent: unknown = false, metadata = {}) => ({ id, is_anonymous: false as boolean, email: "nonimaharani@fixture.invalid",
  user_metadata: { salapi_receipt_photo_consent: consent, username: "nonimaharani", ...metadata },
  identities: [{ provider: "google", identity_data: { avatar_url: googleUrl } }] });
const item = (counterparty = other): WalletActivityItem => ({ id: "1:payment", hash: "a".repeat(64), createdAt: "2026-10-07T00:00:00Z",
  amountStroops: "10000000", direction: "received", asset: XLM_ACTIVITY_ASSET, counterparty, kind: "payment", fee: { status: "unavailable" } });
const registry = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
function registryKey(variant: "Owner" | "Name", value: sdk.xdr.ScVal, contract = registry, persistent = true) {
  return sdk.xdr.LedgerKey.contractData(new sdk.xdr.LedgerKeyContractData({
    contract: new sdk.Address(contract).toScAddress(), key: sdk.xdr.ScVal.scvVec([sdk.xdr.ScVal.scvSymbol(variant), value]),
    durability: persistent ? sdk.xdr.ContractDataDurability.persistent : sdk.xdr.ContractDataDurability.temporary,
  }));
}
function registryEntry(key: sdk.xdr.LedgerKey, value: sdk.xdr.ScVal, bodyKey = key): sdk.rpc.Api.LedgerEntryResult {
  assert(bodyKey.type === "contractData");
  const data = bodyKey.contractData;
  return { key, val: sdk.xdr.LedgerEntryData.contractData(new sdk.xdr.ContractDataEntry({
    ext: sdk.xdr.ExtensionPoint.v0(), contract: data.contract, key: data.key, durability: data.durability, val: value,
  })), liveUntilLedgerSeq: 0 };
}

function harness(options: { rows?: { public_key: string; user_id: string }[]; users?: Record<string, ReturnType<typeof user>>;
  handles?: Record<string, string>; resolves?: Record<string, string>; dbError?: boolean; dbGate?: Promise<void>; adminThrows?: boolean; authError?: boolean; authThrows?: boolean; signUrl?: string; signError?: boolean; deadline?: boolean; registryGate?: Promise<void>;
  ledgerEntries?: (keys: sdk.xdr.LedgerKey[], call: number) => sdk.rpc.Api.GetLedgerEntriesResponse;
  ledgerGate?: Promise<void>; ledgerAdvanceMs?: number; ledgerError?: boolean; /** What every server shares (Next's data cache). */ kept?: Map<string, unknown> } = {}) {
  const calls = { columns: [] as string[], targets: [] as string[][], limit: 0, auth: [] as string[], sign: [] as string[],
    registry: [] as { method: string; argument: unknown }[], batches: [] as sdk.xdr.LedgerKey[][], active: 0, maxActive: 0 };
  let now = Date.now();
  const users = options.users ?? { [uid(1)]: user() };
  const rows = options.rows ?? [{ public_key: other, user_id: uid(1) }];
  const handles = options.handles ?? { [other]: "verified_handle" };
  const resolves = options.resolves ?? Object.fromEntries(Object.entries(handles).map(([wallet, handle]) => [handle, wallet]));
  const query = {
    select(columns: string) { assert.equal(columns, "public_key,user_id"); calls.columns.push(columns); return query; },
    in(column: string, addresses: string[]) { assert.equal(column, "public_key"); calls.targets.push(Array.from(addresses)); return query; },
    limit(limit: number) { calls.limit = limit; return query; },
    async abortSignal(signal: AbortSignal) { assert.ok(signal instanceof AbortSignal); if (options.dbGate) await options.dbGate; return { data: rows, error: options.dbError ? {} : null }; },
  };
  const admin = {
    from(table: string) { assert.equal(table, "wallets"); return query; },
    auth: { admin: { async getUserById(id: string) {
      assert.ok(rows.some(row => row.user_id === id && calls.targets[0].includes(row.public_key)), "Only confirmed mapped participants may be read");
      calls.auth.push(id);
      if (options.authThrows) throw Error("Fixture unavailable");
      if (options.deadline) now += 4001;
      return { data: { user: users[id] ?? null }, error: options.authError ? {} : null };
    } } },
    storage: { from(bucket: string) { assert.equal(bucket, photo.ACCOUNT_AVATAR_BUCKET); return {
      async createSignedUrl(path: string, seconds: number) {
        assert.equal(seconds, 300); calls.sign.push(path);
        return { data: { signedUrl: options.signUrl ?? `https://project.supabase.co/storage/v1/object/sign/account-avatars/${path}?token=fixture` }, error: options.signError ? {} : null };
      },
    }; } },
  };
  class ReadOnlyRpc {
    constructor(url: string, configuration: { timeout: number }) { assert.equal(url, "https://soroban-testnet.stellar.org"); assert.ok(configuration.timeout > 0 && configuration.timeout <= 12000); }
    async getLedgerEntries(...keys: sdk.xdr.LedgerKey[]) {
      calls.batches.push(Array.from(keys));
      if (options.ledgerGate) await options.ledgerGate;
      if (options.ledgerError) throw Error("Registry unavailable");
      if (options.ledgerAdvanceMs) now += options.ledgerAdvanceMs;
      if (options.ledgerEntries) return options.ledgerEntries(keys, calls.batches.length);
      return { latestLedger: 500, entries: keys.flatMap(key => {
        assert(key.type === "contractData");
        const [variant, value] = sdk.scValToNative(key.contractData.key);
        const result = variant === "Owner" ? handles[value] : resolves[value];
        return result ? [registryEntry(key, variant === "Owner" ? sdk.nativeToScVal(result, { type: "string" }) : new sdk.Address(result).toScVal())] : [];
      }) };
    }
    async simulateTransaction(transaction: sdk.Transaction) {
      assert.equal(transaction.signatures.length, 0, "Identity reads must never sign");
      const operation = transaction.operations[0];
      assert(operation.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract");
      const invoke = operation.func.invokeContract;
      const method = invoke.functionName.toString(), argument = sdk.scValToNative(invoke.args[0]);
      assert.ok(method === "username_of" || method === "resolve");
      calls.registry.push({ method, argument }); calls.active++; calls.maxActive = Math.max(calls.maxActive, calls.active);
      if (options.registryGate) await options.registryGate;
      else await Promise.resolve(); calls.active--;
      return { result: { retval: sdk.nativeToScVal(method === "username_of" ? handles[argument] ?? "" : resolves[argument] ?? "") } };
    }
  }
  const exports = appRequire({ globals: { Date: class extends Date { static now() { return now; } } }, stubs: {
    "@stellar/stellar-sdk": { ...sdk, rpc: { Server: ReadOnlyRpc, Api: { isSimulationSuccess: (value: { result?: unknown }) => !!value.result } } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => { if (options.adminThrows) throw Error("Photo database unavailable"); return admin; } },
    "@/lib/supabase/env": { SUPABASE_URL: "https://project.supabase.co" },
    "@/lib/server/stellar": { RPC_URL: "https://soroban-testnet.stellar.org", CONTRACTS: { usernameRegistry: registry } },
    "next/cache": nextCache(options.kept),
  } })<{ readActivityIdentities(viewer: string, items: WalletActivityItem[], donationPhotoOwners?: ReadonlyMap<string, string>): Promise<WalletActivityIdentity[]>;
    readArisanWalletIdentities(addresses: readonly string[], allowPhotos: boolean): Promise<WalletActivityIdentity[]>;
    readTransferWalletIdentity(address: string): Promise<WalletActivityIdentity | null> }>("@/lib/server/walletActivityIdentity");
  return { ...exports, calls };
}

test("transfer review shows the exact mapped nonanonymous owner's photo with no consent setting, with a public verified handle fallback", async () => {
  // Old stored opt-outs are no longer read (owner decision, 4 Dec 2026): the photo shows wherever the person appears.
  for (const metadata of [{}, { salapi_transfer_preview_photo_consent: false }, { salapi_receipt_photo_consent: false }]) {
    const permitted = harness({ users: { [uid(1)]: user(uid(1), false, metadata) } });
    const identity = await permitted.readTransferWalletIdentity(other);
    assert.equal(identity?.photoUrl, googlePhoto(other)); assert.equal(identity?.handle, "verified_handle");
    assert.equal(permitted.calls.limit, 2); assert.deepEqual(permitted.calls.auth, [uid(1)]);
  }
  for (const current of [user(uid(2), true), { ...user(uid(1), true), is_anonymous: true }]) {
    const h = harness({ users: { [uid(1)]: current } });
    assert.equal((await h.readTransferWalletIdentity(other))?.photoUrl, null); assert.deepEqual(h.calls.sign, []);
  }
  const offline = harness({ dbError: true });
  assert.equal((await offline.readTransferWalletIdentity(other))?.handle, "verified_handle");
  assert.equal(await offline.readTransferWalletIdentity("invalid"), null);
});

test("receipt identity is reverse+forward registry verified, never inferred from email or editable nicknames", async () => {
  const h = harness(); const result = await h.readActivityIdentities(address, [item()]);
  assert.equal(result.find(identity => identity.address === other)?.handle, "verified_handle");
  assert.equal(result.find(identity => identity.address === other)?.photoUrl, googlePhoto(other));
  assert.doesNotMatch(JSON.stringify(result), /nonimaharani|email|user_metadata|identities|user_id|googleusercontent/);
  // One reverse and one forward registry batch (never per-wallet simulations) verify the receipt participants.
  assert.equal(h.calls.batches.length, 2); assert.deepEqual(h.calls.registry, []);
  assert.deepEqual(h.calls.sign, []);
});

test("the names on an Activity page are read once for every server, whoever asks, and an unread registry is never kept", async () => {
  const kept = new Map<string, unknown>(), names = () => [...kept].filter(([key]) => key.includes("activity-names"));
  const down = harness({ kept, ledgerError: true });
  assert.equal((await down.readActivityIdentities(address, [item()])).find(identity => identity.address === other)?.handle, null);
  assert.equal(names().length, 0, "wallets without a name because the registry was down are asked again");
  const first = harness({ kept }), second = harness({ kept });
  await first.readActivityIdentities(address, [item()]);
  assert.equal(first.calls.batches.length, 2);
  // The other side of the same payment, on another server: the same two wallets, in another order.
  const result = await second.readActivityIdentities(other, [item(address)]);
  assert.equal(result.find(identity => identity.address === other)?.handle, "verified_handle");
  assert.equal(second.calls.batches.length, 0, "no registry read");
  assert.equal(names().length, 1);
  assert.doesNotMatch(JSON.stringify(names()), /photo|user|email/i, "names only: no photo, account or viewer");
  // A donor list keeps reading the registry itself.
  await second.readActivityIdentities(address, [item()], new Map());
  assert.equal(second.calls.batches.length, 2);
});

test("a face is asked of Auth once for every server: only its v is kept, an anonymous account has none, an outage is not kept", async () => {
  const kept = new Map<string, unknown>(), faces = () => [...kept].filter(([key]) => key.includes("account-photo"));
  for (const outage of [{ authError: true }, { authThrows: true }]) {
    const down = harness({ kept, ...outage });
    assert.equal((await down.readActivityIdentities(address, [item()]))[1].photoUrl, null);
    assert.deepEqual(faces(), [], "an account that could not be read is asked about again");
  }
  const first = harness({ kept }), second = harness({ kept });
  assert.equal((await first.readActivityIdentities(address, [item()]))[1].photoUrl, googlePhoto(other));
  assert.deepEqual(first.calls.auth, [uid(1)]);
  assert.equal((await second.readActivityIdentities(address, [item()]))[1].photoUrl, googlePhoto(other));
  assert.equal((await second.readTransferWalletIdentity(other))?.photoUrl, googlePhoto(other));
  assert.deepEqual(second.calls.auth, []);
  assert.deepEqual(faces().map(([, value]) => value), [version.accountPhotoVersion({ kind: "google", url: googleUrl })]);
  assert.doesNotMatch(JSON.stringify(faces()), new RegExp(`${uid(1)}|googleusercontent|nonimaharani|email|${other}`));

  const hidden = new Map<string, unknown>();
  for (const calls of [[uid(1)], []]) {
    const h = harness({ kept: hidden, users: { [uid(1)]: { ...user(), is_anonymous: true } } });
    assert.equal((await h.readActivityIdentities(address, [item()]))[1].photoUrl, null);
    assert.deepEqual(h.calls.auth, calls);
  }
});

test("an Anonymous donor gets no face from a photo other screens keep, and their account is not asked about", async () => {
  const kept = new Map<string, unknown>();
  assert.equal((await harness({ kept }).readActivityIdentities(address, [item()]))[1].photoUrl, googlePhoto(other), "their face is kept, from a receipt");
  for (const store of [kept, new Map<string, unknown>()]) for (const shown of [new Map<string, string>(), new Map([[other, uid(2)]])]) {
    const h = harness({ kept: store });
    assert.ok((await h.readActivityIdentities(address, [item()], shown)).every(identity => identity.photoUrl === null));
    assert.deepEqual(h.calls.auth, []);
  }
  assert.equal((await harness({ kept }).readActivityIdentities(address, [item()], new Map([[other, uid(1)]])))[1].photoUrl, googlePhoto(other), "a donation shown by @username has one");
});

test("saved photo opt-outs and a leftover hidden flag are not read: the photo always shows, and no Storage URL is signed", async () => {
  const path = `${uid(1)}/${uid(10)}.jpg`;
  for (const consent of [undefined, false, "true", 1]) {
    const h = harness({ users: { [uid(1)]: user(uid(1), consent, { salapi_avatar_path: path }) } });
    const result = await h.readActivityIdentities(address, [item()]);
    assert.equal(result.find(identity => identity.address === other)?.photoUrl, customPhoto(other, path)); assert.deepEqual(h.calls.sign, []);
  }
  const hidden = harness({ users: { [uid(1)]: user(uid(1), true, { salapi_avatar_path: path, salapi_avatar_hidden: true }) } });
  assert.equal((await hidden.readActivityIdentities(address, [item()]))[1].photoUrl, customPhoto(other, path));
  assert.doesNotMatch(readFileSync(new URL("../lib/server/walletActivityIdentity.ts", import.meta.url), "utf8"), /createSignedUrl|ACCOUNT_AVATAR_BUCKET|salapi_avatar_hidden/);
});

test("photos cover both confirmed transfer participants and exact recipient review", async () => {
  const sender = user(uid(1)), recipient = user(uid(2));
  delete (sender.user_metadata as Record<string, unknown>).salapi_receipt_photo_consent;
  delete (recipient.user_metadata as Record<string, unknown>).salapi_receipt_photo_consent;
  const h = harness({ rows: [{ public_key: address, user_id: uid(1) }, { public_key: other, user_id: uid(2) }], users: { [uid(1)]: sender, [uid(2)]: recipient } });
  assert.ok((await h.readActivityIdentities(address, [item()])).every(identity => identity.photoUrl === googlePhoto(identity.address)));
  const review = harness({ users: { [uid(1)]: { ...sender } } });
  assert.equal((await review.readTransferWalletIdentity(other))?.photoUrl, googlePhoto(other));
});

test("a receipt photo never overrides an anonymous or non-profile donation grant", async () => {
  const donor = user(); delete (donor.user_metadata as Record<string, unknown>).salapi_receipt_photo_consent;
  const h = harness({ users: { [uid(1)]: donor } });
  assert.ok((await h.readActivityIdentities(address, [item()], new Map())).every(identity => identity.photoUrl === null));
  assert.deepEqual(h.calls.sign, []);
});

test("a verified Google account returns only the allowlisted actual photo and public identity", async () => {
  const h = harness({ users: { [uid(1)]: user(uid(1), true) } });
  const result = await h.readActivityIdentities(address, [item()]);
  assert.equal(result.find(identity => identity.address === other)?.photoUrl, googlePhoto(other));
  assert.deepEqual(h.calls.auth, [uid(1)]); assert.deepEqual(h.calls.sign, []);
  assert.deepEqual(Object.keys(result[1]).sort(), ["address", "handle", "photoUrl"]);
});

test("the photo lookup starts without waiting for the optional two-step registry handle", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const path = `${uid(1)}/${uid(10)}.jpg`;
  const h = harness({ users: { [uid(1)]: user(uid(1), true, { salapi_avatar_path: path }) }, ledgerGate: gate });
  const pending = h.readActivityIdentities(address, [item()]);
  for (let index = 0; index < 18; index++) await Promise.resolve();
  assert.deepEqual(h.calls.auth, [uid(1)]);
  assert.equal(h.calls.batches.length, 1, "Registry work is still pending (the forward batch waits on the reverse one)");
  release(); const identities = await pending;
  assert.equal(identities[1].handle, "verified_handle");
  assert.equal(identities[1].photoUrl, customPhoto(other, path));
});

test("a custom photo is named only when owned by the mapped user, and only by its public URL (no user id, path or signed URL)", async () => {
  const path = `${uid(1)}/${uid(10)}.jpg`;
  const h = harness({ users: { [uid(1)]: user(uid(1), true, { salapi_avatar_path: path }) } });
  const result = await h.readActivityIdentities(address, [item()]);
  assert.equal(result[1].photoUrl, customPhoto(other, path));
  assert.doesNotMatch(JSON.stringify(result), new RegExp(`${uid(1)}|${uid(10)}|storage|sign|token|googleusercontent`));
  assert.deepEqual(h.calls.sign, []);
  // A saved path under another account's id is never followed: that account shows its Google photo.
  const foreign = harness({ users: { [uid(1)]: user(uid(1), true, { salapi_avatar_path: `${uid(2)}/${uid(10)}.jpg` }) } });
  assert.equal((await foreign.readActivityIdentities(address, [item()]))[1].photoUrl, googlePhoto(other));
});

test("a donation shown by @username shows the Google photo", async () => {
  const h = harness();
  const identities = await h.readActivityIdentities(address, [item()], new Map([[other, uid(1)]]));
  assert.equal(identities[1].photoUrl, googlePhoto(other));
  assert.doesNotMatch(JSON.stringify(identities), /email|user_metadata|user_id|nonimaharani/);
});

test("public donors use exactly two canonical registry batches for ten unique wallets, including archived mappings", async () => {
  const addresses = Array.from({ length: 10 }, (_, index) => wallet(index + 20));
  const handles = Object.fromEntries(addresses.map((address, index) => [address, `donor_${index}`]));
  const h = harness({ handles });
  const result = await h.readActivityIdentities(addresses[0], [...addresses, ...addresses].map(address => item(address)), new Map());
  assert.equal(result.length, 10);
  assert.deepEqual(Array.from(result, identity => identity.handle), Object.values(handles));
  assert.equal(h.calls.batches.length, 2);
  assert.deepEqual(h.calls.batches.map(keys => keys.length), [10, 10]);
  assert.deepEqual(h.calls.registry, [], "Donor pages never fan out to per-wallet simulations");
  for (const [index, keys] of h.calls.batches.entries()) for (const key of keys) {
    assert(key.type === "contractData");
    assert.equal(sdk.Address.fromScAddress(key.contractData.contract).toString(), registry);
    assert.equal(key.contractData.durability.value, sdk.xdr.ContractDataDurability.persistent.value);
    assert.equal(sdk.scValToNative(key.contractData.key)[0], index === 0 ? "Owner" : "Name");
  }
  assert.ok(result.every(identity => identity.photoUrl === null));
  assert.deepEqual(h.calls.sign, []);
});

test("donor batch verification refuses missing, malformed and reverse-forward mismatched usernames", async () => {
  const cases: { handles: Record<string, string>; resolves?: Record<string, string> }[] = [
    { handles: {} },
    { handles: { [other]: "@not_a_handle" } },
    { handles: { [other]: "x" } },
    { handles: { [other]: "valid_name" }, resolves: {} },
    { handles: { [other]: "valid_name" }, resolves: { valid_name: unrelated } },
  ];
  for (const options of cases) {
    const h = harness(options), result = await h.readActivityIdentities(other, [item()], new Map());
    assert.equal(result[0].handle, null);
    assert.deepEqual(h.calls.registry, []);
    assert.doesNotMatch(JSON.stringify(result), /nonimaharani|email|user_metadata/);
  }
});

test("donor registry batches reject duplicate, unrelated, wrong-contract and mismatched value keys", async () => {
  const strangerContract = sdk.StrKey.encodeContract(Buffer.alloc(32, 17));
  for (const fault of ["duplicate", "unrequested", "wrong-contract", "temporary", "body-contract", "body-key", "body-durability", "malformed", "wrong-type"] as const) {
    for (const phase of [1, 2]) {
      const h = harness({ ledgerEntries: (keys, call) => {
        const key = keys[0], value = call === 1 ? sdk.nativeToScVal("verified_handle", { type: "string" }) : new sdk.Address(other).toScVal();
        if (call !== phase) return { latestLedger: 500, entries: [registryEntry(key, value)] };
        assert(key.type === "contractData");
        const [variant] = sdk.scValToNative(key.contractData.key);
        const argument = variant === "Owner" ? new sdk.Address(other).toScVal() : sdk.nativeToScVal("verified_handle", { type: "string" });
        const wrongContract = registryKey(variant, argument, strangerContract);
        const wrongArgument = registryKey(variant, variant === "Owner" ? new sdk.Address(unrelated).toScVal() : sdk.nativeToScVal("other_handle", { type: "string" }));
        const temporary = registryKey(variant, argument, registry, false);
        const entries = fault === "duplicate" ? [registryEntry(key, value), registryEntry(key, value)]
          : fault === "unrequested" ? [registryEntry(wrongArgument, value)]
          : fault === "wrong-contract" ? [registryEntry(wrongContract, value)]
          : fault === "temporary" ? [registryEntry(temporary, value)]
          : fault === "body-contract" ? [registryEntry(key, value, wrongContract)]
          : fault === "body-key" ? [registryEntry(key, value, wrongArgument)]
          : fault === "body-durability" ? [registryEntry(key, value, temporary)]
          : fault === "wrong-type" ? [registryEntry(key, call === 1 ? sdk.xdr.ScVal.scvSymbol("verified_handle") : sdk.nativeToScVal(other, { type: "string" }))]
          : [registryEntry(key, sdk.xdr.ScVal.scvU32(123))];
        return { latestLedger: 500, entries };
      } });
      const result = await h.readActivityIdentities(other, [item()], new Map());
      assert.equal(result[0].handle, null, `${fault} in batch ${phase}`);
    }
  }
});

test("donor registry outages and the shared twelve-second deadline preserve independent permitted photos", async () => {
  for (const options of [{ ledgerError: true }, { ledgerAdvanceMs: 12_001 }]) {
    const h = harness(options), result = await h.readActivityIdentities(other, [item()], new Map([[other, uid(1)]]));
    assert.equal(result[0].handle, null);
    assert.ok(h.calls.batches.length <= 1, "Deadline cannot start another registry request");
    assert.deepEqual(h.calls.registry, []);
  }
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const h = harness({ ledgerGate: gate });
  const pending = h.readActivityIdentities(other, [item()], new Map([[other, uid(1)]]));
  for (let index = 0; index < 18; index++) await Promise.resolve();
  assert.deepEqual(h.calls.auth, [uid(1)]);
  release(); const result = await pending;
  assert.equal(result[0].photoUrl, googlePhoto(other));
  assert.equal(result[0].handle, "verified_handle");
});

test("donor photo grants bind the exact account owner and never fall back to a receipt photo", async () => {
  for (const grants of [new Map<string, string>(), new Map([[other, uid(2)]]), new Map([[unrelated, uid(1)]])]) {
    const h = harness({ users: { [uid(1)]: user(uid(1), true) } });
    const identities = await h.readActivityIdentities(address, [item()], grants);
    assert.ok(identities.every(identity => identity.photoUrl === null));
    assert.deepEqual(h.calls.sign, []);
    assert.ok(!h.calls.targets[0].includes(unrelated));
  }
});

test("a named donor's custom photo is that photo's public URL, keyed by the donor wallet the list already shows", async () => {
  const path = `${uid(1)}/${uid(10)}.jpg`;
  const h = harness({ users: { [uid(1)]: user(uid(1), false, { salapi_avatar_path: path }) } });
  const identities = await h.readActivityIdentities(address, [item()], new Map([[other, uid(1)]]));
  assert.equal(identities[1].photoUrl, customPhoto(other, path));
  assert.deepEqual(h.calls.sign, []);
});

test("stale reverse mapping, malformed handles and arbitrary provider photo URLs fail closed", async () => {
  for (const handle of ["verified_handle", "@fake", "<script>", "x"]) {
    const current = user(uid(1), true); current.identities[0].identity_data.avatar_url = "https://googleusercontent.com.evil.invalid/a";
    const h = harness({ handles: { [other]: handle }, resolves: { [handle]: unrelated }, users: { [uid(1)]: current } });
    const identities = await h.readActivityIdentities(address, [item()]);
    assert.equal(identities[1].handle, null); assert.equal(identities[1].photoUrl, null);
  }
});

test("unrelated, duplicate and malformed custody mappings cannot grant private-photo reads", async () => {
  for (const rows of [[{ public_key: unrelated, user_id: uid(1) }], [{ public_key: other, user_id: "not-a-user-id" }],
    [{ public_key: other, user_id: uid(1) }, { public_key: other, user_id: uid(2) }]]) {
    const h = harness({ rows, users: { [uid(1)]: user(uid(1), true), [uid(2)]: user(uid(2), true) } });
    const identities = await h.readActivityIdentities(address, [item()]);
    assert.ok(identities.every(identity => identity.photoUrl === null)); assert.deepEqual(h.calls.auth, []); assert.deepEqual(h.calls.sign, []);
  }
  const mismatch = harness({ users: { [uid(1)]: user(uid(2), true) } });
  assert.ok((await mismatch.readActivityIdentities(address, [item()])).every(identity => identity.photoUrl === null));
});

test("identity reads are deduplicated, bounded to twelve confirmed participants and three registry workers", async () => {
  const items = Array.from({ length: 24 }, (_, index) => item(wallet(index + 20)));
  items[0].fee = { status: "available", payer: other, amountStroops: "100", paidByWallet: false, transactionHash: "a".repeat(64), feeBump: false };
  const h = harness(); const identities = await h.readActivityIdentities(address, [...items, ...items]);
  assert.equal(identities.length, 12); assert.equal(identities[0].address, address);
  assert.equal(new Set(h.calls.targets[0]).size, 12); assert.equal(h.calls.limit, 13); assert.ok(h.calls.maxActive <= 3);
  assert.ok(h.calls.registry.length <= 24); assert.ok(h.calls.auth.length <= 12);
});

test("invalid viewer, DB/Auth outage and shared deadline preserve safe wallet fallbacks without private leakage", async () => {
  const invalid = harness(); assert.deepEqual(Array.from(await invalid.readActivityIdentities("secret-or-unknown", [item()])), []); assert.deepEqual(invalid.calls.columns, []);
  for (const options of [{ dbError: true }, { authError: true }, { authThrows: true }, { deadline: true }]) {
    const h = harness(options); const identities = await h.readActivityIdentities(address, [item()]);
    assert.ok(identities.every(identity => identity.photoUrl === null)); assert.deepEqual(h.calls.sign, []);
  }
});

test("public Arisan display reads two-way registry handles without private wallet, Auth or Storage reads", async () => {
  const h = harness({ users: { [uid(1)]: user(uid(1), true) } });
  const result = await h.readArisanWalletIdentities([address, other], false);
  assert.equal(result[1].handle, "verified_handle");
  assert.ok(result.every(identity => identity.photoUrl === null));
  assert.deepEqual(h.calls.columns, []); assert.deepEqual(h.calls.auth, []); assert.deepEqual(h.calls.sign, []);
});

test("Arisan public registry handles remain available when optional photo database or Auth reads fail", async () => {
  for (const failure of [{ adminThrows: true }, { dbError: true }, { authError: true }, { authThrows: true }]) {
    const h = harness({ ...failure, users: { [uid(1)]: user(uid(1), true) } });
    const result = await h.readArisanWalletIdentities([other], true);
    assert.equal(result[0].handle, "verified_handle"); assert.equal(result[0].photoUrl, null);
    assert.deepEqual(h.calls.sign, []);
  }
});

test("Activity keeps verified public usernames during optional photo database outages", async () => {
  for (const failure of [{ adminThrows: true }, { dbError: true }, { authError: true }]) {
    const h = harness(failure), result = await h.readActivityIdentities(address, [item()]);
    assert.equal(result[1].handle, "verified_handle"); assert.equal(result[1].photoUrl, null);
    assert.deepEqual(h.calls.sign, []);
  }
});

test("a slow photo DB cannot serialize the remaining receipt username verifications", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const addresses = [20, 21, 22, 23, 24].map(wallet);
  const handles = Object.fromEntries(addresses.map((address, i) => [address, `verified_${i}`]));
  const h = harness({ dbGate: gate, handles });
  const pending = h.readActivityIdentities(address, addresses.map(address => item(address)));
  for (let index = 0; index < 45; index++) await Promise.resolve();
  assert.equal(h.calls.batches.length, 2, "Both registry batches finish while the photo DB is still pending");
  assert.ok(h.calls.maxActive <= 3); assert.deepEqual(h.calls.auth, []);
  release(); const result = await pending; assert.equal(result.filter(identity => identity.handle).length, 5);
});

test("private Arisan photos bind mapped nonanonymous owners, with no consent setting", async () => {
  for (const consent of [true, false]) {
    const confirmed = harness({ users: { [uid(1)]: user(uid(1), consent) } });
    assert.equal((await confirmed.readArisanWalletIdentities([other], true))[0].photoUrl, googlePhoto(other));
  }
  for (const current of [{ ...user(uid(1), true), is_anonymous: true }, { ...user(uid(1), true), is_anonymous: undefined }, user(uid(2), true)]) {
    const h = harness({ users: { [uid(1)]: current as ReturnType<typeof user> } });
    assert.equal((await h.readArisanWalletIdentities([other], true))[0].photoUrl, null);
    assert.deepEqual(h.calls.sign, []);
  }
});

test("Arisan identities support twenty validated members, refuse duplicates/oversize/invalid addresses, and retain three workers", async () => {
  const addresses = Array.from({ length: 20 }, (_, index) => wallet(index + 20));
  const h = harness();
  assert.equal((await h.readArisanWalletIdentities(addresses, true)).length, 20);
  assert.equal(h.calls.limit, 21); assert.ok(h.calls.maxActive <= 3);
  for (const bad of [[...addresses, wallet(41)], [address, address], [address, "not-a-wallet"]]) {
    const invalid = harness();
    assert.equal((await invalid.readArisanWalletIdentities(bad, true)).length, 0);
    assert.deepEqual(invalid.calls.columns, []); assert.deepEqual(invalid.calls.registry, []);
  }
});

const quote = (seconds = 0, status: "fresh" | "stale" = "fresh"): MarketPriceResult => {
  const updatedAt = Math.floor(Date.now() / 1000) - seconds;
  return { status, source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { prices: { usd: .2, php: 12, idr: 3000, vnd: 5000 }, updatedAt }, usdc: { prices: { usd: .98, php: 58, idr: 15000, vnd: 25000 }, updatedAt },
  } };
};

test("USDC equivalent uses both market quotes and stays separate from exact transferred XLM units", () => {
  const amount = "4461538462", result = activityUsdcEquivalent(amount, XLM_ACTIVITY_ASSET, quote());
  assert.ok(result); assert.ok(Math.abs(result.amount - 446.1538462 * .2 / .98) < 1e-10); assert.equal(result.status, "fresh");
  assert.equal(activityUsdcEquivalent(amount, USDC_ACTIVITY_ASSET, quote()), null);
  const tiny = activityUsdcEquivalent("1", XLM_ACTIVITY_ASSET, quote()); assert.ok(tiny && tiny.amount > 0);
});

test("expired, malformed and missing prices never become fabricated zero USDC equivalents", () => {
  for (const prices of [quote(301), { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } as const]) assert.equal(activityUsdcEquivalent("10000000", XLM_ACTIVITY_ASSET, prices), null);
  const malformed = quote(); if (malformed.status !== "unavailable") malformed.assets.usdc.prices.usd = 0;
  assert.equal(activityUsdcEquivalent("10000000", XLM_ACTIVITY_ASSET, malformed), null);
  for (const amount of ["-1", "1.1", "NaN", "1e8", "01"]) assert.equal(activityUsdcEquivalent(amount, XLM_ACTIVITY_ASSET, quote()), null);
  assert.equal(activityUsdcEquivalent("10000000", XLM_ACTIVITY_ASSET, quote(150))?.status, "stale");
  assert.equal(activityUsdcEquivalent("10000000", XLM_ACTIVITY_ASSET, quote(0, "stale"))?.status, "stale");
});
