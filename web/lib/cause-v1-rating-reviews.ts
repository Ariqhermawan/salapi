export type CauseV1RatingReview = {
  id: string;
  by: string;
  stars: number;
  text: string;
  stage: number;
  createdAt: string;
};

export function projectCauseV1RatingReviews(rows: unknown): CauseV1RatingReview[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const row = value as Record<string, unknown>;
    const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? row.payload as Record<string, unknown> : null;
    const id = row.operation_id;
    const stars = payload?.stars;
    const stage = payload?.stage;
    const rawText = payload?.comment;
    const text = typeof rawText === "string" ? rawText.trim() : "";
    const rawHandle = payload?.authorUsername;
    const handle = typeof rawHandle === "string" && /^[a-z0-9_]{3,32}$/.test(rawHandle) ? rawHandle : null;
    const createdAt = row.created_at;
    if (row.status !== "confirmed" || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)
      || !Number.isInteger(stars) || Number(stars) < 1 || Number(stars) > 5
      || !Number.isInteger(stage) || Number(stage) < 0 || Number(stage) > 5
      || typeof rawText !== "string" || rawText.length > 280
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)
      || typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))) return [];
    return [{ id, by: handle ? `@${handle}` : "Anonymous", stars: Number(stars), text, stage: Number(stage) + 1,
      createdAt: new Date(createdAt).toISOString() }];
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
