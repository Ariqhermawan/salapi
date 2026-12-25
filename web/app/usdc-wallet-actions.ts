"use server";

import { Networks, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { CONFIRMATION_INTENT_TTL_SECONDS } from "@/lib/confirmation-intent";
import { isLocalPreview } from "@/lib/local-preview";
import { isPasskeyRefusal, PASSKEY_SIGNATURE_NEEDED, PASSKEY_WALLET_ONLY } from "@/lib/passkey-wallet";
import { STELLAR_TESTNET_USDC, USDC_WITHDRAWAL_FEE_WALLET, usdcToUnitsExact, usdcUnitsToAmount } from "@/lib/usdc";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { readAccountDetails } from "@/lib/server/accountDetails";
import { assertStellarTestnet, hasNetworkFeeBalance, readTestnetAccount, readTestnetFeeParameters, testnetUsdcBalance } from "@/lib/server/usdcWallet";
import { cachedRead, READ_TTL } from "@/lib/server/shortReadCache";
import { getAuthenticatedSigner, getConfirmSigning } from "@/lib/server/userWallet";
import { claimUsdcGrantFor, usdcGrantStatusFor, type UsdcGrantPublicStatus } from "@/lib/server/usdcGrants";
import { networkFeeSponsored, prepareUsdcPaymentAs, setupUsdcTrustlineAs, submitPreparedUsdcPaymentAs, submittedTransactionStatus, txLink } from "@/lib/server/stellar";
import { recordWalletWithdrawalLabel } from "@/lib/server/walletActivityWithdrawal";
import { preparedMaxTime } from "@/lib/transaction-receipt";
import {
  cancelConfirmationIntent,
  consumeConfirmationIntent,
  createConfirmationIntent,
  getConfirmationWallet,
  readConsumedConfirmationIntent,
  settleConfirmationIntent,
  TOO_MANY_REVIEWS,
  unsettledConfirmationIntents,
  type UsedConfirmationIntent,
} from "@/lib/server/confirmationIntent";

const MAX_USDC_UNITS = 9_223_372_036_854_775_807n;
const MIN_WITHDRAWAL_UNITS = 10_000_000n;
const WITHDRAWAL_FEE_UNITS = 2_500_000n;

type MemoType = "none" | "text" | "id";
type UsdcWithdrawalPayload = {
  network: "Testnet";
  assetCode: "USDC";
  assetIssuer: string;
  sender: string;
  recipient: string;
  amountUnits: string;
  feeDestination: string;
  feeUnits: string;
  memoType: MemoType;
  memo: string;
};

function parseUsdcWithdrawalPayload(value: unknown): UsdcWithdrawalPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (payload.network !== "Testnet" || payload.assetCode !== STELLAR_TESTNET_USDC.code
    || payload.assetIssuer !== STELLAR_TESTNET_USDC.issuer
    || typeof payload.sender !== "string" || !StrKey.isValidEd25519PublicKey(payload.sender)
    || typeof payload.recipient !== "string" || !StrKey.isValidEd25519PublicKey(payload.recipient)
    || typeof payload.feeDestination !== "string" || !StrKey.isValidEd25519PublicKey(payload.feeDestination)
    || payload.sender === payload.recipient || payload.sender === payload.feeDestination || payload.recipient === payload.feeDestination
    || typeof payload.amountUnits !== "string"
    || !/^[1-9]\d{0,18}$/.test(payload.amountUnits) || BigInt(payload.amountUnits) > MAX_USDC_UNITS
    || payload.feeUnits !== WITHDRAWAL_FEE_UNITS.toString() || BigInt(payload.amountUnits) <= WITHDRAWAL_FEE_UNITS
    || typeof payload.memo !== "string"
    || payload.memoType !== "none" && payload.memoType !== "text" && payload.memoType !== "id"
    || payload.memoType === "none" && payload.memo !== ""
    || payload.memoType === "text" && Buffer.byteLength(payload.memo, "utf8") > 28
    || payload.memoType === "id" && (!/^(?:0|[1-9]\d{0,19})$/.test(payload.memo) || BigInt(payload.memo) > 18_446_744_073_709_551_615n))
    return null;
  return payload as UsdcWithdrawalPayload;
}

