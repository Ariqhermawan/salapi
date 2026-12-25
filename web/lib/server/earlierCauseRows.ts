import "server-only";

import type { CauseV2CatalogCause } from "@/lib/cause-v2-catalog";
import { isLocalPreview } from "@/lib/local-preview";
import type { EarlierSavedCauseIds } from "@/lib/saved-causes";
import { projectCauseV1CatalogCause, publicCauseV1Detail, verifiedCauseV1Deployment } from "@/lib/server/causeCampaignV1";
import { projectCauseV2CatalogCause, publicCauseV2Detail, verifiedCauseDeployment } from "@/lib/server/causeCampaignV2";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";

/*
 * A few earlier causes (Cause v1 and Cause v2, XLM) by campaign id, as the Causes catalog's browse scope would list
 * them: the same verified published row, the same on-chain campaign and the same projection, but only these ids.
 * Saved reads this once the USDC catalog is the main list (owner request, 7 Dec 2026), instead of every page of both
 * earlier catalogs, so a saved earlier cause keeps its full card and its page. Public data only: no viewer is read.
 */

export type EarlierCauseSet = { source: "v1" | "v2"; contractId: string; now: string; causes: CauseV2CatalogCause[];
  /** A cause asked for could not be read now, so it is missing here though it may well be listed. */ partial: boolean };
export type EarlierCauseRowsResult = { ok: true; sets: EarlierCauseSet[] } | { ok: false; error: string };

const UNAVAILABLE = { ok: false as const, error: "Earlier causes are unavailable. Refresh and try again." };

const anyUnread = (details: ReadonlyArray<{ ok: boolean; unread?: true }>) => details.some(detail => !detail.ok && !!detail.unread);

/** The browse scope's rule (publicCauseV1Catalog / publicCauseV2Catalog with `browse`): a closed cause that raised
 *  nothing is not listed. Unlisted causes are refused by the detail reads below. */
const browseListed = (campaign: { state: string; total: string }) => campaign.state !== "Closed" || campaign.total !== "0";

async function clock(contractId: string): Promise<string> {
  const now = await readContract(contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("Cause clock is unavailable.");
  return now.toString();
}

/** One registry read per organizer; the wallet stays the identity when it fails. */
async function withUsernames(causes: CauseV2CatalogCause[]): Promise<CauseV2CatalogCause[]> {
  const names = new Map<string, Promise<unknown>>();
  for (const cause of causes) if (!names.has(cause.creatorWallet))
    names.set(cause.creatorWallet, readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(cause.creatorWallet)]).catch(() => null));
  return Promise.all(causes.map(async cause => {
    const username = await names.get(cause.creatorWallet);
    return typeof username === "string" && /^[a-z0-9_]{3,32}$/.test(username) ? { ...cause, creatorUsername: username } : cause;
  }));
}

async function causeV1Rows(ids: string[]): Promise<EarlierCauseSet> {
  const contractId = await verifiedCauseV1Deployment();
  const [now, details, published] = await Promise.all([
    clock(contractId),
    Promise.all(ids.map(id => publicCauseV1Detail(id))),
    readPublishedCausesByCampaign(contractId, ids),
  ]);
  const stored = new Map(published.map(row => [row.campaignId, row]));
  const causes = details.flatMap(detail => {
    if (!detail.ok || detail.contractId !== contractId || !browseListed(detail.campaign)) return [];
    const row = stored.get(detail.campaign.id);
    const cause = row && projectCauseV1CatalogCause(detail.campaign, row, contractId);
    return cause ? [cause] : [];
  });
  return { source: "v1", contractId, now, causes: await withUsernames(causes), partial: anyUnread(details) };
}

async function causeV2Rows(ids: string[]): Promise<EarlierCauseSet> {
  const deployment = causeDeployment("v2");
  const contractId = await verifiedCauseDeployment(deployment);
  const [now, details, published] = await Promise.all([
    clock(contractId),
    Promise.all(ids.map(id => publicCauseV2Detail(id, { deployment }))),
    readPublishedCausesByCampaign(contractId, ids),
  ]);
  const stored = new Map(published.map(row => [row.campaignId, row]));
  const causes = details.flatMap(detail => {
    if (!detail.ok || detail.contractId !== contractId || !browseListed(detail.campaign)) return [];
    const row = stored.get(detail.campaign.id);
    const cause = row && projectCauseV2CatalogCause(detail.campaign, row, contractId);
    return cause ? [cause] : [];
  });
  return { source: "v2", contractId, now, causes: await withUsernames(causes), partial: anyUnread(details) };
}

/** The earlier causes among `ids`, one set per deployment asked. Any deployment that cannot be read fails the whole
 *  answer, so the client falls back to the full catalogs instead of showing a saved cause as gone. */
export async function publicEarlierCauseRows(ids: EarlierSavedCauseIds): Promise<EarlierCauseRowsResult> {
  if (isLocalPreview) return { ok: false, error: "Local preview does not read the Testnet Cause catalog." };
  if (!ids.v1.length && !ids.v2.length) return { ok: true, sets: [] };
  try {
    const sets = await Promise.all([
      ...(ids.v1.length ? [causeV1Rows(ids.v1)] : []),
      ...(ids.v2.length ? [causeV2Rows(ids.v2)] : []),
    ]);
    return { ok: true, sets };
  } catch {
    return UNAVAILABLE;
  }
}
