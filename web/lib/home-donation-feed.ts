export type HomeDonationFeedStatus = "loading" | "unavailable" | "empty";

export function homeDonationFeedReadStatus(successfulReads: number, totalReads: number): "unavailable" | "empty" {
  return totalReads > 0 && successfulReads === totalReads ? "empty" : "unavailable";
}

export function homeDonationFeedStatus(input: {
  loading: boolean;
  unavailable: boolean;
  campaignCount: number;
  feedReady: boolean;
  feedUnavailable: boolean;
  localPreview: boolean;
}): HomeDonationFeedStatus {
  if (input.loading || (!input.localPreview && !input.unavailable && input.campaignCount > 0 && !input.feedReady)) return "loading";
  if (input.unavailable || input.feedUnavailable) return "unavailable";
  return "empty";
}
