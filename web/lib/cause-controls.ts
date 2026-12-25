// What an admin did about a cause, from the steps that were stored. Pure; lib/server/causeControls.ts reads and writes them.

export const CONTROL_ACTIONS = ["hold", "release", "hide", "show"] as const;
export type ControlAction = (typeof CONTROL_ACTIONS)[number];
export type ControlRow = { id: number; contractId: string; campaignId: string; action: ControlAction; reason: string; actorId: string; at: string };
/** `held` and `hidden` are the step that put it there, or null. */
export type CauseControl = { held: ControlRow | null; hidden: ControlRow | null };

/** What a refused step says (4 languages: lib/i18n/cause-hold.ts), and what it says when nobody could tell. */
export const CAUSE_HELD = "Salapi paused this cause while it checks something. Donations and withdrawals wait. Refunds are not affected.";
export const CAUSE_HOLD_UNREAD = "Whether this cause is on hold could not be checked. Nothing was sent. Try again.";

export const controlKey = (contractId: string, campaignId: string | bigint) => `${contractId}:${campaignId}`;

export function causeControlsNow(rows: readonly ControlRow[]): Map<string, CauseControl> {
  const now = new Map<string, CauseControl>();
  for (const row of [...rows].sort((a, b) => a.id - b.id)) {
    const key = controlKey(row.contractId, row.campaignId), was = now.get(key) ?? { held: null, hidden: null };
    now.set(key, row.action === "hold" || row.action === "release" ? { ...was, held: row.action === "hold" ? row : null } : { ...was, hidden: row.action === "hide" ? row : null });
  }
  for (const [key, { held, hidden }] of now) if (!held && !hidden) now.delete(key);
  return now;
}
