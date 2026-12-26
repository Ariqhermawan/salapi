"use server";

import { StrKey, xdr } from "@stellar/stellar-sdk";
import {
  CONTRACTS,
  fmtPeso,
  invokeAs,
  networkFeeSponsored,
  readContract,
  sc,
  stroopsToPesos,
  txLink,
  paluwaganId,
  smartSavingsId,
  arisanRoomsId,
  arisanRoomsV42Id,
  arisanRoomContractId,
  FRIENDS,
  submittedTransactionStatus,
  prepareContractCallAs,
  prewarmSubmission,
  submitPreparedContractCallAs,
  type TxResult,
} from "@/lib/server/stellar";
import {
  moneyInputToStroops,
  pesosToStroopsExact,
  type MoneyInput,
} from "@/lib/money";
import { getSigner, getAuthenticatedSigner, getConfirmSigning, currentWalletPublicKey, currentArisanPublicKey, walletBalanceSnapshot } from "@/lib/server/userWallet";
import { forgetWalletUsername, resolveUsernameWallet, walletUsernameOf } from "@/lib/server/walletUsername";
import { cacheVerifiedWalletUsername } from "@/lib/server/walletUsernameCache";
import { supabaseConfigured } from "@/lib/supabase/env";
import { authenticatedArisanWallet } from "@/lib/server/arisanAuthorization";
import type { ArisanReviewedInvitation } from "@/lib/arisan-invitation";
import { disasterContribute as contributeToDisaster } from "./disaster-actions";
import { arisanNewRoomsOpen, isLocalPreview, PREVIEW_RECIPIENT, PREVIEW_WALLET } from "@/lib/local-preview";
import { isPasskeyRefusal, PASSKEY_WALLET_ONLY } from "@/lib/passkey-wallet";
import { refreshLandingStatsAfter } from "@/lib/server/landingStats";
import { arisanRoomPage } from "@/lib/arisan-list";
import { validArisanMapsUrl } from "@/lib/arisan-gatherings";
import { recipientReviewError, recipientUsername, RECIPIENT_USERNAME_PATTERN, recipientLookupFailure } from "@/lib/recipient-review";
import { currentWalletActivity } from "@/lib/server/walletActivity";
import { readAccountBalances, readAccountSpending } from "@/lib/server/accountSpending";
import { balanceUnavailableResult, insufficientBalanceResult, spendShortfall, stellarBalanceFailure, stellarFailure, submitFailure, unknownFeeShortfall, type SacCall } from "@/lib/spend-check";
import { usdcBalanceUnavailableResult, usdcShortfallResult, usdcSpendCheck, usdcSubmitFailure } from "@/lib/usdc-spend-check";
import { parseSendAmountInput, parseSendContext, sendAssetChangedResult, sendContextMatches, tipRouterSplit, usdcSendUnits, USDC_SEND_MAX_UNITS, USDC_SEND_MIN_UNITS, type SendAsset, type TipContext } from "@/lib/send-asset";
import { readUsdcRecipientLine, sendAssetForUser } from "@/lib/server/usdcSend";
import { homeUsdcFields, networkBaseReserve, viewerUsdcPhase } from "@/lib/server/homeUsdcBalance";
import { recordOrganizerTip } from "@/lib/server/organizerTips";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { beginSendReceipt, checkOwnSendReceipt, finishSendReceipt, latestUnresolvedSendReceipt } from "@/lib/server/transactionReceipts";
import type { WalletActivityResult } from "@/lib/wallet-activity";
import {
  cancelConfirmationIntent,
  consumeConfirmationIntent,
  createConfirmationIntent,
  getConfirmationWallet,
  liveConfirmationIntent,
  readConsumedConfirmationIntent,
} from "@/lib/server/confirmationIntent";
import { preparedMaxTime } from "@/lib/transaction-receipt";
import {
  createArisanCommitment,
  deriveArisanSecret,
} from "@/lib/server/arisanCommitment";

// Reject malformed, zero, negative, and absurd magnitudes before they reach
// contract i128 args. The upper bound is an anti-abuse / anti-overflow guard,
// not a product limit. Validation happens after localized input is converted
// to integer stroops, so every action shares one exact boundary.
const MAX_AMOUNT_STROOPS = pesosToStroopsExact("1000000000")!; // ₱1,000,000,000
function amountStroops(input: unknown): bigint | null {
  const stroops = moneyInputToStroops(input);
  if (
    stroops == null ||
    stroops <= 0n ||
    stroops > MAX_AMOUNT_STROOPS
  )
    return null;
  return stroops;
}

function failedTransaction(result: Extract<TxResult, { ok: false }>) {
  return result.pending
    ? { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: result.error }
    : { ok: false as const, error: result.error };
}

/**
 * The signed-in wallet's balance (Settings reads only its address). Home passes `{ networkFee: true }` through
 * homeWalletOverview: only then does a USDC user's state carry the XLM available for network fees, whose base reserve
 * (a cached ledger read) starts alongside the wallet read. Never in `off`, never for Settings, and never while Salapi
 * pays network fees (FEE-SPONSORSHIP.md): the wallet's XLM then pays none, so Home has no "running low" figure to show.
 */
export async function walletState(options?: { networkFee?: boolean }) {
  if (isLocalPreview) return PREVIEW_WALLET;
  try {
    const phase = await viewerUsdcPhase();
    const baseReserve = options?.networkFee === true && phase !== "off" && !networkFeeSponsored() ? networkBaseReserve() : null;
    const snapshot = await walletBalanceSnapshot();
    const { publicKey: address, nativeBalance: bal } = snapshot;
    const pesos = stroopsToPesos(bal);
    // Home's USDC (PR-12), from the same Horizon read: nothing for a guest [C25]; for a USDC user, USDC first; for
    // anyone else, the USDC line only while the wallet holds some [C10]. A wallet without USDC gets no new field.
    const usdc = await homeUsdcFields(snapshot, phase, baseReserve);
    return { address, pesos, pesoLabel: fmtPeso(pesos), nativeStroops: bal.toString(), ...usdc };
  } catch {
    // Readiness/provider failures are expected retry states, not server HTTP500
    // or fabricated zero balances. Never return custody/provider diagnostics.
    return { ok: false as const, error: "Your wallet balance is unavailable." };
  }
}

/** Confirmed native-XLM movements for this request's saved wallet only. */
export async function walletActivity(cursor?: string | null): Promise<WalletActivityResult> {
  return currentWalletActivity(cursor ?? null);
}

// Keep existing callers compatible; Next's server-action compiler requires
// explicitly async function exports rather than a re-export declaration.
export async function disasterContribute(input: MoneyInput) { return contributeToDisaster(input); }

/** A username belongs to a signed-in account. Where accounts exist, a visitor without a session resolves to the shared
 *  demo signer, and that signer never registers or renames a username (Send no longer offers a claim at all). */
const GUEST_USERNAME_WRITE = { ok: false as const, error: "Sign in to claim a username." };

export async function registerUsername(name: string) {
  const clean = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (clean.length < 3)
    return { ok: false as const, error: "Min 3 chars (a-z, 0-9, _)" };
  if (clean.length > 32)
    return { ok: false as const, error: "Max 32 chars" };
  const s = await getSigner();
  if (s.demo && supabaseConfigured()) return GUEST_USERNAME_WRITE;
  const r = await invokeAs(s.secret, CONTRACTS.usernameRegistry, "register", [
    sc.addr(s.publicKey),
    sc.str(clean),
  ]);
  if (r.ok) { forgetWalletUsername(s.publicKey); await cacheVerifiedWalletUsername(s.publicKey, clean); }
  return r.ok
    ? { ok: true as const, name: clean, hash: r.hash, link: txLink(r.hash) }
    : failedTransaction(r);
}

export async function renameUsername(name: string) {
  const clean = name.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (clean.length < 3)
    return { ok: false as const, error: "Min 3 chars (a-z, 0-9, _)" };
  if (clean.length > 32)
    return { ok: false as const, error: "Max 32 chars" };
  const s = await getSigner();
  if (s.demo && supabaseConfigured()) return GUEST_USERNAME_WRITE;
  const r = await invokeAs(s.secret, CONTRACTS.usernameRegistry, "rename", [
    sc.addr(s.publicKey),
    sc.str(clean),
  ]);
  if (r.ok) {
    forgetWalletUsername(s.publicKey);
    await cacheVerifiedWalletUsername(s.publicKey, clean);
    return { ok: true as const, name: clean, hash: r.hash, link: txLink(r.hash) };
  }
  const taken = /taken|#1/i.test(r.error ?? "");
  return {
    ...failedTransaction(r),
    ok: false as const,
    error: taken ? `@${clean} is already taken` : r.error || "Couldn't rename",
  };
}

export async function myUsername() {
  try {
    const { publicKey } = await getSigner();
    const u = await readContract(CONTRACTS.usernameRegistry, "username_of", [
      sc.addr(publicKey),
    ]);
    return typeof u === "string" ? u : null;
  } catch {
    return null;
  }
}

/**
 * The signed-in user's own @handle for display, resolved READ-ONLY (never mints
 * a wallet). Returns null for anonymous/demo visitors and for users with no
 * wallet or no registered username, so the UI falls back to its brand label.
 */
export async function myHandle(fresh?: boolean): Promise<string | null> {
  if (isLocalPreview) return PREVIEW_WALLET.handle;
  try {
    const publicKey = await currentWalletPublicKey();
    if (!publicKey) return null;
    const u = await walletUsernameOf(publicKey, fresh === true);
    if (typeof u === "string" && u.length > 0) {
      // A best-effort repair of the directory's copy (it never throws, and register/rename write it themselves): not
      // awaited, so Home and Send do not wait for a second Auth check and a database write before showing the @username.
      void cacheVerifiedWalletUsername(publicKey, u);
      return u;
    }
    return null;
  } catch (e) {
    console.error("[myHandle] username lookup failed:", e);
    return null;
  }
}

/** Resolves the recipient without creating a wallet or submitting a transfer. */
export async function lookupRecipient(name: string) {
  const clean = recipientUsername(name);
  if (!RECIPIENT_USERNAME_PATTERN.test(clean)) return { ok: false as const, code: "invalid" as const, error: "Enter a username with 3–32 letters, numbers or underscores." };
  if (isLocalPreview) {
    if (clean === PREVIEW_WALLET.handle) return { ok: false as const, code: "self" as const, error: "Choose someone other than yourself." };
    return { ok: true as const, username: clean, address: PREVIEW_RECIPIENT, localPreview: true };
  }
  try {
    const [address, own] = await Promise.all([
      resolveUsernameWallet(clean), currentWalletPublicKey(),
    ]);
    if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)) return { ok: false as const, code: "unavailable" as const, error: "Recipient lookup is unavailable. Try again before sending." };
    if (own === address) return { ok: false as const, code: "self" as const, error: "Choose someone other than yourself." };
    return { ok: true as const, username: clean, address };
  } catch (error) {
    const code = recipientLookupFailure(error);
    return { ok: false as const, code, error: code === "not_found" ? `@${clean} was not found.` : "Recipient lookup is unavailable. Try again before sending." };
  }
}

type UsernameSendIntentPayload = {
  network: "Testnet";
  username: string;
  sender: string;
  recipient: string;
  amountStroops: string;
  /** An organizer tip (lib/organizer-tip.ts). In the payload, so the intent digest binds it; absent for a plain Send. */
  context?: TipContext;
};

/** A USDC Send's saved review. `asset` and `amountUnits` are in the payload, so the intent digest binds both. */
type UsernameSendUsdcIntentPayload = {
  network: "Testnet";
  username: string;
  sender: string;
  recipient: string;
  asset: "USDC";
  amountUnits: string;
  context?: TipContext;
  /** A tip through the tip router (CONTRACTS.tipRouterUsdc): Salapi's 2%, the rest to the organizer.
   *  Absent on a plain Send, and on a tip reviewed before the router, which Confirm still sends whole. */
  tipRouter?: string;
};

function parseUsernameSendIntent(value: unknown): UsernameSendIntentPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (payload.network !== "Testnet" || typeof payload.username !== "string"
    || !RECIPIENT_USERNAME_PATTERN.test(payload.username)
    || typeof payload.sender !== "string" || !StrKey.isValidEd25519PublicKey(payload.sender)
    || typeof payload.recipient !== "string" || !StrKey.isValidEd25519PublicKey(payload.recipient)
    || typeof payload.amountStroops !== "string" || !/^[1-9]\d{0,15}$/.test(payload.amountStroops)
    || BigInt(payload.amountStroops) > MAX_AMOUNT_STROOPS)
    return null;
  return payload as UsernameSendIntentPayload;
}

/**
 * The saved Send review and the asset it moves. A payload without `asset` is XLM, as every Send saved before USDC
 * Send; `asset: "USDC"` must carry exact `amountUnits` (and no stroops). Any other asset is refused.
 */
function parseSendIntent(value: unknown):
  { asset: "XLM"; payload: UsernameSendIntentPayload; amount: bigint }
  | { asset: "USDC"; payload: UsernameSendUsdcIntentPayload; amount: bigint } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (payload.asset === undefined) {
    const xlm = parseUsernameSendIntent(value);
    return xlm ? { asset: "XLM", payload: xlm, amount: BigInt(xlm.amountStroops) } : null;
  }
  if (payload.asset !== "USDC" || "amountStroops" in payload || payload.network !== "Testnet"
    || typeof payload.username !== "string" || !RECIPIENT_USERNAME_PATTERN.test(payload.username)
    || typeof payload.sender !== "string" || !StrKey.isValidEd25519PublicKey(payload.sender)
    || typeof payload.recipient !== "string" || !StrKey.isValidEd25519PublicKey(payload.recipient)
    || typeof payload.amountUnits !== "string" || !/^[1-9]\d{0,18}$/.test(payload.amountUnits)
    || (payload.tipRouter !== undefined && (payload.context === undefined || typeof payload.tipRouter !== "string" || !StrKey.isValidContract(payload.tipRouter))))
    return null;
  const amount = BigInt(payload.amountUnits);
  if (amount < USDC_SEND_MIN_UNITS || amount > USDC_SEND_MAX_UNITS) return null;
  return { asset: "USDC", payload: payload as UsernameSendUsdcIntentPayload, amount };
}

