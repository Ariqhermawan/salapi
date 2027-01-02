import { readVaultMonthsFeed } from "@/lib/server/vaultLedger";
import { vaultShown } from "@/lib/server/vaultShown";
import { isVaultKey } from "@/lib/vault-key";
import { VAULT_CLOSED } from "@/lib/vault-usdc";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// As the events feed: browsers always ask again, Vercel's edge may answer from a copy up to 10 s old (30 s while it
// refreshes). Public on-chain totals and opted-in @usernames only, the same for every viewer; never decides money.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/**
 * The Disaster Vault's "collected in <month>" totals (current WIB month first, then up to 23 past months) and the 1%
 * Cause fees on their way to it. Its own GET beside /api/public/disaster-vault/events, so the feed never waits for the
 * stored history or the Cause reads, and a failure here never blanks the feed.
 */
export async function GET(request: Request) {
  // Off with the Vault (lib/vault-key.ts): nothing is read.
  if (!await vaultShown()) return Response.json({ ok: false, error: VAULT_CLOSED }, { status: 404, headers });
  // `at=<ms>`: the Vault's read after a confirmed gift (TransparencyScreen's live mark), its own edge entry, so it is
  // never an older copy, and never answered from an RPC scan that started before it (readDisasterV4Activity). Nothing
  // else is accepted.
  const params = new URL(request.url).searchParams;
  const vault = params.getAll("vault"), at = params.getAll("at");
  if ([...params.keys()].some(key => key !== "vault" && key !== "at") || vault.length !== 1 || !isVaultKey(vault[0])
    || at.length > 1 || (at.length === 1 && !/^\d{1,13}$/.test(at[0])))
    return Response.json({ ok: false, error: "Choose which Disaster Vault to use, then try again." }, { status: 400, headers });
  try {
    const result = await readVaultMonthsFeed(vault[0], at.length ? Number(at[0]) : 0);
    // A partial answer (a side unread, figures may be low) is never kept at the edge for the next visitor.
    return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok && !result.partial ? edge : headers });
  } catch {
    return Response.json({ ok: false, error: "Monthly totals are unavailable. Contract state remains authoritative." }, { status: 503, headers });
  }
}
