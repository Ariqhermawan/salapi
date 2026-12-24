// Resolves the Stellar signer for the *current request*:
//  - signed-in Supabase user  → their own custodial testnet wallet
//    (generated + Friendbot-funded + AES-GCM-encrypted on first use)
//  - no Supabase env / no session → the shared demo signer (unchanged behaviour)
// SERVER ONLY.

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { isLocalPreview } from "@/lib/local-preview";
import { createSponsoredAccountAs, demoPublic, networkFeeSponsor, type UserSigning } from "@/lib/server/stellar";
import { ensureTestnetAccount, ensureTestnetAccountRead, getTestnetNativeBalance } from "@/lib/server/walletReadiness";
import {
  supabaseConfigured,
  supabaseAdminConfigured,
} from "@/lib/supabase/env";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { encryptSecret, decryptSecret } from "@/lib/server/walletCrypto";

export type Signer = { publicKey: string; secret: string; demo: boolean };

/** Thrown wherever the server would need the key of a wallet whose owner moved it to a passkey (custody 'turnkey',
 *  docs/noncustodial-wallet/DESIGN.md §7): that key no longer signs for the account, and Salapi never uses it again. */
export const PASSKEY_WALLET_ONLY = "This needs your passkey, and it isn't available for passkey wallets yet. No transaction was submitted.";

/** A passkey wallet's signer for everything but its key: its address reads as before (balances, Home, Receive), and
 *  touching `secret` throws, so no server path can sign for it or fall back to another key. */
function passkeySigner(publicKey: string): Signer {
  return { publicKey, demo: false, get secret(): string { throw new Error(PASSKEY_WALLET_ONLY); } };
}

function demoSigner(): Signer {
  return {
    publicKey: demoPublic(),
    secret: process.env.SALAPI_DEMO_SECRET ?? "",
    demo: true,
  };
}

function savedSigner(row: { public_key?: unknown; secret_cipher?: unknown; custody?: unknown }): Signer {
  if (row.custody === "turnkey" && typeof row.public_key === "string" && StrKey.isValidEd25519PublicKey(row.public_key))
    return passkeySigner(row.public_key);
  if (row.custody !== "server" && row.custody !== undefined)
    throw new Error("Your saved wallet is unavailable. No transaction was submitted.");
  if (typeof row.public_key !== "string" || typeof row.secret_cipher !== "string")
    throw new Error("Your saved wallet is unavailable. No transaction was submitted.");
  const secret = decryptSecret(row.secret_cipher);
  if (Keypair.fromSecret(secret).publicKey() !== row.public_key)
    throw new Error("Saved wallet identity mismatch. No transaction was submitted.");
  return { publicKey: row.public_key, secret, demo: false };
}

/** Resolve only a verified owner, never infer a guest from client setup errors. */
async function walletOwner(authenticatedOnly: boolean, privileged = false): Promise<string | null> {
  if (isLocalPreview) throw new Error("Local preview cannot submit transactions or provision wallets.");
  function guest() {
    if (authenticatedOnly) throw new Error("Sign in to prepare your personal Testnet wallet.");
    return null;
  }
  if (!supabaseConfigured()) return guest();

  // Only a confirmed missing session may use the shared demo identity. An
  // unreachable auth service does not prove that this request is anonymous.
  let supabase: Awaited<ReturnType<typeof createSupabaseServer>>;
  try { supabase = await createSupabaseServer(); }
  catch { throw new Error("Authentication is unavailable. No transaction was submitted."); }
  let result: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    result = await supabase.auth.getUser();
  } catch (error) {
    if (isAuthSessionMissingError(error)) return guest();
    throw new Error("Authentication is unavailable. No transaction was submitted.");
  }
  const { data: { user }, error } = result;
  if (error) {
    if (user === null && isAuthSessionMissingError(error)) return guest();
    throw new Error("Authentication is unavailable. No transaction was submitted.");
  }
  if (user === null) return guest();
  if (typeof user?.id !== "string" || !user.id)
    throw new Error("Authentication is unavailable. No transaction was submitted.");
  // Salapi has no anonymous accounts, so an anonymous session never gets a wallet or the demo signer.
  if (user.is_anonymous === true) throw new Error("Sign in to prepare your personal Testnet wallet.");
  // Privileged signer controls require an actual, nonanonymous Auth owner.
  // These checks never change the intentional getSigner's guest-demo behavior.
  if (privileged && (user.is_anonymous !== false || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)))
    throw new Error("Authentication is unavailable. No transaction was submitted.");
  return user.id;
}