/** The contract and method a USDC Send review calls: the tip router's tip for a tip that names it (and only the pinned
 *  router), else the USDC SAC's transfer. Both take (from, to, amount). */
function sendCall(payload: UsernameSendUsdcIntentPayload): { contractId: string; method: "tip" | "transfer" } {
  if (payload.tipRouter === undefined) return { contractId: sendAssetSac("USDC"), method: "transfer" };
  if (payload.tipRouter !== CONTRACTS.tipRouterUsdc) throw new Error("The tip details changed. Review the tip again.");
  return { contractId: CONTRACTS.tipRouterUsdc, method: "tip" };
}

/** [C9] The Stellar Asset Contract a Send calls, from its asset: a pinned constant, never a contract id from a payload. */
function sendAssetSac(asset: SendAsset): string {
  return asset === "USDC" ? CONTRACTS.tokenUsdcSac : CONTRACTS.tokenXlmSac;
}

/**
 * Why this wallet cannot review or confirm (`own`: the review being confirmed) a new Send yet, or null: an earlier one
 * whose result is not known is checked first (the screen then offers that check), and receipts that cannot be read are
 * never taken for "none". A tip waits only for an earlier tip to the same organizer, never for one to another
 * (unresolvedTipKey in lib/organizer-tip.ts).
 * ponytail: an XLM tip is saved as a plain transfer, so it is not found here; Production tips are USDC only.
 */
async function heldByEarlierSend(wallet: { ownerId: string; address: string }, tip: TipContext | undefined, own?: string) {
  try {
    const row = await latestUnresolvedSendReceipt(wallet.ownerId, wallet.address, { tipTo: tip?.organizerWallet, except: own });
    return row && { ok: false as const, pending: true as const, hash: row.transaction_hash, receiptId: row.intent_id,
      error: "An earlier transfer is still being checked. Nothing new was sent." };
  } catch (error) {
    noteActionFailure(`${tip ? "tip" : "send"}.${own ? "confirm" : "prepare"}`, error);
    return { ok: false as const, error: "Your earlier transfers could not be checked. Nothing was sent. Try again." };
  }
}

/**
 * Review stage. Stores a prepared, unsigned Testnet transaction for Confirm. `amount` is tagged ([C9]):
 * `{ asset: "USDC", usd }` is typed dollars, converted here to exact USDC units; `{ asset: "XLM", stroops }`, or a bare
 * digit string (the XLM screen's form), is the exact XLM amount. A tag other than the user's current Send asset is
 * refused before anything is read or prepared. `context` is what the transfer is for besides itself (an organizer tip,
 * app/organizer-tip-actions.ts): saved in the payload, so the digest binds it, and checked again on Confirm.
 */
export async function prepareUsernameSend(name: string, amount: unknown, expectedAddress: string, context?: unknown) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot prepare transfers." };
  const username = recipientUsername(name);
  if (!RECIPIENT_USERNAME_PATTERN.test(username)) return { ok: false as const, error: "Enter a valid username." };
  // A tip names the organizer's wallet, which must be the reviewed recipient; anything else is refused unread.
  const sendContext = parseSendContext(context);
  if (sendContext === null || (sendContext && sendContext.organizerWallet !== expectedAddress))
    return { ok: false as const, error: "Review the recipient again before sending." };
  const contextField = sendContext ? { context: sendContext } : {};
  const input = parseSendAmountInput(amount);
  if (input?.asset === "USDC") return prepareUsdcUsernameSend(username, input.usd, expectedAddress, contextField);
  // ponytail: an XLM tip (only while the USDC rollout is off for this user; never in Production since 7 Dec 2026) is
  // still sent whole. The tip router is USDC only; an XLM one would be a new contract.
  const stroops = input?.stroops;
  if (typeof stroops !== "string" || !/^[1-9]\d{0,15}$/.test(stroops)
    || BigInt(stroops) > MAX_AMOUNT_STROOPS)
    return { ok: false as const, error: "Enter a valid amount." };
  if (!StrKey.isValidEd25519PublicKey(expectedAddress))
    return { ok: false as const, error: "Review the recipient again before sending." };

  try {
    const wallet = await getConfirmationWallet();
    // While the rollout is off this is XLM for everyone; a preview owner's XLM amount is refused, never sent as USDC.
    const current = sendAssetForUser(wallet.ownerId);
    if (current !== "XLM") return sendAssetChangedResult(current);
    const [resolved, held] = await Promise.all([resolveUsernameWallet(username), heldByEarlierSend(wallet, sendContext)]);
    if (held) return held;
    if (typeof resolved !== "string" || !StrKey.isValidEd25519PublicKey(resolved))
      return { ok: false as const, error: `@${username} is not registered.` };
    const reviewError = recipientReviewError(resolved, expectedAddress);
    if (reviewError) return { ok: false as const, error: reviewError };
    if (wallet.address === resolved) return { ok: false as const, error: "Choose someone other than yourself." };
    // Spendable is the native balance less Stellar's minimum reserve and liabilities. The amount is checked before the
    // network is asked to simulate, and again with the network fee once it is known.
    const spending = await readAccountSpending(wallet.address);
    if (!spending.ok || !/^\d{1,20}$/.test(spending.balance.availableStroops))
      return balanceUnavailableResult();
    const beforeFee = spendShortfall(BigInt(stroops), spending.balance);
    if (beforeFee) return insufficientBalanceResult(beforeFee);

    const payload: UsernameSendIntentPayload = {
      network: "Testnet", username, sender: wallet.address, recipient: resolved, amountStroops: stroops, ...contextField,
    };
    const expectedArgs = [sc.addr(wallet.address), sc.addr(resolved), sc.i128(BigInt(stroops))];
    let prepared: Awaited<ReturnType<typeof prepareContractCallAs>>;
    try { prepared = await prepareContractCallAs(wallet.address, CONTRACTS.tokenXlmSac, "transfer", expectedArgs); }
    catch (error) {
      // A simulation that fails on the balance means what fits is less than the reviewed amount: the reserve or the fee.
      if (stellarBalanceFailure(error instanceof Error ? error.message : "", { sac: true }))
        return insufficientBalanceResult(unknownFeeShortfall(spending.balance));
      throw error;
    }
    const withFee = spendShortfall(BigInt(stroops), spending.balance, BigInt(prepared.feeStroops));
    if (withFee) return insufficientBalanceResult(withFee);
    const intent = await createConfirmationIntent({
      action: "username_send", payload, transactionXdr: prepared.transactionXdr,
      feeStroops: prepared.feeStroops, expectedWallet: wallet,
    });
    return { ok: true as const, intentId: intent.id, sender: wallet.address, username,
      recipient: resolved, amountStroops: stroops, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt };
  } catch (error) {
    noteActionFailure(sendContext ? "tip.prepare" : "send.prepare", error);
    return stellarFailure(error instanceof Error ? error.message : "Transfer preparation is unavailable.", { sac: true, preparing: true });
  }
}

/**
 * The USDC review (DESIGN.md §1.4, §1.5, §2 PR-11): typed dollars become exact USDC units with no market quote, and the
 * Circle USDC SAC `transfer` goes through the same Soroban review path as XLM. Both of this wallet's lines (USDC for the
 * amount, XLM for the network fee) and the recipient's USDC trustline are read from Horizon first, so nothing is
 * simulated, saved or signed for a recipient who cannot receive USDC ([C26]: an account that never existed counts).
 */
async function prepareUsdcUsernameSend(username: string, usd: string, expectedAddress: string, contextField: { context?: TipContext }) {
  const amountUnits = usdcSendUnits(usd);
  if (amountUnits === null) return { ok: false as const, error: "Enter a valid amount." };
  if (!StrKey.isValidEd25519PublicKey(expectedAddress))
    return { ok: false as const, error: "Review the recipient again before sending." };

  try {
    const wallet = await getConfirmationWallet();
    // [C9] A page rendered before a rollback sends USD to a user who is back on XLM: refused, never read as stroops.
    const current = sendAssetForUser(wallet.ownerId);
    if (current !== "USDC") return sendAssetChangedResult(current);
    const [resolved, held] = await Promise.all([resolveUsernameWallet(username), heldByEarlierSend(wallet, contextField.context)]);
    if (held) return held;
    if (typeof resolved !== "string" || !StrKey.isValidEd25519PublicKey(resolved))
      return { ok: false as const, error: `@${username} is not registered.` };
    const reviewError = recipientReviewError(resolved, expectedAddress);
    if (reviewError) return { ok: false as const, error: reviewError };
    if (wallet.address === resolved) return { ok: false as const, error: "Choose someone other than yourself." };
    const [balances, recipientRead] = await Promise.all([
      readAccountBalances(wallet.address),
      readUsdcRecipientLine(resolved).then(line => ({ ok: true as const, line }), () => ({ ok: false as const })),
    ]);
    const usdc = balances.ok ? balances.usdc : undefined;
    const failed = (reason: string) => noteActionFailure(contextField.context ? "tip.prepare" : "send.prepare", reason);
    if (!balances.ok || !usdc) {
      failed(`Wallet balance read failed: ${balances.ok ? "no USDC line" : balances.code}`);
      return usdcBalanceUnavailableResult();
    }
    // An unreadable recipient is never taken for "no trustline": nothing is prepared, and Review can be tried again.
    if (!recipientRead.ok) {
      failed("Recipient trustline read failed");
      return { ok: false as const, error: "The recipient's USDC trustline could not be checked. Nothing was prepared." };
    }
    // While Salapi pays network fees (FEE-SPONSORSHIP.md) the sender's XLM pays none: the fee is not checked against it.
    const spend = (feeStroops: bigint) => {
      try { return usdcSpendCheck({ amountUnits, usdc, xlm: balances.balance, feeStroops: balances.networkFeeSponsored ? 0n : feeStroops, recipient: recipientRead.line }); }
      catch { return null; }
    };
    // The trustlines and the USDC amount before the network is asked to simulate; the XLM fee once it is known.
    const beforeFee = spend(0n);
    if (!beforeFee) return usdcBalanceUnavailableResult();
    if (!beforeFee.ok) return usdcShortfallResult(beforeFee, username);

    // A tip calls the tip router's tip(from, to, amount) (same arguments as a transfer): its review binds the router.
    const tipRouter = contextField.context ? { tipRouter: CONTRACTS.tipRouterUsdc } : {};
    const payload: UsernameSendUsdcIntentPayload = {
      network: "Testnet", username, sender: wallet.address, recipient: resolved, asset: "USDC", amountUnits: amountUnits.toString(),
      ...contextField, ...tipRouter,
    };
    const expectedArgs = [sc.addr(wallet.address), sc.addr(resolved), sc.i128(amountUnits)];
    const call = sendCall(payload);
    const prepared = await prepareContractCallAs(wallet.address, call.contractId, call.method, expectedArgs);
    const withFee = spend(BigInt(prepared.feeStroops));
    if (!withFee) return usdcBalanceUnavailableResult();
    if (!withFee.ok) return usdcShortfallResult(withFee, username);
    const intent = await createConfirmationIntent({
      action: "username_send", payload, transactionXdr: prepared.transactionXdr,
      feeStroops: prepared.feeStroops, expectedWallet: wallet,
    });
    return { ok: true as const, asset: "USDC" as const, intentId: intent.id, sender: wallet.address, username,
      recipient: resolved, amountUnits: payload.amountUnits, feeStroops: intent.feeStroops, expiresAt: intent.expiresAt,
      ...(call.method === "tip" ? { routed: true as const } : {}) };
  } catch (error) {
    if (!stellarBalanceFailure(error instanceof Error ? error.message : "", { sac: "direct" })) noteActionFailure(contextField.context ? "tip.prepare" : "send.prepare", error);
    // A direct SAC call (or the tip router, whose own errors #1-#5 never collide with the SAC's #10, #11 and #13): a balance code names the USDC amount or the XLM fee, #13/#11 a trustline, never raw text.
    return stellarFailure(error instanceof Error ? error.message : "Transfer preparation is unavailable.", { sac: "direct", preparing: true });
  }
}

/** What Confirm answers. Written out, so the screen can tell each case apart (a pending hash, a USDC receipt). */
type UsernameSendConfirmResult =
  | { ok: true; to: string; hash: string; link: string; amountStroops: string; tipId?: string | null; routed?: boolean }
  | { ok: true; asset: "USDC"; to: string; hash: string; link: string; amountUnits: string; tipId?: string | null; routed?: boolean }
  | { ok: false; pending: true; hash: string; link: string; error: string; receiptId: string | null }
  | { ok: false; pending: true; hash: null; link: null; error: string; receiptId: null }
  | ReturnType<typeof submitFailure> | ReturnType<typeof usdcSubmitFailure> | ReturnType<typeof sendAssetChangedResult>
  | { ok: false; error: string };

/**
 * Confirm stage. Only accepts the single-use ID created for the reviewed send. `reviewedAsset` is the asset the screen
 * reviewed (left out by the XLM screen, as before USDC Send). The saved payload decides what moves ([C9]): a screen
 * that reviewed another asset is refused, never converted, and a pending XLM review still confirms as XLM after the flip.
 * `reviewedContext` is the tip the screen reviewed (left out by Send): a plain Send confirms only a plain Send review, and
 * a tip only the same tip to the same organizer, so a tip can never be replayed as something else.
 */
