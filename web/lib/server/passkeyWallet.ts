import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { passkeyLinkMessage } from "@/lib/passkey-wallet";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { hasLaunchedCauseV5 } from "@/lib/server/causeV5Launch";
import { getAuthenticatedSigner } from "@/lib/server/userWallet";
import {
  addPasskeySignerAs, prepareMasterKeyOff, readPasskeyCustody, submitMasterKeyOff, txLink,
} from "@/lib/server/stellar";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

// Moving a Salapi wallet to its owner's passkey (docs/noncustodial-wallet/DESIGN.md §4 and §7), allowlist only:
//   start   a link challenge bound to the owner, the wallet address, a nonce and an expiry;
//   link    the owner's new Turnkey key K signs the challenge on wallet.salapi.app, proving the owner holds K;
//   signer  step 1 on chain: K becomes the account's signer (signed with the key Salapi holds, at the owner's request);
//   master  step 2 on chain: K itself sets the master key's weight to 0;
//   done    once Horizon shows master weight 0 and K above every threshold, the wallet's custody becomes 'turnkey'.
// The address, balances, @username and history stay: the account is the same G.

const LINK_TTL_MS = 15 * 60_000;
const SUB_ORG = /^[A-Za-z0-9-]{8,64}$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

export type PasskeyStage = "none" | "started" | "linked" | "signer_added" | "done";
export type PasskeyWalletStatus = {
  allowed: boolean; custody: "server" | "turnkey"; walletAddress: string | null; stage: PasskeyStage;
};
export type PasskeyStepResult = { ok: true; stage: PasskeyStage; hash?: string; link?: string } | { ok: false; error: string };

/** NONCUSTODIAL_WALLET_MODE=allowlist and the owner's id in NONCUSTODIAL_WALLET_OWNERS (comma separated). Anything
 *  else, including unset, is off: no one sees or reaches the move. */
export function passkeyWalletAllowed(ownerId: string | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!ownerId || (env.NONCUSTODIAL_WALLET_MODE ?? "").trim() !== "allowlist") return false;
  return (env.NONCUSTODIAL_WALLET_OWNERS ?? "").split(",").map(value => value.trim()).filter(Boolean).includes(ownerId);
}

type Owner = { ownerId: string; address: string };

async function signedInOwner(): Promise<Owner | null> {
  if (isLocalPreview || !supabaseAdminConfigured()) return null;
  const wallet = await readAccountWallet();
  return wallet.ok ? { ownerId: wallet.ownerId, address: wallet.address } : null;
}

type WalletRow = { custody: string; signer_public_key: string | null };
type SetupRow = { wallet_address: string; link_nonce: string; link_expires_at: string; signer_public_key: string | null;
  turnkey_sub_org_id: string | null; stage: Exclude<PasskeyStage, "none"> };

async function readRows(owner: Owner): Promise<{ wallet: WalletRow | null; setup: SetupRow | null }> {
  const admin = createSupabaseAdmin();
  const [wallet, setup] = await Promise.all([
    admin.from("wallets").select("custody, signer_public_key, public_key").eq("user_id", owner.ownerId).maybeSingle(),
    admin.from("passkey_wallet_setups").select("wallet_address, link_nonce, link_expires_at, signer_public_key, turnkey_sub_org_id, stage")
      .eq("owner_id", owner.ownerId).maybeSingle(),
  ]);
  if (wallet.error || setup.error) throw new Error("The passkey wallet service is unavailable.");
  const row = wallet.data && wallet.data.public_key === owner.address ? wallet.data as WalletRow : null;
  const saved = setup.data && setup.data.wallet_address === owner.address ? setup.data as SetupRow : null;
  return { wallet: row, setup: saved };
}

export async function passkeyWalletStatus(): Promise<PasskeyWalletStatus | null> {
  const owner = await signedInOwner();
  if (!owner) return null;
  const { wallet, setup } = await readRows(owner);
  const custody = wallet?.custody === "turnkey" ? "turnkey" : "server";
  return { allowed: passkeyWalletAllowed(owner.ownerId), custody, walletAddress: owner.address,
    stage: custody === "turnkey" ? "done" : setup?.stage ?? "none" };
}

