type CauseCandidate = {
  category: string;
  state: string;
  paused: boolean;
  unlisted: boolean;
  config: { fundingDeadline: string };
};

const ACTIVE_STATES = new Set(["Funding", "Scheduled", "AwaitingProof", "InReview", "Approved"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isActiveDisasterCause(candidate: CauseCandidate, now: bigint) {
  if (candidate.category !== "Disaster relief" || candidate.unlisted || candidate.paused
    || !ACTIVE_STATES.has(candidate.state)) return false;
  if (candidate.state === "Funding") {
    try { return BigInt(candidate.config.fundingDeadline) > now; }
    catch { return false; }
  }
  return true;
}

/** Accept only this app's canonical v2 metadata route, never an arbitrary URL. */
export function causeV2DraftIdFromMetadataUri(value: string, expectedOrigin: string) {
  try {
    const url = new URL(value);
    const expected = new URL(expectedOrigin);
    if (url.origin !== expected.origin || url.protocol !== "https:" || url.username || url.password
      || url.search || url.hash) return null;
    const match = url.pathname.match(/^\/api\/public\/cause-campaign-v2\/metadata\/([^/]+)$/);
    return match && UUID.test(match[1]) ? match[1] : null;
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
