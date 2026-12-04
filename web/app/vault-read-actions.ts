"use server";

import { arisanList, paluwaganState } from "./actions";
import { disasterV4State } from "./disaster-v4-actions";
import { readVaultCampaignHistory, type VaultCampaignHistory } from "@/lib/server/vaultCampaignHistory";
import { isLocalPreview } from "@/lib/local-preview";
import { viewerVaultKey } from "@/lib/server/vaultViewer";

type VaultOverview = {
  rooms: Awaited<ReturnType<typeof arisanList>>;
  campaigns: VaultCampaignHistory;
  pool: Awaited<ReturnType<typeof disasterV4State>>;
  legacyCircle: Awaited<ReturnType<typeof paluwaganState>> | null;
};

function unavailableVaults(): VaultOverview {
  return {
    rooms: { ready: false, error: "We couldn't load your rooms." },
    campaigns: { ok: false, error: "We couldn't load your causes." },
    pool: { ok: false, error: "The community pool is temporarily unavailable." },
    legacyCircle: null,
  };
}

/** One request, overlapping read-only sources. Never cache personal results. */
export async function vaultOverview(): Promise<VaultOverview> {
  // Local examples are supplied by the UI, not by deployed ledger/auth reads.
  if (isLocalPreview) return unavailableVaults();
  const [rooms, campaigns, pool, legacyCircle] = await Promise.allSettled([
    arisanList(),
    readVaultCampaignHistory(),
    // The viewer's current vault, as /vault shows it (CB76 for everyone while the USDC rollout is off).
    viewerVaultKey().then(disasterV4State),
    paluwaganState(),
  ]);
  const unavailable = unavailableVaults();
  return {
    rooms: rooms.status === "fulfilled" ? rooms.value : unavailable.rooms,
    campaigns: campaigns.status === "fulfilled" ? campaigns.value : unavailable.campaigns,
    pool: pool.status === "fulfilled" ? pool.value : unavailable.pool,
    legacyCircle: legacyCircle.status === "fulfilled" ? legacyCircle.value : unavailable.legacyCircle,
  };
}

/** Continue only the current authenticated owner's personal campaign history. */
export async function vaultCampaignHistory(before: unknown = "0", expectedOwnerId?: unknown): Promise<VaultCampaignHistory> {
  return readVaultCampaignHistory(before, expectedOwnerId);
}
