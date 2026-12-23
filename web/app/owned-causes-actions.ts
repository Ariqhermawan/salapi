"use server";

import { causeV1ReadOwnedCauses } from "./cause-v1-actions";
import { causeV2ReadOwnedCauses } from "./cause-v2-actions";
import { causeV5OwnedCauses } from "./cause-v5-actions";
import { causeRouteId } from "@/lib/cause-deployment";
import { causeV2Claimable, causeV2FeeStage } from "@/lib/cause-v2-manage";
import type { OrganizerActivityItem } from "@/lib/organizer-activity";
import type { OwnedCauseReads } from "@/lib/owned-causes";
import { causeDeployment } from "@/lib/server/causeDeployments";
import { readPublishedCausesByCampaign } from "@/lib/server/causeV1Drafts";
import { causeV5Activity } from "@/lib/server/causeV5News";
import { readOrganizerCause } from "@/lib/server/causeV5Views";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/** The cover photo of each cause on one contract's page, by route id: from the published row its campaign names by hash. */
async function covers(key: "v1" | "v2" | "v3" | "v4", page: OwnedCauseReads["v1"] | OwnedCauseReads["v2"]): Promise<Array<[string, string]>> {
  const contractId = causeDeployment(key)?.contractId;
  if (!page?.ok || !page.causes.length || !contractId) return [];
  const rows = await readPublishedCausesByCampaign(contractId, page.causes.map(cause => cause.id));
  return page.causes.flatMap(cause => {
    const row = rows.find(({ campaignId, metadataHash }) => campaignId === cause.id && metadataHash === cause.metadataHash);
    const cover = row?.media.find(file => file.type === "image" && file.cover) ?? row?.media.find(file => file.type === "image");
    return cover ? [[causeRouteId(key, cause.id), cover.url]] : [];
  });
}

const REPORT_ROWS = 500;
/** Which of these pages' causes have money to claim and a report the team has not closed: it holds that claim (claimHold,
 *  app/cause-v2-actions.ts). Null when it could not be read, and then no card says the money is ready. */
async function reported(pages: OwnedCauseReads): Promise<string[] | null> {
  const ids = (["v2", "v3", "v4"] as const).flatMap(key => { const page = pages[key];
    return page?.ok ? page.causes.filter(cause => causeV2Claimable(cause) || causeV2FeeStage(cause) >= 0).map(cause => causeRouteId(key, cause.id)) : []; });
  if (!ids.length) return [];
  const { data, error } = await createSupabaseAdmin().from("cause_reports").select("cause_id").in("cause_id", ids).in("status", ["received", "under_review"])
    .limit(REPORT_ROWS).abortSignal(AbortSignal.timeout(3_000));
  if (error || !Array.isArray(data) || data.length >= REPORT_ROWS) return null;
  return [...new Set(data.map(row => String(row.cause_id)))];
}

/**
 * "Your causes" reads five histories (Cause v1, Cause v2 XLM, the two USDC deployments, Cause v5). Server Actions run one
 * at a time on the client, so separate calls waited for each other, one after another (perf round 4: /manage 3.7 s). Here
 * the reads start together on the server in ONE call. A null cursor skips that history (no older page left); Cause v5
 * has no pages, so any other value reads all of it. Each read keeps its own guards and its own result; nothing is
 * merged or cached here (lib/owned-causes.ts makes the one list). A photo that cannot be read is only missing.
 */
export async function readOwnedCausePages(v1Before: unknown, v2Before: unknown, v3Before: unknown, v4Before: unknown = null,
  v5Before: unknown = null): Promise<OwnedCauseReads> {
  const [v1, v2, v3, v4, v5] = await Promise.all([
    v1Before === null ? null : causeV1ReadOwnedCauses(v1Before),
    v2Before === null ? null : causeV2ReadOwnedCauses(v2Before),
    v3Before === null ? null : causeV2ReadOwnedCauses(v3Before, "v3"),
    v4Before === null ? null : causeV2ReadOwnedCauses(v4Before, "v4"),
    v5Before === null ? null : causeV5OwnedCauses(),
  ]);
  const read = { v1, v2, v3, v4, v5, photos: {}, reported: null };
  const [held, ...photos] = await Promise.all([reported(read).catch(() => null), ...[covers("v1", v1), covers("v2", v2), covers("v3", v3), covers("v4", v4)].map(cover => cover.catch(() => []))]);
  return { ...read, photos: Object.fromEntries(photos.flat()), reported: held };
}

/** The withdrawals and photos of the signed-in organizer's own Cause v5, newest first; null when they could not be read. */
export async function readOwnedCauseHistory(routeId: unknown): Promise<OrganizerActivityItem[] | null> {
  try { return (await causeV5Activity(await readOrganizerCause(routeId))).sort((a, b) => b.at.localeCompare(a.at)); }
  catch { return null; }
}
