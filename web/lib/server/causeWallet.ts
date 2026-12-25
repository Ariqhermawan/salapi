import "server-only";

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { parseExchangeMemo } from "@/lib/cause-v5-money";
import { CauseV5Refusal, forwardMark, type CauseV5WithdrawalRow } from "@/lib/cause-v5-withdrawal";
import { isLocalPreview } from "@/lib/local-preview";
import { type CauseForwardPayment, parsedCauseForwardPayment, prepareCauseForwardPayment } from "@/lib/server/causeForwardPayment";
import { readCauseV5 } from "@/lib/server/causeCampaignV5";
import { causeHeld } from "@/lib/server/causeControls";
import { usdcLineState } from "@/lib/server/causeUsdcLines";
import { destinationRefusal } from "@/lib/server/causeV5Destination";
import { networkFeeRefused } from "@/lib/server/causeV5Request";
import { nextNumber, partNeverLeft, readPart, savePartPayment } from "@/lib/server/causeV5Returns";
import { forwardNeverLeft, readReturning, readWithdrawal, saveForward } from "@/lib/server/causeV5Withdrawals";
import { setupUsdcTrustlineAs, signedPaymentHash, submitSignedPayment } from "@/lib/server/stellar";
import { ensureWalletAccount } from "@/lib/server/userWallet";
import { decryptSecret, encryptSecret } from "@/lib/server/walletCrypto";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";

/*
 * Cause v5 cause wallets (owner decisions 20 Dec 2026): one server-held Testnet account per cause. A withdrawal goes
 * contract -> cause wallet -> one classic USDC payment with a memo to the organizer's exchange
 * (lib/server/causeForwardPayment.ts), because exchanges credit classic payments with memos, not contract transfers.
 *
 * The key is custodial and may briefly hold donation money, so this is the ONLY module that decrypts a cause wallet
 * secret, nothing it exports returns or logs that secret, and no error message carries key material.
 */
// Only signAndSend signs, for sendCauseForward and sendCauseReturn: each takes the id of a saved row, never an amount or an
// address, and signs only the one payment that row describes (parsedCauseForwardPayment).

const TABLE = "cause_wallets";
const DRAFTS = "cause_campaign_v2_drafts";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_I64 = 9_223_372_036_854_775_807n;
const UNAVAILABLE = "The cause wallet is unavailable right now. Nothing was sent.";

/** AES-GCM associated data: the cipher only decrypts for the public key it was made for. */
const associatedData = (publicKey: string) => `cause-wallet:v5:${publicKey}`;

function db() {
  if (isLocalPreview || !supabaseAdminConfigured()) throw new Error(UNAVAILABLE);
  return createSupabaseAdmin();
}

/** The draft's cause wallet address: made on the first call, the same one on every later or concurrent call. */
export async function causeWalletForDraft({ draftId, ownerId }: { draftId: string; ownerId: string }): Promise<{ publicKey: string }> {
  if (!UUID.test(draftId) || !UUID.test(ownerId)) throw new Error("The cause draft is invalid.");
  const admin = db();
  const draft = await admin.from(DRAFTS).select("owner_id").eq("draft_id", draftId).maybeSingle();
  if (draft.error) throw new Error(UNAVAILABLE);
  if (draft.data?.owner_id !== ownerId) throw new Error("The cause draft was not found.");
  // As for user wallets (lib/server/userWallet.ts): insert ... on conflict (draft_id) do nothing, then read the one row
  // that won, so a retry or a concurrent call gets that same key and never a second one.
  const candidate = Keypair.random();
  const saved = await admin.from(TABLE).upsert({
    draft_id: draftId,
    owner_id: ownerId,
    public_key: candidate.publicKey(),
    secret_cipher: encryptSecret(candidate.secret(), associatedData(candidate.publicKey())),
  }, { onConflict: "draft_id", ignoreDuplicates: true });
  if (saved.error) throw new Error(UNAVAILABLE);
  const row = await admin.from(TABLE).select("owner_id, public_key").eq("draft_id", draftId).maybeSingle();
  if (row.error || row.data?.owner_id !== ownerId || !StrKey.isValidEd25519PublicKey(row.data?.public_key ?? ""))
    throw new Error(UNAVAILABLE);
  return { publicKey: row.data.public_key };
}

/** The stored secret, checked against its own public key. Any failure is the same keyless error. */
function secretOf(row: { public_key: string; secret_cipher: string }): string {
  try {
    const secret = decryptSecret(row.secret_cipher, associatedData(row.public_key));
    if (Keypair.fromSecret(secret).publicKey() === row.public_key) return secret;
  } catch { /* keyless error below */ }
  throw new Error(UNAVAILABLE);
}

