import "server-only";
import { Account, Address, BASE_FEE, Contract, nativeToScVal, Networks, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { accountPhotoSource } from "@/lib/account-photo";
import { publicAccountPhotoPath } from "@/lib/public-account-photo";
import { accountPhotoVersion } from "@/lib/server/accountPhotoVersion";
import { NAMES_TAG, publicCatalogSnapshot } from "./publicCatalogSnapshot";
import { CONTRACTS, RPC_URL } from "./stellar";
import type { WalletActivityIdentity, WalletActivityItem } from "../wallet-activity";

const MAX_IDENTITIES = 12;
const WORKERS = 3;
// One Auth read per mapped participant (at most twelve): six at a time is two rounds instead of four.
const PHOTO_WORKERS = 6;
const DEADLINE_MS = 4_000;
const DONATION_IDENTITY_DEADLINE_MS = 12_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validAddress = (value: string | null): value is string => typeof value === "string" && StrKey.isValidEd25519PublicKey(value);

async function beforeDeadline<T>(promise: PromiseLike<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw Error("Identity deadline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([Promise.resolve(promise), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error("Identity deadline")), remaining); })]);
  } finally { if (timer) clearTimeout(timer); }
}

/** Read-only simulation: no private key, signing, submission or provisioning. */
async function publicHandle(address: string, deadline: number): Promise<string | null> {
  try {
    const server = new rpc.Server(RPC_URL, { timeout: Math.max(1, deadline - Date.now()) });
    const call = async (method: string, argument: ReturnType<Address["toScVal"]>) => {
      const transaction = new TransactionBuilder(new Account(address, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
        .addOperation(new Contract(CONTRACTS.usernameRegistry).call(method, argument)).setTimeout(30).build();
      const response = await beforeDeadline(server.simulateTransaction(transaction), deadline);
      if (!rpc.Api.isSimulationSuccess(response) || !response.result) throw Error("Registry unavailable");
      return scValToNative(response.result.retval);
    };
    const handle: unknown = await call("username_of", new Address(address).toScVal());
    if (typeof handle !== "string" || !/^[a-z0-9_]{3,32}$/.test(handle)) return null;
    // Never trust a nickname or a stale reverse mapping as address ownership.
    return await call("resolve", nativeToScVal(handle, { type: "string" })) === address ? handle : null;
  } catch { return null; }
}

function usernameLedgerKey(variant: "Owner" | "Name", value: xdr.ScVal): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(CONTRACTS.usernameRegistry).toScAddress(),
    key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(variant), value]),
    durability: xdr.ContractDataDurability.persistent,
  }));
}

/** One reverse batch and one forward batch cover the whole public donor page.
 * Per-wallet simulations exhausted the old shared deadline before even one
 * two-way verification could finish. These are read-only canonical registry
 * entries, never account metadata, signing, submission or restoration.
 */
async function registryHandles(addresses: string[], deadline: number, strict: boolean): Promise<Map<string, string>> {
  try {
    const server = new rpc.Server(RPC_URL, { timeout: Math.max(1, deadline - Date.now()) });
    const read = async (keys: xdr.LedgerKey[], valueType: "scvString" | "scvAddress") => {
      const response = await beforeDeadline(server.getLedgerEntries(...keys), deadline);
      if (!Number.isSafeInteger(response.latestLedger) || response.latestLedger <= 0
        || !Array.isArray(response.entries) || response.entries.length > keys.length) throw Error("Invalid registry batch");
      const requested = new Set(keys.map(key => key.toXdr("base64")));
      const values = new Map<string, unknown>();
      for (const entry of response.entries) {
        const encoded = entry.key.toXdr("base64");
        if (!requested.has(encoded) || values.has(encoded)) throw Error("Unexpected registry key");
        if (entry.val.type !== "contractData" || entry.key.type !== "contractData") throw Error("Mismatched registry value");
        const data = entry.val.contractData, key = entry.key.contractData;
        if (!data.contract.equals(key.contract)
          || !data.key.equals(key.key)
          || data.durability.value !== key.durability.value
          || data.val.type !== valueType) throw Error("Mismatched registry value");
        // RPC also returns archived persistent entries (liveUntilLedgerSeq=0).
        // They remain canonical stored mappings and simulations can auto-restore
        // them. Displaying the verified mapping here does not restore any state.
        values.set(encoded, scValToNative(data.val));
      }
      return values;
    };
    const reverseKeys = addresses.map(address => usernameLedgerKey("Owner", new Address(address).toScVal()));
    const reverse = await read(reverseKeys, "scvString");
    const candidates = addresses.flatMap((address, index) => {
      const handle = reverse.get(reverseKeys[index].toXdr("base64"));
      return typeof handle === "string" && /^[a-z0-9_]{3,32}$/.test(handle) ? [{ address, handle }] : [];
    });
    if (!candidates.length) return new Map();
    const names = [...new Set(candidates.map(candidate => candidate.handle))];
    const forwardKeys = names.map(handle => usernameLedgerKey("Name", nativeToScVal(handle, { type: "string" })));
    const forward = await read(forwardKeys, "scvAddress");
    const verified = new Map(names.map((handle, index) => [handle, forward.get(forwardKeys[index].toXdr("base64"))]));
    return new Map(candidates.filter(candidate => verified.get(candidate.handle) === candidate.address)
      .map(candidate => [candidate.address, candidate.handle]));
  } catch (error) {
    if (strict) throw error;
    return new Map();
  }
}