function withdrawalFeeWallet(): string | null {
  return StrKey.isValidEd25519PublicKey(USDC_WITHDRAWAL_FEE_WALLET) ? USDC_WITHDRAWAL_FEE_WALLET : null;
}

/** Read the signed-in wallet and only its exact Circle-issued Testnet USDC balance. */
export async function walletUsdcState() { return readWalletUsdcState(false, false); }

/**
 * `walletUsdcState`'s read. `display` (Receive only) reads the public Horizon answers through the server's few-second
 * copy (lib/server/shortReadCache.ts): the network check, the fee parameters and the fee wallet for longer, this wallet's
 * account for a few seconds and never when `fresh`. Withdraw and Top up keep the direct reads.
 */
async function readWalletUsdcState(display: boolean, fresh: boolean) {
  if (isLocalPreview) return { ok: false as const, code: "local-preview" as const, error: "USDC wallet reads are unavailable in local preview." };
  const wallet = await readAccountWallet();
  if (!wallet.ok) {
    const error = wallet.code === "guest" ? "Sign in to use your personal Testnet wallet."
      : wallet.code === "no_wallet" ? "Your personal Testnet wallet is not ready yet."
        : "Your Testnet wallet could not be loaded.";
    return { ok: false as const, code: wallet.code, error };
  }
  // The 100 Testnet USDC grant's status, read alongside the balance. "none" while USDC_GRANT_MODE is off (no read).
  const grantStatus = usdcGrantStatusFor(wallet.ownerId).catch((): UsdcGrantPublicStatus => "none");
  // The four public Horizon reads (network, this account, fee parameters, the fee wallet) do not depend on each other,
  // so they start together; each answer is still checked in the original order below. Every promise has a handler
  // attached at once, so a read that is not needed (or fails after an earlier one) is never an unhandled rejection.
  const feeWallet = withdrawalFeeWallet();
  const kept = <T,>(key: string, ttl: number, read: () => Promise<T>, skip = false) =>
    display ? cachedRead(key, ttl, read, { fresh: skip }) : read();
  const network = kept("horizon:network", READ_TTL.network, assertStellarTestnet);
  const accountRead = kept(`account:${wallet.address}`, READ_TTL.account, () => readTestnetAccount(wallet.address), fresh);
  const feeParametersRead = kept("horizon:fees", READ_TTL.ledger, readTestnetFeeParameters);
  const feeAccountRead = feeWallet && feeWallet !== wallet.address
    ? kept(`fee-wallet:${feeWallet}`, READ_TTL.ledger, () => readTestnetAccount(feeWallet)).catch(() => null) : Promise.resolve(null);
  for (const read of [network, accountRead, feeParametersRead]) read.catch(() => {});
  try {
    await network;
    const account = await accountRead;
    if (!account) return { ok: false as const, code: "wallet-not-ready" as const, error: "Your Testnet wallet is not active yet." };
    const usdc = testnetUsdcBalance(account);
    const feeParameters = await feeParametersRead;
    let withdrawalAvailable = false;
    let withdrawalUnavailable = "USDC withdrawals are waiting for the fee wallet configuration.";
    if (usdc.trustline && usdc.authorized && feeWallet && feeWallet !== wallet.address) {
      const feeAccount = await feeAccountRead;
      const feeUsdc = feeAccount ? testnetUsdcBalance(feeAccount) : null;
      withdrawalAvailable = !!feeUsdc?.trustline && feeUsdc.authorized;
      withdrawalUnavailable = withdrawalAvailable ? "" : "The USDC withdrawal fee wallet is not ready to receive USDC.";
    }
    return {
      ok: true as const,
      address: wallet.address,
      trustlineEnabled: usdc.trustline && usdc.authorized,
      trustlineAuthorizationBlocked: usdc.trustline && !usdc.authorized,
      balanceUnits: usdc.balanceUnits,
      balance: usdcUnitsToAmount(usdc.balanceUnits),
      // While Salapi pays network fees and the trustline reserve (FEE-SPONSORSHIP.md) neither needs this wallet's XLM.
      networkFeeReady: networkFeeSponsored() || hasNetworkFeeBalance(account, feeParameters, 2),
      trustlineSetupReady: networkFeeSponsored() || hasNetworkFeeBalance(account, feeParameters, 1, 1),
      withdrawalAvailable,
      withdrawalUnavailable,
      withdrawalFeeUnits: WITHDRAWAL_FEE_UNITS.toString(),
      // Optional in the type: a screen built before the grant (or a local preview state) has no grant line.
      ...({ grant: { status: await grantStatus } } as { grant?: { status: UsdcGrantPublicStatus } }),
    };
  } catch {
    return { ok: false as const, code: "unavailable" as const, error: "The Testnet USDC balance is unavailable. Retry before sending or withdrawing." };
  }
}

