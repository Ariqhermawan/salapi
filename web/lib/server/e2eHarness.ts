import "server-only";

import type { CauseV2Campaign } from "@/lib/cause-campaign-v2";
import type { AvailableBalance } from "@/lib/available-balance";
import type { UsdcSpendingBalance } from "@/lib/usdc-spend-check";
import type { CauseV2CatalogCause } from "@/lib/cause-v2-catalog";
import type { CauseV2Activity } from "@/lib/cause-v2-activity";
import { causeV2RouteId, type CauseV2RouteKey } from "@/lib/cause-deployment";
import type { UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { USDC_TESTNET_SAC } from "@/lib/wallet-activity";

/**
 * Fixtures for the development server and the CI E2E server (`SALAPI_E2E_HARNESS=1`) only, so the real
 * `/cause/v2-90001` and `/donate/v2-90001[/review|/success]` routes (and their USDC twins under `v3-90001`) can be
 * driven end to end with mocked Server Actions (history after Done, Back targets), and Send, Vault Contribute and Donate
 * can run with a set balance. Production never sets either flag, so every helper returns null there and the routes read
 * Stellar Testnet as usual.
 */
const ID = "90001";
const WALLET = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
/** Fixture contract ids that no registry entry pins, so a harness record can never be mistaken for a real cause. */
const HARNESS_CONTRACT: Record<CauseV2RouteKey, string> = {
  v2: "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA",
  v3: "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH",
  v4: "CBCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEJ5HZ",
};

export function causeV2HarnessEnabled() {
  return process.env.NODE_ENV === "development" || process.env.SALAPI_E2E_HARNESS === "1";
}

/**
 * Donor activity for the harness cause while a spec sets the `salapi_e2e_activity=1` cookie: a named and an Anonymous
 * donation, and a second named one (hashes c…, d…, e…), so specs can show comments under their donation rows. Null in
 * production and without the cookie: the page reads activity as usual.
 */
export async function harnessCauseV2Activity(contractId: string): Promise<CauseV2Activity | null> {
  if (!causeV2HarnessEnabled() || !Object.values(HARNESS_CONTRACT).includes(contractId)) return null;
  const { cookies } = await import("next/headers");
  if ((await cookies()).get("salapi_e2e_activity")?.value !== "1") return null;
  const at = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  return { donationsAvailable: true, updates: [], updatesAvailable: true, donations: [
    { id: "harness-1", donor: "@rina_p", grossStroops: "100000000", amountUsd: "10.00", confirmedAt: at(1), transactionHash: "c".repeat(64) },
    { id: "harness-2", donor: null, grossStroops: "20000000", amountUsd: "2.00", confirmedAt: at(2), transactionHash: "d".repeat(64) },
    { id: "harness-3", donor: "@rina_p", grossStroops: "50000000", amountUsd: "5.00", confirmedAt: at(3), transactionHash: "e".repeat(64) },
  ] };
}

/**
 * [C21] The rollout phase a harness spec asks for with the `salapi_e2e_phase=default` cookie, so specs can drive archive
 * closure and v3 listing (the CI E2E server sets no rollout variable). Null in production, and whenever the cookie is
 * absent: the routes then use usdcRolloutPhase() as usual.
 */
export async function harnessRolloutPhase(): Promise<UsdcRolloutPhase | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies } = await import("next/headers");
  return (await cookies()).get("salapi_e2e_phase")?.value === "default" ? "default" : null;
}

/**
 * The hidden Disaster Vault's pages (lib/vault-key.ts VAULT_HIDDEN) open for a spec that sends the `salapi_e2e_vault=1`
 * cookie, which playwright.config.ts sets for a local server, so its specs keep running while it is hidden. Never in
 * production. A contribution is refused all the same.
 */
export async function harnessOpensVault(): Promise<boolean> {
  if (!causeV2HarnessEnabled()) return false;
  const { cookies } = await import("next/headers");
  return (await cookies()).get("salapi_e2e_vault")?.value === "1";
}

/**
 * The donor's @username as the donate route knows it before its first paint, while a harness spec sets the
 * `salapi_e2e_username` cookie ("none" for a donor without one). Undefined in production and without the cookie: the
 * screen then asks for it as usual.
 */
