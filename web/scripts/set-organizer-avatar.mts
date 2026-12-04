// Sets a Salapi account's profile photo from a local image, for an owner who consented to it (Stellar TESTNET
// registry; Supabase service role). It is the app's own photo change, run by an operator:
//   - the user is resolved as the seed script does: username registry `resolve` → wallet (checked back with
//     `username_of`) → exactly one public.wallets row → a non-anonymous auth user;
//   - the image goes through the SAME pipeline as an upload in the app (lib/server/accountPhotoImage.ts: signature
//     check, sharp decode with a pixel limit, one still frame, EXIF rotation, 512 × 512 cover crop, JPEG q85, 512 KB);
//   - it is stored privately at account-avatars/<userId>/<uuid>.jpg, then user_metadata.salapi_avatar_path is set with
//     admin.updateUserById, merging the account's existing metadata (no other key is dropped or changed) and clearing
//     an earlier "Remove photo" (salapi_avatar_hidden);
//   - the previous custom photo file is deleted only after a fresh read confirms the change.
// The photo is then shown wherever that person appears (lib/public-account-photo.ts). Nothing secret is printed:
// no key, token, signed URL or email.
//
//   Dry run (default; reads only, writes nothing):
//     node --env-file=.env.local --experimental-strip-types scripts/set-organizer-avatar.mts --username @primelendrow --photo ./primelendrow.jpg
//   Execute:
//     node --env-file=.env.local --experimental-strip-types scripts/set-organizer-avatar.mts --username @primelendrow --photo ./primelendrow.jpg --execute
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { Account, Address, BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { ACCOUNT_AVATAR_BUCKET, ACCOUNT_AVATAR_HIDDEN_KEY, ACCOUNT_AVATAR_METADATA_KEY, ownedAccountPhotoPath } from "../lib/account-photo.ts";
import { processAccountPhoto } from "../lib/server/accountPhotoImage.ts";

/** The Testnet username registry (lib/server/stellar.ts CONTRACTS.usernameRegistry; a unit test keeps them equal). */
export const USERNAME_REGISTRY = "CDDINUQXTF6SHZN2ZJ36IT7P4YOJ3OZN3H6LTYHVCQ35YYO7YTAWM4G3";
const USERNAME = /^[a-z0-9_]{3,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_INPUT_BYTES = 16 * 1024 * 1024;

export type AvatarOptions = { username: string; photo: string; execute: boolean };

type Result<T> = { data: T; error: unknown };
type AdminUser = { id: string; is_anonymous?: boolean; user_metadata?: Record<string, unknown> };
/** The slice of the service-role client this script uses (lib/supabase/admin.ts makes the same client). */
export type AvatarAdmin = {
  from(table: "wallets"): { select(columns: string): { eq(column: string, value: string): { limit(count: number): PromiseLike<Result<unknown[] | null>> } } };
  auth: { admin: {
    getUserById(id: string): Promise<Result<{ user: AdminUser | null }>>;
    updateUserById(id: string, attributes: { user_metadata: Record<string, unknown> }): Promise<Result<{ user: AdminUser | null }>>;
  } };
  storage: { from(bucket: string): {
    upload(path: string, body: Buffer, options: { contentType: string; cacheControl: string; upsert: boolean }): Promise<Result<{ path: string } | null>>;
    createSignedUrl(path: string, seconds: number): Promise<Result<{ signedUrl: string } | null>>;
    remove(paths: string[]): Promise<Result<unknown>>;
  } };
};
export type AvatarDeps = {
  /** Registry reads (read-only simulations). */
  resolveUsername(username: string): Promise<unknown>;
  usernameOf(wallet: string): Promise<unknown>;
  /** Null when no Supabase service-role env was given (dry run only). */
  admin: AvatarAdmin | null;
  readPhoto(path: string): Buffer;
  uuid(): string;
  log(line: string): void;
};

const USAGE = `Usage:
  node --env-file=.env.local --experimental-strip-types scripts/set-organizer-avatar.mts --username @name --photo ./photo.jpg [--execute]
Dry run by default (reads only). --execute uploads the photo and sets it on the account.`;

export function parseAvatarArgs(argv: readonly string[]): AvatarOptions {
  let username = "", photo = "", execute = false;
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    const value = () => { const next = argv[++index]; if (next === undefined || next.startsWith("--")) throw new Error(`${flag} needs a value.\n${USAGE}`); return next; };
    if (flag === "--username") username = value().trim().replace(/^@/, "").toLowerCase();
    else if (flag === "--photo") photo = value();
    else if (flag === "--execute") execute = true;
    else if (flag === "--help" || flag === "-h") throw new Error(USAGE);
    else throw new Error(`Unknown option ${flag}.\n${USAGE}`);
  }
  if (!USERNAME.test(username)) throw new Error(`--username must be a 3-32 character Salapi username.\n${USAGE}`);
  if (!photo) throw new Error(`--photo is required.\n${USAGE}`);
  return { username, photo, execute };
}

function failed(result: Result<unknown>) { return !!result.error; }

/** Registry → wallet → one wallets row → non-anonymous auth user (the seed script's rule). */
async function resolveAccount(username: string, deps: AvatarDeps) {
  let wallet: unknown;
  try { wallet = await deps.resolveUsername(username); } catch { throw new Error(`@${username} is not registered in the Testnet username registry.`); }
  if (typeof wallet !== "string" || !StrKey.isValidEd25519PublicKey(wallet)) throw new Error(`@${username} does not resolve to a wallet.`);
  const back = await deps.usernameOf(wallet);
  if (back !== username) throw new Error(`@${username} resolves to ${wallet}, but that wallet's registered username is ${String(back)}.`);
  if (!deps.admin) return { wallet, user: null };
  const owners = await deps.admin.from("wallets").select("user_id,public_key").eq("public_key", wallet).limit(2);
  if (failed(owners) || !Array.isArray(owners.data) || owners.data.length !== 1)
    throw new Error(`No single public.wallets row holds @${username}'s registered wallet ${wallet}.`);
  const ownerId = (owners.data[0] as { user_id?: unknown }).user_id;
  if (typeof ownerId !== "string" || !UUID.test(ownerId)) throw new Error(`@${username}'s wallet row has no valid owner.`);
  const user = await readUser(deps.admin, ownerId, username);
  return { wallet, user };
}

async function readUser(admin: AvatarAdmin, ownerId: string, username: string) {
  const read = await admin.auth.admin.getUserById(ownerId);
  const user = read.data?.user;
  if (failed(read) || !user || user.id !== ownerId || user.is_anonymous !== false)
    throw new Error(`@${username}'s wallet owner is not a signed-up (non-anonymous) Salapi account.`);
  return user;
}

/** Keys (never values) whose stored value is not what it was before the change. */
function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.keys(before).filter(key => key !== ACCOUNT_AVATAR_METADATA_KEY && key !== ACCOUNT_AVATAR_HIDDEN_KEY
    && !isDeepStrictEqual(before[key], after[key]));
}