/** Slack after a transfer's last valid second before "it can no longer land" is said. */
const SEND_SETTLED_MARGIN_MS = 10_000;

/**
 * What became of one Send review, read and never guessed: its receipt, checked now; "open" while the Confirm that used the
 * review up may still be saving and sending; null when it sent nothing and never will. The receipt is saved before any
 * submission, and the transfer is valid no longer than its own time bounds. Throws when this cannot be read.
 */
async function sendReviewOutcome(intentId: unknown) {
  const wallet = await getConfirmationWallet();
  const receipt = await checkOwnSendReceipt(intentId, wallet.ownerId, wallet.address);
  if (receipt) return receipt;
  const used = await readConsumedConfirmationIntent(intentId, "username_send");
  // Never used by a Confirm: closed first (`landed` false), or run out.
  if (!used || used.landed === false) return null;
  const last = Math.max(Date.parse(used.expiresAt), (preparedMaxTime(used.transactionXdr) ?? 0) * 1000);
  if (Date.now() <= last + SEND_SETTLED_MARGIN_MS) return "open" as const;
  // Its Confirm may have saved the receipt between the two reads.
  return checkOwnSendReceipt(intentId, wallet.ownerId, wallet.address);
}

/**
 * A Confirm that arrives again for a review already used: its first answer was lost and the request was sent again (on
 * salapi.app, 20 Dec 2026, a $2 tip went through while the screen said "Tip not sent" and offered to send it again), or
 * another tab confirmed it. The receipt saved before that submission answers, as checkSendReceipt does: a submission
 * still to be checked, never an error that invites a second transfer. A review that sent nothing, and can send nothing any
 * more, leaves the refusal as it is.
 */