/**
 * Records the contract and campaign the wallet serves, makes sure its account exists on Testnet (the fee sponsor's
 * sponsored account with NETWORK_FEE_SPONSOR_MODE=on, else Friendbot: the user-wallet rule) and holds a Circle USDC
 * trustline, then marks it ready. Only for a published draft whose own contract and campaign (written by the confirmed
 * launch, markCauseV1Published) are the ones given, owned by the wallet's owner. Idempotent: safe to call again at any
 * time; a failed step leaves it pending to retry. A wallet already recorded for another cause is refused, never moved.
 */
export async function ensureCauseWalletReady(
  { draftId, contractId, campaignId }: { draftId: string; contractId: string; campaignId: bigint },
): Promise<{ publicKey: string }> {
  if (!UUID.test(draftId) || !StrKey.isValidContract(contractId)
    || typeof campaignId !== "bigint" || campaignId < 1n || campaignId > MAX_I64) throw new Error("The cause details are invalid.");
  const admin = db();
  const campaign = campaignId.toString();
  const [draft, read] = await Promise.all([
    admin.from(DRAFTS).select("owner_id, status, contract_id, campaign_id").eq("draft_id", draftId).maybeSingle(),
    // bigint read as text: PostgREST would send it as a JSON number.
    admin.from(TABLE).select("owner_id, public_key, secret_cipher, contract_id, campaign_id::text, state")
      .eq("draft_id", draftId).maybeSingle(),
  ]);
  if (draft.error || read.error) throw new Error(UNAVAILABLE);
  const row = read.data;
  if (!row || typeof row.public_key !== "string" || typeof row.secret_cipher !== "string")
    throw new Error("This cause has no cause wallet yet.");
  if (draft.data?.status !== "published" || draft.data.owner_id !== row.owner_id
    || draft.data.contract_id !== contractId || draft.data.campaign_id !== campaign)
    throw new Error("This cause is not published as this campaign yet.");
  if ((row.contract_id ?? contractId) !== contractId || (row.campaign_id ?? campaign) !== campaign)
    throw new Error("This cause wallet belongs to another cause.");
  if (row.state === "ready") return { publicKey: row.public_key };
  if (row.contract_id === null) {
    const recorded = await admin.from(TABLE).update({ contract_id: contractId, campaign_id: campaign })
      .eq("draft_id", draftId).is("contract_id", null);
    if (recorded.error) throw new Error(UNAVAILABLE);
  }

  const secret = secretOf(row);
  await ensureWalletAccount({ publicKey: row.public_key, secret, demo: false });
  const line = await usdcLineState(row.public_key);
  if (line === "no_trustline") {
    const trustline = await setupUsdcTrustlineAs(secret, row.public_key);
    if (!trustline.ok) throw new Error(trustline.error);
  } else if (line !== "ok") throw new Error("The cause wallet cannot hold USDC yet. Try again.");

  // Filtered on the recorded contract and campaign; the write-once trigger also refuses any other cause in the database.
  // ponytail: two concurrent calls may both mark it; the second only moves ready_at by moments.
  const ready = await admin.from(TABLE).update({ state: "ready", ready_at: new Date().toISOString() })
    .eq("draft_id", draftId).eq("contract_id", contractId).eq("campaign_id", campaign).select("draft_id");
  if (ready.error || ready.data?.length !== 1) throw new Error(UNAVAILABLE);
  return { publicKey: row.public_key };
}

/** The same for a cause already on Stellar: found by the wallet address its campaign names. */
export async function ensureCauseWalletReadyFor(
  { causeWallet, contractId, campaignId }: { causeWallet: string; contractId: string; campaignId: bigint },
): Promise<void> {
  const { data, error } = await db().from(TABLE).select("draft_id").eq("public_key", causeWallet).maybeSingle();
  if (error || typeof data?.draft_id !== "string") throw new Error(UNAVAILABLE);
  await ensureCauseWalletReady({ draftId: data.draft_id, contractId, campaignId });
}

/** How long one payment stays valid. After it, an envelope nobody has seen provably never lands. */
const FORWARD_SECONDS = 120;

type ReadyWallet = { public_key: string; secret_cipher: string };

/** The wallet that holds a withdrawal's money. */
async function walletOf(row: Pick<CauseV5WithdrawalRow, "ownerId" | "contractId" | "campaignId">): Promise<ReadyWallet> {
  const { data: wallet, error } = await db().from(TABLE).select("public_key, secret_cipher").eq("owner_id", row.ownerId)
    .eq("contract_id", row.contractId).eq("campaign_id", row.campaignId.toString()).eq("state", "ready").maybeSingle();
  if (error || !wallet) throw new Error(UNAVAILABLE);
  return wallet as ReadyWallet;
}

