import { notFound } from "next/navigation";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import CauseV1DonationScreen from "@/components/screens/CauseV1DonationScreen";

/** Development-only amount-step harness for local Cause v1 visual checks. */
export default async function CauseV1DonationQaPage() {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const campaign: CauseV1Campaign = {
    id: "90002",
    config: {
      creator: "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY",
      beneficiary: "GDJSOTO3INBXRTFFWGL463DCSB4T2AJBKWXO4CFTO7KQUGHSN6XZIDBO",
      token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      organizerFeeBps: 500, fundingDeadline: "1900000000", recurring: false,
    },
    title: "Cause donation visual harness",
    category: "Community",
    summary: "A development-only fixture for the Cause v1 donation amount screen.",
    metadataUri: "https://example.invalid/cause-v1-donation-qa",
    metadataHash: "0".repeat(64), photoCount: 3, createdAt: "0", state: "Funding",
    total: "20000000", netTotal: "18000000", donorCount: 1, goal: "100000000", escrow: "18000000",
    stages: [{ amount: "100000000", dueDate: "0", title: "One-time goal", funded: "18000000", grossFunded: "20000000",
      vaultFee: "200000", salapiFee: "200000", organizerFee: "1000000", proofHash: null, proofUri: "", reviewDeadline: "0",
      ratingsCount: 0, ratingsSum: 0, approved: false, released: false }],
    currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, reviewDeadline: "0",
    proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0, paused: false, unlisted: false,
  };
  const metadata = {
    beneficiary: { wallet: campaign.config.creator, username: "mei_family" },
    media: [{ url: "/cause-v1-qa-assets/cover.jpg", type: "image" as const, cover: true }],
  };
  return <CauseV1DonationScreen campaign={campaign} metadata={metadata} step="amount" initialAmount="5" xlmPriceUsd={0.112} quoteFresh />;
}
