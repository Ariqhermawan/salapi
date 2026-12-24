import type { CauseV1Campaign } from "./cause-campaign-v1";

export function causeV1ProgressPercent(raised: string, goal: string) {
  const target = BigInt(goal);
  if (target <= 0n) return 0;
  return Math.min(100, Number((BigInt(raised) * 10_000n) / target) / 100);
}

export function causeV1RatingTotals(campaign: Pick<CauseV1Campaign, "stages">) {
  return campaign.stages.reduce((total, stage) => ({
    count: total.count + stage.ratingsCount,
    sum: total.sum + stage.ratingsSum,
  }), { count: 0, sum: 0 });
}

export function causeV1RatingAverage(count: number, sum: number) {
  return count > 0 ? (sum / count).toFixed(1) : null;
}

export function causeV1StatusLabel(campaign: CauseV1Campaign) {
  if (campaign.paused && campaign.state === "Funding") return "Paused";
  switch (campaign.state) {
    case "AwaitingProof": return "Awaiting proof";
    case "InReview": return "In review";
    case "Approved": return "Proof approved";
    case "Refundable": return "Refunds open";
    default: return campaign.state;
  }
}

export function causeV1IsFinished(campaign: CauseV1Campaign) {
  return campaign.state !== "Funding";
}
