"use server";

import { after } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { ACCOUNT_AVATAR_BUCKET } from "@/lib/account-photo";
import { STELLAR_TESTNET_USDC } from "@/lib/usdc";
import { identityEraseAlert } from "@/lib/ops-messages";
import { noteActionFailure } from "@/lib/server/actionErrors";
import { eraseDiditRecords, readDiditRecords, type DiditKycRow } from "@/lib/server/diditKyc";
import { alertTeam } from "@/lib/server/telegram";
import { currentUserId, loadCustodialSigner } from "@/lib/server/userWallet";
import { accountData, decimalUnits, treasuryConfig } from "@/lib/server/usdcTreasury";
import { sweepUsdcToTreasuryAs } from "@/lib/server/stellar";
import { returnUnderWay } from "@/lib/server/causeV5Returns";
import { rampOrderUnderWay } from "@/lib/server/rampOrders";
import { rememberGrantIdentity } from "@/lib/server/usdcGrants";
import { deleteAccount, launchedCauseCount, type AccountDeletionResult } from "@/lib/server/accountDeletion";

// Folders that hold only this account's own uploads: its photos, its report evidence and its unpublished cause drafts.
const OWN_FOLDERS = (userId: string): Array<[bucket: string, prefix: string]> => [
  [ACCOUNT_AVATAR_BUCKET, userId],
  ["campaign-report-evidence", userId],
  ["cause-campaign-v1-media", `drafts/${userId}`],
  ["cause-campaign-v1-beneficiary-proof", `drafts/${userId}`],
];

type Admin = ReturnType<typeof createSupabaseAdmin>;

async function usdcUnits(publicKey: string): Promise<bigint> {
  const account = await accountData(publicKey);
  const line = account?.balances.find(balance => balance.asset_code === STELLAR_TESTNET_USDC.code
    && balance.asset_issuer === STELLAR_TESTNET_USDC.issuer);
  if (!line) return 0n;
  const units = typeof line.balance === "string" ? decimalUnits(line.balance) : null;
  if (units === null) throw new Error("USDC balance unreadable");
  return units;
}

// A grant envelope expires after two minutes: an older submitted row has landed (the balance shows it) or never will.
const GRANT_LANDS_MS = 15 * 60_000;

/** A grant that may still pay: just submitted, or being prepared under a live lease (20261204120100_usdc_grants.sql). */
async function grantInFlight(admin: Admin, userId: string): Promise<boolean> {
  const now = Date.now();
  const { count, error } = await admin.from("usdc_grants").select("user_id", { count: "exact", head: true }).eq("user_id", userId)
    .or(`and(status.eq.submitted,submitted_at.gt.${new Date(now - GRANT_LANDS_MS).toISOString()}),`
      + `and(status.eq.preparing,lease_until.gt.${new Date(now).toISOString()})`);
  if (error || count == null) throw new Error("Grant lookup failed");
  return count > 0;
}

// ponytail: three levels deep covers every folder above (owner/campaign/file); deeper trees would need a real walk.
async function removeFolder(admin: Admin, bucket: string, prefix: string, depth = 0): Promise<void> {
  const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
  if (!data?.length) return;
  const files = data.filter(entry => entry.id).map(entry => `${prefix}/${entry.name}`);
  if (files.length) await admin.storage.from(bucket).remove(files);
  if (depth < 2) for (const folder of data.filter(entry => !entry.id)) await removeFolder(admin, bucket, `${prefix}/${folder.name}`, depth + 1);
}

/** This account's unlaunched drafts and their verified files, which sit under the draft's id, not the owner's. The rows
 *  go first: when the deletion stops later, no draft is left that could still launch without its files. */
async function removeDraftFiles(admin: Admin, userId: string): Promise<void> {
  for (const table of ["cause_campaign_v1_drafts", "cause_campaign_v2_drafts"]) {
    const { data } = await admin.from(table).delete().eq("owner_id", userId).in("status", ["draft", "media_uploaded", "failed"]).select("draft_id");
    for (const { draft_id: draftId } of data ?? []) {
      await removeFolder(admin, "cause-campaign-v1-media", `public/${draftId}`);
      await removeFolder(admin, "cause-campaign-v1-beneficiary-proof", `normalized/${draftId}`);
    }
  }
}

/** After the answer: the account is gone either way, and Didit can take a while. What Didit did not confirm is named to the
 *  team by Didit's own ids, never by the person, so it can be erased in Didit's console. */
function eraseIdentityChecks(checks: DiditKycRow[]): void {
  const erase = async () => {
    const left = await eraseDiditRecords(checks);
    if (!left.length) return;
    console.error("[account deletion] Didit did not confirm erasing", left.map(check => check.sessionId ?? check.vendorData).join(", "));
    noteActionFailure("eraseIdentityChecks", "Didit did not confirm the erasure");
    alertTeam(async () => identityEraseAlert(left, new Date()));
  };
  try { after(erase); } catch { void erase(); }
}

/** Deletes the signed-in account. The session decides whose: there is no id to pass in. */
export async function deleteMyAccount(): Promise<AccountDeletionResult> {
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false, code: "unavailable" };
  const userId = await currentUserId();
  if (!userId) return { ok: false, code: "signed_out" };
  const treasury = treasuryConfig()?.publicKey;
  const admin = createSupabaseAdmin();
  let result: AccountDeletionResult;
  try {
    result = await deleteAccount(userId, {
      launchedCauseCount: id => launchedCauseCount(admin, id),
      wallet: async id => {
        const stored = await loadCustodialSigner(id);
        if (stored.ok) return { publicKey: stored.signer.publicKey, secret: stored.signer.secret };
        return stored.reason === "no_wallet" ? null : stored.reason;
      },
      usdcUnits,
      grantInFlight: id => grantInFlight(admin, id),
      returnInFlight: returnUnderWay,
      identityChecks: readDiditRecords,
      eraseIdentityChecks,
      orderInFlight: rampOrderUnderWay,
      sweepToTreasury: async (secret, units) => !!treasury && (await sweepUsdcToTreasuryAs(secret, treasury, units)).ok,
      removeFiles: async id => {
        await removeDraftFiles(admin, id).catch(() => undefined);
        for (const [bucket, prefix] of OWN_FOLDERS(id))
          await removeFolder(admin, bucket, prefix).catch(() => undefined);
      },
      deleteUser: async id => {
        await rememberGrantIdentity(admin, id);
        return !(await admin.auth.admin.deleteUser(id)).error;
      },
    });
  } catch {
    return { ok: false, code: "unavailable" };
  }
  // The session's access token stays valid until it expires: drop its cookies here, so no page reads a deleted user.
  if (result.ok) {
    try { await (await createSupabaseServer()).auth.signOut({ scope: "local" }); } catch { /* The page signs out too. */ }
  }
  return result;
}
