import type { CauseV1CatalogCause } from "./cause-v1-catalog";

export const CAUSE_V2_CATALOG_PAGE_SIZE = 20;

export type CauseV2CatalogCause = Omit<CauseV1CatalogCause, "goalUsdCents"> & { goalUsdCents: number | null };

export type CauseV2CatalogResult = {
  ok: true;
  page: {
    contractId: string;
    now: string;
    nextOffset: string | null;
    causes: CauseV2CatalogCause[];
  };
} | { ok: false; error: string };
