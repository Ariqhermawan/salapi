import { notFound } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import OrganizerProfileScreen from "@/components/screens/OrganizerProfileScreen";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { legacyXlmDonationsOpen } from "@/lib/server/legacyXlmDonations";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";

export const dynamic = "force-dynamic";
export const metadata = { title: "Organizer profile · Salapi" };

/** The registry's `NotFound` trap: the username is not registered to anyone. */
const NOT_REGISTERED = /Error\(Contract, #3\)/;

export default async function OrganizerProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username: raw } = await params;
  const handle = raw.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,32}$/.test(handle)) notFound();
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.organizer === `@${handle}`)) {
    return <OrganizerProfileScreen key={handle} handle={handle} address={null} preview />;
  }
  let resolved: unknown = null;
  let unavailable = false;
  try {
    resolved = await readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(handle)]);
  } catch (error) {
    // An unregistered name is "Organizer not found"; a registry that did not answer says so, so a real organizer
    // never looks unregistered during an outage.
    if (!(error instanceof Error && NOT_REGISTERED.test(error.message))) unavailable = true;
  }
  if (unavailable) return <OrganizerProfileScreen key={handle} handle={handle} address={null} unavailable />;
  if (typeof resolved !== "string" || !StrKey.isValidEd25519PublicKey(resolved)) notFound();
  // [C17] Once USDC is the default the organizer's earlier D4 causes read Closed while funding (phase only).
  const donationsClosed = !legacyXlmDonationsOpen((await harnessRolloutPhase()) ?? usdcRolloutPhase());
  return <OrganizerProfileScreen key={handle} handle={handle} address={resolved} donationsClosed={donationsClosed} />;
}