export async function harnessUsername(): Promise<string | null | undefined> {
  if (!causeV2HarnessEnabled()) return undefined;
  const { cookies } = await import("next/headers");
  const name = (await cookies()).get("salapi_e2e_username")?.value;
  return name === "none" ? null : name && /^[a-z0-9_]{3,32}$/.test(name) ? name : undefined;
}

/**
 * The guest welcome (lib/welcome.ts) where no sign-in exists (the CI E2E server has no Supabase), only while a harness
 * spec sets the `salapi_e2e_welcome=1` cookie, so every other spec opens Home as before. False in production.
 */
export async function harnessWelcome(): Promise<boolean> {
  if (!causeV2HarnessEnabled()) return false;
  const { cookies } = await import("next/headers");
  return (await cookies()).get("salapi_e2e_welcome")?.value === "1";
}

/**
 * The 100 USDC grant mode a harness spec asks for with the `salapi_e2e_grant=signup` cookie, for what Home's guest card
 * says only (lib/server/homeUsdcBalance.ts guestUsdcGrantOffer). It never starts, builds or reconciles a grant: those
 * read usdcGrantMode() alone. Null in production, and whenever the cookie is absent.
 */
export async function harnessUsdcGrantMode(): Promise<"signup" | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies } = await import("next/headers");
  return (await cookies()).get("salapi_e2e_grant")?.value === "signup" ? "signup" : null;
}

/**
 * The harness cause for a full route id (`v2-90001`, or the USDC twin `v3-90001`), or null. [C21] Routes check it before
 * the registry pin check, so the v3 twin works whether or not the USDC deployment is pinned.
 */
export function causeV2HarnessDetail(routeId: string) {
  const route = causeV2RouteId(routeId);
  if (!route || route.id !== ID || !causeV2HarnessEnabled()) return null;
  const stage = { amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "0", grossFunded: "0", vaultFee: "0", salapiFee: "0",
    organizerFee: "0", proofHash: null, proofUri: "", reviewDeadline: "0", ratingsCount: 0, ratingsSum: 0, approved: false, released: false,
    approvedAt: null };
  const campaign: CauseV2Campaign = {
    id: ID, title: "Harness cause for flow navigation", category: "Community",
    summary: "A development and CI fixture for the donate flow's history.",
    config: { creator: WALLET, beneficiary: "GDJSOTO3INBXRTFFWGL463DCSB4T2AJBKWXO4CFTO7KQUGHSN6XZIDBO",
      token: route.key === "v2" ? XLM_SAC : USDC_TESTNET_SAC, organizerFeeBps: 500, fundingDeadline: "4102444800", recurring: false },
    metadataUri: "https://example.invalid/cause-v2-harness", metadataHash: "0".repeat(64), photoCount: 0, createdAt: "1796079291",
    state: "Funding", total: "0", netTotal: "0", donorCount: 0, goal: "1000000000", escrow: "0", stages: [stage], currentStage: 0,
    fundingClosedAt: "0", lastReleaseAt: null, reviewDeadline: "0", proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0,
    paused: false, unlisted: false, refundStarted: false,
  };
  return { ok: true as const, key: route.key, routeId: route.routeId, contractId: HARNESS_CONTRACT[route.key], campaign,
    display: { place: "Jakarta, ID", coverSrc: "", story: campaign.summary, media: [], goalUsdCents: 250000, organizerUsername: "harness_org" } };
}

/**
 * [C21] A catalog page of the harness cause for the namespace `key`, only while a spec sets the phase cookie (otherwise
 * null, and the route reads Stellar Testnet as usual). With it, `/causes` lists the v3 twin and the v2 cause from the
 * server's own role and listing rules, without a Testnet or database read.
 */