async function earlierSendSubmission(intentId: string): Promise<UsernameSendConfirmResult | null> {
  try {
    const own = await sendReviewOutcome(intentId);
    if (own === "open") return { ok: false as const, pending: true as const, hash: null, link: null, receiptId: null, error: SEND_STILL_OPEN };
    if (!own || !(["submitting", "pending", "confirmed"] as const).some(status => status === own.status)) return null;
    return { ok: false as const, pending: true as const, hash: own.hash, link: txLink(own.hash), receiptId: intentId,
      error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${own.hash}.` };
  } catch {
    return { ok: false as const, pending: true as const, hash: null, link: null, receiptId: null,
      error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." };
  }
}

export async function confirmUsernameSend(intentId: string, reviewedAsset?: unknown, reviewedContext?: unknown): Promise<UsernameSendConfirmResult> {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transfers." };
  const reviewed: SendAsset | null = reviewedAsset === undefined || reviewedAsset === "XLM" ? "XLM" : reviewedAsset === "USDC" ? "USDC" : null;
  if (reviewed === null) return { ok: false as const, error: "The saved transfer details are invalid. Review the transaction again." };
  let sac: SacCall = true;
  try {
    let intent: Awaited<ReturnType<typeof consumeConfirmationIntent>>;
    try { intent = await consumeConfirmationIntent(intentId, "username_send"); }
    catch (error) { const earlier = await earlierSendSubmission(intentId); if (earlier) return earlier; throw error; }
    const saved = parseSendIntent(intent.payload);
    if (!saved || saved.payload.sender !== intent.walletAddress)
      return { ok: false as const, error: "The saved transfer details are invalid. Review the transaction again." };
    if (saved.asset !== reviewed) return sendAssetChangedResult(sendAssetForUser(intent.ownerId));
    if (saved.asset === "USDC") sac = "direct";
    const payload = saved.payload;
    if (!sendContextMatches(payload.context, reviewedContext, payload.recipient))
      return { ok: false as const, error: "The saved transfer details are invalid. Review the transaction again." };

    // The network and sponsor reads the submit needs run while the username and wallet are checked.
    prewarmSubmission();
    const resolved = await resolveUsernameWallet(payload.username);
    const reviewError = typeof resolved === "string" ? recipientReviewError(resolved, payload.recipient) : "The username could not be verified.";
    if (reviewError) return { ok: false as const, error: reviewError };

    // The key Salapi holds, or for a passkey wallet the signature its owner made on wallet.salapi.app for this review.
    const { publicKey: senderKey, signing } = await getConfirmSigning(intent);
    if (senderKey !== payload.sender)
      return { ok: false as const, error: "Your signed-in wallet changed. Review the transaction again." };
    const expectedArgs = [sc.addr(payload.sender), sc.addr(payload.recipient), sc.i128(saved.amount)];
    const call = saved.asset === "USDC" ? sendCall(saved.payload) : { contractId: sendAssetSac(saved.asset), method: "transfer" as const };
    const expectedCall = { source: payload.sender, contractId: call.contractId, method: call.method, args: expectedArgs,
      feeStroops: intent.feeStroops };
    // D4: the receipt (the hash the network will know this envelope by) is saved before anything is sent, so a lost
    // response, a closed tab, a sign-out or a restart can still be reconciled. No receipt, no submission.
    const receipt = await beginSendReceipt(signing, intent.transactionXdr, expectedCall, {
      intentId: intent.id, ownerId: intent.ownerId, asset: saved.asset, recipient: payload.recipient,
      amountUnits: saved.amount.toString() });
    // This one is saved first, so of two confirmed at the same moment each sees the other and neither is sent. The answer is
    // about this review, which sent nothing: the next Review offers the earlier one's check.
    const held = receipt.recorded ? await heldByEarlierSend({ ownerId: intent.ownerId, address: payload.sender }, payload.context, intent.id) : null;
    if (held) {
      await finishSendReceipt(receipt, { ok: false });
      return { ok: false as const, error: held.error };
    }
    const result = await submitPreparedContractCallAs(signing, intent.transactionXdr, expectedCall);
    await finishSendReceipt(receipt, result);
    if (result.ok) {
      // A confirmed tip is recorded here, on the server, inside Confirm: once per hash, under the reviewed intent's id.
      // Its saved review keeps the display choice whether or not this write lands (lib/server/organizerTips.ts).
      // Through the tip router the organizer receives the amount less Salapi's 2%.
      const routed = call.method === "tip";
      const organizerUnits = routed ? tipRouterSplit(saved.amount).organizer : saved.amount;
      const tip = payload.context ? await recordOrganizerTip({ intentId: intent.id, ownerId: intent.ownerId, tipperWallet: payload.sender,
        organizerWallet: payload.context.organizerWallet, asset: saved.asset, amountUnits: saved.amount.toString(),
        organizerUnits: routed ? organizerUnits.toString() : null,
        showUsername: payload.context.showUsername, transactionHash: result.hash }).catch(() => null) : undefined;
      const tipField = payload.context ? { tipId: tip?.id ?? null, routed } : {};
      // A USDC Send between Salapi wallets is part of the landing's volume: what reached the other wallet is added now,
      // then counted again.
      if (saved.asset === "USDC") refreshLandingStatsAfter({ add: { kind: "send", from: payload.sender, to: payload.recipient, units: organizerUnits }, sendHash: result.hash });
      return saved.asset === "USDC"
        ? { ok: true as const, asset: "USDC" as const, to: payload.recipient, hash: result.hash, link: txLink(result.hash), amountUnits: saved.payload.amountUnits, ...tipField }
        : { ok: true as const, to: payload.recipient, hash: result.hash, link: txLink(result.hash), amountStroops: saved.payload.amountStroops, ...tipField };
    }
    if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash,
      link: txLink(result.hash), error: result.error, receiptId: receipt.recorded ? intent.id : null };
    if (!stellarBalanceFailure(result.error, { sac })) noteActionFailure(payload.context ? "tip.confirm" : "send.confirm", result.error);
    if (saved.asset === "USDC") {
      // Both of this wallet's lines and the recipient's are read again: the answer names the USDC limit, the XLM fee or
      // whose trustline it is, in words; when they cannot be read, the result codes still answer typed.
      const [fresh, recipient] = await Promise.all([readAccountBalances(payload.sender).catch(() => null),
        readUsdcRecipientLine(payload.recipient).catch(() => undefined)]);
      return usdcSubmitFailure(result.error, { amountUnits: saved.amount, feeStroops: fresh?.ok && fresh.networkFeeSponsored ? 0n : BigInt(intent.feeStroops),
        usdc: fresh?.ok && fresh.usdc ? fresh.usdc : null, xlm: fresh?.ok ? fresh.balance : null,
        ...(recipient !== undefined ? { recipient } : {}), recipientName: payload.username });
    }
    // A rejected or failed submission never shows network codes. The wallet is read again: a Soroban balance failure
    // arrives as a trapped call, so "the amount and fee no longer fit" is decided from what is spendable now.
    const fresh = await readAccountSpending(payload.sender).catch(() => null);
    return submitFailure(result.error, { sac: true, amountStroops: saved.amount, feeStroops: BigInt(intent.feeStroops),
      balance: fresh?.ok ? fresh.balance : null });
  } catch (error) {
    noteActionFailure(reviewedContext ? "tip.confirm" : "send.confirm", error);
    return stellarFailure(error instanceof Error ? error.message : "Your transfer could not be confirmed.", { sac });
  }
}

export async function cancelUsernameSend(intentId: string) {
  if (isLocalPreview) return { ok: true as const };
  try { await cancelConfirmationIntent(intentId, "username_send"); return { ok: true as const }; }
  catch { return { ok: false as const }; }
}

/** Public Testnet status lookup only. Never obtains a signer or retries Send. */
export async function checkSubmittedTransaction(hash: string) {
  const result = await submittedTransactionStatus(hash);
  if (result.ok) return { ok: true as const, hash: result.hash, link: txLink(result.hash) };
  if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash, error: result.error };
  return { ok: false as const, error: result.error };
}

/** Compatibility name for Send; all reconciliation shares the same guard. */
export async function checkSubmittedTransfer(hash: string) {
  return checkSubmittedTransaction(hash);
}

const SEND_STILL_OPEN = "Salapi is still working on this transfer. Do not send it again. Check it again in a minute.";
/** The marker of an earlier version named no review, so this never says that its transfer was not sent. */
const SEND_NONE_OPEN = "No transfer from this wallet is still on its way. Check your wallet history before you send it again.";
const SEND_FOREIGN = "This transfer was started from another account. Sign in with that account to check it.";

/**
 * D4: the signed-in owner's own Send receipt, reconciled by its saved review id (never by a hash the browser sends).
 * Confirmed only when the Testnet result is the reviewed envelope and amounts; never signs or resubmits. A Send whose
 * answer was lost asks by the same id: a review still open is used up first, so a Confirm that is still on its way finds
 * it closed, and "nothing was sent" stays true. A review that is not this account's (`foreign`: somebody else signed in
 * since) says nothing about what became of it. Null asks for a marker that names no review: this wallet's unresolved Send,
 * or that none is left that could still go out.
 */
export async function checkSendReceipt(asked: unknown) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot query submitted transactions." };
  try {
    let receiptId = asked;
    if (receiptId === null) {
      const wallet = await getConfirmationWallet();
      // In this order: once no review can go out any more, every receipt there will be is saved.
      if (await liveConfirmationIntent("username_send", SEND_SETTLED_MARGIN_MS)) return { ok: false as const, pending: true as const, hash: null, error: SEND_STILL_OPEN };
      receiptId = (await latestUnresolvedSendReceipt(wallet.ownerId, wallet.address))?.intent_id ?? null;
      if (!receiptId) return { ok: false as const, error: SEND_NONE_OPEN };
    }
    const closed = await cancelConfirmationIntent(receiptId, "username_send"), own = closed ? null : await sendReviewOutcome(receiptId);
    if (!own && !closed && !await readConsumedConfirmationIntent(receiptId, "username_send")) return { ok: false as const, foreign: true as const, error: SEND_FOREIGN };
    if (!own) return { ok: false as const, unsent: true as const, error: "The connection dropped before this transfer was sent. Nothing left your wallet. Review it again to send it." };
    if (own === "open") return { ok: false as const, pending: true as const, hash: null, error: SEND_STILL_OPEN };
    const { status, hash } = own, going = status === "submitting" || status === "pending";
    // Asked without a review: this one may not be the transfer that was meant, so nothing is said of what became of it.
    if (asked === null) return going ? { ok: false as const, pending: true as const, hash: null, error: SEND_STILL_OPEN } : { ok: false as const, error: SEND_NONE_OPEN };
    if (status === "confirmed") return { ok: true as const, hash, link: txLink(hash) };
    if (going)
      return { ok: false as const, pending: true as const, hash, receiptId: receiptId as string, error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${hash}.` };
    if (status === "expired") return { ok: false as const, expired: true as const, error: "This transaction expired before it reached Testnet. Nothing was sent." };
    return { ok: false as const, error: `Transaction failed on Testnet. hash=${hash}` };
  } catch {
    return { ok: false as const, pending: true as const, hash: null, error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." };
  }
}

/** D4: this wallet's newest unresolved Send, so Send restores it after a refresh, sign-out, restart or another device.
 *  Null also when it could not be read: that only leaves the form open, and Review asks again (heldByEarlierSend). */
export async function unresolvedSendReceipt(): Promise<{ receiptId: string; hash: string } | null> {
  if (isLocalPreview) return null;
  try {
    const wallet = await getConfirmationWallet();
    const row = await latestUnresolvedSendReceipt(wallet.ownerId, wallet.address);
    return row ? { receiptId: row.intent_id, hash: row.transaction_hash } : null;
  } catch { return null; }
}

// ── Paluwagan (arisan) ────────────────────────────────────────────
export async function paluwaganState() {
  const id = paluwaganId();
  if (!id) return { ready: false as const };
  try {
    // readRetry on the critical numeric reads — a transient zero here makes
    // Vaults flash "Rp 0" / "₱0" for the share & pot before settling on the
    // real figure (the same defaulted-read failure mode disasterState already
    // guards). Members must be non-empty and amount must be > 0; both are
    // contract invariants once the circle is initialised.
    const membersRaw = await readRetry(
      id,
      "members",
      (v) => Array.isArray(v) && v.length > 0,
    );
    if (membersRaw == null) {
      return { ready: false as const, error: "paluwagan members degraded" };
    }
    const members = membersRaw as string[];
    const round = Number(await readContract(id, "round")) || 0;
    const amountRaw = await readRetry(
      id,
      "amount",
      (v) => v != null && BigInt(v as number | bigint) > 0n,
    );
    if (amountRaw == null) {
      return { ready: false as const, error: "paluwagan amount degraded" };
    }
    const amount = BigInt(amountRaw as number | bigint);
    const recipient = (await readContract(id, "recipient_of", [
      sc.u32(round),
    ])) as string;
    const me = await currentArisanPublicKey();
    if (!me) throw new Error("Your wallet identity is unavailable. No account was prepared.");
    const fpub = FRIENDS.map((f) => f.pub());
    const seats = await Promise.all(
      members.map(async (addr, i) => {
        const paid = Boolean(
          await readContract(id, "has_paid", [sc.u32(round), sc.addr(addr)])
        );
        let label = `Member ${i + 1}`;
        if (addr === me) label = "Ikaw (You)";
        else {
          const fi = fpub.indexOf(addr);
          if (fi >= 0) label = FRIENDS[fi].label;
        }
        return { addr, label, paid, isRecipient: addr === recipient };
      })
    );
    const allPaid = seats.every((s) => s.paid);
    return {
      ready: true as const,
      round,
      seats,
      sharePeso: fmtPeso(stroopsToPesos(amount)),
      potPeso: fmtPeso(stroopsToPesos(amount * BigInt(members.length))),
      sharePesos: stroopsToPesos(amount),
      potPesos: stroopsToPesos(amount * BigInt(members.length)),
      // Contract `round` is the absolute, ever-incrementing round; the
      // recipient cycles via `round % len`. The UI shows the 1-based
      // position within the current cycle so it never reads "04 / 03".
      cycleRound: (round % members.length) + 1,
      allPaid,
      recipientLabel:
        seats.find((s) => s.isRecipient)?.label ?? recipient.slice(0, 6),
    };
  } catch (e) {
    return {
      ready: false as const,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function paluwaganPayMine() {
  const id = paluwaganId();
  if (!id) return { ok: false as const, error: "Circle not set up" };
  const own = await arisanSavedSigner();
  if (!own.ok) return own;
  const r = await invokeAs(own.signer.secret, id, "contribute", [
    sc.addr(own.signer.publicKey),
  ]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : failedTransaction(r);
}

export async function paluwaganFriendsPay() {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  const id = paluwaganId();
  if (!id) return { ok: false as const, error: "Circle not set up" };
  const owner = await authenticatedArisanWallet();
  if (!owner.ok) return owner;
  try {
    // This legacy circle has no host field. Only its authenticated, saved-wallet
    // members may trigger configured demo signers; guests cannot use this sibling
    // endpoint to bypass Arisan's friend controls.
    const members = await readContract(id, "members");
    if (!Array.isArray(members) || !members.includes(owner.publicKey))
      return { ok: false as const, error: "Only a circle member can use demo participant controls." };
    const round = Number(await readContract(id, "round")) || 0;
    let paid = 0;
    for (const f of FRIENDS) {
      const already = Boolean(
        await readContract(id, "has_paid", [sc.u32(round), sc.addr(f.pub())])
      );
      if (already) continue;
      const r = await invokeAs(f.secret(), id, "contribute", [
        sc.addr(f.pub()),
      ]);
      if (r.ok) paid++;
      else return {
        ...failedTransaction(r),
        error: r.pending
          ? "A demo participant transaction is pending. Check it before retrying."
          : "The demo participant operation was not confirmed.",
      };
    }
    return { ok: true as const, paid };
  } catch {
    return { ok: false as const, error: "Demo participant controls are unavailable. No new operation was confirmed." };
  }
}

export async function paluwaganCollect() {
  const id = paluwaganId();
  if (!id) return { ok: false as const, error: "Circle not set up" };
  const own = await arisanSavedSigner();
  if (!own.ok) return own;
  const r = await invokeAs(own.signer.secret, id, "payout", []);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : failedTransaction(r);
}

// ── Smart Savings (goal vault) ────────────────────────────────────
// A vault's "mode" rides on the contract's unlock-ledger field. Flexible
// opens with a tiny unlock ledger so the contract permits withdraw at any
// time; Disciplined opens far in the future so the contract only releases
// once the target is reached. MODE_SPLIT sits well above FLEX_UNLOCK and far
// below any realistic testnet ledger, so the stored value classifies cleanly.
const FLEX_UNLOCK = 1;
const LOCKED_UNLOCK = 4_000_000_000;
const MODE_SPLIT = 1_000_000_000;

export async function smartSavingsState() {
  if (isLocalPreview) return { ready: false as const, error: "Local preview does not read the Testnet savings vault." };
  const id = smartSavingsId();
  if (!id) return { ready: false as const, error: "The Smart Savings Testnet contract is not configured." };
  try {
    const wallet = await getConfirmationWallet("Sign in to use Smart Savings.");
    let g: { target: number | bigint; unlock: number | bigint; saved: number | bigint };
    try {
      g = await readContract(id, "goal_of", [sc.addr(wallet.address)]) as typeof g;
    } catch (error) {
      // Contract Error #5 is this contract's NoGoal result. Other errors are
      // provider/configuration failures and must not look like a new goal.
      if (error instanceof Error && /Error\(Contract,\s*#?5\)/i.test(error.message))
        return { ready: true as const, hasGoal: false as const, address: wallet.address };
      return { ready: false as const, error: "The Testnet savings vault could not be read. Try again later." };
    }
    const target = BigInt(g.target);
    const saved = BigInt(g.saved);
    const pct =
      target > 0n ? Math.min(100, Number((saved * 100n) / target)) : 0;
    const reached = saved >= target;
    const mode: "flexible" | "disciplined" =
      Number(g.unlock) < MODE_SPLIT ? "flexible" : "disciplined";
    return {
      ready: true as const,
      hasGoal: true as const,
      address: wallet.address,
      targetPeso: fmtPeso(stroopsToPesos(target)),
      savedPeso: fmtPeso(stroopsToPesos(saved)),
      targetPesos: stroopsToPesos(target),
      savedPesos: stroopsToPesos(saved),
      pct,
      mode,
      reached,
      unlocked: reached,
      withdrawable: mode === "flexible" || reached,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if ((error as { code?: unknown } | null)?.code === "guest")
      return { ready: false as const, guest: true as const, error: message };
    if (/sign in|wallet/i.test(message)) return { ready: false as const, error: message };
    return { ready: false as const, error: "The Testnet savings vault could not be read. Try again later." };
  }
}

async function authenticatedSavingsSigner(expectedAddress: string) {
  const wallet = await getConfirmationWallet();
  if (!StrKey.isValidEd25519PublicKey(expectedAddress) || wallet.address !== expectedAddress)
    throw new Error("Your account wallet changed. Reload savings and review the action again.");
  // Answered, not thrown: a thrown sentence never reaches the browser in Production.
  if (wallet.passkey) return { ok: false as const, error: PASSKEY_WALLET_ONLY };
  const signer = await getAuthenticatedSigner(wallet.ownerId);
  if (signer.demo || signer.publicKey !== wallet.address)
    throw new Error("Your personal wallet changed. Review the savings action again.");
  return { ok: true as const, ...signer };
}

export async function smartSavingsOpen(
  input: MoneyInput,
  expectedAddress: string,
  mode: "flexible" | "disciplined" = "disciplined"
) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit savings transactions." };
  const id = smartSavingsId();
  if (!id) return { ok: false as const, error: "Vault not set up" };
  if (mode !== "flexible" && mode !== "disciplined") return { ok: false as const, error: "Choose a valid savings rule." };
  const target = amountStroops(input);
  if (target == null)
    return { ok: false as const, error: "Enter a target amount" };
  const s = await authenticatedSavingsSigner(expectedAddress);
  if (!s.ok) return s;
  // Disciplined → far-future unlock (contract releases only at target).
  // Flexible → unlock already passed (contract permits withdraw anytime).
  const r = await invokeAs(s.secret, id, "open_goal", [
    sc.addr(s.publicKey),
    sc.i128(target),
    sc.u32(mode === "flexible" ? FLEX_UNLOCK : LOCKED_UNLOCK),
  ]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : failedTransaction(r);
}

export async function smartSavingsDeposit(input: MoneyInput, expectedAddress: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit savings transactions." };
  const id = smartSavingsId();
  if (!id) return { ok: false as const, error: "Vault not set up" };
  const amount = amountStroops(input);
  if (amount == null)
    return { ok: false as const, error: "Enter a valid amount" };
  const s = await authenticatedSavingsSigner(expectedAddress);
  if (!s.ok) return s;
  const r = await invokeAs(s.secret, id, "deposit", [
    sc.addr(s.publicKey),
    sc.i128(amount),
  ]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : failedTransaction(r);
}

export async function smartSavingsWithdraw(expectedAddress: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit savings transactions." };
  const id = smartSavingsId();
  if (!id) return { ok: false as const, error: "Vault not set up" };
  const s = await authenticatedSavingsSigner(expectedAddress);
  if (!s.ok) return s;
  const r = await invokeAs(s.secret, id, "withdraw", [sc.addr(s.publicKey)]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : failedTransaction(r);
}

// A contract read can be degraded under concurrent RPC load — the Vaults
// screen fires several reads at once, and the disaster total() simulation
// then intermittently reads the contract's storage as absent (the contract
// returns its defaulted 0) or comes back with an empty retval. Retry a few
// times with a short backoff; `accept` decides whether a value is real — for
// the relief pool, which is funded on-chain, a 0 is treated as a degraded
// read, not a genuine zero. After all attempts a rejected value yields null,
// so the caller can show a loading state rather than a false figure.
async function readRetry(
  contractId: string,
  method: string,
  accept: (v: unknown) => boolean = (v) => v != null
): Promise<unknown> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const v = await readContract(contractId, method);
      if (accept(v)) return v;
    } catch {
      /* transient RPC error — fall through and retry */
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

// ── Arisan Rooms (roomed prefund circles) ────────────────────────────────
// Mirrors the paluwagan demo flow but built on the multi-room arisan_rooms
// contract: every member locks N × share up front. Each round uses participant
// commit-reveal; after the reveal deadline the contract combines valid secrets
// and pays one unwon participant. After N rounds every member has won exactly
// once and the contract balance is 0.

export type ArisanCadence = "Weekly" | "Biweekly" | "Monthly";
export type ArisanStatus = "Open" | "Active" | "Done" | "Dissolved";
export type ArisanDrawPhase = "Commit" | "Reveal" | "Finalizable";
export type ArisanV42State = {
  signers: string[];
  requiredSignatures: number;
  recoveryMode: boolean;
  masterAway: boolean;
  masterLastActiveAt: number;
  drawAt: number;
  windowClosesAt: number;
  held: boolean;
  released: boolean;
  heldWinner: string | null;
  heldRound: number;
  selectedIndex: number;
  eligibleCount: number;
  eligibleHash: string;
  entropyHash: string;
  drawnAt: number;
  heldRecoveryMode: boolean;
  revealedSigners: string[];
  canSign: boolean;
  canDraw: boolean;
  canRelease: boolean;
  canCloseStalled: boolean;
};

// Keep legacy server-action fixtures and old deployments compatible while
// production always uses the explicit allowlist exported by stellar.ts.
function resolveArisanRoomContractId(requested?: unknown): string | null {
  if (typeof arisanRoomContractId === "function") return arisanRoomContractId(requested);
  const legacy = arisanRoomsId();
  return requested === undefined || requested === null || requested === "" || requested === legacy ? legacy : null;
}
function configuredArisanV42Id(): string | null {
  return typeof arisanRoomsV42Id === "function" ? arisanRoomsV42Id() : null;
}
async function syncArisanV42KeepaliveWatch(id: string, roomId: number): Promise<void> {
  if (id !== configuredArisanV42Id()) return;
  try {
    const { syncArisanRoomNotifications } = await import("@/lib/server/arisanGatherings");
    await syncArisanRoomNotifications("upfront", roomId, id);
  } catch {
    // The confirmed room remains successful; the next room view can retry.
  }
}

// Prototype-compatible full-deposit rooms use real 7/14/30-day intervals.
const ARISAN_CADENCE_SECS: Record<ArisanCadence, number> = {
  Weekly: 7 * 86400,
  Biweekly: 14 * 86400,
  Monthly: 30 * 86400,
};

function arisanFriendsList() {
  return FRIENDS.filter((f) => f.pub());
}

// 32-char invite-code alphabet: digits 2–9 + uppercase A–Z minus the
// visually-ambiguous O/I/0/1. The same set the contract documents.
const ARISAN_CODE_ALPHA = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Cryptographically secure 6-char invite code drawn from a CSPRNG.
 *  Node's `crypto.getRandomValues` is the WebCrypto polyfill — same source
 *  as the browser's. We use rejection sampling so each character is uniform
 *  over the 32-char alphabet (no modulo bias). 32^6 ≈ 1B possibilities; the
 *  contract additionally enforces uniqueness on room creation. */
function genArisanCode(): string {
  const out: string[] = [];
  // Map each random byte onto the 32-char alphabet via `& 31` (= % 32). Byte
  // values are 0–255 and 256 is a multiple of 32, so every value maps
  // uniformly onto [0,31] — no modulo bias, no rejection step needed.
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  let i = 0;
  while (out.length < 6) {
    if (i >= bytes.length) {
      crypto.getRandomValues(bytes);
      i = 0;
    }
    out.push(ARISAN_CODE_ALPHA[bytes[i++] & 31]);
  }
  return out.join("");
}

function arisanShortAddr(a: string) {
  return a.slice(0, 4) + "…" + a.slice(-4);
}

function arisanHexBytes(value: unknown): string | null {
  if (typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value)) return value.toLowerCase();
  if (value instanceof Uint8Array && value.length === 32) return Buffer.from(value).toString("hex");
  return null;
}

/** Friendly label for an address (You / Teman A / Teman B / short). */
function arisanLabelOf(addr: string, me: string | null): string {
  if (addr === me) return "You";
  const fi = FRIENDS.findIndex((f) => f.pub() === addr);
  if (fi >= 0) return FRIENDS[fi].label;
  return arisanShortAddr(addr);
}

function validArisanRoomId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 0xffff_ffff;
}

function validArisanInvitation(value: unknown): value is ArisanReviewedInvitation {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Partial<ArisanReviewedInvitation>;
  if (input.contractId !== undefined && resolveArisanRoomContractId(input.contractId) !== input.contractId) return false;
  if (typeof input.code !== "string" || !/^[A-HJ-NP-Z2-9]{6}$/.test(input.code)
    || !validArisanRoomId(input.roomId)
    || typeof input.memberTarget !== "number" || !Number.isInteger(input.memberTarget)
    || input.memberTarget < 3 || input.memberTarget > 20
    || typeof input.shareStroops !== "string" || !/^[1-9][0-9]{0,29}$/.test(input.shareStroops)
    || typeof input.depositStroops !== "string" || !/^[1-9][0-9]{0,29}$/.test(input.depositStroops)
    || typeof input.viewer !== "string" || !StrKey.isValidEd25519PublicKey(input.viewer)) return false;
  const share = BigInt(input.shareStroops);
  return share <= MAX_AMOUNT_STROOPS && BigInt(input.depositStroops) === share * BigInt(input.memberTarget);
}

async function checkedArisanInvitation(id: string, invitation: ArisanReviewedInvitation) {
  const resolvedId = Number(await readContract(id, "room_by_code", [sc.sym(invitation.code)]));
  if (!validArisanRoomId(resolvedId) || resolvedId !== invitation.roomId)
    return { ok: false as const, error: "This invitation changed. Review the room and deposit again." };
  const room = await readArisanRoom(id, resolvedId);
  if (room.code !== invitation.code || room.memberTarget !== invitation.memberTarget
    || room.shareStroops.toString() !== invitation.shareStroops
    || (room.shareStroops * BigInt(room.memberTarget)).toString() !== invitation.depositStroops)
    return { ok: false as const, error: "This invitation changed. Review the room and deposit again." };
  if (room.status !== "Open")
    return { ok: false as const, error: "This room is no longer open for joining." };
  if (!Number.isSafeInteger(room.memberCount) || room.memberCount < 0 || room.memberCount >= room.memberTarget)
    return { ok: false as const, error: "This room has no available places." };
  if (!Number.isSafeInteger(room.joinDeadline) || Math.floor(Date.now() / 1000) >= room.joinDeadline)
    return { ok: false as const, error: "This room's joining deadline has passed." };
  return { ok: true as const, room };
}

function arisanUnavailable() {
  return { ok: false as const, error: "Arisan is unavailable. No new operation was confirmed." };
}

function arisanTransactionFailure(result: Extract<TxResult, { ok: false }>) {
  return {
    ...failedTransaction(result),
    error: result.pending
      ? "Transaction confirmation is pending. Check the original transaction before retrying."
      : "The Arisan operation was not confirmed. Please review the room and try again.",
  };
}

/** Mutations use an existing authenticated wallet, never provision or borrow a
 * guest key. Rechecking the canonical public identity catches account changes
 * before the existing custody helper is allowed to decrypt a signing key. */
async function arisanSavedSigner(expectedViewer?: string) {
  const owner = await authenticatedArisanWallet();
  if (!owner.ok) return owner;
  if (expectedViewer !== undefined && owner.publicKey !== expectedViewer)
    return { ok: false as const, error: "Your wallet changed. Review this invitation again." };
  try {
    const signer = await getAuthenticatedSigner();
    if (signer.demo !== false || signer.publicKey !== owner.publicKey)
      return { ok: false as const, error: "Your wallet changed. No transaction was submitted." };
    return { ok: true as const, signer };
  } catch (error) {
    return { ok: false as const, error: isPasskeyRefusal(error) ? PASSKEY_WALLET_ONLY : "Your saved wallet is unavailable. No transaction was submitted." };
  }
}

async function authorizedArisanHost(id: string, roomId: number) {
  const owner = await authenticatedArisanWallet();
  if (!owner.ok) return owner;
  try {
    const room = await readArisanRoom(id, roomId);
    if (room.host !== owner.publicKey)
      return { ok: false as const, error: "Only this room's authenticated host can use demo participant controls." };
    return { ok: true as const, room };
  } catch {
    return arisanUnavailable();
  }
}

/** Soroban contracttype unit-variant enums can deserialize as a tagged object,
 *  a one-element array, or a bare string depending on the SDK build. Coerce. */
function arisanNormalizeStatus(raw: unknown): ArisanStatus {
  const status = Array.isArray(raw) ? raw[0]
    : raw && typeof raw === "object" && "tag" in raw ? (raw as { tag: unknown }).tag : raw;
  if (status === "Open" || status === "Active" || status === "Done" || status === "Dissolved") return status;
  throw new Error("Room status could not be confirmed");
}
function arisanNormalizeCadence(raw: unknown): ArisanCadence {
  if (Array.isArray(raw) && typeof raw[0] === "string")
    return raw[0] as ArisanCadence;
  if (raw && typeof raw === "object" && "tag" in raw)
    return (raw as { tag: ArisanCadence }).tag;
  if (typeof raw === "string") return raw as ArisanCadence;
  return "Weekly";
}

function arisanNormalizeDrawPhase(raw: unknown): ArisanDrawPhase {
  if (Array.isArray(raw) && typeof raw[0] === "string")
    return raw[0] as ArisanDrawPhase;
  if (raw && typeof raw === "object" && "tag" in raw)
    return (raw as { tag: ArisanDrawPhase }).tag;
  if (typeof raw === "string") return raw as ArisanDrawPhase;
  return "Commit";
}

async function readArisanRoom(id: string, roomId: number) {
  const r = (await readContract(id, "get_room", [sc.u32(roomId)])) as {
    host: string;
    name: string;
    code: string;
    member_target: number | bigint;
    share: number | bigint;
    cadence: unknown;
    first_kocok: number | bigint;
    join_deadline: number | bigint;
    status: unknown;
    member_count: number | bigint;
    round: number | bigint;
  };
  return {
    host: r.host,
    name: r.name,
    code: r.code,
    memberTarget: Number(r.member_target),
    shareStroops: BigInt(r.share),
    cadence: arisanNormalizeCadence(r.cadence),
    firstKocok: Number(r.first_kocok),
    joinDeadline: Number(r.join_deadline),
    status: arisanNormalizeStatus(r.status),
    memberCount: Number(r.member_count),
    round: Number(r.round),
  };
}

export async function arisanList(cursor?: number) {
  if (isLocalPreview) return { ready: false as const, error: "Local preview does not read live rooms." };
  const legacyId = arisanRoomsId();
  const v42Id = configuredArisanV42Id();
  if (!legacyId && !v42Id) return { ready: false as const, error: "The Arisan Rooms contract is not deployed in this environment yet." };
  if (cursor !== undefined && (typeof cursor !== "number" || !Number.isSafeInteger(cursor) || cursor < 1))
    return { ready: false as const, error: "Invalid room cursor" };
  try {
    const me = await currentArisanPublicKey();
    const owner = await authenticatedArisanWallet();
    const verifiedPersonal = owner.ok && owner.publicKey === me;
    const [legacyCount, v42Count] = await Promise.all([
      legacyId ? readContract(legacyId, "room_count").then(Number) : Promise.resolve(0),
      v42Id ? readContract(v42Id, "room_count").then(Number) : Promise.resolve(0),
    ]);
    const totalCount = legacyCount + v42Count;
    const count = Number.isSafeInteger(totalCount) ? totalCount : NaN;
    const page = arisanRoomPage(count, cursor);
    type Row = {
      id: number;
      contractId?: string;
      name: string;
      status: ArisanStatus;
      memberCount: number;
      memberTarget: number;
      sharePeso: string;
      potPeso: string;
      sharePesos: number;
      potPesos: number;
      cadence: ArisanCadence;
      firstKocok: number;
      round: number;
      isMember: boolean;
      isHost: boolean;
      code: string | null;
    };
    // Rooms are independent read-only jobs. Bound RPC fan-out instead of
    // serializing up to 100 reads, but keep the original newest-first order.
    // A failed job stops scheduling new rooms and fails the whole page below.
    const roomRefs = page.ids.map((ordinal) => ordinal > legacyCount && v42Id
      ? { id: ordinal - legacyCount, contractId: v42Id }
      : { id: ordinal, contractId: legacyId! });
    const rooms: Row[] = new Array(roomRefs.length);
    let nextRoom = 0;
    let failed = false;
    await Promise.all(Array.from({ length: Math.min(4, roomRefs.length) }, async () => {
      while (!failed && nextRoom < roomRefs.length) {
        const index = nextRoom++;
        const { id, contractId } = roomRefs[index];
        try {
          // Same Rp 0 cold-load guard the disaster/paluwagan reads already have:
          // a transient zero shareStroops would make this room's tile flash
          // "Rp 0" on Vaults. The share is set in create_room and never goes to
          // zero, so a 0 here is a degraded RPC read. Retry a few times.
          let r: Awaited<ReturnType<typeof readArisanRoom>> | null = null;
          for (let attempt = 0; attempt < 4; attempt++) {
            const candidate = await readArisanRoom(contractId, id);
            if (candidate.shareStroops > 0n) {
              r = candidate;
              break;
            }
            if (attempt < 3) await new Promise((res) => setTimeout(res, 300));
          }
          if (r == null) throw new Error("Room share could not be confirmed");
          const members =
            ((await readContract(contractId, "get_members", [sc.u32(id)])) as string[]) ||
            [];
          const isMember = verifiedPersonal && me != null && members.includes(me);
          const isHost = verifiedPersonal && r.host === me;
          const pot = r.shareStroops * BigInt(r.memberTarget);
          rooms[index] = {
            id,
            contractId,
            name: r.name,
            status: r.status,
            memberCount: r.memberCount,
            memberTarget: r.memberTarget,
            sharePesos: stroopsToPesos(r.shareStroops),
            potPesos: stroopsToPesos(pot),
            sharePeso: fmtPeso(stroopsToPesos(r.shareStroops)),
            potPeso: fmtPeso(stroopsToPesos(pot)),
            cadence: r.cadence,
            firstKocok: r.firstKocok,
            round: r.round,
            isMember,
            isHost,
            code: isMember ? r.code : null,
          };
        } catch {
          failed = true;
          throw new Error("A room could not be loaded. This page was not advanced. Please retry.");
        }
      }
    }));
    // Hide dev-test rooms that were created by automated scripts during
    // verification (verify-arisan.mts seed room, the postpone UI exercise).
    // They live on-chain forever but shouldn't clutter a real user's
    // /arisan list — persona testing flagged them as the loudest "is this
    // demo or real?" signal on first visit.
    const DEV_ROOM_NAMES = new Set(["Postpone test", "Verify · Arisan Rooms"]);
    const mine = rooms
      .filter((r) => !DEV_ROOM_NAMES.has(r.name))
      .filter((r) => r.isMember);
    return { ready: true as const, total: count, mine, nextCursor: page.nextCursor };
  } catch (e) {
    return {
      ready: false as const,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Owner decision, 3 Dec 2026: Arisan is closed to new rooms in production
 * ("close new, keep existing rooms"). Creating and joining refuse here as well
 * as in the UI; every action on an existing room keeps working. */
const ARISAN_NEW_ROOMS_CLOSED = {
  ok: false as const,
  error: "Arisan is closed to new rooms for now. Existing rooms stay open to their members.",
  errorKey: "arisan.closedNotice",
};
function arisanNewRoomsClosed() { return !arisanNewRoomsOpen; }

export async function arisanCreate(input: {
  name: string;
  memberTarget: number;
  share: MoneyInput;
  cadence: ArisanCadence;
  firstKocok: number;
  joinDeadline: number;
  timeZone: string;
  editable: boolean;
  placeKind: "remote" | "place";
  mapsUrl: string;
}) {
  if (arisanNewRoomsClosed()) return ARISAN_NEW_ROOMS_CLOSED;
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  const id = configuredArisanV42Id();
  if (!id) return { ok: false as const, error: "The v4.2 room contract is not deployed in this environment yet." };
  if (!input || typeof input !== "object")
    return { ok: false as const, error: "Invalid request" };
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const memberTarget = Number(input.memberTarget);
  const shareStroops = amountStroops(input.share);
  if (!Number.isInteger(memberTarget) || memberTarget < 4 || memberTarget > 20)
    return { ok: false as const, error: "Members must be 4–20" };
  if (name.length < 2 || name.length > 40 || Buffer.byteLength(name, "utf8") > 40)
    return { ok: false as const, error: "Enter a room name with 2–40 characters." };
  if (input.cadence !== "Weekly" && input.cadence !== "Biweekly" && input.cadence !== "Monthly")
    return { ok: false as const, error: "Choose a valid draw interval." };
  const cadence: ArisanCadence = input.cadence;
  if (shareStroops == null)
    return { ok: false as const, error: "Enter a valid share amount" };
  const minShareStroops = 89_230_769n;
  const maxShareStroops = 89_230_769_231n;
  if (shareStroops < minShareStroops || shareStroops > maxShareStroops)
    return { ok: false as const, error: "A share must be between $1 and $1,000." };
  if (typeof input.timeZone !== "string" || !["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"].includes(input.timeZone)
    || typeof input.editable !== "boolean" || (input.placeKind !== "remote" && input.placeKind !== "place")
    || typeof input.mapsUrl !== "string" || input.mapsUrl.length > 1200
    || input.placeKind === "place" && (!input.mapsUrl.trim() || !validArisanMapsUrl(input.mapsUrl.trim()))
    || input.placeKind === "remote" && input.mapsUrl !== "")
    return { ok: false as const, error: "Review the timezone and meeting location." };

  const now = Math.floor(Date.now() / 1000);
  const firstKocok = Number(input.firstKocok);
  const joinDeadline = Number(input.joinDeadline);
  if (!Number.isSafeInteger(firstKocok) || !Number.isSafeInteger(joinDeadline)
    || joinDeadline <= now || firstKocok <= joinDeadline || firstKocok - now > 365 * 86400)
    return { ok: false as const, error: "Choose a future join deadline and a first draw within one year." };

  // Never sign prototype-specific terms against an older fast-demo contract.
  // The capability and cadence checks make a misconfigured deployment fail closed.
  try {
    const version = Number(await readContract(id, "prototype_rooms_version"));
    const info = await readContract(id, "installment_contract_info") as Record<string, unknown> | null;
    const drawVersion = Number(await readContract(id, "v42_draw_version"));
    if (version !== 2 || drawVersion !== 1 || !info
      || info.token !== CONTRACTS.tokenXlmSac
      || Number(info.cadence_weekly) !== 7 * 86400
      || Number(info.cadence_biweekly) !== 14 * 86400
      || Number(info.cadence_monthly) !== 30 * 86400)
      return { ok: false as const, error: "The room contract does not support the current prototype schedule yet." };
  } catch {
    return { ok: false as const, error: "The room contract does not support prototype terms yet." };
  }

  let availableStroops: bigint;
  try {
    const spending = await readAccountSpending();
    if (!spending.ok || !/^\d{1,20}$/.test(spending.balance.availableStroops))
      return { ok: false as const, error: "Your available Testnet XLM balance could not be confirmed. No room was created." };
    availableStroops = BigInt(spending.balance.availableStroops);
  } catch {
    return { ok: false as const, error: "Your available Testnet XLM balance could not be confirmed. No room was created." };
  }
  if (availableStroops < shareStroops * BigInt(memberTarget))
    return { ok: false as const, error: "Your available Testnet XLM balance is below the full room deposit. No room was created." };

  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;

  // Client-supplied invite code (CSPRNG-derived). The contract checks
  // uniqueness on insert; we pre-flight a few candidates so a 1-in-10^9
  // collision still picks up cleanly on the next try without round-tripping
  // through the contract's InvalidParams error.
  let code = genArisanCode();
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const existing = await readContract(id, "room_by_code", [sc.sym(code)]);
      if (existing == null) break; // free
    } catch {
      // room_by_code returns NotFound on miss — that's the case we want.
      break;
    }
    code = genArisanCode();
  }

  const r = await invokeAs(s.secret, id, "create_prototype_room", [
    sc.addr(s.publicKey),
    sc.sym(code),
    sc.str(name),
    sc.u32(memberTarget),
    sc.i128(shareStroops),
    sc.unitVariant(cadence),
    sc.u64(firstKocok),
    sc.u64(joinDeadline),
    sc.str(input.timeZone),
    sc.bool(input.editable),
  ]);
  if (!r.ok) return arisanTransactionFailure(r);
  const roomId = Number(r.value);
  if (!validArisanRoomId(roomId)) return { ok: false as const, pending: true as const, hash: r.hash, link: txLink(r.hash), error: "The room transaction is confirmed, but its room number could not be verified. Check your rooms before retrying." };
  let locationSaved = false;
  try {
    const { saveArisanGathering } = await import("@/lib/server/arisanGatherings");
    const saved = await saveArisanGathering({
      kind: "upfront", roomId, contractId: id,
      mode: input.placeKind === "place" ? "in_person" : "online",
      venueName: "", address: "", mapsUrl: input.placeKind === "place" ? input.mapsUrl.trim() : "",
      onlineUrl: "", startsAt: null, timeZone: null,
      expectedRevision: 0, mutationId: globalThis.crypto.randomUUID(),
    });
    locationSaved = saved.ok;
  } catch {
    // The on-chain room is already confirmed. Do not report creation as failed
    // or invite a second deposit; the room page can show the incomplete setup.
  }
  await syncArisanV42KeepaliveWatch(id, roomId);
  return {
    ok: true as const,
    id: roomId,
    contractId: id,
    code,
    link: txLink(r.hash),
    locationSaved,
  };
}

export async function arisanUpdateRoomSchedule(input: {
  contractId?: string;
  roomId: number;
  cadence: ArisanCadence;
  firstKocok: number;
  joinDeadline: number;
  timeZone: string;
}) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit room transactions." };
  const id = resolveArisanRoomContractId(input?.contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  if (!input || typeof input !== "object" || !validArisanRoomId(input.roomId)
    || input.cadence !== "Weekly" && input.cadence !== "Biweekly" && input.cadence !== "Monthly"
    || typeof input.timeZone !== "string" || !["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"].includes(input.timeZone))
    return { ok: false as const, error: "Review the schedule details." };
  const now = Math.floor(Date.now() / 1000);
  const firstKocok = Number(input.firstKocok), joinDeadline = Number(input.joinDeadline);
  if (!Number.isSafeInteger(firstKocok) || !Number.isSafeInteger(joinDeadline)
    || joinDeadline <= now || firstKocok <= joinDeadline || firstKocok - now > 365 * 86400)
    return { ok: false as const, error: "Choose a future join deadline and a first draw within one year." };
  let owner: { ok: true; publicKey: string } | { ok: false; error: string };
  try { owner = await authenticatedArisanWallet(); }
  catch { return { ok: false as const, error: "Your saved wallet could not be verified." }; }
  if (!owner.ok) return owner;
  let room: Awaited<ReturnType<typeof readArisanRoom>>;
  let settings: Record<string, unknown>;
  try {
    room = await readArisanRoom(id, input.roomId);
    const raw = await readContract(id, "prototype_room_settings", [sc.u32(input.roomId)]);
    if (!raw || typeof raw !== "object") return { ok: false as const, error: "This room does not have an editable prototype schedule." };
    settings = raw as Record<string, unknown>;
  } catch {
    return { ok: false as const, error: "This room does not have an editable prototype schedule." };
  }
  if (room.host !== owner.publicKey) return { ok: false as const, error: "Only the authenticated room host can change this schedule." };
  if (room.status !== "Open") return { ok: false as const, error: "The room has started; its schedule is now fixed." };
  if ((settings.version !== 1 && settings.version !== 2) || settings.editable !== true)
    return { ok: false as const, error: "This room's schedule is fixed." };
  const resolvedSigner = await arisanSavedSigner(owner.publicKey);
  if (!resolvedSigner.ok) return resolvedSigner;
  const result = await invokeAs(resolvedSigner.signer.secret, id, "update_room_schedule", [
    sc.u32(input.roomId), sc.addr(owner.publicKey), sc.unitVariant(input.cadence),
    sc.u64(firstKocok), sc.u64(joinDeadline), sc.str(input.timeZone),
  ]);
  if (!result.ok) return arisanTransactionFailure(result);
  let notificationSaved = false, notifiedMembers = 0;
  try {
    const notified = await import("@/lib/server/arisanGatherings").then(({ notifyArisanScheduleUpdate }) => notifyArisanScheduleUpdate({
      contractId: id, roomId: input.roomId, host: owner.publicKey, cadence: input.cadence, firstKocok, joinDeadline, timeZone: input.timeZone,
    }));
    notificationSaved = notified.ok;
    if (notified.ok) notifiedMembers = notified.notifiedMembers;
  } catch {
    // The schedule transaction is final. A failed inbox write is reported
    // separately so the host does not repeat the contract update.
  }
  return { ok: true as const, link: txLink(result.hash), notificationSaved, notifiedMembers };
}

export async function arisanResolveCode(rawCode: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not resolve live invitations." };
  const deployments = [configuredArisanV42Id(), arisanRoomsId()].filter((id): id is string => id !== null);
  if (!deployments.length) return { ok: false as const, error: "Contract not configured" };
  if (typeof rawCode !== "string") return { ok: false as const, error: "Code must be 6 characters" };
  const code = rawCode.trim().toUpperCase();
  // Source ROOM_CODE accepts 0 and 1 (only O and I are excluded). Codes issued
  // here never contain 0 or 1, so such a code simply resolves to "not found".
  if (!/^[A-HJ-NP-Z0-9]{6}$/.test(code))
    return { ok: false as const, error: "Code must be 6 characters" };
  const matches: { id: number; contractId: string }[] = [];
  for (const contractId of deployments) {
    try {
      const roomId = await readContract(contractId, "room_by_code", [sc.sym(code)]);
      const rid = Number(roomId);
      if (validArisanRoomId(rid)) matches.push({ id: rid, contractId });
    } catch {
      // Continue so old invitation codes resolve while the new deployment is
      // being configured or has no matching room.
    }
  }
  if (matches.length === 1) return { ok: true as const, ...matches[0], code };
  if (matches.length > 1) return { ok: false as const, error: "This code matches more than one Arisan deployment. Open the room's exact invite link." };
  return { ok: false as const, error: "Code not found" };
}

export async function arisanJoin(invitation: ArisanReviewedInvitation) {
  if (arisanNewRoomsClosed()) return ARISAN_NEW_ROOMS_CLOSED;
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanInvitation(invitation))
    return { ok: false as const, error: "Review a valid invitation and exact deposit before joining." };
  const id = resolveArisanRoomContractId(invitation.contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const owner = await authenticatedArisanWallet();
  if (!owner.ok) return owner;
  if (owner.publicKey !== invitation.viewer)
    return { ok: false as const, error: "Your wallet changed. Review this invitation again." };
  try {
    const checked = await checkedArisanInvitation(id, invitation);
    if (!checked.ok) return checked;
    const resolvedSigner = await arisanSavedSigner(invitation.viewer);
    if (!resolvedSigner.ok) return resolvedSigner;
    // Wallet/auth resolution can take time. Bind the final current terms and
    // join window again immediately before submitting the deposit transaction.
    const current = await checkedArisanInvitation(id, invitation);
    if (!current.ok) return current;
    const s = resolvedSigner.signer;
    const r = await invokeAs(s.secret, id, "join_room", [
      sc.u32(invitation.roomId), sc.sym(invitation.code), sc.addr(s.publicKey),
    ]);
    return r.ok
      ? { ok: true as const, id: invitation.roomId, contractId: id, link: txLink(r.hash) }
      : arisanTransactionFailure(r);
  } catch {
    return arisanUnavailable();
  }
}

export async function arisanLeave(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const r = await invokeAs(s.secret, id, "leave_room", [
    sc.u32(Number(roomId)),
    sc.addr(s.publicKey),
  ]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : arisanTransactionFailure(r);
}

export async function arisanStart(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const r = await invokeAs(s.secret, id, "start_room", [
    sc.u32(Number(roomId)),
    sc.addr(s.publicKey),
  ]);
  if (!r.ok) return arisanTransactionFailure(r);
  await syncArisanV42KeepaliveWatch(id, roomId);
  return { ok: true as const, link: txLink(r.hash) };
}

export async function arisanCancel(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const r = await invokeAs(s.secret, id, "cancel_room", [
    sc.u32(Number(roomId)),
    sc.addr(s.publicKey),
  ]);
  return r.ok
    ? { ok: true as const, link: txLink(r.hash) }
    : arisanTransactionFailure(r);
}

function arisanDrawSecret(
  signer: { publicKey: string; secret: string },
  contractId: string,
  roomId: number,
  round: number
) {
  return deriveArisanSecret({
    signingSecret: signer.secret,
    contractId,
    roomId,
    round,
    participant: signer.publicKey,
  });
}

export async function arisanCommit(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const rid = roomId;
  try {
    const round = (await readArisanRoom(id, rid)).round;
    const secret = arisanDrawSecret(s, id, rid, round);
    const commitment = createArisanCommitment({
      contractId: id,
      roomId: rid,
      round,
      participant: s.publicKey,
      secret,
    });
    const r = await invokeAs(s.secret, id, "commit_draw", [
      sc.u32(rid),
      sc.addr(s.publicKey),
      sc.bytes(commitment),
    ]);
    return r.ok
      ? { ok: true as const, hash: r.hash, link: txLink(r.hash) }
      : {
          ...arisanTransactionFailure(r),
          ok: false as const,
          errorKey: arisanFriendlyError(r.error, "arisan.somethingWrong"),
        };
  } catch {
    return arisanUnavailable();
  }
}

export async function arisanReveal(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const rid = roomId;
  try {
    const round = (await readArisanRoom(id, rid)).round;
    const secret = arisanDrawSecret(s, id, rid, round);
    const r = await invokeAs(s.secret, id, "reveal_draw", [
      sc.u32(rid),
      sc.addr(s.publicKey),
      sc.bytes(secret),
    ]);
    return r.ok
      ? { ok: true as const, hash: r.hash, link: txLink(r.hash) }
      : {
          ...arisanTransactionFailure(r),
          ok: false as const,
          errorKey: arisanFriendlyError(r.error, "arisan.somethingWrong"),
        };
  } catch {
    return arisanUnavailable();
  }
}

export async function arisanFinalize(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const rid = roomId;
  const r = await invokeAs(s.secret, id, "finalize_draw", [
    sc.u32(rid),
    sc.addr(s.publicKey),
  ]);
  if (!r.ok) return arisanTransactionFailure(r);
  const winner = typeof r.value === "string" ? r.value : "";
  return {
    ok: true as const,
    winner,
    winnerLabel: arisanLabelOf(winner, s.publicKey),
    link: txLink(r.hash),
  };
}

function arisanV42ContractId(requested?: string): string | null {
  const id = resolveArisanRoomContractId(requested);
  return id && id === configuredArisanV42Id() ? id : null;
}

/** The signed-in member pins one hidden entropy commitment on chain. Its
 * preimage stays encrypted in server custody until the authorized draw call. */
export async function arisanSignDrawV42(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = arisanV42ContractId(contractId);
  if (!id) return { ok: false as const, error: "The v4.2 room contract is not configured." };
  const resolved = await arisanSavedSigner();
  if (!resolved.ok) return resolved;
  const signer = resolved.signer;
  try {
    const { getOrCreateV42DrawSecret } = await import("@/lib/server/arisanV42DrawSecrets");
    const state = await readContract(id, "v42_draw_state", [sc.u32(roomId)]) as Record<string, unknown>;
    const round = Number(state.round);
    const signers = Array.isArray(state.signers) ? state.signers as string[] : [];
    if (Number(state.version) !== 2 || signers.includes(signer.publicKey))
      return { ok: false as const, error: "This wallet has already signed this draw." };
    const pinned = await getOrCreateV42DrawSecret({ contractId: id, roomId, round, signer: signer.publicKey });
    if (!pinned) return { ok: false as const, error: "Secure draw signing is unavailable. No transaction was submitted." };
    const result = await invokeAs(signer.secret, id, "sign_draw_v42", [
      sc.u32(roomId), sc.addr(signer.publicKey), xdr.ScVal.scvBytes(pinned.commitment),
    ]);
    return result.ok
      ? { ok: true as const, hash: result.hash, link: txLink(result.hash) }
      : arisanTransactionFailure(result);
  } catch {
    return arisanUnavailable();
  }
}

/** The room's authorized runner reveals each signer preimage inside the same
 * draw transaction. Contract commitments are validated before any winner is
 * stored; failed simulations move no funds and do not expose preimages. */
export async function arisanDrawV42(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = arisanV42ContractId(contractId);
  if (!id) return { ok: false as const, error: "The v4.2 room contract is not configured." };
  const resolved = await arisanSavedSigner();
  if (!resolved.ok) return resolved;
  const caller = resolved.signer;
  try {
    const { readV42DrawSecret, clearV42DrawSecrets } = await import("@/lib/server/arisanV42DrawSecrets");
    const state = await readContract(id, "v42_draw_state", [sc.u32(roomId)]) as Record<string, unknown>;
    if (Number(state.version) !== 2 || state.held || !Array.isArray(state.signers))
      return { ok: false as const, error: "The room is not ready for a draw." };
    const round = Number(state.round);
    const signers = state.signers as string[];
    if (signers.length < Number(state.required_signatures) || signers.length > 3
      || signers.some((address) => typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address)))
      return { ok: false as const, error: "The required member signatures are not complete." };
    const secrets: Buffer[] = [];
    for (const signer of signers) {
      const saved = await readV42DrawSecret({ contractId: id, roomId, round, signer });
      if (!saved) return { ok: false as const, error: "A signer commitment cannot be opened from secure server storage. The room can close after its stall window." };
      secrets.push(saved.secret);
    }
    const secretVector = xdr.ScVal.scvVec(secrets.map((secret) => xdr.ScVal.scvBytes(secret)));
    const result = await invokeAs(caller.secret, id, "draw_v42", [
      sc.u32(roomId), sc.addr(caller.publicKey), secretVector,
    ]);
    if (!result.ok) return arisanTransactionFailure(result);
    await clearV42DrawSecrets({ contractId: id, roomId, round });
    const winner = typeof result.value === "string" && StrKey.isValidEd25519PublicKey(result.value) ? result.value : "";
    if (!winner) return { ok: false as const, pending: true as const, hash: result.hash, link: txLink(result.hash), error: "The draw is confirmed, but its winner could not be verified. Refresh before any retry." };
    return { ok: true as const, winner, winnerLabel: arisanLabelOf(winner, caller.publicKey), link: txLink(result.hash) };
  } catch {
    return arisanUnavailable();
  }
}

/** Separate authenticated payout step for a held v4.2 winner. */
export async function arisanReleaseFundV42(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = arisanV42ContractId(contractId);
  if (!id) return { ok: false as const, error: "The v4.2 room contract is not configured." };
  const resolved = await arisanSavedSigner();
  if (!resolved.ok) return resolved;
  const result = await invokeAs(resolved.signer.secret, id, "release_fund_v42", [
    sc.u32(roomId), sc.addr(resolved.signer.publicKey),
  ]);
  return result.ok ? { ok: true as const, winner: result.value, link: txLink(result.hash) } : arisanTransactionFailure(result);
}

/** Member-only recovery once the v4.2 draw window plus its 14-day stall grace expires. */
export async function arisanCloseStalledV42(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = arisanV42ContractId(contractId);
  if (!id) return { ok: false as const, error: "The v4.2 room contract is not configured." };
  const resolved = await arisanSavedSigner();
  if (!resolved.ok) return resolved;
  let round: number | null = null;
  try {
    const state = await readContract(id, "v42_draw_state", [sc.u32(roomId)]) as Record<string, unknown>;
    if (Number(state.version) === 2 && Number.isSafeInteger(Number(state.round))) round = Number(state.round);
  } catch {
    // Contract authorization and timing remain authoritative. Secret cleanup is
    // best-effort if a transient read failure precedes the confirmed refund.
  }
  const result = await invokeAs(resolved.signer.secret, id, "emergency_dissolve", [
    sc.u32(roomId), sc.addr(resolved.signer.publicKey),
  ]);
  if (result.ok && round !== null) {
    const { clearV42DrawSecrets } = await import("@/lib/server/arisanV42DrawSecrets");
    await clearV42DrawSecrets({ contractId: id, roomId, round });
  }
  return result.ok ? { ok: true as const, link: txLink(result.hash) } : arisanTransactionFailure(result);
}

/** Map raw Soroban contract trap strings to compact i18n keys the UI can
 *  render. The on-chain enum is `Error::{AlreadyInitialized=1, NotInitialized=2,
 *  InvalidParams=3, NotFound=4, WrongStatus=5, NotHost=6, NotMember=7,
 *  AlreadyJoined=8, RoomFull=9, NotYet=10, AlreadyPostponed=11,
 *  AlreadyCommitted=14, AlreadyRevealed=15, NoCommitment=16,
 *  InvalidReveal=17, NotEligible=18, CommitStarted=19}` — simulation surfaces
 *  `Error(Contract, #N)` somewhere in the message. */
function arisanFriendlyError(raw: string | undefined, fallbackKey: string) {
  const s = (raw ?? "").toString();
  const m = s.match(/Error\(Contract,\s*#(\d+)\)/);
  if (!m) return fallbackKey;
  const code = Number(m[1]);
  // Keep this list aligned with contracts/arisan_rooms/src/lib.rs Error.
  const map: Record<number, string> = {
    5: "arisan.somethingWrong", // WrongStatus — generic
    6: "arisan.room.postponeOnlyHost", // NotHost
    7: "arisan.somethingWrong", // NotMember — generic
    11: "arisan.room.alreadyPostponed",
    14: "arisan.draw.alreadyCommitted",
    15: "arisan.draw.alreadyRevealed",
    16: "arisan.draw.commitFirst",
    17: "arisan.draw.invalidReveal",
    18: "arisan.draw.notEligible",
    19: "arisan.draw.commitStarted",
  };
  return map[code] ?? fallbackKey;
}

export async function arisanPostpone(roomId: number, delaySeconds: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  if (typeof delaySeconds !== "number" || !Number.isSafeInteger(delaySeconds) || delaySeconds < 0)
    return { ok: false as const, error: "Invalid postponement" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const delay = delaySeconds;
  const resolvedSigner = await arisanSavedSigner();
  if (!resolvedSigner.ok) return resolvedSigner;
  const s = resolvedSigner.signer;
  const r = await invokeAs(s.secret, id, "postpone_kocok", [
    sc.u32(Number(roomId)),
    sc.addr(s.publicKey),
    sc.u64(delay),
  ]);
  if (r.ok) return { ok: true as const, link: txLink(r.hash) };
  // Surface a translation key the UI can render instead of the raw XDR /
  // HostError dump. The UI's run() helper falls back to the raw error if
  // errorKey is absent, so older callers stay compatible.
  return {
    ...arisanTransactionFailure(r),
    ok: false as const,
    errorKey: arisanFriendlyError(r.error, "arisan.somethingWrong"),
  };
}

/** Demo helper: have the configured friends auto-join a room by reading its
 *  code from chain. Skips friends already seated. */
export async function arisanFriendsJoin(roomId: number, contractId?: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const authorized = await authorizedArisanHost(id, roomId);
  if (!authorized.ok) return authorized;
  if (authorized.room.status !== "Open" || Math.floor(Date.now() / 1000) >= authorized.room.joinDeadline)
    return { ok: false as const, error: "This room is no longer open for joining." };
  try {
    const code = authorized.room.code;
    let joined = 0;
    for (const f of arisanFriendsList()) {
      const lockedRaw = (await readContract(id, "locked_of", [
        sc.u32(roomId),
        sc.addr(f.pub()),
      ])) as number | bigint | null;
      const locked = lockedRaw == null ? 0n : BigInt(lockedRaw);
      if (locked > 0n) continue;
      const r = await invokeAs(f.secret(), id, "join_room", [
        sc.u32(roomId),
        sc.sym(code),
        sc.addr(f.pub()),
      ]);
      if (!r.ok) return arisanTransactionFailure(r);
      joined++;
    }
    return { ok: true as const, joined };
  } catch {
    return arisanUnavailable();
  }
}

async function arisanFriendsDrawAction(
  roomId: number,
  action: "commit" | "reveal",
  limit = Number.POSITIVE_INFINITY,
  contractId?: string,
) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit transactions." };
  if (!validArisanRoomId(roomId)) return { ok: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ok: false as const, error: "Contract not configured" };
  const rid = roomId;
  const authorized = await authorizedArisanHost(id, rid);
  if (!authorized.ok) return authorized;
  const room = authorized.room;
  try {
    const members =
      ((await readContract(id, "get_members", [sc.u32(rid)])) as string[]) || [];
    const links: string[] = [];
    let submitted = 0;

    for (const friend of arisanFriendsList()) {
      if (submitted >= limit) break;
      const publicKey = friend.pub();
      if (!members.includes(publicKey)) continue;
      const won = Boolean(
        await readContract(id, "has_won", [sc.u32(rid), sc.addr(publicKey)])
      );
      if (won) continue;
      const committed = Boolean(
        await readContract(id, "has_committed", [
          sc.u32(rid),
          sc.u32(room.round),
          sc.addr(publicKey),
        ])
      );
      const revealed = Boolean(
        await readContract(id, "has_revealed", [
          sc.u32(rid),
          sc.u32(room.round),
          sc.addr(publicKey),
        ])
      );
      if ((action === "commit" && committed) || (action === "reveal" && revealed))
        continue;
      if (action === "reveal" && !committed) continue;

      const signer = { publicKey, secret: friend.secret() };
      const secret = arisanDrawSecret(signer, id, rid, room.round);
      const args = [sc.u32(rid), sc.addr(publicKey)];
      const result =
        action === "commit"
          ? await invokeAs(signer.secret, id, "commit_draw", [
              ...args,
              sc.bytes(
                createArisanCommitment({
                  contractId: id,
                  roomId: rid,
                  round: room.round,
                  participant: publicKey,
                  secret,
                })
              ),
            ])
          : await invokeAs(signer.secret, id, "reveal_draw", [
              ...args,
              sc.bytes(secret),
            ]);
      if (!result.ok)
        return arisanTransactionFailure(result);
      submitted++;
      links.push(txLink(result.hash));
    }
    return {
      ok: true as const,
      submitted,
      links,
      link: links.at(-1),
    };
  } catch {
    return arisanUnavailable();
  }
}

export async function arisanFriendsCommit(roomId: number, contractId?: string) {
  return arisanFriendsDrawAction(roomId, "commit", Number.POSITIVE_INFINITY, contractId);
}

export async function arisanFriendsReveal(roomId: number, limit = 2, contractId?: string) {
  if (typeof limit !== "number" || !Number.isFinite(limit))
    return { ok: false as const, error: "Invalid reveal limit" };
  const safeLimit = Math.max(1, Math.min(2, Math.floor(limit) || 2));
  return arisanFriendsDrawAction(roomId, "reveal", safeLimit, contractId);
}

export async function arisanContractBalance(contractId?: string) {
  if (isLocalPreview) return { ready: false as const, error: "Local preview does not read live balances." };
  const id = resolveArisanRoomContractId(contractId);
  if (!id) return { ready: false as const, error: "Contract not configured" };
  try {
    const raw = await readContract(CONTRACTS.tokenXlmSac, "balance", [sc.addr(id)]);
    return { ready: true as const, stroops: BigInt(raw as number | bigint).toString() };
  } catch {
    return {
      ready: false as const,
      error: "The room balance could not be read.",
    };
  }
}

export async function arisanRoomState(roomId: number, requestedContractId?: string) {
  if (isLocalPreview) return { ready: false as const, error: "Local preview does not read live rooms." };
  if (!validArisanRoomId(roomId)) return { ready: false as const, error: "Invalid room" };
  const id = resolveArisanRoomContractId(requestedContractId);
  if (!id) return { ready: false as const };
  try {
    const me = await currentArisanPublicKey();
    const owner = await authenticatedArisanWallet();
    const verifiedPersonal = owner.ok && owner.publicKey === me;
    const personalLabelViewer = verifiedPersonal ? me : null;
    const rid = roomId;
    const room = await readArisanRoom(id, rid);
    let protocolVersion = 1;
    try {
      protocolVersion = Number(await readContract(id, "draw_protocol_version", [sc.u32(rid)]));
    } catch {
      if (id === configuredArisanV42Id()) throw new Error("The v4.2 room contract did not return its draw protocol version.");
    }
    if (protocolVersion !== 1 && protocolVersion !== 2) throw new Error("Room draw protocol is unsupported");
    let rawV42: Record<string, unknown> | null = null;
    if (protocolVersion === 2) {
      const state = await readContract(id, "v42_draw_state", [sc.u32(rid)]);
      if (!state || typeof state !== "object") throw new Error("v4.2 draw state could not be confirmed");
      rawV42 = state as Record<string, unknown>;
      if (Number(rawV42.version) !== 2) throw new Error("v4.2 draw state version did not match the room");
    }
    const members =
      ((await readContract(id, "get_members", [sc.u32(rid)])) as string[]) ||
      [];
    let prototypeSettings: { timeZone: string; editable: boolean } | null = null;
    try {
      const raw = await readContract(id, "prototype_room_settings", [sc.u32(rid)]);
      if (raw && typeof raw === "object") {
        const value = raw as Record<string, unknown>;
        const zones = ["UTC", "Asia/Manila", "Asia/Jakarta", "Asia/Ho_Chi_Minh"];
        if ((value.version === 1 || value.version === 2) && typeof value.time_zone === "string" && zones.includes(value.time_zone) && typeof value.editable === "boolean") {
          prototypeSettings = { timeZone: value.time_zone, editable: value.editable };
        }
      }
    } catch {
      // Rooms from older deployments predate prototype schedule settings.
    }

    let drawPhase: ArisanDrawPhase | null = null;
    let commitAt = room.firstKocok;
    let revealAt = room.firstKocok;
    let commitCount = 0;
    let revealCount = 0;
    if (room.status === "Active") {
      if (protocolVersion === 2 && rawV42) {
        commitAt = Number(rawV42.draw_at);
        revealAt = Number(rawV42.window_closes_at);
        commitCount = Array.isArray(rawV42.signers) ? rawV42.signers.length : 0;
        revealCount = Array.isArray(rawV42.revealed_signers) ? rawV42.revealed_signers.length : 0;
      } else {
        const [rawPhase, rawCommitAt, rawRevealAt, rawCommitCount, rawRevealCount] =
          await Promise.all([
            readContract(id, "draw_phase", [sc.u32(rid)]),
            readContract(id, "kocok_at", [sc.u32(rid), sc.u32(room.round)]),
            readContract(id, "reveal_at", [sc.u32(rid), sc.u32(room.round)]),
            readContract(id, "commit_count", [sc.u32(rid), sc.u32(room.round)]),
            readContract(id, "reveal_count", [sc.u32(rid), sc.u32(room.round)]),
          ]);
        drawPhase = arisanNormalizeDrawPhase(rawPhase);
        commitAt = Number(rawCommitAt);
        revealAt = Number(rawRevealAt);
        commitCount = Number(rawCommitCount);
        revealCount = Number(rawRevealCount);
      }
    }

    const seats = await Promise.all(
      members.map(async (addr) => {
        const [won, committed, revealed, fundedStroops] = await Promise.all([
          readContract(id, "has_won", [sc.u32(rid), sc.addr(addr)]).then(Boolean),
          room.status === "Active"
            ? readContract(id, "has_committed", [
                sc.u32(rid),
                sc.u32(room.round),
                sc.addr(addr),
              ]).then(Boolean)
            : false,
          room.status === "Active"
            ? readContract(id, "has_revealed", [
                sc.u32(rid),
                sc.u32(room.round),
                sc.addr(addr),
              ]).then(Boolean)
            : false,
          // locked_of is a historical contribution, not the unspent pool.
          // An unavailable or malformed read must never invent a zero deposit.
          readContract(id, "locked_of", [sc.u32(rid), sc.addr(addr)])
            .then((value: unknown) => typeof value === "bigint"
              && value >= 0n && value <= (1n << 127n) - 1n ? value.toString() : null)
            .catch(() => null),
        ]);
        return {
          addr,
          label: arisanLabelOf(addr, personalLabelViewer),
          won,
          committed,
          revealed,
          fundedStroops,
          isYou: verifiedPersonal && addr === me,
        };
      })
    );

    // Rounds are 1-indexed: start_room sets room.round=1 and KocokAt(1)=
    // first_kocok. Each kocok increments room.round, so finished winners live
    // at Winner(1)..Winner(room.round-1). Status flips to Done after the
    // member_count-th kocok, when room.round overshoots by one.
    const winners: Array<{
      round: number;
      addr: string;
      label: string;
      ts: number;
    }> = [];
    for (let r = 1; r < room.round; r++) {
      try {
        const addr = (await readContract(id, "winner_of", [
          sc.u32(rid),
          sc.u32(r),
        ])) as string;
        const ts = Number(
          (await readContract(id, "kocok_at", [sc.u32(rid), sc.u32(r)])) ?? 0
        );
        winners.push({
          round: r,
          addr,
          label: arisanLabelOf(addr, personalLabelViewer),
          ts,
        });
      } catch {
        /* ignore — round write may be eventually consistent */
      }
    }

    const cadenceSecs = ARISAN_CADENCE_SECS[room.cadence];
    const pot = room.shareStroops * BigInt(room.memberTarget);
    const isMember = verifiedPersonal && me !== null && members.includes(me);
    const isHost = verifiedPersonal && room.host === me;
    const canUseDemoFriends = verifiedPersonal && isHost;
    const seatsFull = seats.length >= room.memberTarget;
    const startWindowOpen = Math.floor(Date.now() / 1000) < room.firstKocok;
    const mySeat = seats.find((seat) => seat.isYou);
    const nextActionAt = drawPhase === "Commit" ? commitAt : revealAt;

    let v42: ArisanV42State | null = null;
    if (protocolVersion === 2 && rawV42) {
      const signers = Array.isArray(rawV42.signers) ? rawV42.signers as string[] : [];
      const revealedSigners = Array.isArray(rawV42.revealed_signers) ? rawV42.revealed_signers as string[] : [];
      const proofSigners = Array.isArray(rawV42.proof_signers) ? rawV42.proof_signers as string[] : [];
      const proofSecrets = Array.isArray(rawV42.proof_secrets) ? rawV42.proof_secrets.map(arisanHexBytes) : [];
      if ([...signers, ...revealedSigners, ...proofSigners].some((address) => typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address))
        || proofSecrets.some((secret) => secret === null)
        || proofSigners.length !== proofSecrets.length || proofSigners.length > 3
        || new Set(proofSigners).size !== proofSigners.length)
        throw new Error("v4.2 signer roster could not be confirmed");
      const requiredSignatures = Number(rawV42.required_signatures);
      const drawAt = Number(rawV42.draw_at);
      const windowClosesAt = Number(rawV42.window_closes_at);
      const masterAway = Boolean(rawV42.master_away);
      const recoveryMode = Boolean(rawV42.recovery_mode);
      const held = Boolean(rawV42.held);
      const heldRecoveryMode = Boolean(rawV42.held_recovery_mode);
      const heldWinner = typeof rawV42.held_winner === "string" && StrKey.isValidEd25519PublicKey(rawV42.held_winner)
        ? rawV42.held_winner : null;
      const heldRound = Number(rawV42.held_round);
      const selectedIndex = Number(rawV42.selected_index);
      const receiptEligibleCount = Number(rawV42.eligible_count);
      const drawnAt = Number(rawV42.drawn_at);
      const eligibleHash = arisanHexBytes(rawV42.eligible_hash);
      const entropyHash = arisanHexBytes(rawV42.entropy_hash);
      if (![2, 3].includes(requiredSignatures) || !Number.isSafeInteger(drawAt) || !Number.isSafeInteger(windowClosesAt)
        || !Number.isSafeInteger(heldRound) || heldRound < 0 || heldRound > room.memberTarget
        || !Number.isSafeInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > room.memberTarget
        || !Number.isSafeInteger(receiptEligibleCount) || receiptEligibleCount < 0 || receiptEligibleCount > room.memberTarget
        || !Number.isSafeInteger(drawnAt) || drawnAt < 0
        || eligibleHash === null || entropyHash === null || held && heldWinner === null
        || held && heldRound !== room.round
        || !held && heldRound > 0 && heldRound !== room.round - 1
        || heldRound === 0 && proofSigners.length !== 0
        || heldRound > 0 && (proofSigners.length !== (heldRecoveryMode ? 3 : 2)
          || proofSigners.some((signer) => signer === room.host))
        || heldWinner !== null && (receiptEligibleCount < 1 || selectedIndex >= receiptEligibleCount || drawnAt < 1))
        throw new Error("v4.2 draw receipt could not be confirmed");
      const now = Math.floor(Date.now() / 1000);
      const inDrawWindow = now >= drawAt && now < windowClosesAt;
      const released = !held && heldWinner !== null && heldRound === room.round - 1 && now < drawAt;
      const signedByMe = me !== null && signers.includes(me);
      const callerIsDrawAuthority = recoveryMode ? signedByMe : isHost;
      const canSign = room.status === "Active" && inDrawWindow && !held && isMember && !isHost
        && !!mySeat && !signedByMe && signers.length < requiredSignatures;
      const canDraw = room.status === "Active" && inDrawWindow && !held && signers.length >= requiredSignatures
        && callerIsDrawAuthority;
      const canRelease = room.status === "Active" && held
        && (heldRecoveryMode ? signedByMe : isHost)
        && now < windowClosesAt + 14 * 86400;
      const canCloseStalled = room.status === "Active" && isMember && now >= windowClosesAt + 14 * 86400;
      v42 = {
        signers, requiredSignatures, recoveryMode, masterAway,
        masterLastActiveAt: Number(rawV42.master_last_active_at),
        drawAt, windowClosesAt, held, released, heldWinner,
        heldRound, selectedIndex,
        eligibleCount: receiptEligibleCount, eligibleHash, entropyHash,
        drawnAt, heldRecoveryMode, revealedSigners,
        canSign, canDraw, canRelease, canCloseStalled,
      };
    }

    return {
      ready: true as const,
      id: rid,
      // Optional in the DTO only for old local-preview snapshots. Live reads
      // always expose the exact configured deployment for social-panel binding.
      ...({ contractId: id } as { contractId?: string }),
      viewer: me,
      viewerIdentity: verifiedPersonal ? "personal" as const : "unverified" as const,
      protocolVersion,
      v42,
      name: room.name,
      code: isMember ? room.code : null,
      host: room.host,
      hostLabel: arisanLabelOf(room.host, personalLabelViewer),
      cadence: room.cadence,
      cadenceSecs,
      memberTarget: room.memberTarget,
      memberCount: room.memberCount,
      sharePesos: stroopsToPesos(room.shareStroops),
      shareStroops: room.shareStroops.toString(),
      depositStroops: (room.shareStroops * BigInt(room.memberTarget)).toString(),
      sharePeso: fmtPeso(stroopsToPesos(room.shareStroops)),
      potPesos: stroopsToPesos(pot),
      potPeso: fmtPeso(stroopsToPesos(pot)),
      status: room.status,
      round: room.round,
      drawPhase,
      firstKocok: room.firstKocok,
      joinDeadline: room.joinDeadline,
      timeZone: prototypeSettings?.timeZone ?? null,
      scheduleEditable: prototypeSettings?.editable ?? false,
      commitAt,
      revealAt,
      nextActionAt,
      commitCount,
      revealCount,
      eligibleCount: seats.filter((seat) => !seat.won).length,
      seats,
      winners,
      isMember,
      isHost,
      canUseDemoFriends: canUseDemoFriends && protocolVersion === 1,
      readyToStart:
        isHost && room.status === "Open" && seatsFull && startWindowOpen,
      canCommit:
        drawPhase === "Commit" && !!mySeat && !mySeat.won && !mySeat.committed,
      canReveal:
        drawPhase === "Reveal" && !!mySeat?.committed && !mySeat.revealed,
      canFinalize: protocolVersion === 1 && isMember && drawPhase === "Finalizable",
    };
  } catch {
    return {
      ready: false as const,
      error: "Room state could not be read. Please retry.",
    };
  }
}

// Salapi Circles launch subscription. No on-chain transfer or donor badge.
// Consent and verified account email are checked again inside the server helper.
// Success means the request was persisted, never a simulated success fallback.
export async function joinCirclesWaitlist(input: {
  email?: string;
  expectedOwnerId?: string;
  circleId: string;
  locale: string;
  pesoPledge: number;
  anonymous: boolean;
  notifyOk: boolean;
  marketingOk: boolean;
}) {
  // The catalog closed on 2 December 2026 (app/circles/closed.ts): only the preview still shows these screens.
  if (!isLocalPreview) return { ok: false as const, error: "Launch notifications are unavailable. Nothing was saved." };
  const { saveCirclesLaunchSubscription } = await import("@/lib/server/circlesSignup");
  return saveCirclesLaunchSubscription(input);
}
