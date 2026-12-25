import "server-only";

import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { passkeyRefusal } from "@/lib/passkey-wallet";
import {
  confirmationIntentDigest,
  CONFIRMATION_INTENT_TTL_SECONDS,
  type ConfirmationIntentAction,
  validConfirmationIntentId,
} from "@/lib/confirmation-intent";

export type ConfirmationWallet = Extract<Awaited<ReturnType<typeof readAccountWallet>>, { ok: true }>;

export type StoredConfirmationIntent = {
  id: string;
  action: ConfirmationIntentAction;
  ownerId: string;
  walletAddress: string;
  payload: unknown;
  transactionXdr: string;
  feeStroops: string;
  expiresAt: string;
  /** A passkey wallet's signature over this transaction's hash and the key that made it (wallet.salapi.app), saved
   *  before Confirm; null for every other wallet. Not part of the digest: Confirm checks it against the transaction. */
  userSignature?: string | null;
  userSigner?: string | null;
};

/** `consumed_at` says that a review was used: the moment of Confirm while the result is not known yet, and one of these two
 *  times once it is. ENDED: nothing was sent (cancelled, refused before it was sent, or Stellar said no). LANDED: Stellar
 *  confirmed it. Every other reader only asks whether it is null. */
const ENDED = new Date(0).toISOString(), LANDED = new Date(1_000).toISOString();

function canonicalExpiry(value: unknown): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    throw new Error("The saved confirmation expiry is invalid.");
  return new Date(value).toISOString();
}

/** The guest guard runs on reads as well as on money writes, so a caller that is not confirming a
 *  transaction passes the sentence that fits its screen. The thrown error carries `code`, so a caller
 *  can tell "not signed in" apart from a real failure without matching on the sentence. */
const GUEST_SIGN_IN_MESSAGE = "Sign in with your Salapi account before confirming this transaction.";

function walletError(code: "guest" | "no_wallet" | "unavailable", message: string) {
  return Object.assign(new Error(message), { code });
}

async function confirmationWallet(guestMessage = GUEST_SIGN_IN_MESSAGE): Promise<ConfirmationWallet> {
  const result = await readAccountWallet();
  if (result.ok) return result;
  if (result.code === "guest") throw walletError("guest", guestMessage);
  if (result.code === "no_wallet") throw walletError("no_wallet", "Your personal Testnet wallet is not ready. Set it up before confirming a transaction.");
  throw walletError("unavailable", "Your authenticated wallet could not be verified. No transaction was prepared.");
}

export async function getConfirmationWallet(guestMessage?: string): Promise<ConfirmationWallet> {
  return confirmationWallet(guestMessage);
}

/** What a passkey wallet can confirm: the screens that ask its owner's passkey (startPasskeyApproval) and an action that
 *  signs with getConfirmSigning. Everything else would need a key Salapi no longer uses, so it is refused before a review
 *  is saved or used up, and so is a new action until it is listed here. */
const PASSKEY_ACTIONS: ReadonlySet<ConfirmationIntentAction> = new Set<ConfirmationIntentAction>([
  "username_send", "wallet_usdc_withdrawal", "cause_v2_donate", "cause_v2_rate", "cause_v2_refund", "cause_v5_donate",
]);

/** Reviews one account may open in an hour. A person opens a few; the count is of the account's own rows only. */
const MAX_REVIEWS_PER_HOUR = 60;
export const TOO_MANY_REVIEWS = "You've already reviewed many transactions this hour. Nothing was sent. Try again later.";