function publicDonationHandles(addresses: string[], deadline: number): Promise<Map<string, string>> {
  return registryHandles(addresses, deadline, false);
}

/** The names on one Activity page, by its wallets (sorted, joined by commas): the two registry batches one after the other
 *  were 0.8 s each of every opening (30 Dec 2026). Kept in the shared public snapshot, so after a minute the last names
 *  answer at once while they are read again, and a claim or a rename drops them (forgetWalletUsername). An @username given
 *  up stays reserved for its owner, so a name that is a read behind never names someone else. A registry that could not be
 *  read is never kept. */
const pageHandles = publicCatalogSnapshot(["activity-names", CONTRACTS.usernameRegistry], async (wallets: string) => {
  try { return { ok: true, names: [...await registryHandles(wallets.split(","), Date.now() + DEADLINE_MS, true)] }; }
  catch { return { ok: false, names: [] as [string, string][] }; }
}, NAMES_TAG);

/** The same two-way registry batch, but a registry that cannot be read throws (the public photo lookup's gate). */
export function readRegistryHandles(addresses: string[], deadline: number): Promise<Map<string, string>> {
  return registryHandles(addresses, deadline, true);
}

/** Called only for confirmed receipt participants. An account's photo is shown
 * wherever that person appears to others (owner decision, 4 Dec 2026), except a
 * donor list: there a photo needs a validated, persisted nonanonymous display
 * row (never request input), each binding the wallet to its account owner, so
 * an Anonymous donor never gets a face. Optional identity failure cannot hide a
 * confirmed financial movement. A photo is always the same-origin public photo
 * URL (lib/public-account-photo.ts): other people never get a storage path, a
 * signed Storage URL, a user id or the raw Google URL.
 */
export async function readActivityIdentities(viewer: string, items: WalletActivityItem[], donationPhotoOwners?: ReadonlyMap<string, string>): Promise<WalletActivityIdentity[]> {
  if (!validAddress(viewer)) return [];
  const addresses = [...new Set([viewer, ...items.flatMap(item => [item.counterparty, item.fee.status === "available" ? item.fee.payer : null])].filter(validAddress))].slice(0, MAX_IDENTITIES);
  // Up to twelve participants: one reverse and one forward registry batch (the donor list's read), not two
  // simulations per wallet behind three workers.
  return readVerifiedIdentities(addresses, MAX_IDENTITIES, true, donationPhotoOwners, false, true, true);
}

/** Addresses must be derived from a validated contract membership read, never
 * caller input. Member photos are read only for a verified member of that room.
 */
export async function readArisanWalletIdentities(addresses: readonly string[], allowPhotos: boolean): Promise<WalletActivityIdentity[]> {
  if (addresses.length > 20 || addresses.some(address => !validAddress(address)) || new Set(addresses).size !== addresses.length) return [];
  return readVerifiedIdentities([...addresses], 20, allowPhotos, undefined, true, true);
}

/** Called after a signed-in request resolves the exact reviewed username to
 * this address. Public handle verification and the photo run in parallel.
 * Never use arbitrary request addresses without that registry binding.
 */
export async function readTransferWalletIdentity(address: string): Promise<WalletActivityIdentity | null> {
  if (!validAddress(address)) return null;
  return (await readVerifiedIdentities([address], 1, true, undefined, true, true))[0] ?? null;
}

