import "server-only";
import { rpc } from "@stellar/stellar-sdk";
import { RPC_URL } from "@/lib/server/stellar";
import { isLocalPreview } from "@/lib/local-preview";
import { disasterV4DeploymentRead } from "@/lib/server/disasterV4Pool";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { vaultDeploymentForAction } from "@/lib/server/vaultDeployments";
import { readDisasterV4Activity } from "@/lib/server/disasterV4Activity";
import { withVaultContributorIdentities } from "@/lib/server/vaultContributors";
import { withVaultCauseTitles } from "@/lib/server/vaultCauseTitles";

/**
 * A pinned Disaster Vault's recent public events, by vault key: the same for every viewer (no session, no per-user
 * choice), so both the Server Action and the public GET (app/api/public/disaster-vault/events) answer from it [C8].
 */
export async function readDisasterV4Events(vaultKey: unknown, since = 0) {
  if (isLocalPreview) return { ok: false as const, error: "Local preview does not read live disaster events." };
  try {
    const { id, vault } = await disasterV4DeploymentRead(vaultDeploymentForAction(vaultKey));
    // One scan per (vault, cause, SAC) triple from the registries: the cause whose fees fund this vault, in its token.
    const causeV2 = causeDeployment(vault.causeKey)?.contractId;
    if (!causeV2) throw new Error("Cause v2 is unavailable");
    // The whole RPC retention window (seven days on Testnet), not the last hour.
    const causeV4 = (vault.splitCauseKey && causeDeployment(vault.splitCauseKey)?.contractId) || undefined;
    const activity = await readDisasterV4Activity(new rpc.Server(RPC_URL, { timeout: 15000 }),
      { vaultId: id, causeV2Id: causeV2, causeV4Id: causeV4, sacId: vault.tokenSac, tipRouterId: vault.tipRouter }, since);
    // Direct contributors by @username and photo, as the source names them, and causes by title; best effort, side by side.
    const [named, titled] = await Promise.all([withVaultContributorIdentities(activity.events), withVaultCauseTitles(activity.events, vault.causeKey)]);
    const events = named.map((event, index) => ({ ...titled[index], ...event }));
    return { ok: true as const, ...activity, events, asset: vault.asset, causeKey: vault.causeKey };
  } catch { return { ok: false as const, error: "Recent event feed is unavailable. Contract/proposal state remains authoritative." }; }
}
