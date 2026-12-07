import { disasterV4PartnerAssignment } from "@/app/disaster-v4-actions";

export const dynamic = "force-dynamic";
// The assignment is public on-chain state, but the answer names the viewer's own wallet (and, on the USDC vault, its
// USDC line): private to the cookie, never stored by a browser or the edge.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** The Disaster Vault's running response's partner assignment as a GET, so the vault page reads it beside its pool
 *  (a Server Action, and Server Actions run one at a time) instead of after it. Same read as the Server Action. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const vault = params.getAll("vault"), ref = params.getAll("ref");
  if ([...params.keys()].some(key => key !== "vault" && key !== "ref") || vault.length !== 1 || ref.length !== 1)
    return Response.json({ ok: false, error: "Enter a valid disaster reference." }, { status: 400, headers });
  try { return Response.json(await disasterV4PartnerAssignment(ref[0], vault[0]), { headers }); }
  catch { return Response.json({ ok: false, error: "Partner assignments unavailable" }, { status: 503, headers }); }
}