/** Allowed owner with a server wallet: the move may run. The reason otherwise, in words. */
async function movable(): Promise<{ owner: Owner; setup: SetupRow | null } | { error: string }> {
  const owner = await signedInOwner();
  if (!owner) return { error: "Sign in to Salapi first." };
  if (!passkeyWalletAllowed(owner.ownerId)) return { error: "Passkey wallets are not available for this account yet." };
  const { wallet, setup } = await readRows(owner);
  if (!wallet) return { error: "Your Salapi wallet could not be read." };
  if (wallet.custody === "turnkey") return { error: "This wallet already signs with your passkey." };
  if (await hasLaunchedCauseV5(owner.ownerId)) return { error: "This wallet runs a cause, so it can't move to a passkey yet." };
  return { owner, setup };
}

/** start: a fresh link challenge (any earlier unfinished link is replaced; a signer already added on chain is kept). */
export async function startPasskeySetup(): Promise<{ ok: true; userId: string; walletAddress: string; nonce: string; expiresAt: string; stage: PasskeyStage } | { ok: false; error: string }> {
  const ready = await movable();
  if ("error" in ready) return { ok: false, error: ready.error };
  const { owner, setup } = ready;
  if (setup && (setup.stage === "signer_added" || setup.stage === "done"))
    return { ok: true, userId: owner.ownerId, walletAddress: owner.address, nonce: setup.link_nonce, expiresAt: setup.link_expires_at, stage: setup.stage };
  const nonce = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + LINK_TTL_MS).toISOString();
  const { error } = await createSupabaseAdmin().from("passkey_wallet_setups").upsert({
    owner_id: owner.ownerId, wallet_address: owner.address, link_nonce: nonce, link_expires_at: expiresAt,
    signer_public_key: null, turnkey_sub_org_id: null, stage: "started", signer_transaction_hash: null,
    master_transaction_hash: null, updated_at: new Date().toISOString(),
  }, { onConflict: "owner_id" });
  if (error) return { ok: false, error: "The passkey setup could not be saved." };
  return { ok: true, userId: owner.ownerId, walletAddress: owner.address, nonce, expiresAt, stage: "started" };
}

/** link: K's signature over the challenge's sha256, made on wallet.salapi.app. */
export async function linkPasskeySetup(input: { signer: unknown; subOrgId: unknown; signature: unknown }): Promise<PasskeyStepResult> {
  const ready = await movable();
  if ("error" in ready) return { ok: false, error: ready.error };
  const { owner, setup } = ready;
  if (!setup || setup.stage !== "started" || Date.parse(setup.link_expires_at) <= Date.now())
    return { ok: false, error: "This passkey setup expired. Start again." };
  const { signer, subOrgId, signature } = input;
  if (typeof signer !== "string" || !StrKey.isValidEd25519PublicKey(signer) || signer === owner.address
    || typeof subOrgId !== "string" || !SUB_ORG.test(subOrgId) || typeof signature !== "string" || !SIGNATURE.test(signature))
    return { ok: false, error: "The passkey answer is invalid." };
  const digest = createHash("sha256").update(passkeyLinkMessage({ userId: owner.ownerId, walletAddress: owner.address,
    nonce: setup.link_nonce, expiresAt: setup.link_expires_at })).digest();
  let verified = false;
  try { verified = Keypair.fromPublicKey(signer).verify(digest, Buffer.from(signature, "base64")); } catch { verified = false; }
  if (!verified) return { ok: false, error: "The passkey could not prove it holds this key." };
  const { data, error } = await createSupabaseAdmin().from("passkey_wallet_setups")
    .update({ signer_public_key: signer, turnkey_sub_org_id: subOrgId, stage: "linked", updated_at: new Date().toISOString() })
    .eq("owner_id", owner.ownerId).eq("wallet_address", owner.address).eq("stage", "started").eq("link_nonce", setup.link_nonce)
    .select("owner_id").maybeSingle();
  if (error || !data) return { ok: false, error: "The passkey could not be linked. Start again." };
  return { ok: true, stage: "linked" };
}