export async function createConfirmationIntent(input: {
  action: ConfirmationIntentAction;
  payload: unknown;
  transactionXdr: string;
  feeStroops: string;
  expectedWallet?: Pick<ConfirmationWallet, "ownerId" | "address">;
}): Promise<StoredConfirmationIntent & { summaryWallet: string }> {
  const wallet = await confirmationWallet();
  if (input.expectedWallet && (input.expectedWallet.ownerId !== wallet.ownerId
    || input.expectedWallet.address !== wallet.address))
    throw new Error("Your account wallet changed. Review the action again.");
  if (wallet.passkey && !PASSKEY_ACTIONS.has(input.action)) throw passkeyRefusal("passkey_wallet");
  if (typeof input.transactionXdr !== "string" || input.transactionXdr.length > 128_000
    || !/^[1-9]\d{0,15}$/.test(input.feeStroops))
    throw new Error("The transaction could not be prepared safely. Review it again.");

  const payloadJson = JSON.stringify(input.payload);
  if (payloadJson === undefined || payloadJson.length > 24_000)
    throw new Error("The action is too large to confirm safely.");
  const payload = JSON.parse(payloadJson) as unknown;
  // Every review expires a fixed time after it opens, so expires_at (indexed with the owner) also dates it.
  // A count that cannot be read never stops a review: the insert below answers for the database.
  const { count } = await createSupabaseAdmin().from("wallet_confirmation_intents").select("id", { count: "exact", head: true })
    .eq("owner_id", wallet.ownerId).gt("expires_at", new Date(Date.now() + CONFIRMATION_INTENT_TTL_SECONDS * 1000 - 3_600_000).toISOString());
  if ((count ?? 0) >= MAX_REVIEWS_PER_HOUR) throw new Error(TOO_MANY_REVIEWS);
  const expiresAt = new Date(Date.now() + CONFIRMATION_INTENT_TTL_SECONDS * 1000).toISOString();
  const intentHash = confirmationIntentDigest({
    action: input.action,
    ownerId: wallet.ownerId,
    walletAddress: wallet.address,
    payload,
    transactionXdr: input.transactionXdr,
    feeStroops: input.feeStroops,
    expiresAt,
  });
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .insert({
      owner_id: wallet.ownerId,
      wallet_address: wallet.address,
      action: input.action,
      payload,
      transaction_xdr: input.transactionXdr,
      fee_stroops: input.feeStroops,
      intent_hash: intentHash,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || typeof data?.id !== "string")
    throw new Error("The transaction could not be saved for confirmation. No transaction was submitted.");

  return {
    id: data.id,
    action: input.action,
    ownerId: wallet.ownerId,
    walletAddress: wallet.address,
    payload,
    transactionXdr: input.transactionXdr,
    feeStroops: input.feeStroops,
    expiresAt,
    summaryWallet: wallet.address,
  };
}

function signatureOf(row: { user_signature?: unknown; user_signer?: unknown }) {
  return typeof row.user_signature === "string" && typeof row.user_signer === "string"
    ? { userSignature: row.user_signature, userSigner: row.user_signer } : { userSignature: null, userSigner: null };
}

export type PendingPasskeyReview = {
  id: string; action: ConfirmationIntentAction; walletAddress: string; transactionXdr: string; expiresAt: string;
  /** The key that must sign, and the Turnkey organization that holds it. */
  signer: string; subOrgId: string; signed: boolean;
};

/** The signing key of the signed-in owner's passkey wallet (custody 'turnkey'), or null for any other wallet. */
async function passkeyWalletSigner(ownerId: string, address: string): Promise<{ signer: string; subOrgId: string } | null> {
  const { data, error } = await createSupabaseAdmin().from("wallets")
    .select("public_key, custody, signer_public_key, turnkey_sub_org_id").eq("user_id", ownerId).maybeSingle();
  if (error) throw new Error("The confirmation service is unavailable. Nothing was signed.");
  return data?.custody === "turnkey" && data.public_key === address && typeof data.signer_public_key === "string"
    ? { signer: data.signer_public_key, subOrgId: String(data.turnkey_sub_org_id ?? "") } : null;
}

/** An open review of the signed-in passkey wallet, as wallet.salapi.app shows it before the passkey: the transaction
 *  itself (the page reads what it does from the XDR, never from a label), its expiry and the key that must sign. */
export async function readPendingPasskeyReview(id: unknown): Promise<PendingPasskeyReview | null> {
  if (!validConfirmationIntentId(id)) return null;
  const wallet = await confirmationWallet();
  const key = await passkeyWalletSigner(wallet.ownerId, wallet.address);
  if (!key) return null;
  const now = new Date().toISOString();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .select("id, owner_id, wallet_address, action, payload, transaction_xdr, fee_stroops, intent_hash, expires_at, user_signature, user_signer")
    .eq("id", id).eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address)
    .is("consumed_at", null).gt("expires_at", now).maybeSingle();
  if (error) throw new Error("The confirmation service is unavailable. Nothing was signed.");
  if (!data) return null;
  const intent = { action: data.action as ConfirmationIntentAction, ownerId: data.owner_id as string,
    walletAddress: data.wallet_address as string, payload: data.payload as unknown, transactionXdr: data.transaction_xdr as string,
    feeStroops: data.fee_stroops as string, expiresAt: canonicalExpiry(data.expires_at) };
  if (typeof intent.transactionXdr !== "string" || confirmationIntentDigest(intent) !== data.intent_hash) return null;
  return { id: data.id as string, action: intent.action, walletAddress: intent.walletAddress, transactionXdr: intent.transactionXdr,
    expiresAt: intent.expiresAt, ...key, signed: typeof data.user_signature === "string" };
}

