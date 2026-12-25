// The review of a USDC withdrawal that was confirmed and has no definite answer yet, kept on this device so that closing,
// a reload, the full page or another tab finds it again (Send keeps its own: SendScreen UNRESOLVED_SEND_KEY). Never a
// receipt: what became of it is always asked from the server (checkWalletUsdcWithdrawal), which also refuses a second
// withdrawal when this is lost. No amount, address or identity is kept.
const KEY = "salapi:testnet:unresolved-withdrawal:v1";

export function keptWithdrawal(): string | null {
  try { const id = localStorage.getItem(KEY); return id && /^[0-9a-f-]{36}$/i.test(id) ? id : null; } catch { return null; }
}

export function keepWithdrawal(id: string | null) {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* The server still finds it. */ }
}