async function readVerifiedIdentities(addresses: string[], limit: number, allowPhotos: boolean, donationPhotoOwners?: ReadonlyMap<string, string>, nonanonymousOwners = false, publicFallbackOnPhotoFailure = false, batchHandles = false): Promise<WalletActivityIdentity[]> {
  const result = addresses.map(address => ({ address, handle: null, photoUrl: null } as WalletActivityIdentity));
  const deadline = Date.now() + (donationPhotoOwners !== undefined ? DONATION_IDENTITY_DEADLINE_MS : DEADLINE_MS);
  const owners = new Map<string, string>();
  let admin: ReturnType<typeof createSupabaseAdmin> | null = null;
  let photoDatabaseFailed = false;
  const ownersRead = (async () => {
    if (!allowPhotos) return;
    try {
      admin = createSupabaseAdmin();
      const { data, error } = await beforeDeadline(admin.from("wallets").select("public_key,user_id").in("public_key", addresses)
        .limit(limit + 1).abortSignal(AbortSignal.timeout(DEADLINE_MS)), deadline);
      if (!error && Array.isArray(data) && data.length <= limit) {
        const duplicates = new Set<string>();
        for (const row of data) {
          if (!addresses.includes(row.public_key) || typeof row.user_id !== "string" || !UUID.test(row.user_id)) continue;
          // A wallet two accounts claim shows no photo; the same account listed twice is still that account (as the
          // public photo route reads it, lib/server/publicAccountPhoto.ts).
          if (owners.has(row.public_key) && owners.get(row.public_key) !== row.user_id) duplicates.add(row.public_key);
          owners.set(row.public_key, row.user_id);
        }
        for (const duplicate of duplicates) owners.delete(duplicate);
      }
    } catch {
      photoDatabaseFailed = true;
      // A missing photo database cannot suppress public registry verification.
      admin = null; owners.clear();
    }
  })();
  // Public usernames are independent of optional photo database availability.
  // In particular, a slow DB must not consume their entire shared deadline.
  if (!publicFallbackOnPhotoFailure) await ownersRead;
  if (photoDatabaseFailed && !publicFallbackOnPhotoFailure) return result;
  const workers = async (read: (identity: WalletActivityIdentity) => Promise<void>, count = WORKERS) => {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(count, addresses.length) }, async () => {
      while (next < result.length && Date.now() < deadline) await read(result[next++]);
    }));
  };
  const handlesRead = batchHandles || donationPhotoOwners !== undefined
    ? (donationPhotoOwners === undefined ? pageHandles([...addresses].sort().join(",")).then(({ names }) => new Map(names)) : publicDonationHandles(addresses, deadline)).then(handles => { for (const identity of result) identity.handle = handles.get(identity.address) ?? null; })
    : workers(async identity => { identity.handle = await publicHandle(identity.address, deadline); });
  const photosRead = (async () => {
    await ownersRead;
    await workers(async identity => {
        const ownerId = owners.get(identity.address);
        if (!admin || !ownerId || Date.now() >= deadline) return;
        try {
          // Bounded, confirmed receipt participants only. Never list auth users.
          const { data, error } = await beforeDeadline(admin.auth.admin.getUserById(ownerId), deadline);
          const user = data.user;
          if (error || !user || user.id !== ownerId || Date.now() >= deadline) return;
          if (nonanonymousOwners && user.is_anonymous !== false) return;
          // A donor list shows a face only for a donation shown by @username; an Anonymous donor never gets one.
          if (donationPhotoOwners !== undefined && donationPhotoOwners.get(identity.address) !== ownerId) return;
          // The custom photo, else the Google photo (lib/account-photo.ts), served by Salapi's own public photo route
          // as a re-encoded copy. That route serves only signed-up (nonanonymous) accounts, so no other photo is named.
          const source = accountPhotoSource(user);
          if (source.kind === "initials" || user.is_anonymous !== false) return;
          identity.photoUrl = publicAccountPhotoPath(identity.address, accountPhotoVersion(source));
        } catch { /* No readable photo means initials, never a fake face. */ }
    }, PHOTO_WORKERS);
  })();
  // Separate bounded queues: a slow photo service cannot hold up registry
  // verification for the remaining receipt participants.
  await Promise.all([handlesRead, photosRead]);
  return result;
}