/**
 * Receive's two reads in one request: the signed-in account's details (its saved wallet and @username, the same guarded
 * read as `accountDetails`) and that wallet's USDC state (`walletUsdcState`), read side by side on the server. Next.js
 * runs a page's server actions one after another, so two separate calls cost two full round trips. The USDC state is
 * returned only when the details name a wallet; the screen still checks that both name the same one.
 */
export async function receiveWalletState(ownerId: string, fresh?: boolean) {
  const usdcRead = readWalletUsdcState(true, fresh === true);
  usdcRead.catch(() => {});
  const details = await readAccountDetails(ownerId);
  if (!details.ok || !details.account.address) return { details, usdc: null };
  return { details, usdc: await usdcRead };
}

/**
 * Top up · USDC's "Check again" for the 100 Testnet USDC grant (DESIGN §1.6). It settles a grant already in flight
 * (in every mode, [C5]) and, only while USDC_GRANT_MODE=signup, starts one for an eligible new wallet. It answers the
 * grant's status only: never a hash, an envelope, a key or a treasury detail.
 */
export async function claimUsdcGrant(): Promise<{ ok: boolean; grant: { status: UsdcGrantPublicStatus } }> {
  if (isLocalPreview) return { ok: false, grant: { status: "none" } };
  const wallet = await readAccountWallet();
  if (!wallet.ok) return { ok: false, grant: { status: "none" } };
  try { return { ok: true, grant: { status: await claimUsdcGrantFor(wallet.ownerId) } }; }
  catch { return { ok: false, grant: { status: "none" } }; }
}

/** Add the exact Circle-issued Testnet USDC trustline when the user asks for it (Enable USDC stays beside the grant). */
export async function enableWalletUsdc() {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot change Testnet wallet settings." };
  try {
    const wallet = await getConfirmationWallet();
    const signer = await getAuthenticatedSigner(wallet.ownerId);
    if (signer.demo || signer.publicKey !== wallet.address)
      return { ok: false as const, error: "Your saved wallet changed. Reload before enabling USDC." };
    await assertStellarTestnet();
    const account = await readTestnetAccount(wallet.address);
    if (!account) return { ok: false as const, error: "Your wallet is not active on Testnet yet." };
    const current = testnetUsdcBalance(account);
    if (current.trustline) return current.authorized ? { ok: true as const, alreadyEnabled: true as const }
      : { ok: false as const, authorizationBlocked: true as const, error: "Circle has not authorized this wallet's USDC trustline. Use another wallet or contact support." };
    const feeParameters = await readTestnetFeeParameters();
    if (!networkFeeSponsored() && !hasNetworkFeeBalance(account, feeParameters, 1, 1))
      return { ok: false as const, error: "The wallet needs more Testnet balance to cover the Stellar reserve for this trustline and its network fee." };
    const result = await setupUsdcTrustlineAs(signer.secret, wallet.address);
    if (result.ok) {
      const confirmed = await readTestnetAccount(wallet.address).catch(() => null);
      if (confirmed) {
        const updated = testnetUsdcBalance(confirmed);
        if (updated.trustline && updated.authorized) return { ok: true as const, alreadyEnabled: false as const };
        if (updated.trustline && !updated.authorized) return { ok: false as const, authorizationBlocked: true as const,
          error: "Circle has not authorized this wallet's USDC trustline. Use another wallet or contact support." };
      }
      return { ok: false as const, pending: true as const, hash: result.hash,
        error: "The setup transaction was confirmed, but the trustline is still syncing. Refresh the wallet state." };
    }
    if (result.pending) return { ok: false as const, pending: true as const, hash: result.hash,
      error: "The setup status is still unknown. Refresh the wallet state before trying again." };
    return { ok: false as const, error: "USDC could not be enabled. Refresh the wallet state and try again." };
  } catch (error) {
    if (isPasskeyRefusal(error)) return { ok: false as const, error: PASSKEY_WALLET_ONLY };
    return { ok: false as const, error: "USDC setup could not be confirmed. Refresh the wallet state before trying again." };
  }
}

