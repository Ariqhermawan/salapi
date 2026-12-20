"use server";

import { causeV1ReadOwnedCauses } from "./cause-v1-actions";
import { causeV2ReadOwnedCauses } from "./cause-v2-actions";

type V1Page = Awaited<ReturnType<typeof causeV1ReadOwnedCauses>>;
type V2Page = Awaited<ReturnType<typeof causeV2ReadOwnedCauses>>;

/**
 * "Your causes" reads four histories (Cause v1, Cause v2 XLM, the two USDC deployments). Server Actions run one at a time
 * on the client, so three separate calls waited for each other, one after another (perf round 4: /manage 3.7 s). Here
 * the three reads start together on the server in ONE call. A null cursor skips that history (no older page left).
 * Each read keeps its own guards and its own result; nothing is merged or cached.
 */
export async function readOwnedCausePages(v1Before: unknown, v2Before: unknown, v3Before: unknown, v4Before: unknown = null): Promise<{
  v1: V1Page | null; v2: V2Page | null; v3: V2Page | null; v4: V2Page | null;
}> {
  const [v1, v2, v3, v4] = await Promise.all([
    v1Before === null ? null : causeV1ReadOwnedCauses(v1Before),
    v2Before === null ? null : causeV2ReadOwnedCauses(v2Before),
    v3Before === null ? null : causeV2ReadOwnedCauses(v3Before, "v3"),
    v4Before === null ? null : causeV2ReadOwnedCauses(v4Before, "v4"),
  ]);
  return { v1, v2, v3, v4 };
}
