import "server-only";

import type { CauseCatalogListing } from "@/lib/cause-v2-catalog";
import { listedPage } from "@/lib/server/causeControls";
import { publicCauseV5Catalog } from "@/lib/server/causeV5Lists";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { CONTRACTS } from "@/lib/server/stellar";

/** [C8] How the public lists hold Cause v5, by SALAPI_CAUSE_V5 only: beside v3 and v4 once it is `default`, nowhere before. */
export const causeV5Listing = (): CauseCatalogListing => ({ role: "current", listed: causeV5Phase() === "default" });

/** A catalog page from the one warm copy that the API (`cause-campaign-v5/catalog`) and the first lists both answer from. */
export const causeV5CatalogSnapshot = publicCatalogSnapshot(["cause-catalog", "v5", String(CONTRACTS.causeCampaignV5Usdc)],
  (offset: number, browse: boolean) => listedPage(publicCauseV5Catalog(offset, browse), browse));
