import "server-only";

import type { SendAsset } from "@/lib/send-asset";
import type { UsdcRecipientLine } from "@/lib/usdc-spend-check";
import { readAccountWallet } from "@/lib/server/accountWallet";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { usdcForUser, usdcRolloutPhase, type UsdcRolloutPhase } from "@/lib/server/usdcRollout";
import { readTestnetAccount, testnetUsdcBalance, usdcLineHeadroomUnits } from "@/lib/server/usdcWallet";

/*
 * Username Send under the USDC rollout (DESIGN.md §1.2, §2 PR-11). The rollout switch decides the asset per signed-in
 * user: with SALAPI_USDC_ROLLOUT unset (`off`) every Send is Testnet XLM exactly as before, and this module reads
 * nothing for it. Send is a server action and a dynamic page, never a public or edge-cached response ([C8]).
 */

/** The asset this user's new Sends move: USDC only for a preview owner, or for everyone in `default`. */
export function sendAssetForUser(ownerId: string | null, phase: UsdcRolloutPhase = usdcRolloutPhase()): SendAsset {
  return usdcForUser(ownerId, phase) ? "USDC" : "XLM";
}

/**
 * The asset the /send page renders for the signed-in viewer. `off` (Production today) answers XLM without any read, and
 * `default` answers USDC for everyone; only `preview` reads the session to find the owner. The dev/CI harness phase
 * cookie ([C21]) can stand in for the switch on development and CI servers only.
 */
export async function viewerSendAsset(): Promise<SendAsset> {
  const phase = (await harnessRolloutPhase()) ?? usdcRolloutPhase();
  if (phase === "off") return "XLM";
  if (phase === "default") return sendAssetForUser(null, phase);
  const account = await readAccountWallet();
  return sendAssetForUser("ownerId" in account && typeof account.ownerId === "string" ? account.ownerId : null, phase);
}

/**
 * The recipient's Circle USDC line from Horizon, read before a USDC transfer is simulated and again after one fails:
 * `{ trustline, authorized, headroomUnits }`, or null when Horizon answers 404 because the account never existed on chain
 * ([C26]: "can't receive USDC yet"). `headroomUnits` is the room left under the line's limit (usdcLineHeadroomUnits), so
 * a full line is answered "their USDC limit is full"; null when there is no line or the limit is not reported.
 * Throws when the account cannot be read, so an outage is never mistaken for "no trustline".
 */
export async function readUsdcRecipientLine(address: string): Promise<UsdcRecipientLine> {
  const account = await readTestnetAccount(address);
  if (account === null) return null;
  const line = testnetUsdcBalance(account);
  const headroom = line.trustline ? usdcLineHeadroomUnits(line) : null;
  return { trustline: line.trustline, authorized: line.authorized, headroomUnits: headroom === null ? null : headroom.toString() };
}