type ReadySigner = {
  signer: Signer;
  nativeBalance: bigint | null;
  /** The signed-in owner, or null for the shared demo signer. */
  ownerId: string | null;
  /** The account JSON of the readiness read, only when the caller asked for it (`withAccount`); never for the demo. */
  account: Readonly<Record<string, unknown>> | null;
};

/** Readiness of the user's own wallet: one Horizon read, keeping its account JSON when `withAccount` asks for it. A
 *  missing account is created by Friendbot, or, with NETWORK_FEE_SPONSOR_MODE=on, by the fee sponsor with sponsored
 *  reserves (no XLM in the wallet, as on Mainnet). An unusable sponsor refuses; it never falls back to the faucet. */
async function readyBalance(signer: Signer, withAccount: boolean) {
  // The variable unset is `off` without asking stellar.ts; set, networkFeeSponsor() alone decides what it means.
  const sponsor = process.env.NETWORK_FEE_SPONSOR_MODE ? networkFeeSponsor().state : "off";
  if (sponsor === "unavailable") throw new Error("Wallet setup is unavailable right now. No transaction was submitted. Retry wallet setup.");
  // A passkey wallet's account exists already (its owner moved an existing one): it is never created from here.
  const create = sponsor === "on" ? () => createSponsoredAccountAs(signer.secret) : undefined;
  if (!withAccount) return { nativeBalance: await ensureTestnetAccount(signer.publicKey, create), account: null };
  const read = await ensureTestnetAccountRead(signer.publicKey, create);
  return { nativeBalance: read.nativeStroops, account: read.account };
}

/** A stored wallet's account, created on a Horizon 404 by the sign-in rule above (sponsor with `on`, never the faucet
 *  then). For server work outside a request, such as the 100 USDC grant (lib/server/usdcGrants.ts). */
export async function ensureWalletAccount(signer: Signer): Promise<bigint> {
  return (await readyBalance(signer, false)).nativeBalance;
}

async function resolveReadySigner(authenticatedOnly: boolean, withAccount = false): Promise<ReadySigner> {
  const userId = await walletOwner(authenticatedOnly);
  if (!userId) return { signer: demoSigner(), nativeBalance: null, ownerId: null, account: null };
  if (!supabaseAdminConfigured())
    throw new Error("Wallet service is unavailable. No transaction was submitted.");

  // From here the user IS authenticated. A failure to resolve or decrypt
  // THEIR wallet must NOT silently downgrade to the shared demo signer — that
  // would sign this user's transaction with a key that isn't theirs and
  // misattribute funds. Let such failures throw so callers surface an error
  // instead of moving money from the wrong account.
  const admin = createSupabaseAdmin();
  const { data, error } = await admin
    .from("wallets")
    .select("public_key, secret_cipher, custody")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new Error("Your saved wallet could not be loaded. No transaction was submitted.");
  if (data != null) {
    const signer = savedSigner(data);
    return { signer, ownerId: userId, ...await readyBalance(signer, withAccount) };
  }

  // First sign-in for this user → mint + fund + persist an encrypted wallet.
  // Concurrency: `wallets.user_id` is the PRIMARY KEY, so two parallel
  // first-sign-in requests for the same user would race on insert. We use
  // upsert(ignoreDuplicates) so the race-loser quietly no-ops, then we
  // re-SELECT the canonical row and return it, guaranteeing this request
  // and every later request resolve to the SAME keypair (never an orphan).
  const kp = Keypair.random();
  const { error: saveError } = await admin.from("wallets").upsert(
    {
      user_id: userId,
      public_key: kp.publicKey(),
      secret_cipher: encryptSecret(kp.secret()),
    },
    { onConflict: "user_id", ignoreDuplicates: true }
  );
  if (saveError) throw new Error("Your wallet could not be saved. No transaction was submitted.");

  const { data: row, error: readError } = await admin
    .from("wallets")
    .select("public_key, secret_cipher, custody")
    .eq("user_id", userId)
    .maybeSingle();
  if (readError || row == null)
    throw new Error("Your saved wallet could not be confirmed. No transaction was submitted.");
  const signer = savedSigner(row);
  // Verify/fund only the persisted winner. A retry after failed funding reuses
  // this same canonical row, never a replacement keypair or encryption blob.
  return { signer, ownerId: userId, ...await readyBalance(signer, withAccount) };
}

/** Existing guest demo behavior is retained; real users must be Testnet-ready. */
export async function getSigner(): Promise<Signer> { return (await resolveReadySigner(false)).signer; }

/** OAuth/setup/D4 may provision the signed-in owner's canonical wallet only. */
export async function prepareAuthenticatedWallet(): Promise<Signer> { return (await resolveReadySigner(true)).signer; }

