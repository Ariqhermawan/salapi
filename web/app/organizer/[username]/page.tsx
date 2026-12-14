import { notFound } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import OrganizerProfileScreen from "@/components/screens/OrganizerProfileScreen";
import { createdAnyCause } from "@/lib/server/causeOrganizer";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { legacyXlmDonationsOpen } from "@/lib/server/legacyXlmDonations";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";

export const dynamic = "force-dynamic";
export const metadata = { title: "Organizer profile · Salapi" };

/** The registry's `NotFound` trap: the username is not registered to anyone. */
const NOT_REGISTERED = /Error\(Contract, #3\)/;
/** How long the page waits to learn whether the account made a cause; past it, the organizer page shows as before. */
const KIND_WAIT_MS = 1_500;

/** `read`'s answer, or null once KIND_WAIT_MS has passed. */
async function withinWait<T>(read: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([read, new Promise<null>(done => { timer = setTimeout(() => done(null), KIND_WAIT_MS); })]); }
  finally { clearTimeout(timer); }
}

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
  const wallet = resolved;
  // [C17] Once USDC is the default the organizer's earlier D4 causes read Closed while funding (phase only).
  const [phase, made] = await Promise.all([harnessRolloutPhase(), withinWait(createdAnyCause(wallet))]);
  const donationsClosed = !legacyXlmDonationsOpen(phase ?? usdcRolloutPhase());
  // An account that never made a cause opens as a donor profile (board Y7); unknown keeps the organizer page.
  return <OrganizerProfileScreen key={handle} handle={handle} address={wallet} donationsClosed={donationsClosed} donor={made === false} />;
}
