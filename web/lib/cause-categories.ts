/** Every category a cause can be filed under, in the order the create wizard offers them: the prototype's
 *  `CATEGORIES` (src/state/store.ts), the list `PrototypeCreateCauseScreen` offers and `lib/server/causeV1Drafts`
 *  accepts. */
export const CAUSE_CATEGORIES = ["Community", "Medical", "Disaster relief", "Education", "Family",
  "Care & meals", "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"];

/** The categories a Category picker offers (Home beside "Causes", and Causes beside "All causes"): every category, in
 *  the list's order, whether or not a cause sits in it now (owner, 4 Dec 2026: the picker showed only the categories
 *  that had a cause, seven of the thirteen tiles). Picking an empty one shows that screen's own empty state. A cause
 *  filed under a name the list does not have (an older catalog row) keeps its category, after the list. */
export function causePickerCategories(categories: Iterable<string>): string[] {
  return [...new Set([...CAUSE_CATEGORIES, ...categories])];
}