export type WalletBalanceSnapshot = {
  publicKey: string;
  nativeBalance: bigint;
  /** The signed-in owner; null for a guest on the shared demo signer, whose wallet is never shown as theirs. */
  ownerId: string | null;
  /** The signed-in owner's account JSON from the same readiness read (all balances, reserve counts); null for a guest. */
  account: Readonly<Record<string, unknown>> | null;
};

/**
 * The legacy wallet action retains its canonical setup/readiness semantics,
 * but uses the balance already confirmed by readiness instead of repeating
 * that same Horizon read. This helper is not a read-only GET entry point.
 * Only public display fields leave this server helper, never custody keys:
 * `account` is the public Horizon account JSON the readiness read already
 * fetched, kept so Home's USDC line needs no second read (PR-12, [C10]).
 */
export async function walletBalanceSnapshot(): Promise<WalletBalanceSnapshot> {
  const ready = await resolveReadySigner(false, true);
  const publicKey = ready.signer.publicKey;
  return { publicKey, nativeBalance: ready.nativeBalance ?? await getTestnetNativeBalance(publicKey),
    ownerId: ready.signer.demo ? null : ready.ownerId, account: ready.signer.demo ? null : ready.account };
}

export type CustodialSignerResult =
  | { ok: true; signer: Signer; createdAt: string | null }
  | { ok: false; reason: "no_wallet" | "invalid" | "passkey" };

/**
 * A stored wallet's signer by user id, for the server's own jobs (the 100 USDC grant in after() and its cron sweep),
 * which run without that user's session. Read-only: it never mints, funds or replaces a wallet, and never falls back
 * to the demo signer. The key is decrypted and must derive the stored public key (savedSigner); a decryption or
 * identity failure throws, so a configuration problem is never mistaken for a missing wallet. The caller verifies
 * what the key may sign (lib/server/usdcGrants.ts signs only the validated sponsored grant shape, [C27]).
 */
export async function loadCustodialSigner(userId: string): Promise<CustodialSignerResult> {
  if (isLocalPreview) throw new Error("Local preview cannot use custodial signers.");
  if (!supabaseAdminConfigured()) throw new Error("Wallet service is unavailable.");
  const { data, error } = await createSupabaseAdmin().from("wallets")
    .select("public_key, secret_cipher, custody, created_at").eq("user_id", userId)
    .abortSignal(AbortSignal.timeout(4_000)).maybeSingle();
  if (error) throw new Error("Wallet service is unavailable.");
  if (data == null) return { ok: false, reason: "no_wallet" };
  // A passkey wallet's server jobs (the grant, the sweep before deleting an account) cannot sign for it.
  if (data.custody === "turnkey") return { ok: false, reason: "passkey" };
  if (typeof data.public_key !== "string" || !StrKey.isValidEd25519PublicKey(data.public_key)
    || typeof data.secret_cipher !== "string") return { ok: false, reason: "invalid" };
  return { ok: true, signer: savedSigner(data), createdAt: typeof data.created_at === "string" ? data.created_at : null };
}