export function causeV2HarnessCatalogPage(key: CauseV2RouteKey, harnessPhase: UsdcRolloutPhase | null) {
  if (harnessPhase === null || !causeV2HarnessEnabled()) return null;
  const detail = causeV2HarnessDetail(`${key}-${ID}`);
  if (!detail) return null;
  // ponytail: the K14 namespace lists no harness cause (the v3 twin stands for the USDC list); it answers empty, offline.
  if (key === "v4") return { contractId: detail.contractId, now: "1796079400", nextOffset: null, causes: [] };
  const { campaign } = detail;
  const cover = "https://salapi.invalid/e2e-harness-cover.jpg";
  const cause: CauseV2CatalogCause = {
    id: campaign.id, title: key !== "v2" ? "Harness cause in USDC" : "Harness cause in Testnet XLM", category: campaign.category,
    summary: campaign.summary, creatorWallet: campaign.config.creator, creatorUsername: "harness_org", location: detail.display.place,
    coverSrc: cover, media: [{ url: cover, type: "image", sha256: "0".repeat(64), cover: true }],
    // The XLM cause is the newer one, so only the role order (main list first) can put the USDC cause ahead of it.
    createdAt: key !== "v2" ? "1796079291" : "1796079391", fundingDeadline: campaign.config.fundingDeadline, goal: campaign.goal,
    // One donor, so Home keeps the LIVE strip's row for it (app/page.tsx stripComing).
    goalUsdCents: detail.display.goalUsdCents, total: "0", netTotal: "0", state: "Funding", paused: false, donorCount: 1,
    recentDonorCount: null, ratings: { count: 0, sum: 0 }, recurring: false,
  };
  return { contractId: detail.contractId, now: "1796079400", nextOffset: null, causes: [cause] };
}

/** Whether a harness spec wants `/causes` and Home to draw the harness list in its HTML (`salapi_e2e_first_list=1`); the other specs
 *  start from the waiting screen and answer the catalog themselves. False in production. */
export async function harnessDrawsFirstList(): Promise<boolean> {
  if (!causeV2HarnessEnabled()) return false;
  const { cookies } = await import("next/headers");
  return (await cookies()).get("salapi_e2e_first_list")?.value === "1";
}

/**
 * The spendable balance a harness test sets with the `salapi_e2e_balance` cookie, as the spending read returns it:
 * "<available>" (no reserve) or "<native>:<reserve>" in stroops, so a reserve-only shortfall can be driven too.
 * Null in production.
 */
export async function harnessSpendingBalance(): Promise<AvailableBalance | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies } = await import("next/headers");
  const value = (await cookies()).get("salapi_e2e_balance")?.value ?? "";
  const match = /^(\d{1,19})(?::(\d{1,19}))?$/.exec(value);
  if (!match) return null;
  const native = BigInt(match[1]);
  const reserve = BigInt(match[2] ?? "0");
  return { nativeStroops: native.toString(), reserveStroops: reserve.toString(), liabilitiesStroops: "0",
    availableStroops: (native > reserve ? native - reserve : 0n).toString(), checkedAt: "2026-12-03T00:00:00.000Z" };
}

/** The harness organizer of the tip flow (`/organizer/e2e_tip_organizer/tip`) and the fixture wallet it resolves to. */
export const HARNESS_TIP_HANDLE = "e2e_tip_organizer";
const HARNESS_TIP_WALLET = "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX";

/**
 * The tip flow's organizer on the development and CI E2E servers only: `/organizer/e2e_tip_organizer/tip` resolves to a
 * fixture wallet without the Testnet registry, and is offered as if the tips table were readable, so specs can drive the
 * amount, review, receipt and back steps with every Server Action mocked. Null in production and for any other handle.
 */
export function harnessTipOrganizer(handle: string): string | null {
  return causeV2HarnessEnabled() && handle === HARNESS_TIP_HANDLE ? HARNESS_TIP_WALLET : null;
}

/**
 * The Circle USDC line a harness test sets with the `salapi_e2e_usdc` cookie, as the spending read's `usdc` field
 * returns it: "<available units>" for an authorized line, "none" for no trustline, "unauthorized" for a line Circle has
 * not authorized. Null in production and without the cookie. Pair it with `salapi_e2e_balance` for the XLM fee side.
 */
