import { readAccountWallet } from "@/lib/server/accountWallet";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { readDiditKycStatus } from "@/lib/server/diditKyc";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
type ApplicantType = "individual" | "company";
const applicantType = (value: string | null): value is ApplicantType => value === "individual" || value === "company";

/**
 * `{ ok, status }`, one of the five statuses of the identity check, plus `canContinue: true` when the person began and did
 * not finish, so the same link goes on with it (also while `pending`: a company waiting for its other people). Didit is
 * asked first; with `saved=1` only Salapi's own row is read, so a screen can draw at once and refresh after.
 */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const type = query.get("applicantType") ?? query.get("type");
  if (!applicantType(type)) return Response.json({ ok: false, error: "Choose an individual or company verification." }, { status: 400, headers });
  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified") return Response.json({ ok: false, error: "Sign in with a verified account to view verification status." }, { status: 401, headers });
  const wallet = await readAccountWallet();
  if (!wallet.ok || wallet.ownerId !== identity.ownerId)
    return Response.json({ ok: false, error: "Your canonical wallet could not be verified." }, { status: 409, headers });
  const result = await readDiditKycStatus({ ownerId: identity.ownerId, walletAddress: wallet.address, applicantType: type },
    query.get("saved") === "1" ? { ask: "saved" } : {});
  return Response.json(result, { status: result.ok ? 200 : 503, headers });
}
