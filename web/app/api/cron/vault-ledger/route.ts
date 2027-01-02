// Disaster Vault monthly ledger (see lib/server/vaultLedger.ts), triggered once a day (01:40 WIB) by Vercel Cron (web/vercel.json),
// which sends the CRON_SECRET bearer itself; .github/workflows/vault-ledger.yml is the manual fallback.
import { timingSafeEqual } from "node:crypto";
import { recordAllVaultLedgers } from "@/lib/server/vaultLedger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return Response.json({ ok: false, error: "Vault ledger scheduler is not configured." }, { status: 503, headers });
  const actual = Buffer.from(request.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (new URL(request.url).search || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({ ok: false, error: "Unauthorized." }, { status: 401, headers });
  const vaults = await recordAllVaultLedgers();
  const ok = vaults.length > 0 && vaults.every(vault => vault.ok);
  return Response.json({ ok, vaults }, { status: ok ? 200 : 503, headers });
}