/** Saves the passkey's signature on the open review it was made for. Only for the signed-in owner's passkey wallet,
 *  only before Confirm and expiry, and only a signature by that wallet's key over this very transaction's hash
 *  (`verifies`: lib/server/stellar's verifiesPreparedTransaction, passed in so this module needs no Stellar SDK). */
export async function attachPasskeySignature(id: unknown, signature: unknown,
  verifies: (transactionXdr: string, signer: string, signature: string) => boolean): Promise<boolean> {
  if (typeof signature !== "string") return false;
  const review = await readPendingPasskeyReview(id);
  if (!review || !verifies(review.transactionXdr, review.signer, signature)) return false;
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .update({ user_signature: signature, user_signer: review.signer })
    .eq("id", review.id).eq("wallet_address", review.walletAddress).is("consumed_at", null).gt("expires_at", new Date().toISOString())
    .select("id").maybeSingle();
  return !error && data?.id === review.id;
}

export async function consumeConfirmationIntent(
  id: unknown,
  action: ConfirmationIntentAction,
): Promise<StoredConfirmationIntent> {
  if (!validConfirmationIntentId(id)) throw new Error("This confirmation is invalid. Review the transaction again.");
  const wallet = await confirmationWallet();
  if (wallet.passkey) {
    if (!PASSKEY_ACTIONS.has(action)) throw passkeyRefusal("passkey_wallet");
    // Still open and not approved yet: said before the review is used up, so the owner can approve and confirm this one.
    const review = await readPendingPasskeyReview(id);
    if (review && !review.signed) throw passkeyRefusal("passkey_signature_needed");
  }
  const consumedAt = new Date().toISOString();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .update({ consumed_at: consumedAt })
    .eq("id", id)
    .eq("owner_id", wallet.ownerId)
    .eq("wallet_address", wallet.address)
    .eq("action", action)
    .is("consumed_at", null)
    .gt("expires_at", consumedAt)
    .select("id, owner_id, wallet_address, action, payload, transaction_xdr, fee_stroops, intent_hash, expires_at, user_signature, user_signer")
    .maybeSingle();
  if (error) throw new Error("The confirmation service is unavailable. No transaction was submitted.");
  if (!data) throw new Error("This confirmation expired or was already used. Review the action again.");

  const intent = {
    action: data.action as ConfirmationIntentAction,
    ownerId: data.owner_id as string,
    walletAddress: data.wallet_address as string,
    payload: data.payload as unknown,
    transactionXdr: data.transaction_xdr as string,
    feeStroops: data.fee_stroops as string,
    expiresAt: canonicalExpiry(data.expires_at),
  };
  if (intent.action !== action || typeof intent.transactionXdr !== "string"
    || !/^[1-9]\d{0,15}$/.test(intent.feeStroops)
    || confirmationIntentDigest(intent) !== data.intent_hash)
    throw new Error("The saved confirmation changed. Review the action again.");

  return { id: data.id as string, ...intent, ...signatureOf(data) };
}

/** Ends a review that was never used, so no Confirm can use it any more. False: it was used, or it is not this wallet's. A
 *  store that could not answer throws, so "it was not open" is never said for it. */
