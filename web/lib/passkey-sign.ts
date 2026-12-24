import { hash } from "@stellar/stellar-sdk/base";
import type { PasskeyIssue } from "@/lib/i18n/passkey-wallet";
import { turnkeySignatureBase64 } from "@/lib/passkey-wallet";

// One signature by the owner's Turnkey key K, asked of the passkey itself. Turnkey takes a request whose body the passkey
// has approved: the WebAuthn challenge is the body's sha256, and the answer goes in the X-Stamp-Webauthn header (what
// Turnkey's own kit sends). No Turnkey session and none of its kit here: one prompt and one request, and nothing that
// could sign stays in the browser. The relying party is this page's own host, wallet.salapi.app.

const TURNKEY = "https://api.turnkey.com/public/v1/submit/sign_raw_payload";
const encode = (text: string) => new TextEncoder().encode(text);

export class PasskeyProblem extends Error {
  readonly issue: PasskeyIssue;
  constructor(issue: PasskeyIssue) { super(issue); this.issue = issue; }
}

export const hexOf = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
const base64url = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The passkey's approval of one request body. Called in the tap: hash() is synchronous, so the prompt still belongs to it. */
async function stamp(body: string): Promise<string> {
  if (typeof PublicKeyCredential === "undefined" || !navigator.credentials) throw new PasskeyProblem("passkey_unsupported");
  let credential: Credential | null = null;
  try {
    credential = await navigator.credentials.get({ publicKey: {
      challenge: encode(hexOf(hash(body))), rpId: window.location.hostname, timeout: 300_000, userVerification: "preferred",
    } });
  } catch (error) {
    // NotAllowedError is a closed prompt, a refused fingerprint and "no passkey here" alike: browsers don't say which.
    throw new PasskeyProblem(error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError") ? "passkey_cancelled" : "passkey_unsupported");
  }
  if (!credential) throw new PasskeyProblem("passkey_cancelled");
  const { rawId, response } = credential as PublicKeyCredential & { response: AuthenticatorAssertionResponse };
  return JSON.stringify({ authenticatorData: base64url(response.authenticatorData), clientDataJson: base64url(response.clientDataJSON),
    credentialId: base64url(rawId), signature: base64url(response.signature) });
}

/** K's signature over a 32-byte hash (hex), as Stellar's base64. The server checks it against what was reviewed. */
export async function signWithPasskey(input: { key: string; subOrgId: string; hex: string }): Promise<string> {
  const body = JSON.stringify({ type: "ACTIVITY_TYPE_SIGN_RAW_PAYLOAD_V2", timestampMs: String(Date.now()), organizationId: input.subOrgId,
    parameters: { signWith: input.key, payload: input.hex, encoding: "PAYLOAD_ENCODING_HEXADECIMAL", hashFunction: "HASH_FUNCTION_NOT_APPLICABLE" } });
  const header = await stamp(body);
  let response: Response, answer: { message?: unknown; activity?: { status?: string; result?: { signRawPayloadResult?: { r?: unknown; s?: unknown } } } } | null;
  try {
    response = await fetch(TURNKEY, { method: "POST", body, headers: { "Content-Type": "application/json", "X-Stamp-Webauthn": header },
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
    answer = await response.json();
  } catch { throw new PasskeyProblem("passkey_unavailable"); }
  if (!response.ok) {
    if (/quota/i.test(String(answer?.message ?? ""))) throw new PasskeyProblem("passkey_quota");
    // Unauthenticated: the passkey is not one of this organization's.
    throw new PasskeyProblem([401, 403, 404].includes(response.status) ? "wrong_passkey" : "passkey_unavailable");
  }
  const result = answer?.activity?.status === "ACTIVITY_STATUS_COMPLETED" ? answer.activity.result?.signRawPayloadResult : undefined;
  const signature = turnkeySignatureBase64(result?.r, result?.s);
  if (!signature) throw new PasskeyProblem("passkey_unavailable");
  return signature;
}