export async function harnessUsdcSpending(): Promise<UsdcSpendingBalance | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies } = await import("next/headers");
  const value = (await cookies()).get("salapi_e2e_usdc")?.value ?? "";
  if (value === "none") return { trustline: false, authorized: false, availableUnits: "0" };
  if (value === "unauthorized") return { trustline: true, authorized: false, availableUnits: "0" };
  return /^(?:0|[1-9]\d{0,17})$/.test(value) ? { trustline: true, authorized: true, availableUnits: value } : null;
}

/**
 * Sign in with Google on /signin against Playwright's mocked GIS script and mocked Auth origin (`e2e/google-signin`).
 * Opt-in per browser with the `salapi_e2e_google=1` cookie, on the development and CI E2E servers only. Constant
 * values, not secrets: a well-formed but unregistered client id and an Auth origin that only route mocks answer.
 * With `salapi_e2e_google_own=1` too, this local server stands in for the canonical origin, so Salapi's own Google
 * button and /auth/google/callback run against a mocked accounts.google.com (`e2e/google-signin-own-domain`).
 */
export async function googleSignInHarness(): Promise<{ clientId: string; supabase: { url: string; anonKey: string }; ownOrigin?: string } | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies, headers } = await import("next/headers");
  const jar = await cookies();
  if (jar.get("salapi_e2e_google")?.value !== "1") return null;
  const host = (await headers()).get("host") ?? "";
  // Only a loopback server, over plain HTTP as the dev and CI servers run.
  const ownOrigin = jar.get("salapi_e2e_google_own")?.value === "1" && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host) ? `http://${host}` : undefined;
  return {
    clientId: "000000000000-e2eharnessclient00000000000000000.apps.googleusercontent.com",
    supabase: { url: "https://e2e-harness.supabase.co", anonKey: "e2e-harness-publishable-key" },
    ...(ownOrigin ? { ownOrigin } : {}),
  };
}

/**
 * Sign in's cause photos for a harness spec (`salapi_e2e_wall=1`): nine of the app's own files, since the harness list has
 * one cause and no real photo. Null in production, where the photos are the open causes' own.
 */
export async function harnessSignInPhotos(): Promise<string[] | null> {
  if (!causeV2HarnessEnabled()) return null;
  const { cookies } = await import("next/headers");
  if ((await cookies()).get("salapi_e2e_wall")?.value !== "1") return null;
  return ["water-point", "jakarta-kitchen", "learning-kits", "river-cleanup", "bohol-library", "health-screening", "santos-roof", "mural", "tita-ana"]
    .map(name => `/prototype-causes/cause-${name}.jpg`);
}

/** The started draft `/create?draft=<this>&step=N` opens in the harness (a UUID, like every real draft id). */
export const HARNESS_CREATE_DRAFT_ID = "00000000-0000-4000-8000-00000000e2e1";

/**
 * Create's server read for the harness draft: the harness has no session, so the page gets the started draft and an
 * approved sandbox identity check from here, as a signed-in organizer's page reads them from Supabase. Null in
 * production, and for any other draft id.
 */
export function harnessCreateStart(draftId: unknown) {
  if (draftId !== HARNESS_CREATE_DRAFT_ID || !causeV2HarnessEnabled()) return null;
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const photo = "/circles/generated/barangay-library.png";
  return {
    kyc: "approved" as const,
    draft: {
      ok: true as const, draftId: HARNESS_CREATE_DRAFT_ID, status: "draft", campaignId: null, transactionHash: null, beneficiaryProofCount: 1,
      formData: { title: "A library for our barangay", category: "Education",
        story: "Our barangay kids need a quiet place to read after school. Funds buy shelves, books and lights.",
        beneficiaryKind: "Organization", beneficiaryName: "Barangay San Roque reading room", location: "Quezon City, PH",
        about: "Forty children use the hall after school. I volunteer there on weekends.", links: "", goalCents: 86_207,
        fundingDeadline: inDays(20), organizerFeeBps: 300, recurring: false, stages: [] },
      publicMedia: [{ url: photo, type: "image", cover: true }, { url: photo, type: "image" }, { url: photo, type: "image" }],
      beneficiaryProofs: [{ url: photo, mimeType: "image/png" }],
    },
  };
}
