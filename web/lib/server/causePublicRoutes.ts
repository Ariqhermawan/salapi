import "server-only";

import type { CauseV2RouteKey } from "@/lib/cause-deployment";
import type { CauseCatalogListing, CauseV2CatalogCause, CauseV2CatalogResult, UsdcCatalogSet } from "@/lib/cause-v2-catalog";
import { parseTickerCauseIds } from "@/lib/cause-v2-recent-donations";
import { CAUSE_POPUP_ROWS, homeCatalogFromSets, type HomeCauseCatalog } from "@/lib/home-campaigns";
import { publicCauseV2Catalog, publicCauseV2Detail, publicCauseV2FeaturedDisaster, publicCauseV2Metadata, publicCauseV2Proof,
  publicCauseV2ProofImage } from "@/lib/server/causeCampaignV2";
import { causeHeld, listedPage } from "@/lib/server/causeControls";
import { causeDeployment, causeDeploymentListed, causeDeploymentListingRole } from "@/lib/server/causeDeployments";
import { causeV2HarnessCatalogPage, harnessDrawsFirstList, harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { publicCauseV2TickerPage } from "@/lib/server/causeV2Ticker";
import { causeV5CatalogSnapshot, causeV5Listing } from "@/lib/server/causeV5Catalog";
import { CATALOG_EDGE_CACHE, publicCatalogSnapshot } from "@/lib/server/publicCatalogSnapshot";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";

/*
 * The public Cause v2-WASM API, one set of handlers for every namespace (DESIGN.md §1.2): `cause-campaign-v2` stays bound
 * to the XLM contract forever, and `cause-campaign-v3` serves the USDC one. The route files are thin wrappers that only
 * name their key. A namespace whose deployment is not pinned answers 404.
 *
 * [C8] Every answer here depends on the rollout phase only, never on the viewer: several carry
 * `Vercel-CDN-Cache-Control`, and one CDN copy serves everyone. "Listed" surfaces (the catalog, the LIVE strip, the
 * featured disaster) answer empty for a namespace that is not listed; "addressable" ones (a cause, its proof, its
 * metadata) answer for every pinned deployment in every phase.
 */

const noStore = { "Cache-Control": "no-store" };
const noSniff = { ...noStore, "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes),
// so a burst of visitors does not each wait on the same Testnet reads. Only verified (ok) answers are kept.
const edge = (headers: Record<string, string>) => ({ ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" });
// Catalog pages stay warm much longer (lib/server/publicCatalogSnapshot.ts): 60 s fresh, then the stale copy answers at
// once for up to a day while the edge refreshes it. They hold guest data only, like every answer here [C8].
const catalogEdge = (headers: Record<string, string>) => ({ ...headers, "Vercel-CDN-Cache-Control": CATALOG_EDGE_CACHE });
const unpinned = (headers: Record<string, string>) =>
  Response.json({ ok: false, error: "This cause namespace is not available." }, { status: 404, headers });

/**
 * The phase this request is answered for and whether a harness spec chose it ([C21]: dev and CI E2E servers only, never
 * production). A harness answer is never offered to an edge cache.
 */
async function requestPhase() {
  const harness = await harnessRolloutPhase();
  return { harness, phase: harness ?? usdcRolloutPhase() };
}

/** One snapshot per namespace, contract, offset and scope; only verified (ok), whole pages are kept. */
const catalogSnapshots = new Map<string, ReturnType<typeof publicCatalogSnapshot<[offset: number, browse: boolean], CauseV2CatalogResult>>>();
function catalogSnapshot(deployment: NonNullable<ReturnType<typeof causeDeployment>>) {
  const name = `${deployment.key}:${deployment.contractId}`;
  let read = catalogSnapshots.get(name);
  if (!read) {
    read = publicCatalogSnapshot(["cause-catalog", deployment.key, String(deployment.contractId)],
      (offset: number, browse: boolean) => listedPage(publicCauseV2Catalog(offset, browse, deployment), browse));
    catalogSnapshots.set(name, read);
  }
  return read;
}

/** How long `/causes` waits for its first list. A warm snapshot answers well inside it; a cold Stellar read does not hold
 *  the page, and the screen reads the list itself behind its grey boxes, as before. */
const FIRST_LIST_MS = 400;

/** Every page of one namespace's browse list, so nothing moves when the screen's own read arrives. Throws when one fails. */
async function wholeList(source: UsdcCatalogSet["source"], listing: CauseCatalogListing,
  page: (offset: number, browse: boolean) => Promise<CauseV2CatalogResult>): Promise<UsdcCatalogSet> {
  // The pages are kept apart and may be of different ages: a cause launched between them puts one cause on both.
  const causes = new Map<string, CauseV2CatalogCause>();
  for (let offset = 0; ;) {
    const result = await page(offset, true);
    if (!result.ok || result.partial) throw new Error("Not a whole list.");
    for (const cause of result.page.causes) if (!causes.has(cause.id)) causes.set(cause.id, cause);
    if (result.page.nextOffset === null) return { source, listing, causes: [...causes.values()], now: result.page.now };
    const next = Number(result.page.nextOffset);
    if (!(next > offset)) throw new Error("Not a whole list.");
    offset = next;
  }
}

/**
 * The causes `/causes` draws in its own HTML: the USDC catalogs (v3, v4, and v5 once it is listed) from the snapshots the
 * API answers from, with the same listing rules. Null when they are not the main list in this phase, or a read fails or is
 * slow.
 */
export async function firstCausesList(): Promise<UsdcCatalogSet[] | null> {
  const { harness, phase } = await requestPhase();
  if (harness && !await harnessDrawsFirstList()) return null;
  const read = async (key: "v3" | "v4"): Promise<UsdcCatalogSet> => {
    const listing = { role: causeDeploymentListingRole({ key }, phase), listed: causeDeploymentListed({ key }, phase) };
    const harnessPage = causeV2HarnessCatalogPage(key, harness);
    const deployment = causeDeployment(key);
    if (!listing.listed || listing.role !== "current" || !harnessPage && !deployment) throw new Error("Not the main list.");
    return wholeList(key, listing, harnessPage ? async () => ({ ok: true, page: harnessPage }) : catalogSnapshot(deployment!));
  };
  // A harness list is offline fixtures only; it has no Cause v5.
  const v5 = !harness && causeV5Listing().listed ? [wholeList("v5", causeV5Listing(), causeV5CatalogSnapshot)] : [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), FIRST_LIST_MS); });
  return Promise.race([Promise.all([read("v3"), read("v4"), ...v5]).catch(() => null), late]).finally(() => clearTimeout(timer));
}

/** The same causes as Home (`/app`) draws them in its own HTML. Null with none open, so Home's own read says why. */
export async function firstHomeCauses(): Promise<HomeCauseCatalog | null> {
  const sets = await firstCausesList();
  try {
    const catalog = sets && homeCatalogFromSets(sets);
    return catalog?.causes.length ? catalog : null;
  } catch { return null; }
}

const featuredSnapshots = new Map<string, () => ReturnType<typeof publicCauseV2FeaturedDisaster>>();
function featuredSnapshot(deployment: NonNullable<ReturnType<typeof causeDeployment>>) {
  const name = `${deployment.key}:${deployment.contractId}`;
  let read = featuredSnapshots.get(name);
  if (!read) {
    // "raised-in-full": `raised` is every donation in full since 26 Dec 2026, so no snapshot with the figure after the fees
    // is kept across the deploy (the data cache outlives deployments).
    read = publicCatalogSnapshot(["featured-disasters", "raised-in-full", deployment.key, String(deployment.contractId)],
      () => publicCauseV2FeaturedDisaster(deployment));
    featuredSnapshots.set(name, read);
  }
  return read;
}

/** `&fresh=` as lib/catalog-fresh.ts writes it: the first 8 hex of the asking tab's own confirmed donation. */
const FRESH = /^[a-f0-9]{8}$/;

/**
 * `?offset=N[&scope=browse][&fresh=<8 hex>]`: one catalog page of the namespace, with its `role` and `listed` from the
 * phase [C8]. `fresh` (owner decision 4, 10 Dec 2026) reads the page past both warm copies and keeps it on neither, so
 * the tab that just donated sees the new total; every other visitor keeps the warm copy.
 */
export async function causeCatalogGET(request: Request, key: CauseV2RouteKey) {
  const query = new URL(request.url).searchParams;
  const offsetText = query.get("offset") ?? "0";
  const offset = Number(offsetText);
  const scope = query.get("scope");
  const fresh = query.get("fresh");
  if ([...query.keys()].some(name => name !== "offset" && name !== "scope" && name !== "fresh") || query.getAll("offset").length > 1
    || query.getAll("scope").length > 1 || (scope !== null && scope !== "browse")
    || query.getAll("fresh").length > 1 || (fresh !== null && !FRESH.test(fresh))
    || !/^(?:0|[1-9]\d{0,5})$/.test(offsetText) || !Number.isSafeInteger(offset)) {
    return Response.json({ ok: false, error: "Invalid Cause v2 catalog cursor." }, { status: 400, headers: noStore });
  }
  const { harness, phase } = await requestPhase();
  // [C21] The harness page answers before the pin check, so specs can list the v3 twin whether or not v3 is pinned.
  const harnessPage = causeV2HarnessCatalogPage(key, harness);
  const deployment = causeDeployment(key);
  if (!deployment && !harnessPage) return unpinned(noStore);
  const listing = { role: causeDeploymentListingRole({ key }, phase), listed: causeDeploymentListed({ key }, phase) };
  if (harnessPage) return Response.json({ ok: true, page: listing.listed ? harnessPage : { ...harnessPage, causes: [] }, ...listing },
    { status: 200, headers: noStore });
  // An unlisted namespace reads nothing on Stellar: its page is empty, the same for every visitor.
  if (!listing.listed) return Response.json({ ok: true, page: { contractId: deployment!.contractId, now: "0", nextOffset: null, causes: [] },
    ...listing }, { status: 200, headers: edge(noStore) });
  if (fresh !== null) {
    const result = await catalogSnapshot(deployment!).fresh(offset, scope === "browse");
    return Response.json(result.ok ? { ...result, ...listing } : result, { status: result.ok ? 200 : 503, headers: noStore });
  }
  const result = await catalogSnapshot(deployment!)(offset, scope === "browse");
  return result.ok ? Response.json({ ...result, ...listing }, { status: 200, headers: result.partial ? noStore : catalogEdge(noStore) })
    : Response.json(result, { status: 503, headers: noStore });
}

/** One published cause of the namespace (addressable in every phase, unlisted causes included). */
export async function causeDetailGET(request: Request, id: string, key: CauseV2RouteKey) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause request." }, { status: 400, headers: noSniff });
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned(noSniff);
  // `held`: an admin holds it, so the page offers no Donate. Unread it says nothing: the donation itself asks again.
  const [result, held] = await Promise.all([publicCauseV2Detail(id, { allowUnlisted: true, deployment }), causeHeld(String(deployment.contractId), id).catch(() => false)]);
  return Response.json(result.ok && held ? { ...result, held } : result, { status: result.ok ? 200 : 503, headers: noSniff });
}