export async function cancelConfirmationIntent(
  id: unknown,
  action: ConfirmationIntentAction,
): Promise<boolean> {
  if (!validConfirmationIntentId(id)) return false;
  const wallet = await confirmationWallet();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .update({ consumed_at: ENDED })
    .eq("id", id)
    .eq("owner_id", wallet.ownerId)
    .eq("wallet_address", wallet.address)
    .eq("action", action)
    .is("consumed_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("The confirmation service is unavailable.");
  return typeof data?.id === "string";
}

/** Notes how a confirmed review ended. If this is not saved, its result is read from Stellar again. */
export async function settleConfirmationIntent(id: string, landed: boolean): Promise<void> {
  const { error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .update({ consumed_at: landed ? LANDED : ENDED }).eq("id", id).gt("consumed_at", LANDED);
  if (error) console.error("confirmation intent: the result was not saved", id);
}

/** How long a review counts as one whose result is not known. Its transaction is valid for two minutes, so an older one can
 *  never leave any more; and every review used before these two times existed carries a real one, whatever became of it. */
const UNSETTLED_MS = 24 * 3_600_000;

/** This signed-in wallet's confirmed reviews of one kind whose result is not known yet, newest first. Throws when they
 *  cannot be read: then nobody may say there are none.
 *  ponytail: at most 3 at once. The caller lets no second one start, so more only exist from before that rule. */
export async function unsettledConfirmationIntents(action: ConfirmationIntentAction): Promise<UsedConfirmationIntent[]> {
  const wallet = await confirmationWallet();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents").select(USED_FIELDS)
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("action", action)
    .gt("consumed_at", LANDED).gt("expires_at", new Date(Date.now() - UNSETTLED_MS).toISOString()).order("expires_at", { ascending: false }).limit(3);
  if (error) throw new Error("The confirmation service is unavailable.");
  // One that was edited after it was saved is refused by Confirm too, so it was never sent.
  return (data ?? []).map(row => usedIntent(row, action)).filter(intent => intent !== null);
}

/** Whether a review of this kind can still be sent, or is being sent: open or used, and not `slackMs` past its time. Throws
 *  when that cannot be read. */
export async function liveConfirmationIntent(action: ConfirmationIntentAction, slackMs: number): Promise<boolean> {
  const wallet = await confirmationWallet();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents").select("consumed_at")
    .eq("owner_id", wallet.ownerId).eq("wallet_address", wallet.address).eq("action", action)
    .gt("expires_at", new Date(Date.now() - slackMs).toISOString());
  if (error || !data) throw new Error("The confirmation service is unavailable.");
  return data.some(row => row.consumed_at === null || Date.parse(String(row.consumed_at)) > Date.parse(LANDED));
}

/** A used review. `landed` is null while nobody knows yet what became of it. */
export type UsedConfirmationIntent = StoredConfirmationIntent & { landed: boolean | null };

const USED_FIELDS = "id, owner_id, wallet_address, action, payload, transaction_xdr, fee_stroops, intent_hash, expires_at, consumed_at, user_signature, user_signer";

function usedIntent(data: Record<string, unknown>, action: ConfirmationIntentAction): UsedConfirmationIntent | null {
  const intent = {
    action: data.action as ConfirmationIntentAction,
    ownerId: data.owner_id as string,
    walletAddress: data.wallet_address as string,
    payload: data.payload as unknown,
    transactionXdr: data.transaction_xdr as string,
    feeStroops: data.fee_stroops as string,
    expiresAt: canonicalExpiry(data.expires_at),
  };
  if (intent.action !== action || typeof intent.transactionXdr !== "string"
    || !/^[1-9]\d{0,15}$/.test(intent.feeStroops)
    || confirmationIntentDigest(intent) !== data.intent_hash) return null;
  const at = Date.parse(String(data.consumed_at));
  return { id: data.id as string, ...intent, ...signatureOf(data), landed: at === Date.parse(ENDED) ? false : at === Date.parse(LANDED) ? true : null };
}

/**
 * A review this signed-in wallet already confirmed (consumed), read back unchanged: for the read-only reconcile of a
 * pending hash (an organizer tip), never to submit anything. The digest is checked as on consume, so a row edited after
 * it was saved is refused. Null when there is no such consumed review for this owner and wallet.
 */
export async function readConsumedConfirmationIntent(
  id: unknown,
  action: ConfirmationIntentAction,
): Promise<UsedConfirmationIntent | null> {
  if (!validConfirmationIntentId(id)) return null;
  const wallet = await confirmationWallet();
  const { data, error } = await createSupabaseAdmin().from("wallet_confirmation_intents")
    .select(USED_FIELDS)
    .eq("id", id)
    .eq("owner_id", wallet.ownerId)
    .eq("wallet_address", wallet.address)
    .eq("action", action)
    .not("consumed_at", "is", null)
    .maybeSingle();
  if (error) throw new Error("The confirmation service is unavailable.");
  return data ? usedIntent(data, action) : null;
}
