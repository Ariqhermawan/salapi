import { readDisasterV4PublicBalance } from "@/lib/server/disasterV4Pool";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { vaultShown } from "@/lib/server/vaultShown";
import { VAULT_CLOSED } from "@/lib/vault-usdc";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes).
// Home shows this figure as "≈ value" on the Vault tile; the Vault screen itself reads the pool fresh.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/**
 * The Disaster Vault pool's public balance and its asset, for Home's tile: a GET beside Home's account reads, not queued
 * behind them. [C8] Phase only (CB76 until the USDC catalog is listed); a dev/CI harness phase [C21] is never offered to
 * the edge cache.
 */
export async function GET(request: Request) {
  // Off with the Vault (lib/vault-key.ts): nothing is read.
  if (!await vaultShown()) return Response.json({ ok: false, error: VAULT_CLOSED }, { status: 404, headers });
  // `at=<ms>`: Home's read after a confirmed gift (lib/ui/useLiveGiftAt.ts), its own edge entry, so it is never older.
  const query = new URL(request.url).searchParams, at = query.get("at");
  if (query.size > (at === null ? 0 : 1) || (at !== null && !/^\d{1,13}$/.test(at)))
    return Response.json({ ok: false }, { status: 400, headers });
  const harness = await harnessRolloutPhase();
  const result = await readDisasterV4PublicBalance(harness ?? undefined);
  return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok && !harness ? edge : headers });
}