const STILL_UNKNOWN = "Your money may already be on its way. Salapi will not send it twice. Tap Check again in a few minutes.";
const NOTHING_SENT = "This withdrawal did not go through. Nothing was sent, so you can try again.";
const NOT_SENT = { ok: false as const, error: NOTHING_SENT };
/** How long after its review a withdrawal that landed is still told on a device that did not confirm it. */
const NEWS_MS = 3_600_000;

/** A confirmed withdrawal nobody knows the result of yet: its review, and the reviewed transaction's own hash. When Salapi
 *  paid the fee, Horizon and Stellar Expert find the payment by that hash too. */
function unknownWithdrawal(intent: { id: string; transactionXdr: string; payload: unknown }) {
  const hash = Buffer.from(TransactionBuilder.fromXDR(intent.transactionXdr, Networks.TESTNET).hash()).toString("hex");
  return { ok: false as const, pending: true as const, intentId: intent.id, hash, link: txLink(hash), ...whatLeft(parseUsdcWithdrawalPayload(intent.payload)), error: STILL_UNKNOWN };
}
/** Which withdrawal it is about, in the person's own terms. */
function whatLeft(payload: UsdcWithdrawalPayload | null): { recipient?: string; amountUsdc?: string } {
  return payload ? { recipient: payload.recipient, amountUsdc: usdcUnitsToAmount(payload.amountUnits) } : {};
}

/** The receipt of a withdrawal Stellar confirmed. `at` is when it was confirmed here, in ms. */
async function withdrawalReceipt(intent: { id: string; ownerId: string }, payload: UsdcWithdrawalPayload, hash: string, at: number) {
  return { ok: true as const, intentId: intent.id, hash, link: txLink(hash), at, recipient: payload.recipient, memo: payload.memo,
    amountUsdc: usdcUnitsToAmount(payload.amountUnits), feeUsdc: usdcUnitsToAmount(payload.feeUnits), feeDestination: payload.feeDestination,
    receiveUsdc: usdcUnitsToAmount(BigInt(payload.amountUnits) - BigInt(payload.feeUnits)),
    activityLabelSaved: await recordWalletWithdrawalLabel({ ownerId: intent.ownerId, walletAddress: payload.sender, hash }) };
}

/**
 * What became of a confirmed withdrawal, read from Stellar by its own hash; nothing is ever signed or sent from here. Only
 * three things say that no money left: it ended before it was sent, Stellar refused it, or its last valid second is over
 * and Horizon, by then far enough past it, does not know it (submittedTransactionStatus). Everything else is still unknown.
 */
async function withdrawalResult(intent: UsedConfirmationIntent) {
  if (intent.landed === false) return NOT_SENT;
  const unknown = unknownWithdrawal(intent), result = await submittedTransactionStatus(unknown.hash, preparedMaxTime(intent.transactionXdr));
  if (!result.ok && result.pending) return unknown;
  if (intent.landed === null) await settleConfirmationIntent(intent.id, result.ok);
  // The review is dated by its expiry: it was confirmed within these two minutes.
  return result.ok ? withdrawalReceipt(intent, intent.payload as UsdcWithdrawalPayload, result.hash, Date.parse(intent.expiresAt) - CONFIRMATION_INTENT_TTL_SECONDS * 1000) : NOT_SENT;
}

