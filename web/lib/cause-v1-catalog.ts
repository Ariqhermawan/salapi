export type CauseV1CatalogCause = {
  id: string;
  title: string;
  category: string;
  summary: string;
  location: string;
  coverSrc: string;
  media: Array<{ url: string; type: "image" | "video"; sha256: string; cover: boolean }>;
  createdAt: string;
  fundingDeadline: string;
  goal: string;
  netTotal: string;
  donorCount: number;
  recentDonorCount: number | null;
  recurring: boolean;
};

export type CauseV1CatalogResult = {
  ok: true;
  page: {
    contractId: string;
    now: string;
    nextBefore: string | null;
    // Unix seconds. A non-null value bounds an exact seven-day ledger window.
    trendingAsOf: string | null;
    causes: CauseV1CatalogCause[];
  };
} | { ok: false; error: string };
