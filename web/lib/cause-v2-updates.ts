/** Organizer Updates on a Cause v2 (v4.2 source PostUpdate32f: title up to 60, body up to 500 characters). */
export const CAUSE_V2_UPDATE_TITLE_MAX = 60;
export const CAUSE_V2_UPDATE_BODY_MAX = 500;

/** Trimmed title and body inside the source limits (the table allows more, the screen asks for these). */
export function checkedCauseV2UpdateText(titleValue: unknown, bodyValue: unknown) {
  if (typeof titleValue !== "string" || typeof bodyValue !== "string") throw new Error("Add a title and your update.");
  const title = titleValue.trim(), body = bodyValue.trim();
  if (!title || !body) throw new Error("Add a title and your update.");
  if ([...title].length > CAUSE_V2_UPDATE_TITLE_MAX) throw new Error("Use a title of 60 characters or fewer.");
  if ([...body].length > CAUSE_V2_UPDATE_BODY_MAX) throw new Error("Use 500 characters or fewer for your update.");
  return { title, body };
}