/** What became of this person's withdrawals, besides `own`, whose result nobody had noted yet. Throws when they cannot be
 *  read, so nobody takes it for "none". */
async function openWithdrawals(own?: string) {
  const earlier = (await unsettledConfirmationIntents("wallet_usdc_withdrawal")).filter(intent => intent.id !== own);
  return Promise.all(earlier.map(withdrawalResult));
}
const stillUnknown = (results: Awaited<ReturnType<typeof openWithdrawals>>) => {
  for (const result of results) if (!result.ok && "pending" in result) return result;
  return null;
};
/** The one whose result is still unknown. While there is one, on any tab or device, no other is prepared or sent. */
const unresolvedWithdrawal = async (own?: string) => stillUnknown(await openWithdrawals(own));

/**
 * Withdraw asks this when it opens and on "Check again". With the review it confirmed and got no answer for: what became
 * of it. A review no Confirm reached is ended here, so one still on its way can send nothing afterwards. Without one, or
 * with another account's: this person's unresolved withdrawal from another tab or device; else the receipt of one that
 * this very call found to have landed, once, because the device that confirmed it never heard; or null.
 */
export async function checkWalletUsdcWithdrawal(intentId?: string) {
  if (isLocalPreview) return null;
  try {
    if (intentId !== undefined) {
      if (await cancelConfirmationIntent(intentId, "wallet_usdc_withdrawal")) return NOT_SENT;
      const intent = await readConsumedConfirmationIntent(intentId, "wallet_usdc_withdrawal");
      if (intent) return await withdrawalResult(intent);
    }
    const results = await openWithdrawals();
    return stillUnknown(results) ?? results.find(result => result.ok && Date.now() - result.at < NEWS_MS) ?? null;
  } catch {
    return intentId === undefined ? null : { ok: false as const, pending: true as const, intentId, hash: null, link: null, error: STILL_UNKNOWN };
  }
}

