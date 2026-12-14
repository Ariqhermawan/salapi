import Link from "next/link";
import { notFound } from "next/navigation";
import type { CauseV1Campaign } from "@/lib/cause-campaign-v1";
import CauseV2DetailScreen from "@/components/screens/CauseV2DetailScreen";
import CauseV2DonationScreen from "@/components/screens/CauseV2DonationScreen";
import OrganizerProfileScreen from "@/components/screens/OrganizerProfileScreen";
import CauseV1DetailScreen from "@/components/screens/CauseV1DetailScreen";
import { harnessSpendingBalance } from "@/lib/server/e2eHarness";

/** Development-only visual harness. It is intentionally unavailable in production. */
export default async function CauseV1DetailQaPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; rate?: string; report?: string; version?: string; donate?: string; surface?: string; amount?: string; step?: string; paused?: string; activity?: string; proof?: string; video?: string }>;
}) {
  if (process.env.NODE_ENV !== "development" && process.env.SALAPI_E2E_HARNESS !== "1") notFound();
  const query = await searchParams;
  const campaign: CauseV1Campaign = {
    id: "90001",
    config: {
      creator: "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY",
      beneficiary: "GDJSOTO3INBXRTFFWGL463DCSB4T2AJBKWXO4CFTO7KQUGHSN6XZIDBO",
      token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      organizerFeeBps: 0, fundingDeadline: "0", recurring: false,
    },
    title: "Cause detail visual harness",
    category: "Community",
    summary: "A development-only layout fixture for the source-shaped Cause v1 detail screen.",
    metadataUri: "https://example.invalid/cause-v1-qa",
    metadataHash: "0".repeat(64), photoCount: 3, createdAt: "0",
    state: "Closed", total: "0", netTotal: "0", donorCount: 0, goal: "100000000", escrow: "0",
    stages: [{ amount: "100000000", dueDate: "0", title: "One-time goal", funded: "0", grossFunded: "0",
      vaultFee: "0", salapiFee: "0", organizerFee: "0", proofHash: null, proofUri: "", reviewDeadline: "0",
      ratingsCount: 0, ratingsSum: 0, approved: false, released: false }],
    currentStage: 0, fundingClosedAt: "0", lastReleaseAt: null, reviewDeadline: "0",
    proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0, paused: false, unlisted: false,
  };
  const metadata = {
    organizer: { wallet: campaign.config.creator },
    beneficiary: { wallet: campaign.config.beneficiary, kind: "Community", name: "Beneficiary" },
    story: "This isolated fixture shows the cause story layout without inventing donations, organizer updates, donor reviews, or delivery proof.",
    media: ["cover", "gallery-2", "gallery-3"].map((file, index) => ({
      url: `/cause-v1-qa-assets/${file}.jpg`, type: "image" as const, cover: index === 0, sha256: "0".repeat(64),
    })),
    beneficiaryProofs: [],
  };
  // A plain entry screen for history E2E: each flow is opened from here with a client navigation, as from Home.
  if (query.surface === "entry") return <main data-testid="flow-entry" style={{ display: "grid", gap: 12, padding: 24 }}>
    <h1>Flow entry</h1>
    <Link href="/cause/v2-90001">Open the harness cause</Link>
    <Link href="/donate/v2-90001">Donate to the harness cause</Link>
    <Link href="/vault">Open the vault</Link>
    <Link href="/send">Send money</Link>
  </main>;
  if (query.surface === "organizer") return <OrganizerProfileScreen handle="readers_club" address={campaign.config.creator} />;
  // An account that never made a cause (the server's createdAnyCause said false): the donor profile, board Y7.
  if (query.surface === "donor") return <OrganizerProfileScreen handle="kind_reader" address={campaign.config.creator} donor />;
  // A fixed clock keeps the v2 fixture's countdown and status words deterministic in screenshots and E2E.
  const now = "1800000000";
  const v2Campaign = { ...campaign, title: "Verified public cause with a longer title to exercise the floating header",
    state: query.donate === "1" || query.surface === "donate" ? "Funding" as const : campaign.state, refundStarted: false,
    config: { ...campaign.config, organizerFeeBps: 500, fundingDeadline: query.donate === "1" || query.surface === "donate" ? "1801555200" : "1799999000" },
    stages: Array.from({ length: 3 }, (_, index) => ({ ...campaign.stages[0], title: `Payout stage ${index + 1}`, approvedAt: null })) };
  const v2Display = { place: "Jakarta, ID", coverSrc: "/cause-v1-qa-assets/cover.jpg", story: "This is the full V2 story. ".repeat(20),
    media: [...metadata.media.map(({ url, type, cover }) => ({ url, type, cover })),
      // The cause's own video from Create step 3, after the photos.
      ...(query.video === "1" ? [{ url: "/cause-v1-qa-assets/cause.mp4", type: "video" as const, cover: false }] : [])],
    goalUsdCents: null, organizerUsername: null,
    // Beneficiary proof from Create step 2 (two photos and one video), shown under the story.
    ...(query.proof === "1" ? { beneficiaryProofs: [{ url: "/cause-v1-qa-assets/gallery-2.jpg", mimeType: "image/jpeg" },
      { url: "/cause-v1-qa-assets/gallery-3.jpg", mimeType: "image/jpeg" }, { url: "/cause-v1-qa-assets/proof.mp4", mimeType: "video/mp4" }] } : {}) };
  // The `salapi_e2e_balance` cookie (lib/server/e2eHarness) gives the amount step a set spendable balance.
  if (query.surface === "donate") return <CauseV2DonationScreen routeId="v2-90001" contractId="CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA"
    campaign={{ ...v2Campaign, paused: query.paused === "1" }} display={v2Display}
    step={query.step === "review" ? "review" : "amount"} initialAmount={query.amount} xlmPriceUsd={0.25} quoteFresh now={now}
    harnessBalance={await harnessSpendingBalance()} />;
  // Activity fixture: one opted-in donor (with their public profile photo), one Anonymous donor and one organizer update
  // (the page's read rules are unit-tested).
  const v2Activity = query.activity === "1" ? {
    donationsAvailable: true, updatesAvailable: true,
    donations: [
      { id: "a".repeat(64), transactionHash: "a".repeat(64), donor: "@rina_p", grossStroops: "400000000", amountUsd: "10.00", confirmedAt: "2027-01-15T02:30:00.000Z",
        donorPhotoUrl: "/api/public/account-photo/rina_p?v=AAAAAAAAAAAAAAAA" },
      { id: "b".repeat(64), transactionHash: "b".repeat(64), donor: null, grossStroops: "200000000", amountUsd: "5.00", confirmedAt: "2027-01-14T09:10:00.000Z" },
    ],
    updates: [{ id: "00000000-0000-4000-8000-000000000001", title: "First supplies delivered", body: "We bought rice and medicine for the first week.",
      media: [{ url: "/cause-v1-qa-assets/cover.jpg", type: "image" as const }], createdAt: "2027-01-15T05:00:00.000Z" }],
  } : undefined;
  if (query.version === "v2") return <CauseV2DetailScreen asset="XLM" activity={v2Activity} routeId="v2-90001"
    contractId="CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA" campaign={v2Campaign} display={v2Display} now={now} market={null}
    initialTab={query.tab === "proof" ? "Proof" : query.tab === "activity" ? "Activity" : "Story"} initialReport={query.report === "1"} />;
  const tabs = { story: "Story", activity: "Activity", proof: "Proof", reviews: "Reviews" } as const;
  const initialTab = tabs[(query.tab ?? "story").toLowerCase() as keyof typeof tabs] ?? "Story";
  return <CauseV1DetailScreen campaign={campaign} metadata={metadata} initialTab={initialTab}
    initialRate={query.rate === "1"} initialReport={query.report === "1"} xlmPriceUsd={null} />;
}
