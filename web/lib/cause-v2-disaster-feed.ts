type CauseCandidate = {
  category: string;
  state: string;
  paused: boolean;
  unlisted: boolean;
  config: { fundingDeadline: string };
};

const ACTIVE_STATES = new Set(["Funding", "Scheduled", "AwaitingProof", "InReview", "Approved"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** `keepRefundable`: an illustrated disaster (lib/disaster-showcase.ts) stays in the Vault while its donors can still take
 *  their money back, so its story does not vanish the day refunds open; the screens then say it is closed. */
export function isActiveDisasterCause(candidate: CauseCandidate, now: bigint, keepRefundable = false) {
  if (candidate.category !== "Disaster relief" || candidate.unlisted || candidate.paused
    || !(ACTIVE_STATES.has(candidate.state) || (keepRefundable && candidate.state === "Refundable"))) return false;
  if (candidate.state === "Funding") {
    try { return BigInt(candidate.config.fundingDeadline) > now; }
    catch { return false; }
  }
  return true;
}

/** A Cause v2-WASM metadata route: the API namespace it was committed under and its draft. */
export type CauseV2MetadataRef = { namespace: "cause-campaign-v2" | "cause-campaign-v3" | "cause-campaign-v4"; draftId: string };

/**
 * Accept only this app's canonical Cause v2-WASM metadata routes (`/api/public/cause-campaign-v2|v3/metadata/<uuid>`),
 * never an arbitrary URL. The caller compares `namespace` with its deployment's `apiNamespace`, so a USDC cause can
 * never pass with an XLM cause's metadata link or the other way round.
 */
export function causeV2DraftIdFromMetadataUri(value: string, expectedOrigin: string): CauseV2MetadataRef | null {
  try {
    const url = new URL(value);
    const expected = new URL(expectedOrigin);
    if (url.origin !== expected.origin || url.protocol !== "https:" || url.username || url.password
      || url.search || url.hash) return null;
    const match = url.pathname.match(/^\/api\/public\/(cause-campaign-v[234])\/metadata\/([^/]+)$/);
    return match && UUID.test(match[2]) ? { namespace: match[1] as CauseV2MetadataRef["namespace"], draftId: match[2] } : null;
  } catch { return null; }
}

export function causeProgressPercent(raisedValue: string, goalValue: string) {
  try {
    const raised = BigInt(raisedValue);
    const goal = BigInt(goalValue);
    if (raised < 0n || goal <= 0n) return 0;
    if (raised >= goal) return 100;
    return Number((raised * 10_000n) / goal) / 100;
  } catch { return 0; }
}
