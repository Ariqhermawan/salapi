"use server";

import { causeV1ReadOwnedCauses } from "./cause-v1-actions";
import { causeV2ReadOwnedCauses } from "./cause-v2-actions";
import { causeV5OwnedCauses } from "./cause-v5-actions";
import type { OwnedCauseReads } from "@/lib/owned-causes";

/**
 * "Your causes" reads five histories (Cause v1, Cause v2 XLM, the two USDC deployments, Cause v5). Server Actions run one
 * at a time on the client, so separate calls waited for each other, one after another (perf round 4: /manage 3.7 s). Here
 * the reads start together on the server in ONE call. A null cursor skips that history (no older page left); Cause v5
 * has no pages, so any other value reads all of it. Each read keeps its own guards and its own result; nothing is
 * merged or cached here (lib/owned-causes.ts makes the one list).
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
  return { v1, v2, v3, v4, v5 };
}
