const KEY = "salapi:recent-send-recipients:v1";
const WALLETS = "salapi:recent-send-recipient-wallets:v1";
const LIMIT = 5;
const USERNAME = /^[a-z0-9_]{3,32}$/;
const WALLET = /^G[A-Z2-7]{55}$/;

function keyFor(owner: string | null | undefined, base = KEY): string | null {
  const normalized = owner?.trim().toLowerCase() ?? "";
  return USERNAME.test(normalized) ? `${base}:${normalized}` : null;
}

export function listRecentSendRecipients(owner: string | null | undefined): string[] {
  const key = keyFor(owner);
  if (!key || typeof window === "undefined") return [];
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((handle): handle is string => typeof handle === "string" && USERNAME.test(handle)))].slice(0, LIMIT);
  } catch { return []; }
}

/** The public wallet each recent recipient resolved to when last sent to, so its permitted photo can be asked for. */
export function listRecentSendRecipientWallets(owner: string | null | undefined): Record<string, string> {
  const key = keyFor(owner, WALLETS);
  if (!key || typeof window === "undefined") return {};
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const recent = new Set(listRecentSendRecipients(owner));
    return Object.fromEntries(Object.entries(value).filter(([handle, wallet]) => recent.has(handle) && typeof wallet === "string" && WALLET.test(wallet)));
  } catch { return {}; }
}

export function rememberRecentSendRecipient(owner: string | null | undefined, recipient: string, wallet?: string | null): void {
  const key = keyFor(owner);
  const handle = recipient.trim().toLowerCase();
  if (!key || !USERNAME.test(handle) || handle === owner?.trim().toLowerCase() || typeof window === "undefined") return;
  const next = [handle, ...listRecentSendRecipients(owner).filter(value => value !== handle)].slice(0, LIMIT);
  try { window.localStorage.setItem(key, JSON.stringify(next)); }
  catch { /* Recent recipients are a convenience; the confirmed transfer remains recorded. */ }
  const walletKey = keyFor(owner, WALLETS);
  if (!walletKey) return;
  try {
    const wallets = listRecentSendRecipientWallets(owner);
    if (wallet && WALLET.test(wallet)) wallets[handle] = wallet;
    window.localStorage.setItem(walletKey, JSON.stringify(Object.fromEntries(Object.entries(wallets).filter(([name]) => next.includes(name)))));
  } catch { /* The photo is optional; initials remain. */ }
}