/** A stage's verified proof record. */
export async function causeProofGET(request: Request, id: string, stage: string, key: CauseV2RouteKey) {
  if (new URL(request.url).search) return Response.json({ ok: false, error: "Invalid cause proof request." }, { status: 400, headers: noSniff });
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned(noSniff);
  const result = await publicCauseV2Proof(id, stage, deployment);
  return Response.json(result, { status: result.ok ? 200 : 404, headers: noSniff });
}

/** A stage's proof image, only once its bytes match the hash committed on Stellar. */
export async function causeProofImageGET(id: string, stage: string, key: CauseV2RouteKey) {
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned({ "cache-control": "no-store" });
  const result = await publicCauseV2ProofImage(id, stage, deployment);
  if (!result.ok) return Response.json({ error: result.error }, { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(Buffer.from(result.bytes), { status: 200, headers: {
    "content-type": result.mimeType,
    "content-length": String(result.bytes.byteLength),
    "cache-control": "public, max-age=0, s-maxage=0, must-revalidate",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "etag": `"${result.sha256}"`,
  } });
}

/** The exact metadata JSON a cause committed on Stellar (`…/<namespace>/metadata/<draftId>`). */
export async function causeMetadataGET(draftId: string, key: CauseV2RouteKey) {
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned({ "cache-control": "no-store" });
  const result = await publicCauseV2Metadata(draftId, deployment);
  if (!result.ok) return Response.json({ error: result.error }, { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(result.metadataJson, { status: 200, headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "public, max-age=0, s-maxage=0, must-revalidate",
  } });
}

/** The Disaster Vault's running disaster from this namespace's causes ([C19]: the vault its fees fund). */
export async function causeFeaturedDisasterGET(request: Request, key: CauseV2RouteKey) {
  if (new URL(request.url).searchParams.size > 0)
    return Response.json({ ok: false, error: "This feed takes no parameters." }, { status: 400, headers: noSniff });
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned(noSniff);
  const { harness, phase } = await requestPhase();
  if (!causeDeploymentListed(deployment, phase))
    return Response.json({ ok: true, featured: null }, { status: 200, headers: harness ? noSniff : edge(noSniff) });
  // The same warm layers as the catalog: a shared snapshot of the verified feed and the edge's long stale window.
  const result = harness ? await publicCauseV2FeaturedDisaster(deployment) : await featuredSnapshot(deployment)();
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok && !result.partial ? catalogEdge(noSniff) : noSniff });
}

/** Home's LIVE strip: `?ids=29,26` (one to eight open causes of this namespace, in Home's order), two gifts each. The web
 *  version's cause popup asks for four of its one cause: `?ids=29&rows=4`. */
export async function causeRecentDonationsGET(request: Request, key: CauseV2RouteKey | "v5") {
  const query = new URL(request.url).searchParams;
  // `at` (ms) only names the moment a new gift was pushed to open Homes, so that read gets its own edge copy, shared by
  // every Home that asks after the same push, instead of one up to 30 s old. It changes nothing in the answer.
  const at = query.getAll("at");
  const rows = query.getAll("rows");
  const ids = [...query.keys()].every(name => name === "ids" || name === "at" || name === "rows") && query.getAll("ids").length === 1
    && at.length <= 1 && at.every(value => /^\d{1,13}$/.test(value))
    && rows.length <= 1 && rows.every(value => value === String(CAUSE_POPUP_ROWS)) ? parseTickerCauseIds(query.get("ids")) : null;
  if (!ids || rows.length && ids.length !== 1) return Response.json({ ok: false, error: "Invalid recent donations request." }, { status: 400, headers: noSniff });
  const deployment = causeDeployment(key);
  if (!deployment) return unpinned(noSniff);
  // The page holds no viewer data (Anonymous unless opted in, no address or owner), so one copy serves everyone. With
  // `rows` each gift comes under its transaction hash, an Anonymous one too (lib/cause-v2-recent-donations.ts).
  const { harness, phase } = await requestPhase();
  if (!(key === "v5" ? causeV5Listing().listed : causeDeploymentListed(deployment, phase)))
    return Response.json({ ok: true, page: { deployment: key, now: "0", causes: [] } }, { status: 200, headers: harness ? noSniff : edge(noSniff) });
  const result = await publicCauseV2TickerPage(ids, deployment, rows.length ? CAUSE_POPUP_ROWS : undefined);
  return result.ok ? Response.json({ ok: true, page: { deployment: key, ...result.page } }, { status: 200, headers: edge(noSniff) })
    : Response.json(result, { status: 503, headers: noSniff });
}