/** Prepare an exact USDC payment. No token moves until its owner confirms the saved intent. */
export async function prepareWalletUsdcWithdrawal(input: {
  recipient: unknown;
  amountUsdc: unknown;
  memoType: unknown;
  memo: unknown;
}) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot prepare Testnet withdrawals." };
  if (!input || typeof input !== "object") return { ok: false as const, error: "Enter valid withdrawal details." };
  const recipient = typeof input.recipient === "string" ? input.recipient.trim() : "";
  const memo = typeof input.memo === "string" ? input.memo.trim() : "";
  const memoType: MemoType = memo ? input.memoType as MemoType : "none";
  const amountUnits = usdcToUnitsExact(input.amountUsdc);
  if (!StrKey.isValidEd25519PublicKey(recipient))
    return { ok: false as const, error: "Enter a valid Stellar public address." };
  if (amountUnits === null || amountUnits <= 0n || amountUnits > MAX_USDC_UNITS)
    return { ok: false as const, error: "Enter a USDC amount with up to 7 decimal places." };
  if (memoType !== "none" && memoType !== "text" && memoType !== "id")
    return { ok: false as const, error: "Choose a valid Stellar memo type." };
  if (memoType === "text" && Buffer.byteLength(memo, "utf8") > 28)
    return { ok: false as const, error: "The memo must be 28 bytes or fewer." };
  if (memoType === "id" && (!/^(?:0|[1-9]\d{0,19})$/.test(memo) || BigInt(memo) > 18_446_744_073_709_551_615n))
    return { ok: false as const, error: "Enter a valid numeric Stellar memo ID." };

  try {
    const wallet = await getConfirmationWallet();
    if (wallet.address === recipient) return { ok: false as const, error: "Choose a wallet other than your own." };
    const feeDestination = withdrawalFeeWallet();
    if (!feeDestination) return { ok: false as const, error: "USDC withdrawals are unavailable because the fee wallet address is invalid." };
    if (recipient === feeDestination) return { ok: false as const, error: "Choose a wallet other than the withdrawal fee wallet." };
    const unresolved = await unresolvedWithdrawal();
    if (unresolved) return unresolved;
    await assertStellarTestnet();
    const [senderAccount, recipientAccount, feeAccount] = await Promise.all([
      readTestnetAccount(wallet.address), readTestnetAccount(recipient), readTestnetAccount(feeDestination),
    ]);
    if (!senderAccount) return { ok: false as const, error: "Your wallet is not active on Testnet yet." };
    if (!recipientAccount) return { ok: false as const, error: "That Stellar wallet is not active on Testnet yet." };
    if (recipientAccount.memoRequired && memoType === "none")
      return { ok: false as const, error: "This wallet needs a memo. Copy the memo from the receiving app and add it." };
    const feeUsdc = feeAccount ? testnetUsdcBalance(feeAccount) : null;
    if (!feeUsdc?.trustline || !feeUsdc.authorized)
      return { ok: false as const, error: "The configured withdrawal fee wallet is not ready to receive Circle-issued USDC." };
    const senderUsdc = testnetUsdcBalance(senderAccount);
    if (!senderUsdc.trustline) return { ok: false as const, error: "Enable Circle-issued USDC for your wallet before withdrawing." };
    if (!senderUsdc.authorized) return { ok: false as const, error: "Circle has not authorized your USDC trustline. Use another wallet or contact support." };
    const feeParameters = await readTestnetFeeParameters();
    if (!networkFeeSponsored() && !hasNetworkFeeBalance(senderAccount, feeParameters, 2))
      return { ok: false as const, error: "Network fees are running low. Contact Salapi support." };
    if (amountUnits > BigInt(senderUsdc.balanceUnits)) return { ok: false as const, error: "The amount exceeds your available USDC balance." };
    if (amountUnits < MIN_WITHDRAWAL_UNITS) return { ok: false as const, error: "Withdraw at least 1 USDC." };
    const recipientUsdc = testnetUsdcBalance(recipientAccount);
    if (!recipientUsdc.trustline)
      return { ok: false as const, error: "That wallet is not enabled to receive Circle-issued USDC on Testnet." };
    if (!recipientUsdc.authorized)
      return { ok: false as const, error: "That wallet's Circle USDC trustline is not authorized on Testnet." };

    const payload: UsdcWithdrawalPayload = {
      network: "Testnet", assetCode: STELLAR_TESTNET_USDC.code, assetIssuer: STELLAR_TESTNET_USDC.issuer,
      sender: wallet.address, recipient, amountUnits: amountUnits.toString(), feeDestination,
      feeUnits: WITHDRAWAL_FEE_UNITS.toString(), memoType, memo,
    };
    const prepared = await prepareUsdcPaymentAs(wallet.address, recipient, amountUnits.toString(), feeDestination, WITHDRAWAL_FEE_UNITS.toString(), memoType, memo);
    const intent = await createConfirmationIntent({
      action: "wallet_usdc_withdrawal", payload, transactionXdr: prepared.transactionXdr,
      feeStroops: prepared.feeStroops, expectedWallet: wallet,
    });
    return {
      ok: true as const,
      intentId: intent.id,
      sender: wallet.address,
      recipient,
      amountUnits: amountUnits.toString(),
      amountUsdc: usdcUnitsToAmount(amountUnits),
      feeUsdc: usdcUnitsToAmount(WITHDRAWAL_FEE_UNITS),
      feeDestination,
      receiveUsdc: usdcUnitsToAmount(amountUnits - WITHDRAWAL_FEE_UNITS),
      expiresAt: intent.expiresAt,
    };
  } catch (error) {
    if (error instanceof Error && error.message === TOO_MANY_REVIEWS) return { ok: false as const, error: error.message };
    return { ok: false as const, error: "Testnet could not prepare this USDC withdrawal. Nothing was sent; check both wallets and try again." };
  }
}

/**
 * A Confirm that arrives again for a review already used: its first answer was lost and the request came again, or another
 * tab confirmed it. It is answered with that one payment, still to be checked, as Send does (earlierSendSubmission in
 * app/actions.ts), never with an error that offers a second withdrawal. Null when this review was never used.
 */
