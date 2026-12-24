import { isPasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { PasskeyProblem } from "@/lib/passkey-sign";
import { passkeyWalletOrigins } from "@/lib/passkey-wallet";

// What the wallet origin's two pages (components/passkey-wallet) share: calls to salapi.app's /api/passkey-wallet with
// the salapi.app session, and the passkey made on this device but not linked yet.

const READ_MS = 8_000, WRITE_MS = 60_000;

/** One step, or a PasskeyProblem with the reason: the server's, or "unavailable" when no answer came. A lost answer is
 *  settled by reading the status again, never by assuming. */
export async function passkeyStep<T>(step: string, input: { body?: Record<string, unknown>; id?: string } = {}): Promise<T> {
  const query = new URLSearchParams({ step, ...(input.id ? { id: input.id } : {}) });
  const answer = await fetch(`${passkeyWalletOrigins().app}/api/passkey-wallet?${query}`, {
    credentials: "include", cache: "no-store", signal: AbortSignal.timeout(input.body ? WRITE_MS : READ_MS),
    ...(input.body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.body) } : {}),
  }).then(response => response.json() as Promise<{ ok?: boolean; issue?: unknown }>).catch(() => null);
  if (!answer?.ok) throw new PasskeyProblem(isPasskeyIssue(answer?.issue) ? answer.issue : "unavailable");
  return answer as T;
}

/** Two public identifiers, not a secret: the key's address and the Turnkey organization that holds it. Kept per wallet
 *  until it is linked, so a page opened again asks for the passkey that exists instead of making a second one. */
export type PasskeyKey = { key: string; subOrgId: string };
const MADE = "salapi-passkey-made.v1";
export function madePasskey(wallet: string): PasskeyKey | null {
  try {
    const saved = JSON.parse(localStorage.getItem(MADE) ?? "null") as (PasskeyKey & { wallet?: string }) | null;
    return saved?.wallet === wallet && typeof saved.key === "string" && typeof saved.subOrgId === "string"
      ? { key: saved.key, subOrgId: saved.subOrgId } : null;
  } catch { return null; }
}
export function rememberPasskey(wallet: string, made: PasskeyKey | null): void {
  try { if (made) localStorage.setItem(MADE, JSON.stringify({ wallet, ...made })); else localStorage.removeItem(MADE); }
  catch { /* A private window: the page still has it until it closes, and "I already made one here" finds it again. */ }
}
