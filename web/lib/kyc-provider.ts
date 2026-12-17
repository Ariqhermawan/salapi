/**
 * Which identity provider runs the KYC check. Sumsub unless `NEXT_PUBLIC_KYC_PROVIDER=didit` is set, so an environment
 * without the flag (Production today) keeps the Sumsub flow unchanged. Read on both server and client; Next inlines it.
 */
export type KycProvider = "sumsub" | "didit";

function configuredProvider(): string | undefined {
  try { return process.env.NEXT_PUBLIC_KYC_PROVIDER; } catch { return undefined; }
}

export function kycProvider(value: string | undefined = configuredProvider()): KycProvider {
  return value === "didit" ? "didit" : "sumsub";
}

/** The status route the screens read for one applicant type. */
export function kycStatusPath(applicantType: "individual" | "company", provider: KycProvider = kycProvider()): string {
  return `/api/verification/${provider}/status?applicantType=${applicantType}`;
}
