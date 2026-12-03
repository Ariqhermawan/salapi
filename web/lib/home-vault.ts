const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;

/** The public stroop balance from `/api/public/disaster-vault`, or null when it is not a verified figure. */
export function homeVaultBalance(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  return value.ok === true && typeof value.balance === "string" && AMOUNT.test(value.balance) ? value.balance : null;
}

/** Home's Disaster Vault tile reads the pool with a public GET, beside (not behind) its account Server Action. */
export async function readHomeVaultBalance(signal: AbortSignal): Promise<string | null> {
  const response = await fetch("/api/public/disaster-vault", {
    credentials: "same-origin", cache: "no-store", redirect: "error", headers: { Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!response.ok) return null;
  return homeVaultBalance(await response.json());
}
