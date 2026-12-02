export type RatingTotals = { count: number; sum: number };

export function organizerRating(totals: Iterable<RatingTotals | undefined>) {
  let count = 0;
  let sum = 0;
  for (const rating of totals) {
    if (!rating) continue;
    count += rating.count;
    sum += rating.sum;
  }
  return { count, figure: count > 0 ? (sum / count).toFixed(1) : null };
}
