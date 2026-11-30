export const CAUSE_V2_CATALOG_PAGE_SIZE = 20;

export type CauseV2CatalogCause = {
  id: string;
  title: string;
  category: string;
  summary: string;
  creatorWallet: string;
  creatorUsername: string | null;
  location: string;
  coverSrc: string;
  media: Array<{ url: string; type: "image" | "video"; sha256: string; cover: boolean }>;
  createdAt: string;
  fundingDeadline: string;
  goal: string;
  goalUsdCents: number;
  total: string;
  netTotal: string;
  state: "Funding";
  paused: boolean;
  donorCount: number;
  recentDonorCount: number | null;
  recurring: boolean;
};

export type CauseV2CatalogResult = {
  ok: true;
  page: {
    contractId: string;
    now: string;
    nextOffset: string | null;
    causes: CauseV2CatalogCause[];
  };
} | { ok: false; error: string };
