import { readAccountWallet } from "@/lib/server/accountWallet";
import { resolveCirclesSignupIdentity } from "@/lib/server/circlesSignup";
import { readSumsubStatus, type SumsubApplicantType } from "@/lib/server/sumsub";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
const applicantType = (value: string | null): value is SumsubApplicantType => value === "individual" || value === "company";

export async function GET(request: Request) {
  const type = new URL(request.url).searchParams.get("applicantType");
  if (!applicantType(type)) return Response.json({ ok: false, error: "Choose an individual or company verification." }, { status: 400, headers });
  const identity = await resolveCirclesSignupIdentity();
  if (identity.status !== "verified") return Response.json({ ok: false, error: "Sign in with a verified account to view verification status." }, { status: 401, headers });
  const wallet = await readAccountWallet();
  if (!wallet.ok || wallet.ownerId !== identity.ownerId)
    return Response.json({ ok: false, error: "Your canonical wallet could not be verified." }, { status: 409, headers });
  const result = await readSumsubStatus({ ownerId: identity.ownerId, walletAddress: wallet.address, applicantType: type });
  return Response.json(result, { status: result.ok ? 200 : 503, headers });
}