/** signer: step 1 on chain. Idempotent: an account that already lists K with weight 1 moves on without a write. */
export async function addPasskeySigner(): Promise<PasskeyStepResult> {
  const ready = await movable();
  if ("error" in ready) return { ok: false, error: ready.error };
  const { owner, setup } = ready;
  if (!setup?.signer_public_key || (setup.stage !== "linked" && setup.stage !== "signer_added"))
    return { ok: false, error: "Link your passkey first." };
  const custody = await readPasskeyCustody(owner.address, setup.signer_public_key);
  if (!custody) return { ok: false, error: "Your Testnet account could not be read. Try again." };
  let hash: string | undefined;
  if (custody.signerWeight < 1) {
    const signer = await getAuthenticatedSigner(owner.ownerId);
    if (signer.demo || signer.publicKey !== owner.address) return { ok: false, error: "Your signed-in wallet changed. Start again." };
    const result = await addPasskeySignerAs(signer.secret, setup.signer_public_key);
    if (!result.ok) return { ok: false, error: result.pending ? "The passkey step is still pending on Testnet. Check again in a moment." : result.error };
    hash = result.hash;
  }
  const { error } = await createSupabaseAdmin().from("passkey_wallet_setups")
    .update({ stage: "signer_added", ...(hash ? { signer_transaction_hash: hash } : {}), updated_at: new Date().toISOString() })
    .eq("owner_id", owner.ownerId).eq("wallet_address", owner.address);
  if (error) return { ok: false, error: "The passkey step was sent but could not be saved. Check again." };
  return { ok: true, stage: "signer_added", ...(hash ? { hash, link: txLink(hash) } : {}) };
}

/** master (prepare): the master-off transaction for K to sign on wallet.salapi.app. */
export async function preparePasskeyMasterOff(): Promise<{ ok: true; transactionXdr: string; signer: string } | { ok: false; error: string }> {
  const ready = await movable();
  if ("error" in ready) return { ok: false, error: ready.error };
  const { owner, setup } = ready;
  if (setup?.stage !== "signer_added" || !setup.signer_public_key) return { ok: false, error: "Add your passkey to the wallet first." };
  const prepared = await prepareMasterKeyOff(owner.address);
  return prepared.ok ? { ok: true, transactionXdr: prepared.transactionXdr, signer: setup.signer_public_key } : prepared;
}

/** master (submit) and done: sends step 2 with K's signature, then reads Horizon before custody changes. A step 2
 *  already on chain (a lost answer) finishes on the read alone, without sending anything again. */
export async function finishPasskeyMasterOff(input: { transactionXdr: unknown; signature: unknown }): Promise<PasskeyStepResult> {
  const ready = await movable();
  if ("error" in ready) return { ok: false, error: ready.error };
  const { owner, setup } = ready;
  if (setup?.stage !== "signer_added" || !setup.signer_public_key || !setup.turnkey_sub_org_id)
    return { ok: false, error: "Add your passkey to the wallet first." };
  const signer = setup.signer_public_key;
  let custody = await readPasskeyCustody(owner.address, signer);
  if (!custody) return { ok: false, error: "Your Testnet account could not be read. Try again." };
  let hash: string | undefined;
  if (custody.masterWeight !== 0) {
    if (typeof input.transactionXdr !== "string" || typeof input.signature !== "string" || !SIGNATURE.test(input.signature))
      return { ok: false, error: "The passkey answer is invalid." };
    const result = await submitMasterKeyOff(input.transactionXdr, { account: owner.address, signer, signature: input.signature });
    if (!result.ok) return { ok: false, error: result.pending ? "The passkey step is still pending on Testnet. Check again in a moment." : result.error };
    hash = result.hash;
    custody = await readPasskeyCustody(owner.address, signer);
    if (!custody) return { ok: false, error: "The passkey step was sent. Check again in a moment." };
  }
  if (custody.masterWeight !== 0 || custody.signerWeight < 1 || custody.signerWeight < custody.maxThreshold)
    return { ok: false, error: "Your account does not show the passkey as its only signer yet. Check again in a moment." };
  const admin = createSupabaseAdmin();
  const moved = await admin.from("wallets")
    .update({ custody: "turnkey", signer_public_key: signer, turnkey_sub_org_id: setup.turnkey_sub_org_id })
    .eq("user_id", owner.ownerId).eq("public_key", owner.address).select("user_id").maybeSingle();
  if (moved.error || !moved.data) return { ok: false, error: "Your account moved on Testnet but could not be saved. Check again." };
  await admin.from("passkey_wallet_setups")
    .update({ stage: "done", ...(hash ? { master_transaction_hash: hash } : {}), updated_at: new Date().toISOString() })
    .eq("owner_id", owner.ownerId);
  return { ok: true, stage: "done", ...(hash ? { hash, link: txLink(hash) } : {}) };
}
