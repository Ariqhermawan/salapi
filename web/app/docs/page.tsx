import type { Metadata } from "next";
import DocsScreen, { type DocsContract } from "@/components/screens/DocsScreen";
import { CONTRACTS, causeCampaignV1Id, causeCampaignV2Id, disasterId, disasterV4Id, donationCampaignId, recurringCampaignId } from "@/lib/server/stellar";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { VAULT_HIDDEN } from "@/lib/vault-key";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Docs · Salapi",
  description:
    "A reviewer-friendly guide to Salapi's Stellar Testnet app, contracts, evidence, and current limitations.",
};

// ponytail: the In use / Archive split states production since 7 Dec 2026 (SALAPI_USDC_ROLLOUT=default). If that env
// goes back to `off`, move the XLM pair back up here.
const VAULT_USDC: DocsContract = ["vaultUsdc", CONTRACTS.disasterV4Usdc];
const ACTIVE: DocsContract[] = [
  // K14 (20 Dec 2026): new causes, with the organizer fee claimed apart (contract cause-campaign-v3, route prefix v4).
  ["causesSplit", CONTRACTS.causeCampaignV4Usdc],
  ["causesUsdc", CONTRACTS.causeCampaignV3Usdc],
  ...VAULT_HIDDEN ? [] : [VAULT_USDC],
  ["tips", CONTRACTS.tipRouterUsdc],
  ["usernames", CONTRACTS.usernameRegistry],
  ["usdc", CONTRACTS.tokenUsdcSac],
];

// Recorded Testnet deployments, docs/operations/deployments.md. The hidden Disaster Vault still gets its part of earlier causes.
const HISTORICAL: DocsContract[] = [
  ...VAULT_HIDDEN ? [VAULT_USDC] : [],
  ["arisanRooms", CONTRACTS.arisanRoomsPrototype],
  ["arisanScheduled", CONTRACTS.scheduledArisan],
  ["arisanDemo", "CDFIM3DPANUDSZJUMVFYOGCMMWUS545KDIZQIHBZWMWCA4THFKCPVB6N"],
  ["arisanLong", "CAYJ7G3CPT5LYKV2P5E4GL7TNVDQKMMW6SA4WA4QYQZKCNLK45GE4VUL"],
  ["paluwagan", "CCXNSK6IGPSB4QGUSNB2EFZWYV53NKVX5AV3XSJANCDDD7TULGQSY37X"],
  ["savings", "CBQBUAOP3T235Q2U63XNC2NQVNAOXQL2KHWALO6FTIOJS46NTKIZJ5WI"],
  ["disasterHero", "CCKQ3UVBZ75KSZDO6IPA5U6PFARJG4PLRGN2SAIW5RAGQ6K4B7ZDWBUZ"],
  ["baseVaultFixed", "CCHYLXQ7A6GC7M27GOKGTRKMOSGKCURCVGABXYDQMYJXGKHQ2UMGMJKT"],
  ["baseVaultPreFix", "CBC6BTKW5VA6Y2XH6WP4IEPWDZ7TBPYSIIOZQMTEH62N62NFT4F4VYDD"],
];

export default function PublicDocsPage() {
  // The same lookups the app uses (env overrides included); an unset or invalid one is left out.
  const configured: [DocsContract[0], string | null][] = [
    ["causesXlm", causeCampaignV2Id()],
    ["vaultXlm", disasterV4Id()],
    ["causesV1", causeCampaignV1Id()],
    ["vaultD3", disasterId()],
    ["d4", donationCampaignId()],
    ["d5", recurringCampaignId()],
  ];
  const archive = [...configured.filter((entry): entry is DocsContract => !!entry[1]), ...HISTORICAL];
  // Docs is public, so it names Cause v5 and its rules only once every new cause is one, never for a preview account.
  const active: DocsContract[] = causeV5Phase() === "default" ? [["causesV5", CONTRACTS.causeCampaignV5Usdc], ...ACTIVE] : ACTIVE;
  return <DocsScreen active={active} archive={archive} sourceRef={process.env.VERCEL_GIT_COMMIT_SHA ?? "main"} />;
}
