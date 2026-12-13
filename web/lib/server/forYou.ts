import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { causeRouteId } from "@/lib/cause-deployment";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { causeV2DeploymentByContract } from "@/lib/server/causeDeployments";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

export type ForYouRead = { ok: true; donated: { id: string; at: number }[]; followedWallets: string[] } | { ok: false };

const timeout = () => AbortSignal.timeout(4_000);
// ponytail: the latest 200 gifts and 500 follows are plenty for a catalog of tens; page them if a donor ever passes that.
const MAX_GIFTS = 200;
const MAX_FOLLOWS = 500;

/**
 * "For you" on Causes (owner decision 14 Dec 2026): the signed-in account's own confirmed Cause v2/v3 gifts (route id,
 * time) and the organizer wallets it follows. Read only for that account, by the server-verified session, and only
 * returned to it; nothing is stored or shown to anyone else. A guest, an anonymous session or a failed read: not ok, and
 * Causes keeps the general order.
 */
export async function readForYouSignals(): Promise<ForYouRead> {
  try {
    const account = await readAccountWallet();
    const ownerId = account.ok ? account.ownerId : account.code === "no_wallet" ? account.ownerId : null;
    if (typeof ownerId !== "string") return { ok: false };
    const admin = createSupabaseAdmin();
    const [gifts, follows] = await Promise.all([
      admin.from("cause_campaign_v2_operations").select("contract_id,campaign_id,confirmed_at")
        .eq("owner_id", ownerId).eq("action", "donate").eq("status", "confirmed")
        .order("confirmed_at", { ascending: false }).limit(MAX_GIFTS).abortSignal(timeout()),
      admin.from("organizer_follows").select("organizer_wallet").eq("follower_id", ownerId).limit(MAX_FOLLOWS).abortSignal(timeout()),
    ]);
    if (gifts.error || follows.error || !Array.isArray(gifts.data) || !Array.isArray(follows.data)) return { ok: false };
    const donated = gifts.data.flatMap(row => {
      const deployment = causeV2DeploymentByContract(row.contract_id);
      const at = Date.parse(String(row.confirmed_at)) / 1_000;
      const id = String(row.campaign_id);
      return deployment && (deployment.key === "v2" || deployment.key === "v3") && /^\d{1,20}$/.test(id) && Number.isFinite(at)
        ? [{ id: causeRouteId(deployment.key, id), at: Math.floor(at) }] : [];
    });
    const followedWallets = follows.data.map(row => row.organizer_wallet)
      .filter((wallet): wallet is string => typeof wallet === "string" && StrKey.isValidEd25519PublicKey(wallet));
    return { ok: true, donated, followedWallets };
  } catch {
    return { ok: false };
  }
}
