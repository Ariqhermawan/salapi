"use server";

import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { normalizedUsername } from "@/lib/username-onboarding";

/** Read only: is this name free on the username registry? Only the registry's NotFound proves "available".
 *  No auth, wallet or write; the claim itself checks again on chain. */
export async function checkUsernameAvailability(input: unknown): Promise<"available" | "taken" | "invalid" | "unavailable"> {
  const name = normalizedUsername(input);
  if (!name) return "invalid";
  if (isLocalPreview) return "unavailable";
  try {
    const address = await readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(name)]);
    return typeof address === "string" && StrKey.isValidEd25519PublicKey(address) ? "taken" : "unavailable";
  } catch (error) {
    return error instanceof Error && /Error\(Contract, #3\)/.test(error.message) ? "available" : "unavailable";
  }
}
