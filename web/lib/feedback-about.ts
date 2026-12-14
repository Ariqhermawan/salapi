import { StrKey } from "@stellar/stellar-sdk";

/** Send feedback's `about`: what the note is about. Only "ngo" or "ngo:<Stellar G address>" (the Vault NGO page's
 *  flag) is kept; anything else is dropped, so no free text from the link reaches the note. */
export function feedbackAbout(value: string | string[] | undefined): string | undefined {
  if (value === "ngo") return value;
  return typeof value === "string" && value.startsWith("ngo:") && StrKey.isValidEd25519PublicKey(value.slice(4)) ? value : undefined;
}