async function earlierWithdrawal(intentId: string) {
  try {
    const intent = await readConsumedConfirmationIntent(intentId, "wallet_usdc_withdrawal");
    if (!intent) return null;
    return intent.landed === false ? NOT_SENT : unknownWithdrawal(intent);
  } catch {
    return { ok: false as const, pending: true as const, intentId, hash: null, link: null, error: STILL_UNKNOWN };
  }
}

/** Consume a one-use reviewed intent and submit only its exact USDC payment. */
export async function confirmWalletUsdcWithdrawal(intentId: string) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview cannot submit Testnet withdrawals." };
  /** The review this Confirm used up, and whether its payment may have left. */
  let used: Awaited<ReturnType<typeof consumeConfirmationIntent>> | null = null, sent = false;
  try {
    let intent: Awaited<ReturnType<typeof consumeConfirmationIntent>>;
    try { intent = await consumeConfirmationIntent(intentId, "wallet_usdc_withdrawal"); }
    catch (error) {
      // Nobody is signed in any more: this Confirm used no review and sent nothing.
      const earlier = ["guest", "no_wallet"].includes(String((error as { code?: unknown } | null)?.code)) ? null : await earlierWithdrawal(intentId);
      if (earlier) return earlier;
      throw error;
    }
    used = intent;
    // Another one was confirmed and nobody knows yet whether it left. This one is marked used first, so of two confirmed at
    // the same moment each sees the other and neither is sent.
    const unresolved = await unresolvedWithdrawal(intent.id);
    if (unresolved) return unresolved;
    const payload = parseUsdcWithdrawalPayload(intent.payload);
    if (!payload || payload.sender !== intent.walletAddress)
      return { ok: false as const, error: "The saved withdrawal details are invalid. Review it again." };
    // The key Salapi holds, or for a passkey wallet the signature its owner made on wallet.salapi.app for this review.
    const { publicKey, signing } = await getConfirmSigning(intent);
    if (publicKey !== payload.sender)
      return { ok: false as const, error: "Your signed-in wallet changed. Review the withdrawal again." };
    sent = true;
    const result = await submitPreparedUsdcPaymentAs(signing, intent.transactionXdr, {
      source: payload.sender, destination: payload.recipient, amountUnits: payload.amountUnits,
      feeDestination: payload.feeDestination, feeUnits: payload.feeUnits,
      memoType: payload.memoType, memo: payload.memo, feeStroops: intent.feeStroops,
    });
    if (result.ok) {
      await settleConfirmationIntent(intent.id, true);
      return await withdrawalReceipt(intent, payload, result.hash, Date.now());
    }
    if (result.pending) {
      const activityLabelSaved = await recordWalletWithdrawalLabel({ ownerId: intent.ownerId, walletAddress: payload.sender, hash: result.hash });
      return { ok: false as const, pending: true as const, intentId: intent.id, hash: result.hash, link: txLink(result.hash), activityLabelSaved, ...whatLeft(payload), error: STILL_UNKNOWN };
    }
    // Refused before it was sent, or Stellar said no: it can never leave any more.
    await settleConfirmationIntent(intent.id, false);
    return { ok: false as const, ...(result.hash ? { hash: result.hash, link: txLink(result.hash) } : {}),
      error: "The Testnet network did not confirm this withdrawal. Check its status before trying again." };
  } catch (error) {
    if (used && sent) return unknownWithdrawal(used);
    if (isPasskeyRefusal(error)) return { ok: false as const, error: PASSKEY_SIGNATURE_NEEDED };
    return { ok: false as const, error: "The USDC withdrawal could not be confirmed. Check wallet activity before trying again." };
  } finally {
    if (used && !sent) await settleConfirmationIntent(used.id, false);
  }
}

/** Cancel an unsubmitted reviewed USDC withdrawal. */
export async function cancelWalletUsdcWithdrawal(intentId: string) {
  if (isLocalPreview) return { ok: false as const };
  try { return { ok: await cancelConfirmationIntent(intentId, "wallet_usdc_withdrawal") }; }
  catch { return { ok: false as const }; }
}
