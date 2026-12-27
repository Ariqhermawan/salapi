import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { StrKey } from "@stellar/stellar-sdk";
import { isLocalPreview } from "@/lib/local-preview";
import { PROTOTYPE_CAUSES } from "@/lib/prototype-causes";
import OrganizerProfileScreen from "@/components/screens/OrganizerProfileScreen";
import { showsAnyCause } from "@/lib/server/causeOrganizer";
import { readPublicAccountPhotos } from "@/lib/server/publicAccountPhoto";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { harnessRolloutPhase } from "@/lib/server/e2eHarness";
import { legacyXlmDonationsOpen } from "@/lib/server/legacyXlmDonations";
import { usdcRolloutPhase } from "@/lib/server/usdcRollout";

export const dynamic = "force-dynamic";

/** The registry's `NotFound` trap: the username is not registered to anyone. */
const NOT_REGISTERED = /Error\(Contract, #3\)/;
/** How long the page waits to learn whether the account has a cause to show; past it, the organizer page shows as before. */
const KIND_WAIT_MS = 1_500;

/** `read`'s answer, or null once KIND_WAIT_MS has passed. */
async function withinWait<T>(read: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([read, new Promise<null>(done => { timer = setTimeout(() => done(null), KIND_WAIT_MS); })]); }
  finally { clearTimeout(timer); }
}

const HANDLE = /^[a-z0-9_]{3,32}$/;
const profileHandle = (raw: string) => raw.trim().toLowerCase();

/** The wallet a @username names, null when it is not registered; throws when the registry did not answer. One read per
 *  request, shared by the page and its share preview. */
const readWallet = cache(async (handle: string): Promise<string | null> => {
  try {
    const resolved: unknown = await readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(handle)]);
    return typeof resolved === "string" && StrKey.isValidEd25519PublicKey(resolved) ? resolved : null;
  } catch (error) {
    if (error instanceof Error && NOT_REGISTERED.test(error.message)) return null;
    throw error;
  }
});
const readMadeCause = cache((wallet: string) => withinWait(showsAnyCause(wallet)));

/** The tab and share preview name the person: @username, what the page shows, and their public photo (256 px, so the
 *  small card) or the logo card. */
export async function generateMetadata({ params }: { params: Promise<{ username: string }> }): Promise<Metadata> {
  const handle = profileHandle((await params).username);
  const wallet = HANDLE.test(handle) ? await readWallet(handle).catch(() => null) : null;
  if (!wallet) return { title: "Organizer profile · Salapi" };
  const [made, photo] = await Promise.all([readMadeCause(wallet),
    readPublicAccountPhotos([wallet]).then(({ photos }) => photos.get(wallet) ?? null, () => null)]);
  const title = `@${handle} · Salapi`;
  const description = made === false ? `@${handle} gives on Salapi, community giving traced on Stellar.`
    : `Causes by @${handle}, with proof and payouts anyone can check on Stellar.`;
  if (!photo) return { title, description };
  const images = [{ url: photo, width: 256, height: 256, alt: `@${handle}` }];
  return { title, description, openGraph: { type: "profile", siteName: "Salapi", images }, twitter: { card: "summary", images } };
}

export default async function OrganizerProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const handle = profileHandle((await params).username);
  if (!HANDLE.test(handle)) notFound();
  if (isLocalPreview && PROTOTYPE_CAUSES.some(cause => cause.organizer === `@${handle}`)) {
    return <OrganizerProfileScreen key={handle} handle={handle} address={null} preview />;
  }
  // An unregistered name is "Organizer not found"; a registry that did not answer says so, so a real organizer never
  // looks unregistered during an outage.
  const wallet = await readWallet(handle).catch(() => undefined);
  if (wallet === undefined) return <OrganizerProfileScreen key={handle} handle={handle} address={null} unavailable />;
  if (wallet === null) notFound();
  // [C17] Once USDC is the default the organizer's earlier D4 causes read Closed while funding (phase only).
  const [phase, made] = await Promise.all([harnessRolloutPhase(), readMadeCause(wallet)]);
  const donationsClosed = !legacyXlmDonationsOpen(phase ?? usdcRolloutPhase());
  // An account with no cause to show opens as a donor profile (board Y7); unknown keeps the organizer page.
  return <OrganizerProfileScreen key={handle} handle={handle} address={wallet} donationsClosed={donationsClosed} donor={made === false} />;
}
