import "server-only";

/*
 * The USDC rollout switch (DESIGN.md §1.2), server-only. It never selects a contract id: it only chooses among the
 * deployments pinned in code (lib/server/causeDeployments.ts, lib/server/vaultDeployments.ts).
 *
 * SALAPI_USDC_ROLLOUT
 * - `off` (default, and any unknown value): XLM exactly as today.
 * - `preview`: USDC only for the Supabase user ids in SALAPI_USDC_ROLLOUT_OWNERS; XLM for everyone else.
 *   On VERCEL_ENV=production an empty owners list resolves to `off` at runtime (fail closed, no build-time throw).
 * - `default`: USDC for everyone; Cause v2 and the `legacy-v4` vault become archives.
 *
 * [C8] Anything under app/api/public/**, or cached at the edge, depends only on usdcRolloutPhase() and
 * usdcListedPublicly(), never on usdcForUser(): a CDN copy is shared by every visitor.
 */

export type UsdcRolloutPhase = "off" | "preview" | "default";

/** The preview owners, trimmed and de-duplicated; blanks are ignored. */
export function usdcRolloutOwners(): ReadonlySet<string> {
  const raw = process.env.SALAPI_USDC_ROLLOUT_OWNERS ?? "";
  return new Set(raw.split(",").map(value => value.trim()).filter(Boolean));
}

export function usdcRolloutPhase(): UsdcRolloutPhase {
  const setting = process.env.SALAPI_USDC_ROLLOUT?.trim();
  if (setting === "default") return "default";
  if (setting === "preview")
    return process.env.VERCEL_ENV === "production" && usdcRolloutOwners().size === 0 ? "off" : "preview";
  return "off";
}

/**
 * Whether this signed-in user's new causes, Contribute and Send use USDC. A guest (null) only in `default`. `phase` is
 * the switch by default; only the dev/CI E2E harness passes another (lib/server/e2eHarness.ts, [C21]).
 */
export function usdcForUser(userId: string | null, phase: UsdcRolloutPhase = usdcRolloutPhase()): boolean {
  if (phase === "default") return true;
  return phase === "preview" && typeof userId === "string" && userId.length > 0 && usdcRolloutOwners().has(userId);
}

/** Whether public lists (catalog, Home, ticker, landing) include the USDC deployments. Phase only. */
export function usdcListedPublicly(phase: UsdcRolloutPhase = usdcRolloutPhase()): boolean {
  return phase === "default";
}
