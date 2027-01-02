import { readDisasterV4Events } from "@/lib/server/disasterV4Events";
import { vaultShown } from "@/lib/server/vaultShown";
import { isVaultKey } from "@/lib/vault-key";
import { VAULT_CLOSED } from "@/lib/vault-usdc";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
// Browsers always ask again (no-store); Vercel's edge may answer from a copy up to 10 s old (30 s while it refreshes).
// The feed is the vault's public on-chain events (and its contributors' public @usernames and photos), the same for
// every viewer, and it never decides money: contract and proposal state stay authoritative.
const edge = { ...headers, "Vercel-CDN-Cache-Control": "max-age=10, stale-while-revalidate=20" };

/**
 * The Disaster Vault's recent events as a GET (perf round 3). It was a Server Action, and a page's Server Actions run
 * one at a time, so the Activity tab's feed waited for the pool read (`disasterV4State`) to finish first. As a GET it
 * starts beside the pool read, and the edge answers repeat opens. Same read as the Server Action; no session, no viewer.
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
    const result = await readDisasterV4Events(vault[0], at.length ? Number(at[0]) : 0);
    return Response.json(result, { status: result.ok ? 200 : 503, headers: result.ok ? edge : headers });
  } catch {
    return Response.json({ ok: false, error: "The Vault's latest activity could not be loaded. Try again in a moment." }, { status: 503, headers });
  }
}
