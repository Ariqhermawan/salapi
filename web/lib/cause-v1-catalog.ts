export type CauseV1CatalogCause = {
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
  state: "Funding" | "Scheduled" | "AwaitingProof" | "InReview" | "Approved" | "Refundable" | "Released" | "Closed";
  paused: boolean;
  donorCount: number;
  recentDonorCount: number | null;
  ratings?: { count: number; sum: number };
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