/** Signs one payment out of a cause wallet and submits it, only if `save` records its hashes first and answers how to put the
 *  row back should it never leave. True when Stellar confirmed it. */
async function signAndSend(wallet: ReadyWallet, to: Omit<CauseForwardPayment, "source">, expectedSequence: bigint | null,
  save: (payment: { hash: string; innerHash: string; sequence: string; maxTime: string }) => Promise<(() => Promise<unknown>) | null>): Promise<boolean> {
  const payment = { source: wallet.public_key, ...to };
  const prepared = await prepareCauseForwardPayment({ ...payment, maxTimeSeconds: FORWARD_SECONDS, expectedSequence });
  const transaction = parsedCauseForwardPayment(prepared.xdr, { ...payment, hash: prepared.hash });
  transaction.sign(Keypair.fromSecret(secretOf(wallet)));
  const putBack = await save({ hash: signedPaymentHash(transaction), innerHash: prepared.hash, sequence: prepared.sequence, maxTime: prepared.maxTime });
  if (!putBack) return false;
  const sent = await submitSignedPayment(transaction);
  if (sent.ok || sent.hash) return sent.ok;
  // Without a hash it never left (the sponsor refused the fee, say). The next one uses the same number, so even then only one could land.
  await putBack();
  if (networkFeeRefused(sent.error)) throw new CauseV5Refusal("network_fee");
  return false;
}

/**
 * Sends the exchange payment of a withdrawal whose money is in its cause wallet (`held`), once. The amount, address and
 * memo come from the saved row, which has to stand as it was `reviewed` (forwardMark), and the payment's hashes are saved
 * before it is submitted: a request that loses that save sends nothing. The address is read again first: it may have
 * started to ask for a memo, or lost its USDC line, since the review. So is the cause, last of all: Salapi may have stopped
 * or held it while the payment was signed. True when Stellar confirmed the payment. One that never left is `held` again at once, and
 * refused as "network_fee" when Salapi could not pay its fee. Any other outcome is unknown here: the caller settles the row
 * (lib/server/causeV5Withdrawals.ts).
 */
export async function sendCauseForward({ withdrawalId, ownerId, reviewed }: { withdrawalId: string; ownerId: string; reviewed: string }): Promise<boolean> {
  const row = await readWithdrawal(withdrawalId, ownerId);
  if (row?.status !== "held" || forwardMark(row) !== reviewed) return false;
  const wallet = await walletOf(row);
  const memo = parseExchangeMemo(row.memo);
  if (memo.type === "invalid") throw new Error(UNAVAILABLE);
  const refusal = await destinationRefusal({ exchange: row.exchange, address: row.destination, memo: row.memo }, [row.walletAddress, wallet.public_key], row.arrive);
  if (refusal) throw new CauseV5Refusal(refusal);
  return signAndSend(wallet, { destination: row.destination, amountStroops: row.arrive, memo }, row.forwardSequence, async payment => {
    const saved = await saveForward(row, payment);
    // Saved and not sent, it expires within minutes, and then the money is known to be in the cause wallet still.
    const goes = async () => { const [cause, held] = await Promise.all([readCauseV5(row.campaignId), causeHeld(row.contractId, row.campaignId)]); return cause?.campaign.frozenAt === null && !held; };
    return saved && await goes().catch(() => false) ? () => forwardNeverLeft(saved) : null;
  });
}

/**
 * Pays one donor their part of a withdrawal Salapi stopped, once, from the cause wallet that holds it. Who is paid and how
 * much come from the saved row, and only for a withdrawal that goes back to its donors (`returning`), which can never go to
 * an exchange again. The caller asked whether that wallet can take USDC. The answer means what sendCauseForward's does:
 * settlePart (lib/server/causeV5Returns.ts) records what became of it.
 */
export async function sendCauseReturn({ returnId }: { returnId: string }): Promise<boolean> {
  const part = await readPart(returnId);
  const withdrawal = part?.status === "waiting" ? await readReturning(part.withdrawalId) : null;
  if (!part?.wallet || !withdrawal) return false;
  return signAndSend(await walletOf(withdrawal), { destination: part.wallet, amountStroops: part.units, memo: { type: "none" } }, await nextNumber(withdrawal),
    async payment => { const saved = await savePartPayment(part, payment); return saved && (() => partNeverLeft(saved)); });
}