export async function runSetOrganizerAvatar(options: AvatarOptions, deps: AvatarDeps) {
  const { log } = deps;
  log(`${options.execute ? "EXECUTE" : "DRY RUN"}: profile photo for @${options.username}`);

  const input = deps.readPhoto(options.photo);
  if (!input.length || input.length > MAX_INPUT_BYTES) throw new Error(`The photo must be between 1 byte and ${MAX_INPUT_BYTES} bytes.`);
  const image = await processAccountPhoto(input);
  if (!image) throw new Error("The account photo pipeline refused this image (it needs a still JPEG, PNG or WebP up to 4096 × 4096, and the result must fit 512 KB).");
  const meta = await sharp(image).metadata();
  log(`  photo: ${input.length} bytes in → JPEG ${meta.width}×${meta.height}, ${image.length} bytes, sha256 ${createHash("sha256").update(image).digest("hex")}`);

  const { wallet, user } = await resolveAccount(options.username, deps);
  log(`  registry: @${options.username} ↔ ${wallet}`);
  if (!user || !deps.admin) {
    if (options.execute) throw new Error("--execute needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (run with node --env-file=…). Nothing was written.");
    log("  account: not checked (no Supabase service-role env); run with --env-file to check the account too.");
    return { ok: true as const, executed: false };
  }
  const before = { ...(user.user_metadata ?? {}) };
  const previous = ownedAccountPhotoPath(before[ACCOUNT_AVATAR_METADATA_KEY], user.id);
  log(`  account: ${user.id} · current photo ${previous ? "custom" : before[ACCOUNT_AVATAR_HIDDEN_KEY] === true ? "removed (initials)" : "Google or initials"}`);
  const path = `${user.id}/${deps.uuid()}.jpg`;
  if (!ownedAccountPhotoPath(path, user.id)) throw new Error("The new photo path is invalid.");
  if (!options.execute) {
    log(`  would upload ${ACCOUNT_AVATAR_BUCKET}/${path} (private), set ${ACCOUNT_AVATAR_METADATA_KEY} merging ${Object.keys(before).length} existing metadata key(s)`
      + `${previous ? `, then delete ${ACCOUNT_AVATAR_BUCKET}/${previous} once confirmed` : ""}.`);
    log("  Dry run: nothing was written. Add --execute to apply.");
    return { ok: true as const, executed: false };
  }

  const bucket = deps.admin.storage.from(ACCOUNT_AVATAR_BUCKET);
  const uploaded = await bucket.upload(path, image, { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
  if (failed(uploaded) || uploaded.data?.path !== path) throw new Error("The photo upload failed. Nothing was changed on the account.");
  // Readable before the account points at it (the app's own order). The signed URL is not printed.
  const readable = await bucket.createSignedUrl(path, 60);
  if (failed(readable) || !readable.data?.signedUrl) {
    await bucket.remove([path]).catch(() => undefined);
    throw new Error("The uploaded photo could not be read back; it was removed. Nothing was changed on the account.");
  }
  log(`  uploaded ${ACCOUNT_AVATAR_BUCKET}/${path}`);

  // Merge onto the freshest metadata so nothing set since the first read is lost.
  const fresh = await readUser(deps.admin, user.id, options.username);
  const current = { ...(fresh.user_metadata ?? {}) };
  const update = await deps.admin.auth.admin.updateUserById(user.id, {
    user_metadata: { ...current, [ACCOUNT_AVATAR_METADATA_KEY]: path, [ACCOUNT_AVATAR_HIDDEN_KEY]: null },
  }).catch(error => ({ data: { user: null }, error }));

  const confirmed = await readUser(deps.admin, user.id, options.username);
  const after = confirmed.user_metadata ?? {};
  const changed = changedKeys(current, after);
  if (after[ACCOUNT_AVATAR_METADATA_KEY] !== path) {
    // The change did not land: the new file is unused, the old photo stays.
    await bucket.remove([path]).catch(() => undefined);
    throw new Error(`The account was not updated${failed(update) ? " (Auth refused the change)" : ""}; the uploaded file was removed and the previous photo kept.`);
  }
  if (after[ACCOUNT_AVATAR_HIDDEN_KEY] === true || changed.length) {
    throw new Error(`The account now points at the new photo, but its metadata does not match the merge (${changed.length ? `changed: ${changed.join(", ")}` : "still hidden"}). `
      + `Nothing was deleted; check the account before running again.`);
  }
  log(`  account updated: ${ACCOUNT_AVATAR_METADATA_KEY} set, ${Object.keys(current).filter(key => key !== ACCOUNT_AVATAR_METADATA_KEY && key !== ACCOUNT_AVATAR_HIDDEN_KEY).length} other key(s) unchanged`);
  if (previous && previous !== path) {
    const removed = await bucket.remove([previous]).catch(error => ({ data: null, error }));
    log(failed(removed) ? `  could not delete the previous photo ${ACCOUNT_AVATAR_BUCKET}/${previous}; it is unused and can be removed later.`
      : `  deleted the previous photo ${ACCOUNT_AVATAR_BUCKET}/${previous}`);
  }
  log(`Done. @${options.username}'s profile photo shows wherever they appear (organizer profile, causes, receipts).`);
  return { ok: true as const, executed: true, path };
}

/** Read-only registry simulation, as lib/server/stellar.ts readContract does it (zero source account, no signing). */
async function readRegistry(server: rpc.Server, method: string, argument: xdr.ScVal) {
  const transaction = new TransactionBuilder(new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(USERNAME_REGISTRY).call(method, argument)).setTimeout(30).build();
  const simulated = await server.simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(simulated)) throw new Error(simulated.error);
  const value = (simulated as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
  return value ? scValToNative(value) : null;
}

async function main() {
  const options = parseAvatarArgs(process.argv.slice(2));
  const server = new rpc.Server(process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org");
  if ((await server.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("The configured Stellar RPC is not Testnet. Nothing was done.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const admin = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as AvatarAdmin : null;
  await runSetOrganizerAvatar(options, {
    resolveUsername: username => readRegistry(server, "resolve", nativeToScVal(username, { type: "string" })),
    usernameOf: wallet => readRegistry(server, "username_of", new Address(wallet).toScVal()),
    admin,
    readPhoto(path) {
      const file = resolve(path);
      if (!statSync(file).isFile()) throw new Error("--photo must be a file.");
      return readFileSync(file);
    },
    uuid: randomUUID,
    log: line => console.log(line),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
