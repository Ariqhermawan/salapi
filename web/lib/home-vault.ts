const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;

/** The pool figure Home's tile shows, in its vault's asset (an answer without one is the XLM vault, as before PR-10). */
export type HomeVaultFigure = { balance: string; asset: "XLM" | "USDC" };

/** The public balance in units from `/api/public/disaster-vault`, or null when it is not a verified figure. */
export function homeVaultBalance(body: unknown): string | null {
  return homeVaultFigure(body)?.balance ?? null;
}

/** The public balance and its asset from `/api/public/disaster-vault`, or null when it is not a verified figure. */
export function homeVaultFigure(body: unknown): HomeVaultFigure | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  if (value.ok !== true || typeof value.balance !== "string" || !AMOUNT.test(value.balance)) return null;
  if (value.asset !== undefined && value.asset !== "XLM" && value.asset !== "USDC") return null;
  return { balance: value.balance, asset: value.asset === "USDC" ? "USDC" : "XLM" };
}

/** Home's Disaster Vault tile reads the pool with a public GET, beside (not behind) its account Server Action. */
export async function readHomeVaultBalance(signal: AbortSignal, at = ""): Promise<HomeVaultFigure | null> {
  const response = await fetch(`/api/public/disaster-vault${/^\d{1,13}$/.test(at) ? `?at=${at}` : ""}`, {
    credentials: "same-origin", cache: "no-store", redirect: "error", headers: { Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  });
  if (!response.ok) return null;
  return homeVaultFigure(await response.json());
}
