/**
 * Turnkey's signRawPayload returns an ed25519 signature as its r and s halves in hex (docs/noncustodial-wallet/DESIGN.md
 * §3.1). Stellar wants the 64 raw bytes, base64. Null when the halves are not 32 bytes each.
 */
export function turnkeySignatureBase64(r: unknown, s: unknown): string | null {
  if (typeof r !== "string" || typeof s !== "string") return null;
  const half = (value: string) => value.replace(/^0x/i, "").padStart(64, "0");
  const hex = half(r) + half(s);
  return /^[0-9a-f]{128}$/i.test(hex) ? Buffer.from(hex, "hex").toString("base64") : null;
}