/** Current Supabase user id, or null when unauthenticated / not configured. */
export async function currentUserId(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  try {
    const supabase = await createSupabaseServer();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

/** The account the request's session verifies: null only when there is no session; throws when Auth cannot answer,
 *  so an outage is never taken for a sign-out (Home drops what the device kept only on a definite answer). */
export function verifiedOwnerOrNull(): Promise<string | null> { return walletOwner(false); }

/** Privileged D3 actions never provision a wallet or fall back to demo keys. */
export async function getAuthenticatedSigner(expectedOwnerId?: string): Promise<Signer> {
  if (isLocalPreview) throw new Error("Local preview cannot use signer controls.");
  // Revalidate this read independently: a previous action check does not make
  // a later errored/anonymous Auth response suitable for custody access.
  const userId = await walletOwner(true, true);
  if (!userId) throw new Error("Sign in to use signer controls");
  if (expectedOwnerId !== undefined && userId !== expectedOwnerId)
    throw new Error("Your authenticated account changed. Review the transaction again.");
  if (!supabaseAdminConfigured()) throw new Error("Wallet service is unavailable");
  const { data, error } = await createSupabaseAdmin().from("wallets")
    .select("public_key, secret_cipher, custody").eq("user_id", userId).maybeSingle();
  if (!error && data?.custody === "turnkey") throw new Error(PASSKEY_WALLET_ONLY);
  if (error || !data?.public_key || !data.secret_cipher || (data.custody !== undefined && data.custody !== "server"))
    throw new Error("Your saved wallet is unavailable. Signer actions are blocked.");
  const secret = decryptSecret(data.secret_cipher);
  if (Keypair.fromSecret(secret).publicKey() !== data.public_key)
    throw new Error("Saved wallet identity mismatch. Signer actions are blocked.");
  return { publicKey: data.public_key, secret, demo: false };
}

export type ConfirmSigning = { publicKey: string; signing: UserSigning };

/**
 * Who signs a consumed review at Confirm: the key Salapi holds (as getAuthenticatedSigner), or, for a passkey wallet,
 * the signature its owner's key made on wallet.salapi.app over this review's transaction (saved on the review before
 * Confirm). A passkey wallet without that signature is refused: no key of Salapi's ever stands in for it.
 */
export async function getConfirmSigning(intent: { ownerId: string; walletAddress: string; userSignature?: string | null;
  userSigner?: string | null }): Promise<ConfirmSigning> {
  if (isLocalPreview) throw new Error("Local preview cannot use signer controls.");
  const userId = await walletOwner(true, true);
  if (!userId) throw new Error("Sign in to use signer controls");
  if (userId !== intent.ownerId) throw new Error("Your authenticated account changed. Review the transaction again.");
  if (!supabaseAdminConfigured()) throw new Error("Wallet service is unavailable");
  const { data, error } = await createSupabaseAdmin().from("wallets")
    .select("public_key, secret_cipher, custody, signer_public_key").eq("user_id", userId).maybeSingle();
  if (error || !data || data.public_key !== intent.walletAddress)
    throw new Error("Your saved wallet is unavailable. Signer actions are blocked.");
  if (data.custody === "turnkey") {
    if (typeof data.signer_public_key !== "string" || !intent.userSignature || intent.userSigner !== data.signer_public_key)
      throw Object.assign(new Error(PASSKEY_SIGNATURE_NEEDED), { code: "passkey_signature_needed" });
    return { publicKey: data.public_key, signing: { account: data.public_key, signer: data.signer_public_key, signature: intent.userSignature } };
  }
  const signer = savedSigner(data);
  return { publicKey: signer.publicKey, signing: signer.secret };
}

export const PASSKEY_SIGNATURE_NEEDED = "Approve this with your passkey first. No transaction was submitted.";

/**
 * The current user's stored wallet public key, resolved READ-ONLY: it never
 * mints, funds, or persists a wallet. Returns null for anonymous/demo visitors
 * and for signed-in users who have no wallet row yet. Use this (not getSigner)
 * for pure reads like showing the @handle, so a page load never provisions a
 * wallet as a side effect.
 */
export async function currentWalletPublicKey(): Promise<string | null> {
  if (!supabaseAdminConfigured()) return null;
  const userId = await currentUserId();
  return userId ? storedWalletPublicKey(userId).catch(() => null) : null;
}

/** `userId`'s saved wallet address (its `wallets` row), read-only like currentWalletPublicKey, for a caller that has
 *  already verified the user: null without a row. Throws when it cannot be read, which is never "no wallet". */
export async function storedWalletPublicKey(userId: string): Promise<string | null> {
  const { data, error } = await createSupabaseAdmin()
    .from("wallets")
    .select("public_key")
    .eq("user_id", userId)
    .abortSignal(AbortSignal.timeout(4_000)).maybeSingle();
  if (error) throw new Error("Your saved wallet is unavailable.");
  return (data?.public_key as string) ?? null;
}

/** Read-only shared-demo identity for unconfigured auth or confirmed guests. */
export async function currentArisanPublicKey(): Promise<string | null> {
  if (isLocalPreview) return null;
  if (!supabaseConfigured()) return demoPublic();

  let supabase: Awaited<ReturnType<typeof createSupabaseServer>>;
  try {
    supabase = await createSupabaseServer();
  } catch {
    return null;
  }
  let userId: string;
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error) return user === null && isAuthSessionMissingError(error) ? demoPublic() : null;
    if (user === null) return demoPublic();
    if (typeof user?.id !== "string" || user.id.length === 0) return null;
    userId = user.id;
  } catch (error) {
    // An outage cannot establish that this request belongs to a guest.
    return isAuthSessionMissingError(error) ? demoPublic() : null;
  }

  if (!supabaseAdminConfigured()) return null;
  try {
    const { data, error } = await createSupabaseAdmin()
      .from("wallets")
      .select("public_key")
      .eq("user_id", userId)
      .maybeSingle();
    // Never provision, decrypt, or substitute a demo identity after sign-in.
    if (error || typeof data?.public_key !== "string" || !data.public_key) return null;
    return data.public_key;
  } catch {
    return null;
  }
}
